import { emojis } from './emoji.js';

let currencySymbol = '⏣';

export function setCurrencySymbol(symbol) {
    currencySymbol = symbol || '⏣';
}

export function getCurrencySymbol() {
    return currencySymbol;
}

const nf = new Intl.NumberFormat('en-US');

/** 1234567 → "1,234,567" */
export const fmt = (n) => nf.format(Math.trunc(Number(n) || 0));

/** Compact notation: 1500 → "1.5K", 100000000 → "100M". */
export function compact(n) {
    const value = Math.trunc(Number(n) || 0);
    const abs = Math.abs(value);
    const units = [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (let i = 0; i < units.length; i++) {
        const [size, suffix] = units[i];
        if (abs >= size) {
            let scaled = Math.floor((abs / size) * 10) / 10;
            if (scaled >= 1000 && i > 0) {
                const [bigger, biggerSuffix] = units[i - 1];
                scaled = Math.floor((abs / bigger) * 10) / 10;
                return `${value < 0 ? '-' : ''}${String(scaled).replace(/\.0$/, '')}${biggerSuffix}`;
            }
            return `${value < 0 ? '-' : ''}${String(scaled).replace(/\.0$/, '')}${suffix}`;
        }
    }
    return String(value);
}

/** Progress numbers: full digits below a million, compact above ("100M / 100M"). */
export const fmtProgress = (n) => (Math.abs(n) >= 1e6 ? compact(n) : fmt(n));

/** "⏣ 25,000" */
export const coins = (n) => `${currencySymbol} ${fmt(n)}`;

/** Signed coin delta: "+ ⏣ 500" / "- ⏣ 500" */
export const coinsDelta = (n) => `${n < 0 ? '-' : '+'} ${currencySymbol} ${fmt(Math.abs(n))}`;

export const plural = (n, word, pluralWord = `${word}s`) => (Math.abs(n) === 1 ? word : pluralWord);

/** Discord timestamp markup. Styles: t T d D f F R */
export const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

export function inDays(days) {
    if (days <= 0) return 'today';
    return `in ${days} ${plural(days, 'day')}`;
}

/** Human duration from milliseconds: "2h 5m", "45s". */
export function duration(ms) {
    let s = Math.max(0, Math.ceil(ms / 1000));
    const d = Math.floor(s / 86400);
    s -= d * 86400;
    const h = Math.floor(s / 3600);
    s -= h * 3600;
    const m = Math.floor(s / 60);
    s -= m * 60;
    const parts = [];
    if (d) parts.push(`${d}d`);
    if (h) parts.push(`${h}h`);
    if (m) parts.push(`${m}m`);
    if (s && !d) parts.push(`${s}s`);
    return parts.slice(0, 2).join(' ') || '0s';
}

/** Escapes markdown and mention syntax in user-controlled text (names, messages). */
export function escapeMarkdown(input) {
    return String(input ?? '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/([\\*_~`|>[\]<])/g, '\\$1');
}

/** Safe, escaped display name, truncated to keep headings within limits. */
export function safeName(name, max = 32) {
    const clean = String(name ?? 'Unknown').replace(/[\r\n]+/g, ' ').trim() || 'Unknown';
    return escapeMarkdown(clean.length > max ? `${clean.slice(0, max - 1)}…` : clean);
}

export const possessive = (name) => `${name}'s`;

export function truncate(textValue, max) {
    const str = String(textValue);
    return str.length <= max ? str : `${str.slice(0, Math.max(0, max - 1))}…`;
}

/** Joins lines as a reply tree: ├ for every line but the last, └ for the last. */
export function tree(lines) {
    const reply = emojis.ui('reply');
    const cont = emojis.ui('replyCont');
    return lines.map((line, i) => `${i === lines.length - 1 ? reply : cont} ${line}`).join('\n');
}

/**
 * Renders the 5-segment emoji progress bar.
 * Rounds to the nearest half segment; a bar is only full when complete. With `minVisible`, any non-zero
 * progress shows at least half a segment. `alt` selects the alternate colour variant ("B" pieces).
 */
export function progressBar(current, target, { segments = 5, minVisible = false, alt = false } = {}) {
    const fraction = target > 0 ? Math.min(Math.max(current / target, 0), 1) : 1;
    const maxUnits = segments * 2;
    let units = Math.round(fraction * maxUnits);
    if (fraction > 0 && units === 0 && minVisible) units = 1;
    if (fraction < 1 && units === maxUnits) units = maxUnits - 1;

    const fills = Array.from({ length: segments }, (_, i) => Math.min(Math.max(units - i * 2, 0), 2));
    return fills
        .map((fill, i) => {
            const position = i === 0 ? 1 : i === segments - 1 ? 3 : 2;
            let state = 'E';
            if (fill === 1) state = 'HF';
            else if (fill === 2) state = i < segments - 1 && fills[i + 1] > 0 ? 'C' : 'F';
            return emojis.barPiece(position, state, alt);
        })
        .join('');
}

/** Floor percentage, clamped to 0-100. */
export const percent = (current, target) => (target > 0 ? Math.min(100, Math.floor((Math.max(0, current) / target) * 100)) : 100);
