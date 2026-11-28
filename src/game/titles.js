export class Titles {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    /** Unlocks a title. Returns true if it was new. */
    unlock(userId, title) {
        this.game.users.ensure(userId);
        return this.db.run('INSERT INTO titles (user_id, title, unlocked_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', userId, title, this.game.now()).changes === 1;
    }

    list(userId) {
        return this.db.all('SELECT title, unlocked_at FROM titles WHERE user_id = ? ORDER BY unlocked_at DESC, title', userId);
    }

    owns(userId, title) {
        return Boolean(this.db.get('SELECT 1 AS x FROM titles WHERE user_id = ? AND title = ?', userId, title));
    }

    equip(userId, title) {
        if (title !== null && !this.owns(userId, title)) return false;
        this.game.users.update(userId, { title });
        return true;
    }
}
