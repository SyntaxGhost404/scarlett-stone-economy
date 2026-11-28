// Item catalog. `emoji` is the Unicode fallback; `emojiName` is looked up among your application emojis
// (upload an emoji with that exact name in the Developer Portal to replace the fallback).
// `value` is the net-worth value per unit; items sell back for SELL_RATIO × value unless `sellable: false`.

const day = 86_400_000;
const min = 60_000;

export const SELL_RATIO = 0.8;

export const CATEGORIES = {
    tool: 'Tools',
    gear: 'Adventure Gear',
    material: 'Materials',
    consumable: 'Consumables',
    lootbox: 'Loot Boxes',
    collectable: 'Collectables',
    animal: 'Animals',
    fish: 'Sea Life',
    bug: 'Critters',
    junk: 'Junk',
};

/** Singular category names, shown under each inventory entry. */
export const CATEGORY_SINGULAR = {
    tool: 'Tool',
    gear: 'Adventure Gear',
    material: 'Material',
    consumable: 'Consumable',
    lootbox: 'Loot Box',
    collectable: 'Collectable',
    animal: 'Animal',
    fish: 'Sea Life',
    bug: 'Critter',
    junk: 'Junk',
};

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

export const items = [
    // ── Tools ────────────────────────────────────────────────────────────────
    { id: 'shovel', name: 'Shovel', emoji: '⛏️', emojiName: 'Shovel', category: 'tool', rarity: 'common', value: 2_500, description: 'A trusty spade for `/dig`. Hit one rock too many and it snaps.' },
    { id: 'fishing_pole', name: 'Fishing Pole', emoji: '🎣', emojiName: 'FishingPole', category: 'tool', rarity: 'common', value: 7_500, description: 'Lets you `/fish`. The line is strong, the rod less so.' },
    { id: 'hunting_bow', name: 'Hunting Bow', emoji: '🏹', emojiName: 'HuntingBow', category: 'tool', rarity: 'common', value: 7_500, description: 'Needed for `/hunt`. The string frays if you get greedy.' },
    { id: 'laptop', name: 'Laptop', emoji: '💻', emojiName: 'Laptop', category: 'tool', rarity: 'uncommon', value: 5_000, description: 'Required to `/postmemes`. Mostly used for doomscrolling.' },
    { id: 'golden_shovel', name: 'Golden Shovel', emoji: '🪏', emojiName: 'GoldenShovel', category: 'tool', rarity: 'legendary', value: 250_000, description: 'A gilded spade that never breaks. Works for `/dig`.' },
    { id: 'golden_pole', name: 'Golden Pole', emoji: '🎣', emojiName: 'GoldenPole', category: 'tool', rarity: 'legendary', value: 250_000, description: 'An unbreakable rod for `/fish`. The fish feel honoured.' },
    { id: 'golden_bow', name: 'Golden Bow', emoji: '🏹', emojiName: 'GoldenBow', category: 'tool', rarity: 'legendary', value: 250_000, description: 'A bow strung with gold thread. Never frays during `/hunt`.' },

    // ── Materials ────────────────────────────────────────────────────────────
    { id: 'duct_tape', name: 'Duct Tape', emoji: '🩹', emojiName: 'DuctTape', category: 'material', rarity: 'uncommon', value: 500, description: 'Fixes everything. A key ingredient in most `/craft` recipes.' },
    { id: 'scrap_metal', name: 'Scrap Metal', emoji: '🔩', emojiName: 'ScrapMetal', category: 'material', rarity: 'common', value: 300, description: 'Bent bolts and rusty plates. Crafters love it.' },
    { id: 'plank', name: 'Wooden Plank', emoji: '🪵', emojiName: 'Plank', category: 'material', rarity: 'common', value: 250, description: 'A sturdy plank, slightly splintery.' },
    { id: 'string', name: 'String', emoji: '🧵', emojiName: 'String', category: 'material', rarity: 'common', value: 150, description: 'A tangled ball of string. Useful for rods and bows.' },
    { id: 'circuit_board', name: 'Circuit Board', emoji: '🔌', emojiName: 'CircuitBoard', category: 'material', rarity: 'rare', value: 1_500, description: 'Salvaged electronics. The heart of a homemade laptop.' },

    // ── Consumables ──────────────────────────────────────────────────────────
    { id: 'bank_note', name: 'Bank Note', emoji: '💵', emojiName: 'BankNote', category: 'consumable', rarity: 'rare', value: 50_000, description: 'A signed note from the bank manager. Use it to permanently expand your bank space.', use: { type: 'bankSpace', min: 50_000, max: 75_000 } },
    { id: 'lucky_clover', name: 'Lucky Clover', emoji: '🍀', emojiName: 'LuckyClover', category: 'consumable', rarity: 'epic', value: 10_000, description: 'Four leaves, zero bad luck. +10% coin rewards and +15% luck for 30 minutes.', use: { type: 'effect', effect: 'lucky', duration: 30 * min } },
    { id: 'midnight_oil', name: 'Midnight Oil', emoji: '🪔', emojiName: 'MidnightOil', category: 'consumable', rarity: 'rare', value: 7_500, description: 'Burn it while you grind. Multiplies the XP you earn by 1.5x for 30 minutes.', use: { type: 'effect', effect: 'studious', duration: 30 * min } },
    { id: 'energy_drink', name: 'Energy Drink', emoji: '🥤', emojiName: 'EnergyDrink', category: 'consumable', rarity: 'uncommon', value: 2_500, description: 'Questionable ingredients, unquestionable results. Cuts command cooldowns by 25% for 15 minutes.', use: { type: 'effect', effect: 'energized', duration: 15 * min } },
    { id: 'liquid_courage', name: 'Liquid Courage', emoji: '🧃', emojiName: 'LiquidCourage', category: 'consumable', rarity: 'uncommon', value: 1_500, description: 'A juice box of pure confidence. Raises `/crime` success by 15% for 10 minutes.', use: { type: 'effect', effect: 'courage', duration: 10 * min } },
    { id: 'apple', name: 'Apple', emoji: '🍎', emojiName: 'Apple', category: 'consumable', rarity: 'common', value: 50, description: 'Crunchy and wholesome. Eat it for a little experience.', use: { type: 'xp', amount: 2 } },
    { id: 'cookie', name: 'Cookie', emoji: '🍪', emojiName: 'Cookie', category: 'consumable', rarity: 'common', value: 25, description: 'Still warm. Eat it for a pinch of experience.', use: { type: 'xp', amount: 1 } },
    { id: 'candy', name: 'Candy', emoji: '🍬', emojiName: 'Candy', category: 'consumable', rarity: 'common', value: 40, description: 'A sugar rush in a wrapper.', use: { type: 'xp', amount: 1 } },
    { id: 'pizza', name: 'Pizza', emoji: '🍕', emojiName: 'Pizza', category: 'consumable', rarity: 'uncommon', value: 200, description: 'A whole pie, just for you. Grants a chunk of experience.', use: { type: 'xp', amount: 5 } },
    { id: 'premium_pass', name: 'Premium Pass', emoji: '🎫', emojiName: 'PremiumPass', category: 'consumable', rarity: 'legendary', value: 0, sellable: false, description: 'Use it for 1 day of Premium: shorter cooldowns, +50% coins, 1.25x XP and +10% luck.', use: { type: 'premium', duration: day } },
    { id: 'adventure_ticket', name: 'Adventure Ticket', emoji: '🎟️', emojiName: 'AdventureTicket', category: 'consumable', rarity: 'uncommon', value: 5_000, description: 'Your boarding pass for `/adventure`.' },

    // ── Adventure gear ───────────────────────────────────────────────────────
    { id: 'flashlight', name: 'Flashlight', emoji: '🔦', emojiName: 'Flashlight', category: 'gear', rarity: 'uncommon', value: 3_000, description: 'Lights up dark corners on adventures, making bad surprises less likely.' },
    { id: 'garlic', name: 'Garlic', emoji: '🧄', emojiName: 'Garlic', category: 'gear', rarity: 'common', value: 500, description: 'Keeps spooky things at bay on adventures. Also keeps friends at bay.' },
    { id: 'life_saver', name: 'Life Saver', emoji: '🛟', emojiName: 'LifeSaver', category: 'gear', rarity: 'epic', value: 10_000, description: 'Saves your adventure once when everything goes wrong. Consumed when it does.' },

    // ── Loot boxes ───────────────────────────────────────────────────────────
    { id: 'normie_box', name: 'Normie Box', emoji: '📦', emojiName: 'NormieBoxClosed', category: 'lootbox', rarity: 'common', value: 10_000, description: 'An ordinary box full of ordinary goodies. Open it with `/use`.', use: { type: 'lootbox' } },
    { id: 'daily_box', name: 'Daily Box', emoji: '🎁', emojiName: 'DailyBoxClosed', category: 'lootbox', rarity: 'uncommon', value: 25_000, description: 'A reward for showing up. Coins, supplies and the odd gem.', use: { type: 'lootbox' } },
    { id: 'grind_pack', name: 'Grind Pack', emoji: '🧰', emojiName: 'GrindPack', category: 'lootbox', rarity: 'rare', value: 50_000, description: 'Everything a grinder needs: tools, tape and a pile of coins.', use: { type: 'lootbox' } },
    { id: 'work_box', name: 'Work Box', emoji: '💼', emojiName: 'WorkBoxClosed', category: 'lootbox', rarity: 'epic', value: 100_000, description: 'Office supplies "borrowed" from work. Surprisingly valuable.', use: { type: 'lootbox' } },
    { id: 'gem_box', name: 'Gem Box', emoji: '💠', emojiName: 'GemBoxClosed', category: 'lootbox', rarity: 'epic', value: 250_000, description: 'Sparkles when shaken. Contains gems.', use: { type: 'lootbox' } },
    { id: 'mythic_box', name: 'Mythic Box', emoji: '🌌', emojiName: 'MythicBoxClosed', category: 'lootbox', rarity: 'mythic', value: 2_500_000, description: 'A box that hums with cosmic energy. Legends say it holds a crown.', use: { type: 'lootbox' } },
    { id: 'prestige_pack', name: 'Prestige Pack', emoji: '🏵️', emojiName: 'PrestigePack', category: 'lootbox', rarity: 'legendary', value: 1_000_000, sellable: false, description: 'Handed to those who start over. Packed with riches.', use: { type: 'lootbox' } },

    // ── Collectables ─────────────────────────────────────────────────────────
    { id: 'trivia_trophy', name: 'Trivia Trophy', emoji: '🏆', emojiName: 'TriviaTrophy', category: 'collectable', rarity: 'rare', value: 5_000, description: 'Proof that you know things. Won from `/trivia`.' },
    { id: 'gold_nugget', name: 'Gold Nugget', emoji: '🟡', emojiName: 'GoldNugget', category: 'collectable', rarity: 'epic', value: 25_000, description: 'A shiny lump of gold. Crafters turn it into golden tools.' },
    { id: 'ancient_coin', name: 'Ancient Coin', emoji: '🪙', emojiName: 'AncientCoin', category: 'collectable', rarity: 'legendary', value: 75_000, description: 'Minted by a forgotten kingdom. Collectors pay handsomely.' },
    { id: 'fossil', name: 'Fossil', emoji: '🦴', emojiName: 'Fossil', category: 'collectable', rarity: 'rare', value: 10_000, description: 'Millions of years old and still looks better than your profile picture.' },
    { id: 'diamond', name: 'Diamond', emoji: '💎', emojiName: 'Diamond', category: 'collectable', rarity: 'legendary', value: 200_000, description: 'Flawless, brilliant and extremely pocketable.' },
    { id: 'golden_toad', name: 'Golden Toad', emoji: '🐸', emojiName: 'GoldenToad', category: 'collectable', rarity: 'epic', value: 50_000, description: 'A tiny toad statue made of solid gold. It winks at you sometimes. While you own one: +5% luck.', passive: { luck: 5 } },
    { id: 'engagement_ring', name: 'Engagement Ring', emoji: '💍', emojiName: 'EngagementRing', category: 'collectable', rarity: 'epic', value: 15_000, description: 'Someone dropped this. Someone is having a very bad day.' },
    { id: 'sushi_platter', name: 'Sushi Platter', emoji: '🍣', emojiName: 'SushiPlatter', category: 'collectable', rarity: 'rare', value: 15_000, description: 'A crafted masterpiece of fresh catches. Too pretty to eat.' },
    { id: 'pumpkin_pet', name: 'Pumpkin Pet', emoji: '🎃', emojiName: 'PumpkinPet', category: 'collectable', rarity: 'legendary', value: 75_000, description: 'A grinning pumpkin that follows you around. Found on adventures. While you own one: +3% luck.', passive: { luck: 3 } },
    { id: 'slime_pet', name: 'Slime Pet', emoji: '🟢', emojiName: 'SlimePet', category: 'collectable', rarity: 'legendary', value: 100_000, description: 'Squishy, loyal and only slightly corrosive. While you own one: 1.05x XP.', passive: { xp: 1.05 } },
    { id: 'stardust_jar', name: 'Jar of Stardust', emoji: '🫙', emojiName: 'StardustJar', category: 'collectable', rarity: 'mythic', value: 500_000, description: 'Swirling light caught in glass. Worth a fortune. While you own one: 1.1x XP.', passive: { xp: 1.1 } },
    { id: 'royal_crown', name: 'Royal Crown', emoji: '👑', emojiName: 'RoyalCrown', category: 'collectable', rarity: 'mythic', value: 1_000_000, description: 'Heavy is the head that wears it. Heavier is the wallet that sells it. While you own one: +10% coins.', passive: { coins: 10 } },
    { id: 'prestige_coin', name: 'Prestige Coin', emoji: '🏅', emojiName: 'PrestigeCoin', category: 'collectable', rarity: 'legendary', value: 0, sellable: false, description: 'A keepsake minted for every prestige. Priceless, so it cannot be sold.' },

    // ── Animals (/hunt) ──────────────────────────────────────────────────────
    { id: 'rabbit', name: 'Rabbit', emoji: '🐇', emojiName: 'Rabbit', category: 'animal', rarity: 'common', value: 500, description: 'Fast, fluffy, and now yours.' },
    { id: 'duck', name: 'Duck', emoji: '🦆', emojiName: 'Duck', category: 'animal', rarity: 'common', value: 600, description: 'Quacks with attitude.' },
    { id: 'deer', name: 'Deer', emoji: '🦌', emojiName: 'Deer', category: 'animal', rarity: 'uncommon', value: 2_000, description: 'Majestic antlers, judgmental eyes.' },
    { id: 'boar', name: 'Boar', emoji: '🐗', emojiName: 'Boar', category: 'animal', rarity: 'uncommon', value: 2_500, description: 'Bristly and grumpy.' },
    { id: 'skunk', name: 'Skunk', emoji: '🦨', emojiName: 'Skunk', category: 'animal', rarity: 'rare', value: 4_000, description: 'Valuable. Smelly. Mostly smelly.' },
    { id: 'fox', name: 'Fox', emoji: '🦊', emojiName: 'Fox', category: 'animal', rarity: 'rare', value: 7_500, description: 'Clever enough to almost escape.' },
    { id: 'bear', name: 'Bear', emoji: '🐻', emojiName: 'Bear', category: 'animal', rarity: 'epic', value: 15_000, description: 'You won the staring contest. Barely.' },
    { id: 'wolf', name: 'Wolf', emoji: '🐺', emojiName: 'Wolf', category: 'animal', rarity: 'epic', value: 20_000, description: 'Leader of a very confused pack.' },
    { id: 'tiger', name: 'Tiger', emoji: '🐅', emojiName: 'Tiger', category: 'animal', rarity: 'legendary', value: 50_000, description: 'Striped, ferocious and extremely rare.' },
    { id: 'dragon', name: 'Dragon', emoji: '🐉', emojiName: 'Dragon', category: 'animal', rarity: 'mythic', value: 1_500_000, description: 'Nobody believes you caught it. You did.' },

    // ── Sea life (/fish) ─────────────────────────────────────────────────────
    { id: 'shrimp', name: 'Shrimp', emoji: '🦐', emojiName: 'Shrimp', category: 'fish', rarity: 'common', value: 150, description: 'Small but mighty.' },
    { id: 'common_fish', name: 'Common Fish', emoji: '🐟', emojiName: 'CommonFish', category: 'fish', rarity: 'common', value: 200, description: 'The most average fish in the sea.' },
    { id: 'tropical_fish', name: 'Tropical Fish', emoji: '🐠', emojiName: 'TropicalFish', category: 'fish', rarity: 'uncommon', value: 500, description: 'Dressed for a vacation.' },
    { id: 'blowfish', name: 'Blowfish', emoji: '🐡', emojiName: 'Blowfish', category: 'fish', rarity: 'uncommon', value: 800, description: 'Do not squeeze.' },
    { id: 'squid', name: 'Squid', emoji: '🦑', emojiName: 'Squid', category: 'fish', rarity: 'rare', value: 1_500, description: 'Inky and slightly offended.' },
    { id: 'octopus', name: 'Octopus', emoji: '🐙', emojiName: 'Octopus', category: 'fish', rarity: 'rare', value: 2_000, description: 'Eight arms, zero chill.' },
    { id: 'crab', name: 'Crab', emoji: '🦀', emojiName: 'Crab', category: 'fish', rarity: 'rare', value: 2_500, description: 'Walks sideways out of every argument.' },
    { id: 'lobster', name: 'Lobster', emoji: '🦞', emojiName: 'Lobster', category: 'fish', rarity: 'epic', value: 5_000, description: 'Fancy restaurants would pay a lot for this.' },
    { id: 'shark', name: 'Shark', emoji: '🦈', emojiName: 'Shark', category: 'fish', rarity: 'legendary', value: 25_000, description: 'All teeth, no manners. Keep your fingers away.' },
    { id: 'whale', name: 'Whale', emoji: '🐋', emojiName: 'Whale', category: 'fish', rarity: 'legendary', value: 50_000, description: 'How did this fit on the hook?' },
    { id: 'kraken', name: 'Kraken', emoji: '🌊', emojiName: 'Kraken', category: 'fish', rarity: 'mythic', value: 1_750_000, description: 'A tentacled legend of the deep. Sailors will not believe you.' },

    // ── Critters (/dig) ──────────────────────────────────────────────────────
    { id: 'worm', name: 'Worm', emoji: '🪱', emojiName: 'Worm', category: 'bug', rarity: 'common', value: 50, description: 'Wiggly and proud of it.' },
    { id: 'ant', name: 'Ant', emoji: '🐜', emojiName: 'Ant', category: 'bug', rarity: 'common', value: 60, description: 'Can lift fifty times its body weight. Cannot lift your mood.' },
    { id: 'ladybug', name: 'Ladybug', emoji: '🐞', emojiName: 'Ladybug', category: 'bug', rarity: 'uncommon', value: 200, description: 'Said to bring good luck. Crafters agree.' },
    { id: 'beetle', name: 'Beetle', emoji: '🪲', emojiName: 'Beetle', category: 'bug', rarity: 'uncommon', value: 250, description: 'Shiny shell, busy schedule.' },
    { id: 'cricket', name: 'Cricket', emoji: '🦗', emojiName: 'Cricket', category: 'bug', rarity: 'uncommon', value: 300, description: 'Chirps at the worst possible moments.' },
    { id: 'spider', name: 'Spider', emoji: '🕷️', emojiName: 'Spider', category: 'bug', rarity: 'rare', value: 500, description: 'Eight legs of pure nope.' },

    // ── Junk ─────────────────────────────────────────────────────────────────
    { id: 'trash', name: 'Trash', emoji: '🗑️', emojiName: 'Trash', category: 'junk', rarity: 'common', value: 5, description: 'One person\'s trash is… still trash.' },
    { id: 'old_boot', name: 'Old Boot', emoji: '🥾', emojiName: 'OldBoot', category: 'junk', rarity: 'common', value: 15, description: 'Soggy, smelly, single.' },
    { id: 'seaweed', name: 'Seaweed', emoji: '🌿', emojiName: 'Seaweed', category: 'junk', rarity: 'common', value: 10, description: 'Slimy greens from the deep.' },
];
