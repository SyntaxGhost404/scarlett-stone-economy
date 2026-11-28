import fs from 'node:fs';
import path from 'node:path';

const SNOWFLAKE = /^\d{17,21}$/;

export class ConfigError extends Error {
    constructor(problems) {
        super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
        this.name = 'ConfigError';
        this.problems = problems;
    }
}

/** Loads `.env` (if present) into process.env without overriding real environment variables. */
export function loadDotEnv(file = '.env') {
    const resolved = path.resolve(file);
    if (fs.existsSync(resolved)) process.loadEnvFile(resolved);
}

function isValidTimeZone(tz) {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
        return true;
    } catch {
        return false;
    }
}

function isHttpUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' || url.protocol === 'http:';
    } catch {
        return false;
    }
}

/**
 * Builds a frozen, validated configuration object.
 * Every problem is collected and reported at once so misconfiguration is fixed in one pass.
 * @param {NodeJS.ProcessEnv} env
 */
export function loadConfig(env = process.env, { requireToken = true } = {}) {
    const problems = [];
    const str = (key, fallback = '') => (env[key] ?? fallback).toString().trim();

    const oneOf = (key, allowed, fallback) => {
        const value = str(key, fallback).toLowerCase();
        if (!allowed.includes(value)) {
            problems.push(`${key} must be one of: ${allowed.join(', ')} (got "${value}")`);
            return fallback;
        }
        return value;
    };

    const snowflake = (key) => {
        const value = str(key);
        if (value && !SNOWFLAKE.test(value)) problems.push(`${key} must be a Discord ID (got "${value}")`);
        return value || null;
    };

    const optionalUrl = (key) => {
        const value = str(key);
        if (value && !isHttpUrl(value)) problems.push(`${key} must be an http(s) URL`);
        return value || null;
    };

    const token = str('DISCORD_TOKEN');
    if (requireToken && !token) problems.push('DISCORD_TOKEN is required');

    const ownerIds = str('OWNER_IDS')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    for (const id of ownerIds) {
        if (!SNOWFLAKE.test(id)) problems.push(`OWNER_IDS contains an invalid ID: "${id}"`);
    }

    const timeZone = str('ECONOMY_TIMEZONE', 'UTC');
    if (!isValidTimeZone(timeZone)) problems.push(`ECONOMY_TIMEZONE "${timeZone}" is not a valid IANA time zone`);

    const shardRaw = str('SHARD_COUNT', 'auto').toLowerCase();
    let shardCount = null;
    if (shardRaw !== 'auto') {
        shardCount = Number(shardRaw);
        if (!Number.isInteger(shardCount) || shardCount < 1) {
            problems.push('SHARD_COUNT must be "auto" or a positive integer');
            shardCount = null;
        }
    }

    const interactionsMode = oneOf('INTERACTIONS_MODE', ['gateway', 'http'], 'gateway');
    const publicKey = str('DISCORD_PUBLIC_KEY');
    if (interactionsMode === 'http' && !/^[0-9a-f]{64}$/i.test(publicKey)) {
        problems.push('DISCORD_PUBLIC_KEY (64 hex characters) is required when INTERACTIONS_MODE=http');
    }
    const httpPort = Number(str('HTTP_PORT', '8080'));
    if (!Number.isInteger(httpPort) || httpPort < 1 || httpPort > 65535) problems.push('HTTP_PORT must be a valid port');

    const currencySymbol = str('CURRENCY_SYMBOL', '⏣') || '⏣';
    if ([...currencySymbol].length > 8) problems.push('CURRENCY_SYMBOL must be at most 8 characters');

    const presenceText = str('PRESENCE_TEXT', 'Use /help to start earning');
    if (presenceText.length > 128) problems.push('PRESENCE_TEXT must be at most 128 characters');

    const config = {
        token,
        ownerIds,
        adminGuildId: snowflake('ADMIN_GUILD_ID'),
        devGuildId: snowflake('DEV_GUILD_ID'),
        commandSync: oneOf('COMMAND_SYNC', ['auto', 'force', 'off'], 'auto'),
        databasePath: str('DATABASE_PATH', './data/economy.db'),
        emojiFile: str('EMOJI_FILE', './emojis.json'),
        timeZone,
        currencySymbol,
        storeUrl: optionalUrl('STORE_URL'),
        upkeepInfoUrl: optionalUrl('UPKEEP_INFO_URL'),
        triviaSource: oneOf('TRIVIA_SOURCE', ['opentdb', 'local'], 'opentdb'),
        shardCount,
        presence: {
            status: oneOf('PRESENCE_STATUS', ['online', 'idle', 'dnd', 'invisible'], 'online'),
            text: presenceText,
        },
        interactionsMode,
        httpPort,
        publicKey: publicKey || null,
        logLevel: oneOf('LOG_LEVEL', ['debug', 'info', 'warn', 'error'], 'info'),
        logFormat: oneOf('LOG_FORMAT', ['pretty', 'json'], 'pretty'),
        validatePayloads: oneOf('VALIDATE_PAYLOADS', ['warn', 'strict', 'off'], 'warn'),
    };

    if (problems.length > 0) throw new ConfigError(problems);
    return Object.freeze(config);
}
