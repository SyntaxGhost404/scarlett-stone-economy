import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RestClient, routeInfo } from '../src/discord/rest.js';
import { DiscordAPIError, flattenFormErrors } from '../src/discord/errors.js';

function response(status, body, headers = {}) {
    const h = new Headers({ 'content-type': 'application/json', ...headers });
    return { status, ok: status >= 200 && status < 300, statusText: String(status), headers: h, json: async () => body, text: async () => JSON.stringify(body) };
}

/** fetch stub replaying `script` (array of responses or functions) and recording requests. */
function scriptedFetch(script) {
    const requests = [];
    const fetch = async (url, init) => {
        requests.push({ url, ...init, at: Date.now() });
        const next = script.length > 1 ? script.shift() : script[0];
        if (next instanceof Error) throw next;
        return typeof next === 'function' ? next(url, init) : next;
    };
    return { fetch, requests };
}

test('routeInfo keeps major parameters, templates minor ids and redacts tokens', () => {
    const a = routeInfo('PATCH', '/webhooks/111111111111111111/secret.token-abc/messages/222222222222222222');
    assert.equal(a.route, 'PATCH /webhooks/:id/:token/messages/:id');
    assert.equal(a.major, '111111111111111111/secret.token-abc');
    assert.equal(a.safePath, '/webhooks/111111111111111111/:token/messages/222222222222222222');
    const b = routeInfo('POST', '/channels/333333333333333333/messages?x=1');
    assert.equal(b.route, 'POST /channels/:id/messages');
    assert.equal(b.major, '333333333333333333');
    const c = routeInfo('POST', '/interactions/444444444444444444/tok/callback');
    assert.equal(c.route, 'POST /interactions/:id/:token/callback');
});

test('sends auth + user agent, parses JSON and 204', async () => {
    const { fetch, requests } = scriptedFetch([response(200, { id: '1' }), { status: 204, ok: true, headers: new Headers() }]);
    const rest = new RestClient({ token: 'abc', fetch });
    assert.deepEqual(await rest.get('/users/@me'), { id: '1' });
    assert.equal(await rest.delete('/channels/1/messages/2'), null);
    assert.equal(requests[0].headers.Authorization, 'Bot abc');
    assert.match(requests[0].headers['User-Agent'], /^DiscordBot \(/);
    rest.destroy();
});

test('interaction callbacks and webhooks are sent without the bot token', async () => {
    const { fetch, requests } = scriptedFetch([{ status: 204, ok: true, headers: new Headers() }]);
    const rest = new RestClient({ token: 'abc', fetch });
    await rest.post('/interactions/1/tok/callback', { body: { type: 1 } });
    await rest.patch('/webhooks/1/tok/messages/@original', { body: {} });
    assert.equal(requests[0].headers.Authorization, undefined);
    assert.equal(requests[1].headers.Authorization, undefined);
    rest.destroy();
});

test('waits for an exhausted bucket to reset before the next request', async () => {
    const { fetch, requests } = scriptedFetch([
        response(200, {}, { 'x-ratelimit-limit': '1', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-after': '0.25', 'x-ratelimit-bucket': 'b1' }),
        response(200, {}, { 'x-ratelimit-limit': '1', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-after': '0.25', 'x-ratelimit-bucket': 'b1' }),
    ]);
    const rest = new RestClient({ token: 'abc', fetch });
    await Promise.all([rest.post('/channels/1/messages', { body: {} }), rest.post('/channels/1/messages', { body: {} })]);
    assert.ok(requests[1].at - requests[0].at >= 200, `second request waited (${requests[1].at - requests[0].at}ms)`);
    rest.destroy();
});

test('different top-level resources do not share a bucket', async () => {
    const { fetch, requests } = scriptedFetch([response(200, {}, { 'x-ratelimit-limit': '1', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-after': '5', 'x-ratelimit-bucket': 'b1' })]);
    const rest = new RestClient({ token: 'abc', fetch });
    await rest.post('/channels/1/messages', { body: {} });
    const started = Date.now();
    await rest.post('/channels/2/messages', { body: {} });
    assert.ok(Date.now() - started < 1000);
    assert.equal(requests.length, 2);
    rest.destroy();
});

test('retries after a 429 using retry_after, and honours a global 429 for other routes', async () => {
    const { fetch, requests } = scriptedFetch([
        response(429, { message: 'You are being rate limited.', retry_after: 0.2, global: true }, { 'x-ratelimit-global': 'true', 'x-ratelimit-scope': 'global' }),
        response(200, { ok: 1 }),
    ]);
    const rest = new RestClient({ token: 'abc', fetch });
    const result = await rest.get('/gateway/bot');
    assert.deepEqual(result, { ok: 1 });
    assert.equal(requests.length, 2);
    assert.ok(requests[1].at - requests[0].at >= 200);
    assert.equal(rest.invalidRequests.length, 1, '429s count towards the invalid request limit');
    rest.destroy();
});

test('shared-scope 429s do not count as invalid requests', async () => {
    const { fetch } = scriptedFetch([response(429, { retry_after: 0.05, global: false }, { 'x-ratelimit-scope': 'shared' }), response(200, {})]);
    const rest = new RestClient({ token: 'abc', fetch });
    await rest.get('/channels/1');
    assert.equal(rest.invalidRequests.length, 0);
    rest.destroy();
});

test('retries 5xx for idempotent requests but not for plain POSTs', async () => {
    const get = scriptedFetch([response(500, {}), response(200, { fine: true })]);
    const rest = new RestClient({ token: 'abc', fetch: get.fetch, maxRetries: 2 });
    assert.deepEqual(await rest.get('/x'), { fine: true });
    rest.destroy();

    const post = scriptedFetch([response(500, { message: 'oops' })]);
    const rest2 = new RestClient({ token: 'abc', fetch: post.fetch, maxRetries: 2 });
    await assert.rejects(rest2.post('/channels/1/messages', { body: {} }), (err) => err instanceof DiscordAPIError && err.status === 500);
    assert.equal(post.requests.length, 1);
    rest2.destroy();

    // A 504 may have been processed: never repeat a message POST. A 503 was not processed: retry it.
    const timeout = scriptedFetch([response(504, {})]);
    const rest3 = new RestClient({ token: 'abc', fetch: timeout.fetch, maxRetries: 2 });
    await assert.rejects(rest3.post('/channels/1/messages', { body: {} }), (err) => err.status === 504);
    assert.equal(timeout.requests.length, 1);
    rest3.destroy();

    const unavailable = scriptedFetch([response(503, {}), response(200, { id: '1' })]);
    const rest4 = new RestClient({ token: 'abc', fetch: unavailable.fetch, maxRetries: 2 });
    assert.deepEqual(await rest4.post('/channels/1/messages', { body: {} }), { id: '1' });
    assert.equal(unavailable.requests.length, 2);
    rest4.destroy();
});

test('a 401 stops all further authenticated requests', async () => {
    let flagged = false;
    const { fetch, requests } = scriptedFetch([response(401, { message: '401: Unauthorized', code: 0 })]);
    const rest = new RestClient({ token: 'bad', fetch, onInvalidToken: () => { flagged = true; } });
    await assert.rejects(rest.get('/users/@me'), DiscordAPIError);
    await assert.rejects(rest.get('/users/@me'), /rejected earlier/);
    assert.equal(requests.length, 1);
    assert.ok(flagged);
    rest.destroy();
});

test('form errors are flattened into readable messages', async () => {
    const errors = { components: { 0: { components: { 1: { label: { _errors: [{ code: 'BASE_TYPE_MAX_LENGTH', message: 'Must be 80 or fewer in length.' }] } } } } } };
    assert.deepEqual(flattenFormErrors(errors), ['components.0.components.1.label: Must be 80 or fewer in length.']);
    const { fetch } = scriptedFetch([response(400, { code: 50035, message: 'Invalid Form Body', errors })]);
    const rest = new RestClient({ token: 'abc', fetch });
    await assert.rejects(rest.post('/webhooks/1/tok', { body: {} }), (err) => err.code === 50035 && /Must be 80/.test(err.message) && !err.message.includes('tok/'));
    rest.destroy();
});

test('network errors are retried for idempotent requests', async () => {
    const { fetch, requests } = scriptedFetch([new TypeError('fetch failed'), response(200, { ok: true })]);
    const rest = new RestClient({ token: 'abc', fetch });
    assert.deepEqual(await rest.get('/gateway/bot'), { ok: true });
    assert.equal(requests.length, 2);
    rest.destroy();
});
