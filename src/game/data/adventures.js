// Adventures for /adventure. Outcome types:
//   nothing · coins { amount: [min, max] } · item { id, qty: [min, max] } · title { title }
//   lose_item (a random backpack item is lost) · end (adventure stops, loot kept) · end_loss (stops and found loot is lost)
// Gear modifies outcome weights: flashlight halves lose_item, garlic halves end/end_loss,
// lucky_clover boosts coins/item weights and coin amounts; a life_saver cancels one end_loss.

export const GEAR_EFFECTS = {
    flashlight: { lose_item: 0.5 },
    garlic: { end: 0.5, end_loss: 0.5 },
    lucky_clover: { coins: 1.5, item: 1.5, coinBonus: 0.25 },
    life_saver: { saves: 1 },
};

export const adventures = [
    {
        id: 'carnival',
        name: 'The Midnight Carnival',
        emoji: '🎪',
        description: 'A carnival that only opens after dark. Win prizes, dodge clowns and try not to get lost.',
        ticketCost: 1,
        steps: 10,
        gear: ['flashlight', 'garlic', 'lucky_clover', 'life_saver'],
        nodes: [
            { id: 'gate', text: 'A rusty gate creaks open. The ticket booth is empty except for a bowl of glowing coins.', options: [
                { label: 'Grab a handful', outcomes: [{ type: 'coins', amount: [2_000, 6_000], weight: 60, text: 'The coins are real! You pocket {coins}.' }, { type: 'lose_item', weight: 25, text: 'A clockwork hand snaps out of the bowl and snatches something from your backpack!' }, { type: 'nothing', weight: 15, text: 'The coins crumble into glitter.' }] },
                { label: 'Walk past', outcomes: [{ type: 'nothing', weight: 65, text: 'The bowl looks disappointed. You feel principled.' }, { type: 'item', id: 'candy', qty: [2, 4], weight: 35, text: 'A tiny sign reads "for the honest". You receive {item}.' }] },
            ] },
            { id: 'ring_toss', text: 'A booth keeper with a painted grin offers you three rings. "Land one, win a prize!"', options: [
                { label: 'Play fair', outcomes: [{ type: 'item', id: 'golden_toad', qty: [1, 1], weight: 10, text: 'Ringer! The keeper hands you {item}.' }, { type: 'item', id: 'cookie', qty: [2, 5], weight: 50, text: 'You land one on the cheap peg. Prize: {item}.' }, { type: 'nothing', weight: 40, text: 'All three rings bounce off. The keeper giggles.' }] },
                { label: 'Lean over the counter', outcomes: [{ type: 'coins', amount: [3_000, 8_000], weight: 40, text: 'You drop the ring right on. The keeper pays you {coins} to keep quiet.' }, { type: 'end', weight: 30, text: 'Security escorts you out of the carnival. Adventure over!' }, { type: 'nothing', weight: 30, text: '"Nice try," says the keeper, taking the rings back.' }] },
            ] },
            { id: 'fortune', text: 'A mechanical fortune teller blinks awake. "Insert a coin to learn your future."', options: [
                { label: 'Insert a coin', outcomes: [{ type: 'coins', amount: [1_000, 4_000], weight: 50, text: 'Your fortune: "Riches!" It spits out {coins}.' }, { type: 'item', id: 'lucky_clover', qty: [1, 1], weight: 15, text: 'Your fortune comes with a gift: {item}.' }, { type: 'nothing', weight: 35, text: 'Your fortune says: "Maybe."' }] },
                { label: 'Kick the machine', outcomes: [{ type: 'lose_item', weight: 45, text: 'The machine kicks back. Something falls out of your backpack and rolls away.' }, { type: 'coins', amount: [2_000, 5_000], weight: 35, text: 'The coin box pops open: {coins}!' }, { type: 'nothing', weight: 20, text: 'Ow. Your foot.' }] },
            ] },
            { id: 'hall_of_mirrors', text: 'The Hall of Mirrors. Hundreds of yous stare back, and one of them is holding something shiny.', options: [
                { label: 'Follow the shiny reflection', outcomes: [{ type: 'item', id: 'diamond', qty: [1, 1], weight: 6, text: 'Your reflection hands you {item}. Unsettling, but profitable.' }, { type: 'item', id: 'scrap_metal', qty: [2, 4], weight: 44, text: 'It was a pile of shiny junk: {item}.' }, { type: 'end', weight: 20, text: 'You get hopelessly lost among the mirrors. The night ends here.' }, { type: 'nothing', weight: 30, text: 'You bump into glass. A lot.' }] },
                { label: 'Close your eyes and walk', outcomes: [{ type: 'nothing', weight: 60, text: 'You make it through with only a slight forehead bruise.' }, { type: 'coins', amount: [1_000, 3_000], weight: 40, text: 'Your hand brushes a ledge holding {coins}.' }] },
            ] },
            { id: 'clown_car', text: 'A tiny car pulls up and clowns keep climbing out. Forty of them. They look at you.', options: [
                { label: 'Run!', outcomes: [{ type: 'nothing', weight: 55, text: 'You escape. Their honking haunts you.' }, { type: 'lose_item', weight: 45, text: 'You trip while running and drop something.' }] },
                { label: 'Honk back', outcomes: [{ type: 'coins', amount: [3_000, 7_000], weight: 45, text: 'They respect you. The head clown tips you {coins}.' }, { type: 'title', title: 'Honorary Clown', weight: 10, text: 'They crown you an **Honorary Clown**. You unlock a new title!' }, { type: 'end_loss', weight: 20, text: 'The clowns stuff you into the car and drive off. You lose everything you found.' }, { type: 'nothing', weight: 25, text: 'They honk back. This goes on for an hour.' }] },
            ] },
            { id: 'cotton_candy', text: 'A cotton candy machine spins pink clouds that smell faintly of stardust.', options: [
                { label: 'Take a cloud', outcomes: [{ type: 'item', id: 'stardust_jar', qty: [1, 1], weight: 3, text: 'The cotton candy condenses into {item}!' }, { type: 'item', id: 'candy', qty: [3, 6], weight: 67, text: 'Sweet! You pack {item} for later.' }, { type: 'nothing', weight: 30, text: 'It melts instantly. Sticky.' }] },
                { label: 'Unplug the machine', outcomes: [{ type: 'item', id: 'circuit_board', qty: [1, 1], weight: 50, text: 'You salvage {item} from its insides.' }, { type: 'nothing', weight: 50, text: 'It sighs and stops. That felt mean.' }] },
            ] },
            { id: 'haunted_ride', text: 'A ghost train rattles into the station. The conductor has no face, but a very nice hat.', options: [
                { label: 'Hop on', outcomes: [{ type: 'item', id: 'pumpkin_pet', qty: [1, 1], weight: 8, text: 'A grinning pumpkin hops into your lap and decides it lives with you now: {item}.' }, { type: 'coins', amount: [2_000, 6_000], weight: 42, text: 'Ghosts throw {coins} at you as the train passes.' }, { type: 'end', weight: 25, text: 'The train never stops. You wake up at home. Adventure over.' }, { type: 'nothing', weight: 25, text: 'Mildly spooky. Mostly dusty.' }] },
                { label: 'Admire the hat', outcomes: [{ type: 'item', id: 'garlic', qty: [1, 2], weight: 50, text: 'The flattered conductor gives you {item} "for protection".' }, { type: 'nothing', weight: 50, text: 'The conductor tips the hat. You feel seen.' }] },
            ] },
            { id: 'strongman', text: 'The strongman bets you can\'t ring the bell with his giant hammer.', options: [
                { label: 'Swing with all your might', outcomes: [{ type: 'coins', amount: [4_000, 9_000], weight: 35, text: 'DING! The crowd roars and you win {coins}.' }, { type: 'nothing', weight: 45, text: 'The puck barely moves. The strongman pats your head.' }, { type: 'lose_item', weight: 20, text: 'You spin around with the hammer and fling something out of your backpack.' }] },
                { label: 'Challenge him to arm wrestling', outcomes: [{ type: 'item', id: 'pizza', qty: [1, 2], weight: 40, text: 'You lose instantly, but he shares {item}.' }, { type: 'nothing', weight: 60, text: 'Your arm will remember this.' }] },
            ] },
            { id: 'slime_pit', text: 'A bubbling pit of green slime gurgles happily. Something inside it blinks.', options: [
                { label: 'Reach in', outcomes: [{ type: 'item', id: 'slime_pet', qty: [1, 1], weight: 7, text: 'A friendly blob climbs up your arm: {item}!' }, { type: 'coins', amount: [1_000, 4_000], weight: 43, text: 'You fish out {coins}, only slightly slimy.' }, { type: 'end_loss', weight: 15, text: 'The slime pulls you in! You escape, but your loot does not.' }, { type: 'nothing', weight: 35, text: 'Just slime. All the way down.' }] },
                { label: 'Poke it with a stick', outcomes: [{ type: 'nothing', weight: 70, text: 'It giggles. You leave quickly.' }, { type: 'item', id: 'plank', qty: [1, 3], weight: 30, text: 'Your stick turns out to be {item}. Keep it.' }] },
            ] },
            { id: 'prize_tent', text: 'A striped tent full of prizes. A sign says "TAKE ONE". A second sign says "ONLY ONE".', options: [
                { label: 'Take one', outcomes: [{ type: 'item', id: 'normie_box', qty: [1, 1], weight: 60, text: 'You choose wisely: {item}.' }, { type: 'item', id: 'adventure_ticket', qty: [1, 1], weight: 40, text: 'You pick {item}. Another adventure awaits!' }] },
                { label: 'Take two', outcomes: [{ type: 'item', id: 'daily_box', qty: [1, 2], weight: 40, text: 'Nobody saw. You stuff {item} in your bag.' }, { type: 'end_loss', weight: 35, text: 'The tent collapses on you. You crawl out with nothing.' }, { type: 'lose_item', weight: 25, text: 'The prizes grab something of yours in revenge.' }] },
            ] },
            { id: 'ferris_wheel', text: 'The Ferris wheel stops with you at the very top. The whole carnival glitters below.', options: [
                { label: 'Enjoy the view', outcomes: [{ type: 'nothing', weight: 60, text: 'Peaceful. For once.' }, { type: 'coins', amount: [1_000, 3_000], weight: 40, text: 'Someone in the car above drops {coins}. Finders keepers.' }] },
                { label: 'Climb to the next car', outcomes: [{ type: 'item', id: 'engagement_ring', qty: [1, 1], weight: 20, text: 'The next car is empty except for {item}.' }, { type: 'lose_item', weight: 40, text: 'Your backpack swings open mid-climb. Something falls.' }, { type: 'nothing', weight: 40, text: 'You make it. Your knees are shaking.' }] },
            ] },
            { id: 'magician', text: 'A magician asks for a volunteer. Everyone takes one step back except you.', options: [
                { label: 'Volunteer', outcomes: [{ type: 'coins', amount: [3_000, 8_000], weight: 40, text: 'He pulls {coins} out of your ear!' }, { type: 'lose_item', weight: 35, text: 'He makes something from your backpack disappear. For real.' }, { type: 'nothing', weight: 25, text: 'He saws you in half. You are fine. Probably.' }] },
                { label: 'Heckle him', outcomes: [{ type: 'end', weight: 40, text: 'He turns you into a dove and you fly home. Adventure over.' }, { type: 'nothing', weight: 60, text: 'He ignores you with professional grace.' }] },
            ] },
            { id: 'lost_kid', text: 'A crying kid says they lost their parents near the carousel.', options: [
                { label: 'Help them', outcomes: [{ type: 'coins', amount: [2_000, 5_000], weight: 60, text: 'The grateful parents reward you with {coins}.' }, { type: 'item', id: 'lucky_clover', qty: [1, 1], weight: 20, text: 'The kid gives you {item} as thanks.' }, { type: 'nothing', weight: 20, text: 'They reunite happily. Warm fuzzy feelings acquired.' }] },
                { label: 'Point vaguely', outcomes: [{ type: 'nothing', weight: 100, text: 'The kid finds them anyway. You feel a bit bad.' }] },
            ] },
            { id: 'carousel', text: 'The carousel horses whisper to each other. One of them winks at you.', options: [
                { label: 'Ride the winking horse', outcomes: [{ type: 'item', id: 'ancient_coin', qty: [1, 1], weight: 12, text: 'It drops {item} from its saddle.' }, { type: 'coins', amount: [1_000, 4_000], weight: 48, text: 'Each lap you grab a brass ring worth {coins} in total.' }, { type: 'nothing', weight: 40, text: 'Round and round you go.' }] },
                { label: 'Ask what they are whispering', outcomes: [{ type: 'title', title: 'Horse Whisperer', weight: 15, text: 'The horses share their secrets. You unlock the **Horse Whisperer** title!' }, { type: 'nothing', weight: 85, text: '"Hay," says one. That is all.' }] },
            ] },
            { id: 'shooting_gallery', text: 'A shooting gallery with tin ducks. The top shelf holds a mysterious box.', options: [
                { label: 'Aim for the box', outcomes: [{ type: 'item', id: 'grind_pack', qty: [1, 1], weight: 20, text: 'Bullseye! You win {item}.' }, { type: 'nothing', weight: 80, text: 'You hit every duck except the right one.' }] },
                { label: 'Aim for the ducks', outcomes: [{ type: 'coins', amount: [1_500, 4_000], weight: 70, text: 'Ducks down! You win {coins}.' }, { type: 'nothing', weight: 30, text: 'The ducks dodge. Ducks should not dodge.' }] },
            ] },
            { id: 'exit_gate', final: true, text: 'You spot the exit, but a tunnel of lanterns leads deeper into the carnival.', options: [
                { label: 'Head for the exit', outcomes: [{ type: 'end', weight: 100, text: 'You walk out into the cool night with your haul. Adventure complete!' }] },
                { label: 'Follow the lanterns', outcomes: [{ type: 'coins', amount: [3_000, 9_000], weight: 50, text: 'The lanterns lead to a forgotten cash box: {coins}!' }, { type: 'item', id: 'royal_crown', qty: [1, 1], weight: 2, text: 'At the end of the tunnel sits a throne… and {item}!' }, { type: 'end_loss', weight: 18, text: 'The lanterns go out. You stumble home empty-handed.' }, { type: 'nothing', weight: 30, text: 'The tunnel loops back to where you started.' }] },
            ] },
        ],
    },
];
