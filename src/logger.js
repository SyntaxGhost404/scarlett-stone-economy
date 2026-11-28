const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const COLORS = { debug: '\x1b[35m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';

const secrets = new Set();

/** Registers a value (e.g. the bot token) that must never appear in log output. */
export function registerSecret(value) {
    if (typeof value === 'string' && value.length >= 8) secrets.add(value);
}

function redact(text) {
    let out = text;
    for (const secret of secrets) out = out.split(secret).join('[REDACTED]');
    return out;
}

function serializeError(err) {
    if (!(err instanceof Error)) return err;
    const out = { name: err.name, message: err.message };
    for (const key of ['status', 'code', 'method', 'path', 'details']) {
        if (err[key] !== undefined) out[key] = err[key];
    }
    if (err.stack) out.stack = err.stack;
    if (err.cause) out.cause = serializeError(err.cause);
    return out;
}

function normalizeMeta(meta) {
    if (meta === undefined) return undefined;
    if (meta instanceof Error) return { err: serializeError(meta) };
    if (typeof meta !== 'object' || meta === null) return { value: meta };
    const out = {};
    for (const [key, value] of Object.entries(meta)) out[key] = value instanceof Error ? serializeError(value) : value;
    return out;
}

export class Logger {
    /**
     * @param {{ level?: keyof LEVELS, format?: 'pretty'|'json', context?: object, sink?: (line: string, level: string) => void }} options
     */
    constructor({ level = 'info', format = 'pretty', context = {}, sink } = {}) {
        this.level = level;
        this.format = format;
        this.context = context;
        this.sink = sink ?? ((line, lvl) => (lvl === 'error' || lvl === 'warn' ? process.stderr : process.stdout).write(`${line}\n`));
    }

    child(context) {
        return new Logger({ level: this.level, format: this.format, context: { ...this.context, ...context }, sink: this.sink });
    }

    enabled(level) {
        return LEVELS[level] >= LEVELS[this.level];
    }

    log(level, message, meta) {
        if (!this.enabled(level)) return;
        const data = normalizeMeta(meta);
        let line;
        if (this.format === 'json') {
            line = JSON.stringify({ time: new Date().toISOString(), level, msg: message, ...this.context, ...data });
        } else {
            const time = new Date().toISOString().slice(11, 23);
            const ctx = Object.entries(this.context).map(([k, v]) => `${k}=${v}`).join(' ');
            const tag = `${COLORS[level] ?? ''}${level.toUpperCase().padEnd(5)}${RESET}`;
            line = `${DIM}${time}${RESET} ${tag} ${ctx ? `${DIM}[${ctx}]${RESET} ` : ''}${message}`;
            if (data) {
                const { err, ...rest } = data;
                if (Object.keys(rest).length) line += ` ${DIM}${JSON.stringify(rest)}${RESET}`;
                if (err) line += `\n${err.stack ?? `${err.name}: ${err.message}`}${err.details ? `\n${JSON.stringify(err.details)}` : ''}`;
            }
        }
        this.sink(redact(line), level);
    }

    debug(message, meta) { this.log('debug', message, meta); }
    info(message, meta) { this.log('info', message, meta); }
    warn(message, meta) { this.log('warn', message, meta); }
    error(message, meta) { this.log('error', message, meta); }
}

/** A logger that discards everything (used by tests). */
export const silentLogger = new Logger({ level: 'silent' });
