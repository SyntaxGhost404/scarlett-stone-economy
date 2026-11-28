// Badges have one or two tiers (1 = gold, 2 = platinum). Each tier has its own stat/target; a badge's tier is the
// highest tier whose requirement is met. `upkeep: true` badges are re-checked and can be lost when the stat drops.
// Targets may be functions of the catalog (resolved at startup). At most 25 badges (one select menu).

export const badges = [
    {
        id: 'nye_2026',
        name: 'Yet Another Year...',
        description: 'Earned for using the bot on the last day of 2026.',
        tiers: [{ tier: 1, stat: 'event_nye_2026', target: 1, emoji: '🎆', emojiName: '2026badge' }],
    },
    {
        id: 'collector',
        name: 'Collector',
        upkeep: true,
        tiers: [
            { tier: 1, stat: 'collectables_owned', target: (c) => c.collectables.length, description: 'Earned for owning one of every collectable at the same time.', emoji: '🗃️', emojiName: 'CollectorBadge' },
            { tier: 2, stat: 'completion_count', target: (c) => c.completionTotal, description: 'Earned for completing all achievements and non-upkeep gold badges.', emoji: '💠', emojiName: 'CollectorBadgePlatinum' },
        ],
    },
    {
        id: 'daily_devotee',
        name: 'Daily Devotee',
        description: 'Earned for a "high" daily streak.',
        upkeep: true,
        tiers: [
            { tier: 1, stat: 'daily_streak', target: 420, emoji: '📅', emojiName: 'DailyStreakBadgeGold' },
            { tier: 2, stat: 'daily_streak', target: 666, emoji: '🗓️', emojiName: 'DailyStreakBadgePlat' },
        ],
    },
    {
        id: 'beggar',
        name: 'Poor Little Beggar',
        description: 'Earned for successfully begging.',
        tiers: [
            { tier: 1, stat: 'beg_success', target: 10_000, emoji: '🥣', emojiName: 'BegBadge' },
            { tier: 2, stat: 'beg_success', target: 15_000, emoji: '🏺', emojiName: 'BegBadgeplatinum' },
        ],
    },
    {
        id: 'seeker',
        name: 'Hide and Seek Champion',
        description: 'Earned for successfully searching.',
        tiers: [
            { tier: 1, stat: 'search_success', target: 10_000, emoji: '🔍', emojiName: 'SearchBadge' },
            { tier: 2, stat: 'search_success', target: 15_000, emoji: '🔎', emojiName: 'SearchBadgeplatinum' },
        ],
    },
    {
        id: 'crime_lord',
        name: 'Crime Lord',
        description: 'Earned for successfully committing a crime.',
        tiers: [
            { tier: 1, stat: 'crime_success', target: 10_000, emoji: '🦹', emojiName: 'CrimeBadge' },
            { tier: 2, stat: 'crime_success', target: 15_000, emoji: '🕵️', emojiName: 'CrimeBadgePlatinum' },
        ],
    },
    {
        id: 'meme_connoisseur',
        name: 'Meme Connoisseur',
        description: 'Earned for posting memes that people actually liked.',
        tiers: [
            { tier: 1, stat: 'postmemes_success', target: 2_000, emoji: '🖼️', emojiName: 'PostMemesBadge' },
            { tier: 2, stat: 'postmemes_success', target: 3_000, emoji: '🎞️', emojiName: 'PostMemesBadgePlatinum' },
        ],
    },
    {
        id: 'business_savvy',
        name: 'Business Savvy',
        description: 'Earned for earning coins from /work.',
        tiers: [
            { tier: 1, stat: 'work_earnings', target: 20_000_000, emoji: '💼', emojiName: 'WorkBadge' },
            { tier: 2, stat: 'work_earnings', target: 100_000_000, emoji: '🏢', emojiName: 'WorkBadgePlatinum' },
        ],
    },
    {
        id: 'slot_master',
        name: 'Slot Master',
        description: 'Earned for winning games of /slots.',
        tiers: [
            { tier: 1, stat: 'slots_wins', target: 15_000, emoji: '🎰', emojiName: 'SlotsBadge' },
            { tier: 2, stat: 'slots_wins', target: 20_000, emoji: '🍒', emojiName: 'SlotsBadgePlatinum' },
        ],
    },
    {
        id: 'always_high',
        name: 'Always High',
        description: 'Earned for winning games of /highlow.',
        tiers: [
            { tier: 1, stat: 'highlow_wins', target: 12_500, emoji: '📈', emojiName: 'HighLowBadge' },
            { tier: 2, stat: 'highlow_wins', target: 20_000, emoji: '🚀', emojiName: 'HighLowBadgeplatinum' },
        ],
    },
    {
        id: 'slippery_snake',
        name: 'Slippery Snake',
        description: 'Earned for winning games of /snakeeyes.',
        tiers: [
            { tier: 1, stat: 'snakeeyes_wins', target: 5_000, emoji: '🐍', emojiName: 'SnakeEyesBadge' },
            { tier: 2, stat: 'snakeeyes_wins', target: 10_000, emoji: '🎲', emojiName: 'SnakeEyesBadgePlatinum' },
        ],
    },
    {
        id: 'goldzilla',
        name: 'Goldzilla',
        description: 'Earned for having an enormous net worth.',
        upkeep: true,
        tiers: [
            { tier: 1, stat: 'net_worth', target: 100_000_000_000, emoji: '🪙', emojiName: 'NetWorthBadgeGold' },
            { tier: 2, stat: 'net_worth', target: 300_000_000_000, emoji: '💰', emojiName: 'NetWorthBadgePlatinum' },
        ],
    },
    {
        id: 'angler',
        name: 'Master Angler',
        description: 'Earned for reeling in catches with /fish.',
        tiers: [
            { tier: 1, stat: 'fish_catches', target: 5_000, emoji: '🎣', emojiName: 'FishBadge' },
            { tier: 2, stat: 'fish_catches', target: 10_000, emoji: '🐋', emojiName: 'FishBadgePlatinum' },
        ],
    },
    {
        id: 'big_game',
        name: 'Big Game Hunter',
        description: 'Earned for successful hunts with /hunt.',
        tiers: [
            { tier: 1, stat: 'hunt_catches', target: 5_000, emoji: '🏹', emojiName: 'HuntBadge' },
            { tier: 2, stat: 'hunt_catches', target: 10_000, emoji: '🐉', emojiName: 'HuntBadgePlatinum' },
        ],
    },
    {
        id: 'excavator',
        name: 'Excavator',
        description: 'Earned for digging things up with /dig.',
        tiers: [
            { tier: 1, stat: 'dig_finds', target: 5_000, emoji: '⛏️', emojiName: 'DigBadge' },
            { tier: 2, stat: 'dig_finds', target: 10_000, emoji: '🪏', emojiName: 'DigBadgePlatinum' },
        ],
    },
    {
        id: 'trivia_titan',
        name: 'Trivia Titan',
        description: 'Earned for answering trivia questions correctly.',
        tiers: [
            { tier: 1, stat: 'trivia_correct', target: 2_500, emoji: '🧠', emojiName: 'TriviaBadge' },
            { tier: 2, stat: 'trivia_correct', target: 5_000, emoji: '🎓', emojiName: 'TriviaBadgePlatinum' },
        ],
    },
    {
        id: 'adventurer',
        name: 'Adventurer',
        description: 'Earned for finishing adventures.',
        tiers: [
            { tier: 1, stat: 'adventures_completed', target: 250, emoji: '🗺️', emojiName: 'AdventureBadgeGold' },
            { tier: 2, stat: 'adventures_completed', target: 500, emoji: '🧭', emojiName: 'AdventureBadgePlatinum' },
        ],
    },
    {
        id: 'artisan',
        name: 'Artisan',
        description: 'Earned for crafting items with /craft.',
        tiers: [
            { tier: 1, stat: 'items_crafted', target: 1_000, emoji: '🛠️', emojiName: 'CraftBadge' },
            { tier: 2, stat: 'items_crafted', target: 5_000, emoji: '⚒️', emojiName: 'CraftBadgePlatinum' },
        ],
    },
    {
        id: 'socialite',
        name: 'Social Butterfly',
        description: 'Earned for sharing coins with friends.',
        tiers: [
            { tier: 1, stat: 'coins_shared', target: 1_000_000_000, emoji: '🦋', emojiName: 'ShareBadge' },
            { tier: 2, stat: 'coins_shared', target: 10_000_000_000, emoji: '🌈', emojiName: 'ShareBadgePlatinum' },
        ],
    },
    {
        id: 'supporter',
        name: 'Supporter',
        description: 'Earned for days spent with Premium.',
        tiers: [
            { tier: 1, stat: 'premium_days', target: 90, emoji: '💖', emojiName: 'PremiumBadge' },
            { tier: 2, stat: 'premium_days', target: 365, emoji: '💎', emojiName: 'PremiumBadgePlatinum' },
        ],
    },
];
