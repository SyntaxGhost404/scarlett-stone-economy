import { fuzzyRank } from '../game/search.js';
import { itemKeys } from '../game/items.js';
import { truncate } from '../ui/format.js';

const LIMIT = 25; // Discord allows at most 25 autocomplete choices.

/** Autocomplete choices for catalog items, best fuzzy matches first. */
export function itemChoices(items, query, { label = (item) => item.name } = {}) {
    return fuzzyRank(items, query, { keys: itemKeys, limit: LIMIT }).map(({ entry }) => ({ name: truncate(label(entry), 100), value: entry.id }));
}

/** Autocomplete choices for items the user owns, with the owned count in the label. */
export function ownedItemChoices(game, userId, query, filter = () => true) {
    const owned = game.inventory.list(userId).filter((e) => filter(e.item));
    return fuzzyRank(owned, query, { keys: (e) => itemKeys(e.item), limit: LIMIT })
        .map(({ entry }) => ({ name: truncate(`${entry.item.name} (${entry.quantity.toLocaleString('en-US')} owned)`, 100), value: entry.item.id }));
}

/** Autocomplete choices for any list of named things. */
export function namedChoices(entries, query, { keys, name, value }) {
    return fuzzyRank(entries, query, { keys, limit: LIMIT }).map(({ entry }) => ({ name: truncate(name(entry), 100), value: value(entry) }));
}
