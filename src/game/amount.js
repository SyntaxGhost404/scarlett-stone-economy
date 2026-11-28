/** Hard ceiling for any single balance field; keeps every sum far below Number.MAX_SAFE_INTEGER. */
export const MAX_COINS = 1_000_000_000_000_000;
/** Hard ceiling for a single item stack. */
export const MAX_ITEM_STACK = 10_000_000;

const SUFFIXES = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
const NUMBER = /^(\d+(?:\.\d+)?|\.\d+)(?:e(\d{1,2}))?([kmbt])?$/;

/**
 * Parses user-entered amounts: "1000", "1,000", "2.5k", "1.5m", "1e6", "50%", "half", "all"/"max".
 * Relative forms (all/half/%) are resolved against `available`.
 *
 * @returns {{ ok: true, value: number, relative: boolean } | { ok: false, reason: 'invalid'|'zero'|'too_large' }}
 */
export function parseAmount(input, { available = 0, max = MAX_COINS } = {}) {
    const raw = String(input ?? '').trim().toLowerCase().replace(/[,_\s]/g, '');
    if (!raw) return { ok: false, reason: 'invalid' };

    let value;
    let relative = false;
    if (raw === 'all' || raw === 'max' || raw === 'everything') {
        value = available;
        relative = true;
    } else if (raw === 'half') {
        value = Math.floor(available / 2);
        relative = true;
    } else if (raw.endsWith('%')) {
        const pct = Number(raw.slice(0, -1));
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return { ok: false, reason: 'invalid' };
        value = Math.floor((available * pct) / 100);
        relative = true;
    } else {
        const match = NUMBER.exec(raw);
        if (!match) return { ok: false, reason: 'invalid' };
        const [, base, exp, suffix] = match;
        value = Number(base) * (exp ? 10 ** Number(exp) : 1) * (suffix ? SUFFIXES[suffix] : 1);
        if (!Number.isFinite(value)) return { ok: false, reason: 'too_large' };
        value = Math.floor(value);
    }

    if (value > max) return { ok: false, reason: 'too_large' };
    if (value < 1) return { ok: false, reason: 'zero' };
    return { ok: true, value, relative };
}

export const AMOUNT_HINT = 'Try something like `25000`, `25k`, `1.5m`, `50%`, `half` or `all`.';
