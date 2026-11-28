import { opt } from '../framework/commands.js';
import { cid, intArg } from '../framework/customId.js';
import { toMessageBody } from '../framework/context.js';
import { UserError } from '../errors.js';
import { button, classic, label, modal, row, textInput } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, fmt, getCurrencySymbol, possessive, safeName } from '../ui/format.js';
import { errorMessage, notYourMenu } from '../ui/messages.js';
import { Colors } from '../ui/theme.js';
import { SLOT_SYMBOLS, SNAKE_EYES } from '../game/gambling.js';
import { replyCooldown } from './income.js';

// The round is settled in one transaction before the first frame is shown; the animation is cosmetic.
// Frames are spaced so a spin stays within the per-message edit rate limit (first frame + 3 edits in 1.5 s).
const FRAME_MS = 500;
const SPIN_FRAMES = 2;
const ROLL_MS = 1_500;

const sym = (s) => emojis.of(s);
const blank = () => emojis.ui('blank');
const spacerLine = () => emojis.markup('EmptySpace', '​');
const DICE_FALLBACK = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];
const die = (n) => emojis.markup(`Dice${n}`, DICE_FALLBACK[n - 1]);
const signedCoins = (n) => `${getCurrencySymbol()} ${n > 0 ? '+' : ''}${fmt(n)}`;
const resultColor = (net) => (net > 0 ? Colors.success : net < 0 ? Colors.danger : Colors.neutral);

// ── /slots ──────────────────────────────────────────────────────────────────

function slotsMessage({ name, ownerId, bet, limits, grid, wallet, result = null }) {
    const lines = [
        `Pocket: **${coins(wallet)}**`,
        `Winnings: **${coins(result ? result.winnings : 0)}**`,
        `-# Net: **${signedCoins(result ? result.net : 0)}**`,
        spacerLine(),
        spacerLine(),
    ];
    grid.forEach((reel, i) => {
        const lead = i === 1 ? emojis.ui('payline') : blank();
        const tag = result && i === 1 && result.payout.multiplier ? ` \` ${result.payout.multiplier}x \`` : '';
        lines.push(`## ${lead} **[** ${reel.map(sym).join(' ')} **]**${tag}`);
    });
    lines.push(spacerLine(), spacerLine());
    const spinning = !result;
    return classic({
        embeds: [{
            title: `${possessive(safeName(name))} Slot Machine`,
            description: lines.join('\n'),
            color: spinning ? Colors.info : resultColor(result.net),
            footer: { text: `Bet: ${coins(bet)} | Min: ${coins(limits.min)} | Max: ${coins(limits.max)}` },
        }],
        components: [row(
            button({ id: cid('sl', 'again', ownerId, bet), label: 'Spin Again', style: 'primary', disabled: spinning }),
            button({ id: cid('sl', 'bet', ownerId), label: 'Change Bet', disabled: spinning }),
            button({ id: cid('sl', 'pay', ownerId), label: 'See Payouts', disabled: spinning }),
        )],
    });
}

function slotsPayouts() {
    const combos = SLOT_SYMBOLS.flatMap((s) => [
        { multiplier: s.pair, line: `${sym(s)}${sym(s)}${blank()} - ${s.pair}x` },
        { multiplier: s.triple, line: `${sym(s)}${sym(s)}${sym(s)} - ${s.triple}x` },
    ]).sort((a, b) => a.multiplier - b.multiplier);
    const top = Math.max(...SLOT_SYMBOLS.map((s) => s.triple));
    return classic({
        embeds: [{
            title: 'Slot Machine Payouts',
            description: [`-# **\` middle row pays \`** **\` any two matching symbols count \`** **\` up to ${top}x \`**`, '', ...combos.map((c) => c.line)].join('\n'),
            color: Colors.info,
        }],
        ephemeral: true,
    });
}

// ── /snakeeyes ──────────────────────────────────────────────────────────────

function snakeMessage({ name, ownerId, bet, wallet, result = null }) {
    const rolling = emojis.ui('dice');
    const faces = result ? result.dice.map(die).join(' ') : `${rolling} ${rolling}`;
    return classic({
        embeds: [{
            title: `${possessive(safeName(name))} Snake Eyes Game`,
            description: [
                `Pocket: **${coins(wallet)}**`,
                `Winnings: **${result ? signedCoins(result.net) : 'Rolling...'}**`,
                spacerLine(),
                `## ${blank()} ${faces}`,
                spacerLine(),
            ].join('\n'),
            color: result ? resultColor(result.net) : Colors.info,
            footer: { text: `Bet: ${coins(bet)} | Payouts: 1 eye (${SNAKE_EYES.one}x) 2 eyes (${SNAKE_EYES.both}x)` },
        }],
        components: [row(
            button({ id: cid('se', 'again', ownerId, bet), label: 'Roll Again', style: 'primary', disabled: !result }),
            button({ id: cid('se', 'bet', ownerId), label: 'Change Bet', disabled: !result }),
        )],
    });
}

// ── Shared round flow ───────────────────────────────────────────────────────

const GAMES = {
    sl: { command: 'slots', cooldown: 'slots', limits: (game) => game.catalog.settings.gambling.slots, play: (game, userId, bet) => game.gambling.slots(userId, bet) },
    se: { command: 'snakeeyes', cooldown: 'snakeeyes', limits: (game) => game.catalog.settings.gambling.snakeeyes, play: (game, userId, bet) => game.gambling.snakeEyes(userId, bet) },
};

const randomGrid = (rng) => [0, 1, 2].map(() => [0, 1, 2].map(() => rng.weighted(SLOT_SYMBOLS)));

/** Settles a round, shows the first frame as the response, then edits in the remaining frames one after another. */
async function play(ctx, ns, betInput, viaUpdate) {
    const game = ctx.app.game;
    const g = GAMES[ns];
    const result = g.play(game, ctx.userId, betInput);
    if (!result.ok) return replyCooldown(ctx, g.command, result.readyAt, g.cooldown);
    const base = { name: ctx.displayName, ownerId: ctx.userId, bet: result.bet, limits: g.limits(game) };
    const pocketDuringSpin = result.wallet - result.winnings;
    const frames = ns === 'sl'
        ? [...Array.from({ length: 1 + SPIN_FRAMES }, () => slotsMessage({ ...base, grid: randomGrid(game.rng), wallet: pocketDuringSpin })), slotsMessage({ ...base, grid: result.grid, wallet: result.wallet, result })]
        : [snakeMessage({ ...base, wallet: pocketDuringSpin }), snakeMessage({ ...base, wallet: result.wallet, result })];
    const delay = ns === 'sl' ? FRAME_MS : ROLL_MS;

    const first = frames.shift();
    if (viaUpdate) await ctx.update(first);
    else await ctx.reply(first);

    const { applicationId, token } = ctx;
    const next = () => {
        const frame = frames.shift();
        if (!frame) return;
        ctx.app.later(delay, async () => {
            try {
                await ctx.api.editOriginalResponse(applicationId, token, toMessageBody(frame, { edit: true }));
            } catch (err) {
                frames.splice(0, frames.length - 1); // skip the rest of the animation, still try to show the result
                throw err;
            } finally {
                next();
            }
        });
    };
    next();
    return undefined;
}

function betModal(ns, ownerId, limits) {
    return modal({
        id: cid(`${ns}m`, 'bet', ownerId),
        title: 'Change Bet Amount',
        components: [label({
            label: 'New Bet Amount',
            description: `Between ${fmt(limits.min)} and ${fmt(limits.max)} coins. Try 5k, 50% or max.`,
            component: textInput({ id: 'bet', placeholder: 'e.g. 500, 1k, max', min: 1, max: 32 }),
        })],
    });
}

function gamblingModule(ns, { description }) {
    const { command } = GAMES[ns];
    const guarded = async (ctx, fn) => {
        try {
            return await fn();
        } catch (err) {
            if (err instanceof UserError) return ctx.reply(errorMessage(err.message, err.title));
            throw err;
        }
    };
    return {
        name: command,
        description,
        options: [opt.string('bet', 'How much to bet (e.g. 1000, 5k, max)', { required: true, max_length: 32 })],
        async run(ctx) {
            await play(ctx, ns, ctx.option('bet'), false);
        },
        components: {
            async [ns](ctx, { action, args }) {
                const [ownerId, rawBet] = args;
                if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, command));
                if (action === 'pay' && ns === 'sl') return ctx.reply(slotsPayouts());
                if (action === 'bet') return ctx.showModal(betModal(ns, ownerId, GAMES[ns].limits(ctx.app.game)));
                if (action !== 'again') return ctx.reply(errorMessage('That button is no longer available.'));
                const bet = intArg(rawBet);
                if (!bet) return ctx.reply(errorMessage('That bet is no longer valid. Use **Change Bet**.'));
                return guarded(ctx, () => play(ctx, ns, String(bet), true));
            },
        },
        modals: {
            async [`${ns}m`](ctx, { args }) {
                const [ownerId] = args;
                if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, command));
                return guarded(ctx, () => play(ctx, ns, ctx.field('bet'), true));
            },
        },
    };
}

export const slots = gamblingModule('sl', { description: 'Bet coins on the slot machine.' });
export const snakeeyes = gamblingModule('se', { description: 'Roll two dice: ones pay out, snake eyes pay big.' });
