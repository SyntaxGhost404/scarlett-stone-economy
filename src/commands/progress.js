import { opt } from '../framework/commands.js';
import { cid, intArg } from '../framework/customId.js';
import { UserError } from '../errors.js';
import { button, container, row, separator, stringSelect, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, duration, escapeMarkdown, fmt, percent, progressBar, ts, tree, truncate } from '../ui/format.js';
import { errorMessage, infoMessage, notYourMenu, successMessage } from '../ui/messages.js';
import { itemLabel, pagerRow, rewardLines } from '../ui/views.js';
import { Colors } from '../ui/theme.js';
import { levelRewards, MAX_LEVEL, xpForNextLevel } from '../game/data/levels.js';
import { namedChoices } from './choices.js';
import { MULTIPLIER_KINDS } from '../game/multipliers.js';
import { LEDGER_FILTERS } from '../game/economy.js';

// ── /advancements levels ────────────────────────────────────────────────────

const LEVELS_PER_PAGE = 5;

function levelsView(app, { ownerId, page }) {
    const { game } = app;
    const user = game.users.get(ownerId);
    const pages = Math.ceil(MAX_LEVEL / LEVELS_PER_PAGE);
    const current = Math.min(Math.max(0, page ?? Math.floor(user.level / LEVELS_PER_PAGE)), pages - 1);
    const lines = [];
    for (let level = current * LEVELS_PER_PAGE + 1; level <= Math.min(MAX_LEVEL, (current + 1) * LEVELS_PER_PAGE); level++) {
        const r = levelRewards(level);
        const rewards = rewardLines(game.catalog, r);
        rewards.push(`+${fmt(game.economy.levelBankGain(level, user.prestige))} bank space`);
        if (r.multiplier) rewards.push(`+${r.multiplier}% coin multiplier`);
        lines.push(`${emojis.ui(user.level >= level ? 'check' : 'cross')} **Level ${fmt(level)}**\n${tree(rewards)}`);
    }
    const need = xpForNextLevel(user.level);
    return v2([container([
        text(`### Level Rewards\n-# You are level **${fmt(user.level)}** · ${fmt(Math.max(0, need - user.xp))} XP to the next level`),
        separator(),
        text(lines.join('\n')),
        separator(),
        text(`-# Page ${fmt(current + 1)} of ${fmt(pages)}`),
        pagerRow({
            back: cid('adv', 'lv', ownerId, current - 1, 'b'),
            refresh: cid('adv', 'lv', ownerId, current, 'r'),
            next: cid('adv', 'lv', ownerId, current + 1, 'n'),
            page: current,
            pages,
        }),
    ], { accent: Colors.info })]);
}

// ── /advancements prestige ──────────────────────────────────────────────────

const PRESTIGE_INFO = [
    '**You lose:** wallet and bank coins, your level and XP, your current job.',
    '**You keep:** inventory, bank space from Bank Notes, badges, achievements, titles, friends, streaks and stats.',
    '**You gain:** a Prestige Pack, a Prestige Coin, +5% permanent coin multiplier and faster bank space from levels.',
].join('\n');

function prestigeView(app, { ownerId, stage = 'status', result }) {
    const { game } = app;
    const user = game.users.get(ownerId);
    const req = game.progression.prestigeRequirements(user);
    if (stage === 'done') {
        return v2([container([
            text(`### ${emojis.ui('prestige')} Prestige ${fmt(result.prestige)}!\nYou started over with style. Welcome to prestige **${fmt(result.prestige)}**.`),
            separator(),
            text(`**Rewards:**\n${tree(rewardLines(game.catalog, result.granted))}\n-# You let go of ${coins(result.lostCoins)}.`),
        ], { accent: Colors.gold })]);
    }
    const strike = stage === 'cancelled' ? '~~' : '';
    const block = (ok, title, have, need, fmtFn) => `${strike}${emojis.ui(ok ? 'check' : 'cross')} **${title}**${strike}\n${tree([`${fmtFn(have)} / ${fmtFn(need)}`, `${progressBar(have, need)} \` ${percent(have, need)}% \``])}`;
    const parts = [
        text(`### Prestige ${fmt(req.next)} requirements`),
        separator(),
        text([block(req.haveCoins >= req.coins, 'Pocket balance', req.haveCoins, req.coins, coins), block(req.haveLevel >= req.level, 'Level', req.haveLevel, req.level, fmt)].join('\n\n')),
    ];
    if (stage === 'confirm') parts.push(separator(), text(`**Are you absolutely sure?** This cannot be undone.\n${PRESTIGE_INFO}`));
    if (stage === 'cancelled') parts.push(text('-# Prestige cancelled.'));
    if (stage === 'status') {
        parts.push(separator(), row(
            button({ id: cid('adv', 'pre', ownerId), label: 'Prestige Now', style: 'success', disabled: !req.eligible }),
            button({ id: cid('adv', 'info', ownerId), label: 'What changes?' }),
        ));
    } else if (stage === 'confirm') {
        parts.push(row(
            button({ id: cid('adv', 'yes', ownerId), label: 'Confirm Prestige', style: 'danger' }),
            button({ id: cid('adv', 'no', ownerId), label: 'Cancel' }),
        ));
    }
    return v2([container(parts, { accent: req.eligible ? Colors.success : Colors.danger })]);
}

export const advancements = {
    name: 'advancements',
    description: 'Level rewards and prestige.',
    subcommands: {
        levels: {
            description: 'Browse the rewards for every level.',
            async run(ctx) {
                await ctx.reply(levelsView(ctx.app, { ownerId: ctx.userId }));
            },
        },
        prestige: {
            description: 'Check prestige requirements and prestige when ready.',
            async run(ctx) {
                await ctx.reply(prestigeView(ctx.app, { ownerId: ctx.userId }));
            },
        },
    },
    components: {
        async adv(ctx, { action, args }) {
            const [ownerId, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'advancements'));
            if (action === 'lv') return ctx.update(levelsView(ctx.app, { ownerId, page: intArg(rawPage, { max: MAX_LEVEL }) }));
            if (action === 'info') return ctx.reply(infoMessage(PRESTIGE_INFO, 'What prestige changes'));
            if (action === 'pre') {
                if (!ctx.app.game.progression.prestigeRequirements(ctx.app.game.users.get(ownerId)).eligible) return ctx.reply(errorMessage('You don\'t meet the requirements yet.'));
                return ctx.update(prestigeView(ctx.app, { ownerId, stage: 'confirm' }));
            }
            if (action === 'no') return ctx.update(prestigeView(ctx.app, { ownerId, stage: 'cancelled' }));
            if (action === 'yes') {
                const result = ctx.app.game.progression.prestige(ownerId);
                return ctx.update(prestigeView(ctx.app, { ownerId, stage: 'done', result }));
            }
            return ctx.reply(errorMessage('Unknown action.'));
        },
    },
};

// ── /title ──────────────────────────────────────────────────────────────────

function titlesView(app, ownerId) {
    const { game } = app;
    const titles = game.titles.list(ownerId);
    const current = game.users.get(ownerId).title;
    const lines = titles.map((t) => `${t.title === current ? '▸ ' : '- '}${escapeMarkdown(t.title)}${t.title === current ? ' *(equipped)*' : ''}`);
    const parts = [
        text(`### Your Titles\n-# Equipped: **${current ? escapeMarkdown(current) : 'none'}** · ${fmt(titles.length)} unlocked`),
        separator(),
        text(lines.length ? truncate(lines.join('\n'), 3500) : '-# No titles yet. Level up, finish achievements and go on adventures to unlock them.'),
    ];
    if (titles.length) {
        parts.push(row(stringSelect({
            id: cid('title', 'set', ownerId),
            placeholder: 'Equip a title…',
            options: [{ label: 'No title', value: '__none__', default: !current }, ...titles.slice(0, 24).map((t) => ({ label: truncate(t.title, 100), value: t.title.slice(0, 100), default: t.title === current }))],
        })));
    }
    return v2([container(parts, { accent: Colors.purple })]);
}

export const title = {
    name: 'title',
    description: 'Show off a title on your profile.',
    subcommands: {
        list: { description: 'See and equip your unlocked titles.', async run(ctx) { await ctx.reply(titlesView(ctx.app, ctx.userId)); } },
        set: {
            description: 'Equip a title.',
            options: [opt.string('title', 'The title to equip', { required: true, autocomplete: true })],
            async run(ctx) {
                if (!ctx.app.game.titles.equip(ctx.userId, ctx.option('title'))) throw new UserError('You haven\'t unlocked that title.');
                await ctx.reply(successMessage(`Your title is now **${escapeMarkdown(ctx.option('title'))}**.`, 'Title equipped'));
            },
        },
        remove: {
            description: 'Remove your current title.',
            async run(ctx) {
                ctx.app.game.titles.equip(ctx.userId, null);
                await ctx.reply(successMessage('You no longer show a title.', 'Title removed'));
            },
        },
    },
    async autocomplete(ctx) {
        await ctx.autocomplete(namedChoices(ctx.app.game.titles.list(ctx.userId), ctx.focused.value, { keys: (t) => [t.title], name: (t) => t.title, value: (t) => t.title.slice(0, 100) }));
    },
    components: {
        async title(ctx, { args }) {
            const [ownerId] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'title list'));
            const value = ctx.values[0];
            ctx.app.game.titles.equip(ownerId, value === '__none__' ? null : value);
            return ctx.update(titlesView(ctx.app, ownerId));
        },
    },
};

// ── /multipliers ────────────────────────────────────────────────────────────

const MULTIPLIER_VIEWS = {
    coins: {
        title: 'Coin Multipliers',
        option: 'Coins',
        description: 'Extra coins from every earning command',
        empty: 'You have no coin multipliers yet. Jobs, badges, levels, prestige, Premium and Lucky Clovers all add some.',
    },
    xp: {
        title: 'XP Multipliers',
        option: 'XP',
        description: 'Level up faster',
        empty: 'You have no XP multipliers yet. Premium, Midnight Oil, prestige and a few collectables give you one.',
    },
    luck: {
        title: 'Luck Multipliers',
        option: 'Luck',
        description: 'Better odds of success, rare finds and drops',
        empty: 'You have no luck bonus yet. Lucky Clovers, Premium, prestige and a few collectables give you some.',
    },
};
const MULTIPLIERS_PER_PAGE = 10;

const multiplierValue = (kind, value) => (kind === 'xp' ? `${value.toFixed(2)}x` : `+${fmt(value)}%`);

function multipliersView(app, { ownerId, kind = 'coins', page = 0 }) {
    const { game } = app;
    const view = MULTIPLIER_VIEWS[kind];
    const m = game.multipliers.compute(ownerId, kind);
    const values = m.sources.map((src) => multiplierValue(kind, src.value));
    const width = Math.max(0, ...values.map((v) => v.length));
    const lines = m.sources.map((src, i) => {
        const item = src.item ? game.catalog.itemById.get(src.item) : null;
        const expires = src.expiresAt ? ` (expires ${ts(src.expiresAt)})` : '';
        return `\` ${values[i].padStart(width)} \` ${item ? `${emojis.of(item)} ` : ''}${escapeMarkdown(src.name)}${expires}`;
    });
    const pages = Math.max(1, Math.ceil(lines.length / MULTIPLIERS_PER_PAGE));
    const current = Math.min(Math.max(0, page), pages - 1);
    const shown = lines.slice(current * MULTIPLIERS_PER_PAGE, (current + 1) * MULTIPLIERS_PER_PAGE);
    const capped = m.capped ? ` (capped, would be ${multiplierValue(kind, m.raw)})` : '';
    return v2([container([
        text(`### Your ${view.title}\nTotal: **${multiplierValue(kind, m.total)}**${capped}`),
        separator(),
        text(shown.length ? shown.join('\n') : `-# ${view.empty}`),
        separator(),
        text(`-# Page ${fmt(current + 1)} of ${fmt(pages)}`),
        row(stringSelect({
            id: cid('mult', 'kind', ownerId),
            placeholder: 'Choose a multiplier',
            options: MULTIPLIER_KINDS.map((k) => ({ label: MULTIPLIER_VIEWS[k].option, value: k, description: MULTIPLIER_VIEWS[k].description, default: k === kind })),
        })),
        pagerRow({
            back: cid('mult', 'page', ownerId, kind, current - 1, 'b'),
            refresh: cid('mult', 'page', ownerId, kind, current, 'r'),
            next: cid('mult', 'page', ownerId, kind, current + 1, 'n'),
            page: current,
            pages,
        }),
    ], { accent: Colors.gold })]);
}

export const multipliers = {
    name: 'multipliers',
    description: 'See every bonus boosting your coins, XP and luck.',
    async run(ctx) {
        await ctx.reply(multipliersView(ctx.app, { ownerId: ctx.userId }));
    },
    components: {
        async mult(ctx, { action, args }) {
            const [ownerId, rawKind, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'multipliers'));
            if (action === 'kind') {
                const kind = MULTIPLIER_KINDS.includes(ctx.values[0]) ? ctx.values[0] : 'coins';
                return ctx.update(multipliersView(ctx.app, { ownerId, kind }));
            }
            const kind = MULTIPLIER_KINDS.includes(rawKind) ? rawKind : 'coins';
            return ctx.update(multipliersView(ctx.app, { ownerId, kind, page: intArg(rawPage, { max: 100 }) }));
        },
    },
};

// ── /currencylog ────────────────────────────────────────────────────────────

const LOG_PER_PAGE = 5;
const LOG_LINES_PER_ENTRY = 6;
const LOG_BUDGET = 3300;

/** Ledger kinds that came from running a command, shown as "Command: <name>". */
const COMMAND_KINDS = {
    deposit: 'deposit', withdraw: 'withdraw', beg: 'beg', search: 'search', crime: 'crime', 'crime fine': 'crime',
    dig: 'dig', fish: 'fish', hunt: 'hunt', postmemes: 'postmemes', trivia: 'trivia', 'high-low': 'highlow',
    slots: 'slots', 'snake eyes': 'snakeeyes', work: 'work', adventure: 'adventure', 'adventure start': 'adventure',
    crafting: 'craft', 'shop purchase': 'shop', 'sold items': 'shop',
    'shared coins': 'friends', 'received coins': 'friends', 'shared items': 'friends', 'received items': 'friends',
};
const REWARD_TITLES = {
    daily: 'Daily Command', 'daily login reward': 'Daily Login Reward', weekly: 'Weekly Command', monthly: 'Monthly Command',
    'level up': 'Level Up', achievement: 'Achievement Reward', prestige: 'Prestige', 'prestige reward': 'Prestige Reward',
    'admin grant': 'Admin Grant', 'admin revoke': 'Admin Revoke',
};
const CURRENCY_NAMES = { gems: ['gems', 'Gems'], fish_tokens: ['fishToken', 'Fish Tokens'], skin_fragments: ['skinFragments', 'Skin Fragments'] };

function logTitle(game, e, details) {
    if (COMMAND_KINDS[e.kind]) return `Command: ${COMMAND_KINDS[e.kind]}`;
    if (REWARD_TITLES[e.kind]) return REWARD_TITLES[e.kind];
    if (e.kind === 'item use') return `Item Use: ${game.catalog.itemById.get(details.item)?.name ?? 'Item'}`;
    const legacy = /^(?:used|opened) (.+)$/.exec(e.kind); // entries written before item uses were merged
    if (legacy) return `Item Use: ${legacy[1]}`;
    return e.kind.charAt(0).toUpperCase() + e.kind.slice(1);
}

const signed = (n, label) => `${n < 0 ? '- ' : ''}${label}`;

function logLines(game, e, details) {
    const context = (details.context ?? []).map((c) => escapeMarkdown(truncate(String(c), 60)));
    if (e.counterparty) context.push(e.kind.startsWith('admin') ? `by <@${e.counterparty}>` : `with <@${e.counterparty}>`);
    const values = [];
    if (e.wallet_delta) values.push(signed(e.wallet_delta, `${coins(Math.abs(e.wallet_delta))} in pocket`));
    if (e.bank_delta) values.push(signed(e.bank_delta, `${coins(Math.abs(e.bank_delta))} in bank`));
    for (const it of JSON.parse(e.items)) values.push(signed(it.qty, itemLabel(game.catalog, it.id, Math.abs(it.qty))));
    for (const [currency, amount] of Object.entries(JSON.parse(e.currencies))) {
        const [emoji, name] = CURRENCY_NAMES[currency] ?? [null, currency];
        values.push(signed(amount, `${fmt(Math.abs(amount))} ${emoji ? `${emojis.ui(emoji)} ` : ''}${name}`));
    }
    if (details.bankSpace) values.push(`${coins(details.bankSpace)} bank space`);
    if (details.xp) values.push(`${fmt(details.xp)} XP`);
    for (const effect of details.effects ?? []) values.push(`${effect.label} for ${duration(effect.durationMs)}`);
    for (const t of [details.title ?? []].flat()) values.push(`'${escapeMarkdown(truncate(t, 40))}' Title`);
    const shown = values.length > LOG_LINES_PER_ENTRY ? [...values.slice(0, LOG_LINES_PER_ENTRY - 1), `…and ${fmt(values.length - LOG_LINES_PER_ENTRY + 1)} more`] : values;
    return [...context, ts(e.created_at), ...shown];
}

function logEntry(game, e) {
    let details = {};
    try {
        details = JSON.parse(e.details ?? '{}') ?? {};
    } catch {
        details = {};
    }
    return `**${escapeMarkdown(truncate(logTitle(game, e, details), 60))}**\n${tree(logLines(game, e, details))}`;
}

function logView(app, { ownerId, filter = 'all', page = 0 }) {
    const { game } = app;
    const total = game.economy.ledgerCount(ownerId, { filter });
    const pages = Math.max(1, Math.ceil(total / LOG_PER_PAGE));
    const current = Math.min(Math.max(0, page), pages - 1);
    const entries = game.economy.ledger(ownerId, { limit: LOG_PER_PAGE, offset: current * LOG_PER_PAGE, filter }).map((e) => logEntry(game, e));
    // Never exceed the text budget, whatever the entries contain.
    let used = 0;
    const fitted = [];
    for (const entry of entries) {
        if (fitted.length && used + entry.length + 1 > LOG_BUDGET) break;
        fitted.push(entry);
        used += entry.length + 1;
    }
    if (fitted.length < entries.length) fitted.push(`-# …${entries.length - fitted.length} more on this page were too long to show.`);
    const empty = filter === 'all' ? '-# No transactions yet.' : '-# No transactions match this filter.';
    return v2([container([
        text('### Currency Log'),
        separator(),
        text(fitted.length ? fitted.join('\n') : empty),
        separator(),
        text(`-# Page ${fmt(current + 1)} of ${fmt(pages)}`),
        row(stringSelect({
            id: cid('log', 'filter', ownerId),
            placeholder: 'Filter transactions',
            options: Object.entries(LEDGER_FILTERS).map(([value, f]) => ({ label: f.label, value, default: value === filter })),
        })),
        pagerRow({
            back: cid('log', 'page', ownerId, filter, current - 1, 'b'),
            refresh: cid('log', 'page', ownerId, filter, current, 'r'),
            next: cid('log', 'page', ownerId, filter, current + 1, 'n'),
            page: current,
            pages,
        }),
    ], { accent: Colors.neutral })]);
}

export const currencylog = {
    name: 'currencylog',
    description: 'See every coin and item that moved in or out of your account.',
    async run(ctx) {
        await ctx.reply({ ...logView(ctx.app, { ownerId: ctx.userId }), ephemeral: true });
    },
    components: {
        async log(ctx, { action, args }) {
            const [ownerId, rawFilter, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'currencylog'));
            if (action === 'filter') {
                const filter = LEDGER_FILTERS[ctx.values[0]] ? ctx.values[0] : 'all';
                return ctx.update(logView(ctx.app, { ownerId, filter }));
            }
            const filter = LEDGER_FILTERS[rawFilter] ? rawFilter : 'all';
            return ctx.update(logView(ctx.app, { ownerId, filter, page: intArg(rawPage, { max: 1000 }) }));
        },
    },
};
