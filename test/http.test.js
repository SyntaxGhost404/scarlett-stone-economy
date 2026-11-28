import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { HttpInteractionServer, verifyDiscordSignature, createDiscordPublicKey } from '../src/discord/http.js';

function keypair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
    return { hex: raw, privateKey };
}

function sign(privateKey, timestamp, body) {
    return crypto.sign(null, Buffer.from(timestamp + body), privateKey).toString('hex');
}

test('verifies Ed25519 signatures exactly like Discord expects', () => {
    const { hex, privateKey } = keypair();
    const key = createDiscordPublicKey(hex);
    const body = '{"type":1}';
    const sig = sign(privateKey, '123', body);
    assert.equal(verifyDiscordSignature(key, sig, '123', Buffer.from(body)), true);
    assert.equal(verifyDiscordSignature(key, sig, '124', Buffer.from(body)), false);
    assert.equal(verifyDiscordSignature(key, 'zz', '123', Buffer.from(body)), false);
});

test('HTTP transport answers PING, rejects bad signatures and responds inline', async (t) => {
    const { hex, privateKey } = keypair();
    const seen = [];
    const server = new HttpInteractionServer({
        port: 0,
        publicKeyHex: hex,
        onInteraction: async (interaction, respond) => {
            seen.push(interaction);
            respond({ type: 4, data: { content: 'hi' } });
        },
    });
    server.server.listen(0);
    await once(server.server, 'listening');
    t.after(() => server.stop());
    const url = `http://127.0.0.1:${server.server.address().port}/`;
    const post = (body, signature, timestamp = '1700000000') => fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-signature-ed25519': signature, 'x-signature-timestamp': timestamp } });

    const ping = JSON.stringify({ type: 1 });
    const pong = await post(ping, sign(privateKey, '1700000000', ping));
    assert.equal(pong.status, 200);
    assert.deepEqual(await pong.json(), { type: 1 });

    const bad = await post(ping, sign(privateKey, '1700000001', ping));
    assert.equal(bad.status, 401);

    const cmd = JSON.stringify({ type: 2, id: '1', token: 't', data: { name: 'x' } });
    const res = await post(cmd, sign(privateKey, '1700000000', cmd));
    assert.deepEqual(await res.json(), { type: 4, data: { content: 'hi' } });
    assert.equal(seen.length, 1);
});
