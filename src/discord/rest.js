import { setTimeout as sleep } from 'node:timers/promises';
import { API_BASE, API_VERSION } from './constants.js';
import { DiscordAPIError, HTTPError } from './errors.js';
import { silentLogger } from '../logger.js';

const SNOWFLAKE_SEGMENT = /^\d{16,21}$/;
const INVALID_WINDOW_MS = 10 * 60 * 1000;
const INVALID_REQUEST_HARD_LIMIT = 10_000;

/**
 * Computes the rate-limit identity of a request.
 *
 * Discord buckets are shared by "route templates" and are further split per *top-level resource*
 * (channel, guild, webhook id + token). `route` is the template (minor IDs replaced),
 * `major` is the top-level resource, and `safePath` is a loggable path without secrets.
 */
export function routeInfo(method, rawPath) {
    const path = rawPath.split('?')[0];
    const parts = path.split('/').filter(Boolean);
    const route = [];
    const safe = [];
    let major = '';
    for (let i = 0; i < parts.length; i++) {
        const seg = parts[i];
        if (i === 1 && (parts[0] === 'webhooks' || parts[0] === 'interactions')) {
            const token = parts[2];
            major = token ? `${seg}/${token}` : seg;
            route.push(':id');
            safe.push(seg);
            if (token !== undefined) {
                route.push(':token');
                safe.push(':token');
                i++;
            }
            continue;
        }
        if (i === 1 && (parts[0] === 'channels' || parts[0] === 'guilds')) {
            major = seg;
            route.push(':id');
            safe.push(seg);
            continue;
        }
        if (parts[i - 1] === 'reactions') {
            route.push(':reaction');
            safe.push(seg);
            continue;
        }
        route.push(SNOWFLAKE_SEGMENT.test(seg) ? ':id' : seg);
        safe.push(seg);
    }
    return { route: `${method} /${route.join('/')}`, major, safePath: `/${safe.join('/')}` };
}

/** Interaction endpoints are authenticated by their token and are not bound to the global rate limit. */
function isInteractionRoute(path) {
    return path.startsWith('/interactions/') || path.startsWith('/webhooks/');
}

class Bucket {
    constructor() {
        this.remaining = 1;
        this.limit = 1;
        this.resetAt = 0;
        this.tail = Promise.resolve();
        this.pending = 0;
        this.lastUsed = Date.now();
    }

    /** Runs tasks for this bucket strictly one after another (so `remaining` is never over-spent). */
    enqueue(task) {
        this.pending++;
        const run = this.tail.then(task);
        this.tail = run.catch(() => undefined);
        return run.finally(() => {
            this.pending--;
            this.lastUsed = Date.now();
        });
    }

    get idle() {
        return this.pending === 0 && Date.now() > this.resetAt;
    }
}

export class RestClient {
    /**
     * @param {object} options
     * @param {string} [options.token] Bot token (without the "Bot " prefix).
     * @param {typeof fetch} [options.fetch] Injectable fetch (tests).
     */
    constructor({
        token,
        baseURL = API_BASE,
        version = API_VERSION,
        userAgent = 'DiscordBot (https://github.com/SyntaxGhost404/scarlett-stone-economy, 2.0.0)',
        fetch: fetchImpl = globalThis.fetch,
        logger = silentLogger,
        globalLimit = 50,
        timeoutMs = 15_000,
        maxRetries = 3,
        maxRateLimitRetries = 5,
        onInvalidToken,
    } = {}) {
        this.token = token;
        this.base = `${baseURL}/v${version}`;
        this.userAgent = userAgent;
        this.fetch = fetchImpl;
        this.logger = logger;
        this.globalLimit = globalLimit;
        this.timeoutMs = timeoutMs;
        this.maxRetries = maxRetries;
        this.maxRateLimitRetries = maxRateLimitRetries;
        this.onInvalidToken = onInvalidToken;

        /** route template → bucket hash reported by Discord */
        this.routeBuckets = new Map();
        /** `${hash ?? route}|${major}` → Bucket */
        this.buckets = new Map();

        this.globalBlockedUntil = 0;
        this.windowStart = 0;
        this.windowCount = 0;
        this.invalidRequests = [];
        this.tokenInvalid = false;

        this.sweeper = setInterval(() => this.sweep(), 60_000);
        this.sweeper.unref?.();
    }

    destroy() {
        clearInterval(this.sweeper);
    }

    get(path, options) { return this.request('GET', path, options); }
    post(path, options) { return this.request('POST', path, options); }
    put(path, options) { return this.request('PUT', path, options); }
    patch(path, options) { return this.request('PATCH', path, options); }
    delete(path, options) { return this.request('DELETE', path, options); }

    /**
     * @param {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} method
     * @param {string} path e.g. "/channels/123/messages"
     * @param {{ body?: any, query?: Record<string, any>, auth?: boolean, reason?: string }} [options]
     */
    request(method, path, options = {}) {
        const info = routeInfo(method, path);
        const bucketKey = `${this.routeBuckets.get(info.route) ?? info.route}|${info.major}`;
        let bucket = this.buckets.get(bucketKey);
        if (!bucket) {
            bucket = new Bucket();
            this.buckets.set(bucketKey, bucket);
        }
        return bucket.enqueue(() => this.execute(method, path, options, info, bucket));
    }

    async execute(method, path, { body, query, auth = true, reason } = {}, info, bucket) {
        const interactionRoute = isInteractionRoute(path);
        const useAuth = auth && !interactionRoute;
        if (useAuth && this.tokenInvalid) {
            throw new HTTPError('refusing to send: the bot token was rejected earlier (401)', { method, path: info.safePath });
        }

        let url = `${this.base}${path}`;
        if (query) {
            const params = new URLSearchParams();
            for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null) params.set(key, String(value));
            const qs = params.toString();
            if (qs) url += `${url.includes('?') ? '&' : '?'}${qs}`;
        }

        const headers = { 'User-Agent': this.userAgent };
        if (useAuth) headers.Authorization = `Bot ${this.token}`;
        if (reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(reason);
        let payload;
        if (body !== undefined) {
            headers['Content-Type'] = 'application/json';
            payload = JSON.stringify(body);
        }

        const idempotent = method !== 'POST' || path.endsWith('/callback');
        let attempt = 0;
        let rateLimitHits = 0;

        for (;;) {
            // Respect the bucket before spending a request.
            const now = Date.now();
            if (bucket.remaining <= 0 && now < bucket.resetAt) {
                await sleep(bucket.resetAt - now);
                bucket.remaining = bucket.limit;
            }
            if (!interactionRoute) await this.waitGlobal();

            let res;
            try {
                res = await this.fetch(url, { method, headers, body: payload, signal: AbortSignal.timeout(this.timeoutMs) });
            } catch (err) {
                if (idempotent && attempt < this.maxRetries) {
                    attempt++;
                    this.logger.warn(`Network error on ${method} ${info.safePath}, retrying (${attempt}/${this.maxRetries})`, { error: err.message });
                    await sleep(250 * 2 ** attempt);
                    continue;
                }
                throw new HTTPError(err.name === 'TimeoutError' ? `timed out after ${this.timeoutMs}ms` : err.message, { method, path: info.safePath, cause: err });
            }

            this.updateBucket(info.route, res.headers, bucket);

            if (res.status === 429) {
                const data = await safeJson(res);
                const retryAfter = Number(data?.retry_after ?? res.headers.get('retry-after') ?? 1);
                const waitMs = Math.ceil((Number.isFinite(retryAfter) ? retryAfter : 1) * 1000) + 50;
                const scope = res.headers.get('x-ratelimit-scope');
                const isGlobal = res.headers.get('x-ratelimit-global') === 'true' || data?.global === true;
                if (scope !== 'shared') this.recordInvalid(429);
                if (isGlobal) this.globalBlockedUntil = Date.now() + waitMs;
                else {
                    bucket.remaining = 0;
                    bucket.resetAt = Date.now() + waitMs;
                }
                this.logger.warn(`Rate limited on ${method} ${info.safePath}`, { scope: scope ?? (isGlobal ? 'global' : 'user'), waitMs });
                if (rateLimitHits++ < this.maxRateLimitRetries) continue;
                throw new DiscordAPIError({ status: 429, code: data?.code, message: data?.message ?? 'Too many requests', method, path: info.safePath });
            }

            if (res.status >= 500) {
                // 502/503 mean the request never reached a worker. Any other 5xx (e.g. a 504 timeout) may already
                // have been processed, so a non-idempotent POST is not repeated: that could post a duplicate message.
                const retryable = idempotent || res.status === 502 || res.status === 503;
                if (retryable && attempt < this.maxRetries) {
                    attempt++;
                    this.logger.warn(`Discord returned ${res.status} for ${method} ${info.safePath}, retrying (${attempt}/${this.maxRetries})`);
                    await sleep(500 * 2 ** attempt);
                    continue;
                }
            }

            if (res.status === 204) return null;

            const data = await safeJson(res);
            if (res.ok) return data;

            if (res.status === 401 || res.status === 403) this.recordInvalid(res.status);
            if (res.status === 401 && useAuth) {
                this.tokenInvalid = true;
                this.onInvalidToken?.();
            }
            throw new DiscordAPIError({
                status: res.status,
                code: data?.code,
                message: data?.message ?? res.statusText,
                errors: data?.errors,
                method,
                path: info.safePath,
            });
        }
    }

    updateBucket(route, headers, bucket) {
        const hash = headers.get('x-ratelimit-bucket');
        if (hash && this.routeBuckets.get(route) !== hash) this.routeBuckets.set(route, hash);
        const remaining = headers.get('x-ratelimit-remaining');
        const resetAfter = headers.get('x-ratelimit-reset-after');
        const limit = headers.get('x-ratelimit-limit');
        if (limit !== null) bucket.limit = Number(limit) || 1;
        if (remaining !== null) bucket.remaining = Number(remaining);
        if (resetAfter !== null) bucket.resetAt = Date.now() + Number(resetAfter) * 1000;
    }

    async waitGlobal() {
        for (;;) {
            const now = Date.now();
            if (this.globalBlockedUntil > now) {
                await sleep(this.globalBlockedUntil - now);
                continue;
            }
            if (now - this.windowStart >= 1000) {
                this.windowStart = now;
                this.windowCount = 0;
            }
            if (this.windowCount < this.globalLimit) {
                this.windowCount++;
                return;
            }
            await sleep(this.windowStart + 1000 - now);
        }
    }

    recordInvalid(status) {
        const now = Date.now();
        this.invalidRequests.push(now);
        while (this.invalidRequests.length && now - this.invalidRequests[0] > INVALID_WINDOW_MS) this.invalidRequests.shift();
        const count = this.invalidRequests.length;
        if (count === 1000 || count === 5000 || count >= INVALID_REQUEST_HARD_LIMIT * 0.8) {
            this.logger.error(`High invalid request rate: ${count} in the last 10 minutes (last status ${status}). Discord bans IPs at ${INVALID_REQUEST_HARD_LIMIT}.`);
        }
    }

    sweep() {
        for (const [key, bucket] of this.buckets) if (bucket.idle && Date.now() - bucket.lastUsed > 60_000) this.buckets.delete(key);
    }
}

async function safeJson(res) {
    const type = res.headers.get('content-type') ?? '';
    try {
        if (type.includes('application/json')) return await res.json();
        const text = await res.text();
        return text ? { message: text.slice(0, 300) } : null;
    } catch {
        return null;
    }
}
