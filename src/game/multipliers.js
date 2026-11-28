import { milestoneMultiplier } from './data/levels.js';

export const MULTIPLIER_KINDS = ['coins', 'xp', 'luck'];

/**
 * Multiplier sources for the three bonus kinds:
 * - coins: additive percentages (+50% and +10% make +60%), capped by settings.multiplier.cap
 * - xp: factors that multiply (1.25x and 1.1x make 1.375x), capped by settings.xpMultiplier.cap
 * - luck: additive percentages that scale chance-based outcomes, capped by settings.luck.cap
 */
export class Multipliers {
    constructor(game) {
        this.game = game;
    }

    get settings() {
        return this.game.catalog.settings;
    }

    /** What a timed effect does, as short labels: ['+10% Coin Multiplier', '+15% Luck Multiplier']. */
    effectPerks(effect) {
        const s = this.settings;
        switch (effect) {
            case 'lucky': return [`+${s.multiplier.lucky}% Coin Multiplier`, `+${s.luck.lucky}% Luck Multiplier`];
            case 'energized': return [`-${Math.round((1 - s.effects.energizedCooldownFactor) * 100)}% Cooldowns`];
            case 'courage': return [`+${Math.round(s.effects.courageCrimeBonus * 100)}% Crime Success`];
            case 'studious': return [`${s.xpMultiplier.studious}x XP Multiplier`];
            default: return [];
        }
    }

    /** Expiry of every active effect for the user, keyed by effect. */
    effectExpiries(userId) {
        return new Map(this.game.effects.active(userId).map((e) => [e.effect, e.expires_at]));
    }

    /** One owned item per kind of passive bonus counts (holding ten crowns is not ten times the bonus). */
    passiveSources(userId, key) {
        const owned = new Set(this.game.inventory.list(userId).map((e) => e.item.id));
        return this.game.catalog.items
            .filter((item) => item.passive?.[key] && owned.has(item.id))
            .map((item) => ({ name: item.name, value: item.passive[key], item: item.id }));
    }

    /**
     * Lists the sources and total for one kind of multiplier.
     * @param {'coins' | 'xp' | 'luck'} kind
     * @returns {{ kind, total: number, raw: number, capped: boolean, sources: { name: string, value: number, item?: string, expiresAt?: number }[] }}
     */
    compute(userId, kind = 'coins') {
        const user = this.game.users.get(userId);
        const premium = this.game.effects.isPremium(user);
        const premiumExpiry = user.premium_until > 0 ? user.premium_until : undefined;
        const effects = this.effectExpiries(userId);
        const sources = [];

        if (kind === 'coins') {
            const s = this.settings.multiplier;
            if (user.job_id) {
                const job = this.game.catalog.jobById.get(user.job_id);
                if (job?.multiplier) sources.push({ name: `Job: ${job.name}`, value: job.multiplier });
            }
            const badges = this.game.db.all('SELECT tier FROM badges WHERE user_id = ?', userId);
            if (badges.length) {
                const value = badges.reduce((sum, b) => sum + (b.tier === 2 ? s.badgePlatinum : s.badgeGold), 0);
                sources.push({ name: `${badges.length} ${badges.length === 1 ? 'Badge' : 'Badges'}`, value });
            }
            if (user.prestige > 0) sources.push({ name: `Prestige ${user.prestige}`, value: user.prestige * s.prestige });
            const levelBonus = Math.floor(user.level / s.levelDivisor) + milestoneMultiplier(user.level);
            if (levelBonus > 0) sources.push({ name: 'Level Rewards', value: levelBonus });
            if (premium) sources.push({ name: 'Premium', value: s.premium, expiresAt: premiumExpiry });
            if (effects.has('lucky')) sources.push({ name: 'Lucky Clover', value: s.lucky, item: 'lucky_clover', expiresAt: effects.get('lucky') });
            sources.push(...this.passiveSources(userId, 'coins'));
            return this.summarize(kind, sources, (list) => list.reduce((sum, x) => sum + x.value, 0), s.cap);
        }

        if (kind === 'xp') {
            const s = this.settings.xpMultiplier;
            if (premium) sources.push({ name: 'Premium', value: s.premium, expiresAt: premiumExpiry });
            if (effects.has('studious')) sources.push({ name: 'Midnight Oil', value: s.studious, item: 'midnight_oil', expiresAt: effects.get('studious') });
            if (user.prestige > 0) sources.push({ name: `Prestige ${user.prestige}`, value: 1 + user.prestige * s.perPrestige });
            sources.push(...this.passiveSources(userId, 'xp'));
            return this.summarize(kind, sources, (list) => list.reduce((product, x) => product * x.value, 1), s.cap);
        }

        const s = this.settings.luck;
        if (effects.has('lucky')) sources.push({ name: 'Lucky Clover', value: s.lucky, item: 'lucky_clover', expiresAt: effects.get('lucky') });
        if (premium) sources.push({ name: 'Premium', value: s.premium, expiresAt: premiumExpiry });
        if (user.prestige > 0) sources.push({ name: `Prestige ${user.prestige}`, value: user.prestige * s.perPrestige });
        sources.push(...this.passiveSources(userId, 'luck'));
        return this.summarize(kind, sources, (list) => list.reduce((sum, x) => sum + x.value, 0), s.cap);
    }

    summarize(kind, sources, combine, cap) {
        sources.sort((a, b) => b.value - a.value);
        const raw = combine(sources);
        return { kind, total: Math.min(raw, cap), raw, capped: raw > cap, sources };
    }

    /** Applies the coin multiplier to a base coin reward. */
    apply(userId, base) {
        const { total } = this.compute(userId, 'coins');
        const bonus = Math.floor((base * total) / 100);
        return { amount: base + bonus, base, bonus, percent: total };
    }

    /** Total XP factor (1 = no bonus). */
    xpFactor(userId) {
        return this.compute(userId, 'xp').total;
    }

    /** Total luck in percent (0 = no bonus). */
    luck(userId) {
        return this.compute(userId, 'luck').total;
    }

    /** Scales a success/drop probability by the user's luck, never above settings.luck.maxChance. */
    lucky(probability, luck) {
        const { maxChance } = this.settings.luck;
        if (!luck || probability >= maxChance) return probability;
        return Math.min(maxChance, probability * (1 + luck / 100));
    }
}
