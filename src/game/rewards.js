import { dayNumber, monthNumber, nextDayStart, nextMonthStart, nextWeekStart, weekNumber } from './time.js';

export class Rewards {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    get tz() {
        return this.game.config.timeZone;
    }

    // ── Daily ────────────────────────────────────────────────────────────────

    dailyCoins(streak, premium) {
        const d = this.game.catalog.settings.daily;
        const base = d.base + d.perStreak * (Math.min(streak, d.streakCap) - 1);
        const bonus = premium ? Math.floor(base * d.premiumBonus) : 0;
        return { base, bonus, total: base + bonus };
    }

    /** Items/gems unlocked on exactly `streak` days. */
    milestoneRewards(streak) {
        const items = new Map();
        let gems = 0;
        for (const r of this.game.catalog.settings.daily.streakRewards) {
            if (streak % r.every !== 0) continue;
            for (const it of r.items ?? []) items.set(it.id, (items.get(it.id) ?? 0) + it.qty);
            gems += r.gems ?? 0;
        }
        return { items: [...items].map(([id, qty]) => ({ id, qty })), gems };
    }

    /** The next streak milestone after `streak`: how many days away and what it gives. */
    nextMilestone(streak) {
        const rewards = this.game.catalog.settings.daily.streakRewards;
        if (!rewards.length) return null;
        for (let days = 1; days <= 400; days++) {
            const m = this.milestoneRewards(streak + days);
            if (m.items.length || m.gems) return { days, ...m };
        }
        return null;
    }

    pendingChoice(userId) {
        const row = this.db.get('SELECT * FROM daily_choices WHERE user_id = ?', userId);
        if (!row) return null;
        const stored = JSON.parse(row.options);
        const { options, summary } = Array.isArray(stored) ? { options: stored, summary: null } : stored;
        return { day: row.day, options, summary, chosen: row.chosen };
    }

    drawLoginOptions() {
        const pool = this.game.catalog.settings.daily.loginRewards.map((r, index) => ({ ...r, index }));
        const first = this.game.rng.weighted(pool);
        const second = this.game.rng.weighted(pool.filter((r) => r.index !== first.index));
        return [first, second].map((r) => ({ items: r.items }));
    }

    claimDaily(userId) {
        return this.game.tx(() => {
            const now = this.game.now();
            const today = dayNumber(now, this.tz);
            const user = this.game.users.get(userId);
            const nextAt = nextDayStart(now, this.tz);

            if (user.daily_day === today) {
                return { ok: false, nextAt, streak: user.daily_streak, choice: this.pendingChoice(userId) };
            }

            const continued = user.daily_day === today - 1;
            const streak = continued ? user.daily_streak + 1 : 1;
            const lostStreak = !continued && user.daily_streak > 1 ? user.daily_streak : 0;
            const premium = this.game.effects.isPremium(user);
            const coins = this.dailyCoins(streak, premium);
            const milestone = this.milestoneRewards(streak);

            const granted = this.game.economy.grant(userId, { coins: coins.total, items: milestone.items, gems: milestone.gems }, { kind: 'daily' });
            this.game.users.update(userId, { daily_day: today, daily_streak: streak });
            this.game.stats.max(userId, 'best_daily_streak', streak);

            const options = this.drawLoginOptions();
            const summary = {
                streak,
                lostStreak,
                coins: granted.coins,
                premiumBonus: coins.bonus,
                milestone: { items: granted.items, gems: granted.gems },
                next: this.nextMilestone(streak),
                nextAt,
            };
            this.db.run(
                'INSERT INTO daily_choices (user_id, day, options, chosen) VALUES (?, ?, ?, NULL) ON CONFLICT (user_id) DO UPDATE SET day = excluded.day, options = excluded.options, chosen = NULL',
                userId, today, JSON.stringify({ options, summary }),
            );

            return { ok: true, ...summary, choice: { day: today, options, summary, chosen: null } };
        });
    }

    /**
     * Claims one of the two login rewards for the daily claimed on `day` (exactly once).
     * @returns {{ status: 'ok'|'claimed'|'expired', choice?: object, granted?: object }}
     */
    chooseLoginReward(userId, day, index) {
        return this.game.tx(() => {
            const choice = this.pendingChoice(userId);
            if (!choice || choice.day !== day || !choice.options[index]) return { status: 'expired', choice };
            const res = this.db.run('UPDATE daily_choices SET chosen = ? WHERE user_id = ? AND day = ? AND chosen IS NULL', index, userId, day);
            if (res.changes !== 1) return { status: 'claimed', choice };
            const granted = this.game.economy.grant(userId, { items: choice.options[index].items }, { kind: 'daily login reward' });
            return { status: 'ok', choice: { ...choice, chosen: index }, granted };
        });
    }

    // ── Weekly / monthly ─────────────────────────────────────────────────────

    claimPeriodic(userId, kind) {
        return this.game.tx(() => {
            const now = this.game.now();
            const isWeekly = kind === 'weekly';
            const period = isWeekly ? weekNumber(now, this.tz) : monthNumber(now, this.tz);
            const nextAt = isWeekly ? nextWeekStart(now, this.tz) : nextMonthStart(now, this.tz);
            const column = isWeekly ? 'weekly_period' : 'monthly_period';
            const user = this.game.users.get(userId);
            if (user[column] === period) return { ok: false, nextAt };

            const cfg = this.game.catalog.settings[kind];
            const premium = this.game.effects.isPremium(user);
            const bonus = premium ? Math.floor(cfg.coins * this.game.catalog.settings.daily.premiumBonus) : 0;
            const granted = this.game.economy.grant(userId, { coins: cfg.coins + bonus, items: cfg.items, gems: cfg.gems }, { kind });
            this.game.users.update(userId, { [column]: period });
            return { ok: true, granted, bonus, nextAt };
        });
    }
}
