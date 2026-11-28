const DAY = 86_400_000;

/** Timed effects (consumables), premium and god mode. */
export class Effects {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    isPremium(user) {
        return user.premium_until === -1 || user.premium_until > this.game.now();
    }

    isGodMode(user) {
        return user.godmode_until === -1 || user.godmode_until > this.game.now();
    }

    has(userId, effect) {
        const row = this.db.get('SELECT expires_at FROM effects WHERE user_id = ? AND effect = ?', userId, effect);
        return Boolean(row && row.expires_at > this.game.now());
    }

    active(userId) {
        return this.db.all('SELECT effect, expires_at FROM effects WHERE user_id = ? AND expires_at > ? ORDER BY expires_at', userId, this.game.now());
    }

    /** Starts or extends an effect. Returns the new expiry. */
    apply(userId, effect, durationMs) {
        const now = this.game.now();
        const row = this.db.get('SELECT expires_at FROM effects WHERE user_id = ? AND effect = ?', userId, effect);
        const expires = Math.max(row?.expires_at ?? 0, now) + durationMs;
        this.db.run('INSERT INTO effects (user_id, effect, expires_at) VALUES (?, ?, ?) ON CONFLICT (user_id, effect) DO UPDATE SET expires_at = excluded.expires_at', userId, effect, expires);
        return expires;
    }

    /** Grants premium for `durationMs`, or permanently when `durationMs` is null. Extends active premium. */
    grantPremium(userId, durationMs) {
        return this.game.tx(() => {
            const user = this.game.users.get(userId);
            if (durationMs === null) {
                this.game.users.update(userId, { premium_until: -1, premium_notified: 0 });
                return -1;
            }
            if (user.premium_until === -1) return -1;
            const until = Math.max(user.premium_until, this.game.now()) + durationMs;
            this.game.users.update(userId, { premium_until: until, premium_notified: 0 });
            this.game.stats.inc(userId, 'premium_days', Math.max(1, Math.round(durationMs / DAY)));
            return until;
        });
    }

    revokePremium(userId) {
        this.game.users.update(userId, { premium_until: 0, premium_notified: 1 });
    }

    setGodMode(userId, durationMs) {
        const until = durationMs === null ? -1 : durationMs === 0 ? 0 : this.game.now() + durationMs;
        this.game.users.update(userId, { godmode_until: until });
        return until;
    }

    /** Users whose premium just expired and who were not told yet. */
    expiredPremium(limit = 50) {
        return this.db.all('SELECT id FROM users WHERE premium_until > 0 AND premium_until <= ? AND premium_notified = 0 LIMIT ?', this.game.now(), limit);
    }

    markPremiumNotified(userId) {
        this.db.run('UPDATE users SET premium_notified = 1 WHERE id = ?', userId);
    }

    purgeExpired() {
        return this.db.run('DELETE FROM effects WHERE expires_at <= ?', this.game.now()).changes;
    }
}
