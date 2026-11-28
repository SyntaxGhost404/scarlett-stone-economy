import { MAX_COINS, parseAmount } from './amount.js';
import { UserError } from '../errors.js';

const CURRENCY_COLUMNS = { gems: 'gems', fish_tokens: 'fish_tokens', skin_fragments: 'skin_fragments' };

const kinds = (...list) => `kind IN (${list.map((k) => `'${k}'`).join(', ')})`;

/** Currency-log filters. The SQL is static (never built from user input). */
export const LEDGER_FILTERS = {
    all: { label: 'All', sql: '1' },
    pocket: { label: 'Pocket', sql: 'wallet_delta <> 0' },
    bank: { label: 'Bank', sql: 'bank_delta <> 0' },
    items: { label: 'Items', sql: "items <> '[]'" },
    gems: { label: 'Gems', sql: "json_extract(currencies, '$.gems') IS NOT NULL" },
    fish_tokens: { label: 'Fish Tokens', sql: "json_extract(currencies, '$.fish_tokens') IS NOT NULL" },
    skin_fragments: { label: 'Skin Fragments', sql: "json_extract(currencies, '$.skin_fragments') IS NOT NULL" },
    xp: { label: 'XP', sql: "json_extract(details, '$.xp') IS NOT NULL" },
    titles: { label: 'Titles', sql: "json_extract(details, '$.title') IS NOT NULL" },
    boosts: { label: 'Boosts', sql: "json_extract(details, '$.effects') IS NOT NULL" },
    rewards: { label: 'Rewards', sql: kinds('daily', 'daily login reward', 'weekly', 'monthly', 'level up', 'achievement', 'prestige reward') },
    gambling: { label: 'Gambling', sql: kinds('slots', 'snake eyes', 'high-low') },
    adventure: { label: 'Adventure', sql: "kind LIKE 'adventure%'" },
    friends: { label: 'Friends', sql: kinds('shared coins', 'received coins', 'shared items', 'received items') },
    items_used: { label: 'Item Use', sql: "kind = 'item use'" },
    admin: { label: 'Admin', sql: "kind LIKE 'admin %'" },
};

/** Explains an unparseable or zero amount in plain words. */
export function amountError(parsed, noun = 'amount') {
    if (parsed.reason === 'too_large') return `That ${noun} is far too large.`;
    if (parsed.reason === 'zero') return `That ${noun} works out to nothing.`;
    return `That is not a valid ${noun}. Try something like \`25000\`, \`25k\`, \`1.5m\`, \`50%\`, \`half\` or \`all\`.`;
}

export class Economy {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    // ── Bank capacity ────────────────────────────────────────────────────────

    /** Bank space unlocked by levelling (arithmetic series over every level reached). */
    levelBankSpace(level, prestige) {
        const { perLevel, perLevelGrowth, perPrestigePerLevel } = this.game.catalog.settings.bank;
        if (level <= 0) return 0;
        const first = perLevel + prestige * perPrestigePerLevel;
        return Math.floor((level / 2) * (2 * first + (level - 1) * perLevelGrowth));
    }

    /** Bank space gained when reaching `level` (the series' n-th term). */
    levelBankGain(level, prestige) {
        const { perLevel, perLevelGrowth, perPrestigePerLevel } = this.game.catalog.settings.bank;
        return perLevel + prestige * perPrestigePerLevel + (level - 1) * perLevelGrowth;
    }

    bankCapacity(user) {
        const base = this.game.catalog.settings.bank.base;
        return Math.min(MAX_COINS, base + this.levelBankSpace(user.level, user.prestige) + user.bank_bonus);
    }

    // ── Ledger ───────────────────────────────────────────────────────────────

    /**
     * Records one currency-log entry. `details` holds context for the log view:
     * `{ context?: string[], item?: id, title?: string, xp?: number, bankSpace?: number, effects?: { label, durationMs }[] }`.
     */
    log(userId, { kind, wallet = 0, bank = 0, items = [], currencies = {}, counterparty = null, details = {} }) {
        const row = this.db.get('SELECT wallet, bank FROM users WHERE id = ?', userId) ?? { wallet: 0, bank: 0 };
        const clean = Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)));
        this.db.run(
            `INSERT INTO ledger (user_id, kind, wallet_delta, bank_delta, items, currencies, counterparty, wallet_after, bank_after, created_at, details)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            userId, kind, wallet, bank, JSON.stringify(items), JSON.stringify(currencies), counterparty, row.wallet, row.bank, this.game.now(), JSON.stringify(clean),
        );
    }

    /** Currency-log entries, newest first, optionally narrowed by one of LEDGER_FILTERS. */
    ledger(userId, { limit = 10, offset = 0, filter = 'all' } = {}) {
        const where = LEDGER_FILTERS[filter]?.sql ?? '1';
        return this.db.all(`SELECT * FROM ledger WHERE user_id = ? AND (${where}) ORDER BY id DESC LIMIT ? OFFSET ?`, userId, limit, offset);
    }

    ledgerCount(userId, { filter = 'all' } = {}) {
        const where = LEDGER_FILTERS[filter]?.sql ?? '1';
        return this.db.get(`SELECT COUNT(*) AS n FROM ledger WHERE user_id = ? AND (${where})`, userId).n;
    }

    // ── Wallet primitives (call inside a transaction) ────────────────────────

    /** Adds coins to the wallet, clamped at MAX_COINS. Returns the amount actually credited. */
    credit(userId, amount) {
        if (!(amount > 0)) return 0;
        this.game.users.ensure(userId);
        const before = this.db.get('SELECT wallet FROM users WHERE id = ?', userId).wallet;
        const credited = Math.min(Math.floor(amount), MAX_COINS - before);
        if (credited > 0) this.db.run('UPDATE users SET wallet = wallet + ?, updated_at = ? WHERE id = ?', credited, this.game.now(), userId);
        return Math.max(0, credited);
    }

    /** Removes coins if the wallet holds enough. Returns false (and changes nothing) otherwise. */
    debit(userId, amount) {
        if (!(amount > 0)) return true;
        const res = this.db.run('UPDATE users SET wallet = wallet - ?, updated_at = ? WHERE id = ? AND wallet >= ?', Math.floor(amount), this.game.now(), userId, Math.floor(amount));
        return res.changes === 1;
    }

    /** Removes up to `amount` coins (never below zero). Returns the amount removed. */
    debitUpTo(userId, amount) {
        const wallet = this.game.users.get(userId).wallet;
        const take = Math.min(wallet, Math.max(0, Math.floor(amount)));
        if (take > 0) this.debit(userId, take);
        return take;
    }

    addCurrency(userId, currency, delta) {
        const column = CURRENCY_COLUMNS[currency];
        if (!column) throw new Error(`Unknown currency ${currency}`);
        if (delta === 0) return 0;
        this.game.users.ensure(userId);
        if (delta > 0) {
            const before = this.db.get(`SELECT ${column} AS v FROM users WHERE id = ?`, userId).v;
            const add = Math.min(Math.floor(delta), MAX_COINS - before);
            if (add > 0) this.db.run(`UPDATE users SET ${column} = ${column} + ? WHERE id = ?`, add, userId);
            return add;
        }
        const res = this.db.run(`UPDATE users SET ${column} = ${column} - ? WHERE id = ? AND ${column} >= ?`, -delta, userId, -delta);
        return res.changes === 1 ? delta : 0;
    }

    balanceOf(userId, currency) {
        const user = this.game.users.get(userId);
        return currency === 'coins' ? user.wallet : user[CURRENCY_COLUMNS[currency]];
    }

    /** Spends coins or a secondary currency. Returns false when the balance is too low. */
    spend(userId, currency, amount) {
        if (currency === 'coins') return this.debit(userId, amount);
        return this.addCurrency(userId, currency, -amount) !== 0;
    }

    /**
     * Grants a bundle of rewards atomically and records one ledger entry.
     * @param {{ coins?: number, items?: {id: string, qty: number}[], gems?: number, fish_tokens?: number, skin_fragments?: number, title?: string }} rewards
     * @returns the rewards actually granted (coins can be clamped at the wallet cap).
     */
    grant(userId, rewards, { kind, counterparty = null, details = {} } = {}) {
        return this.game.tx(() => {
            this.game.users.ensure(userId);
            const granted = { coins: 0, items: [], gems: 0, fish_tokens: 0, skin_fragments: 0, title: null };
            if (rewards.coins) granted.coins = this.credit(userId, rewards.coins);
            for (const { id, qty } of rewards.items ?? []) {
                const added = this.game.inventory.add(userId, id, qty);
                if (added > 0) granted.items.push({ id, qty: added });
            }
            for (const currency of Object.keys(CURRENCY_COLUMNS)) {
                if (rewards[currency]) granted[currency] = this.addCurrency(userId, currency, rewards[currency]);
            }
            if (rewards.title && this.game.titles.unlock(userId, rewards.title)) granted.title = rewards.title;
            const currencies = Object.fromEntries(Object.keys(CURRENCY_COLUMNS).filter((c) => granted[c]).map((c) => [c, granted[c]]));
            if (kind && (granted.coins || granted.items.length || Object.keys(currencies).length || granted.title || details.title)) {
                this.log(userId, { kind, wallet: granted.coins, items: granted.items, currencies, counterparty, details: { ...details, title: granted.title ?? details.title } });
            }
            return granted;
        });
    }

    // ── Banking ──────────────────────────────────────────────────────────────

    deposit(userId, input) {
        return this.game.tx(() => {
            const user = this.game.users.get(userId);
            const capacity = this.bankCapacity(user);
            const free = Math.max(0, capacity - user.bank);
            if (user.wallet <= 0) throw new UserError('Your wallet is empty, there is nothing to deposit.', { title: 'Nothing to deposit' });
            if (free <= 0) throw new UserError(`Your bank is full (**${user.bank.toLocaleString('en-US')} / ${capacity.toLocaleString('en-US')}**). Level up or use a Bank Note to get more space.`, { title: 'Bank full' });

            const raw = String(input ?? '').trim().toLowerCase();
            const fill = raw === 'all' || raw === 'max' || raw === 'everything';
            const parsed = parseAmount(input, { available: user.wallet });
            if (!parsed.ok) throw new UserError(amountError(parsed));
            let amount = fill ? Math.min(user.wallet, free) : parsed.value;
            if (amount > user.wallet) throw new UserError(`You only have **${user.wallet.toLocaleString('en-US')}** coins in your wallet.`, { title: 'Not enough coins' });
            if (amount > free) throw new UserError(`You can only deposit **${free.toLocaleString('en-US')}** more coins before your bank is full.`, { title: 'Not enough bank space' });
            amount = Math.floor(amount);

            this.db.run('UPDATE users SET wallet = wallet - ?, bank = bank + ?, updated_at = ? WHERE id = ?', amount, amount, this.game.now(), userId);
            this.log(userId, { kind: 'deposit', wallet: -amount, bank: amount });
            const after = this.game.users.get(userId);
            return { amount, wallet: after.wallet, bank: after.bank, capacity };
        });
    }

    withdraw(userId, input) {
        return this.game.tx(() => {
            const user = this.game.users.get(userId);
            if (user.bank <= 0) throw new UserError('Your bank account is empty, there is nothing to withdraw.', { title: 'Nothing to withdraw' });
            const parsed = parseAmount(input, { available: user.bank });
            if (!parsed.ok) throw new UserError(amountError(parsed));
            const amount = parsed.value;
            if (amount > user.bank) throw new UserError(`You only have **${user.bank.toLocaleString('en-US')}** coins in your bank.`, { title: 'Not enough coins' });
            if (user.wallet + amount > MAX_COINS) throw new UserError('Your wallet cannot hold that many coins.');

            this.db.run('UPDATE users SET wallet = wallet + ?, bank = bank - ?, updated_at = ? WHERE id = ?', amount, amount, this.game.now(), userId);
            this.log(userId, { kind: 'withdraw', wallet: amount, bank: -amount });
            const after = this.game.users.get(userId);
            return { amount, wallet: after.wallet, bank: after.bank, capacity: this.bankCapacity(after) };
        });
    }

    // ── Net worth & ranking ──────────────────────────────────────────────────

    netWorth(userId) {
        const user = this.game.users.get(userId);
        const market = 0; // No player marketplace yet: listed items would be valued here.
        return { coins: user.wallet + user.bank, inventory: user.inv_value, market, total: user.net_worth + market };
    }

    /** 1-based global rank by net worth (O(log n) thanks to the net_worth index). */
    rank(userId) {
        const user = this.game.users.get(userId);
        if (user.net_worth <= 0) return this.db.get('SELECT COUNT(*) AS n FROM users WHERE net_worth > 0').n + 1;
        return this.db.get('SELECT COUNT(*) AS n FROM users WHERE net_worth > ?', user.net_worth).n + 1;
    }

    leaderboard(kind, { limit = 10, offset = 0 } = {}) {
        const orders = {
            net_worth: { sql: 'net_worth DESC', where: 'net_worth > 0', value: 'net_worth' },
            wallet: { sql: 'wallet DESC', where: 'wallet > 0', value: 'wallet' },
            level: { sql: 'prestige DESC, level DESC, xp DESC', where: 'level > 0 OR prestige > 0', value: 'level' },
            streak: { sql: 'daily_streak DESC', where: 'daily_streak > 0', value: 'daily_streak' },
        };
        const o = orders[kind] ?? orders.net_worth;
        const rows = this.db.all(`SELECT id, username, display_name, lb_badge, prestige, level, ${o.value} AS value FROM users WHERE ${o.where} ORDER BY ${o.sql}, id LIMIT ? OFFSET ?`, limit, offset);
        const total = this.db.get(`SELECT COUNT(*) AS n FROM users WHERE ${o.where}`).n;
        return { rows, total };
    }

    leaderboardPosition(kind, userId) {
        const user = this.game.users.get(userId);
        if (kind === 'wallet') return user.wallet > 0 ? this.db.get('SELECT COUNT(*) AS n FROM users WHERE wallet > ?', user.wallet).n + 1 : null;
        if (kind === 'streak') return user.daily_streak > 0 ? this.db.get('SELECT COUNT(*) AS n FROM users WHERE daily_streak > ?', user.daily_streak).n + 1 : null;
        if (kind === 'level') {
            if (user.level <= 0 && user.prestige <= 0) return null;
            return this.db.get(
                'SELECT COUNT(*) AS n FROM users WHERE prestige > ? OR (prestige = ? AND (level > ? OR (level = ? AND xp > ?)))',
                user.prestige, user.prestige, user.level, user.level, user.xp,
            ).n + 1;
        }
        return user.net_worth > 0 ? this.rank(userId) : null;
    }

    /** Re-syncs item values from the catalog and recomputes every user's inventory value (only when values changed). */
    syncItemValues() {
        const key = 'catalog:item_values_hash';
        const kv = this.game.kv;
        if (kv.get(key) === this.game.catalog.valuesHash) return false;
        this.game.tx(() => {
            this.db.run('DELETE FROM item_values');
            for (const item of this.game.catalog.items) this.db.run('INSERT INTO item_values (item_id, value) VALUES (?, ?)', item.id, item.value);
            this.db.run(`UPDATE users SET inv_value = COALESCE((
                SELECT SUM(i.quantity * v.value) FROM inventory i JOIN item_values v ON v.item_id = i.item_id WHERE i.user_id = users.id
            ), 0)`);
            kv.set(key, this.game.catalog.valuesHash);
        });
        return true;
    }
}
