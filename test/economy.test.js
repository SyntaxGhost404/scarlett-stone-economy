import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './helpers/harness.js';
import { MAX_COINS } from '../src/game/amount.js';
import { UserError } from '../src/errors.js';

const DAY = 86_400_000;

test('inventory triggers keep net worth exactly equal to wallet + bank + item value', () => {
    const h = createHarness({ seed: 11 });
    const { game } = h;
    const ids = ['100000000000000001', '100000000000000002', '100000000000000003'];
    const items = game.catalog.items.map((i) => i.id);
    for (let step = 0; step < 500; step++) {
        const user = game.rng.pick(ids);
        const item = game.rng.pick(items);
        const op = game.rng.int(0, 4);
        if (op === 0) game.inventory.add(user, item, game.rng.int(1, 50));
        else if (op === 1) game.inventory.remove(user, item, game.rng.int(1, 20));
        else if (op === 2) game.economy.credit(user, game.rng.int(1, 10_000));
        else if (op === 3) game.economy.debit(user, game.rng.int(1, 5_000));
        else game.users.ensure(user);
    }
    for (const id of ids) {
        const u = game.users.get(id);
        const expected = game.inventory.list(id).reduce((sum, e) => sum + e.item.value * e.quantity, 0);
        assert.equal(u.inv_value, expected, `inventory value for ${id}`);
        assert.equal(u.net_worth, u.wallet + u.bank + expected);
    }
});

test('balances are clamped at the hard cap and never go negative', () => {
    const { game } = createHarness();
    const id = '100000000000000001';
    assert.equal(game.economy.credit(id, MAX_COINS * 2), MAX_COINS);
    assert.equal(game.economy.credit(id, 5), 0);
    assert.equal(game.economy.debit(id, MAX_COINS + 1), false);
    assert.equal(game.users.get(id).wallet, MAX_COINS);
    assert.throws(() => game.db.run('UPDATE users SET wallet = -1 WHERE id = ?', id), /CHECK/);
});

test('deposit "all" fills the bank exactly; explicit overflows are rejected with a clear message', () => {
    const { game } = createHarness();
    const id = '100000000000000001';
    game.economy.credit(id, 12_345);
    const r = game.economy.deposit(id, 'all');
    assert.equal(r.amount, 5_000);
    assert.equal(r.bank, r.capacity);
    assert.throws(() => game.economy.deposit(id, '1'), (err) => err instanceof UserError && /bank is full/.test(err.message));
    assert.throws(() => game.economy.withdraw(id, '5001'), /only have/);
});

test('achievements are granted exactly once; upkeep badges can be lost and clear the leaderboard badge', () => {
    const { game } = createHarness();
    const id = '100000000000000001';
    game.stats.inc(id, 'items_crafted', 1);
    const first = game.progression.evaluate(id);
    assert.ok(first.some((n) => n.type === 'achievement' && n.achievement.id === 'craft_1'));
    const wallet = game.users.get(id).wallet;
    assert.deepEqual(game.progression.evaluate(id).filter((n) => n.type === 'achievement'), []);
    assert.equal(game.users.get(id).wallet, wallet);

    game.economy.credit(id, 100_000_000_000);
    const gained = game.progression.evaluate(id);
    assert.ok(gained.some((n) => n.type === 'badge' && n.badge.id === 'goldzilla' && n.change === 'gained'));
    game.progression.setLeaderboardBadge(id, 'goldzilla');
    game.economy.debit(id, 90_000_000_000);
    const lost = game.progression.evaluate(id);
    assert.ok(lost.some((n) => n.type === 'badge' && n.badge.id === 'goldzilla' && n.change === 'lost'));
    assert.equal(game.users.get(id).lb_badge, null);
});

test('jobs are settled lazily: skipping a required day gets you fired, even across downtime', () => {
    const h = createHarness({ start: Date.parse('2026-11-28T12:00:00Z') });
    const { game } = h;
    const id = '100000000000000001';
    game.jobs.apply(id, 'fast_food');
    h.advance(DAY);
    assert.equal(game.jobs.settle(id).fired, null, 'hiring day is a grace day');
    h.advance(DAY);
    const { fired } = game.jobs.settle(id);
    assert.equal(fired?.id, 'fast_food');
    assert.equal(game.users.get(id).job_id, null);

    game.jobs.apply(id, 'chat_moderator');
    h.advance(30 * DAY);
    assert.equal(game.jobs.settle(id).fired, null, 'jobs without a daily requirement never fire');
});

test('daily streaks follow calendar days in the configured time zone (DST-safe)', () => {
    const h = createHarness({ start: Date.parse('2026-10-31T23:30:00-04:00'), env: { ECONOMY_TIMEZONE: 'America/New_York' } });
    const { game } = h;
    const id = '100000000000000001';
    assert.equal(game.rewards.claimDaily(id).streak, 1);
    h.setTime(Date.parse('2026-11-01T00:10:00-04:00')); // next local day, just after midnight (DST ends at 02:00)
    const second = game.rewards.claimDaily(id);
    assert.equal(second.streak, 2);
    assert.equal(new Date(second.nextAt).toISOString(), '2026-11-02T05:00:00.000Z', 'next reset is local midnight in EST');
    h.setTime(Date.parse('2026-11-01T23:59:00-05:00'));
    assert.equal(game.rewards.claimDaily(id).ok, false, 'same local day');
    h.setTime(Date.parse('2026-11-03T08:00:00-05:00'));
    const broken = game.rewards.claimDaily(id);
    assert.equal(broken.streak, 1);
    assert.equal(broken.lostStreak, 2);
});

test('multi-step sessions are race-free: concurrent clicks only settle once', async () => {
    const { game } = createHarness({ seed: 5 });
    const id = '100000000000000001';
    const start = game.income.searchStart(id);
    const results = await Promise.all([0, 1, 2].map(() => Promise.resolve().then(() => game.income.searchPick(id, start.sessionId, start.locations[0].id))));
    assert.equal(results.filter(Boolean).length, 1);

    game.inventory.add(id, 'adventure_ticket', 1);
    const adv = game.adventures.start(id, 'carnival', []);
    const a = game.adventures.choose(id, adv.session.id, 0);
    const b = game.adventures.choose(id, adv.session.id, 1);
    assert.ok(a.session && !a.stale);
    assert.ok(b.stale, 'second choice on the same step is ignored');
});

test('expired adventures are finalized by maintenance: gear and loot are returned, not lost', () => {
    const h = createHarness({ seed: 9 });
    const { game } = h;
    const id = '100000000000000001';
    game.inventory.add(id, 'adventure_ticket', 1);
    game.inventory.add(id, 'flashlight', 1);
    const { session } = game.adventures.start(id, 'carnival', ['flashlight']);
    assert.equal(game.inventory.count(id, 'flashlight'), 0);
    h.advance(11 * 60_000);
    const result = game.maintenance();
    assert.equal(result.adventures, 1);
    assert.equal(game.inventory.count(id, 'flashlight'), 1);
    assert.equal(game.sessions.get(session.id, id, 'adventure'), null);
});

test('friends sharing validates friendship and balances atomically', () => {
    const { game } = createHarness();
    const [a, b] = ['100000000000000001', '100000000000000002'];
    game.economy.credit(a, 1_000);
    assert.throws(() => game.friends.shareCoins(a, b, '10'), /only share with friends/);
    const req = game.friends.request(a, b);
    assert.equal(game.friends.respond(req, b, true).status, 'accepted');
    assert.throws(() => game.friends.shareCoins(a, b, '5000'), /only have/);
    assert.equal(game.friends.shareCoins(a, b, 'all').amount, 1_000);
    assert.equal(game.users.get(a).wallet, 0);
    assert.equal(game.users.get(b).wallet, 1_000);
    assert.equal(game.stats.counters(a).coins_shared, 1_000);
});

test('ledger trimming keeps only the newest entries per user', () => {
    const { game } = createHarness();
    const id = '100000000000000001';
    game.users.ensure(id);
    const keep = game.catalog.settings.ledger.keepPerUser;
    for (let i = 0; i < keep + 25; i++) game.economy.log(id, { kind: `k${i}` });
    assert.equal(game.maintenance().trimmed, 25);
    assert.equal(game.economy.ledgerCount(id), keep);
    assert.equal(game.economy.ledger(id, { limit: 1 })[0].kind, `k${keep + 24}`);
});
