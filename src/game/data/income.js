// Content for the income commands. Placeholders: {coins} (formatted amount), {item} (emoji + name), {fine}.

export const beg = {
    coins: [100, 2_000],
    /** Footer lines under a failed beg. Personas with their own `remarks` use those instead. */
    failRemarks: [
        'Rejection builds character. Apparently.',
        'Begging is a skill. Keep practising.',
        'Maybe try a sadder face next time?',
        'Not every stranger is a generous stranger.',
        'Your pride left the chat. Your wallet stayed empty.',
        'Plenty more strangers out there.',
    ],
    personas: [
        { name: 'Grandma Gertrude', chance: 0.85, success: ['"Oh sweetie, take {coins} and buy yourself a warm coat."', '"Here you go, dear. {coins}. Don\'t tell your grandpa."'], fail: ['"I only have butterscotch candies, dear."', '"In my day we worked for our coins!"'], special: { chance: 0.03, coins: [1_000, 3_000], item: 'cookie', qty: [3, 6], text: 'Grandma Gertrude pinches your cheek and hands you {coins} plus a tin of {item}.' } },
        { name: 'A Suspicious Pigeon', chance: 0.35, success: ['The pigeon coughs up {coins}. You decide not to ask.', 'The pigeon drops {coins} at your feet and flies off menacingly.'], fail: ['The pigeon stares into your soul and waddles away.', 'Coo. (That was a no.)'], remarks: ['Never trust a pigeon with your finances.', 'The pigeon has bigger plans.'] },
        { name: 'Tech Bro Todd', chance: 0.45, success: ['"Disrupt your poverty, bro." Todd sends you {coins}.', '"Consider this a seed round." You receive {coins}.'], fail: ['"Have you tried just not being broke?"', '"Sorry, all my money is tied up in a juice startup."'], special: { chance: 0.015, coins: [2_000, 5_000], item: 'circuit_board', qty: [1, 1], text: 'Todd is "pivoting" and dumps {coins} and an old {item} on you.' } },
        { name: 'The Ice Cream Truck Driver', chance: 0.6, success: ['The truck slows down just long enough to toss you {coins}.', '"Brain freeze on the house!" You also got {coins}.'], fail: ['The truck plays its jingle and speeds away.', '"No freebies today, kid."'] },
        { name: 'A Very Rich Cat', chance: 0.3, success: ['The cat bats {coins} off the table directly into your hands.', 'The cat yawns and knocks {coins} your way.'], fail: ['The cat knocks your hope off the table instead.', 'The cat is asleep on a pile of money. You dare not wake it.'], special: { chance: 0.01, coins: [5_000, 12_000], item: 'golden_toad', qty: [1, 1], text: 'The cat slowly pushes {coins} and a {item} toward you. You have been chosen.' } },
        { name: 'Your Neighbor Doug', chance: 0.7, success: ['"Mow my lawn sometime," Doug says, handing you {coins}.', 'Doug finds {coins} in his garage and gives it to you.'], fail: ['Doug pretends he can\'t hear you over his leaf blower.', '"I already lent you my ladder, man."'] },
        { name: 'Captain Saltbeard', chance: 0.5, success: ['"Arr, a fellow sailor in need!" He tosses you {coins}.', 'The old captain flips you a pouch with {coins} inside.'], fail: ['"Me treasure stays buried, landlubber."', 'The captain is busy arguing with a seagull.'], special: { chance: 0.02, coins: [1_500, 4_000], item: 'ancient_coin', qty: [1, 1], text: '"From the wreck of the Gilded Gull," he whispers, handing you {coins} and an {item}.' } },
        { name: 'The Mayor', chance: 0.25, success: ['The Mayor hands you {coins} while a photographer snaps a picture.', '"Vote for me!" The Mayor slips you {coins}.'], fail: ['"My people will contact your people."', 'The Mayor\'s bodyguard gently escorts you away.'] },
        { name: 'A Lost Tourist', chance: 0.55, success: ['You point them toward the museum and they tip you {coins}.', 'They don\'t speak your language but they do speak {coins}.'], fail: ['They take a photo of you and walk off.', 'They ask YOU for directions instead.'] },
        { name: 'Barista Bree', chance: 0.65, success: ['Bree empties the tip jar a little: {coins} for you.', '"You look like you need it." Bree hands you {coins}.'], fail: ['"Tips are for customers, hon."', 'Bree writes "NO" on a cup and hands it to you.'], special: { chance: 0.02, coins: [800, 2_000], item: 'pizza', qty: [1, 2], text: 'Bree slides you {coins} and leftover {item} from the staff party.' } },
        { name: 'Madame Mystique', chance: 0.4, success: ['"The cards say you will receive {coins}." And you do.', 'She gazes into her orb and hands you {coins}.'], fail: ['"I foresee… no money for you."', '"The spirits say: get a job."'], special: { chance: 0.02, coins: [1_000, 3_000], item: 'lucky_clover', qty: [1, 1], text: '"You will need this," she says, pressing {coins} and a {item} into your palm.' } },
        { name: 'A Grumpy Wizard', chance: 0.3, success: ['The wizard conjures {coins} just to make you leave.', '"Fine! FINE!" {coins} appear in a puff of smoke.'], fail: ['The wizard turns your shoelaces into spaghetti.', '"Begone, peasant!"'], remarks: ['Never interrupt a wizard mid-spell.', 'At least you still have all your toes.'] },
        { name: 'Influencer Ivy', chance: 0.5, success: ['"Content!" Ivy films herself giving you {coins}.', 'Ivy tips you {coins} for being in the background of her video.'], fail: ['"Sorry, I only donate on camera and my battery died."', 'Ivy asks you to like and subscribe instead.'] },
        { name: 'A Friendly Robot', chance: 0.75, success: ['BEEP. DISPENSING {coins}. HAVE A NICE DAY.', 'The robot calculates your need and outputs {coins}.'], fail: ['ERROR 402: PAYMENT REQUIRED.', 'The robot plays a sad trombone noise.'], remarks: ['The machine has spoken.', 'Have you tried turning your luck off and on again?'] },
    ],
};

export const search = {
    itemDropChance: 0.18,
    /** Second line when a search also turns up an item. */
    foundItem: ['On your way out you also spot {item}!', 'Tucked underneath was {item} as well.', 'Bonus find: {item}. Lucky you.'],
    timeout: ['You stood there deciding for so long that nothing got searched.', 'Too many choices. You searched nowhere.'],
    locations: [
        { id: 'couch', name: 'Couch', where: 'the couch', chance: 0.7, coins: [50, 600], success: ['You dig through the cushions and find {coins}.', 'Under a fossilized fry you find {coins}.'], fail: ['You find a sticky remote. No coins.', 'The couch tries to eat your hand.'], drops: [{ id: 'cookie', weight: 3 }, { id: 'string', weight: 2 }], special: { chance: 0.02, coins: [2_500, 5_000], item: 'ancient_coin', text: 'Deep inside the couch frame you find {coins} and an {item}!' } },
        { id: 'street', name: 'Street', where: 'the street', chance: 0.55, coins: [100, 900], success: ['You spot {coins} in a puddle.', 'A gust of wind blows {coins} right into your face.'], fail: ['You find a single, very sad sock.', 'A car splashes you. That is all.'], drops: [{ id: 'scrap_metal', weight: 3 }, { id: 'trash', weight: 2 }] },
        { id: 'coat_pocket', name: 'Coat Pocket', where: 'your coat pocket', chance: 0.65, coins: [50, 500], success: ['Last winter-you left {coins} in here. Thanks, past you.', 'You find {coins} and a receipt for gum.'], fail: ['Just lint. So much lint.', 'You find a note that says "I.O.U. coins".'], drops: [{ id: 'candy', weight: 3 }] },
        { id: 'attic', name: 'Attic', where: 'the attic', chance: 0.5, coins: [200, 1_200], success: ['Inside a dusty trunk you find {coins}.', 'Behind a box of old photos you find {coins}.'], fail: ['A bat flies out. You leave.', 'It\'s just boxes of old cables.'], drops: [{ id: 'plank', weight: 3 }, { id: 'circuit_board', weight: 1 }], special: { chance: 0.02, coins: [2_000, 4_000], item: 'engagement_ring', text: 'In a velvet box in the attic you find {coins} and an {item}. Romantic… and profitable.' } },
        { id: 'sewer', name: 'Sewer', where: 'the sewer', chance: 0.4, coins: [300, 1_800], success: ['Holding your nose, you fish out {coins}.', 'A sewer rat trades you {coins} for a cracker.'], fail: ['You slip. You smell. You find nothing.', 'Something in the dark says "no".'], drops: [{ id: 'scrap_metal', weight: 3 }, { id: 'old_boot', weight: 2 }], special: { chance: 0.015, coins: [3_000, 6_000], item: 'gold_nugget', text: 'Glinting in the muck: {coins} and a {item}!' } },
        { id: 'laundromat', name: 'Laundromat', where: 'the laundromat', chance: 0.6, coins: [100, 700], success: ['The change machine is jammed and spits out {coins}.', 'You find {coins} in the lint trap. Gross but rich.'], fail: ['Someone\'s socks are tumbling. No coins.', 'The owner asks you to stop crawling under the machines.'], drops: [{ id: 'string', weight: 3 }] },
        { id: 'car', name: 'Car Seats', where: 'the car seats', chance: 0.65, coins: [50, 600], success: ['Wedged between the seats: {coins}.', 'In the cup holder you find {coins}.'], fail: ['You find seven fries and zero coins.', 'The car alarm goes off. Abort!'], drops: [{ id: 'scrap_metal', weight: 2 }, { id: 'duct_tape', weight: 1 }] },
        { id: 'mailbox', name: 'Mailbox', where: 'the mailbox', chance: 0.45, coins: [200, 1_000], success: ['A birthday card with {coins} inside! (It was addressed to you. Probably.)', 'Someone mailed you {coins}. Nice.'], fail: ['Only bills. Ugh.', 'A wasp lives here now.'], drops: [{ id: 'duct_tape', weight: 1 }] },
        { id: 'dumpster', name: 'Dumpster', where: 'the dumpster', chance: 0.5, coins: [100, 1_100], success: ['Under a pizza box you find {coins}.', 'You find a wallet with {coins}. The owner threw it away, so it is fair game.'], fail: ['A raccoon claims this territory.', 'You find nothing but regret.'], drops: [{ id: 'plank', weight: 2 }, { id: 'scrap_metal', weight: 2 }, { id: 'trash', weight: 2 }], special: { chance: 0.02, coins: [1_500, 3_500], item: 'laptop', text: 'Someone tossed a perfectly good {item}! You also find {coins}.' } },
        { id: 'park_bench', name: 'Park Bench', where: 'the park bench', chance: 0.6, coins: [100, 700], success: ['Under the bench you spot {coins}.', 'A pigeon guards {coins}. You win the staring contest.'], fail: ['Just bread crumbs and a confused duck.', 'Someone is sleeping on it. You tiptoe away.'], drops: [{ id: 'apple', weight: 3 }] },
        { id: 'fountain', name: 'Fountain', where: 'the fountain', chance: 0.55, coins: [200, 1_200], success: ['You "borrow" {coins} worth of wishes.', 'You scoop up {coins}. Sorry, wishers.'], fail: ['A security guard blows a whistle at you.', 'The water is colder than your bank account.'], special: { chance: 0.02, coins: [2_000, 5_000], item: 'diamond', text: 'At the bottom of the fountain sparkles a {item}! Plus {coins} in wishes.' } },
        { id: 'library', name: 'Library', where: 'the library', chance: 0.6, coins: [100, 800], success: ['Someone used {coins} as a bookmark.', 'Between the pages of a dusty atlas you find {coins}.'], fail: ['The librarian shushes you out.', 'You get distracted reading for an hour.'], drops: [{ id: 'string', weight: 1 }, { id: 'plank', weight: 1 }] },
    ],
};

export const crime = {
    caughtFineChance: 0.5,
    timeout: ['Your nerves won this round. No crime today.', 'You hesitated long enough to reconsider your life choices.'],
    crimes: [
        { id: 'tax_fraud', name: 'Tax Fraud', chance: 0.45, coins: [600, 2_200], fine: [200, 1_000], success: ['You list your goldfish as a dependent and save {coins}.', 'Your "business lunch" deductions net you {coins}.'], caughtSafe: ['Your accountant talks you out of it.', 'You get scared of the paperwork.'], caughtFined: ['The auditors catch you. You pay {fine} in penalties.', 'Turns out goldfish cannot be dependents. Fined {fine}.'] },
        { id: 'shoplifting', name: 'Shoplifting', chance: 0.55, coins: [150, 900], fine: [100, 500], success: ['You slip out with a gadget and flip it for {coins}.', 'Nobody notices you. You resell your haul for {coins}.'], caughtSafe: ['The store mascot stares at you. You put it back.', 'Your conscience wins this round.'], caughtFined: ['The security guard was faster than you. Fined {fine}.', 'Caught on camera, smiling. Fined {fine}.'] },
        { id: 'pickpocketing', name: 'Pickpocketing', chance: 0.5, coins: [300, 1_400], fine: [150, 800], success: ['A tourist\'s wallet "falls" into your hands: {coins}.', 'Smooth fingers, smooth profits: {coins}.'], caughtSafe: ['Your target turns around. You pretend to stretch.', 'You chicken out at the last second.'], caughtFined: ['Your target was an off-duty cop. Fined {fine}.', 'You trip over your own feet. Fined {fine}.'] },
        { id: 'identity_theft', name: 'Identity Theft', chance: 0.3, coins: [1_200, 4_200], fine: [600, 2_500], success: ['You become someone fancier for a day and pocket {coins}.', 'Their password was "password". You earn {coins}.'], caughtSafe: ['Two-factor authentication. Curses.', 'You feel bad and log out.'], caughtFined: ['You stole the identity of a detective. Fined {fine}.', 'The bank calls you immediately. Fined {fine}.'] },
        { id: 'vandalism', name: 'Graffiti', chance: 0.6, coins: [100, 700], fine: [100, 600], success: ['A gallery buys your "street art" for {coins}.', 'Your mural goes viral. Sponsors pay {coins}.'], caughtSafe: ['You run out of paint immediately.', 'A neighbor waves at you. You wave back and leave.'], caughtFined: ['The city fines you {fine} for "artistic liberties".', 'Caught red-handed (literally, red paint). Fined {fine}.'] },
        { id: 'art_heist', name: 'Art Heist', chance: 0.25, coins: [2_500, 6_000], fine: [1_500, 4_000], success: ['You swap the painting with a doodle. It sells for {coins}.', 'The laser grid was decorative. You earn {coins}.'], caughtSafe: ['The museum is closed on Mondays.', 'You set off a motion sensor and flee empty-handed.'], caughtFined: ['You got stuck in the air vent. Fined {fine}.', 'The guards were waiting. Fined {fine}.'], special: { chance: 0.02, coins: [4_000, 8_000], item: 'royal_crown', text: 'The crown jewels were on display. You walk out with {coins} and a {item}!' } },
        { id: 'smuggling', name: 'Candy Smuggling', chance: 0.5, coins: [400, 1_600], fine: [300, 1_200], success: ['You sneak sweets into the cinema and sell them for {coins}.', 'Your black-market lollipops earn {coins}.'], caughtSafe: ['You eat all the evidence.', 'The usher looks at you. You look at the usher. You leave.'], caughtFined: ['Your pockets rustle too loudly. Fined {fine}.', 'Busted at the snack counter. Fined {fine}.'], special: { chance: 0.03, coins: [800, 2_000], item: 'candy', text: 'You find a stash of {item} and {coins} hidden by a rival smuggler!' } },
        { id: 'bank_heist', name: 'Bank Heist', chance: 0.15, coins: [5_000, 12_000], fine: [2_500, 6_000], success: ['You drill into the vault and escape with {coins}!', 'Your crew pulls it off. Your share: {coins}.'], caughtSafe: ['The getaway driver never showed up.', 'You realise it is a bank holiday. Vault closed.'], caughtFined: ['The dye pack explodes. Fined {fine}.', 'Your mask was see-through. Fined {fine}.'], special: { chance: 0.02, coins: [6_000, 15_000], item: 'bank_note', text: 'In the manager\'s office: {coins} and a signed {item}!' } },
    ],
};

/** /dig, /fish, /hunt share one shape: outcome weights, coin range, loot table and messages. */
export const gathering = {
    dig: {
        tools: ['golden_shovel', 'shovel'],
        stat: 'dig_finds',
        outcomes: { fail: 40, coins: 30, item: 20, both: 10 },
        coins: [500, 2_000],
        loot: [
            { id: 'worm', weight: 22 }, { id: 'ant', weight: 16 }, { id: 'trash', weight: 12 }, { id: 'scrap_metal', weight: 12 },
            { id: 'ladybug', weight: 9 }, { id: 'beetle', weight: 8 }, { id: 'cricket', weight: 6 }, { id: 'spider', weight: 5 },
            { id: 'old_boot', weight: 4 }, { id: 'fossil', weight: 3 }, { id: 'gold_nugget', weight: 2 }, { id: 'ancient_coin', weight: 1 },
        ],
        messages: {
            coins: ['You dig a neat hole and find {coins}.', 'A buried tin can rattles: {coins} inside!', 'You strike a pocket of old coins: {coins}.', 'Under a tree root lies {coins}. Squirrel savings, probably.'],
            item: ['Your shovel uncovers {item}.', 'You dig up {item}. It looks a bit startled.', 'Something wriggles in the dirt: {item}!', 'Buried treasure! Well, {item}.'],
            both: ['Jackpot! {item} and {coins} in the same hole.', 'You unearth {item} sitting on top of {coins}.', 'A double find: {coins} and {item}!'],
            fail: ['You dig and dig and find… more dirt.', 'You hit a rock. Then another rock. Rocks all the way down.', 'You found nothing but blisters.', 'Your hole fills with rainwater. Nothing here.'],
        },
        breakText: 'Your **{tool}** hit a rock too hard and snapped. You will need a new one from `/shop` or `/craft`.',
    },
    fish: {
        tools: ['golden_pole', 'fishing_pole'],
        stat: 'fish_catches',
        outcomes: { fail: 35, coins: 25, item: 30, both: 10 },
        coins: [500, 2_500],
        tokens: [1, 3],
        loot: [
            { id: 'common_fish', weight: 24 }, { id: 'shrimp', weight: 18 }, { id: 'seaweed', weight: 8 }, { id: 'string', weight: 6 },
            { id: 'tropical_fish', weight: 12 }, { id: 'blowfish', weight: 9 }, { id: 'squid', weight: 7 }, { id: 'crab', weight: 6 },
            { id: 'octopus', weight: 4 }, { id: 'lobster', weight: 3 }, { id: 'shark', weight: 1.5 }, { id: 'whale', weight: 0.8 }, { id: 'kraken', weight: 0.2 },
        ],
        messages: {
            coins: ['You reel in a soggy wallet holding {coins}.', 'A message in a bottle! It says "here is {coins}".', 'Your hook snags a purse with {coins} inside.', 'You fish up a sunken piggy bank: {coins}.'],
            item: ['Fish on! You catch {item}.', 'After a long fight you land {item}.', 'Something big bites… it\'s {item}!', 'You net {item}. Nice catch.'],
            both: ['You catch {item} that swallowed {coins}!', 'Double catch: {item} and a pouch of {coins}.', 'Your line comes up with {item} and {coins} tangled together.'],
            fail: ['You wait for hours. The fish are smarter than you today.', 'You caught a cold. Nothing else.', 'A seagull steals your bait.', 'Your line tangles in a tree. Not a fish tree.'],
        },
        breakText: 'Your **{tool}** bent in half fighting a monster fish. Grab a new one from `/shop` or `/craft`.',
    },
    hunt: {
        tools: ['golden_bow', 'hunting_bow'],
        stat: 'hunt_catches',
        outcomes: { fail: 30, coins: 30, item: 25, both: 15 },
        coins: [500, 3_000],
        loot: [
            { id: 'rabbit', weight: 25 }, { id: 'duck', weight: 20 }, { id: 'deer', weight: 15 }, { id: 'boar', weight: 12 },
            { id: 'skunk', weight: 9 }, { id: 'fox', weight: 8 }, { id: 'bear', weight: 5 }, { id: 'wolf', weight: 4 }, { id: 'tiger', weight: 1.5 }, { id: 'dragon', weight: 0.3 },
        ],
        messages: {
            coins: ['You miss every shot but find a lost hiker\'s stash: {coins}.', 'An arrow hits a hollow log and {coins} spill out.', 'You trade your trail mix to a forest ranger for {coins}.'],
            item: ['A clean shot! You bag {item}.', 'You track {item} for miles and finally catch it.', 'You set a trap and catch {item}.', '{item} wanders right into your path.'],
            both: ['You catch {item} and find {coins} near its den.', 'A successful hunt: {item} plus {coins} in a hunter\'s cache.', 'Your arrow hits {item} and a hanging coin pouch with {coins}.'],
            fail: ['You sneeze. Every animal within a mile leaves.', 'You spent three hours tracking a leaf.', 'Your arrows fly everywhere except at animals.', 'The animals form a union and refuse to be hunted today.'],
        },
        breakText: 'Your **{tool}** string snapped mid-draw. Get a new one from `/shop` or `/craft`.',
    },
};

export const postmemes = {
    platforms: [
        { id: 'video', name: 'Short-Video App', unit: 'views', description: 'Huge reach, brutal algorithm.', outcomes: { viral: 3, good: 18, ok: 38, flop: 26, dead: 15 } },
        { id: 'forum', name: 'Meme Forum', unit: 'upvotes', description: 'Picky crowd, loyal upvotes.', outcomes: { viral: 2, good: 22, ok: 40, flop: 24, dead: 12 } },
        { id: 'microblog', name: 'Microblog', unit: 'reposts', description: 'Fast, loud and chaotic.', outcomes: { viral: 2.5, good: 15, ok: 42, flop: 22, dead: 18.5 } },
        { id: 'groupchat', name: 'The Group Chat', unit: 'reactions', description: 'Safe, small, supportive.', outcomes: { viral: 0.5, good: 12, ok: 60, flop: 22, dead: 5.5 } },
        { id: 'aunt', name: 'Your Aunt\'s Feed', unit: 'likes', description: 'Minions and inspirational quotes.', outcomes: { viral: 1.5, good: 20, ok: 35, flop: 30, dead: 13.5 } },
    ],
    styles: [
        { id: 'fresh', name: 'Fresh OC', description: 'Original and risky.', modifiers: { viral: 1.5, dead: 1.1 } },
        { id: 'repost', name: 'Repost', description: 'Safe, but people notice.', modifiers: { viral: 0.5, flop: 1.3 } },
        { id: 'brainy', name: 'Galaxy Brain', description: 'Too smart for most.', modifiers: { good: 1.3, viral: 0.7 } },
        { id: 'copypasta', name: 'Copypasta', description: 'A wall of text. Bold.', modifiers: { dead: 1.4, ok: 1.1 } },
        { id: 'deepfried', name: 'Deep-Fried', description: 'High variance, high saturation.', modifiers: { viral: 2, dead: 1.5 } },
    ],
    rewards: {
        viral: { coins: [5_000, 12_000], itemChance: 0.6, items: ['golden_toad', 'circuit_board', 'normie_box'] },
        good: { coins: [1_200, 3_200], itemChance: 0.25, items: ['circuit_board', 'cookie', 'duct_tape'] },
        ok: { coins: [300, 1_000], itemChance: 0.1, items: ['cookie', 'candy'] },
    },
    /** Result heading, then the result line. Placeholders: {platform}, {style}, {unit}. */
    headlines: {
        viral: ['Your {style} meme blew up on {platform}!', '{platform} cannot stop sharing your {style} meme'],
        good: ['{platform} liked your {style} meme', 'Your {style} meme is doing numbers on {platform}'],
        ok: ['Your {style} meme did alright on {platform}', '{platform} gave your {style} meme a polite nod'],
        flop: ['Your {style} meme flopped on {platform}', '{platform} scrolled right past your {style} meme'],
        dead: ['{platform} declared your {style} meme dead', 'Your {style} meme died on {platform}'],
    },
    bodies: {
        viral: ['Millions of {unit} in an hour. Brands are already sliding into your inbox.', 'It is everywhere. Even people who hate memes are passing it around.'],
        good: ['It picked up a healthy pile of {unit} and a handful of new followers.', 'People are tagging their friends in the comments. Nice.'],
        ok: ['A few hundred {unit} and one comment that just says "lol".', 'Nothing special, but somebody\'s mum loved it.'],
        flop: ['It got zero {unit}. Not even a pity one.', 'The algorithm took one look and buried it.'],
        dead: ['Everyone saw this exact meme last week. Shameful.', 'It was so stale the comments filled up with skull emojis.'],
    },
    timeout: ['You took too long, so no meme got posted.', 'You stared at the post button until the moment passed.'],
};

/** /highlow footers. */
export const highlow = {
    lossRemarks: ['So close. Or not.', 'The numbers were not on your side.', 'Better luck next round.', 'Numbers: 1, you: 0.'],
    timeout: 'This game of high-low expired.',
};
