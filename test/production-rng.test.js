import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cryptoSource, createRng } from '../src/game/rng.js';
import { createHarness, customIds, findId } from './helpers/harness.js';

const msgOf = (call) => (call.kind === 'callback' ? call.body.data : call.body);

test('the production random source returns uniform floats in [0, 1)', () => {
    const n = 20_000;
    let sum = 0;
    let min = 1;
    let max = 0;
    for (let i = 0; i < n; i++) {
        const x = cryptoSource();
        assert.ok(x >= 0 && x < 1, `out of range: ${x}`);
        sum += x;
        min = Math.min(min, x);
        max = Math.max(max, x);
    }
    assert.ok(Math.abs(sum / n - 0.5) < 0.02, `mean ${sum / n}`);
    assert.ok(min < 0.01 && max > 0.99);

    const rng = createRng();
    const seen = new Set();
    for (let i = 0; i < 600; i++) seen.add(rng.int(1, 6));
    assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(rng.weighted([{ weight: 0 }, { id: 'only', weight: 3 }]).id, 'only');
    assert.equal(rng.shuffle([1, 2, 3, 4]).length, 4);
    assert.match(rng.id(), /^[0-9a-f]{16}$/);
});

test('randomness-heavy commands work with the production random source', async () => {
    const h = createHarness({ seed: null });
    const u = h.user('100000000000000001', 'Moin');
    h.game.economy.credit(u.id, 1_000_000);
    for (const [id, qty] of [['shovel', 1], ['fishing_pole', 1], ['hunting_bow', 1], ['laptop', 1], ['normie_box', 3], ['adventure_ticket', 1]]) h.game.inventory.add(u.id, id, qty);

    for (const name of ['daily', 'weekly', 'monthly', 'beg', 'crime', 'dig', 'fish', 'hunt', 'postmemes', 'trivia']) {
        const r = await h.command(u, name);
        assert.ok(r.calls.length > 0, name);
    }

    const search = await h.command(u, 'search');
    const pick = customIds(msgOf(search.calls[0]).components).find((id) => id.startsWith('search:pick:'));
    await h.click(u, pick);

    const hl = await h.command(u, 'highlow');
    const guess = customIds(msgOf(hl.calls[0]).components).find((id) => id.startsWith('hl:'));
    await h.click(u, guess);

    for (const name of ['slots', 'snakeeyes']) await h.command(u, name, { options: [{ type: 3, name: 'bet', value: '1000' }] });
    await h.command(u, 'use', { options: [{ type: 3, name: 'item', value: 'normie_box' }, { type: 3, name: 'quantity', value: 'all' }] });

    const list = await h.command(u, 'work', { subcommand: 'list' });
    await h.select(u, findId(msgOf(list.calls[0]), 'work:apply:'), ['chat_moderator']);
    const shift = await h.command(u, 'work', { subcommand: 'shift' });
    await h.click(u, customIds(msgOf(shift.calls[0]).components).find((id) => id.startsWith('work:ans:')));

    let { session } = h.game.adventures.start(u.id, 'carnival', []);
    for (let step = 0; step < 20 && session; step++) {
        const result = h.game.adventures.choose(u.id, session.id, 0);
        session = result.finished ? null : result.session;
    }

    h.assertClean();
});
