// Versioned, forward-only schema migrations. The applied version lives in PRAGMA user_version.
// Never edit a migration that has shipped — append a new one instead.

export const migrations = [
    // v1 — initial schema
    `
    CREATE TABLE users (
        id               TEXT PRIMARY KEY,
        username         TEXT NOT NULL DEFAULT '',
        display_name     TEXT NOT NULL DEFAULT '',
        avatar           TEXT,
        wallet           INTEGER NOT NULL DEFAULT 0 CHECK (wallet >= 0),
        bank             INTEGER NOT NULL DEFAULT 0 CHECK (bank >= 0),
        bank_bonus       INTEGER NOT NULL DEFAULT 0 CHECK (bank_bonus >= 0),
        inv_value        INTEGER NOT NULL DEFAULT 0,
        net_worth        INTEGER GENERATED ALWAYS AS (wallet + bank + inv_value) STORED,
        gems             INTEGER NOT NULL DEFAULT 0 CHECK (gems >= 0),
        fish_tokens      INTEGER NOT NULL DEFAULT 0 CHECK (fish_tokens >= 0),
        skin_fragments   INTEGER NOT NULL DEFAULT 0 CHECK (skin_fragments >= 0),
        level            INTEGER NOT NULL DEFAULT 0 CHECK (level >= 0),
        xp               INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
        prestige         INTEGER NOT NULL DEFAULT 0 CHECK (prestige >= 0),
        daily_streak     INTEGER NOT NULL DEFAULT 0,
        daily_day        INTEGER NOT NULL DEFAULT -1,
        weekly_period    INTEGER NOT NULL DEFAULT -1,
        monthly_period   INTEGER NOT NULL DEFAULT -1,
        job_id           TEXT,
        job_day          INTEGER NOT NULL DEFAULT -1,
        job_shifts_today INTEGER NOT NULL DEFAULT 0,
        job_success_today INTEGER NOT NULL DEFAULT 0,
        job_hired_day    INTEGER NOT NULL DEFAULT -1,
        premium_until    INTEGER NOT NULL DEFAULT 0,
        premium_notified INTEGER NOT NULL DEFAULT 0,
        godmode_until    INTEGER NOT NULL DEFAULT 0,
        title            TEXT,
        lb_badge         TEXT,
        created_at       INTEGER NOT NULL,
        updated_at       INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX users_net_worth ON users (net_worth DESC);
    CREATE INDEX users_wallet ON users (wallet DESC);
    CREATE INDEX users_progress ON users (prestige DESC, level DESC, xp DESC);
    CREATE INDEX users_streak ON users (daily_streak DESC);
    CREATE INDEX users_premium ON users (premium_until) WHERE premium_until > 0;

    CREATE TABLE item_values (
        item_id TEXT PRIMARY KEY,
        value   INTEGER NOT NULL CHECK (value >= 0)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE inventory (
        user_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        item_id  TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        PRIMARY KEY (user_id, item_id)
    ) STRICT, WITHOUT ROWID;

    -- Keep users.inv_value (and therefore net_worth) exact on every inventory change.
    CREATE TRIGGER inventory_after_insert AFTER INSERT ON inventory BEGIN
        UPDATE users SET inv_value = inv_value + NEW.quantity * COALESCE((SELECT value FROM item_values WHERE item_id = NEW.item_id), 0)
        WHERE id = NEW.user_id;
    END;
    CREATE TRIGGER inventory_after_update AFTER UPDATE OF quantity ON inventory BEGIN
        UPDATE users SET inv_value = inv_value + (NEW.quantity - OLD.quantity) * COALESCE((SELECT value FROM item_values WHERE item_id = NEW.item_id), 0)
        WHERE id = NEW.user_id;
    END;
    CREATE TRIGGER inventory_after_delete AFTER DELETE ON inventory BEGIN
        UPDATE users SET inv_value = inv_value - OLD.quantity * COALESCE((SELECT value FROM item_values WHERE item_id = OLD.item_id), 0)
        WHERE id = OLD.user_id;
    END;

    CREATE TABLE stats (
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        key     TEXT NOT NULL,
        value   INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, key)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE ledger (
        id           INTEGER PRIMARY KEY,
        user_id      TEXT NOT NULL,
        kind         TEXT NOT NULL,
        wallet_delta INTEGER NOT NULL DEFAULT 0,
        bank_delta   INTEGER NOT NULL DEFAULT 0,
        items        TEXT NOT NULL DEFAULT '[]',
        currencies   TEXT NOT NULL DEFAULT '{}',
        counterparty TEXT,
        wallet_after INTEGER NOT NULL,
        bank_after   INTEGER NOT NULL,
        created_at   INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX ledger_user ON ledger (user_id, id DESC);
    CREATE INDEX ledger_pair ON ledger (user_id, counterparty) WHERE counterparty IS NOT NULL;

    CREATE TABLE cooldowns (
        user_id    TEXT NOT NULL,
        key        TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, key)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX cooldowns_expiry ON cooldowns (expires_at);

    CREATE TABLE sessions (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL,
        kind       TEXT NOT NULL,
        data       TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX sessions_user ON sessions (user_id, kind);
    CREATE INDEX sessions_expiry ON sessions (expires_at);

    CREATE TABLE achievements (
        user_id        TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        achievement_id TEXT NOT NULL,
        completed_at   INTEGER NOT NULL,
        PRIMARY KEY (user_id, achievement_id)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE badges (
        user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        badge_id  TEXT NOT NULL,
        tier      INTEGER NOT NULL CHECK (tier IN (1, 2)),
        position  INTEGER NOT NULL DEFAULT 0,
        hidden    INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
        earned_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, badge_id)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE titles (
        user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        title       TEXT NOT NULL,
        unlocked_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, title)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE friends (
        user_a TEXT NOT NULL,
        user_b TEXT NOT NULL,
        since  INTEGER NOT NULL,
        PRIMARY KEY (user_a, user_b),
        CHECK (user_a < user_b)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX friends_b ON friends (user_b);

    CREATE TABLE job_progress (
        user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        job_id     TEXT NOT NULL,
        shifts     INTEGER NOT NULL DEFAULT 0,
        promotions INTEGER NOT NULL DEFAULT 0,
        star       INTEGER NOT NULL DEFAULT 0 CHECK (star IN (0, 1)),
        PRIMARY KEY (user_id, job_id)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE command_usage (
        user_id TEXT NOT NULL,
        command TEXT NOT NULL,
        count   INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, command)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE effects (
        user_id    TEXT NOT NULL,
        effect     TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, effect)
    ) STRICT, WITHOUT ROWID;

    CREATE TABLE daily_choices (
        user_id TEXT PRIMARY KEY,
        day     INTEGER NOT NULL,
        options TEXT NOT NULL,
        chosen  INTEGER
    ) STRICT;

    CREATE TABLE kv (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
    ) STRICT, WITHOUT ROWID;
    `,

    // v2 — context for the currency log: who/what an entry was about, effects, titles and XP it granted
    `
    ALTER TABLE ledger ADD COLUMN details TEXT NOT NULL DEFAULT '{}';
    `,
];
