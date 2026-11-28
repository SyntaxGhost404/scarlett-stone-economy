import { parseAmount } from './amount.js';
import { amountError } from './economy.js';
import { UserError } from '../errors.js';

/**
 * Slot symbols (weights are per reel). Only the middle row pays:
 * three of a kind pays `triple`×, exactly two of a kind pays `pair`×.
 * With these numbers the return-to-player is ≈95.8% (see test/gambling.test.js).
 */
export const SLOT_SYMBOLS = [
    { id: 'cherry', emoji: '🍒', emojiName: 'SlotCherry', weight: 30, pair: 1.2, triple: 3 },
    { id: 'lemon', emoji: '🍋', emojiName: 'SlotLemon', weight: 25, pair: 1.3, triple: 4 },
    { id: 'bell', emoji: '🔔', emojiName: 'SlotBell', weight: 18, pair: 1.5, triple: 8 },
    { id: 'clover', emoji: '🍀', emojiName: 'SlotClover', weight: 12, pair: 2, triple: 15 },
    { id: 'diamond', emoji: '💎', emojiName: 'SlotDiamond', weight: 9, pair: 3, triple: 30 },
    { id: 'seven', emoji: '7️⃣', emojiName: 'SlotSeven', weight: 5, pair: 5, triple: 75 },
    { id: 'crown', emoji: '👑', emojiName: 'SlotCrown', weight: 1, pair: 10, triple: 500 },
];

/** Snake eyes: one die showing 1 pays 2×, both pay 15× (RTP ≈ 97%). */
export const SNAKE_EYES = { one: 2, both: 15 };

export function slotPayout(line) {
    const [a, b, c] = line;
    if (a.id === b.id && b.id === c.id) return { multiplier: a.triple, kind: 'triple', symbol: a };
    const pairSymbol = a.id === b.id || a.id === c.id ? a : b.id === c.id ? b : null;
    if (pairSymbol) return { multiplier: pairSymbol.pair, kind: 'pair', symbol: pairSymbol };
    return { multiplier: 0, kind: 'none', symbol: null };
}

export class Gambling {
    constructor(game) {
        this.game = game;
    }

    parseBet(userId, input, { min, max }) {
        const wallet = this.game.users.get(userId).wallet;
        const parsed = parseAmount(input, { available: Math.min(wallet, max) });
        if (!parsed.ok) throw new UserError(amountError(parsed, 'bet'));
        const bet = parsed.value;
        if (bet < min) throw new UserError(`The minimum bet is **${min.toLocaleString('en-US')}** coins.`, { title: 'Bet too small' });
        if (bet > max) throw new UserError(`The maximum bet is **${max.toLocaleString('en-US')}** coins.`, { title: 'Bet too large' });
        if (bet > wallet) throw new UserError(`You only have **${wallet.toLocaleString('en-US')}** coins in your wallet.`, { title: 'Not enough coins' });
        return bet;
    }

    /** Spins the slot machine. Bet and winnings are settled in one transaction before anything is displayed. */
    slots(userId, input) {
        const limits = this.game.catalog.settings.gambling.slots;
        return this.game.tx(() => {
            const bet = this.parseBet(userId, input, limits);
            const cd = this.game.cooldowns.tryUse(userId, 'slots');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            const reel = () => this.game.rng.weighted(SLOT_SYMBOLS);
            const grid = [0, 1, 2].map(() => [reel(), reel(), reel()]);
            const line = grid[1];
            const payout = slotPayout(line);
            const winnings = Math.floor(bet * payout.multiplier);
            this.game.economy.debit(userId, bet);
            const credited = this.game.economy.credit(userId, winnings);
            this.game.economy.log(userId, { kind: 'slots', wallet: credited - bet });
            const stats = this.game.stats;
            stats.inc(userId, 'slots_played');
            if (credited > bet) {
                stats.inc(userId, 'slots_wins');
                stats.inc(userId, 'slots_won', credited - bet);
            } else if (credited < bet) stats.inc(userId, 'slots_lost', bet - credited);
            if (payout.kind === 'triple' && payout.symbol.id === 'crown') stats.inc(userId, 'slots_jackpots');
            this.game.progression.addXp(userId, credited > bet ? 2 : 1, { boosted: true });
            return { ok: true, bet, grid, payout, winnings: credited, net: credited - bet, wallet: this.game.users.get(userId).wallet };
        });
    }

    snakeEyes(userId, input) {
        const limits = this.game.catalog.settings.gambling.snakeeyes;
        return this.game.tx(() => {
            const bet = this.parseBet(userId, input, limits);
            const cd = this.game.cooldowns.tryUse(userId, 'snakeeyes');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            const dice = [this.game.rng.int(1, 6), this.game.rng.int(1, 6)];
            const ones = dice.filter((d) => d === 1).length;
            const multiplier = ones === 2 ? SNAKE_EYES.both : ones === 1 ? SNAKE_EYES.one : 0;
            this.game.economy.debit(userId, bet);
            const credited = this.game.economy.credit(userId, Math.floor(bet * multiplier));
            this.game.economy.log(userId, { kind: 'snake eyes', wallet: credited - bet });
            const stats = this.game.stats;
            stats.inc(userId, 'snakeeyes_played');
            if (credited > bet) {
                stats.inc(userId, 'snakeeyes_wins');
                stats.inc(userId, 'snakeeyes_won', credited - bet);
            } else stats.inc(userId, 'snakeeyes_lost', bet - credited);
            if (ones === 2) stats.inc(userId, 'snakeeyes_doubles');
            this.game.progression.addXp(userId, credited > bet ? 2 : 1, { boosted: true });
            return { ok: true, bet, dice, multiplier, winnings: credited, net: credited - bet, wallet: this.game.users.get(userId).wallet };
        });
    }

    /** High-low: the secret number lives only in the session. */
    highlowStart(userId) {
        return this.game.tx(() => {
            const cd = this.game.cooldowns.tryUse(userId, 'highlow');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            const hint = this.game.rng.int(1, 100);
            const secret = this.game.rng.int(1, 100);
            const sessionId = this.game.sessions.create(userId, 'highlow', { hint, secret }, 30_000);
            return { ok: true, hint, sessionId };
        });
    }

    highlowGuess(userId, sessionId, guess) {
        return this.game.tx(() => {
            const session = this.game.sessions.consume(sessionId, userId, 'highlow');
            if (!session) return null;
            const { hint, secret } = session.data;
            const truth = secret > hint ? 'higher' : secret < hint ? 'lower' : 'jackpot';
            const won = truth === guess;
            let reward = 0;
            let bonus = 0;
            let percent = 0;
            if (won) {
                const base = guess === 'jackpot' ? this.game.rng.int(100_000, 150_000) : this.game.rng.int(1_000, 2_000);
                const m = this.game.multipliers.apply(userId, base);
                reward = this.game.economy.credit(userId, m.amount);
                bonus = Math.max(0, reward - base);
                percent = m.percent;
                this.game.economy.log(userId, { kind: 'high-low', wallet: reward });
                this.game.stats.inc(userId, 'highlow_wins');
                if (guess === 'jackpot') this.game.stats.inc(userId, 'highlow_jackpots');
            }
            this.game.stats.inc(userId, 'highlow_played');
            this.game.progression.addXp(userId, won ? 2 : 1, { boosted: true });
            const remark = won ? null : this.game.rng.pick(this.game.catalog.highlow.lossRemarks);
            return { won, guess, truth, hint, secret, reward, bonus, percent, remark };
        });
    }
}
