import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { API_VERSION, FATAL_CLOSE_CODES, GatewayOpcodes, NON_RESUMABLE_CLOSE_CODES } from '../constants.js';
import { silentLogger } from '../../logger.js';

const HELLO_TIMEOUT_MS = 20_000;
const SEND_WINDOW_MS = 60_000;
const SEND_LIMIT = 120;
/** Budget kept free for heartbeats / identify / resume inside each 60s window. */
const SEND_RESERVED = 10;
const MAX_PAYLOAD_BYTES = 4096;
/** Close code we use when *we* drop a connection but want to keep the session resumable. */
const RESUMABLE_CLOSE = 4900;

/**
 * One Gateway connection (shard). Implements the full lifecycle documented at
 * https://docs.discord.com/developers/events/gateway: Hello → heartbeat (jittered) → Identify/Resume → Ready,
 * zombie detection, Reconnect (op 7), Invalid Session (op 9) and close-code handling.
 *
 * Events: 'dispatch' (t, d), 'ready' (d), 'resumed', 'fatal' (Error), 'debug' (message)
 */
export class GatewayShard extends EventEmitter {
    constructor({
        id = 0,
        total = 1,
        token,
        intents = 0,
        presence,
        gatewayUrl = 'wss://gateway.discord.gg',
        identifyQueue,
        logger = silentLogger,
        WebSocketImpl = WebSocket,
        random = Math.random,
    }) {
        super();
        this.id = id;
        this.total = total;
        this.token = token;
        this.intents = intents;
        this.presence = presence;
        this.gatewayUrl = gatewayUrl;
        this.identifyQueue = identifyQueue;
        this.logger = logger.child({ shard: id });
        this.WebSocketImpl = WebSocketImpl;
        this.random = random;

        this.state = 'idle';
        this.ws = null;
        this.sessionId = null;
        this.resumeUrl = null;
        this.seq = null;

        this.heartbeatTimer = null;
        this.helloTimer = null;
        this.awaitingAck = false;
        this.lastHeartbeatAt = 0;
        this.latency = -1;

        this.reconnectAttempts = 0;
        this.reconnectTimer = null;

        this.sendWindowStart = 0;
        this.sendCount = 0;
        this.sendQueue = [];
        this.sendTimer = null;

        this.identifyTimestamps = [];
    }

    // ── Lifecycle ────────────────────────────────────────────────────────────

    connect() {
        if (this.state === 'destroyed' || this.state === 'fatal') return;
        clearTimeout(this.reconnectTimer);
        const resuming = Boolean(this.sessionId && this.resumeUrl);
        const url = new URL(resuming ? this.resumeUrl : this.gatewayUrl);
        url.searchParams.set('v', String(API_VERSION));
        url.searchParams.set('encoding', 'json');

        this.state = 'connecting';
        this.logger.debug(`Connecting to ${url.origin} (${resuming ? 'resume' : 'identify'})`);
        const ws = new this.WebSocketImpl(url.toString());
        this.ws = ws;

        ws.on('message', (data) => {
            if (this.ws === ws) this.onMessage(data);
        });
        ws.on('close', (code, reason) => {
            if (this.ws === ws) this.onClose(code, reason?.toString() ?? '');
        });
        ws.on('error', (err) => {
            if (this.ws === ws) this.logger.warn('WebSocket error', { error: err.message });
        });

        this.helloTimer = setTimeout(() => {
            this.logger.warn('No HELLO received in time, reconnecting');
            this.reconnect({ resume: true });
        }, HELLO_TIMEOUT_MS);
    }

    /** Intentionally closes the shard (session is invalidated, the bot appears offline). */
    destroy() {
        this.state = 'destroyed';
        clearTimeout(this.reconnectTimer);
        clearTimeout(this.sendTimer);
        this.dropSocket(1000);
    }

    /** Drops the current socket and opens a new one (resuming when possible). */
    reconnect({ resume = true, delay } = {}) {
        if (this.state === 'destroyed' || this.state === 'fatal') return;
        if (!resume) this.clearSession();
        this.dropSocket(RESUMABLE_CLOSE);
        this.state = 'reconnecting';
        const wait = delay ?? this.nextBackoff();
        this.logger.debug(`Reconnecting in ${wait}ms (resume=${resume && Boolean(this.sessionId)})`);
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), wait);
    }

    dropSocket(code) {
        this.stopHeartbeat();
        clearTimeout(this.helloTimer);
        const ws = this.ws;
        this.ws = null;
        if (!ws) return;
        ws.removeAllListeners();
        ws.on('error', () => undefined);
        try {
            if (ws.readyState === WebSocket.OPEN) {
                ws.close(code);
                const killer = setTimeout(() => ws.terminate(), 5_000);
                killer.unref?.();
            } else {
                ws.terminate();
            }
        } catch {
            /* socket already gone */
        }
    }

    clearSession() {
        this.sessionId = null;
        this.resumeUrl = null;
        this.seq = null;
    }

    nextBackoff() {
        const attempt = this.reconnectAttempts++;
        if (attempt === 0) return Math.floor(this.random() * 1000);
        const base = Math.min(60_000, 1000 * 2 ** Math.min(attempt, 6));
        return Math.floor(base / 2 + (this.random() * base) / 2);
    }

    // ── Incoming ─────────────────────────────────────────────────────────────

    onMessage(raw) {
        let packet;
        try {
            packet = JSON.parse(raw.toString());
        } catch (err) {
            this.logger.warn('Received an undecodable gateway payload', { error: err.message });
            return;
        }
        const { op, d, s, t } = packet;

        switch (op) {
            case GatewayOpcodes.Dispatch:
                if (typeof s === 'number') this.seq = s;
                this.onDispatch(t, d);
                break;
            case GatewayOpcodes.Heartbeat:
                this.sendHeartbeat();
                break;
            case GatewayOpcodes.Reconnect:
                this.logger.info('Gateway requested a reconnect');
                this.reconnect({ resume: true, delay: 0 });
                break;
            case GatewayOpcodes.InvalidSession: {
                const resumable = d === true;
                this.logger.warn(`Session invalidated (resumable=${resumable})`);
                // Per docs: wait a random 1-5s before identifying again.
                this.reconnect({ resume: resumable, delay: resumable ? 0 : 1000 + Math.floor(this.random() * 4000) });
                break;
            }
            case GatewayOpcodes.Hello:
                clearTimeout(this.helloTimer);
                this.startHeartbeat(d.heartbeat_interval);
                if (this.sessionId && this.seq !== null) this.resume();
                else void this.identify();
                break;
            case GatewayOpcodes.HeartbeatAck:
                this.awaitingAck = false;
                this.latency = Date.now() - this.lastHeartbeatAt;
                break;
            default:
                this.logger.debug(`Unhandled opcode ${op}`);
        }
    }

    onDispatch(t, d) {
        if (t === 'READY') {
            this.sessionId = d.session_id;
            this.resumeUrl = d.resume_gateway_url;
            this.state = 'ready';
            this.reconnectAttempts = 0;
            this.logger.info(`Ready as ${d.user?.username ?? 'unknown'} (session ${d.session_id})`);
            this.emit('ready', d);
        } else if (t === 'RESUMED') {
            this.state = 'ready';
            this.reconnectAttempts = 0;
            this.logger.info('Session resumed');
            this.emit('resumed');
        }
        this.emit('dispatch', t, d);
    }

    onClose(code, reason) {
        this.stopHeartbeat();
        clearTimeout(this.helloTimer);
        this.ws = null;
        if (this.state === 'destroyed') return;

        const fatal = FATAL_CLOSE_CODES.get(code);
        if (fatal) {
            this.state = 'fatal';
            const err = new Error(`Gateway closed with ${code}: ${fatal}`);
            err.code = code;
            this.logger.error(err.message);
            this.emit('fatal', err);
            return;
        }
        if (NON_RESUMABLE_CLOSE_CODES.has(code)) this.clearSession();
        this.logger.warn(`Gateway connection closed (${code}${reason ? `: ${reason}` : ''}), reconnecting`);
        this.state = 'reconnecting';
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), this.nextBackoff());
    }

    // ── Heartbeating ─────────────────────────────────────────────────────────

    startHeartbeat(interval) {
        this.stopHeartbeat();
        this.awaitingAck = false;
        const beat = () => {
            if (this.awaitingAck) {
                this.logger.warn('Heartbeat was not acknowledged — zombied connection, reconnecting');
                this.reconnect({ resume: true, delay: 0 });
                return;
            }
            this.sendHeartbeat();
            this.heartbeatTimer = setTimeout(beat, interval);
        };
        // First beat after interval * jitter (jitter ∈ [0, 1)).
        this.heartbeatTimer = setTimeout(beat, Math.floor(interval * this.random()));
    }

    stopHeartbeat() {
        clearTimeout(this.heartbeatTimer);
        this.heartbeatTimer = null;
    }

    sendHeartbeat() {
        this.awaitingAck = true;
        this.lastHeartbeatAt = Date.now();
        this.rawSend({ op: GatewayOpcodes.Heartbeat, d: this.seq }, true);
    }

    // ── Handshake ────────────────────────────────────────────────────────────

    async identify() {
        const ws = this.ws;
        // Guard against identify storms (the daily IDENTIFY limit resets the token when exhausted).
        const hourAgo = Date.now() - 3_600_000;
        this.identifyTimestamps = this.identifyTimestamps.filter((ts) => ts > hourAgo);
        if (this.identifyTimestamps.length >= 50) {
            this.logger.error('Too many IDENTIFY attempts in the last hour; backing off for 5 minutes');
            this.reconnect({ resume: false, delay: 300_000 });
            return;
        }
        if (this.identifyQueue) await this.identifyQueue.acquire(this.id);
        if (this.ws !== ws || !ws || ws.readyState !== WebSocket.OPEN) return;
        this.identifyTimestamps.push(Date.now());
        this.state = 'identifying';
        this.rawSend({
            op: GatewayOpcodes.Identify,
            d: {
                token: this.token,
                intents: this.intents,
                properties: { os: process.platform, browser: 'scarlett-stone-economy', device: 'scarlett-stone-economy' },
                shard: [this.id, this.total],
                ...(this.presence ? { presence: this.presence } : {}),
            },
        }, true);
    }

    resume() {
        this.state = 'resuming';
        this.rawSend({ op: GatewayOpcodes.Resume, d: { token: this.token, session_id: this.sessionId, seq: this.seq } }, true);
    }

    // ── Outgoing ─────────────────────────────────────────────────────────────

    /** Updates the bot presence on this shard (rate limited and queued). */
    setPresence(presence) {
        this.presence = presence;
        this.queueSend({ op: GatewayOpcodes.PresenceUpdate, d: presence });
    }

    queueSend(payload) {
        this.sendQueue.push(payload);
        this.drainSendQueue();
    }

    drainSendQueue() {
        clearTimeout(this.sendTimer);
        while (this.sendQueue.length) {
            const now = Date.now();
            if (now - this.sendWindowStart >= SEND_WINDOW_MS) {
                this.sendWindowStart = now;
                this.sendCount = 0;
            }
            if (this.sendCount >= SEND_LIMIT - SEND_RESERVED) {
                this.sendTimer = setTimeout(() => this.drainSendQueue(), this.sendWindowStart + SEND_WINDOW_MS - now);
                return;
            }
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.state !== 'ready') {
                this.sendTimer = setTimeout(() => this.drainSendQueue(), 1000);
                return;
            }
            this.rawSend(this.sendQueue.shift(), false);
        }
    }

    rawSend(payload, critical) {
        const ws = this.ws;
        if (!ws || ws.readyState !== WebSocket.OPEN) return false;
        const data = JSON.stringify(payload);
        if (Buffer.byteLength(data) > MAX_PAYLOAD_BYTES) {
            this.logger.error(`Refusing to send a ${Buffer.byteLength(data)} byte gateway payload (max ${MAX_PAYLOAD_BYTES})`);
            return false;
        }
        const now = Date.now();
        if (now - this.sendWindowStart >= SEND_WINDOW_MS) {
            this.sendWindowStart = now;
            this.sendCount = 0;
        }
        if (!critical && this.sendCount >= SEND_LIMIT - SEND_RESERVED) return false;
        this.sendCount++;
        ws.send(data);
        return true;
    }
}
