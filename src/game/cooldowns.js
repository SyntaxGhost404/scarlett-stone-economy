/** Persistent per-user cooldowns (they survive restarts, unlike in-memory maps). */
export class Cooldowns {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    /** Effective cooldown in ms for `key`, honouring premium and the Energy Drink effect. */
    durationFor(userId, key, seconds) {
        const pair = this.game.catalog.settings.cooldowns[key];
        const user = this.game.users.get(userId);
        let ms = (seconds ?? (this.game.effects.isPremium(user) ? pair[1] : pair[0])) * 1000;
        if (this.game.effects.has(userId, 'energized')) ms *= this.game.catalog.settings.effects.energizedCooldownFactor;
        return Math.round(ms);
    }

    defaults(key) {
        const [d, p] = this.game.catalog.settings.cooldowns[key];
        return { defaultMs: d * 1000, premiumMs: p * 1000 };
    }

    readyAt(userId, key) {
        const row = this.db.get('SELECT expires_at FROM cooldowns WHERE user_id = ? AND key = ?', userId, key);
        return row && row.expires_at > this.game.now() ? row.expires_at : 0;
    }

    set(userId, key, ms) {
        const expires = this.game.now() + ms;
        this.db.run('INSERT INTO cooldowns (user_id, key, expires_at) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET expires_at = excluded.expires_at', userId, key, expires);
        return expires;
    }

    clear(userId, key) {
        this.db.run('DELETE FROM cooldowns WHERE user_id = ? AND key = ?', userId, key);
    }

    /**
     * Atomically checks and starts a cooldown. God mode bypasses cooldowns entirely.
     * @returns {{ ok: true, readyAt: number } | { ok: false, readyAt: number }}
     */
    tryUse(userId, key, seconds) {
        return this.game.tx(() => {
            const user = this.game.users.get(userId);
            if (this.game.effects.isGodMode(user)) return { ok: true, readyAt: this.game.now() };
            const ready = this.readyAt(userId, key);
            if (ready) return { ok: false, readyAt: ready };
            return { ok: true, readyAt: this.set(userId, key, this.durationFor(userId, key, seconds)) };
        });
    }

    active(userId) {
        return this.db.all('SELECT key, expires_at FROM cooldowns WHERE user_id = ? AND expires_at > ? ORDER BY expires_at', userId, this.game.now());
    }

    purgeExpired() {
        return this.db.run('DELETE FROM cooldowns WHERE expires_at <= ?', this.game.now()).changes;
    }
}
