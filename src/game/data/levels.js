// Level rewards are generated, so every level has a well-defined reward and nothing can reference a missing item.

export const MAX_LEVEL = 10_000;

/** XP required to go from `level` to `level + 1`. */
export const xpForNextLevel = (level) => 75 + level * 2;

/** Milestone levels: titles, permanent coin-multiplier bonuses and gems. */
export const milestones = {
    1: { title: 'Newcomer' },
    5: { title: 'Pocket Change' },
    10: { title: 'Hustler', multiplier: 5 },
    25: { title: 'Grinder', gems: 25 },
    50: { title: 'Go-Getter', multiplier: 5 },
    75: { title: 'Big Spender' },
    100: { title: 'Centurion', multiplier: 5, gems: 100 },
    150: { title: 'Tycoon' },
    200: { title: 'Mogul', multiplier: 5 },
    300: { title: 'Market Maker', gems: 150 },
    400: { title: 'Vault Keeper' },
    500: { title: 'Legend of the Ledger', multiplier: 10, gems: 250 },
    750: { title: 'Coin Monarch' },
    1000: { title: 'Living Legend', multiplier: 10, gems: 500 },
    2500: { title: 'Untouchable', multiplier: 10 },
    5000: { title: 'Mythic Grinder', multiplier: 15, gems: 1000 },
};

/** Rewards granted when reaching `level`. Bank space is derived from the level and shown separately. */
export function levelRewards(level) {
    const milestone = milestones[level] ?? {};
    const items = [];
    if (level % 5 === 0) items.push({ id: 'normie_box', qty: 1 });
    if (level % 10 === 0) items.push({ id: 'daily_box', qty: 1 });
    if (level % 25 === 0) items.push({ id: 'grind_pack', qty: 1 });
    if (level % 50 === 0) items.push({ id: 'work_box', qty: 1 });
    if (level % 100 === 0) items.push({ id: 'gem_box', qty: 1 });
    return {
        coins: Math.min(1_000_000, 10_000 + level * 1_000),
        items,
        gems: milestone.gems ?? 0,
        title: milestone.title ?? null,
        multiplier: milestone.multiplier ?? 0,
    };
}

/** Sum of milestone multipliers unlocked at or below `level`. */
export function milestoneMultiplier(level) {
    let total = 0;
    for (const [lvl, m] of Object.entries(milestones)) if (Number(lvl) <= level && m.multiplier) total += m.multiplier;
    return total;
}
