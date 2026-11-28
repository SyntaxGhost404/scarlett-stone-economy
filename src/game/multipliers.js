import { milestoneMultiplier } from './data/levels.js';

/** Coin multiplier sources. All bonuses are additive percentages, capped by settings.multiplier.cap. */
export class Multipliers {
    constructor(game) {
        this.game = game;
    }

    compute(userId) {
        const game = this.game;
        const s = game.catalog.settings.multiplier;
        const user = game.users.get(userId);
        const sources = [];

        if (user.job_id) {
            const job = game.catalog.jobById.get(user.job_id);
            if (job?.multiplier) sources.push({ name: `Job: ${job.name}`, value: job.multiplier });
        }
        const badges = game.db.all('SELECT tier FROM badges WHERE user_id = ?', userId);
        if (badges.length) {
            const value = badges.reduce((sum, b) => sum + (b.tier === 2 ? s.badgePlatinum : s.badgeGold), 0);
            sources.push({ name: `${badges.length} ${badges.length === 1 ? 'Badge' : 'Badges'}`, value });
        }
        if (user.prestige > 0) sources.push({ name: `Prestige ${user.prestige}`, value: user.prestige * s.prestige });
        const levelBonus = Math.floor(user.level / s.levelDivisor) + milestoneMultiplier(user.level);
        if (levelBonus > 0) sources.push({ name: 'Level Rewards', value: levelBonus });
        if (game.effects.isPremium(user)) sources.push({ name: 'Premium', value: s.premium });
        if (game.effects.has(userId, 'lucky')) sources.push({ name: 'Lucky Clover', value: s.lucky });

        const raw = sources.reduce((sum, src) => sum + src.value, 0);
        return { total: Math.min(raw, s.cap), raw, capped: raw > s.cap, sources };
    }

    /** Applies the multiplier to a base coin reward. */
    apply(userId, base) {
        const { total } = this.compute(userId);
        const bonus = Math.floor((base * total) / 100);
        return { amount: base + bonus, base, bonus, percent: total };
    }
}
