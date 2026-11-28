import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, allText, customIds, findId } from './helpers/harness.js';

const V2 = 1 << 15;
const EPHEMERAL = 1 << 6;

function buttons(body) {
    const out = [];
    const walk = (c) => {
        if (!c) return;
        if (c.type === 2) out.push(c);
        (c.components ?? []).forEach(walk);
    };
    (body.components ?? []).forEach(walk);
    return out;
}

test('/balance renders the spec layout and the deposit modal flow updates the card + sends an ephemeral confirmation', async () => {
    const h = createHarness();
    const moin = h.user('100000000000000001', 'Moin');
    h.game.economy.grant(moin.id, { coins: 50_000, gems: 175, fish_tokens: 4_854, skin_fragments: 7_588 }, { kind: 'test' });

    const { calls } = await h.command(moin, 'balance');
    assert.equal(calls[0].kind, 'callback');
    assert.equal(calls[0].body.type, 4);
    const body = calls[0].body.data;
    assert.equal(body.flags & V2, V2, 'uses Components V2');
    const t = allText(body);
    assert.match(t, /### Moin's Balances\n-# Global Rank: #1/);
    assert.match(t, /🪙 50,000/);
    assert.match(t, /🏦 0 \/ 5,000/);
    assert.match(t, /🧩 7,588/);
    assert.match(t, /🎫 4,854/);
    assert.match(t, /💎 175/);
    assert.deepEqual(buttons(body).map((b) => b.label ?? b.emoji?.name), ['Withdraw', 'Deposit', 'Net worth', '🔄']);
    assert.ok(buttons(body).every((b) => b.style === 2), 'all grey buttons');

    // Deposit → modal
    const open = await h.click(moin, findId(body, 'bal:dp:'));
    assert.equal(open.calls[0].body.type, 9);
    const modal = open.calls[0].body.data;
    assert.equal(modal.title, 'Deposit');
    assert.equal(modal.components[0].type, 18, 'uses a Label component');
    assert.equal(modal.components[0].component.type, 4);

    // Submit → UPDATE_MESSAGE (refreshed card) + ephemeral CV2 follow-up
    const sub = await h.submit(moin, modal.custom_id, { amount: '2k' }, h.lastMessage());
    assert.equal(sub.calls[0].body.type, 7, 'updates the balance message');
    assert.match(allText(sub.calls[0].body.data), /🏦 2,000 \/ 5,000/);
    const followup = sub.calls.find((c) => c.kind === 'followup');
    assert.ok(followup, 'sends a follow-up');
    assert.equal(followup.body.flags, V2 | EPHEMERAL);
    assert.match(allText(followup.body), /Deposit complete[\s\S]*2,000/);
    assert.equal(h.game.users.get(moin.id).bank, 2_000);
});

test('/balance withdraw modal, net worth toggle, refresh and ownership checks', async () => {
    const h = createHarness();
    const moin = h.user('100000000000000001', 'Moin');
    const other = h.user('100000000000000002', 'Other');
    h.game.economy.grant(moin.id, { coins: 10_000, items: [{ id: 'diamond', qty: 1 }] }, { kind: 'test' });
    h.game.economy.deposit(moin.id, '4000');

    await h.command(moin, 'balance');
    const msg = h.lastMessage();

    const nw = await h.click(moin, findId(msg, 'bal:nw:'), msg);
    assert.equal(nw.calls[0].body.type, 7);
    const nwText = allText(nw.calls[0].body.data);
    assert.match(nwText, /### Moin's Net Worth/);
    assert.match(nwText, /-# Coins\n🪙 10,000/);
    assert.match(nwText, /-# Inventory\n🎒 200,000/);
    assert.match(nwText, /-# Market\n🏪 0/);
    assert.match(nwText, /-# Total\n💰 210,000/);
    assert.deepEqual(buttons(nw.calls[0].body.data).map((b) => b.label ?? b.emoji?.name), ['Withdraw', 'Deposit', 'Balance', '🔄']);

    const nwMsg = h.lastMessage();
    const wd = await h.click(moin, findId(nwMsg, 'bal:wd:'), nwMsg);
    assert.equal(wd.calls[0].body.type, 9);
    const sub = await h.submit(moin, wd.calls[0].body.data.custom_id, { amount: 'all' }, nwMsg);
    assert.equal(sub.calls[0].body.type, 7);
    assert.match(allText(sub.calls[0].body.data), /Net Worth/, 'stays on the net worth view');
    assert.match(allText(sub.calls.find((c) => c.kind === 'followup').body), /Withdrawal complete[\s\S]*4,000/);
    assert.equal(h.game.users.get(moin.id).bank, 0);

    const back = await h.click(moin, findId(h.lastMessage(), 'bal:bal:'));
    assert.match(allText(back.calls[0].body.data), /Balances/);

    const refresh = await h.click(moin, findId(h.lastMessage(), 'bal:rf:'));
    assert.equal(refresh.calls[0].body.type, 7);

    const stranger = await h.click(other, findId(h.lastMessage(), 'bal:rf:'));
    assert.equal(stranger.calls[0].body.type, 4);
    assert.equal(stranger.calls[0].body.data.flags & EPHEMERAL, EPHEMERAL);
    assert.match(allText(stranger.calls[0].body.data), /belongs to/);
});

test('/balance of another user disables money buttons; invalid amounts give an ephemeral error', async () => {
    const h = createHarness();
    const moin = h.user('100000000000000001', 'Moin');
    const other = h.user('100000000000000002', 'Other');
    const resolved = { users: { [other.id]: other } };
    const { calls } = await h.command(moin, 'balance', { options: [{ type: 6, name: 'user', value: other.id }], resolved });
    const b = buttons(calls[0].body.data);
    assert.equal(b[0].disabled, true);
    assert.equal(b[1].disabled, true);
    assert.match(allText(calls[0].body.data), /Other's Balances/);

    h.game.economy.grant(moin.id, { coins: 100 }, { kind: 'test' });
    await h.command(moin, 'balance');
    const open = await h.click(moin, findId(h.lastMessage(), 'bal:dp:'));
    const sub = await h.submit(moin, open.calls[0].body.data.custom_id, { amount: 'lots' });
    assert.equal(sub.calls[0].body.type, 4);
    assert.equal(sub.calls[0].body.data.flags, V2 | EPHEMERAL);
    assert.match(allText(sub.calls[0].body.data), /not a valid amount/);
});

test('/achievements shows rewards as a reply tree with progress bars, filter select and pager', async () => {
    const h = createHarness();
    const u = h.user('100000000000000001', 'Moin');
    h.game.stats.inc(u.id, 'items_crafted', 7);
    h.game.progression.evaluate(u.id);
    const { calls } = await h.command(u, 'achievements');
    const body = calls[0].body.data;
    const t = allText(body);
    assert.match(t, /### Achievements\n-# Complete these difficult achievements, if you can!/);
    assert.match(t, /\*\*Craft an item!\*\*\n├ ⏣ 25,000\n├ 1 🩹 Duct Tape\n└ 🟩🟩🟩🟩🟩 ` 1 \/ 1 `/);
    assert.match(t, /\*\*Craft 25 items!\*\*\n├ ⏣ 500,000\n├ 8 🩹 Duct Tape\n└ 🟩🟨⬛⬛⬛ ` 7 \/ 25 `/);
    assert.match(t, /\*\*Craft 250 items!\*\*[\s\S]*'Crafter' Title\n└ 🟨⬛⬛⬛⬛ ` 7 \/ 250 `/);
    assert.match(t, /\*\*Share 100m with a friend!\*\*\n├ 'Generous Friend' Title\n└ ⬛⬛⬛⬛⬛ ` 0 \/ 100M `/);
    assert.match(t, /-# Page 1 of \d+/);
    const ids = customIds(body.components);
    assert.ok(ids.some((id) => id.startsWith('ach:f:')));
    assert.deepEqual(body.components[0].components.find((c) => c.type === 1 && c.components[0].type === 3).components[0].options.map((o) => o.label), ['All', 'Completed', 'In Progress']);

    const next = await h.click(u, findId(body, `ach:p:${u.id}:all:1`));
    assert.match(allText(next.calls[0].body.data), /Page 2 of/);

    const done = await h.select(u, `ach:f:${u.id}`, ['done']);
    const doneText = allText(done.calls[0].body.data);
    assert.match(doneText, /Craft an item!/);
    assert.doesNotMatch(doneText, /Craft 25 items!/);
});

test('/badges list renders tiers with descriptions, upkeep labels and alternate bars for in-progress tiers', async () => {
    const h = createHarness({ env: { UPKEEP_INFO_URL: 'https://example.com/upkeep' } });
    const u = h.user('100000000000000001', 'Moin');
    h.game.stats.inc(u.id, 'beg_success', 790);
    h.game.users.update(u.id, { daily_streak: 13 });
    const { calls } = await h.command(u, 'badges', { subcommand: 'list' });
    const t = allText(calls[0].body.data);
    assert.match(t, /### Badges Progress\n-# /);
    assert.match(t, /\*\*Collector\*\* \[\(Upkeep Required\)\]\(https:\/\/example\.com\/upkeep\)/);
    assert.match(t, /\*\*Daily Devotee\*\* \[\(Upkeep Required\)\][\s\S]*\n├ 📅 ⬛⬛⬛⬛⬛ ` 3% ` ` 13 \/ 420 `\n└ 🗓️ ⬛⬛⬛⬛⬛ ` 1% ` ` 13 \/ 666 `/);
    assert.match(t, /\*\*Poor Little Beggar\*\*\n-# Earned for successfully begging\.\n├ 🥣 🟨⬛⬛⬛⬛ ` 7% ` ` 790 \/ 10,000 `\n└ 🏺 🟨⬛⬛⬛⬛ ` 5% ` ` 790 \/ 15,000 `/);
    assert.match(t, /-# Page 1 of \d+/);
    const sel = await h.select(u, `bdgl:f:${u.id}`, ['unlocked']);
    assert.match(allText(sel.calls[0].body.data), /Nothing to show here yet/);
});

test('/badges manage is a classic embed with select + Show in LBs / Hide on Profile / Move buttons', async () => {
    const h = createHarness();
    const u = h.user('100000000000000001', 'Moin');
    h.game.stats.inc(u.id, 'beg_success', 15_000);
    h.game.stats.inc(u.id, 'search_success', 10_000);
    h.game.progression.evaluate(u.id);

    const { calls } = await h.command(u, 'badges', { subcommand: 'manage' });
    const body = calls[0].body.data;
    assert.equal(body.flags ?? 0, 0, 'classic message (no Components V2 flag)');
    assert.equal(body.embeds[0].title, 'Manage your Badges');
    assert.equal(body.embeds[0].description, '**Badges:**\n🏺🔍\n\n**Hidden Badges:**\nNone\n\n**Leaderboards Badge**:\nNone');
    assert.deepEqual(buttons(body).map((b) => [b.label, Boolean(b.disabled)]), [['Show in LBs', true], ['Hide on Profile', true], ['Move Left', true], ['Move Right', true]]);

    const sel = await h.select(u, `bdgm:sel:${u.id}`, ['seeker']);
    const selBody = sel.calls[0].body.data;
    assert.deepEqual(buttons(selBody).map((b) => [b.label, Boolean(b.disabled)]), [['Show in LBs', false], ['Hide on Profile', false], ['Move Left', false], ['Move Right', true]]);

    const lb = await h.click(u, `bdgm:lb:${u.id}:seeker`);
    assert.match(lb.calls[0].body.data.embeds[0].description, /\*\*Leaderboards Badge\*\*:\n🔍/);
    const hide = await h.click(u, `bdgm:vis:${u.id}:seeker`);
    assert.match(hide.calls[0].body.data.embeds[0].description, /\*\*Hidden Badges:\*\*\n🔍/);
    assert.equal(buttons(hide.calls[0].body.data)[1].label, 'Show on Profile');
    const left = await h.click(u, `bdgm:left:${u.id}:seeker`);
    assert.match(left.calls[0].body.data.embeds[0].description, /\*\*Badges:\*\*\n🔍🏺/);
});

test('/daily shows rewards, streak, next item reward and a pick-one login reward that can be claimed once', async () => {
    const h = createHarness();
    const u = h.user('100000000000000001', 'Moin');
    const { calls } = await h.command(u, 'daily');
    const body = calls[0].body.data;
    assert.equal(body.flags & V2, V2);
    const t = allText(body);
    assert.match(t, /### Moin's Daily Rewards\nYou Earned:\n└ ⏣ 25,000\n-# Current Streak: \*\*1\*\*\n-# Next Item Reward: 1 🧰 Grind Pack in 4 days/);
    assert.match(t, /### Daily Login Rewards \(pick one\)\n.+\n.+/);
    const choose = buttons(body);
    assert.equal(choose.length, 2);
    assert.ok(choose.every((b) => b.label === 'Choose' && b.style === 2 && b.emoji));

    const pick = await h.click(u, choose[1].custom_id);
    assert.equal(pick.calls[0].body.type, 7);
    const after = buttons(pick.calls[0].body.data);
    assert.equal(after[1].label, 'Claimed');
    assert.equal(after[1].style, 3, 'green');
    assert.ok(after.every((b) => b.disabled));
    assert.match(allText(pick.calls[0].body.data), /You Earned:/, 'keeps the summary when re-rendered');

    const again = await h.click(u, choose[0].custom_id);
    assert.equal(again.calls[0].body.type, 7);
    assert.ok(again.calls.some((c) => c.kind === 'followup' && /Already claimed/.test(allText(c.body))));

    const cooldown = await h.command(u, 'daily');
    assert.equal(cooldown.calls[0].body.data.flags & EPHEMERAL, EPHEMERAL);
    assert.match(allText(cooldown.calls[0].body.data), /already claimed today's daily rewards/);

    h.advance(24 * 3600_000);
    const day2 = await h.command(u, 'daily');
    assert.match(allText(day2.calls[0].body.data), /Current Streak: \*\*2\*\*/);
    h.advance(3 * 24 * 3600_000);
    const broken = await h.command(u, 'daily');
    assert.match(allText(broken.calls[0].body.data), /Current Streak: \*\*1\*\*[\s\S]*lost your \*\*2\*\* day streak/);
});
