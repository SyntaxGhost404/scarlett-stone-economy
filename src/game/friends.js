import { MAX_COINS, parseAmount } from './amount.js';
import { amountError } from './economy.js';
import { UserError } from '../errors.js';

const REQUEST_TTL_MS = 5 * 60_000;

const pair = (a, b) => (a < b ? [a, b] : [b, a]);

export class Friends {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    get settings() {
        return this.game.catalog.settings.friends;
    }

    areFriends(a, b) {
        const [x, y] = pair(a, b);
        return Boolean(this.db.get('SELECT 1 AS f FROM friends WHERE user_a = ? AND user_b = ?', x, y));
    }

    count(userId) {
        return this.db.get('SELECT COUNT(*) AS n FROM friends WHERE user_a = ? OR user_b = ?', userId, userId).n;
    }

    list(userId) {
        return this.db
            .all('SELECT user_a, user_b, since FROM friends WHERE user_a = ? OR user_b = ? ORDER BY since', userId, userId)
            .map((r) => {
                const id = r.user_a === userId ? r.user_b : r.user_a;
                return { id, since: r.since, name: this.game.users.displayName(id) };
            });
    }

    since(a, b) {
        const [x, y] = pair(a, b);
        return this.db.get('SELECT since FROM friends WHERE user_a = ? AND user_b = ?', x, y)?.since ?? null;
    }

    validateRequest(fromId, toId) {
        if (fromId === toId) throw new UserError('You can\'t befriend yourself, no matter how nice you are.');
        if (this.areFriends(fromId, toId)) throw new UserError('You are already friends!');
        if (this.count(fromId) >= this.settings.max) throw new UserError(`You already have the maximum of **${this.settings.max}** friends.`, { title: 'Friend list full' });
        if (this.count(toId) >= this.settings.max) throw new UserError('Their friend list is full.', { title: 'Friend list full' });
        const ready = this.game.cooldowns.readyAt(fromId, `friend_${toId}`);
        if (ready) throw new UserError(`You removed this friend recently. You can add them again <t:${Math.floor(ready / 1000)}:R>.`, { title: 'Too soon' });
    }

    /** Creates a pending request (the target must accept it). */
    request(fromId, toId) {
        return this.game.tx(() => {
            this.validateRequest(fromId, toId);
            return this.game.sessions.create(fromId, 'friend_request', { from: fromId, to: toId }, REQUEST_TTL_MS, { replace: false });
        });
    }

    /** Resolves a pending request. Only the target can accept or decline; the requester can cancel. */
    respond(sessionId, actorId, accept) {
        return this.game.tx(() => {
            const row = this.db.get("SELECT * FROM sessions WHERE id = ? AND kind = 'friend_request'", sessionId);
            if (!row || row.expires_at <= this.game.now()) return { status: 'expired' };
            const data = JSON.parse(row.data);
            if (actorId !== data.to && !(actorId === data.from && !accept)) return { status: 'forbidden', data };
            this.game.sessions.delete(sessionId);
            if (!accept) return { status: actorId === data.from ? 'cancelled' : 'declined', data };
            this.validateRequest(data.from, data.to);
            const [a, b] = pair(data.from, data.to);
            this.game.users.ensure(data.from);
            this.game.users.ensure(data.to);
            this.db.run('INSERT INTO friends (user_a, user_b, since) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', a, b, this.game.now());
            return { status: 'accepted', data };
        });
    }

    remove(userId, otherId) {
        return this.game.tx(() => {
            const [a, b] = pair(userId, otherId);
            const removed = this.db.run('DELETE FROM friends WHERE user_a = ? AND user_b = ?', a, b).changes === 1;
            if (!removed) throw new UserError('You are not friends with them.');
            this.game.cooldowns.set(userId, `friend_${otherId}`, this.settings.readdCooldownMs);
            return true;
        });
    }

    inspect(userId, otherId) {
        const sum = (kind, from, to) => this.db.get(
            'SELECT COALESCE(SUM(wallet_delta), 0) AS coins, COUNT(*) AS n FROM ledger WHERE user_id = ? AND counterparty = ? AND kind = ?',
            from, to, kind,
        );
        const sentCoins = -sum('shared coins', userId, otherId).coins;
        const receivedCoins = sum('received coins', userId, otherId).coins;
        const sentItems = sum('shared items', userId, otherId).n;
        const receivedItems = sum('received items', userId, otherId).n;
        return { since: this.since(userId, otherId), sentCoins, receivedCoins, sentItems, receivedItems };
    }

    requireFriend(userId, otherId) {
        if (userId === otherId) throw new UserError('You can\'t share with yourself.');
        if (!this.areFriends(userId, otherId)) throw new UserError('You can only share with friends. Add them with `/friends add` first.', { title: 'Not friends' });
    }

    shareCoins(fromId, toId, input) {
        return this.game.tx(() => {
            this.requireFriend(fromId, toId);
            const wallet = this.game.users.get(fromId).wallet;
            const parsed = parseAmount(input, { available: wallet });
            if (!parsed.ok) throw new UserError(amountError(parsed));
            const amount = parsed.value;
            if (amount > wallet) throw new UserError(`You only have **${wallet.toLocaleString('en-US')}** coins in your wallet.`, { title: 'Not enough coins' });
            const target = this.game.users.get(toId);
            if (target.wallet + amount > MAX_COINS) throw new UserError('Their wallet cannot hold that many coins.');
            this.game.economy.debit(fromId, amount);
            this.game.economy.credit(toId, amount);
            this.game.economy.log(fromId, { kind: 'shared coins', wallet: -amount, counterparty: toId });
            this.game.economy.log(toId, { kind: 'received coins', wallet: amount, counterparty: fromId });
            this.game.stats.inc(fromId, 'coins_shared', amount);
            return { amount, wallet: this.game.users.get(fromId).wallet };
        });
    }

    shareItems(fromId, toId, itemId, input) {
        const item = this.game.items.requireItem(itemId);
        return this.game.tx(() => {
            this.requireFriend(fromId, toId);
            const owned = this.game.inventory.count(fromId, item.id);
            if (owned <= 0) throw new UserError(`You don't own any **${item.name}**.`);
            const qty = this.game.items.parseQuantity(input, owned);
            if (qty > owned) throw new UserError(`You only have **${owned.toLocaleString('en-US')}** ${item.name}.`);
            if (item.sellable === false) throw new UserError(`**${item.name}** is bound to you and can't be shared.`);
            this.game.inventory.remove(fromId, item.id, qty);
            const added = this.game.inventory.add(toId, item.id, qty);
            if (added < qty) throw new UserError('Their inventory cannot hold that many.');
            this.game.economy.log(fromId, { kind: 'shared items', items: [{ id: item.id, qty: -qty }], counterparty: toId });
            this.game.economy.log(toId, { kind: 'received items', items: [{ id: item.id, qty }], counterparty: fromId });
            this.game.stats.inc(fromId, 'items_shared', qty);
            return { item, qty };
        });
    }
}
