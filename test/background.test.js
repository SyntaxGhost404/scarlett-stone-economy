import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './helpers/harness.js';
import { startScheduler } from '../src/scheduler.js';
import { TriviaSource } from '../src/game/triviaSource.js';
import { createRng, seededSource } from '../src/game/rng.js';
import { RestClient } from '../src/discord/rest.js';
import { DiscordAPI } from '../src/discord/api.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));
const silent = { error() {}, warn() {}, info() {}, debug() {}, child() { return this; } };

test('premium expiry is announced exactly once, even if the DM fails', async (t) => {
    mock.timers.enable({ apis: ['setInterval'] });
    t.after(() => mock.timers.reset());
    const h = createHarness();
    const [a, b] = ['100000000000000001', '100000000000000002'];
    h.game.effects.grantPremium(a, 60_000);
    h.game.effects.grantPremium(b, 60_000);
    h.advance(2 * 60_000);
    const api = {
        dms: [],
        async sendDM(userId, body) {
            this.dms.push(userId);
            if (userId === b) throw new Error('DMs closed');
            return true;
        },
    };
    const scheduler = startScheduler({ game: h.game, api, logger: silent, config: { triviaSource: 'local' } });
    t.after(() => scheduler.stop());

    mock.timers.tick(60_000);
    await flush();
    assert.deepEqual(api.dms.sort(), [a, b]);
    assert.equal(h.game.effects.isPremium(h.game.users.get(a)), false);
    mock.timers.tick(60_000);
    await flush();
    assert.equal(api.dms.length, 2, 'no repeated notifications');
});

test('maintenance runs on its interval and stops cleanly', async (t) => {
    mock.timers.enable({ apis: ['setInterval'] });
    t.after(() => mock.timers.reset());
    const h = createHarness();
    let runs = 0;
    const game = { ...h.game, effects: h.game.effects, maintenance: () => { runs++; return {}; } };
    const scheduler = startScheduler({ game, api: { sendDM: async () => true }, logger: silent, config: { triviaSource: 'local' } });
    t.after(() => scheduler.stop());
    mock.timers.tick(5 * 60_000);
    await flush();
    assert.equal(runs, 1);
    scheduler.stop();
    mock.timers.tick(10 * 60_000);
    await flush();
    assert.equal(runs, 1, 'stopped schedulers do nothing');
});

const encoded = (q) => ({
    category: encodeURIComponent(q.category),
    difficulty: encodeURIComponent(q.difficulty),
    question: encodeURIComponent(q.question),
    correct_answer: encodeURIComponent(q.correct),
    incorrect_answers: q.incorrect.map(encodeURIComponent),
});

test('Open Trivia DB questions are decoded, filtered, rate limited and fall back to the local bank', async (t) => {
    mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    t.after(() => mock.timers.reset());
    const local = [{ category: 'Local', difficulty: 'easy', question: 'Local question?', correct: 'Yes', incorrect: ['No', 'Maybe', 'Never'] }];
    const remote = [
        { category: 'Science & Nature', difficulty: 'medium', question: 'What is H₂O called? "Water" or not?', correct: 'Water', incorrect: ['Salt', 'Air', 'Fire'] },
        { category: 'Broken', difficulty: 'easy', question: 'Duplicate answers?', correct: 'A', incorrect: ['A', 'B', 'C'] },
        { category: 'Broken', difficulty: 'easy', question: 'Too long?', correct: 'x'.repeat(81), incorrect: ['a', 'b', 'c'] },
    ];
    let calls = 0;
    const fetch = async () => {
        calls++;
        return new Response(JSON.stringify({ response_code: 0, results: remote.map(encoded) }), { headers: { 'content-type': 'application/json' } });
    };
    const trivia = new TriviaSource({ mode: 'opentdb', local, rng: createRng(seededSource(1)), fetch });
    await trivia.refill();
    assert.equal(trivia.cache.length, 1, 'invalid questions are dropped');
    const q = trivia.next();
    assert.equal(q.question, remote[0].question);
    assert.equal(q.category, 'Science & Nature');
    assert.equal(q.source, 'Open Trivia DB');
    assert.equal(calls, 1, 'the low cache does not trigger a request inside the minimum interval');
    assert.equal(trivia.next().source, null, 'the local bank answers while the remote cache is empty');
    mock.timers.tick(10_000);
    await trivia.refill();
    assert.equal(calls, 2);
    assert.equal(trivia.next().source, 'Open Trivia DB');

    const failing = new TriviaSource({ mode: 'opentdb', local, rng: createRng(seededSource(1)), fetch: async () => { throw new Error('offline'); } });
    const fallback = failing.next();
    assert.equal(fallback.question, 'Local question?');
    assert.equal(fallback.source, null);
    await failing.inflight;
    assert.equal(failing.failures, 1);
    await failing.refill();
    assert.equal(failing.failures, 1, 'backs off instead of retrying immediately');
});

test('DMs open the channel once, then reuse it; closed DMs return false', async () => {
    const requests = [];
    const fetch = async (url, init) => {
        const path = new URL(url).pathname.replace('/api/v10', '');
        requests.push(`${init.method} ${path}`);
        if (path === '/users/@me/channels') return new Response(JSON.stringify({ id: '900000000000000001' }), { headers: { 'content-type': 'application/json' } });
        if (path === '/channels/900000000000000001/messages' && requests.length > 3) {
            return new Response(JSON.stringify({ code: 50007, message: 'Cannot send messages to this user' }), { status: 403, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ id: 'm1' }), { headers: { 'content-type': 'application/json' } });
    };
    const rest = new RestClient({ token: 'abc', fetch });
    const api = new DiscordAPI(rest);
    assert.equal(await api.sendDM('100000000000000001', { content: 'hi' }), true);
    assert.equal(await api.sendDM('100000000000000001', { content: 'again' }), true);
    assert.deepEqual(requests, ['POST /users/@me/channels', 'POST /channels/900000000000000001/messages', 'POST /channels/900000000000000001/messages']);
    assert.equal(await api.sendDM('100000000000000001', { content: 'closed' }), false);
    assert.equal(api.dmChannels.size, 0, 'cache entry dropped after a failure');
    rest.destroy();
});
