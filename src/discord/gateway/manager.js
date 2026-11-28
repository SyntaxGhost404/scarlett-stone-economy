import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { GatewayShard } from './shard.js';
import { silentLogger } from '../../logger.js';

/**
 * Serialises IDENTIFY calls: shards sharing `shard_id % max_concurrency` may identify at most once per 5 seconds.
 */
export class IdentifyQueue {
    constructor(maxConcurrency = 1, windowMs = 5_500) {
        this.maxConcurrency = Math.max(1, maxConcurrency);
        this.windowMs = windowMs;
        this.chains = new Map();
        this.lastAt = new Map();
    }

    acquire(shardId) {
        const key = shardId % this.maxConcurrency;
        const previous = this.chains.get(key) ?? Promise.resolve();
        const current = previous.then(async () => {
            const wait = (this.lastAt.get(key) ?? 0) + this.windowMs - Date.now();
            if (wait > 0) await sleep(wait);
            this.lastAt.set(key, Date.now());
        });
        this.chains.set(key, current.catch(() => undefined));
        return current;
    }
}

/**
 * Starts and supervises all gateway shards.
 * Events: 'dispatch' ({ shardId, t, d }), 'ready' ({ shardId, data }), 'fatal' (Error)
 */
export class GatewayManager extends EventEmitter {
    constructor({ api, token, intents = 0, shardCount = null, presence, logger = silentLogger, WebSocketImpl }) {
        super();
        this.api = api;
        this.token = token;
        this.intents = intents;
        this.shardCount = shardCount;
        this.presence = presence;
        this.logger = logger;
        this.WebSocketImpl = WebSocketImpl;
        /** @type {GatewayShard[]} */
        this.shards = [];
    }

    async start() {
        const info = await this.api.getGatewayBot();
        const limit = info.session_start_limit ?? { remaining: 1000, reset_after: 0, max_concurrency: 1 };
        const total = this.shardCount ?? Math.max(1, info.shards ?? 1);

        if (limit.remaining < total) {
            this.logger.warn(`Only ${limit.remaining} session starts left today; waiting ${Math.ceil(limit.reset_after / 1000)}s for the limit to reset`);
            await sleep(limit.reset_after);
        }

        const queue = new IdentifyQueue(limit.max_concurrency ?? 1);
        this.logger.info(`Starting ${total} gateway shard(s) (max concurrency ${limit.max_concurrency ?? 1})`);

        for (let id = 0; id < total; id++) {
            const shard = new GatewayShard({
                id,
                total,
                token: this.token,
                intents: this.intents,
                presence: this.presence,
                gatewayUrl: info.url,
                identifyQueue: queue,
                logger: this.logger,
                ...(this.WebSocketImpl ? { WebSocketImpl: this.WebSocketImpl } : {}),
            });
            shard.on('dispatch', (t, d) => this.emit('dispatch', { shardId: id, t, d }));
            shard.on('ready', (data) => this.emit('ready', { shardId: id, data }));
            shard.on('fatal', (err) => this.emit('fatal', err));
            this.shards.push(shard);
            shard.connect();
        }
    }

    setPresence(presence) {
        this.presence = presence;
        for (const shard of this.shards) shard.setPresence(presence);
    }

    get latency() {
        const values = this.shards.map((s) => s.latency).filter((v) => v >= 0);
        return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : -1;
    }

    destroy() {
        for (const shard of this.shards) shard.destroy();
    }
}
