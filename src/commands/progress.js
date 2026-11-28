import { opt } from '../framework/commands.js';
import { cid, intArg } from '../framework/customId.js';
import { UserError } from '../errors.js';
import { button, container, row, separator, stringSelect, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, coinsDelta, escapeMarkdown, fmt, percent, progressBar, ts, tree, truncate } from '../ui/format.js';
import { errorMessage, infoMessage, notYourMenu, successMessage } from '../ui/messages.js';
import { currencyLabel, itemLabel, pagerRow, rewardLines } from '../ui/views.js';
import { Colors } from '../ui/theme.js';
import { levelRewards, MAX_LEVEL, xpForNextLevel } from '../game/data/levels.js';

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
        const q = ctx.focused.value.toLowerCase();
        await ctx.autocomplete(ctx.app.game.titles.list(ctx.userId).filter((t) => t.title.toLowerCase().includes(q)).map((t) => ({ name: t.title, value: t.title })));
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

export const multipliers = {
    name: 'multipliers',
    description: 'See every bonus boosting your coin rewards.',
    async run(ctx) {
        const game = ctx.app.game;
        const m = game.multipliers.compute(ctx.userId);
        const lines = m.sources.map((s) => `\` +${s.value}% \` ${escapeMarkdown(s.name)}`);
        await ctx.reply(v2([container([
            text(`### Coin Multipliers\n-# Total: **+${m.total}%**${m.capped ? ` (capped, raw +${m.raw}%)` : ''}`),
            separator(),
            text(lines.length ? lines.join('\n') : '-# No active multipliers yet.'),
            separator(),
            text('-# Boost it with a job, badges, levels, prestige, Premium or a Lucky Clover. Applies to /beg, /search, /crime, /dig, /fish, /hunt, /postmemes, /trivia and /highlow.'),
        ], { accent: Colors.gold })]));
    },
};

// ── /currencylog ────────────────────────────────────────────────────────────

const LOG_PER_PAGE = 5;
const LOG_LINES_PER_ENTRY = 5;
const LOG_BUDGET = 3300;

function logView(app, { ownerId, page = 0 }) {
    const { game } = app;
    const total = game.economy.ledgerCount(ownerId);
    const pages = Math.max(1, Math.ceil(total / LOG_PER_PAGE));
    const current = Math.min(Math.max(0, page), pages - 1);
    const entries = game.economy.ledger(ownerId, { limit: LOG_PER_PAGE, offset: current * LOG_PER_PAGE }).map((e) => {
        const lines = [];
        if (e.wallet_delta) lines.push(`${coinsDelta(e.wallet_delta)} wallet`);
        if (e.bank_delta) lines.push(`${coinsDelta(e.bank_delta)} bank`);
        for (const it of JSON.parse(e.items)) lines.push(`${it.qty > 0 ? '+' : '-'}${itemLabel(game.catalog, it.id, Math.abs(it.qty))}`);
        for (const [c, v] of Object.entries(JSON.parse(e.currencies))) lines.push(`${v > 0 ? '+' : '-'}${currencyLabel(c, Math.abs(v))}`);
        if (e.counterparty) lines.push(`with <@${e.counterparty}>`);
        const shown = lines.length > LOG_LINES_PER_ENTRY ? [...lines.slice(0, LOG_LINES_PER_ENTRY - 1), `…and ${lines.length - LOG_LINES_PER_ENTRY + 1} more`] : lines;
        return `**${escapeMarkdown(truncate(e.kind, 40))}** · ${ts(e.created_at)}${shown.length ? `\n${tree(shown)}` : ''}`;
    });
    // Never exceed the text budget, whatever the entries contain.
    let used = 0;
    const fitted = [];
    for (const entry of entries) {
        if (fitted.length && used + entry.length + 1 > LOG_BUDGET) break;
        fitted.push(entry);
        used += entry.length + 1;
    }
    if (fitted.length < entries.length) fitted.push(`-# …${entries.length - fitted.length} more on this page were too long to show.`);
    return v2([container([
        text(`### Currency Log\n-# Your latest ${fmt(Math.min(total, game.catalog.settings.ledger.keepPerUser))} transactions`),
        separator(),
        text(fitted.length ? fitted.join('\n') : '-# No transactions yet.'),
        separator(),
        text(`-# Page ${current + 1} of ${pages}`),
        pagerRow({
            back: cid('log', 'page', ownerId, current - 1, 'b'),
            refresh: cid('log', 'page', ownerId, current, 'r'),
            next: cid('log', 'page', ownerId, current + 1, 'n'),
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
        async log(ctx, { args }) {
            const [ownerId, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'currencylog'));
            return ctx.update(logView(ctx.app, { ownerId, page: intArg(rawPage, { max: 1000 }) }));
        },
    },
};

