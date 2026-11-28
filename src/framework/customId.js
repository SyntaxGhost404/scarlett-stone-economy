// Stateless component routing: everything a handler needs is encoded in the custom_id
// ("namespace:action:arg1:arg2…", max 100 chars) so buttons keep working across restarts.
// Never put secrets (answers, outcomes) in a custom_id — clients can read them.

export function cid(namespace, action, ...args) {
    const parts = [namespace, action, ...args.map((a) => (a === undefined || a === null ? '' : String(a)))];
    for (const part of parts) {
        if (part.includes(':')) throw new Error(`custom_id segment "${part}" must not contain ":"`);
    }
    const id = parts.join(':');
    if (id.length > 100) throw new Error(`custom_id is ${id.length} characters (max 100): ${id}`);
    return id;
}

export function parseCid(customId) {
    const [namespace = '', action = '', ...args] = String(customId ?? '').split(':');
    return { namespace, action, args };
}

/** Parses a non-negative integer argument, clamped to [0, max]. Returns `fallback` for garbage. */
export function intArg(value, { max = Number.MAX_SAFE_INTEGER, fallback = 0 } = {}) {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.min(n, max);
}
