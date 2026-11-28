import fs from 'node:fs';

// Emoji resolution order for a given emoji *name* (e.g. "Coin"):
//   1. emojis.json override (lets you paste <:Name:id> markup from your own server)
//   2. an application-owned emoji with that name (uploaded in the Developer Portal → Emojis)
//   3. the Unicode fallback passed by the caller
// Application emojis need no USE_EXTERNAL_EMOJIS permission and work in every context.

const MARKUP = /^<(a)?:([\w~]{2,32}):(\d{17,21})>$/;

export function parseEmojiMarkup(value) {
    if (typeof value !== 'string' || !value) return null;
    const match = MARKUP.exec(value.trim());
    if (match) return { id: match[3], name: match[2], animated: Boolean(match[1]) };
    return { id: null, name: value.trim(), animated: false };
}

export function toMarkup(emoji) {
    if (!emoji) return '';
    return emoji.id ? `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>` : emoji.name;
}

/** Partial emoji object for buttons / select options. */
export function toPartial(emoji) {
    if (!emoji) return undefined;
    return emoji.id ? { id: emoji.id, name: emoji.name, animated: emoji.animated || undefined } : { name: emoji.name };
}

/** Pieces of the 5-segment progress bar (position 1/2/3 × state). "B" suffix = alternate colour. */
export const PROGRESS_PIECES = {
    normal: ['PB1E', 'PB1HF', 'PB1F', 'PB1C', 'PB2E', 'PB2HF', 'PB2F', 'PB2C', 'PB3E', 'PB3HF', 'PB3F'],
    alt: ['PB1HFB', 'PB1FB', 'PB1CB', 'PB2HFB', 'PB2FB', 'PB2CB', 'PB3HFB', 'PB3FB'],
};

const BAR_FALLBACK = {
    normal: { E: '⬛', HF: '🟨', F: '🟩', C: '🟩' },
    alt: { E: '⬛', HF: '🟨', F: '🟦', C: '🟦' },
};

/** Named UI emojis with their Unicode fallbacks. Names match the emoji names used in the design spec. */
export const UI = {
    coin: ['Coin', '🪙'],
    bank: ['Bank', '🏦'],
    skinFragments: ['SkinFragments', '🧩'],
    fishToken: ['FishToken', '🎫'],
    gems: ['GemsAnimated', '💎'],
    backpack: ['Backpack', '🎒'],
    market: ['MarketThumbnail', '🏪'],
    netWorth: ['BankrobIcon', '💰'],
    refresh: ['Refresh', '🔄'],
    reply: ['Reply', '└'],
    replyCont: ['ReplyCont', '├'],
    check: ['CY', '✅'],
    cross: ['CX', '❌'],
    xp: ['XP', '✨'],
    level: ['Level', '⭐'],
    prestige: ['Prestige', '🏵️'],
    star: ['WorkStar', '⭐'],
    trophy: ['Trophy', '🏆'],
    lock: ['Locked', '🔒'],
    dice: ['AnimatedDice', '🎲'],
    timer: ['Timer', '⏰'],
    gift: ['Gift', '🎁'],
    warning: ['Warning', '⚠️'],
    blank: ['EmptySpace', '⬛'],
    payline: ['DoubleArrowRight', '▶️'],
};

export class EmojiRegistry {
    constructor() {
        this.app = new Map();
        this.appLower = new Map();
        this.overrides = new Map();
        this.requested = new Map();
        this.barMode = { normal: 'fallback', alt: 'fallback' };
    }

    /**
     * @param {Array<{id: string, name: string, animated?: boolean}>} appEmojis
     * @param {Record<string, string>} overrides name → markup
     */
    load(appEmojis = [], overrides = {}) {
        this.app.clear();
        this.appLower.clear();
        this.overrides.clear();
        for (const e of appEmojis) {
            if (!e?.id || !e?.name) continue;
            const entry = { id: e.id, name: e.name, animated: Boolean(e.animated) };
            this.app.set(e.name, entry);
            this.appLower.set(e.name.toLowerCase(), entry);
        }
        for (const [name, markup] of Object.entries(overrides)) {
            const parsed = parseEmojiMarkup(markup);
            if (parsed) this.overrides.set(name, parsed);
        }
        const complete = (names) => names.every((n) => this.lookup(n));
        this.barMode.normal = complete(PROGRESS_PIECES.normal) ? 'custom' : 'fallback';
        this.barMode.alt = this.barMode.normal === 'custom' && complete(PROGRESS_PIECES.alt) ? 'custom' : this.barMode.normal === 'custom' ? 'normal' : 'fallback';
        return this;
    }

    /** Loads `emojis.json`-style overrides from disk if the file exists. */
    static readOverrides(file) {
        if (!file || !fs.existsSync(file)) return {};
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${file} must contain a JSON object of { "EmojiName": "<:EmojiName:id>" }`);
        return data;
    }

    lookup(name) {
        return this.overrides.get(name) ?? this.app.get(name) ?? this.appLower.get(name.toLowerCase()) ?? null;
    }

    /** Resolves a named emoji (with Unicode fallback) to an emoji object. */
    resolve(name, fallback) {
        if (name) {
            if (!this.requested.has(name)) this.requested.set(name, fallback);
            const found = this.lookup(name);
            if (found) return found;
        }
        return fallback ? { id: null, name: fallback, animated: false } : null;
    }

    /** Markup for message text. */
    markup(name, fallback) {
        return toMarkup(this.resolve(name, fallback));
    }

    /** Partial emoji for components. */
    partial(name, fallback) {
        return toPartial(this.resolve(name, fallback));
    }

    ui(key) {
        const [name, fallback] = UI[key];
        return this.markup(name, fallback);
    }

    uiPartial(key) {
        const [name, fallback] = UI[key];
        return this.partial(name, fallback);
    }

    /** Emoji for catalog entries (items, badges) that carry `emojiName` + Unicode `emoji`. */
    of(entry) {
        return this.markup(entry.emojiName, entry.emoji);
    }

    partialOf(entry) {
        return this.partial(entry.emojiName, entry.emoji);
    }

    /** Progress bar piece, e.g. piece(1, 'HF', true). */
    barPiece(position, state, alt = false) {
        const variant = alt ? this.barMode.alt : this.barMode.normal;
        if (variant === 'fallback') return BAR_FALLBACK[alt ? 'alt' : 'normal'][state];
        const useAlt = alt && variant === 'custom' && state !== 'E';
        return toMarkup(this.lookup(`PB${position}${state}${useAlt ? 'B' : ''}`));
    }

    /** Names that were requested but are not available as custom emojis (for the setup script). */
    missing() {
        const names = new Set([...this.requested.keys(), ...PROGRESS_PIECES.normal, ...PROGRESS_PIECES.alt]);
        return [...names].filter((n) => !this.lookup(n)).sort();
    }
}

/** Process-wide registry, populated at startup from the application's emojis. */
export const emojis = new EmojiRegistry();
