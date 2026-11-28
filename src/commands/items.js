import { opt } from '../framework/commands.js';
import { cid, intArg } from '../framework/customId.js';
import { UserError } from '../errors.js';
import { classic, container, label, modal, row, separator, stringSelect, text, textInput, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, fmt, possessive, safeName, ts, tree, truncate } from '../ui/format.js';
import { errorMessage, notYourMenu, successMessage } from '../ui/messages.js';
import { currencyLabel, itemLabel, pagerRow, paginate, rewardLines } from '../ui/views.js';
import { Colors } from '../ui/theme.js';
import { CATEGORIES } from '../game/data/items.js';

const EFFECT_NAMES = { lucky: 'Lucky Clover (+10% coins)', energized: 'Energized (-25% cooldowns)', courage: 'Liquid Courage (+15% crime success)' };

// ── Autocomplete helpers ────────────────────────────────────────────────────

function matchItems(items, query) {
    const q = query.toLowerCase();
    return items.filter((i) => i.name.toLowerCase().includes(q) || i.id.includes(q)).slice(0, 25);
}

function ownedChoices(game, userId, query, filter = () => true) {
    const owned = game.inventory.list(userId).filter((e) => filter(e.item));
    return owned
        .filter((e) => e.item.name.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 25)
        .map((e) => ({ name: `${e.item.name} (${e.quantity.toLocaleString('en-US')} owned)`, value: e.item.id }));
}

// ── /inventory ──────────────────────────────────────────────────────────────

function inventoryView(app, { ownerId, targetId, name, category = 'all', page = 0 }) {
    const { game } = app;
    const list = game.inventory.list(targetId);
    const categories = [...new Set(list.map((e) => e.item.category))];
    const filtered = list.filter((e) => category === 'all' || e.item.category === category);
    const entries = filtered.map((e) => `${emojis.of(e.item)} **${e.item.name}** ─ ${fmt(e.quantity)}\n-# ${CATEGORIES[e.item.category]} · worth ${coins(e.item.value * e.quantity)}`);
    const pages = paginate(entries, { perPage: 8, budget: 3200 });
    const current = Math.min(Math.max(0, page), pages.length - 1);
    const totals = game.inventory.totals(targetId);
    const worth = game.users.get(targetId).inv_value;
    const parts = [
        text(`### ${possessive(safeName(name))} Inventory\n-# ${fmt(totals.unique_items)} unique · ${fmt(totals.total)} total · worth ${coins(worth)}`),
        separator(),
        text(pages[current].length ? pages[current].join('\n') : '-# Nothing here yet. Earn items with `/dig`, `/fish`, `/hunt`, `/search` or buy them in `/shop`.'),
        separator(),
        text(`-# Page ${current + 1} of ${pages.length}`),
    ];
    if (categories.length > 1) {
        parts.push(row(stringSelect({
            id: cid('inv', 'cat', ownerId, targetId),
            placeholder: 'Filter by category',
            options: [{ label: 'All items', value: 'all', default: category === 'all' }, ...categories.map((c) => ({ label: CATEGORIES[c], value: c, default: c === category }))],
        })));
    }
    parts.push(pagerRow({
        back: cid('inv', 'page', ownerId, targetId, category, current - 1, 'b'),
        refresh: cid('inv', 'page', ownerId, targetId, category, current, 'r'),
        next: cid('inv', 'page', ownerId, targetId, category, current + 1, 'n'),
        page: current,
        pages: pages.length,
    }));
    return v2([container(parts, { accent: Colors.info })]);
}

export const inventory = {
    name: 'inventory',
    description: 'See the items you (or someone else) own.',
    options: [opt.user('user', 'Whose inventory to view')],
    async run(ctx) {
        const target = ctx.optionUser('user') ?? { ...ctx.user, displayName: ctx.displayName };
        if (target.bot) throw new UserError('Bots don\'t carry items.');
        if (target.id !== ctx.userId) ctx.app.game.users.ensure(target.id, { username: target.username, displayName: target.displayName, avatar: target.avatar ?? null });
        await ctx.reply(inventoryView(ctx.app, { ownerId: ctx.userId, targetId: target.id, name: target.displayName }));
    },
    components: {
        async inv(ctx, { action, args }) {
            const [ownerId, targetId, rawCategory, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'inventory'));
            const name = targetId === ownerId ? ctx.displayName : ctx.app.game.users.displayName(targetId);
            if (action === 'cat') {
                const category = CATEGORIES[ctx.values[0]] ? ctx.values[0] : 'all';
                return ctx.update(inventoryView(ctx.app, { ownerId, targetId, name, category, page: 0 }));
            }
            const category = CATEGORIES[rawCategory] ? rawCategory : 'all';
            return ctx.update(inventoryView(ctx.app, { ownerId, targetId, name, category, page: intArg(rawPage, { max: 1000 }) }));
        },
    },
};

// ── /item ───────────────────────────────────────────────────────────────────

function describeUse(item) {
    const use = item.use;
    if (!use) return item.category === 'tool' ? 'Required by a command (see description).' : 'Not directly usable.';
    switch (use.type) {
        case 'bankSpace': return `Adds ${fmt(use.min)}-${fmt(use.max)} permanent bank space.`;
        case 'lootbox': return 'Open it with `/use` for random loot.';
        case 'effect': return `Gives **${EFFECT_NAMES[use.effect]}** for ${Math.round(use.duration / 60_000)} minutes.`;
        case 'xp': return `Grants ${use.amount} XP when eaten.`;
        case 'premium': return 'Grants 1 day of Premium.';
        default: return 'Usable.';
    }
}

export const item = {
    name: 'item',
    description: 'Look up an item: value, prices, uses and recipes.',
    options: [opt.string('item', 'The item to look up', { required: true, autocomplete: true })],
    async autocomplete(ctx) {
        await ctx.autocomplete(matchItems(ctx.app.game.catalog.items, ctx.focused.value).map((i) => ({ name: i.name, value: i.id })));
    },
    async run(ctx) {
        const game = ctx.app.game;
        const it = game.items.requireItem(ctx.option('item'));
        const owned = game.inventory.count(ctx.userId, it.id);
        const net = game.users.get(ctx.userId).net_worth;
        const share = net > 0 ? ((it.value * owned) / net) * 100 : 0;
        const listings = game.catalog.shopByItem.get(it.id) ?? [];
        const madeBy = game.catalog.recipes.filter((r) => r.output.id === it.id);
        const usedIn = game.catalog.recipes.filter((r) => r.inputs.some((i) => i.id === it.id));
        const fields = [
            { name: 'Value', value: coins(it.value), inline: true },
            { name: 'Sells for', value: game.catalog.sellPrice(it) ? coins(game.catalog.sellPrice(it)) : 'Cannot be sold', inline: true },
            { name: 'Shop price', value: listings.length ? listings.map((l) => currencyLabel(l.currency, l.price)).join('\n') : 'Not sold in the shop', inline: true },
            { name: 'Category', value: CATEGORIES[it.category], inline: true },
            { name: 'Rarity', value: it.rarity[0].toUpperCase() + it.rarity.slice(1), inline: true },
            { name: 'Usage', value: describeUse(it), inline: false },
        ];
        if (madeBy.length) fields.push({ name: 'Crafted from', value: truncate(madeBy.map((r) => r.inputs.map((i) => itemLabel(game.catalog, i.id, i.qty)).join(' + ')).join('\n'), 1024), inline: false });
        if (usedIn.length) fields.push({ name: 'Used to craft', value: truncate(usedIn.map((r) => itemLabel(game.catalog, r.output.id, r.output.qty)).join(', '), 1024), inline: false });
        await ctx.reply(classic({
            embeds: [{
                title: `${it.emoji} ${it.name}`,
                description: `> ${it.description}\n\nYou own **${fmt(owned)}**${owned ? ` (${share.toFixed(share < 1 ? 2 : 1)}% of your net worth)` : ''}.`,
                color: Colors.info,
                fields,
            }],
        }));
    },
};

// ── /use ────────────────────────────────────────────────────────────────────

export const use = {
    name: 'use',
    description: 'Use, eat or open an item from your inventory.',
    options: [
        opt.string('item', 'The item to use', { required: true, autocomplete: true }),
        opt.string('quantity', 'How many (default 1, supports "all")', { max_length: 32 }),
    ],
    async autocomplete(ctx) {
        await ctx.autocomplete(ownedChoices(ctx.app.game, ctx.userId, ctx.focused.value, (i) => Boolean(i.use)));
    },
    async run(ctx) {
        const game = ctx.app.game;
        const r = game.items.use(ctx.userId, ctx.option('item'), ctx.option('quantity') ?? '1');
        const label0 = itemLabel(game.catalog, r.item.id, r.qty);
        let lines;
        switch (r.type) {
            case 'bankSpace':
                lines = [`You used **${label0}** and gained **${coins(r.added)}** of bank space.`, `-# Bank capacity is now ${coins(r.capacity)}.`];
                break;
            case 'lootbox':
                lines = [`You opened **${label0}** and found:`, tree(rewardLines(game.catalog, r.granted).length ? rewardLines(game.catalog, r.granted) : ['Nothing but packing peanuts'])];
                break;
            case 'effect':
                lines = [`You used **${label0}**.`, `**${EFFECT_NAMES[r.effect]}** is active until ${ts(r.expiresAt, 't')} (${ts(r.expiresAt)}).`];
                break;
            case 'xp':
                lines = [`You ate **${label0}** and gained **${fmt(r.xp)} XP**.`];
                break;
            case 'premium':
                lines = [`You activated **${label0}**.`, r.until === -1 ? 'You already have permanent Premium!' : `Premium is active until ${ts(r.until, 'f')}.`];
                break;
            default:
                lines = [`You used **${label0}**.`];
        }
        lines.push(`-# ${fmt(r.remaining)} left`);
        await ctx.reply(v2([container([text(`### Used ${r.item.name}\n${lines.join('\n')}`)], { accent: Colors.success })]));
    },
};

// ── /shop ───────────────────────────────────────────────────────────────────

const SHOP_CURRENCIES = ['coins', 'fish_tokens', 'skin_fragments', 'gems'];

function shopView(app, { ownerId, currency = 'coins', page = 0 }) {
    const { game } = app;
    const listings = game.shop.listings(currency);
    const balance = game.economy.balanceOf(ownerId, currency);
    const entries = listings.map((l) => `${emojis.of(l.itemData)} **${l.itemData.name}** ─ ${currencyLabel(currency, l.price)}\n-# ${truncate(l.itemData.description, 90)}`);
    const perPage = 6;
    const pages = paginate(entries, { perPage, budget: 3000 });
    const current = Math.min(Math.max(0, page), pages.length - 1);
    const pageListings = listings.slice(current * perPage, current * perPage + perPage);
    const parts = [
        text(`### Shop\n-# Tools, boosts and boxes. You have ${currencyLabel(currency, balance)}.`),
        separator(),
        text(pages[current].join('\n') || '-# Nothing for sale here.'),
        separator(),
        text(`-# Page ${current + 1} of ${pages.length}`),
        row(stringSelect({
            id: cid('shop', 'cur', ownerId),
            placeholder: 'Pay with…',
            options: SHOP_CURRENCIES.map((c) => ({ label: game.catalog.currencies[c].name, value: c, emoji: emojis.uiPartial(game.catalog.currencies[c].emoji), default: c === currency })),
        })),
    ];
    if (pageListings.length) {
        parts.push(row(stringSelect({
            id: cid('shop', 'buy', ownerId, currency, current),
            placeholder: 'Buy an item…',
            options: pageListings.map((l) => ({ label: l.itemData.name, value: l.item, emoji: emojis.partialOf(l.itemData), description: `${fmt(l.price)} ${game.catalog.currencies[currency].name} each` })),
        })));
    }
    parts.push(pagerRow({
        back: cid('shop', 'page', ownerId, currency, current - 1, 'b'),
        refresh: cid('shop', 'page', ownerId, currency, current, 'r'),
        next: cid('shop', 'page', ownerId, currency, current + 1, 'n'),
        page: current,
        pages: pages.length,
    }));
    return v2([container(parts, { accent: Colors.brand })]);
}

function purchaseMessage(game, r) {
    return successMessage(`You bought **${itemLabel(game.catalog, r.item.id, r.qty)}** for **${currencyLabel(r.currency, r.cost)}**.\n-# You now own ${fmt(r.owned)}.`, 'Purchase complete');
}

export const shop = {
    name: 'shop',
    description: 'Buy and sell items.',
    subcommands: {
        view: {
            description: 'Browse the shop.',
            async run(ctx) {
                await ctx.reply(shopView(ctx.app, { ownerId: ctx.userId }));
            },
        },
        buy: {
            description: 'Buy an item from the shop.',
            options: [
                opt.string('item', 'The item to buy', { required: true, autocomplete: true }),
                opt.string('quantity', 'How many (default 1, supports "max")', { max_length: 32 }),
                opt.string('currency', 'Which currency to pay with', { choices: SHOP_CURRENCIES.map((c) => ({ name: c.replace('_', ' '), value: c })) }),
            ],
            async run(ctx) {
                const game = ctx.app.game;
                const r = game.shop.buy(ctx.userId, ctx.option('item'), ctx.option('currency') ?? 'coins', ctx.option('quantity') ?? '1');
                await ctx.reply({ ...purchaseMessage(game, r), ephemeral: false });
            },
        },
        sell: {
            description: 'Sell items from your inventory.',
            options: [
                opt.string('item', 'The item to sell', { required: true, autocomplete: true }),
                opt.string('quantity', 'How many (default 1, supports "all")', { max_length: 32 }),
            ],
            async run(ctx) {
                const game = ctx.app.game;
                const r = game.shop.sell(ctx.userId, ctx.option('item'), ctx.option('quantity') ?? '1');
                await ctx.reply({ ...successMessage(`You sold **${itemLabel(game.catalog, r.item.id, r.qty)}** for **${coins(r.earned)}**.\n-# ${fmt(r.remaining)} left`, 'Sold'), ephemeral: false });
            },
        },
    },
    async autocomplete(ctx) {
        const game = ctx.app.game;
        if (ctx.subcommand === 'sell') {
            return ctx.autocomplete(ownedChoices(game, ctx.userId, ctx.focused.value, (i) => game.catalog.sellPrice(i) > 0));
        }
        const forSale = [...game.catalog.shopByItem.keys()].map((id) => game.catalog.itemById.get(id));
        return ctx.autocomplete(matchItems(forSale, ctx.focused.value).map((i) => ({ name: i.name, value: i.id })));
    },
    components: {
        async shop(ctx, { action, args }) {
            const [ownerId, rawCurrency, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'shop view'));
            const game = ctx.app.game;
            if (action === 'cur') {
                const currency = SHOP_CURRENCIES.includes(ctx.values[0]) ? ctx.values[0] : 'coins';
                return ctx.update(shopView(ctx.app, { ownerId, currency }));
            }
            const currency = SHOP_CURRENCIES.includes(rawCurrency) ? rawCurrency : 'coins';
            if (action === 'buy') {
                const listing = game.catalog.shop.find((l) => l.item === ctx.values[0] && l.currency === currency);
                if (!listing) return ctx.reply(errorMessage('That item is not for sale with this currency.'));
                const itemData = game.catalog.itemById.get(listing.item);
                const affordable = Math.floor(game.economy.balanceOf(ownerId, currency) / listing.price);
                return ctx.showModal(modal({
                    id: cid('shopm', 'buy', ownerId, currency, listing.item, intArg(rawPage)),
                    title: truncate(`Buy ${itemData.name}`, 45),
                    components: [label({
                        label: 'How many?',
                        description: truncate(`${fmt(listing.price)} each · you can afford ${fmt(affordable)}`, 100),
                        component: textInput({ id: 'qty', value: '1', placeholder: 'e.g. 1, 10, max', min: 1, max: 32 }),
                    })],
                }));
            }
            return ctx.update(shopView(ctx.app, { ownerId, currency, page: intArg(rawPage, { max: 100 }) }));
        },
    },
    modals: {
        async shopm(ctx, { args }) {
            const [ownerId, currency, itemId, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'shop view'));
            const game = ctx.app.game;
            let r;
            try {
                r = game.shop.buy(ownerId, itemId, currency, ctx.field('qty'));
            } catch (err) {
                if (err instanceof UserError) return ctx.reply(errorMessage(err.message, err.title));
                throw err;
            }
            await ctx.update(shopView(ctx.app, { ownerId, currency, page: intArg(rawPage, { max: 100 }) }));
            await ctx.followUp(purchaseMessage(game, r));
        },
    },
};

// ── /craft ──────────────────────────────────────────────────────────────────

function craftView(app, { ownerId, page = 0 }) {
    const { game } = app;
    const perPage = 5;
    const entries = game.catalog.recipes.map((r) => {
        const out = game.catalog.itemById.get(r.output.id);
        const max = game.crafting.maxCraftable(ownerId, r);
        const needs = r.inputs.map((i) => `${itemLabel(game.catalog, i.id, i.qty)} (${fmt(game.inventory.count(ownerId, i.id))})`);
        if (r.fee) needs.push(`${coins(r.fee)} fee`);
        return `${emojis.ui(max > 0 ? 'check' : 'cross')} ${emojis.of(out)} **${out.name}**${r.output.qty > 1 ? ` ×${r.output.qty}` : ''}${max > 0 ? ` · can craft ${fmt(max)}` : ''}\n${tree(needs)}`;
    });
    const pages = paginate(entries, { perPage, budget: 3200 });
    const current = Math.min(Math.max(0, page), pages.length - 1);
    const pageRecipes = game.catalog.recipes.slice(current * perPage, current * perPage + perPage);
    return v2([container([
        text('### Workshop\n-# Combine materials into tools and treasures. Numbers in brackets are what you own.'),
        separator(),
        text(pages[current].join('\n\n')),
        separator(),
        text(`-# Page ${current + 1} of ${pages.length}`),
        row(stringSelect({
            id: cid('craft', 'pick', ownerId, current),
            placeholder: 'Craft an item…',
            options: pageRecipes.map((r) => {
                const out = game.catalog.itemById.get(r.output.id);
                return { label: out.name, value: r.id, emoji: emojis.partialOf(out), description: `You can craft ${fmt(game.crafting.maxCraftable(ownerId, r))}` };
            }),
        })),
        pagerRow({
            back: cid('craft', 'page', ownerId, current - 1, 'b'),
            refresh: cid('craft', 'page', ownerId, current, 'r'),
            next: cid('craft', 'page', ownerId, current + 1, 'n'),
            page: current,
            pages: pages.length,
        }),
    ], { accent: Colors.warning })]);
}

export const craft = {
    name: 'craft',
    description: 'Craft tools and treasures from materials.',
    async run(ctx) {
        await ctx.reply(craftView(ctx.app, { ownerId: ctx.userId }));
    },
    components: {
        async craft(ctx, { action, args }) {
            const [ownerId, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'craft'));
            const game = ctx.app.game;
            if (action === 'pick') {
                const recipe = game.crafting.requireRecipe(ctx.values[0]);
                const max = game.crafting.maxCraftable(ownerId, recipe);
                if (max <= 0) return ctx.reply(errorMessage('You don\'t have everything this recipe needs yet.', 'Missing ingredients'));
                const out = game.catalog.itemById.get(recipe.output.id);
                return ctx.showModal(modal({
                    id: cid('craftm', 'make', ownerId, recipe.id, intArg(rawPage)),
                    title: truncate(`Craft ${out.name}`, 45),
                    components: [label({ label: 'How many?', description: `You can craft up to ${fmt(max)}.`, component: textInput({ id: 'qty', value: '1', placeholder: 'e.g. 1 or max', min: 1, max: 32 }) })],
                }));
            }
            return ctx.update(craftView(ctx.app, { ownerId, page: intArg(rawPage, { max: 100 }) }));
        },
    },
    modals: {
        async craftm(ctx, { args }) {
            const [ownerId, recipeId, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'craft'));
            const game = ctx.app.game;
            let r;
            try {
                r = game.crafting.craft(ownerId, recipeId, ctx.field('qty'));
            } catch (err) {
                if (err instanceof UserError) return ctx.reply(errorMessage(err.message, err.title));
                throw err;
            }
            await ctx.update(craftView(ctx.app, { ownerId, page: intArg(rawPage, { max: 100 }) }));
            await ctx.followUp(successMessage(`You crafted **${itemLabel(game.catalog, r.recipe.output.id, r.made)}**${r.fee ? ` (fee ${coins(r.fee)})` : ''}.`, 'Crafted!'));
        },
    },
};
