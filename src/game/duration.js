const UNITS = [
    [/^(y|yrs?|years?)$/, 365 * 86_400_000],
    [/^(mo|mos|months?)$/, 30 * 86_400_000],
    [/^(w|wks?|weeks?)$/, 7 * 86_400_000],
    [/^(d|days?)$/, 86_400_000],
    [/^(h|hrs?|hours?)$/, 3_600_000],
    [/^(m|mins?|minutes?)$/, 60_000],
    [/^(s|secs?|seconds?)$/, 1_000],
];

/**
 * Parses "1h30m", "7d", "2 weeks", "1mo". Returns milliseconds, `null` for permanent
 * ("permanent", "perm", "forever"), or `undefined` when the input is invalid.
 */
export function parseDuration(input) {
    const raw = String(input ?? '').trim().toLowerCase();
    if (!raw) return undefined;
    if (['permanent', 'perm', 'forever', 'inf', 'infinite'].includes(raw)) return null;
    const re = /(\d+(?:\.\d+)?)\s*([a-z]+)/g;
    let total = 0;
    let consumed = '';
    for (const match of raw.matchAll(re)) {
        const unit = UNITS.find(([pattern]) => pattern.test(match[2]));
        if (!unit) return undefined;
        total += Number(match[1]) * unit[1];
        consumed += match[0];
    }
    if (!total || consumed.replace(/\s+/g, '') !== raw.replace(/\s+/g, '')) return undefined;
    return Math.min(Math.round(total), 100 * 365 * 86_400_000);
}
