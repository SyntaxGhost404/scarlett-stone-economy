import crypto from 'node:crypto';
import { items, CATEGORIES, RARITIES, SELL_RATIO } from './data/items.js';
import { lootboxes } from './data/lootboxes.js';
import { shop, CURRENCIES } from './data/shop.js';
import { recipes } from './data/recipes.js';
import { achievements } from './data/achievements.js';
import { badges } from './data/badges.js';
import { levelRewards, MAX_LEVEL } from './data/levels.js';
import { settings } from './data/settings.js';
import { beg, search, crime, gathering, postmemes, highlow } from './data/income.js';
import { jobs } from './data/jobs.js';
import { triviaQuestions } from './data/trivia.js';
import { adventures, GEAR_EFFECTS } from './data/adventures.js';

/** Stats stored as counters in the `stats` table. */
export const COUNTER_STATS = [
    'commands_run', 'beg_success', 'search_success', 'crime_success', 'dig_finds', 'fish_catches', 'hunt_catches',
    'postmemes_success', 'trivia_correct', 'trivia_played', 'adventures_completed', 'items_crafted', 'items_used',
    'coins_shared', 'items_shared', 'work_earnings', 'total_shifts', 'promotions', 'best_shift_day', 'best_daily_streak',
    'premium_days', 'slots_played', 'slots_wins', 'slots_jackpots', 'slots_won', 'slots_lost',
    'snakeeyes_played', 'snakeeyes_wins', 'snakeeyes_doubles', 'snakeeyes_won', 'snakeeyes_lost',
    'highlow_played', 'highlow_wins', 'highlow_jackpots',
];

/** Stats computed from other tables. */
export const DERIVED_STATS = [
    'level', 'prestige', 'daily_streak', 'net_worth', 'badges_unlocked', 'collectables_owned', 'completion_count',
    'friends_count', 'work_stars', 'best_job_promotions',
];

const ID_RE = /^[a-z0-9_]{1,24}$/;

export class CatalogError extends Error {
    constructor(problems) {
        super(`Invalid game data:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
        this.name = 'CatalogError';
        this.problems = problems;
    }
}

function indexBy(list, key = 'id') {
    return new Map(list.map((entry) => [entry[key], entry]));
}

/** Builds the immutable, validated game catalog. Throws CatalogError listing every problem found. */
export function buildCatalog() {
    const problems = [];
    const itemById = indexBy(items);
    const hasItem = (id, where) => {
        if (!itemById.has(id)) problems.push(`${where}: unknown item "${id}"`);
    };
    const range = (r, where, { min = 0 } = {}) => {
        if (!Array.isArray(r) || r.length !== 2 || !Number.isInteger(r[0]) || !Number.isInteger(r[1]) || r[0] < min || r[0] > r[1]) {
            problems.push(`${where}: invalid range ${JSON.stringify(r)}`);
        }
    };
    const knownStats = new Set([...COUNTER_STATS, ...DERIVED_STATS, ...settings.events.map((e) => e.stat)]);

    // ── Items ────────────────────────────────────────────────────────────────
    const seen = new Set();
    for (const item of items) {
        const where = `item ${item.id}`;
        if (!ID_RE.test(item.id)) problems.push(`${where}: id must match ${ID_RE}`);
        if (seen.has(item.id)) problems.push(`${where}: duplicate id`);
        seen.add(item.id);
        if (!item.name || item.name.length > 40) problems.push(`${where}: name must be 1-40 characters`);
        if (!CATEGORIES[item.category]) problems.push(`${where}: unknown category "${item.category}"`);
        if (!RARITIES.includes(item.rarity)) problems.push(`${where}: unknown rarity "${item.rarity}"`);
        if (!Number.isInteger(item.value) || item.value < 0) problems.push(`${where}: value must be a non-negative integer`);
        if (!item.emoji) problems.push(`${where}: needs a Unicode fallback emoji`);
        if (!item.description || item.description.length > 200) problems.push(`${where}: description must be 1-200 characters`);
        if (item.use) {
            const t = item.use.type;
            if (!['bankSpace', 'lootbox', 'effect', 'xp', 'premium'].includes(t)) problems.push(`${where}: unknown use type "${t}"`);
            if (t === 'lootbox' && !lootboxes[item.id]) problems.push(`${where}: lootbox has no loot table`);
            if (t === 'bankSpace' && !(item.use.min > 0 && item.use.max >= item.use.min)) problems.push(`${where}: invalid bank space range`);
            if (t === 'effect' && !(item.use.duration > 0 && ['lucky', 'energized', 'courage', 'studious'].includes(item.use.effect))) problems.push(`${where}: invalid effect`);
        }
        if (item.passive) {
            const { coins, xp, luck, ...rest } = item.passive;
            if (Object.keys(rest).length) problems.push(`${where}: unknown passive bonus ${Object.keys(rest).join(', ')}`);
            if (coins !== undefined && !(Number.isInteger(coins) && coins > 0 && coins <= 100)) problems.push(`${where}: passive coins must be 1-100 (%)`);
            if (luck !== undefined && !(Number.isInteger(luck) && luck > 0 && luck <= 100)) problems.push(`${where}: passive luck must be 1-100 (%)`);
            if (xp !== undefined && !(xp > 1 && xp <= 3)) problems.push(`${where}: passive xp must be a factor above 1 and at most 3`);
        }
    }

    for (const [id, box] of Object.entries(lootboxes)) {
        const where = `lootbox ${id}`;
        if (itemById.get(id)?.use?.type !== 'lootbox') problems.push(`${where}: item is missing or not a lootbox`);
        range(box.coins, `${where}.coins`);
        if (!Number.isInteger(box.rolls) || box.rolls < 1 || box.rolls > 10) problems.push(`${where}: rolls must be 1-10`);
        for (const drop of box.drops) {
            hasItem(drop.id, where);
            if (!(drop.weight > 0)) problems.push(`${where}: drop ${drop.id} needs a positive weight`);
            range(drop.qty, `${where}.${drop.id}.qty`, { min: 1 });
        }
        for (const [currency, r] of Object.entries(box.currencies ?? {})) {
            if (!CURRENCIES[currency] || currency === 'coins') problems.push(`${where}: unknown currency "${currency}"`);
            range(r, `${where}.${currency}`);
        }
    }

    const shopKeys = new Set();
    for (const listing of shop) {
        const where = `shop ${listing.item}/${listing.currency}`;
        hasItem(listing.item, where);
        if (!CURRENCIES[listing.currency]) problems.push(`${where}: unknown currency`);
        if (!Number.isInteger(listing.price) || listing.price < 1) problems.push(`${where}: price must be a positive integer`);
        const key = `${listing.item}:${listing.currency}`;
        if (shopKeys.has(key)) problems.push(`${where}: duplicate listing`);
        shopKeys.add(key);
    }

    const recipeIds = new Set();
    for (const recipe of recipes) {
        const where = `recipe ${recipe.id}`;
        if (!ID_RE.test(recipe.id) || recipeIds.has(recipe.id)) problems.push(`${where}: invalid or duplicate id`);
        recipeIds.add(recipe.id);
        hasItem(recipe.output.id, where);
        if (!(recipe.output.qty >= 1)) problems.push(`${where}: output qty must be ≥ 1`);
        if (!recipe.inputs.length || recipe.inputs.length > 5) problems.push(`${where}: needs 1-5 inputs`);
        for (const input of recipe.inputs) {
            hasItem(input.id, where);
            if (!(Number.isInteger(input.qty) && input.qty >= 1)) problems.push(`${where}: input ${input.id} qty must be ≥ 1`);
        }
        if (!Number.isInteger(recipe.fee) || recipe.fee < 0) problems.push(`${where}: fee must be ≥ 0`);
    }

    // ── Progression ──────────────────────────────────────────────────────────
    const checkRewards = (rewards, where) => {
        for (const it of rewards.items ?? []) {
            hasItem(it.id, where);
            if (!(Number.isInteger(it.qty) && it.qty >= 1)) problems.push(`${where}: reward qty must be ≥ 1`);
        }
        if (rewards.title && rewards.title.length > 32) problems.push(`${where}: title must be ≤ 32 characters`);
    };

    const achievementIds = new Set();
    for (const a of achievements) {
        const where = `achievement ${a.id}`;
        if (!ID_RE.test(a.id) || achievementIds.has(a.id)) problems.push(`${where}: invalid or duplicate id`);
        achievementIds.add(a.id);
        if (!knownStats.has(a.stat)) problems.push(`${where}: unknown stat "${a.stat}"`);
        if (!(Number.isInteger(a.target) && a.target >= 1)) problems.push(`${where}: target must be a positive integer`);
        if (!a.name || a.name.length > 80) problems.push(`${where}: name must be 1-80 characters`);
        checkRewards(a.rewards ?? {}, where);
    }

    const collectables = items.filter((i) => i.category === 'collectable');
    const nonUpkeepGold = badges.filter((b) => !b.upkeep && b.tiers.some((t) => t.tier === 1));
    const completionTotal = achievements.length + nonUpkeepGold.length;
    const context = { collectables, completionTotal };

    if (badges.length > 25) problems.push(`there are ${badges.length} badges; at most 25 fit in one select menu`);
    const badgeIds = new Set();
    const normalizedBadges = badges.map((b) => {
        const where = `badge ${b.id}`;
        if (!ID_RE.test(b.id) || badgeIds.has(b.id)) problems.push(`${where}: invalid or duplicate id`);
        badgeIds.add(b.id);
        if (!b.tiers?.length || b.tiers.length > 2) problems.push(`${where}: needs 1-2 tiers`);
        const tiers = b.tiers.map((t, i) => {
            if (t.tier !== i + 1) problems.push(`${where}: tiers must be listed as 1 then 2`);
            if (!knownStats.has(t.stat)) problems.push(`${where}: unknown stat "${t.stat}"`);
            const target = typeof t.target === 'function' ? t.target(context) : t.target;
            if (!(Number.isInteger(target) && target >= 1)) problems.push(`${where}: tier ${t.tier} target must be a positive integer`);
            if (!t.emoji) problems.push(`${where}: tier ${t.tier} needs a fallback emoji`);
            return Object.freeze({ ...t, target });
        });
        if (!b.description && tiers.some((t) => !t.description)) problems.push(`${where}: needs a description (badge or per tier)`);
        return Object.freeze({ ...b, upkeep: Boolean(b.upkeep), tiers: Object.freeze(tiers) });
    });

    for (let level = 1; level <= MAX_LEVEL; level += level < 1000 ? 1 : 50) {
        checkRewards(levelRewards(level), `level ${level}`);
    }

    // ── Settings ─────────────────────────────────────────────────────────────
    for (const reward of settings.daily.loginRewards) checkRewards(reward, 'daily login reward');
    if (settings.daily.loginRewards.length < 2) problems.push('daily: need at least two login reward options');
    for (const reward of settings.daily.streakRewards) {
        checkRewards(reward, 'daily streak reward');
        if (!(Number.isInteger(reward.every) && reward.every >= 1)) problems.push('daily streak reward: "every" must be ≥ 1');
    }
    checkRewards(settings.weekly, 'weekly');
    checkRewards(settings.monthly, 'monthly');
    for (const event of settings.events) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date)) problems.push(`event ${event.id}: date must be YYYY-MM-DD`);
    }
    for (const [command, pair] of Object.entries(settings.cooldowns)) {
        if (!Array.isArray(pair) || pair.length !== 2 || pair.some((s) => !(s >= 0))) problems.push(`cooldown ${command}: must be [default, premium] seconds`);
    }

    // ── Income content ───────────────────────────────────────────────────────
    range(beg.coins, 'beg.coins', { min: 1 });
    if (!beg.failRemarks?.length) problems.push('beg: needs failRemarks');
    if (!search.foundItem?.length || search.foundItem.some((t) => !t.includes('{item}'))) problems.push('search: foundItem lines must all contain {item}');
    if (!search.timeout?.length || !crime.timeout?.length || !postmemes.timeout?.length) problems.push('search, crime and postmemes need timeout lines');
    if (!highlow.lossRemarks?.length || !highlow.timeout) problems.push('highlow: needs lossRemarks and a timeout line');
    for (const p of beg.personas) {
        if (!(p.chance > 0 && p.chance <= 1)) problems.push(`beg ${p.name}: chance must be in (0, 1]`);
        if (!p.success?.length || !p.fail?.length) problems.push(`beg ${p.name}: needs success and fail quotes`);
        if (p.special) hasItem(p.special.item, `beg ${p.name} special`);
    }
    const locationIds = new Set();
    for (const loc of search.locations) {
        if (!ID_RE.test(loc.id) || locationIds.has(loc.id)) problems.push(`search ${loc.id}: invalid or duplicate id`);
        locationIds.add(loc.id);
        if (loc.name.length > 80) problems.push(`search ${loc.id}: name too long for a button`);
        if (!loc.where || loc.where.length > 60) problems.push(`search ${loc.id}: needs a "where" phrase (at most 60 characters)`);
        range(loc.coins, `search ${loc.id}.coins`, { min: 1 });
        for (const d of loc.drops ?? []) hasItem(d.id, `search ${loc.id}`);
        if (loc.special) hasItem(loc.special.item, `search ${loc.id} special`);
    }
    if (search.locations.length < 3) problems.push('search: need at least 3 locations');
    const crimeIds = new Set();
    for (const c of crime.crimes) {
        if (!ID_RE.test(c.id) || crimeIds.has(c.id)) problems.push(`crime ${c.id}: invalid or duplicate id`);
        crimeIds.add(c.id);
        range(c.coins, `crime ${c.id}.coins`, { min: 1 });
        range(c.fine, `crime ${c.id}.fine`, { min: 1 });
        if (c.special) hasItem(c.special.item, `crime ${c.id} special`);
    }
    if (crime.crimes.length < 3) problems.push('crime: need at least 3 crimes');
    for (const [name, g] of Object.entries(gathering)) {
        for (const tool of g.tools) hasItem(tool, `${name}.tools`);
        for (const l of g.loot) {
            hasItem(l.id, `${name}.loot`);
            if (!(l.weight > 0)) problems.push(`${name}.loot ${l.id}: weight must be positive`);
        }
        range(g.coins, `${name}.coins`, { min: 1 });
        for (const key of ['coins', 'item', 'both', 'fail']) if (!g.messages[key]?.length) problems.push(`${name}: missing "${key}" messages`);
        if (!knownStats.has(g.stat)) problems.push(`${name}: unknown stat "${g.stat}"`);
    }
    for (const tier of Object.values(postmemes.rewards)) for (const id of tier.items) hasItem(id, 'postmemes rewards');
    if (postmemes.platforms.length < 2 || postmemes.platforms.length > 25) problems.push('postmemes: need 2-25 platforms (select menu limit)');
    if (postmemes.styles.length < 2 || postmemes.styles.length > 25) problems.push('postmemes: need 2-25 styles (select menu limit)');
    for (const pl of postmemes.platforms) if (!pl.unit) problems.push(`postmemes ${pl.id}: needs a "unit" (e.g. views)`);
    for (const outcome of ['viral', 'good', 'ok', 'flop', 'dead']) {
        if (!postmemes.headlines[outcome]?.length || !postmemes.bodies[outcome]?.length) problems.push(`postmemes: needs headlines and bodies for "${outcome}"`);
    }

    const jobIds = new Set();
    for (const job of jobs) {
        const where = `job ${job.id}`;
        if (!ID_RE.test(job.id) || jobIds.has(job.id)) problems.push(`${where}: invalid or duplicate id`);
        jobIds.add(job.id);
        for (const key of ['requiredShifts', 'dailyShifts', 'cooldown', 'salary', 'multiplier']) {
            if (!(Number.isInteger(job[key]) && job[key] >= 0)) problems.push(`${where}: ${key} must be a non-negative integer`);
        }
        if (!job.words?.length || job.words.some((w) => !/^[a-z]{4,12}$/.test(w))) problems.push(`${where}: words must be 4-12 lowercase letters`);
    }

    for (const q of triviaQuestions) {
        const answers = [q.correct, ...q.incorrect];
        if (q.incorrect.length !== 3 || new Set(answers).size !== 4) problems.push(`trivia "${q.question}": needs 4 distinct answers`);
        if (answers.some((a) => a.length > 80)) problems.push(`trivia "${q.question}": answers must fit a button (≤80)`);
    }

    const adventureIds = new Set();
    for (const adv of adventures) {
        const where = `adventure ${adv.id}`;
        if (!ID_RE.test(adv.id) || adventureIds.has(adv.id)) problems.push(`${where}: invalid or duplicate id`);
        adventureIds.add(adv.id);
        for (const g of adv.gear) {
            hasItem(g, `${where}.gear`);
            if (!GEAR_EFFECTS[g]) problems.push(`${where}: gear ${g} has no effect defined`);
        }
        if (adv.gear.length > 10) problems.push(`${where}: at most 10 gear items (checkbox group limit)`);
        const finals = adv.nodes.filter((n) => n.final).length;
        if (adv.steps - (finals ? 1 : 0) > adv.nodes.length - finals) problems.push(`${where}: more steps than nodes`);
        const nodeIds = new Set();
        for (const node of adv.nodes) {
            if (nodeIds.has(node.id)) problems.push(`${where}: duplicate node ${node.id}`);
            nodeIds.add(node.id);
            if (!node.options.length || node.options.length > 4) problems.push(`${where}.${node.id}: needs 1-4 options`);
            for (const option of node.options) {
                if (option.label.length > 80) problems.push(`${where}.${node.id}: option label too long`);
                for (const o of option.outcomes) {
                    if (!['nothing', 'coins', 'item', 'lose_item', 'end', 'end_loss', 'title'].includes(o.type)) problems.push(`${where}.${node.id}: unknown outcome ${o.type}`);
                    if (!(o.weight > 0)) problems.push(`${where}.${node.id}: outcome weight must be positive`);
                    if (o.type === 'item') {
                        hasItem(o.id, `${where}.${node.id}`);
                        range(o.qty, `${where}.${node.id}.qty`, { min: 1 });
                    }
                    if (o.type === 'coins') range(o.amount, `${where}.${node.id}.amount`, { min: 1 });
                    if (o.type === 'title' && (!o.title || o.title.length > 32)) problems.push(`${where}.${node.id}: invalid title`);
                }
            }
        }
    }

    if (problems.length) throw new CatalogError(problems);

    const shopByItem = new Map();
    for (const listing of shop) {
        if (!shopByItem.has(listing.item)) shopByItem.set(listing.item, []);
        shopByItem.get(listing.item).push(listing);
    }

    const valuesHash = crypto.createHash('sha256').update(JSON.stringify(items.map((i) => [i.id, i.value]))).digest('hex');

    return Object.freeze({
        items,
        itemById,
        sellPrice: (item) => (item.sellable === false ? 0 : Math.floor(item.value * SELL_RATIO)),
        collectables,
        lootboxes,
        shop,
        shopByItem,
        currencies: CURRENCIES,
        recipes,
        recipeById: indexBy(recipes),
        achievements,
        achievementById: indexBy(achievements),
        badges: normalizedBadges,
        badgeById: indexBy(normalizedBadges),
        completionTotal,
        jobs,
        jobById: indexBy(jobs),
        beg,
        search,
        searchById: indexBy(search.locations),
        crime,
        crimeById: indexBy(crime.crimes),
        gathering,
        postmemes,
        highlow,
        trivia: triviaQuestions,
        adventures,
        adventureById: indexBy(adventures),
        gearEffects: GEAR_EFFECTS,
        settings,
        knownStats,
        valuesHash,
    });
}
