import { cid, intArg } from '../framework/customId.js';
import { button, container, row, separator, stringSelect, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, duration, escapeMarkdown, fmt, ts } from '../ui/format.js';
import { cooldownMessage, errorMessage, expiredMessage, notYourMenu } from '../ui/messages.js';
import { fill, itemLabel } from '../ui/views.js';
import { Colors } from '../ui/theme.js';
import { TRIVIA_ANSWER_MS } from '../game/income.js';

const V2_FLAG = 1 << 15;
const ACCENT = { success: Colors.success, special: Colors.gold, fail: Colors.danger, fined: Colors.danger, both: Colors.success, coins: Colors.success, item: Colors.success, viral: Colors.gold, good: Colors.success, ok: Colors.info, flop: Colors.danger, dead: Colors.danger };

export function replyCooldown(ctx, command, readyAt, key = command) {
    const game = ctx.app.game;
    const pair = game.catalog.settings.cooldowns[key];
    return ctx.reply(cooldownMessage({
        command,
        readyAt,
        defaultMs: pair ? pair[0] * 1000 : 0,
        premiumMs: pair ? pair[1] * 1000 : 0,
        isPremium: game.effects.isPremium(game.users.get(ctx.userId)),
    }));
}

/** "-# Multi Bonus: +381%", with the extra coins it paid when there were any. */
export function bonusLine(percent, bonus = 0) {
    return `-# Multi Bonus: +${fmt(percent)}%${bonus > 0 ? ` (${coins(bonus)})` : ''}`;
}

/** The user's coin multiplier, for results that paid nothing (so the bonus line still shows what they have). */
const coinPercent = (game, userId, r) => (r.coins ? r.percent : game.multipliers.compute(userId, 'coins').total);

// ── /beg ────────────────────────────────────────────────────────────────────

export const beg = {
    name: 'beg',
    description: 'Beg strangers for a few coins.',
    async run(ctx) {
        const game = ctx.app.game;
        const r = game.income.beg(ctx.userId);
        if (!r.ok) return replyCooldown(ctx, 'beg', r.readyAt);
        const footer = r.outcome === 'fail' ? `-# ${r.remark}` : bonusLine(r.percent, r.bonus);
        return ctx.reply(v2([container([
            text(`### ${escapeMarkdown(r.persona.name)}\n${fill(game.catalog, r.template, r)}`),
            separator(),
            text(footer),
        ], { accent: ACCENT[r.outcome] })]));
    },
};

// ── /search and /crime (pick one of three) ──────────────────────────────────

function choiceButtons(ns, ownerId, sessionId, options, { picked = null, success = false, disabled = false } = {}) {
    return row(...options.map((o) => button({
        id: cid(ns, 'pick', ownerId, sessionId, o.id),
        label: o.name,
        style: picked === o.id ? (success ? 'success' : 'danger') : 'secondary',
        disabled,
    })));
}

/** The question with its three buttons; `note` replaces them with a closing line (timeouts). */
function choicePrompt({ heading, subtitle, buttons, note }) {
    const parts = [text(`### ${heading}\n-# ${subtitle}`), separator()];
    if (note) parts.push(text(note), separator());
    parts.push(buttons);
    return v2([container(parts, { accent: note ? Colors.neutral : Colors.info })]);
}

function choiceCommand({ name, description, ns, start, pick, heading, subtitle, resultHeading, timeout, optionsOf, lookup }) {
    return {
        name,
        description,
        async run(ctx) {
            const game = ctx.app.game;
            const r = start(game, ctx.userId);
            if (!r.ok) return replyCooldown(ctx, name, r.readyAt);
            const options = optionsOf(r);
            const { applicationId, token, userId } = ctx;
            await ctx.reply(choicePrompt({ heading: heading(userId), subtitle, buttons: choiceButtons(ns, userId, r.sessionId, options) }));
            ctx.app.later(r.expiresAt - game.now() + 500, async () => {
                if (!game.sessions.take(r.sessionId, userId, name)) return;
                const view = choicePrompt({
                    heading: heading(userId),
                    subtitle,
                    note: game.rng.pick(timeout(game)),
                    buttons: choiceButtons(ns, userId, r.sessionId, options, { disabled: true }),
                });
                await ctx.api.editOriginalResponse(applicationId, token, { flags: V2_FLAG, components: view.components });
            });
        },
        components: {
            async [ns](ctx, { args }) {
                const [ownerId, sessionId, optionId] = args;
                if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, name));
                const game = ctx.app.game;
                const r = pick(game, ownerId, sessionId, optionId);
                if (!r) return ctx.reply(expiredMessage(name));
                const options = r.options.map((id) => lookup(game, id));
                const success = r.outcome === 'success' || r.outcome === 'special';
                const lines = [fill(game.catalog, r.template, r)];
                if (r.extra) lines.push(fill(game.catalog, r.extra, r));
                return ctx.update(v2([container([
                    text(`### ${resultHeading(ownerId, r)}\n${lines.join('\n')}`),
                    separator(),
                    text(bonusLine(coinPercent(game, ownerId, r), r.bonus)),
                    separator(),
                    choiceButtons(ns, ownerId, sessionId, options, { picked: optionId, success, disabled: true }),
                ], { accent: ACCENT[r.outcome] })]));
            },
        },
    };
}

export const search = choiceCommand({
    name: 'search',
    description: 'Search a random spot for coins and items.',
    ns: 'search',
    heading: (userId) => `<@${userId}>, where do you want to search?`,
    subtitle: 'Pick a spot below to start searching it!',
    timeout: (game) => game.catalog.search.timeout,
    start: (game, userId) => game.income.searchStart(userId),
    pick: (game, userId, sessionId, id) => game.income.searchPick(userId, sessionId, id),
    optionsOf: (r) => r.locations,
    lookup: (game, id) => game.catalog.searchById.get(id),
    resultHeading: (userId, r) => `<@${userId}> searched ${r.location.where}`,
});

export const crime = choiceCommand({
    name: 'crime',
    description: 'Commit a (fictional) crime for big coins, at a risk.',
    ns: 'crime',
    heading: (userId) => `<@${userId}>, which crime do you want to commit?`,
    subtitle: 'Pick one below to commit it!',
    timeout: (game) => game.catalog.crime.timeout,
    start: (game, userId) => game.income.crimeStart(userId),
    pick: (game, userId, sessionId, id) => game.income.crimePick(userId, sessionId, id),
    optionsOf: (r) => r.crimes,
    lookup: (game, id) => game.catalog.crimeById.get(id),
    resultHeading: (userId, r) => `<@${userId}> committed ${r.crime.name}`,
});

// ── /dig /fish /hunt ────────────────────────────────────────────────────────

function gatherCommand(kind, description) {
    return {
        name: kind,
        description,
        async run(ctx) {
            const game = ctx.app.game;
            const r = game.income.gather(ctx.userId, kind);
            if (!r.ok) return replyCooldown(ctx, kind, r.readyAt);
            const g = game.catalog.gathering[kind];
            const footer = [];
            if (r.tokens) footer.push(`-# +${fmt(r.tokens)} ${emojis.ui('fishToken')} Fish Tokens`);
            if (r.coins) footer.push(bonusLine(r.percent, r.bonus));
            if (r.broke) footer.push(`-# ${g.breakText.replace('{tool}', game.catalog.itemById.get(r.broke).name)}`);
            const parts = [text(fill(game.catalog, r.template, r))];
            if (footer.length) parts.push(separator(), text(footer.join('\n')));
            return ctx.reply(v2([container(parts, { accent: ACCENT[r.outcome] ?? Colors.info })]));
        },
    };
}

export const dig = gatherCommand('dig', 'Dig for buried coins and critters (needs a shovel).');
export const fish = gatherCommand('fish', 'Cast a line for fish, loot and fish tokens (needs a fishing pole).');
export const hunt = gatherCommand('hunt', 'Hunt for animals to sell (needs a hunting bow).');

// ── /postmemes (two selects and a Post button) ──────────────────────────────

const PROMPT_TTL_MS = 60_000;
const none = (value) => (value === '-' ? null : value);

function platformSelect(pm, { ownerId, sessionId, platform, style, disabled }) {
    return row(stringSelect({
        id: cid('pm', 'plat', ownerId, sessionId, style ?? '-'),
        placeholder: 'Choose a platform',
        disabled,
        options: pm.platforms.map((p) => ({ label: p.name, value: p.id, description: p.description, default: p.id === platform })),
    }));
}

function styleSelect(pm, { ownerId, sessionId, platform, style, disabled }) {
    return row(stringSelect({
        id: cid('pm', 'style', ownerId, sessionId, platform ?? '-'),
        placeholder: 'Choose a meme type',
        disabled,
        options: pm.styles.map((s) => ({ label: s.name, value: s.id, description: s.description, default: s.id === style })),
    }));
}

const postButton = ({ ownerId, sessionId, platform, style, disabled }) =>
    row(button({ id: cid('pm', 'post', ownerId, sessionId, platform ?? '-', style ?? '-'), label: 'Post', style: 'primary', disabled: disabled || !platform || !style }));

/** The prompt. With `note` (a timeout), everything is disabled and the note explains why. */
function memePrompt(game, { ownerId, sessionId, platform = null, style = null, note = null }) {
    const pm = game.catalog.postmemes;
    const banned = duration(game.catalog.settings.cooldowns.postmemes_dead[0] * 1000);
    const state = { ownerId, sessionId, platform, style, disabled: Boolean(note) };
    const parts = [
        text(`### <@${ownerId}>, pick a platform and a meme type!\nPost something people love and you'll earn coins, maybe even loot. Post a dead meme, though, and you can't post again for **${banned}**!`),
        separator(),
    ];
    if (note) parts.push(text(note), separator());
    parts.push(platformSelect(pm, state), styleSelect(pm, state), postButton(state));
    return v2([container(parts, { accent: note ? Colors.neutral : Colors.info })]);
}

function memeResult(game, r, { ownerId, sessionId }) {
    const sub = (t) => t.replaceAll('{platform}', r.platform.name).replaceAll('{style}', r.style.name).replaceAll('{unit}', r.platform.unit);
    const lines = [`### ${escapeMarkdown(sub(r.headline))}`, sub(r.template)];
    const received = [];
    if (r.coins) received.push(`- ${coins(r.coins)}`);
    if (r.item) received.push(`- ${itemLabel(game.catalog, r.item.id, r.item.qty)}`);
    if (received.length) lines.push('', '**You Received:**', ...received);
    if (r.outcome === 'dead') lines.push('', `**You posted a dead meme, so you can't post another one until ${ts(r.readyAt)}.**`);
    if (r.broke) lines.push('-# Your **Laptop** overheated and died. Get a new one from `/shop` or `/craft`.');
    const parts = [text(lines.join('\n')), separator()];
    if (r.coins) parts.push(text(bonusLine(r.percent, r.bonus)), separator());
    const state = { ownerId, sessionId, platform: r.platform.id, style: r.style.id, disabled: true };
    parts.push(styleSelect(game.catalog.postmemes, state), postButton(state));
    return v2([container(parts, { accent: ACCENT[r.outcome] })]);
}

export const postmemes = {
    name: 'postmemes',
    description: 'Post a meme online and hope it goes viral (needs a laptop).',
    async run(ctx) {
        const game = ctx.app.game;
        if (!game.inventory.has(ctx.userId, 'laptop')) {
            return ctx.reply(errorMessage('You need a **Laptop** to post memes. Buy one in `/shop` or craft one with `/craft`.', 'Missing tool'));
        }
        const ready = game.cooldowns.readyAt(ctx.userId, 'postmemes');
        if (ready && !game.effects.isGodMode(game.users.get(ctx.userId))) return replyCooldown(ctx, 'postmemes', ready);
        const { applicationId, token, userId } = ctx;
        const sessionId = game.sessions.create(userId, 'postmemes', {}, PROMPT_TTL_MS);
        await ctx.reply(memePrompt(game, { ownerId: userId, sessionId }));
        ctx.app.later(PROMPT_TTL_MS + 500, async () => {
            if (!game.sessions.take(sessionId, userId, 'postmemes')) return;
            const view = memePrompt(game, { ownerId: userId, sessionId, note: game.rng.pick(game.catalog.postmemes.timeout) });
            await ctx.api.editOriginalResponse(applicationId, token, { flags: V2_FLAG, components: view.components });
        });
    },
    components: {
        async pm(ctx, { action, args }) {
            const [ownerId, sessionId, a, b] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'postmemes'));
            const game = ctx.app.game;
            const pm = game.catalog.postmemes;
            if (action === 'plat' || action === 'style') {
                if (!game.sessions.get(sessionId, ownerId, 'postmemes')) return ctx.reply(expiredMessage('postmemes'));
                const platform = action === 'plat' ? ctx.values[0] : none(a);
                const style = action === 'style' ? ctx.values[0] : none(a);
                const known = (!platform || pm.platforms.some((p) => p.id === platform)) && (!style || pm.styles.some((s) => s.id === style));
                if (!known) return ctx.reply(expiredMessage('postmemes'));
                return ctx.update(memePrompt(game, { ownerId, sessionId, platform, style }));
            }
            if (action === 'post') {
                const r = game.income.postmeme(ownerId, a, b, { sessionId });
                if (r.expired) return ctx.reply(expiredMessage('postmemes'));
                if (!r.ok) return replyCooldown(ctx, 'postmemes', r.readyAt);
                return ctx.update(memeResult(game, r, { ownerId, sessionId }));
            }
            return ctx.reply(expiredMessage('postmemes'));
        },
    },
};

// ── /trivia ─────────────────────────────────────────────────────────────────

function triviaView({ ownerId, sessionId, q, answers, deadline, result }) {
    const header = `### ${escapeMarkdown(q.question)}`;
    const meta = `-# ${escapeMarkdown(q.category)} · ${q.difficulty}${result ? '' : ` · answer ${ts(deadline)}`}`;
    const lines = [header, meta];
    if (result) lines.push('', ...result.lines);
    const buttonsRow = row(...answers.map((a, i) => {
        let style = result ? 'secondary' : 'primary';
        if (result && i === result.correctIndex) style = 'success';
        else if (result && i === result.chosen && !result.correct) style = 'danger';
        return button({ id: cid('trivia', 'ans', ownerId, sessionId, i), label: a.slice(0, 80), style, disabled: Boolean(result) });
    }));
    const parts = [text(lines.join('\n')), separator(), buttonsRow];
    if (q.source) parts.push(text('-# Question from the Open Trivia Database (CC BY-SA 4.0)'));
    const accent = !result ? Colors.info : result.correct ? Colors.success : Colors.danger;
    return v2([container(parts, { accent })]);
}

export const trivia = {
    name: 'trivia',
    description: 'Answer a trivia question in 15 seconds for coins.',
    async run(ctx) {
        const game = ctx.app.game;
        const q = ctx.app.trivia.next();
        const r = game.income.triviaStart(ctx.userId, q);
        if (!r.ok) return replyCooldown(ctx, 'trivia', r.readyAt);
        await ctx.reply(triviaView({ ownerId: ctx.userId, sessionId: r.sessionId, q, answers: r.answers, deadline: r.deadline }));
        const { applicationId, token, userId } = ctx;
        ctx.app.later(TRIVIA_ANSWER_MS + 1000, async () => {
            const session = game.sessions.take(r.sessionId, userId, 'trivia');
            if (!session) return;
            const correct = session.data.correctIndex;
            const result = { correct: false, correctIndex: correct, chosen: -1, lines: [`⏰ Time's up! The answer was **${escapeMarkdown(r.answers[correct])}**.`] };
            await ctx.api.editOriginalResponse(applicationId, token, { flags: 1 << 15, components: triviaView({ ownerId: userId, sessionId: r.sessionId, q, answers: r.answers, result }).components });
        });
    },
    components: {
        async trivia(ctx, { args }) {
            const [ownerId, sessionId, rawIndex] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'trivia'));
            const game = ctx.app.game;
            const r = game.income.triviaAnswer(ownerId, sessionId, intArg(rawIndex, { max: 3 }));
            if (!r) return ctx.reply(expiredMessage('trivia'));
            const q = r.q ?? { question: 'Trivia', category: 'General', difficulty: '' };
            const answer = escapeMarkdown(r.answers[r.correctIndex]);
            const lines = [];
            if (r.timedOut) lines.push(`⏰ Too slow! The answer was **${answer}**.`);
            else if (r.correct) {
                lines.push(`✅ Correct! You earned **${coins(r.coins)}**${r.item ? ` and **${itemLabel(game.catalog, r.item.id, r.item.qty)}**` : ''}.`);
                lines.push(`-# Answered in ${(r.elapsed / 1000).toFixed(1)}s`);
                const m = multiplierLine(r);
                if (m) lines.push(m);
            } else lines.push(`❌ Wrong! The answer was **${answer}**.`);
            return ctx.update(triviaView({ ownerId, sessionId, q, answers: r.answers, result: { ...r, lines } }));
        },
    },
};

// ── /highlow ────────────────────────────────────────────────────────────────

const GUESSES = [
    { id: 'lower', label: 'Lower' },
    { id: 'jackpot', label: 'JACKPOT!' },
    { id: 'higher', label: 'Higher' },
];

const HIGHLOW_TITLES = { playing: 'high-low game', won: 'winning high-low game', lost: 'losing high-low game', expired: 'expired high-low game' };

function highlowView({ ownerId, sessionId, state, body, footer, guess = null }) {
    const done = state !== 'playing';
    const buttonsRow = row(...GUESSES.map((g) => {
        let style = g.id === 'jackpot' ? 'secondary' : 'primary';
        if (done) style = guess === g.id ? (state === 'won' ? 'success' : 'danger') : 'secondary';
        return button({ id: cid('hl', 'guess', ownerId, sessionId, g.id), label: g.label, style, disabled: done });
    }));
    const accent = state === 'playing' ? Colors.info : state === 'won' ? (guess === 'jackpot' ? Colors.gold : Colors.success) : state === 'expired' ? Colors.neutral : Colors.danger;
    return v2([container([
        text(`### <@${ownerId}>'s ${HIGHLOW_TITLES[state]}\n${body}`),
        separator(),
        text(footer),
        separator(),
        buttonsRow,
    ], { accent })]);
}

export const highlow = {
    name: 'highlow',
    description: 'Guess whether a secret number is higher or lower than the hint.',
    async run(ctx) {
        const game = ctx.app.game;
        const r = game.gambling.highlowStart(ctx.userId);
        if (!r.ok) return replyCooldown(ctx, 'highlow', r.readyAt);
        const { applicationId, token, userId } = ctx;
        await ctx.reply(highlowView({
            ownerId: userId,
            sessionId: r.sessionId,
            state: 'playing',
            body: `I'm thinking of a secret number between **1** and **100**.\nIs it *higher* or *lower* than **${r.hint}**?`,
            footer: '-# Think it is exactly the same number? Press JACKPOT!',
        }));
        ctx.app.later(30_500, async () => {
            const session = game.sessions.take(r.sessionId, userId, 'highlow');
            if (!session) return;
            const view = highlowView({
                ownerId: userId,
                sessionId: r.sessionId,
                state: 'expired',
                body: `Time's up! Your hint was **${session.data.hint}** and the secret number was **${session.data.secret}**.`,
                footer: `-# ${game.catalog.highlow.timeout}`,
            });
            await ctx.api.editOriginalResponse(applicationId, token, { flags: V2_FLAG, components: view.components });
        });
    },
    components: {
        async hl(ctx, { args }) {
            const [ownerId, sessionId, guess] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'highlow'));
            if (!GUESSES.some((g) => g.id === guess)) return ctx.reply(expiredMessage('highlow'));
            const r = ctx.app.game.gambling.highlowGuess(ownerId, sessionId, guess);
            if (!r) return ctx.reply(expiredMessage('highlow'));
            const reveal = `Your hint was **${r.hint}**. The secret number was **${r.secret}**.`;
            if (r.won) {
                const body = r.guess === 'jackpot' ? `**JACKPOT! You won ${coins(r.reward)}**! The secret number was exactly **${r.secret}**.` : `**You won ${coins(r.reward)}**! ${reveal}`;
                return ctx.update(highlowView({ ownerId, sessionId, state: 'won', guess, body, footer: bonusLine(r.percent, r.bonus) }));
            }
            return ctx.update(highlowView({ ownerId, sessionId, state: 'lost', guess, body: `**You lost!** ${reveal}`, footer: `-# ${r.remark}` }));
        },
    },
};
