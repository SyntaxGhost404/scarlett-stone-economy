import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { InteractionContext, UserError } from '../src/framework/context.js';
import { Router } from '../src/framework/router.js';
import { createFakeApi } from './helpers/harness.js';
import { DiscordAPIError } from '../src/discord/errors.js';
import { v2, container, text } from '../src/ui/components.js';

const user = { id: '100000000000000001', username: 'moin' };
const command = (extra = {}) => ({ id: '1', token: 't', application_id: 'app', type: 2, data: { name: 'x', type: 1 }, user, ...extra });
const component = (customId) => ({ id: '2', token: 't', application_id: 'app', type: 3, data: { custom_id: customId, component_type: 2 }, user, message: { id: 'm' } });
const card = (body, ephemeral = false) => v2([container([text(body)])], { ephemeral });

test('slow command handlers are auto-deferred and their reply becomes an edit', async () => {
    const api = createFakeApi();
    const ctx = new InteractionContext(command(), { api, validation: 'strict', autoDeferMs: 10 });
    await sleep(40);
    assert.equal(api.calls[0].body.type, 5);
    await ctx.reply(card('done'));
    assert.equal(api.calls[1].kind, 'edit');
    assert.equal(api.calls[1].body.flags, 1 << 15, 'components v2 flag is set on the edit');
    ctx.dispose();
});

test('an ephemeral reply after a public auto-defer replaces the loading message', async () => {
    const api = createFakeApi();
    const ctx = new InteractionContext(command(), { api, autoDeferMs: 5 });
    await sleep(30);
    await ctx.reply(card('secret', true));
    assert.deepEqual(api.calls.map((c) => c.kind), ['callback', 'delete', 'followup']);
    assert.equal(api.calls[2].body.flags, (1 << 15) | (1 << 6));
    ctx.dispose();
});

test('slow component handlers get a deferred update and update() edits the message', async () => {
    const api = createFakeApi();
    const ctx = new InteractionContext(component('ns:a'), { api, autoDeferMs: 5 });
    await sleep(30);
    assert.equal(api.calls[0].body.type, 6);
    await ctx.update(card('updated'));
    assert.equal(api.calls[1].kind, 'edit');
    ctx.dispose();
});

test('second replies become follow-ups and "already acknowledged" retries are harmless', async () => {
    const api = createFakeApi();
    let first = true;
    const ctx = new InteractionContext(command(), {
        api,
        autoDeferMs: 0,
        sendInitial: async () => {
            if (first) {
                first = false;
                throw new DiscordAPIError({ status: 400, code: 40060, message: 'Interaction has already been acknowledged.', method: 'POST', path: '/x' });
            }
        },
    });
    await ctx.reply(card('one'));
    assert.equal(ctx.state, 'replied');
    await ctx.reply(card('two'));
    assert.equal(api.calls[0].kind, 'followup');
});

test('allowed mentions default to none so user content never pings', async () => {
    const api = createFakeApi();
    const ctx = new InteractionContext(command(), { api, autoDeferMs: 0 });
    await ctx.reply(card('<@123> @everyone'));
    assert.deepEqual(api.calls[0].body.data.allowed_mentions, { parse: [] });
});

test('strict validation refuses payloads Discord would reject', async () => {
    const api = createFakeApi();
    const ctx = new InteractionContext(command(), { api, validation: 'strict', autoDeferMs: 0 });
    await assert.rejects(ctx.reply(card('x'.repeat(4001))), /4000/);
    assert.equal(api.calls.length, 0);
});

test('router error boundary: user errors are shown, unexpected errors get a reference', async () => {
    const errors = [];
    const logger = { error: (m) => errors.push(m), warn() {}, debug() {}, info() {}, child() { return this; } };
    const router = new Router({ logger }).register({
        name: 'x',
        description: 'x',
        async run(ctx) {
            if (ctx.option('mode') === 'user') throw new UserError('Nope, not enough coins.');
            throw new Error('boom');
        },
    });
    const api = createFakeApi();
    const ctx1 = new InteractionContext(command({ data: { name: 'x', type: 1, options: [{ type: 3, name: 'mode', value: 'user' }] } }), { api, autoDeferMs: 0 });
    await router.handle(ctx1);
    assert.match(JSON.stringify(api.calls[0].body), /Nope, not enough coins/);
    const ctx2 = new InteractionContext(command(), { api, autoDeferMs: 0 });
    await router.handle(ctx2);
    assert.match(JSON.stringify(api.calls[1].body), /Reference/);
    assert.equal(api.calls[1].body.data.flags & (1 << 6), 1 << 6);
    assert.equal(errors.length, 1);

    const ctx3 = new InteractionContext(component('unknown:thing'), { api, autoDeferMs: 0 });
    await router.handle(ctx3);
    assert.match(JSON.stringify(api.calls[2].body), /expired/);
});
