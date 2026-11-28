import { opt } from '../framework/commands.js';
import { UserError } from '../errors.js';
import { MAX_COINS, parseAmount } from '../game/amount.js';
import { amountError } from '../game/economy.js';
import { parseDuration } from '../game/duration.js';
import { MAX_LEVEL, xpForNextLevel } from '../game/data/levels.js';
import { coins, duration, fmt, ts } from '../ui/format.js';
import { successMessage } from '../ui/messages.js';
import { currencyLabel, itemLabel } from '../ui/views.js';
import { Colors } from '../ui/theme.js';

// Admin commands are registered only in ADMIN_GUILD_ID (hidden from non-admins via default_member_permissions "0")
// AND gated at runtime to the application owner / team / OWNER_IDS. Server administrators are not bot admins.

function requireOwner(ctx) {
    if (!ctx.app.isOwner(ctx.userId)) throw new UserError('Only bot administrators can use this command.', { title: 'No permission' });
}

function target(ctx) {
    const user = ctx.optionUser('user');
    if (!user || user.bot) throw new UserError('Pick a human user.');
    ctx.app.game.users.ensure(user.id, { username: user.username, displayName: user.displayName, avatar: user.avatar ?? null });
    return user;
}

function absolute(input, noun = 'amount', max = MAX_COINS) {
    const parsed = parseAmount(input, { available: 0, max });
    if (!parsed.ok || parsed.relative) throw new UserError(parsed.ok ? 'Use an exact number for admin grants.' : amountError(parsed, noun));
    return parsed.value;
}

const done = (body) => ({ ...successMessage(body, 'Done'), ephemeral: true });

function notify(ctx, userId, description) {
    void ctx.api.sendDM(userId, { embeds: [{ title: 'Account update', description, color: Colors.info }], allowed_mentions: { parse: [] } }).catch(() => undefined);
}

const userOpt = opt.user('user', 'Target user', { required: true });
const itemOpt = opt.string('item', 'Item', { required: true, autocomplete: true });
const amountOpt = opt.string('amount', 'Exact amount (e.g. 1000000 or 1m)', { required: true, max_length: 32 });
const currencyOpt = opt.string('currency', 'Currency', { required: true, choices: [{ name: 'Gems', value: 'gems' }, { name: 'Fish Tokens', value: 'fish_tokens' }, { name: 'Skin Fragments', value: 'skin_fragments' }] });
const levelOpt = opt.integer('amount', 'How many levels', { required: true, min_value: 1, max_value: 1000 });

async function itemAutocomplete(ctx) {
    const q = ctx.focused.value.toLowerCase();
    await ctx.autocomplete(ctx.app.game.catalog.items.filter((i) => i.name.toLowerCase().includes(q) || i.id.includes(q)).slice(0, 25).map((i) => ({ name: i.name, value: i.id })));
}

export const grant = {
    name: 'grant',
    description: 'Bot admin: grant coins, items, currencies, premium or levels.',
    admin: true,
    defaultMemberPermissions: '0',
    subcommands: {
        coins: {
            description: 'Add coins to a wallet.',
            options: [userOpt, amountOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const amount = absolute(ctx.option('amount'));
                const credited = ctx.app.game.tx(() => {
                    const c = ctx.app.game.economy.credit(u.id, amount);
                    ctx.app.game.economy.log(u.id, { kind: 'admin grant', wallet: c, counterparty: ctx.userId });
                    return c;
                });
                notify(ctx, u.id, `An administrator granted you **${coins(credited)}**.`);
                await ctx.reply(done(`Granted **${coins(credited)}** to <@${u.id}>.`));
            },
        },
        item: {
            description: 'Add items to an inventory.',
            options: [userOpt, itemOpt, amountOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const item = ctx.app.game.items.requireItem(ctx.option('item'));
                const qty = absolute(ctx.option('amount'), 'quantity', 1_000_000);
                const granted = ctx.app.game.economy.grant(u.id, { items: [{ id: item.id, qty }] }, { kind: 'admin grant', counterparty: ctx.userId });
                const added = granted.items[0]?.qty ?? 0;
                notify(ctx, u.id, `An administrator granted you **${itemLabel(ctx.app.game.catalog, item.id, added)}**.`);
                await ctx.reply(done(`Granted **${itemLabel(ctx.app.game.catalog, item.id, added)}** to <@${u.id}>.`));
            },
        },
        currency: {
            description: 'Add gems, fish tokens or skin fragments.',
            options: [userOpt, currencyOpt, amountOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const currency = ctx.option('currency');
                const amount = absolute(ctx.option('amount'));
                const granted = ctx.app.game.economy.grant(u.id, { [currency]: amount }, { kind: 'admin grant', counterparty: ctx.userId });
                await ctx.reply(done(`Granted **${currencyLabel(currency, granted[currency])}** to <@${u.id}>.`));
            },
        },
        premium: {
            description: 'Give Premium for a duration (or permanently).',
            options: [userOpt, opt.string('duration', 'e.g. 7d, 1mo, permanent', { required: true, max_length: 32 })],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const ms = parseDuration(ctx.option('duration'));
                if (ms === undefined) throw new UserError('Use a duration like `12h`, `7d`, `1mo` or `permanent`.');
                const until = ctx.app.game.effects.grantPremium(u.id, ms);
                const when = until === -1 ? 'permanently' : `until ${ts(until, 'f')}`;
                notify(ctx, u.id, `You received **Premium** ${when}. Enjoy shorter cooldowns and bonus coins!`);
                await ctx.reply(done(`<@${u.id}> now has Premium ${when}.`));
            },
        },
        xp: {
            description: 'Add experience points.',
            options: [userOpt, opt.integer('amount', 'XP to add', { required: true, min_value: 1, max_value: 1_000_000 })],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                ctx.app.game.progression.addXp(u.id, ctx.option('amount'));
                ctx.app.game.progression.evaluate(u.id);
                const after = ctx.app.game.users.get(u.id);
                await ctx.reply(done(`Added **${fmt(ctx.option('amount'))} XP** to <@${u.id}>. They are now level **${fmt(after.level)}** (${fmt(after.xp)} XP).`));
            },
        },
        levels: {
            description: 'Level a user up (rewards included).',
            options: [userOpt, levelOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const game = ctx.app.game;
                const user = game.users.get(u.id);
                const goal = Math.min(MAX_LEVEL, user.level + ctx.option('amount'));
                let needed = -user.xp;
                for (let l = user.level; l < goal; l++) needed += xpForNextLevel(l);
                if (needed > 0) game.progression.addXp(u.id, needed);
                game.progression.evaluate(u.id);
                await ctx.reply(done(`<@${u.id}> is now level **${fmt(game.users.get(u.id).level)}** (rewards granted).`));
            },
        },
    },
    autocomplete: itemAutocomplete,
};

export const revoke = {
    name: 'revoke',
    description: 'Bot admin: remove coins, items, premium or levels.',
    admin: true,
    defaultMemberPermissions: '0',
    subcommands: {
        coins: {
            description: 'Remove coins (wallet first, then bank).',
            options: [userOpt, amountOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const amount = absolute(ctx.option('amount'));
                const game = ctx.app.game;
                const removed = game.tx(() => {
                    const fromWallet = game.economy.debitUpTo(u.id, amount);
                    const user = game.users.get(u.id);
                    const fromBank = Math.min(user.bank, amount - fromWallet);
                    if (fromBank > 0) game.users.update(u.id, { bank: user.bank - fromBank });
                    game.economy.log(u.id, { kind: 'admin revoke', wallet: -fromWallet, bank: -fromBank, counterparty: ctx.userId });
                    return fromWallet + fromBank;
                });
                await ctx.reply(done(`Removed **${coins(removed)}** from <@${u.id}>.`));
            },
        },
        item: {
            description: 'Remove items from an inventory.',
            options: [userOpt, itemOpt, amountOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const game = ctx.app.game;
                const item = game.items.requireItem(ctx.option('item'));
                const qty = absolute(ctx.option('amount'), 'quantity', 10_000_000);
                const removed = game.tx(() => {
                    const take = Math.min(qty, game.inventory.count(u.id, item.id));
                    game.inventory.remove(u.id, item.id, take);
                    if (take) game.economy.log(u.id, { kind: 'admin revoke', items: [{ id: item.id, qty: -take }], counterparty: ctx.userId });
                    return take;
                });
                await ctx.reply(done(`Removed **${itemLabel(game.catalog, item.id, removed)}** from <@${u.id}>.`));
            },
        },
        premium: {
            description: 'Remove Premium.',
            options: [userOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                ctx.app.game.effects.revokePremium(u.id);
                await ctx.reply(done(`Removed Premium from <@${u.id}>.`));
            },
        },
        levels: {
            description: 'Remove levels (XP resets to 0).',
            options: [userOpt, levelOpt],
            async run(ctx) {
                requireOwner(ctx);
                const u = target(ctx);
                const game = ctx.app.game;
                const level = Math.max(0, game.users.get(u.id).level - ctx.option('amount'));
                game.users.update(u.id, { level, xp: 0 });
                await ctx.reply(done(`<@${u.id}> is now level **${fmt(level)}**.`));
            },
        },
    },
    autocomplete: itemAutocomplete,
};

export const godmode = {
    name: 'godmode',
    description: 'Bot admin: let a user ignore cooldowns.',
    admin: true,
    defaultMemberPermissions: '0',
    options: [userOpt, opt.string('duration', 'e.g. 1h, 7d, permanent or off', { required: true, max_length: 32 })],
    async run(ctx) {
        requireOwner(ctx);
        const u = target(ctx);
        const raw = String(ctx.option('duration')).trim().toLowerCase();
        if (raw === 'off') {
            ctx.app.game.effects.setGodMode(u.id, 0);
            return ctx.reply(done(`God mode disabled for <@${u.id}>.`));
        }
        const ms = parseDuration(raw);
        if (ms === undefined) throw new UserError('Use a duration like `1h`, `7d`, `permanent` or `off`.');
        ctx.app.game.effects.setGodMode(u.id, ms);
        return ctx.reply(done(`God mode enabled for <@${u.id}> ${ms === null ? 'permanently' : `for ${duration(ms)}`}.`));
    },
};
