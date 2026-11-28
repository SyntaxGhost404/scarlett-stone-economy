import { MAX_ITEM_STACK } from './amount.js';

export class Inventory {
    constructor(game) {
        this.game = game;
    }

    get db() {
        return this.game.db;
    }

    count(userId, itemId) {
        return this.db.get('SELECT quantity FROM inventory WHERE user_id = ? AND item_id = ?', userId, itemId)?.quantity ?? 0;
    }

    has(userId, itemId, qty = 1) {
        return this.count(userId, itemId) >= qty;
    }

    /** All owned stacks, joined with catalog data and sorted by category then name. Unknown items are skipped. */
    list(userId) {
        const { itemById } = this.game.catalog;
        return this.db
            .all('SELECT item_id, quantity FROM inventory WHERE user_id = ?', userId)
            .map((row) => ({ item: itemById.get(row.item_id), quantity: row.quantity }))
            .filter((entry) => entry.item)
            .sort((a, b) => a.item.category.localeCompare(b.item.category) || a.item.name.localeCompare(b.item.name));
    }

    totals(userId) {
        return this.db.get('SELECT COUNT(*) AS unique_items, COALESCE(SUM(quantity), 0) AS total FROM inventory WHERE user_id = ?', userId);
    }

    /** Adds items (stack capped at MAX_ITEM_STACK). Returns how many were actually added. */
    add(userId, itemId, qty) {
        const amount = Math.floor(qty);
        if (!(amount > 0)) return 0;
        if (!this.game.catalog.itemById.has(itemId)) throw new Error(`inventory.add: unknown item ${itemId}`);
        this.game.users.ensure(userId);
        const current = this.count(userId, itemId);
        const added = Math.min(amount, MAX_ITEM_STACK - current);
        if (added <= 0) return 0;
        if (current === 0) this.db.run('INSERT INTO inventory (user_id, item_id, quantity) VALUES (?, ?, ?)', userId, itemId, added);
        else this.db.run('UPDATE inventory SET quantity = quantity + ? WHERE user_id = ? AND item_id = ?', added, userId, itemId);
        return added;
    }

    /** Removes items only if the user owns enough. Returns false (and changes nothing) otherwise. */
    remove(userId, itemId, qty) {
        const amount = Math.floor(qty);
        if (!(amount > 0)) return true;
        const current = this.count(userId, itemId);
        if (current < amount) return false;
        if (current === amount) this.db.run('DELETE FROM inventory WHERE user_id = ? AND item_id = ?', userId, itemId);
        else this.db.run('UPDATE inventory SET quantity = quantity - ? WHERE user_id = ? AND item_id = ?', amount, userId, itemId);
        return true;
    }

    /** The first item from `itemIds` (in priority order) the user owns, or null. */
    firstOwned(userId, itemIds) {
        for (const id of itemIds) if (this.count(userId, id) > 0) return id;
        return null;
    }

    distinctOwned(userId, itemIds) {
        if (!itemIds.length) return 0;
        const placeholders = itemIds.map(() => '?').join(', ');
        return this.db.get(`SELECT COUNT(*) AS n FROM inventory WHERE user_id = ? AND item_id IN (${placeholders})`, userId, ...itemIds).n;
    }
}
