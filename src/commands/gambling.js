import { opt } from '../framework/commands.js';
import { cid, intArg } from '../framework/customId.js';
import { UserError } from '../errors.js';
import { button, container, label, modal, row, separator, text, textInput, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, coinsDelta, fmt, possessive, safeName } from '../ui/format.js';
import { errorMessage, notYourMenu } from '../ui/messages.js';
import { Colors } from '../ui/theme.js';
import { SLOT_SYMBOLS, SNAKE_EYES } from '../game/gambling.js';
import { replyCooldown } from './income.js';

const SPIN_MS = 1_200;
const V2_FLAG = 1 << 15;

const sym = (s) => emojis.of(s);
const randomRow = (rng) => [0, 1, 2].map(() => rng.weighted(SLOT_SYMBOLS));
const DICE_FALLBACK = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];
const die = (n) => emojis.markup(`Dice${n}`, DICE_FALLBACK[n - 1]);

function controls(ns, ownerId, bet, disabled) {
    return row(
        button({ id: cid(ns, 'again', ownerId, bet), label: ns === 'slots' ? 'Spin Again' : 'Roll Again', style: 'primary', disabled }),
        button({ id: cid(ns, 'bet', ownerId), label: 'Change Bet', disabled }),
        button({ id: cid(ns, 'pay', ownerId), label: 'Payouts', disabled }),
    );
}

function slotsView({ name, ownerId, bet, grid, result }) {
    const lines = [`### ${possessive(safeName(name))} slot machine`, `-# Bet: ${coins(bet)}`];
    const blank = '▫️';
    const pointer = '▶️';
    grid.forEach((r, i) => {
        const tag = result && i === 1 && result.payout.multiplier ? ` \` ${result.payout.multiplier}x \`` : '';
        lines.push(`## ${i === 1 ? pointer : blank} ${r.map(sym).join(' ')}${tag}`);
    });
    if (result) {
        if (result.net > 0) lines.push(`You won **${coins(result.winnings)}** (${coinsDelta(result.net)}).`);
        else if (result.net === 0) lines.push(`You got your **${coins(bet)}** back.`);
        else lines.push(`You lost **${coins(-result.net)}**.`);
        lines.push(`-# Wallet: ${coins(result.wallet)}`);
    } else lines.push('-# Spinning…');
    const accent = !result ? Colors.info : result.net > 0 ? Colors.success : result.net === 0 ? Colors.neutral : Colors.danger;
    return v2([container([text(lines.join('\n')), separator(), controls('slots', ownerId, bet, !result)], { accent })]);
}

function snakeView({ name, ownerId, bet, dice, result }) {
    const rolling = emojis.ui('dice');
    const faces = dice ? dice.map(die).join(' ') : `${rolling} ${rolling}`;
    const lines = [`### ${possessive(safeName(name))} snake eyes`, `-# Bet: ${coins(bet)} · one 1 pays ${SNAKE_EYES.one}x, snake eyes pay ${SNAKE_EYES.both}x`, `## ${faces}`];
    if (result) {
        if (result.multiplier === SNAKE_EYES.both) lines.push(`🐍 **SNAKE EYES!** You won **${coins(result.winnings)}** (${coinsDelta(result.net)}).`);
        else if (result.net > 0) lines.push(`You won **${coins(result.winnings)}** (${coinsDelta(result.net)}).`);
        else lines.push(`You lost **${coins(-result.net)}**.`);
        lines.push(`-# Wallet: ${coins(result.wallet)}`);
    } else lines.push('-# Rolling…');
    const accent = !result ? Colors.info : result.net > 0 ? Colors.success : Colors.danger;
    return v2([container([text(lines.join('\n')), separator(), controls('snake', ownerId, bet, !result)], { accent })]);
}

function payoutsMessage(ns) {
    if (ns === 'slots') {
        const lines = SLOT_SYMBOLS.map((s) => `${sym(s)}${sym(s)}${sym(s)} \` ${s.triple}x \` · ${sym(s)}${sym(s)} \` ${s.pair}x \``);
        return v2([container([text(`### Slot payouts\n-# Only the middle row pays. Two of a kind can be in any position.\n${lines.join('\n')}`)], { accent: Colors.info })], { ephemeral: true });
    }
    return v2([container([text(`### Snake eyes payouts\n${die(1)} on one die \` ${SNAKE_EYES.one}x \`\n${die(1)}${die(1)} snake eyes \` ${SNAKE_EYES.both}x \`\nAnything else loses the bet.`)], { accent: Colors.info })], { ephemeral: true });
}

/** Plays a round: shows a rolling frame immediately, then the (already settled) result. */
async function play(ctx, ns, betInput, viaUpdate) {
    const game = ctx.app.game;
    const result = ns === 'slots' ? game.gambling.slots(ctx.userId, betInput) : game.gambling.snakeEyes(ctx.userId, betInput);
    if (!result.ok) return replyCooldown(ctx, ns === 'slots' ? 'slots' : 'snakeeyes', result.readyAt, ns === 'slots' ? 'slots' : 'snakeeyes');
    const name = ctx.displayName;
    const base = { name, ownerId: ctx.userId, bet: result.bet };
    const frame = ns === 'slots' ? slotsView({ ...base, grid: [randomRow(game.rng), randomRow(game.rng), randomRow(game.rng)] }) : snakeView(base);
    const final = ns === 'slots' ? slotsView({ ...base, grid: result.grid, result }) : snakeView({ ...base, dice: result.dice, result });
    if (viaUpdate) await ctx.update(frame);
    else await ctx.reply(frame);
    const { applicationId, token } = ctx;
    ctx.app.later(SPIN_MS, () => ctx.api.editOriginalResponse(applicationId, token, { flags: V2_FLAG, components: final.components }));
}

function betModal(ns, ownerId) {
    const limits = ns === 'slots' ? { min: 100, max: 250_000 } : { min: 1_000, max: 500_000 };
    return modal({
        id: cid(`${ns}m`, 'bet', ownerId),
        title: 'Change your bet',
        components: [label({ label: 'New bet', description: `Between ${fmt(limits.min)} and ${fmt(limits.max)} coins. Try 5k, 50% or max.`, component: textInput({ id: 'bet', placeholder: 'e.g. 5000', min: 1, max: 32 }) })],
    });
}

function gamblingModule(ns, { name, description }) {
    return {
        name,
        description,
        options: [opt.string('bet', 'How much to bet (e.g. 1000, 5k, max)', { required: true, max_length: 32 })],
        async run(ctx) {
            await play(ctx, ns, ctx.option('bet'), false);
        },
        components: {
            async [ns](ctx, { action, args }) {
                const [ownerId, rawBet] = args;
                if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, name));
                if (action === 'pay') return ctx.reply(payoutsMessage(ns));
                if (action === 'bet') return ctx.showModal(betModal(ns, ownerId));
                const bet = intArg(rawBet);
                if (!bet) return ctx.reply(errorMessage('That bet is no longer valid. Use **Change Bet**.'));
                try {
                    await play(ctx, ns, String(bet), true);
                } catch (err) {
                    if (err instanceof UserError) return ctx.reply(errorMessage(err.message, err.title));
                    throw err;
                }
            },
        },
        modals: {
            async [`${ns}m`](ctx, { args }) {
                const [ownerId] = args;
                if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, name));
                try {
                    await play(ctx, ns, ctx.field('bet'), true);
                } catch (err) {
                    if (err instanceof UserError) return ctx.reply(errorMessage(err.message, err.title));
                    throw err;
                }
            },
        },
    };
}

export const slots = gamblingModule('slots', { name: 'slots', description: 'Bet coins on the slot machine.' });
export const snakeeyes = gamblingModule('snake', { name: 'snakeeyes', description: 'Roll two dice: ones pay out, snake eyes pay big.' });
