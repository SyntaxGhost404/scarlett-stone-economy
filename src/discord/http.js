import http from 'node:http';
import crypto from 'node:crypto';
import { InteractionCallbackType, InteractionType } from './constants.js';
import { silentLogger } from '../logger.js';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const MAX_BODY_BYTES = 1024 * 1024;

/** Builds a KeyObject from the 64-hex-character "Public Key" shown in the Developer Portal. */
export function createDiscordPublicKey(hex) {
    return crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(hex, 'hex')]), format: 'der', type: 'spki' });
}

/** Verifies the `X-Signature-Ed25519` header against `timestamp + rawBody`. */
export function verifyDiscordSignature(publicKey, signatureHex, timestamp, rawBody) {
    if (!signatureHex || !timestamp || !/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
    try {
        return crypto.verify(null, Buffer.concat([Buffer.from(timestamp, 'utf8'), rawBody]), publicKey, Buffer.from(signatureHex, 'hex'));
    } catch {
        return false;
    }
}

/**
 * Receives interactions as outgoing webhooks (alternative to the gateway).
 * `onInteraction(interaction, respond)` is called for every verified, non-PING interaction; `respond(body)` writes the
 * initial interaction response inline into the HTTP reply (no extra REST call, lowest latency).
 */
export class HttpInteractionServer {
    constructor({ port, publicKeyHex, logger = silentLogger, onInteraction }) {
        this.port = port;
        this.publicKey = createDiscordPublicKey(publicKeyHex);
        this.logger = logger.child({ transport: 'http' });
        this.onInteraction = onInteraction;
        this.server = http.createServer((req, res) => void this.handle(req, res));
    }

    start() {
        return new Promise((resolve) => this.server.listen(this.port, () => {
            this.logger.info(`Listening for interactions on :${this.port}`);
            resolve();
        }));
    }

    stop() {
        return new Promise((resolve) => this.server.close(() => resolve()));
    }

    async handle(req, res) {
        if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
            res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
            return;
        }
        if (req.method !== 'POST') {
            res.writeHead(405).end();
            return;
        }

        let raw;
        try {
            raw = await readBody(req);
        } catch {
            res.writeHead(413).end();
            return;
        }

        const ok = verifyDiscordSignature(this.publicKey, req.headers['x-signature-ed25519'], req.headers['x-signature-timestamp'], raw);
        if (!ok) {
            res.writeHead(401).end('invalid request signature');
            return;
        }

        let interaction;
        try {
            interaction = JSON.parse(raw.toString('utf8'));
        } catch {
            res.writeHead(400).end();
            return;
        }

        if (interaction.type === InteractionType.Ping) {
            sendJson(res, { type: InteractionCallbackType.Pong });
            return;
        }

        let responded = false;
        const respond = (body) => {
            if (responded) return false;
            responded = true;
            sendJson(res, body);
            return true;
        };
        // If the handler answers through the REST callback instead, Discord expects a bare 202.
        const acceptViaRest = () => {
            if (responded) return;
            responded = true;
            res.writeHead(202).end();
        };

        try {
            await this.onInteraction(interaction, respond);
        } catch (err) {
            this.logger.error('Unhandled error while processing an HTTP interaction', err);
        } finally {
            acceptViaRest();
        }
    }
}

function sendJson(res, body) {
    const data = JSON.stringify(body);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }).end(data);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new Error('body too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}
