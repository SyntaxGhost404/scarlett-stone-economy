// Tunable game balance. Durations are in seconds unless the name says otherwise.

export const settings = {
    /** [default, premium] cooldowns in seconds. */
    cooldowns: {
        beg: [20, 8],
        search: [25, 10],
        crime: [30, 12],
        dig: [20, 8],
        fish: [25, 10],
        hunt: [25, 10],
        postmemes: [35, 12],
        postmemes_dead: [180, 180],
        trivia: [10, 5],
        highlow: [20, 8],
        slots: [4, 2],
        snakeeyes: [4, 2],
        adventure: [1800, 900],
    },
    /** Experience per gameplay action. */
    xp: { profit: 2, neutral: 1 },
    bank: { base: 5_000, perLevel: 1_000, perLevelGrowth: 100, perPrestigePerLevel: 10 },
    /** Coin multiplier sources, in percent (they add up). */
    multiplier: { cap: 500, levelDivisor: 2, prestige: 5, badgeGold: 5, badgePlatinum: 10, premium: 50, lucky: 10 },
    /** XP multiplier sources (they multiply). */
    xpMultiplier: { cap: 3, premium: 1.25, perPrestige: 0.02, studious: 1.5 },
    /** Luck, in percent (it adds up): raises success, rare-find and item-drop chances on chance-based commands. */
    luck: { cap: 100, premium: 10, perPrestige: 1, lucky: 15, maxChance: 0.95 },
    effects: { energizedCooldownFactor: 0.75, courageCrimeBonus: 0.15 },
    daily: {
        base: 25_000,
        perStreak: 1_500,
        streakCap: 100,
        premiumBonus: 0.25,
        /** Item rewards on streak milestones. */
        streakRewards: [
            { every: 5, items: [{ id: 'grind_pack', qty: 1 }] },
            { every: 30, items: [{ id: 'daily_box', qty: 3 }], gems: 10 },
        ],
        /** "Pick one" login rewards: two distinct options are drawn by weight each day. */
        loginRewards: [
            { weight: 30, items: [{ id: 'normie_box', qty: 3 }] },
            { weight: 30, items: [{ id: 'daily_box', qty: 1 }] },
            { weight: 15, items: [{ id: 'duct_tape', qty: 5 }] },
            { weight: 10, items: [{ id: 'adventure_ticket', qty: 2 }] },
            { weight: 10, items: [{ id: 'energy_drink', qty: 2 }] },
            { weight: 5, items: [{ id: 'lucky_clover', qty: 1 }] },
        ],
    },
    weekly: { coins: 150_000, items: [{ id: 'daily_box', qty: 1 }], gems: 0 },
    monthly: { coins: 1_000_000, items: [{ id: 'grind_pack', qty: 1 }], gems: 25 },
    prestige: { coinsPer: 25_000_000, levelPer: 85 },
    gambling: {
        slots: { min: 100, max: 250_000 },
        snakeeyes: { min: 1_000, max: 500_000 },
    },
    crime: { minWallet: 1_000 },
    toolBreakChance: { dig: 0.12, fish: 0.12, hunt: 0.12, postmemes: 0.04 },
    friends: { max: 15, readdCooldownMs: 24 * 3600_000 },
    ledger: { keepPerUser: 500 },
    work: { promotionEvery: 25, maxPromotions: 10, promotionBonus: 0.05, partialPay: 0.5 },
    /** One-day events that set a stat when a user runs any command on that local date. */
    events: [{ id: 'nye_2026', date: '2026-12-31', stat: 'event_nye_2026' }],
};
