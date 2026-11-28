import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { createHarness } from './helpers/harness.js';
import { bestMatch, editDistance, fuzzyRank, fuzzyScore, normalize } from '../src/game/search.js';
import { itemKeys } from '../src/game/items.js';
import { buildCatalog } from '../src/game/catalog.js';
import { migrate } from '../src/db/database.js';
import { migrations } from '../src/db/migrations.js';
import { UserError } from '../src/errors.js';

const ID = '100000000000000001';

test('fuzzy matching: tiers, typos, initials and ambiguity', () => {
    assert.equal(normalize('  Duct_Tape!! '), 'duct tape');
    assert.equal(editDistance('dimond', 'diamond'), 1);
    assert.equal(editDistance('ab', 'ba'), 1, 'adjacent transposition counts once');
    assert.ok(fuzzyScore('duct tape', 'Duct Tape') > fuzzyScore('duct', 'Duct Tape'));
    assert.ok(fuzzyScore('duct', 'Duct Tape') > fuzzyScore('tape', 'Duct Tape'), 'prefix beats word prefix');
    assert.ok(fuzzyScore('lc', 'Lucky Clover') > 0, 'initials');
    assert.equal(fuzzyScore('lc', 'Royal Crown'), 0, 'short queries do not match across word boundaries');
    assert.ok(fuzzyScore('dctape', 'Duct Tape') > 0, 'skipped letters');
    assert.ok(fuzzyScore('dimond', 'Diamond') > 0, 'one typo');
    assert.equal(fuzzyScore('xyz', 'Diamond'), 0);

    const catalog = buildCatalog();
    const top = (q) => fuzzyRank(catalog.items, q, { keys: itemKeys, limit: 1 })[0]?.entry.id;
    assert.equal(top('ductape'), 'duct_tape');
    assert.equal(top('tropcal fish'), 'tropical_fish');
    assert.equal(top('shovl'), 'shovel', 'the closer name ranks first');
    assert.equal(fuzzyRank(catalog.items, '', { keys: itemKeys }).length, 25, 'an empty query lists the first 25');
    assert.equal(bestMatch(catalog.items, 'bnknote', { keys: itemKeys }).id, 'bank_note');
    assert.equal(bestMatch(catalog.items, 'golden', { keys: itemKeys }), null, 'ambiguous text is not guessed');
});

test('typed item names resolve when unambiguous and suggest otherwise', () => {
    const { game } = createHarness();
    assert.equal(game.items.requireItem('duct_tape').id, 'duct_tape');
    assert.equal(game.items.requireItem('Duct Tape').id, 'duct_tape');
    assert.equal(game.items.requireItem('dimond').id, 'diamond');
    assert.throws(() => game.items.requireItem('golden'), (err) => err instanceof UserError && /Did you mean \*\*Golden/.test(err.message));
    assert.throws(() => game.items.requireItem('qqqq'), /does not exist/);
});

test('multipliers: coins add up, XP multiplies, luck adds up; caps and passive items', () => {
    const { game } = createHarness();
    game.users.ensure(ID);
    for (const kind of ['coins', 'xp', 'luck']) assert.deepEqual(game.multipliers.compute(ID, kind).sources, [], kind);
    assert.equal(game.multipliers.xpFactor(ID), 1);

    game.effects.grantPremium(ID, 3_600_000);
    game.effects.apply(ID, 'studious', 1_800_000);
    game.effects.apply(ID, 'lucky', 1_800_000);
    game.users.update(ID, { prestige: 5 });
    game.inventory.add(ID, 'stardust_jar', 3);
    game.inventory.add(ID, 'golden_toad', 1);
    const xp = game.multipliers.compute(ID, 'xp');
    assert.equal(xp.total.toFixed(4), (1.5 * 1.25 * 1.1 * 1.1).toFixed(4), 'one jar counts, not three');
    assert.ok(xp.sources.find((s) => s.name === 'Midnight Oil').expiresAt > game.now());
    const luck = game.multipliers.compute(ID, 'luck');
    assert.equal(luck.total, 15 + 10 + 5 + 5);
    const coins = game.multipliers.compute(ID, 'coins');
    assert.ok(coins.sources.some((s) => s.name === 'Lucky Clover' && s.item === 'lucky_clover'));

    game.users.update(ID, { prestige: 500 });
    assert.equal(game.multipliers.compute(ID, 'luck').total, 100);
    assert.equal(game.multipliers.compute(ID, 'luck').capped, true);
    assert.equal(game.multipliers.xpFactor(ID), 3);
    assert.equal(game.multipliers.lucky(0.5, 100), 0.95, 'luck never pushes a chance past the ceiling');
    assert.equal(game.multipliers.lucky(0.97, 50), 0.97, 'and never lowers a chance that was already higher');
    assert.equal(game.multipliers.lucky(0.4, 0), 0.4);
});

test('boosted XP uses stochastic rounding so small amounts keep their average', () => {
    const { game } = createHarness({ seed: 21 });
    game.users.ensure(ID);
    game.effects.grantPremium(ID, 365 * 86_400_000);
    let total = 0;
    for (let i = 0; i < 4000; i++) total += game.progression.addXp(ID, 2, { boosted: true });
    assert.ok(Math.abs(total / 4000 - 2.5) < 0.05, `average ${total / 4000}`);
    assert.equal(game.progression.addXp(ID, 2), 2, 'unboosted XP (food, admin grants) is exact');
});

test('migration v2 adds ledger details to an existing v1 database', () => {
    const db = new Database(':memory:');
    db.exec(migrations[0]);
    db.pragma('user_version = 1');
    db.prepare("INSERT INTO ledger (user_id, kind, wallet_after, bank_after, created_at) VALUES ('1', 'beg', 0, 0, 0)").run();
    migrate(db);
    assert.equal(db.pragma('user_version', { simple: true }), migrations.length);
    assert.equal(db.prepare('SELECT details FROM ledger').get().details, '{}');
    db.close();
});

test('using items writes one detailed currency-log entry', () => {
    const { game } = createHarness({ seed: 2 });
    game.inventory.add(ID, 'normie_box', 2);
    game.items.use(ID, 'normie_box', 'all');
    const box = game.economy.ledger(ID, { limit: 1 })[0];
    assert.equal(box.kind, 'item use');
    assert.equal(JSON.parse(box.details).item, 'normie_box');
    const items = JSON.parse(box.items);
    assert.deepEqual(items[0], { id: 'normie_box', qty: -2 });
    assert.ok(items.slice(1).every((i) => i.qty > 0), 'the loot is in the same entry');
    assert.ok(box.wallet_delta > 0);

    game.inventory.add(ID, 'lucky_clover', 1);
    game.items.use(ID, 'lucky_clover', '1');
    const clover = JSON.parse(game.economy.ledger(ID, { limit: 1 })[0].details);
    assert.deepEqual(clover.effects.map((e) => e.label), ['+10% Coin Multiplier', '+15% Luck Multiplier']);
    assert.equal(game.economy.ledgerCount(ID, { filter: 'boosts' }), 1);
    assert.equal(game.economy.ledgerCount(ID, { filter: 'items_used' }), 2);
    assert.equal(game.economy.ledgerCount(ID, { filter: 'gambling' }), 0);
});

test('a meme prompt posts exactly once, and an error leaves it usable', () => {
    const { game } = createHarness();
    game.users.ensure(ID);
    const sessionId = game.sessions.create(ID, 'postmemes', {}, 60_000);
    assert.throws(() => game.income.postmeme(ID, 'forum', 'fresh', { sessionId }), /Laptop/);
    assert.ok(game.sessions.get(sessionId, ID, 'postmemes'), 'the failed attempt did not use up the prompt');
    game.inventory.add(ID, 'laptop', 1);
    const first = game.income.postmeme(ID, 'forum', 'fresh', { sessionId });
    assert.equal(first.ok, true);
    assert.match(first.headline, /\{platform\}|\{style\}/, 'headline placeholders are filled in by the view');
    const second = game.income.postmeme(ID, 'forum', 'fresh', { sessionId });
    assert.equal(second.expired, true);
});
