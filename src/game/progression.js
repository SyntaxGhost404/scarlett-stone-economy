import { levelRewards, MAX_LEVEL, xpForNextLevel } from './data/levels.js';
import { UserError } from '../errors.js';

const MAX_XP = 1_000_000_000;

export class Progression {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    get catalog() {
        return this.game.catalog;
    }

    /**
     * Adds XP. Gameplay XP is `boosted` by the user's XP multiplier. Amounts per action are small (1-2), so the
     * boosted value is rounded stochastically: 1.25x on 2 XP gives 3 XP half the time, keeping the average exact.
     * @returns {number} the XP actually added
     */
    addXp(userId, amount, { boosted = false } = {}) {
        this.game.users.ensure(userId);
        let xp = Math.floor(amount);
        if (boosted && xp > 0) {
            const factor = this.game.multipliers.xpFactor(userId);
            if (factor !== 1) {
                const scaled = amount * factor;
                xp = Math.floor(scaled);
                if (this.game.rng.float() < scaled - xp) xp += 1;
            }
        }
        if (!(xp > 0)) return 0;
        this.db.run(`UPDATE users SET xp = MIN(xp + ?, ${MAX_XP}) WHERE id = ?`, xp, userId);
        return xp;
    }

    /**
     * Applies pending level-ups, completes achievements and updates badges for one user (idempotent).
     * Called after every interaction; returns notices to show the user.
     */
    evaluate(userId) {
        if (!this.game.users.exists(userId)) return [];
        return this.game.tx(() => {
            const notices = [];
            const levelUp = this.applyLevelUps(userId);
            if (levelUp) notices.push(levelUp);
            // Achievements and badges feed each other (badge counts, completion totals): iterate to a fixpoint.
            for (let i = 0; i < 4; i++) {
                const stats = this.game.stats.snapshot(userId);
                const badgeNotices = this.applyBadges(userId, stats);
                const achievementNotices = this.applyAchievements(userId, badgeNotices.length ? this.game.stats.snapshot(userId) : stats);
                notices.push(...badgeNotices, ...achievementNotices);
                if (!badgeNotices.length && !achievementNotices.length) break;
            }
            return notices;
        });
    }

    applyLevelUps(userId) {
        const user = this.game.users.get(userId);
        let { level, xp } = user;
        const from = level;
        const totals = { coins: 0, items: new Map(), gems: 0, titles: [] };
        while (level < MAX_LEVEL && xp >= xpForNextLevel(level)) {
            xp -= xpForNextLevel(level);
            level++;
            const r = levelRewards(level);
            totals.coins += r.coins;
            totals.gems += r.gems;
            for (const it of r.items) totals.items.set(it.id, (totals.items.get(it.id) ?? 0) + it.qty);
            if (r.title) totals.titles.push(r.title);
        }
        if (level === from) return null;
        this.game.users.update(userId, { level, xp });
        const titles = totals.titles.filter((t) => this.game.titles.unlock(userId, t));
        const granted = this.game.economy.grant(userId, {
            coins: totals.coins,
            gems: totals.gems,
            items: [...totals.items].map(([id, qty]) => ({ id, qty })),
        }, { kind: 'level up', details: { context: [level - from === 1 ? `Level ${level}` : `Levels ${from + 1}-${level}`], title: titles.length ? titles : undefined } });
        const bankGain = this.game.economy.levelBankSpace(level, user.prestige) - this.game.economy.levelBankSpace(from, user.prestige);
        return { type: 'level', from, to: level, granted, titles, bankGain };
    }

    // ── Achievements ─────────────────────────────────────────────────────────

    completedAchievements(userId) {
        return new Map(this.db.all('SELECT achievement_id, completed_at FROM achievements WHERE user_id = ?', userId).map((r) => [r.achievement_id, r.completed_at]));
    }

    applyAchievements(userId, stats) {
        const done = this.completedAchievements(userId);
        const notices = [];
        for (const a of this.catalog.achievements) {
            if (done.has(a.id) || (stats[a.stat] ?? 0) < a.target) continue;
            const inserted = this.db.run('INSERT INTO achievements (user_id, achievement_id, completed_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', userId, a.id, this.game.now()).changes;
            if (!inserted) continue;
            const granted = this.game.economy.grant(userId, a.rewards ?? {}, { kind: 'achievement', details: { context: [a.name] } });
            notices.push({ type: 'achievement', achievement: a, granted });
        }
        return notices;
    }

    /** Achievement progress for views. */
    achievementRows(userId) {
        const stats = this.game.stats.snapshot(userId);
        const done = this.completedAchievements(userId);
        return this.catalog.achievements.map((a) => ({
            achievement: a,
            current: Math.min(stats[a.stat] ?? 0, a.target),
            completed: done.has(a.id),
            completedAt: done.get(a.id) ?? null,
        }));
    }

    // ── Badges ───────────────────────────────────────────────────────────────

    storedBadges(userId) {
        return new Map(this.db.all('SELECT * FROM badges WHERE user_id = ?', userId).map((r) => [r.badge_id, r]));
    }

    earnedTier(badge, stats) {
        let tier = 0;
        for (const t of badge.tiers) if ((stats[t.stat] ?? 0) >= t.target) tier = Math.max(tier, t.tier);
        return tier;
    }

    applyBadges(userId, stats) {
        const stored = this.storedBadges(userId);
        const notices = [];
        let nextPosition = Math.max(0, ...[...stored.values()].map((r) => r.position)) + 1;
        for (const badge of this.catalog.badges) {
            const have = stored.get(badge.id)?.tier ?? 0;
            const earned = this.earnedTier(badge, stats);
            const next = badge.upkeep ? earned : Math.max(have, earned);
            if (next === have) continue;
            if (next > have) {
                if (have === 0) {
                    this.db.run('INSERT INTO badges (user_id, badge_id, tier, position, hidden, earned_at) VALUES (?, ?, ?, ?, 0, ?)', userId, badge.id, next, nextPosition++, this.game.now());
                } else {
                    this.db.run('UPDATE badges SET tier = ? WHERE user_id = ? AND badge_id = ?', next, userId, badge.id);
                }
                notices.push({ type: 'badge', badge, tier: next, change: have === 0 ? 'gained' : 'upgraded' });
            } else if (next === 0) {
                this.db.run('DELETE FROM badges WHERE user_id = ? AND badge_id = ?', userId, badge.id);
                this.db.run('UPDATE users SET lb_badge = NULL WHERE id = ? AND lb_badge = ?', userId, badge.id);
                notices.push({ type: 'badge', badge, tier: have, change: 'lost' });
            } else {
                this.db.run('UPDATE badges SET tier = ? WHERE user_id = ? AND badge_id = ?', next, userId, badge.id);
                notices.push({ type: 'badge', badge, tier: next, fromTier: have, change: 'downgraded' });
            }
        }
        return notices;
    }

    /** Per-badge progress for /badges list. */
    badgeRows(userId) {
        const stats = this.game.stats.snapshot(userId);
        const stored = this.storedBadges(userId);
        return this.catalog.badges.map((badge) => ({
            badge,
            tier: stored.get(badge.id)?.tier ?? 0,
            tiers: badge.tiers.map((t) => ({ ...t, current: Math.min(stats[t.stat] ?? 0, t.target), met: (stats[t.stat] ?? 0) >= t.target })),
        }));
    }

    /** Unlocked badges in display order, joined with catalog data. */
    userBadges(userId) {
        return this.db
            .all('SELECT * FROM badges WHERE user_id = ? ORDER BY position, earned_at', userId)
            .map((row) => {
                const badge = this.catalog.badgeById.get(row.badge_id);
                if (!badge) return null;
                const tierInfo = badge.tiers.find((t) => t.tier === row.tier) ?? badge.tiers[badge.tiers.length - 1];
                return { badge, tier: row.tier, tierInfo, hidden: row.hidden === 1, position: row.position };
            })
            .filter(Boolean);
    }

    requireBadge(userId, badgeId) {
        const list = this.userBadges(userId);
        const index = list.findIndex((b) => b.badge.id === badgeId);
        if (index === -1) throw new UserError('You no longer have that badge.');
        return { list, index };
    }

    setBadgeHidden(userId, badgeId, hidden) {
        this.requireBadge(userId, badgeId);
        this.db.run('UPDATE badges SET hidden = ? WHERE user_id = ? AND badge_id = ?', hidden ? 1 : 0, userId, badgeId);
    }

    /** Moves a badge one slot left (-1) or right (+1) in the display order. */
    moveBadge(userId, badgeId, direction) {
        this.game.tx(() => {
            const { list, index } = this.requireBadge(userId, badgeId);
            const target = index + direction;
            if (target < 0 || target >= list.length) return;
            const order = list.map((b) => b.badge.id);
            [order[index], order[target]] = [order[target], order[index]];
            order.forEach((id, position) => this.db.run('UPDATE badges SET position = ? WHERE user_id = ? AND badge_id = ?', position, userId, id));
        });
    }

    setLeaderboardBadge(userId, badgeId) {
        this.requireBadge(userId, badgeId);
        this.game.users.update(userId, { lb_badge: badgeId });
    }

    // ── Prestige ─────────────────────────────────────────────────────────────

    prestigeRequirements(user) {
        const next = user.prestige + 1;
        const { coinsPer, levelPer } = this.catalog.settings.prestige;
        const coins = next * coinsPer;
        const level = next * levelPer;
        return { next, coins, level, haveCoins: user.wallet, haveLevel: user.level, eligible: user.wallet >= coins && user.level >= level };
    }

    prestige(userId) {
        return this.game.tx(() => {
            const user = this.game.users.get(userId);
            const req = this.prestigeRequirements(user);
            if (!req.eligible) throw new UserError('You no longer meet the prestige requirements.');
            this.db.run(
                `UPDATE users SET prestige = prestige + 1, wallet = 0, bank = 0, level = 0, xp = 0, job_id = NULL,
                 job_shifts_today = 0, job_success_today = 0, updated_at = ? WHERE id = ?`,
                this.game.now(), userId,
            );
            this.game.economy.log(userId, { kind: 'prestige', wallet: -user.wallet, bank: -user.bank, details: { context: [`Prestige ${req.next}`] } });
            const granted = this.game.economy.grant(userId, { items: [{ id: 'prestige_pack', qty: 1 }, { id: 'prestige_coin', qty: 1 }] }, { kind: 'prestige reward', details: { context: [`Prestige ${req.next}`] } });
            return { prestige: req.next, granted, lostCoins: user.wallet + user.bank };
        });
    }
}
