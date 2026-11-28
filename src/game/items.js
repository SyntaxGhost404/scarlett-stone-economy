import { MAX_COINS, parseAmount } from './amount.js';
import { amountError } from './economy.js';
import { UserError } from '../errors.js';

const MAX_OPEN_AT_ONCE = 100;

function addTo(map, id, qty) {
    map.set(id, (map.get(id) ?? 0) + qty);
}

export class Items {
    constructor(game) {
        this.game = game;
    }

    get catalog() {
        return this.game.catalog;
    }

    requireItem(itemId) {
        const item = this.catalog.itemById.get(itemId);
        if (!item) throw new UserError('That item does not exist. Pick one from the suggestions.', { title: 'Unknown item' });
        return item;
    }

    /** Parses a quantity against `available` (supports "all", "half", "50%", "1k"…). */
    parseQuantity(input, available, noun = 'quantity') {
        const parsed = parseAmount(input ?? '1', { available, max: 10_000_000 });
        if (!parsed.ok) throw new UserError(amountError(parsed, noun));
        return parsed.value;
    }

    /** Rolls a loot table `times` times and returns aggregated rewards (not yet granted). */
    rollLoot(boxId, times) {
        const box = this.catalog.lootboxes[boxId];
        const rng = this.game.rng;
        const items = new Map();
        const currencies = {};
        let coins = 0;
        for (let n = 0; n < times; n++) {
            coins += rng.int(box.coins[0], box.coins[1]);
            for (let r = 0; r < box.rolls; r++) {
                const drop = rng.weighted(box.drops);
                addTo(items, drop.id, rng.int(drop.qty[0], drop.qty[1]));
            }
            for (const [currency, [lo, hi]] of Object.entries(box.currencies ?? {})) currencies[currency] = (currencies[currency] ?? 0) + rng.int(lo, hi);
        }
        return { coins, items: [...items].map(([id, qty]) => ({ id, qty })), ...currencies };
    }

    use(userId, itemId, quantityInput) {
        const item = this.requireItem(itemId);
        if (!item.use) throw new UserError(`**${item.name}** can't be used directly.${item.category === 'consumable' ? '' : ' Check `/item` to see what it is for.'}`, { title: 'Not usable' });
        return this.game.tx(() => {
            const owned = this.game.inventory.count(userId, item.id);
            if (owned <= 0) throw new UserError(`You don't own any **${item.name}**.`, { title: 'Missing item' });
            let qty = this.parseQuantity(quantityInput, owned);
            if (qty > owned) throw new UserError(`You only have **${owned.toLocaleString('en-US')}** ${item.name}.`, { title: 'Not enough items' });
            if (item.use.type === 'lootbox') qty = Math.min(qty, MAX_OPEN_AT_ONCE);
            this.game.inventory.remove(userId, item.id, qty);
            this.game.stats.inc(userId, 'items_used', qty);

            const result = { item, qty, type: item.use.type, remaining: owned - qty };
            switch (item.use.type) {
                case 'bankSpace': {
                    let added = 0;
                    for (let i = 0; i < qty; i++) added += this.game.rng.int(item.use.min, item.use.max);
                    const user = this.game.users.get(userId);
                    added = Math.min(added, MAX_COINS - user.bank_bonus);
                    this.game.users.update(userId, { bank_bonus: user.bank_bonus + added });
                    result.added = added;
                    result.capacity = this.game.economy.bankCapacity(this.game.users.get(userId));
                    break;
                }
                case 'lootbox': {
                    const loot = this.rollLoot(item.id, qty);
                    result.granted = this.game.economy.grant(userId, loot, { kind: `opened ${item.name}` });
                    break;
                }
                case 'effect':
                    result.effect = item.use.effect;
                    result.expiresAt = this.game.effects.apply(userId, item.use.effect, item.use.duration * qty);
                    break;
                case 'xp':
                    result.xp = item.use.amount * qty;
                    this.game.progression.addXp(userId, result.xp);
                    break;
                case 'premium':
                    result.until = this.game.effects.grantPremium(userId, item.use.duration * qty);
                    break;
                default:
                    throw new Error(`Unhandled use type ${item.use.type}`);
            }
            this.game.economy.log(userId, { kind: `used ${item.name}`, items: [{ id: item.id, qty: -qty }] });
            return result;
        });
    }
}

export class Shop {
    constructor(game) {
        this.game = game;
    }

    listings(currency) {
        const { shop, itemById } = this.game.catalog;
        return shop.filter((l) => !currency || l.currency === currency).map((l) => ({ ...l, itemData: itemById.get(l.item) }));
    }

    buy(userId, itemId, currency, quantityInput) {
        const item = this.game.items.requireItem(itemId);
        const listing = this.game.catalog.shop.find((l) => l.item === item.id && l.currency === currency) ?? this.game.catalog.shop.find((l) => l.item === item.id);
        if (!listing) throw new UserError(`**${item.name}** is not sold in the shop.`, { title: 'Not for sale' });
        const currencyInfo = this.game.catalog.currencies[listing.currency];
        return this.game.tx(() => {
            const balance = this.game.economy.balanceOf(userId, listing.currency);
            const affordable = Math.floor(balance / listing.price);
            const qty = this.game.items.parseQuantity(quantityInput, affordable);
            const cost = listing.price * qty;
            if (cost > balance) {
                throw new UserError(`You need **${cost.toLocaleString('en-US')}** ${currencyInfo.name} for ${qty.toLocaleString('en-US')}× ${item.name}, but you only have **${balance.toLocaleString('en-US')}**.`, { title: 'Not enough funds' });
            }
            if (!this.game.economy.spend(userId, listing.currency, cost)) throw new UserError('Your balance changed, please try again.');
            const added = this.game.inventory.add(userId, item.id, qty);
            if (added < qty) throw new UserError('You cannot carry that many of this item.');
            this.game.economy.log(userId, {
                kind: 'shop purchase',
                wallet: listing.currency === 'coins' ? -cost : 0,
                currencies: listing.currency === 'coins' ? {} : { [listing.currency]: -cost },
                items: [{ id: item.id, qty }],
            });
            return { item, qty, cost, currency: listing.currency, owned: this.game.inventory.count(userId, item.id) };
        });
    }

    sell(userId, itemId, quantityInput) {
        const item = this.game.items.requireItem(itemId);
        const price = this.game.catalog.sellPrice(item);
        if (price <= 0) throw new UserError(`**${item.name}** can't be sold.`, { title: 'Not sellable' });
        return this.game.tx(() => {
            const owned = this.game.inventory.count(userId, item.id);
            if (owned <= 0) throw new UserError(`You don't own any **${item.name}**.`, { title: 'Missing item' });
            const qty = this.game.items.parseQuantity(quantityInput, owned);
            if (qty > owned) throw new UserError(`You only have **${owned.toLocaleString('en-US')}** ${item.name}.`, { title: 'Not enough items' });
            this.game.inventory.remove(userId, item.id, qty);
            const earned = this.game.economy.credit(userId, price * qty);
            this.game.economy.log(userId, { kind: 'sold items', wallet: earned, items: [{ id: item.id, qty: -qty }] });
            return { item, qty, earned, remaining: owned - qty };
        });
    }
}

export class Crafting {
    constructor(game) {
        this.game = game;
    }

    requireRecipe(recipeId) {
        const recipe = this.game.catalog.recipeById.get(recipeId);
        if (!recipe) throw new UserError('That recipe does not exist.', { title: 'Unknown recipe' });
        return recipe;
    }

    maxCraftable(userId, recipe) {
        let max = Infinity;
        for (const input of recipe.inputs) max = Math.min(max, Math.floor(this.game.inventory.count(userId, input.id) / input.qty));
        if (recipe.fee > 0) max = Math.min(max, Math.floor(this.game.users.get(userId).wallet / recipe.fee));
        return Number.isFinite(max) ? max : 0;
    }

    craft(userId, recipeId, quantityInput) {
        const recipe = this.requireRecipe(recipeId);
        return this.game.tx(() => {
            const max = this.maxCraftable(userId, recipe);
            if (max <= 0) throw new UserError('You don\'t have everything this recipe needs.', { title: 'Missing ingredients' });
            const qty = this.game.items.parseQuantity(quantityInput, max);
            if (qty > max) throw new UserError(`You can craft at most **${max.toLocaleString('en-US')}** right now.`, { title: 'Missing ingredients' });
            for (const input of recipe.inputs) {
                if (!this.game.inventory.remove(userId, input.id, input.qty * qty)) throw new UserError('Your inventory changed, please try again.');
            }
            if (recipe.fee > 0 && !this.game.economy.debit(userId, recipe.fee * qty)) throw new UserError('You can\'t afford the crafting fee.');
            const made = this.game.inventory.add(userId, recipe.output.id, recipe.output.qty * qty);
            this.game.stats.inc(userId, 'items_crafted', qty);
            this.game.economy.log(userId, {
                kind: 'crafting',
                wallet: -(recipe.fee * qty),
                items: [{ id: recipe.output.id, qty: made }, ...recipe.inputs.map((i) => ({ id: i.id, qty: -i.qty * qty }))],
            });
            return { recipe, qty, made, fee: recipe.fee * qty };
        });
    }
}
