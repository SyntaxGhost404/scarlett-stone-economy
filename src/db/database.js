import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrations } from './migrations.js';
import { silentLogger } from '../logger.js';

/**
 * Opens (and migrates) the SQLite database.
 * better-sqlite3 is synchronous: a transaction runs start-to-finish without any other JavaScript interleaving,
 * which is what makes every economy operation atomic and race-free.
 */
export function openDatabase(file, { logger = silentLogger } = {}) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    const db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    migrate(db, logger);
    return wrap(db);
}

export function migrate(db, logger = silentLogger) {
    const current = db.pragma('user_version', { simple: true });
    if (current > migrations.length) {
        throw new Error(`Database schema v${current} is newer than this build supports (v${migrations.length}). Refusing to start.`);
    }
    for (let version = current; version < migrations.length; version++) {
        db.transaction(() => {
            db.exec(migrations[version]);
            db.pragma(`user_version = ${version + 1}`);
        })();
        logger.info(`Applied database migration v${version + 1}`);
    }
}

/** Adds a prepared-statement cache and small helpers on top of the raw handle. */
function wrap(db) {
    const cache = new Map();
    const prepare = (sql) => {
        let stmt = cache.get(sql);
        if (!stmt) {
            stmt = db.prepare(sql);
            cache.set(sql, stmt);
        }
        return stmt;
    };
    return {
        raw: db,
        get: (sql, ...params) => prepare(sql).get(...params),
        all: (sql, ...params) => prepare(sql).all(...params),
        run: (sql, ...params) => prepare(sql).run(...params),
        exec: (sql) => db.exec(sql),
        /** Runs `fn` inside a transaction (nested calls become savepoints). */
        tx: (fn) => db.transaction(fn)(),
        close: () => db.close(),
    };
}

/** Tiny key-value store on top of the `kv` table. */
export function createKV(db) {
    return {
        get: (key) => db.get('SELECT value FROM kv WHERE key = ?', key)?.value ?? null,
        set: (key, value) => db.run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, String(value)),
    };
}
