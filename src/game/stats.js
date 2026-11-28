const MAX_STAT = Number.MAX_SAFE_INTEGER;

/** Counter statistics (stored) plus a few derived ones computed on demand. */
export class Stats {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    assertKnown(key) {
        if (!this.game.catalog.knownStats.has(key)) throw new Error(`Unknown stat "${key}"`);
    }

    inc(userId, key, by = 1) {
        this.assertKnown(key);
        const amount = Math.floor(by);
        if (!(amount > 0)) return;
        this.game.users.ensure(userId);
        this.db.run(
            `INSERT INTO stats (user_id, key, value) VALUES (?, ?, MIN(?, ${MAX_STAT}))
             ON CONFLICT (user_id, key) DO UPDATE SET value = MIN(value + excluded.value, ${MAX_STAT})`,
            userId, key, amount,
        );
    }

    /** Raises a "best ever" stat to `value` if it is higher. */
    max(userId, key, value) {
        this.assertKnown(key);
        this.game.users.ensure(userId);
        this.db.run(
            'INSERT INTO stats (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = MAX(value, excluded.value)',
            userId, key, Math.floor(value),
        );
    }

    set(userId, key, value) {
        this.assertKnown(key);
        this.game.users.ensure(userId);
        this.db.run('INSERT INTO stats (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value', userId, key, Math.floor(value));
    }

    counters(userId) {
        const out = {};
        for (const row of this.db.all('SELECT key, value FROM stats WHERE user_id = ?', userId)) out[row.key] = row.value;
        return out;
    }

    get(userId, key) {
        return this.snapshot(userId)[key] ?? 0;
    }

    /** Every stat (stored + derived) for a user in one pass. */
    snapshot(userId) {
        const game = this.game;
        const user = game.users.get(userId);
        const out = this.counters(userId);
        out.level = user.level;
        out.prestige = user.prestige;
        out.daily_streak = user.daily_streak;
        out.net_worth = user.net_worth;
        out.badges_unlocked = this.db.get('SELECT COUNT(*) AS n FROM badges WHERE user_id = ?', userId).n;
        out.collectables_owned = game.inventory.distinctOwned(userId, game.catalog.collectables.map((i) => i.id));
        out.friends_count = this.db.get('SELECT COUNT(*) AS n FROM friends WHERE user_a = ? OR user_b = ?', userId, userId).n;
        const jobs = this.db.get('SELECT COALESCE(SUM(star), 0) AS stars, COALESCE(MAX(promotions), 0) AS best FROM job_progress WHERE user_id = ?', userId);
        out.work_stars = jobs.stars;
        out.best_job_promotions = jobs.best;
        const completed = this.db.get('SELECT COUNT(*) AS n FROM achievements WHERE user_id = ?', userId).n;
        const nonUpkeep = game.catalog.badges.filter((b) => !b.upkeep).map((b) => b.id);
        const goldBadges = nonUpkeep.length
            ? this.db.get(`SELECT COUNT(*) AS n FROM badges WHERE user_id = ? AND badge_id IN (${nonUpkeep.map(() => '?').join(', ')})`, userId, ...nonUpkeep).n
            : 0;
        out.completion_count = completed + goldBadges;
        return out;
    }
}
