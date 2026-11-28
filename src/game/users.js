const PROFILE_CACHE_LIMIT = 50_000;

const UPDATABLE = new Set([
    'wallet', 'bank', 'bank_bonus', 'gems', 'fish_tokens', 'skin_fragments', 'level', 'xp', 'prestige', 'daily_streak',
    'daily_day', 'weekly_period', 'monthly_period', 'job_id', 'job_day', 'job_shifts_today', 'job_success_today',
    'job_hired_day', 'premium_until', 'premium_notified', 'godmode_until', 'title', 'lb_badge', 'username', 'display_name',
]);

/** Default values for a user that has never interacted (reads never create rows). */
export function defaultUser(id) {
    return {
        id,
        username: '',
        display_name: '',
        avatar: null,
        wallet: 0,
        bank: 0,
        bank_bonus: 0,
        inv_value: 0,
        net_worth: 0,
        gems: 0,
        fish_tokens: 0,
        skin_fragments: 0,
        level: 0,
        xp: 0,
        prestige: 0,
        daily_streak: 0,
        daily_day: -1,
        weekly_period: -1,
        monthly_period: -1,
        job_id: null,
        job_day: -1,
        job_shifts_today: 0,
        job_success_today: 0,
        job_hired_day: -1,
        premium_until: 0,
        premium_notified: 0,
        godmode_until: 0,
        title: null,
        lb_badge: null,
        created_at: 0,
        updated_at: 0,
    };
}

export class Users {
    constructor(game) {
        this.game = game;
        this.profiles = new Map();
    }

    get db() {
        return this.game.db;
    }

    /** Creates the user row if needed; refreshes the stored names when they changed. */
    ensure(id, profile) {
        const now = this.game.now();
        this.db.run('INSERT INTO users (id, created_at, updated_at) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING', id, now, now);
        if (profile) {
            const username = String(profile.username ?? '').slice(0, 64);
            const displayName = String(profile.displayName ?? profile.username ?? '').slice(0, 64);
            const avatar = typeof profile.avatar === 'string' ? profile.avatar.slice(0, 64) : null;
            const key = `${username}\u0000${displayName}\u0000${avatar}`;
            if (this.profiles.get(id) !== key) {
                this.db.run('UPDATE users SET username = ?, display_name = ?, avatar = ? WHERE id = ?', username, displayName, avatar, id);
                if (this.profiles.size >= PROFILE_CACHE_LIMIT) this.profiles.delete(this.profiles.keys().next().value);
                this.profiles.set(id, key);
            }
        }
    }

    /** Returns the stored row, or defaults for unknown users (without creating a row). */
    get(id) {
        return this.db.get('SELECT * FROM users WHERE id = ?', id) ?? defaultUser(id);
    }

    exists(id) {
        return Boolean(this.db.get('SELECT 1 AS x FROM users WHERE id = ?', id));
    }

    update(id, fields) {
        const keys = Object.keys(fields);
        if (!keys.length) return;
        for (const key of keys) if (!UPDATABLE.has(key)) throw new Error(`users.update: column "${key}" is not updatable`);
        this.ensure(id);
        const sets = keys.map((k) => `${k} = ?`).join(', ');
        this.db.run(`UPDATE users SET ${sets}, updated_at = ? WHERE id = ?`, ...keys.map((k) => fields[k]), this.game.now(), id);
    }

    displayName(id) {
        const row = this.db.get('SELECT display_name, username FROM users WHERE id = ?', id);
        return row?.display_name || row?.username || 'Unknown user';
    }
}
