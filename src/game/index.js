import { createKV } from '../db/database.js';
import { createRng } from './rng.js';
import { localDateString } from './time.js';
import { Users } from './users.js';
import { Economy } from './economy.js';
import { Inventory } from './inventory.js';
import { Stats } from './stats.js';
import { Cooldowns } from './cooldowns.js';
import { Sessions } from './sessions.js';
import { Effects } from './effects.js';
import { Titles } from './titles.js';
import { Progression } from './progression.js';
import { Multipliers } from './multipliers.js';
import { Rewards } from './rewards.js';
import { Items, Shop, Crafting } from './items.js';
import { Jobs } from './jobs.js';
import { Friends } from './friends.js';
import { Gambling } from './gambling.js';
import { Income } from './income.js';
import { Adventures } from './adventure.js';

/**
 * The game domain: pure business logic on top of SQLite, with no Discord knowledge.
 * Clock and RNG are injectable so behaviour is fully deterministic under test.
 */
export class Game {
    /**
     * @param {{ db: ReturnType<import('../db/database.js').openDatabase>, catalog: object, config: { timeZone: string },
     *           rng?: ReturnType<typeof createRng>, now?: () => number }} options
     */
    constructor({ db, catalog, config, rng = createRng(), now = () => Date.now() }) {
        this.db = db;
        this.catalog = catalog;
        this.config = config;
        this.rng = rng;
        this.now = now;
        this.kv = createKV(db);

        this.users = new Users(this);
        this.economy = new Economy(this);
        this.inventory = new Inventory(this);
        this.stats = new Stats(this);
        this.cooldowns = new Cooldowns(this);
        this.sessions = new Sessions(this);
        this.effects = new Effects(this);
        this.titles = new Titles(this);
        this.progression = new Progression(this);
        this.multipliers = new Multipliers(this);
        this.rewards = new Rewards(this);
        this.items = new Items(this);
        this.shop = new Shop(this);
        this.crafting = new Crafting(this);
        this.jobs = new Jobs(this);
        this.friends = new Friends(this);
        this.gambling = new Gambling(this);
        this.income = new Income(this);
        this.adventures = new Adventures(this);

        this.economy.syncItemValues();
    }

    tx(fn) {
        return this.db.tx(fn);
    }

    /** Book-keeping for every slash command: usage counters and one-day event stats. */
    recordCommand(userId, command, profile) {
        this.tx(() => {
            this.users.ensure(userId, profile);
            this.stats.inc(userId, 'commands_run');
            this.db.run('INSERT INTO command_usage (user_id, command, count) VALUES (?, ?, 1) ON CONFLICT (user_id, command) DO UPDATE SET count = count + 1', userId, command);
            const today = localDateString(this.now(), this.config.timeZone);
            for (const event of this.catalog.settings.events) if (event.date === today) this.stats.max(userId, event.stat, 1);
        });
    }

    favoriteCommand(userId) {
        return this.db.get('SELECT command, count FROM command_usage WHERE user_id = ? ORDER BY count DESC, command LIMIT 1', userId) ?? null;
    }

    /** Periodic maintenance (expired rows, ledger trimming). Safe to run at any interval. */
    maintenance() {
        return this.tx(() => {
            const adventures = this.adventures.finalizeExpired();
            const sessions = this.sessions.purgeExpired(['adventure']);
            const cooldowns = this.cooldowns.purgeExpired();
            const effects = this.effects.purgeExpired();
            const keep = this.catalog.settings.ledger.keepPerUser;
            const heavy = this.db.all('SELECT user_id FROM ledger GROUP BY user_id HAVING COUNT(*) > ?', keep);
            let trimmed = 0;
            for (const { user_id: userId } of heavy) {
                const cutoff = this.db.get('SELECT id FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?', userId, keep - 1);
                if (cutoff) trimmed += this.db.run('DELETE FROM ledger WHERE user_id = ? AND id < ?', userId, cutoff.id).changes;
            }
            return { adventures, sessions, cooldowns, effects, trimmed };
        });
    }
}
