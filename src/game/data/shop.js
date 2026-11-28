// Shop listings. `currency` is one of: coins, gems, fish_tokens, skin_fragments.
// Every listing must reference an item from items.js (validated at startup).

export const CURRENCIES = {
    coins: { name: 'Coins', column: 'wallet', emoji: 'coin' },
    gems: { name: 'Gems', column: 'gems', emoji: 'gems' },
    fish_tokens: { name: 'Fish Tokens', column: 'fish_tokens', emoji: 'fishToken' },
    skin_fragments: { name: 'Skin Fragments', column: 'skin_fragments', emoji: 'skinFragments' },
};

export const shop = [
    // Coins
    { item: 'shovel', price: 5_000, currency: 'coins' },
    { item: 'fishing_pole', price: 15_000, currency: 'coins' },
    { item: 'hunting_bow', price: 15_000, currency: 'coins' },
    { item: 'laptop', price: 10_000, currency: 'coins' },
    { item: 'duct_tape', price: 1_000, currency: 'coins' },
    { item: 'adventure_ticket', price: 10_000, currency: 'coins' },
    { item: 'flashlight', price: 6_000, currency: 'coins' },
    { item: 'garlic', price: 1_000, currency: 'coins' },
    { item: 'life_saver', price: 25_000, currency: 'coins' },
    { item: 'energy_drink', price: 5_000, currency: 'coins' },
    { item: 'liquid_courage', price: 3_000, currency: 'coins' },
    { item: 'lucky_clover', price: 25_000, currency: 'coins' },
    { item: 'midnight_oil', price: 20_000, currency: 'coins' },
    { item: 'bank_note', price: 100_000, currency: 'coins' },
    { item: 'normie_box', price: 20_000, currency: 'coins' },
    { item: 'apple', price: 100, currency: 'coins' },
    { item: 'pizza', price: 400, currency: 'coins' },
    // Fish tokens
    { item: 'fishing_pole', price: 25, currency: 'fish_tokens' },
    { item: 'lucky_clover', price: 40, currency: 'fish_tokens' },
    { item: 'daily_box', price: 150, currency: 'fish_tokens' },
    // Skin fragments
    { item: 'normie_box', price: 60, currency: 'skin_fragments' },
    { item: 'grind_pack', price: 250, currency: 'skin_fragments' },
    { item: 'golden_toad', price: 500, currency: 'skin_fragments' },
    // Gems
    { item: 'premium_pass', price: 100, currency: 'gems' },
    { item: 'work_box', price: 150, currency: 'gems' },
    { item: 'mythic_box', price: 600, currency: 'gems' },
];
