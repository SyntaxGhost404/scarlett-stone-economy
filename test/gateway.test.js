import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { GatewayShard } from '../src/discord/gateway/shard.js';
import { IdentifyQueue } from '../src/discord/gateway/manager.js';

/** A tiny Discord-gateway imitation: Hello, Identify → Ready, Resume → Resumed, heartbeat ACKs. */
class FakeGateway {
    static async start(options) {
        const fake = new FakeGateway(options);
        await once(fake.wss, 'listening');
        return fake;
    }

    constructor({ heartbeatInterval = 100, onIdentify, ack = true } = {}) {
        this.heartbeatInterval = heartbeatInterval;
        this.ack = ack;
        this.onIdentify = onIdentify;
        this.connections = [];
        this.packets = [];
        this.sessions = 0;
        this.waiters = [];
        this.wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
        this.wss.on('connection', (ws, req) => {
            const conn = { ws, url: req.url, packets: [] };
            this.connections.push(conn);
            ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: this.heartbeatInterval } }));
            ws.on('message', (raw) => {
                const p = JSON.parse(raw.toString());
                conn.packets.push(p);
                this.packets.push(p);
                if (p.op === 1 && this.ack) ws.send(JSON.stringify({ op: 11 }));
                if (p.op === 2 && this.onIdentify?.(conn, p) !== false) this.ready(conn);
                if (p.op === 6) ws.send(JSON.stringify({ op: 0, t: 'RESUMED', s: p.d.seq + 1, d: {} }));
                this.waiters = this.waiters.filter((w) => {
                    if (!w.match(p, conn)) return true;
                    w.resolve({ packet: p, conn });
                    return false;
                });
            });
        });
    }

    get url() {
        return `ws://127.0.0.1:${this.wss.address().port}`;
    }

    ready(conn) {
        this.sessions++;
        conn.ws.send(JSON.stringify({ op: 0, t: 'READY', s: 1, d: { v: 10, session_id: `session-${this.sessions}`, resume_gateway_url: this.url, user: { id: '1', username: 'bot' }, application: { id: '1' }, guilds: [] } }));
    }

    waitFor(match, timeout = 4000) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('timed out waiting for packet')), timeout);
            this.waiters.push({ match, resolve: (v) => { clearTimeout(timer); resolve(v); } });
        });
    }

    close() {
        if (this.closed) return Promise.resolve();
        this.closed = true;
        for (const c of this.connections) c.ws.terminate();
        return new Promise((resolve) => this.wss.close(() => resolve()));
    }
}

const cleanup = [];
test.afterEach(async () => {
    while (cleanup.length) await cleanup.pop()();
});

async function startFake(options) {
    const fake = await FakeGateway.start(options);
    cleanup.push(() => fake.close());
    return fake;
}

function shardFor(fake, extra = {}) {
    const shard = new GatewayShard({ token: 'bot-token', intents: 0, gatewayUrl: fake.url, identifyQueue: new IdentifyQueue(1, 0), random: () => 0, ...extra });
    cleanup.push(() => shard.destroy());
    return shard;
}

function nextDispatch(shard, type) {
    return new Promise((resolve) => {
        const listener = (t, d) => {
            if (t !== type) return;
            shard.off('dispatch', listener);
            resolve(d);
        };
        shard.on('dispatch', listener);
    });
}

test('identifies, becomes ready, tracks sequence numbers and heartbeats with the last seq', async () => {
    const fake = await startFake();
    const shard = shardFor(fake, { presence: { status: 'online', activities: [], since: null, afk: false } });
    const ready = once(shard, 'ready');
    shard.connect();
    const { packet } = await fake.waitFor((p) => p.op === 2);
    assert.equal(packet.d.token, 'bot-token');
    assert.equal(packet.d.intents, 0);
    assert.deepEqual(packet.d.shard, [0, 1]);
    assert.ok(packet.d.properties.os && packet.d.properties.browser);
    assert.equal(packet.d.presence.status, 'online');
    await ready;
    assert.match(fake.connections[0].url, /v=10/);
    assert.match(fake.connections[0].url, /encoding=json/);

    const interaction = nextDispatch(shard, 'INTERACTION_CREATE');
    fake.connections[0].ws.send(JSON.stringify({ op: 0, t: 'INTERACTION_CREATE', s: 2, d: { id: 'i1' } }));
    assert.equal((await interaction).id, 'i1');
    assert.equal(shard.seq, 2);
    await fake.waitFor((p) => p.op === 1 && p.d === 2);

    // Discord can request an immediate heartbeat (op 1).
    const before = fake.packets.filter((p) => p.op === 1).length;
    fake.connections[0].ws.send(JSON.stringify({ op: 1, d: null }));
    await fake.waitFor((p) => p.op === 1);
    assert.ok(fake.packets.filter((p) => p.op === 1).length > before);
});

test('op 7 Reconnect resumes the session on resume_gateway_url', async () => {
    const fake = await startFake();
    const shard = shardFor(fake);
    shard.connect();
    await once(shard, 'ready');
    const seen = nextDispatch(shard, 'X');
    fake.connections[0].ws.send(JSON.stringify({ op: 0, t: 'X', s: 5, d: {} }));
    await seen;
    const resumed = once(shard, 'resumed');
    fake.connections[0].ws.send(JSON.stringify({ op: 7, d: null }));
    const { packet } = await fake.waitFor((p) => p.op === 6);
    assert.deepEqual(packet.d, { token: 'bot-token', session_id: 'session-1', seq: 5 });
    await resumed;
    assert.equal(fake.connections.length, 2);
});

test('op 9 Invalid Session (not resumable) waits and identifies again', async () => {
    let first = true;
    const fake = await startFake({
        onIdentify: (conn) => {
            if (!first) return true;
            first = false;
            conn.ws.send(JSON.stringify({ op: 9, d: false }));
            return false;
        },
    });
    const shard = shardFor(fake);
    const ready = once(shard, 'ready');
    shard.connect();
    await ready;
    assert.equal(fake.packets.filter((p) => p.op === 2).length, 2);
    assert.equal(fake.packets.filter((p) => p.op === 6).length, 0, 'never resumes an invalidated session');
});

test('a missing heartbeat ACK is treated as a zombie connection and resumed', async () => {
    const fake = await startFake({ heartbeatInterval: 60, ack: false });
    const shard = shardFor(fake);
    shard.connect();
    await once(shard, 'ready');
    const { packet } = await fake.waitFor((p) => p.op === 6);
    assert.equal(packet.d.session_id, 'session-1');
});

test('fatal close codes stop the shard', async () => {
    const fake = await startFake({
        onIdentify: (conn) => {
            conn.ws.close(4004, 'Authentication failed');
            return false;
        },
    });
    const shard = shardFor(fake);
    shard.connect();
    const [err] = await once(shard, 'fatal');
    assert.equal(err.code, 4004);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(fake.connections.length, 1, 'no reconnect after a fatal close');
    assert.equal(shard.state, 'fatal');
});

test('close code 4009 forces a fresh identify instead of a resume', async () => {
    const fake = await startFake();
    const shard = shardFor(fake);
    shard.connect();
    await once(shard, 'ready');
    const firstConn = fake.connections[0];
    firstConn.ws.close(4009, 'Session timed out');
    const { packet } = await fake.waitFor((p, c) => c !== firstConn && (p.op === 2 || p.op === 6));
    assert.equal(packet.op, 2);
});

test('identify queue spaces identifies sharing a rate-limit key', async () => {
    const queue = new IdentifyQueue(1, 150);
    const times = [];
    await Promise.all([0, 1].map(async (id) => {
        await queue.acquire(id);
        times.push(Date.now());
    }));
    assert.ok(times[1] - times[0] >= 140);
    const parallel = new IdentifyQueue(2, 150);
    const t0 = Date.now();
    await Promise.all([parallel.acquire(0), parallel.acquire(1)]);
    assert.ok(Date.now() - t0 < 100, 'different keys identify concurrently');
});
