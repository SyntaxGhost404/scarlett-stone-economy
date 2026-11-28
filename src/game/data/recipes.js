// Crafting recipes for /craft. `fee` is a coin cost per craft.

export const recipes = [
    { id: 'shovel', output: { id: 'shovel', qty: 1 }, inputs: [{ id: 'scrap_metal', qty: 2 }, { id: 'plank', qty: 1 }, { id: 'duct_tape', qty: 1 }], fee: 0 },
    { id: 'fishing_pole', output: { id: 'fishing_pole', qty: 1 }, inputs: [{ id: 'plank', qty: 2 }, { id: 'string', qty: 3 }, { id: 'duct_tape', qty: 1 }], fee: 0 },
    { id: 'hunting_bow', output: { id: 'hunting_bow', qty: 1 }, inputs: [{ id: 'plank', qty: 2 }, { id: 'string', qty: 2 }, { id: 'scrap_metal', qty: 1 }], fee: 0 },
    { id: 'laptop', output: { id: 'laptop', qty: 1 }, inputs: [{ id: 'circuit_board', qty: 1 }, { id: 'scrap_metal', qty: 4 }, { id: 'duct_tape', qty: 2 }], fee: 1_000 },
    { id: 'lucky_clover', output: { id: 'lucky_clover', qty: 1 }, inputs: [{ id: 'ladybug', qty: 5 }, { id: 'gold_nugget', qty: 1 }], fee: 0 },
    { id: 'energy_drink', output: { id: 'energy_drink', qty: 1 }, inputs: [{ id: 'apple', qty: 3 }, { id: 'candy', qty: 2 }], fee: 0 },
    { id: 'sushi_platter', output: { id: 'sushi_platter', qty: 1 }, inputs: [{ id: 'common_fish', qty: 3 }, { id: 'shrimp', qty: 2 }, { id: 'squid', qty: 1 }], fee: 0 },
    { id: 'bank_note', output: { id: 'bank_note', qty: 1 }, inputs: [{ id: 'ancient_coin', qty: 1 }, { id: 'duct_tape', qty: 2 }], fee: 5_000 },
    { id: 'adventure_ticket', output: { id: 'adventure_ticket', qty: 1 }, inputs: [{ id: 'scrap_metal', qty: 3 }, { id: 'plank', qty: 2 }, { id: 'trivia_trophy', qty: 1 }], fee: 0 },
    { id: 'golden_shovel', output: { id: 'golden_shovel', qty: 1 }, inputs: [{ id: 'shovel', qty: 1 }, { id: 'gold_nugget', qty: 3 }, { id: 'duct_tape', qty: 5 }], fee: 250_000 },
    { id: 'golden_pole', output: { id: 'golden_pole', qty: 1 }, inputs: [{ id: 'fishing_pole', qty: 1 }, { id: 'gold_nugget', qty: 3 }, { id: 'duct_tape', qty: 5 }], fee: 250_000 },
    { id: 'golden_bow', output: { id: 'golden_bow', qty: 1 }, inputs: [{ id: 'hunting_bow', qty: 1 }, { id: 'gold_nugget', qty: 3 }, { id: 'duct_tape', qty: 5 }], fee: 250_000 },
];
