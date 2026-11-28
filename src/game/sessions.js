/**
 * Short-lived game state (search choices, trivia answers, minigames, adventures) stored in SQLite.
 * Session ids go into custom_ids; the secret parts (answers, outcomes) never leave the server.
 */
export class Sessions {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    /** Creates a session. With `replace`, older sessions of the same kind for the user are discarded. */
    create(userId, kind, data, ttlMs, { replace = true } = {}) {
        const id = this.game.rng.id();
        const now = this.game.now();
        this.game.tx(() => {
            if (replace) this.db.run('DELETE FROM sessions WHERE user_id = ? AND kind = ?', userId, kind);
            this.db.run('INSERT INTO sessions (id, user_id, kind, data, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', id, userId, kind, JSON.stringify(data), now, now + ttlMs);
        });
        return id;
    }

    hydrate(row) {
        if (!row) return null;
        return { id: row.id, userId: row.user_id, kind: row.kind, data: JSON.parse(row.data), createdAt: row.created_at, expiresAt: row.expires_at };
    }

    /** Returns the live session (owned by `userId`, of `kind`) or null if missing/expired/foreign. */
    get(id, userId, kind) {
        const row = this.db.get('SELECT * FROM sessions WHERE id = ?', id);
        if (!row || row.user_id !== userId || row.kind !== kind || row.expires_at <= this.game.now()) return null;
        return this.hydrate(row);
    }

    /** Atomically removes and returns the session: a second click can never consume it twice. */
    consume(id, userId, kind) {
        const row = this.db.get('DELETE FROM sessions WHERE id = ? AND user_id = ? AND kind = ? RETURNING *', id, userId, kind);
        if (!row || row.expires_at <= this.game.now()) return null;
        return this.hydrate(row);
    }

    /**
     * Removes and returns the session even if it already expired. Used by timeout handlers: if the user answered in
     * time the row is gone (returns null), otherwise the timeout path wins exactly once.
     */
    take(id, userId, kind) {
        return this.hydrate(this.db.get('DELETE FROM sessions WHERE id = ? AND user_id = ? AND kind = ? RETURNING *', id, userId, kind));
    }

    /**
     * Compare-and-swap update: succeeds only if the stored `data.version` still equals `expectedVersion`.
     * Prevents two concurrent clicks from both advancing a multi-step game.
     */
    advance(session, nextData, ttlMs) {
        const next = { ...nextData, version: (session.data.version ?? 0) + 1 };
        const expires = ttlMs ? this.game.now() + ttlMs : session.expiresAt;
        const res = this.db.run(
            "UPDATE sessions SET data = ?, expires_at = ? WHERE id = ? AND COALESCE(json_extract(data, '$.version'), 0) = ?",
            JSON.stringify(next), expires, session.id, session.data.version ?? 0,
        );
        return res.changes === 1 ? { ...session, data: next, expiresAt: expires } : null;
    }

    latest(userId, kind) {
        return this.hydrate(this.db.get('SELECT * FROM sessions WHERE user_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1', userId, kind));
    }

    expired(kind) {
        return this.db.all('SELECT * FROM sessions WHERE kind = ? AND expires_at <= ?', kind, this.game.now()).map((r) => this.hydrate(r));
    }

    delete(id) {
        this.db.run('DELETE FROM sessions WHERE id = ?', id);
    }

    /** Removes expired sessions except kinds that need cleanup logic first (e.g. adventures return gear). */
    purgeExpired(exceptKinds = []) {
        const placeholders = exceptKinds.map(() => '?').join(', ');
        const sql = exceptKinds.length
            ? `DELETE FROM sessions WHERE expires_at <= ? AND kind NOT IN (${placeholders})`
            : 'DELETE FROM sessions WHERE expires_at <= ?';
        return this.db.run(sql, this.game.now(), ...exceptKinds).changes;
    }
}
