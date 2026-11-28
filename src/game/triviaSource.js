import { silentLogger } from '../logger.js';

const OPENTDB_URL = 'https://opentdb.com/api.php?amount=50&type=multiple&encode=url3986';
const REFILL_BELOW = 10;
const MIN_INTERVAL_MS = 10_000;

const decode = (s) => {
    try {
        return decodeURIComponent(s);
    } catch {
        return s;
    }
};

/**
 * Question supply for /trivia: a background-refilled cache of Open Trivia DB questions (CC BY-SA 4.0)
 * with the bundled question bank as an always-available fallback. Never blocks an interaction on the network.
 */
export class TriviaSource {
    constructor({ mode = 'opentdb', local, rng, logger = silentLogger, fetch: fetchImpl = globalThis.fetch }) {
        this.mode = mode;
        this.local = local;
        this.rng = rng;
        this.logger = logger;
        this.fetch = fetchImpl;
        this.cache = [];
        this.lastFetch = 0;
        this.failures = 0;
        this.inflight = null;
    }

    /** Returns a question immediately; tops up the remote cache in the background. */
    next() {
        if (this.mode === 'opentdb') {
            if (this.cache.length < REFILL_BELOW) void this.refill();
            const q = this.cache.shift();
            if (q) return { ...q, source: 'Open Trivia DB' };
        }
        return { ...this.rng.pick(this.local), source: null };
    }

    refill() {
        if (this.inflight) return this.inflight;
        const backoff = Math.min(10 * 60_000, MIN_INTERVAL_MS * 2 ** this.failures);
        if (Date.now() - this.lastFetch < backoff) return Promise.resolve();
        this.lastFetch = Date.now();
        this.inflight = (async () => {
            try {
                const res = await this.fetch(OPENTDB_URL, { signal: AbortSignal.timeout(8_000), headers: { 'User-Agent': 'scarlett-stone-economy (trivia)' } });
                const data = await res.json();
                if (data.response_code !== 0 || !Array.isArray(data.results)) throw new Error(`response_code ${data.response_code}`);
                for (const r of data.results) {
                    const q = {
                        category: decode(r.category),
                        difficulty: decode(r.difficulty),
                        question: decode(r.question),
                        correct: decode(r.correct_answer),
                        incorrect: r.incorrect_answers.map(decode),
                    };
                    const answers = [q.correct, ...q.incorrect];
                    if (q.incorrect.length === 3 && new Set(answers).size === 4 && answers.every((a) => a.length <= 80) && q.question.length <= 300) this.cache.push(q);
                }
                this.failures = 0;
            } catch (err) {
                this.failures++;
                this.logger.debug('Trivia refill failed; using the local question bank', { error: err.message });
            } finally {
                this.inflight = null;
            }
        })();
        return this.inflight;
    }
}
