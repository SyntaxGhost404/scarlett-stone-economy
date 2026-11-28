// Fuzzy matching for autocomplete and typed names: tolerant of case, punctuation, missing spaces,
// initials ("lc" → Lucky Clover), skipped letters ("dctape" → Duct Tape) and small typos ("dimond" → Diamond).

/** Lowercases, strips accents and turns every run of non-alphanumerics into one space. */
export function normalize(value) {
    return String(value ?? '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function isSubsequence(needle, haystack) {
    let i = 0;
    for (let j = 0; j < haystack.length && i < needle.length; j++) if (haystack[j] === needle[i]) i++;
    return i === needle.length;
}

/** Length of the shortest window of `haystack` containing `needle` as a subsequence (smaller = tighter match). */
function subsequenceSpan(needle, haystack) {
    let best = Infinity;
    for (let start = haystack.indexOf(needle[0]); start !== -1; start = haystack.indexOf(needle[0], start + 1)) {
        let i = 0;
        let j = start;
        for (; j < haystack.length && i < needle.length; j++) if (haystack[j] === needle[i]) i++;
        if (i === needle.length) best = Math.min(best, j - start);
    }
    return best;
}

/** Optimal string alignment distance (Levenshtein plus adjacent transpositions). */
export function editDistance(a, b) {
    const rows = a.length + 1;
    const cols = b.length + 1;
    const d = Array.from({ length: rows }, (_, i) => [i, ...new Array(cols - 1).fill(0)]);
    for (let j = 1; j < cols; j++) d[0][j] = j;
    for (let i = 1; i < rows; i++) {
        for (let j = 1; j < cols; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
    }
    return d[a.length][b.length];
}

const typoBudget = (length) => (length <= 3 ? 0 : length <= 6 ? 1 : 2);

/**
 * Scores how well `query` matches `target` (0 = no match). Higher tiers always beat lower ones:
 * exact 1000 · prefix 900 · word prefix 800 · substring 700 · initials 650 · subsequence 500-650 · typo 300-400.
 */
export function fuzzyScore(query, target) {
    const q = normalize(query);
    const t = normalize(target);
    if (!t) return 0;
    if (!q) return 1;
    const qc = q.replaceAll(' ', '');
    const tc = t.replaceAll(' ', '');
    const closeness = Math.min(1, qc.length / tc.length) * 50;
    if (qc === tc) return 1000;
    if (t.startsWith(q) || tc.startsWith(qc)) return 900 + closeness;
    const words = t.split(' ');
    if (words.some((w) => w.startsWith(q))) return 800 + closeness;
    // Squashed-together matching ("ducttape") only for longer queries: short ones match across words by accident.
    if (t.includes(q) || (qc.length >= 4 && tc.includes(qc))) return 700 + closeness;
    if (qc.length >= 2 && words.length > 1 && words.map((w) => w[0]).join('').startsWith(qc)) return 650 + closeness;
    if (qc.length >= 3 && isSubsequence(qc, tc)) return 500 + (qc.length / subsequenceSpan(qc, tc)) * 100 + closeness;
    const budget = typoBudget(qc.length);
    if (budget > 0) {
        // Compare against the whole name, each word and the name's prefix of the same length (for partial typing).
        const candidates = [tc, ...words, tc.slice(0, qc.length)];
        const distance = Math.min(...candidates.map((c) => editDistance(qc, c)));
        if (distance <= budget) return 400 - distance * 50;
    }
    return 0;
}

/**
 * Ranks `entries` against `query`. `keys(entry)` returns the strings an entry can be found by (name, id, aliases).
 * An empty query keeps every entry in its original order.
 * @template T
 * @param {T[]} entries
 * @param {string} query
 * @param {{ keys: (entry: T) => string[], limit?: number }} options
 * @returns {{ entry: T, score: number }[]}
 */
export function fuzzyRank(entries, query, { keys, limit = 25 }) {
    const ranked = [];
    entries.forEach((entry, index) => {
        const score = Math.max(0, ...keys(entry).filter(Boolean).map((k) => fuzzyScore(query, k)));
        if (score > 0) ranked.push({ entry, score, index });
    });
    ranked.sort((a, b) => b.score - a.score || a.index - b.index);
    return ranked.slice(0, limit).map(({ entry, score }) => ({ entry, score }));
}

/**
 * Picks the entry a typed (not autocompleted) value most likely means, or null when the input is ambiguous.
 * Exact and prefix matches win outright; weaker matches must clearly beat the runner-up.
 */
export function bestMatch(entries, query, { keys }) {
    const [top, second] = fuzzyRank(entries, query, { keys, limit: 2 });
    if (!top || !normalize(query)) return null;
    if (top.score >= 1000) return top.entry;
    if (!second) return top.entry;
    if (top.score >= 900 && second.score < 900) return top.entry;
    return top.score - second.score >= 100 ? top.entry : null;
}
