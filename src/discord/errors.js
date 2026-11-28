/**
 * Flattens Discord's nested form-error object into readable "path: message" lines.
 * e.g. { components: { 0: { label: { _errors: [{ message }] } } } } → ["components.0.label: …"]
 */
export function flattenFormErrors(errors, prefix = '') {
    if (!errors || typeof errors !== 'object') return [];
    const lines = [];
    for (const [key, value] of Object.entries(errors)) {
        if (key === '_errors' && Array.isArray(value)) {
            for (const e of value) lines.push(`${prefix || '<root>'}: ${e.message ?? e.code}`);
        } else if (value && typeof value === 'object') {
            lines.push(...flattenFormErrors(value, prefix ? `${prefix}.${key}` : key));
        }
    }
    return lines;
}

/** An error response returned by the Discord HTTP API (4xx/5xx with a JSON body). */
export class DiscordAPIError extends Error {
    constructor({ status, code, message, errors, method, path }) {
        const details = flattenFormErrors(errors);
        super(`${method} ${path} → ${status}${code !== undefined ? ` (${code})` : ''}: ${message}${details.length ? ` [${details.join('; ')}]` : ''}`);
        this.name = 'DiscordAPIError';
        this.status = status;
        this.code = code;
        this.rawMessage = message;
        this.details = details.length ? details : undefined;
        this.method = method;
        this.path = path;
    }
}

/** A transport-level failure (timeout, DNS, connection reset) after all retries were used. */
export class HTTPError extends Error {
    constructor(message, { method, path, cause } = {}) {
        super(`${method} ${path}: ${message}`, { cause });
        this.name = 'HTTPError';
        this.method = method;
        this.path = path;
    }
}

export function isDiscordError(err, code) {
    return err instanceof DiscordAPIError && (code === undefined || err.code === code);
}
