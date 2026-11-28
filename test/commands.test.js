import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, allText, customIds, findComponent, findId, OWNER_ID } from './helpers/harness.js';

const EPHEMERAL = 1 << 6;
const msgOf = (call) => (call.kind === 'callback' ? call.body.data : call.body);
const textOf = (call) => allText(msgOf(call));

function setup(seed = 7) {
    const h = createHarness({ seed });
    const u = h.user('100000000000000001', 'Moin');
    const v = h.user('100000000000000002', 'Vera');
    return { h, u, v };
}

test('income commands: beg, dig/fish/hunt layouts, crime minimum, cooldowns', async () => {
    const { h, u, v } = setup();
    const beg = await h.command(u, 'beg');
    assert.equal(beg.calls[0].body.type, 4);
    assert.match(textOf(beg.calls[0]), /^### [^\n]+\n[^\n]+\n-# [^\n]+$/, 'donor heading, line, footer');
    const cd = await h.command(u, 'beg');
    assert.equal(cd.calls[0].body.data.flags & EPHEMERAL, EPHEMERAL);
    assert.match(textOf(cd.calls[0]), /again <t:\d+:R>/);

    const noTool = await h.command(u, 'dig');
    assert.match(textOf(noTool.calls[0]), /need a \*\*Shovel\*\*/);
    for (const tool of ['golden_shovel', 'golden_pole', 'golden_bow']) h.game.inventory.add(u.id, tool, 1);
    let sawCoins = false;
    let sawTokens = false;
    for (let i = 0; i < 30; i++) {
        h.advance(60_000);
        for (const kind of ['dig', 'fish', 'hunt']) {
            const r = await h.command(u, kind);
            assert.equal(r.calls[0].body.type, 4, kind);
            const parts = msgOf(r.calls[0]).components[0].components;
            const body = parts[0].content;
            if (body.includes('⏣')) {
                sawCoins = true;
                assert.equal(parts[1].type, 14, 'a divider separates the result from the footer');
                assert.match(textOf(r.calls[0]), /-# Multi Bonus: \+\d+%/);
            }
            if (kind === 'fish' && /-# \+\d+ 🎫 Fish Tokens/.test(textOf(r.calls[0]))) sawTokens = true;
        }
    }
    assert.ok(sawCoins && sawTokens);
    assert.equal(h.game.inventory.count(u.id, 'golden_bow'), 1, 'golden tools never break');

    const broke = await h.command(v, 'crime');
    assert.match(textOf(broke.calls[0]), /at least/);
    h.assertClean();
});

test('/search and /crime: pick once, outcome-coloured disabled buttons, timeout closes the prompt', async () => {
    const { h, u, v } = setup();
    const start = await h.command(u, 'search');
    const body = msgOf(start.calls[0]);
    assert.match(allText(body), new RegExp(`^### <@${u.id}>, where do you want to search\\?\\n-# Pick a spot below to start searching it!`));
    const picks = customIds(body.components).filter((id) => id.startsWith('search:pick:'));
    assert.equal(picks.length, 3);
    const stranger = await h.click(v, picks[0], body);
    assert.match(textOf(stranger.calls[0]), /belongs to/);
    const pick = await h.click(u, picks[1], body);
    assert.equal(pick.calls[0].body.type, 7);
    const result = msgOf(pick.calls[0]);
    assert.match(allText(result), new RegExp(`^### <@${u.id}> searched (the|your) `));
    assert.match(allText(result), /\n-# Multi Bonus: \+\d+%/);
    const styles = picks.map((id) => findComponent(result, id));
    assert.ok(styles.every((b) => b.disabled), 'every option is disabled after the pick');
    assert.ok([3, 4].includes(styles[1].style), 'the picked spot is green or red');
    assert.ok(styles[0].style === 2 && styles[2].style === 2);
    const again = await h.click(u, picks[2], body);
    assert.equal(again.calls[0].body.type, 4);
    assert.match(textOf(again.calls[0]), /expired/);
    assert.equal((await h.runLater(31_000)).length, 0, 'no timeout edit once answered');

    h.game.economy.credit(u.id, 5_000);
    const crime = await h.command(u, 'crime');
    assert.match(textOf(crime.calls[0]), new RegExp(`^### <@${u.id}>, which crime do you want to commit\\?`));
    const late = await h.runLater(31_000);
    assert.equal(late.length, 1);
    assert.match(allText(late[0].body), /nerves|hesitated/);
    assert.ok(customIds(late[0].body.components).every((id) => findComponent(late[0].body, id).disabled));
    h.assertClean();
});

test('/postmemes: platform and meme type menus, one post per prompt, unanswered prompts close', async () => {
    const { h, u } = setup();
    const missing = await h.command(u, 'postmemes');
    assert.match(textOf(missing.calls[0]), /Laptop/);
    h.game.inventory.add(u.id, 'laptop', 5);
    const open = await h.command(u, 'postmemes');
    assert.equal(open.calls[0].body.type, 4);
    let msg = msgOf(open.calls[0]);
    assert.match(allText(msg), new RegExp(`^### <@${u.id}>, pick a platform and a meme type!`));
    assert.equal(findComponent(msg, findId(msg, 'pm:post:')).disabled, true, 'Post waits for both choices');
    msg = msgOf((await h.select(u, findId(msg, 'pm:plat:'), ['forum'], msg)).calls[0]);
    assert.equal(findComponent(msg, findId(msg, 'pm:plat:')).options.find((o) => o.value === 'forum').default, true);
    msg = msgOf((await h.select(u, findId(msg, 'pm:style:'), ['fresh'], msg)).calls[0]);
    const postId = findId(msg, 'pm:post:');
    assert.match(postId, /:forum:fresh$/);
    assert.ok(!findComponent(msg, postId).disabled, 'Post is enabled once both are chosen');
    const posted = await h.click(u, postId, msg);
    assert.equal(posted.calls[0].body.type, 7);
    const result = msgOf(posted.calls[0]);
    assert.match(allText(result), /^### .*Meme Forum|^### .*Fresh OC/);
    assert.ok(customIds(result.components).every((id) => findComponent(result, id).disabled));
    const again = await h.click(u, postId, msg);
    assert.match(textOf(again.calls[0]), /expired/);

    h.advance(10 * 60_000);
    await h.command(u, 'postmemes');
    const late = await h.runLater(61_000);
    assert.equal(late.length, 1, 'only the unanswered prompt is edited');
    assert.match(allText(late[0].body), /no meme got posted|moment passed/);
    assert.ok(customIds(late[0].body.components).every((id) => findComponent(late[0].body, id).disabled));
    h.assertClean();
});

test('/trivia and /highlow: answers settle once; timeouts reveal the answer', async () => {
    const { h, u } = setup();
    const q = await h.command(u, 'trivia');
    const answers = customIds(msgOf(q.calls[0]).components).filter((id) => id.startsWith('trivia:ans:'));
    assert.equal(answers.length, 4);
    const a = await h.click(u, answers[0]);
    assert.equal(a.calls[0].body.type, 7);
    assert.match(textOf(a.calls[0]), /Correct!|Wrong!/);
    assert.equal((await h.runLater(20_000)).length, 0);

    h.advance(60_000);
    await h.command(u, 'trivia');
    const timeout = await h.runLater(20_000);
    assert.match(allText(timeout[0].body), /Time's up/);

    const hl = await h.command(u, 'highlow');
    assert.match(textOf(hl.calls[0]), new RegExp(`^### <@${u.id}>'s high-low game\nI'm thinking of a secret number`));
    const guess = findId(msgOf(hl.calls[0]), 'hl:guess:');
    const g = await h.click(u, guess);
    assert.match(textOf(g.calls[0]), new RegExp(`^### <@${u.id}>'s (winning|losing) high-low game`));
    assert.match(textOf(g.calls[0]), /secret number was/);
    h.advance(60_000);
    await h.command(u, 'highlow');
    const expired = await h.runLater(31_000);
    assert.match(allText(expired[0].body), new RegExp(`### <@${u.id}>'s expired high-low game\nTime's up!`));
    h.assertClean();
});

test('/slots and /snakeeyes: the reel layout, animated frames, settled result, spin again, change bet, payouts', async () => {
    const { h, u } = setup();
    h.game.economy.credit(u.id, 1_000_000);
    const bad = await h.command(u, 'slots', { options: [{ type: 3, name: 'bet', value: '5' }] });
    assert.match(textOf(bad.calls[0]), /minimum bet/);
    const spin = await h.command(u, 'slots', { options: [{ type: 3, name: 'bet', value: '1000' }] });
    assert.equal(spin.calls[0].body.type, 4);
    const firstMsg = msgOf(spin.calls[0]);
    const first = firstMsg.embeds[0];
    assert.equal(first.title, "Moin's Slot Machine");
    assert.match(first.description, /^Pocket: \*\*⏣ [\d,]+\*\*\nWinnings: \*\*⏣ 0\*\*\n-# Net: \*\*⏣ 0\*\*/);
    assert.equal(first.description.split('\n').filter((l) => l.startsWith('## ')).length, 3, 'three reel rows');
    assert.match(first.description, /\n## ▶️ \*\*\[\*\* .+ \*\*\]\*\*\n/, 'the middle row is the payline');
    assert.equal(first.footer.text, 'Bet: ⏣ 1,000 | Min: ⏣ 100 | Max: ⏣ 250,000');
    assert.ok(customIds(firstMsg.components).every((id) => findComponent(firstMsg, id).disabled), 'buttons wait for the result');

    const frames = await h.runFor(2_000);
    assert.equal(frames.length, 3, 'two more spinning frames, then the result');
    const final = frames.at(-1).body;
    assert.notEqual(final.embeds[0].color, first.color, 'the result is green or red');
    assert.match(final.embeds[0].description, new RegExp(`^Pocket: \\*\\*⏣ ${h.game.users.get(u.id).wallet.toLocaleString('en-US')}\\*\\*`));
    assert.ok(customIds(final.components).every((id) => !findComponent(final, id).disabled));
    assert.equal(h.game.stats.counters(u.id).slots_played, 1);

    h.advance(5_000);
    const again = await h.click(u, findId(final, 'sl:again:'), final);
    assert.equal(again.calls[0].body.type, 7);
    await h.runFor(2_000);
    const machine = h.lastMessage();
    const pay = await h.click(u, findId(machine, 'sl:pay:'), machine);
    assert.equal(msgOf(pay.calls[0]).embeds[0].title, 'Slot Machine Payouts');
    assert.equal(msgOf(pay.calls[0]).flags & EPHEMERAL, EPHEMERAL);
    const change = await h.click(u, findId(machine, 'sl:bet:'), machine);
    assert.equal(change.calls[0].body.type, 9);
    h.advance(5_000);
    const sub = await h.submit(u, change.calls[0].body.data.custom_id, { bet: '2k' }, machine);
    assert.equal(sub.calls[0].body.type, 7);
    assert.match(msgOf(sub.calls[0]).embeds[0].footer.text, /^Bet: ⏣ 2,000 \|/);
    await h.runFor(2_000);
    assert.equal(h.game.stats.counters(u.id).slots_played, 3);

    const se = await h.command(u, 'snakeeyes', { options: [{ type: 3, name: 'bet', value: '5000' }] });
    const rolling = msgOf(se.calls[0]).embeds[0];
    assert.equal(rolling.title, "Moin's Snake Eyes Game");
    assert.match(rolling.description, /\nWinnings: \*\*Rolling\.\.\.\*\*\n/);
    assert.equal(rolling.footer.text, 'Bet: ⏣ 5,000 | Payouts: 1 eye (2x) 2 eyes (15x)');
    const rolled = await h.runFor(2_000);
    assert.equal(rolled.length, 1);
    assert.match(rolled[0].body.embeds[0].description, /\nWinnings: \*\*⏣ \+?-?[\d,]+\*\*\n/);
    h.assertClean();
});

test('/work: list with apply select, shift minigame pays once, resign confirmation', async () => {
    const { h, u } = setup();
    const list = await h.command(u, 'work', { subcommand: 'list' });
    assert.match(textOf(list.calls[0]), /Available Jobs/);
    const apply = await h.select(u, findId(msgOf(list.calls[0]), 'work:apply:'), ['chat_moderator']);
    assert.equal(apply.calls[0].body.type, 7);
    assert.match(allText(apply.calls.find((c) => c.kind === 'followup').body), /hired/);

    const shift = await h.command(u, 'work', { subcommand: 'shift' });
    const options = customIds(msgOf(shift.calls[0]).components).filter((id) => id.startsWith('work:ans:'));
    assert.ok(options.length >= 4);
    const done = await h.click(u, options[0]);
    assert.match(textOf(done.calls[0]), /earned/);
    const twice = await h.click(u, options[1]);
    assert.match(textOf(twice.calls[0]), /expired/);
    const cooldown = await h.command(u, 'work', { subcommand: 'shift' });
    assert.match(textOf(cooldown.calls[0]), /work shift/);

    const info = await h.command(u, 'work', { subcommand: 'info' });
    assert.match(textOf(info.calls[0]), /Chat Moderator/);
    const resign = await h.command(u, 'work', { subcommand: 'resign' });
    const yes = await h.click(u, findId(msgOf(resign.calls[0]), 'work:resign:'));
    assert.match(textOf(yes.calls[0]), /Resigned/);
    assert.equal(h.game.users.get(u.id).job_id, null);
    h.assertClean();
});

test('items: inventory filter, item embed, use (lootbox/bank note/effect/xp/premium), shop and craft modals', async () => {
    const { h, u } = setup();
    h.game.economy.credit(u.id, 500_000);
    for (const [id, qty] of [['normie_box', 2], ['bank_note', 1], ['lucky_clover', 1], ['apple', 3], ['premium_pass', 1], ['shovel', 1]]) h.game.inventory.add(u.id, id, qty);

    const inv = await h.command(u, 'inventory');
    assert.match(textOf(inv.calls[0]), /### <@100000000000000001>'s Inventory\n-# Total Value: [\d,]+\n-# Page Value: [\d,]+/);
    assert.match(textOf(inv.calls[0]), /\*\*📦 Normie Box\*\* ─ 2\n└ Loot Box/);
    const filtered = await h.select(u, findId(msgOf(inv.calls[0]), 'inv:cat:'), ['tool']);
    assert.match(textOf(filtered.calls[0]), /Shovel/);
    assert.doesNotMatch(textOf(filtered.calls[0]), /Apple/);

    const info = await h.command(u, 'item', { options: [{ type: 3, name: 'item', value: 'shovel' }] });
    assert.equal(msgOf(info.calls[0]).embeds[0].fields[0].name, 'Value');

    for (const id of ['normie_box', 'bank_note', 'lucky_clover', 'apple', 'premium_pass']) {
        const r = await h.command(u, 'use', { options: [{ type: 3, name: 'item', value: id }, { type: 3, name: 'quantity', value: 'all' }] });
        assert.equal(r.calls[0].body.type, 4, id);
        assert.match(textOf(r.calls[0]), /Used /);
    }
    assert.ok(h.game.effects.isPremium(h.game.users.get(u.id)));
    const notUsable = await h.command(u, 'use', { options: [{ type: 3, name: 'item', value: 'shovel' }] });
    assert.match(textOf(notUsable.calls[0]), /can't be used/);

    const shop = await h.command(u, 'shop', { subcommand: 'view' });
    const buy = await h.select(u, findId(msgOf(shop.calls[0]), 'shop:buy:'), ['shovel']);
    assert.equal(buy.calls[0].body.type, 9);
    const bought = await h.submit(u, buy.calls[0].body.data.custom_id, { qty: '2' });
    assert.equal(bought.calls[0].body.type, 7);
    assert.match(allText(bought.calls.find((c) => c.kind === 'followup').body), /Purchase complete/);
    const gems = await h.select(u, findId(h.lastMessage(), 'shop:cur:'), ['gems']);
    assert.match(textOf(gems.calls[0]), /Premium Pass/);
    const sell = await h.command(u, 'shop', { subcommand: 'sell', options: [{ type: 3, name: 'item', value: 'shovel' }, { type: 3, name: 'quantity', value: '1' }] });
    assert.match(textOf(sell.calls[0]), /You sold/);

    for (const [id, qty] of [['scrap_metal', 2], ['plank', 1], ['duct_tape', 1]]) h.game.inventory.add(u.id, id, qty);
    const craft = await h.command(u, 'craft');
    const pick = await h.select(u, findId(msgOf(craft.calls[0]), 'craft:pick:'), ['shovel']);
    assert.equal(pick.calls[0].body.type, 9);
    const made = await h.submit(u, pick.calls[0].body.data.custom_id, { qty: 'max' });
    assert.match(allText(made.calls.find((c) => c.kind === 'followup').body), /You crafted/);
    const missing = await h.select(u, findId(h.lastMessage(), 'craft:pick:'), ['laptop']);
    assert.match(textOf(missing.calls[0]), /Missing ingredients/);
    h.assertClean();
});

test('friends: request → accept (only by target), share coins with confirmation + DM, inspect, remove', async () => {
    const { h, u, v } = setup();
    const resolved = { users: { [v.id]: v } };
    const req = await h.command(u, 'friends', { subcommand: 'add', options: [{ type: 6, name: 'user', value: v.id }], resolved });
    assert.deepEqual(msgOf(req.calls[0]).allowed_mentions, { users: [v.id] }, 'pings only the target');
    const accept = findId(msgOf(req.calls[0]), 'fr:accept:');
    const wrong = await h.click(u, accept);
    assert.match(textOf(wrong.calls[0]), /Only <@/);
    const ok = await h.click(v, accept);
    assert.match(textOf(ok.calls[0]), /now friends/);
    assert.ok(h.game.friends.areFriends(u.id, v.id));

    h.game.economy.credit(u.id, 10_000);
    const share = await h.command(u, 'friends', { group: 'share', subcommand: 'coins', options: [{ type: 6, name: 'user', value: v.id }, { type: 3, name: 'amount', value: '2500' }, { type: 3, name: 'message', value: 'for **snacks**' }], resolved });
    const send = await h.click(u, findId(msgOf(share.calls[0]), 'fr:send:'));
    assert.match(textOf(send.calls[0]), /Sent/);
    assert.equal(h.game.users.get(v.id).wallet, 2_500);
    assert.ok(h.api.calls.some((c) => c.kind === 'dm' && c.userId === v.id));
    const replay = await h.click(u, findId(msgOf(share.calls[0]), 'fr:send:'));
    assert.match(textOf(replay.calls[0]), /expired/, 'confirmation cannot be replayed');

    const inspect = await h.command(u, 'friends', { subcommand: 'inspect', options: [{ type: 6, name: 'user', value: v.id }], resolved });
    assert.match(textOf(inspect.calls[0]), /Coins sent:\*\* ⏣ 2,500/);
    const list = await h.command(u, 'friends', { subcommand: 'list' });
    assert.match(textOf(list.calls[0]), /1 \/ 15/);
    const rm = await h.command(u, 'friends', { subcommand: 'remove', options: [{ type: 6, name: 'user', value: v.id }], resolved });
    await h.click(u, findId(msgOf(rm.calls[0]), 'fr:remove:'));
    assert.equal(h.game.friends.areFriends(u.id, v.id), false);
    await assert.rejects(async () => h.game.friends.request(u.id, v.id), /removed this friend recently/);
    h.assertClean();
});

test('profile tabs, compare embed and leaderboard with leaderboard badges', async () => {
    const { h, u, v } = setup();
    const resolved = { users: { [v.id]: v } };
    h.game.economy.credit(u.id, 1_000_000);
    h.game.economy.credit(v.id, 50);
    h.game.stats.inc(u.id, 'beg_success', 10_000);
    h.game.progression.evaluate(u.id);
    h.game.progression.setLeaderboardBadge(u.id, 'beggar');

    const prof = await h.command(u, 'profile');
    const body = msgOf(prof.calls[0]);
    assert.equal(body.components[0].components[0].type, 9, 'section with avatar thumbnail');
    for (const tab of ['work', 'gambling', 'cooldowns', 'effects', 'main']) {
        const r = await h.select(u, `prof:tab:${u.id}:${u.id}`, [tab]);
        assert.equal(r.calls[0].body.type, 7, tab);
    }
    const cmp = await h.command(u, 'compare', { options: [{ type: 6, name: 'user', value: v.id }], resolved });
    assert.equal(msgOf(cmp.calls[0]).embeds[0].fields.length, 9);
    const lb = await h.command(u, 'leaderboard');
    assert.match(textOf(lb.calls[0]), /🥇 🥣 \*\*Moin\*\* ─ ⏣ [\d,]+\n🥈 \*\*Vera\*\* ─ ⏣ 50/);
    assert.match(textOf(lb.calls[0]), /Your rank: #1/);
    const lvl = await h.select(u, findId(msgOf(lb.calls[0]), 'lb:kind:'), ['level']);
    assert.match(textOf(lvl.calls[0]), /Leaderboard: Level/);
    h.assertClean();
});

test('advancements: level pages and a two-step prestige', async () => {
    const { h, u } = setup();
    const levels = await h.command(u, 'advancements', { subcommand: 'levels' });
    assert.match(textOf(levels.calls[0]), /\*\*Level 1\*\*/);
    const next = await h.click(u, findId(msgOf(levels.calls[0]), `adv:lv:${u.id}:1`));
    assert.match(textOf(next.calls[0]), /\*\*Level 6\*\*/);

    h.game.users.update(u.id, { level: 85 });
    h.game.economy.credit(u.id, 25_000_000);
    const pre = await h.command(u, 'advancements', { subcommand: 'prestige' });
    const step1 = await h.click(u, findId(msgOf(pre.calls[0]), 'adv:pre:'));
    assert.match(textOf(step1.calls[0]), /absolutely sure/);
    const step2 = await h.click(u, findId(msgOf(step1.calls[0]), 'adv:yes:'));
    assert.match(textOf(step2.calls[0]), /Prestige 1!/);
    const user = h.game.users.get(u.id);
    assert.equal(user.prestige, 1);
    assert.equal(user.wallet, 0);
    assert.equal(h.game.inventory.count(u.id, 'prestige_pack'), 1);
    h.assertClean();
});

test('title, multipliers, currencylog, help and premium', async () => {
    const { h, u } = setup();
    h.game.titles.unlock(u.id, 'Crafter');
    const list = await h.command(u, 'title', { subcommand: 'list' });
    const equip = await h.select(u, findId(msgOf(list.calls[0]), 'title:set:'), ['Crafter']);
    assert.match(textOf(equip.calls[0]), /Equipped: \*\*Crafter\*\*/);
    const set = await h.command(u, 'title', { subcommand: 'set', options: [{ type: 3, name: 'title', value: 'Nope' }] });
    assert.match(textOf(set.calls[0]), /haven't unlocked/);

    h.game.users.update(u.id, { level: 20 });
    const multi = await h.command(u, 'multipliers');
    const mm = msgOf(multi.calls[0]);
    assert.match(textOf(multi.calls[0]), /^### Your Coin Multipliers\nTotal: \*\*\+\d+%\*\*/);
    assert.match(textOf(multi.calls[0]), /` \+\d+% ` Level Rewards/);
    h.game.effects.grantPremium(u.id, 3_600_000);
    const xp = await h.select(u, findId(mm, 'mult:kind:'), ['xp'], mm);
    assert.match(textOf(xp.calls[0]), /^### Your XP Multipliers\nTotal: \*\*1\.25x\*\*/);
    assert.match(textOf(xp.calls[0]), /` 1\.25x ` Premium \(expires <t:\d+:R>\)/);
    const luck = await h.select(u, findId(mm, 'mult:kind:'), ['luck'], mm);
    assert.match(textOf(luck.calls[0]), /^### Your Luck Multipliers\nTotal: \*\*\+10%\*\*/);
    h.game.effects.revokePremium(u.id);

    for (let i = 0; i < 8; i++) h.game.economy.grant(u.id, { coins: 10 + i }, { kind: `test ${i}` });
    const log = await h.command(u, 'currencylog');
    const lm = msgOf(log.calls[0]);
    assert.equal(lm.flags & EPHEMERAL, EPHEMERAL);
    assert.match(textOf(log.calls[0]), /^### Currency Log\n\*\*Test 7\*\*\n├ <t:\d+:R>\n└ ⏣ 17 in pocket/);
    const page2 = await h.click(u, findId(lm, `log:page:${u.id}:all:1`), lm);
    assert.match(textOf(page2.calls[0]), /Page 2 of 2/);
    const filtered = await h.select(u, findId(lm, 'log:filter:'), ['items'], lm);
    assert.match(textOf(filtered.calls[0]), /No transactions match this filter/);

    const help = await h.command(u, 'help');
    assert.match(msgOf(help.calls[0]).embeds[0].description, /`\/balance`/);
    const items = await h.select(u, `help:cat:${u.id}`, ['items']);
    assert.match(msgOf(items.calls[0]).embeds[0].description, /`\/shop buy`/);
    const prem = await h.command(u, 'premium');
    assert.match(textOf(prem.calls[0]), /do not have Premium/);
    h.assertClean();
});

test('/adventure: gear modal (checkbox group), steps, backpack, finish and loot payout', async () => {
    const { h, u } = setup(3);
    const none = await h.command(u, 'adventure');
    const startId = findId(msgOf(none.calls[0]), 'advn:start:');
    assert.ok(customIds(msgOf(none.calls[0]).components).length === 1);
    h.game.inventory.add(u.id, 'adventure_ticket', 1);
    h.game.inventory.add(u.id, 'flashlight', 1);
    h.game.inventory.add(u.id, 'life_saver', 1);
    const open = await h.click(u, startId);
    assert.equal(open.calls[0].body.type, 9);
    const gear = open.calls[0].body.data.components[1].component;
    assert.equal(gear.type, 22, 'checkbox group');
    const started = await h.submit(u, open.calls[0].body.data.custom_id, { gear: ['flashlight', 'life_saver'] });
    assert.equal(started.calls[0].body.type, 7);
    assert.equal(h.game.inventory.count(u.id, 'adventure_ticket'), 0);
    assert.equal(h.game.inventory.count(u.id, 'flashlight'), 0, 'gear goes into the backpack');

    let finished = null;
    for (let step = 0; step < 12 && !finished; step++) {
        const msg = h.lastMessage();
        const opt0 = customIds(msg.components).find((id) => id.startsWith('advn:opt:'));
        const chosen = await h.click(u, opt0, msg);
        assert.equal(chosen.calls[0].body.type, 7);
        const node = h.lastMessage();
        const bag = await h.click(u, findId(node, 'advn:bag:'), node);
        assert.equal(msgOf(bag.calls[0]).flags & EPHEMERAL, EPHEMERAL);
        const next = await h.click(u, findId(node, 'advn:next:'), node);
        if (/Adventure (complete|over)/.test(textOf(next.calls[0]))) finished = next;
    }
    assert.ok(finished, 'adventure finishes');
    assert.equal(h.game.stats.counters(u.id).adventures_completed, 1);
    assert.equal(h.game.sessions.latest(u.id, 'adventure'), null);
    h.assertClean();
});

test('admin commands are owner-only and work for the owner', async () => {
    const { h, u } = setup();
    const owner = h.user(OWNER_ID, 'Owner');
    const resolved = { users: { [u.id]: u } };
    const denied = await h.command(u, 'grant', { subcommand: 'coins', options: [{ type: 6, name: 'user', value: u.id }, { type: 3, name: 'amount', value: '1m' }], resolved });
    assert.match(textOf(denied.calls[0]), /Only bot administrators/);
    assert.equal(h.game.users.get(u.id).wallet, 0);

    await h.command(owner, 'grant', { subcommand: 'coins', options: [{ type: 6, name: 'user', value: u.id }, { type: 3, name: 'amount', value: '1m' }], resolved });
    assert.equal(h.game.users.get(u.id).wallet, 1_000_000);
    const inf = await h.command(owner, 'grant', { subcommand: 'coins', options: [{ type: 6, name: 'user', value: u.id }, { type: 3, name: 'amount', value: 'Infinity' }], resolved });
    assert.match(textOf(inf.calls[0]), /not a valid amount/);
    await h.command(owner, 'grant', { subcommand: 'item', options: [{ type: 6, name: 'user', value: u.id }, { type: 3, name: 'item', value: 'diamond' }, { type: 3, name: 'amount', value: '2' }], resolved });
    assert.equal(h.game.inventory.count(u.id, 'diamond'), 2);
    await h.command(owner, 'grant', { subcommand: 'levels', options: [{ type: 6, name: 'user', value: u.id }, { type: 4, name: 'amount', value: 10 }], resolved });
    assert.equal(h.game.users.get(u.id).level, 10);
    await h.command(owner, 'grant', { subcommand: 'premium', options: [{ type: 6, name: 'user', value: u.id }, { type: 3, name: 'duration', value: '7d' }], resolved });
    assert.ok(h.game.effects.isPremium(h.game.users.get(u.id)));
    await h.command(owner, 'revoke', { subcommand: 'coins', options: [{ type: 6, name: 'user', value: u.id }, { type: 3, name: 'amount', value: '500000' }], resolved });
    assert.ok(h.game.users.get(u.id).wallet < 1_000_000);
    await h.command(owner, 'godmode', { options: [{ type: 6, name: 'user', value: u.id }, { type: 3, name: 'duration', value: 'permanent' }], resolved });
    await h.command(u, 'beg');
    const noCooldown = await h.command(u, 'beg');
    assert.equal(noCooldown.calls[0].body.data.flags & EPHEMERAL, 0, 'god mode skips cooldowns');
    h.assertClean();
});

test('autocomplete handlers return at most 25 choices', async () => {
    const { h, u } = setup();
    h.game.inventory.add(u.id, 'apple', 1);
    const cases = [
        ['item', [{ type: 3, name: 'item', value: '', focused: true }]],
        ['use', [{ type: 3, name: 'item', value: 'ap', focused: true }]],
        ['shop', [{ type: 1, name: 'buy', options: [{ type: 3, name: 'item', value: 'sh', focused: true }] }]],
        ['work', [{ type: 1, name: 'apply', options: [{ type: 3, name: 'job', value: '', focused: true }] }]],
    ];
    for (const [name, options] of cases) {
        const r = await h.autocomplete(u, name, options);
        assert.equal(r.calls[0].body.type, 8, name);
        assert.ok(r.calls[0].body.data.choices.length <= 25);
    }
    const use = await h.autocomplete(u, 'use', [{ type: 3, name: 'item', value: 'ap', focused: true }]);
    assert.equal(use.calls[0].body.data.choices[0].value, 'apple');
    h.assertClean();
});
