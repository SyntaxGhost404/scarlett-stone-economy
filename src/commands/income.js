import { cid, intArg } from '../framework/customId.js';
import { button, container, label, modal, radioGroup, row, separator, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, escapeMarkdown, fmt, possessive, safeName, ts } from '../ui/format.js';
import { cooldownMessage, errorMessage, expiredMessage, notYourMenu } from '../ui/messages.js';
import { fill, itemLabel, multiplierLine } from '../ui/views.js';
import { Colors } from '../ui/theme.js';
import { TRIVIA_ANSWER_MS } from '../game/income.js';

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

function card(title, lines, accent) {
    return v2([container([text([`### ${title}`, ...lines.filter(Boolean)].join('\n'))], { accent })]);
}

// ── /beg ────────────────────────────────────────────────────────────────────

export const beg = {
    name: 'beg',
    description: 'Beg strangers for a few coins.',
    async run(ctx) {
        const game = ctx.app.game;
        const r = game.income.beg(ctx.userId);
        if (!r.ok) return replyCooldown(ctx, 'beg', r.readyAt);
        const lines = [fill(game.catalog, r.template, r)];
        if (r.outcome === 'special') lines.push('-# A rare stroke of luck!');
        lines.push(multiplierLine(r));
        return ctx.reply(card(escapeMarkdown(r.persona.name), lines, ACCENT[r.outcome]));
    },
};

// ── /search and /crime (pick one of three) ──────────────────────────────────

function choiceView({ title, subtitle, ns, ownerId, sessionId, options, expiresAt, picked, resultLines, accent = Colors.info, success }) {
    const buttonsRow = row(...options.map((o) => {
        let style = 'secondary';
        if (picked === o.id) style = success ? 'success' : 'danger';
        return button({ id: cid(ns, 'pick', ownerId, sessionId, o.id), label: o.name, style, disabled: Boolean(picked) || Boolean(resultLines) });
    }));
    const lines = resultLines ?? [subtitle, `-# Choose ${ts(expiresAt)}.`];
    return v2([container([text([`### ${title}`, ...lines.filter(Boolean)].join('\n')), separator(), buttonsRow], { accent })]);
}

function choiceCommand({ name, description, ns, start, pick, title, subtitle, resultTitle, timeoutLines, optionsOf, lookup }) {
    return {
        name,
        description,
        async run(ctx) {
            const game = ctx.app.game;
            const r = start(game, ctx.userId);
            if (!r.ok) return replyCooldown(ctx, name, r.readyAt);
            const options = optionsOf(r);
            await ctx.reply(choiceView({ title, subtitle, ns, ownerId: ctx.userId, sessionId: r.sessionId, options, expiresAt: r.expiresAt }));
            const { applicationId, token, userId } = ctx;
            ctx.app.later(r.expiresAt - game.now() + 500, async () => {
                if (!game.sessions.take(r.sessionId, userId, name)) return;
                await ctx.api.editOriginalResponse(applicationId, token, {
                    flags: 1 << 15,
                    components: choiceView({ title, ns, ownerId: userId, sessionId: r.sessionId, options, resultLines: timeoutLines, accent: Colors.neutral }).components,
                });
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
                if (r.item && r.outcome === 'success') lines.push(`-# You also found **${itemLabel(game.catalog, r.item.id, r.item.qty)}**!`);
                if (r.outcome === 'special') lines.push('-# A rare find!');
                lines.push(multiplierLine(r));
                return ctx.update(choiceView({
                    title: resultTitle(ctx, r),
                    ns,
                    ownerId,
                    sessionId,
                    options,
                    picked: optionId,
                    success,
                    resultLines: lines,
                    accent: ACCENT[r.outcome],
                }));
            },
        },
    };
}

export const search = choiceCommand({
    name: 'search',
    description: 'Search a random spot for coins and items.',
    ns: 'search',
    title: 'Where do you want to search?',
    subtitle: 'Pick a spot below to start searching.',
    timeoutLines: ['Nobody searched anywhere. The couch keeps its secrets.'],
    start: (game, userId) => game.income.searchStart(userId),
    pick: (game, userId, sessionId, id) => game.income.searchPick(userId, sessionId, id),
    optionsOf: (r) => r.locations,
    lookup: (game, id) => game.catalog.searchById.get(id),
    resultTitle: (ctx, r) => `${possessive(safeName(ctx.displayName))} search: ${r.location.name}`,
});

export const crime = choiceCommand({
    name: 'crime',
    description: 'Commit a (fictional) crime for big coins, at a risk.',
    ns: 'crime',
    title: 'Which crime do you want to commit?',
    subtitle: 'Choose wisely. Getting caught can cost you.',
    timeoutLines: ['You got cold feet and went home.'],
    start: (game, userId) => game.income.crimeStart(userId),
    pick: (game, userId, sessionId, id) => game.income.crimePick(userId, sessionId, id),
    optionsOf: (r) => r.crimes,
    lookup: (game, id) => game.catalog.crimeById.get(id),
    resultTitle: (ctx, r) => `${possessive(safeName(ctx.displayName))} crime: ${r.crime.name}`,
});

// ── /dig /fish /hunt ────────────────────────────────────────────────────────

const GATHER_TITLES = { dig: 'went digging', fish: 'went fishing', hunt: 'went hunting' };

function gatherCommand(kind, description) {
    return {
        name: kind,
        description,
        async run(ctx) {
            const game = ctx.app.game;
            const r = game.income.gather(ctx.userId, kind);
            if (!r.ok) return replyCooldown(ctx, kind, r.readyAt);
            const g = game.catalog.gathering[kind];
            const lines = [fill(game.catalog, r.template, r)];
            if (r.tokens) lines.push(`-# +${fmt(r.tokens)} ${emojis.ui('fishToken')} Fish Tokens`);
            lines.push(multiplierLine(r));
            if (r.broke) lines.push(`-# ${g.breakText.replace('{tool}', game.catalog.itemById.get(r.broke).name)}`);
            return ctx.reply(card(`${safeName(ctx.displayName)} ${GATHER_TITLES[kind]}`, lines, ACCENT[r.outcome] ?? Colors.info));
        },
    };
}

export const dig = gatherCommand('dig', 'Dig for buried coins and critters (needs a shovel).');
export const fish = gatherCommand('fish', 'Cast a line for fish, loot and fish tokens (needs a fishing pole).');
export const hunt = gatherCommand('hunt', 'Hunt for animals to sell (needs a hunting bow).');

// ── /postmemes (modal with radio groups) ────────────────────────────────────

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
        const pm = game.catalog.postmemes;
        return ctx.showModal(modal({
            id: cid('pm', 'post', ctx.userId),
            title: 'Post a meme',
            components: [
                text('Pick where to post and what kind of meme. Post a dead meme and you will be banned from posting for **3 minutes**!'),
                label({ label: 'Platform', component: radioGroup({ id: 'platform', options: pm.platforms.map((p) => ({ value: p.id, label: p.name, description: p.description })) }) }),
                label({ label: 'Meme style', component: radioGroup({ id: 'style', options: pm.styles.map((s) => ({ value: s.id, label: s.name, description: s.description })) }) }),
            ],
        }));
    },
    modals: {
        async pm(ctx, { args }) {
            const [ownerId] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'postmemes'));
            const game = ctx.app.game;
            const r = game.income.postmeme(ownerId, ctx.field('platform'), ctx.field('style'));
            if (!r.ok) return replyCooldown(ctx, 'postmemes', r.readyAt);
            const text0 = r.template.replaceAll('{platform}', `**${r.platform.name}**`).replaceAll('{style}', `*${r.style.name}*`);
            const lines = [text0];
            if (r.coins) lines.push(`You earned **${coins(r.coins)}**${r.item ? ` and **${itemLabel(game.catalog, r.item.id, r.item.qty)}**` : ''}.`);
            else if (r.item) lines.push(`You earned **${itemLabel(game.catalog, r.item.id, r.item.qty)}**.`);
            if (r.outcome === 'dead') lines.push(`**You can't post another meme until ${ts(r.readyAt)}.**`);
            lines.push(multiplierLine(r));
            if (r.broke) lines.push('-# Your **Laptop** overheated and died. Get a new one from `/shop` or `/craft`.');
            return ctx.reply(card(`${possessive(safeName(ctx.displayName))} meme post`, lines, ACCENT[r.outcome]));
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

function highlowView({ name, ownerId, sessionId, hint, result }) {
    const lines = [`### ${possessive(safeName(name))} High-Low game`];
    if (!result) {
        lines.push('I picked a secret number between **1** and **100**.', `Is it **higher** or **lower** than **${hint}**?`, '-# Think it is exactly the same? Hit JACKPOT for a huge prize.');
    } else {
        lines.push(...result.lines);
    }
    const buttonsRow = row(...GUESSES.map((g) => {
        let style = g.id === 'jackpot' ? 'secondary' : 'primary';
        if (result) style = result.guess === g.id ? (result.won ? 'success' : 'danger') : 'secondary';
        return button({ id: cid('hl', 'guess', ownerId, sessionId, g.id), label: g.label, style, disabled: Boolean(result) });
    }));
    const accent = !result ? Colors.info : result.won ? (result.guess === 'jackpot' ? Colors.gold : Colors.success) : Colors.danger;
    return v2([container([text(lines.join('\n')), separator(), buttonsRow], { accent })]);
}

export const highlow = {
    name: 'highlow',
    description: 'Guess whether a secret number is higher or lower than the hint.',
    async run(ctx) {
        const game = ctx.app.game;
        const r = game.gambling.highlowStart(ctx.userId);
        if (!r.ok) return replyCooldown(ctx, 'highlow', r.readyAt);
        const name = ctx.displayName;
        await ctx.reply(highlowView({ name, ownerId: ctx.userId, sessionId: r.sessionId, hint: r.hint }));
        const { applicationId, token, userId } = ctx;
        ctx.app.later(30_500, async () => {
            const session = game.sessions.take(r.sessionId, userId, 'highlow');
            if (!session) return;
            const result = { won: false, guess: null, lines: [`You took too long! The hint was **${session.data.hint}** and the secret number was **${session.data.secret}**.`] };
            await ctx.api.editOriginalResponse(applicationId, token, { flags: 1 << 15, components: highlowView({ name, ownerId: userId, sessionId: r.sessionId, hint: r.hint, result }).components });
        });
    },
    components: {
        async hl(ctx, { args }) {
            const [ownerId, sessionId, guess] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'highlow'));
            if (!GUESSES.some((g) => g.id === guess)) return ctx.reply(expiredMessage('highlow'));
            const r = ctx.app.game.gambling.highlowGuess(ownerId, sessionId, guess);
            if (!r) return ctx.reply(expiredMessage('highlow'));
            const lines = [];
            if (r.won && r.guess === 'jackpot') lines.push(`🎉 **JACKPOT!** The number was exactly **${r.secret}**!`, `You won **${coins(r.reward)}**!`);
            else if (r.won) lines.push(`You won **${coins(r.reward)}**!`, `The hint was **${r.hint}** and the secret number was **${r.secret}**.`);
            else lines.push('**You lost!**', `The hint was **${r.hint}** and the secret number was **${r.secret}**.`);
            return ctx.update(highlowView({ name: ctx.displayName, ownerId, sessionId, hint: r.hint, result: { ...r, lines } }));
        },
    },
};
