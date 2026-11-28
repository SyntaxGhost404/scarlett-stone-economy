import crypto from 'node:crypto';

// Random words are drawn in batches: one randomFillSync call serves 256 floats.
const POOL_WORDS = 512;
const pool = new Uint32Array(POOL_WORDS);
let cursor = POOL_WORDS;

/** Cryptographically strong uniform float in [0, 1) with the full 53 bits of double precision. */
export function cryptoSource() {
    if (cursor >= POOL_WORDS) {
        crypto.randomFillSync(pool);
        cursor = 0;
    }
    const high = pool[cursor++] >>> 5; // 27 bits
    const low = pool[cursor++] >>> 6; // 26 bits
    return (high * 67_108_864 + low) / 9_007_199_254_740_992; // (high · 2^26 + low) / 2^53
}

/** Deterministic PRNG (mulberry32) for tests and simulations. */
export function seededSource(seed = 1) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function createRng(source = cryptoSource) {
    const rng = {
        float: () => source(),
        /** Integer in [min, max] (inclusive). */
        int(min, max) {
            const lo = Math.ceil(Math.min(min, max));
            const hi = Math.floor(Math.max(min, max));
            return lo + Math.floor(source() * (hi - lo + 1));
        },
        /** True with probability p (0..1). */
        chance: (p) => source() < p,
        pick(list) {
            if (!list.length) throw new Error('rng.pick() on an empty list');
            return list[Math.floor(source() * list.length)];
        },
        /** Picks an entry proportionally to `entry[key]` (weights need not sum to anything in particular). */
        weighted(entries, key = 'weight') {
            const total = entries.reduce((sum, e) => sum + Math.max(0, e[key] ?? 0), 0);
            if (total <= 0) throw new Error('rng.weighted() needs at least one positive weight');
            let roll = source() * total;
            for (const entry of entries) {
                roll -= Math.max(0, entry[key] ?? 0);
                if (roll < 0) return entry;
            }
            return entries[entries.length - 1];
        },
        shuffle(list) {
            const out = [...list];
            for (let i = out.length - 1; i > 0; i--) {
                const j = Math.floor(source() * (i + 1));
                [out[i], out[j]] = [out[j], out[i]];
            }
            return out;
        },
        sample: (list, n) => rng.shuffle(list).slice(0, n),
        /** Random hex id for sessions. */
        id: () => crypto.randomBytes(8).toString('hex'),
    };
    return rng;
}
