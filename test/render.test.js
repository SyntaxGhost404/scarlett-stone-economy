import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allText, createHarness, customIds, findId } from './helpers/harness.js';
import { PROGRESS_PIECES, UI } from '../src/ui/emoji.js';
import { SLOT_SYMBOLS } from '../src/game/gambling.js';
import { buildCatalog } from '../src/game/catalog.js';
import { HELP_CATEGORIES } from '../src/commands/info.js';
import { LEDGER_FILTERS } from '../src/game/economy.js';

/** Long custom-emoji markup for every emoji name the bot uses (worst case for text length limits). */
function everyEmoji() {
    const catalog = buildCatalog();
    const names = new Set([
        ...Object.values(UI).map(([n]) => n),
        ...PROGRESS_PIECES.normal,
        ...PROGRESS_PIECES.alt,
        ...catalog.items.map((i) => i.emojiName),
        ...catalog.badges.flatMap((b) => b.tiers.map((t) => t.emojiName)),
        ...SLOT_SYMBOLS.map((s) => s.emojiName),
        'Dice1', 'Dice2', 'Dice3', 'Dice4', 'Dice5', 'Dice6',
    ]);
    return [...names].filter(Boolean).map((name, i) => ({ id: String(1_234_567_890_123_456_789n + BigInt(i)), name: `${name}${'x'.repeat(Math.max(0, 24 - name.length))}`.slice(0, 32), animated: i % 2 === 0 }));
}

async function walkPages(h, user, first, prefix, max = 400) {
    let msg = first;
    let pages = 1;
    for (let i = 0; i < max; i++) {
        const next = customIds(msg.components).find((id) => id.startsWith(prefix) && id.endsWith(':n'));
        const nextButton = (function find(cs) {
            for (const c of cs ?? []) {
                if (c.custom_id === next) return c;
                const inner = find(c.components);
                if (inner) return inner;
            }
            return null;
        })(msg.components);
        if (!next || nextButton?.disabled) break;
        const r = await h.click(user, next, msg);
        msg = r.calls[0].body.data;
        pages++;
    }
    return pages;
}

test('every view and page stays within Discord limits in the worst case', async () => {
    const appEmojis = everyEmoji();
    // Rename the registry lookups: the bot asks for exact names, so map them back onto the long markup.
    const overrides = Object.fromEntries(appEmojis.map((e, i) => [e.name.replace(/x+$/, ''), `<${i % 2 === 0 ? 'a' : ''}:${e.name}:${e.id}>`]));
    const h = createHarness({ emojiOverrides: overrides, env: { STORE_URL: 'https://example.com/store', UPKEEP_INFO_URL: 'https://example.com/upkeep-badges-explained' } });
    const longName = '**_~~`|>[x](y)<@1>` very long'.padEnd(32, 'W');
    const u = { ...h.user('100000000000000001'), username: longName, global_name: longName };
    const game = h.game;

    // Max out everything.
    for (const item of game.catalog.items) game.inventory.add(u.id, item.id, 9_999_999);
    for (const key of game.catalog.knownStats) if (!['level', 'prestige', 'daily_streak', 'net_worth', 'badges_unlocked', 'collectables_owned', 'completion_count', 'friends_count', 'work_stars', 'best_job_promotions'].includes(key)) game.stats.set(u.id, key, 99_999_999_999);
    game.users.update(u.id, { level: 9_999, prestige: 99, daily_streak: 999, wallet: 999_999_999_999_999, bank: 999_999_999_999_999, gems: 999_999_999, fish_tokens: 999_999_999, skin_fragments: 999_999_999, title: 'T'.repeat(32) });
    game.users.ensure(u.id, { username: longName, displayName: longName });
    game.progression.evaluate(u.id);
    for (let i = 0; i < 40; i++) game.titles.unlock(u.id, `Title number ${i} ${'z'.repeat(15)}`);
    for (let i = 0; i < 30; i++) {
        const other = h.user(String(200000000000000000n + BigInt(i)));
        game.users.ensure(other.id, { username: longName, displayName: longName });
        game.economy.credit(other.id, 1_000_000 + i);
        game.stats.set(other.id, 'beg_success', 15_000);
        game.progression.evaluate(other.id);
        game.progression.setLeaderboardBadge(other.id, 'beggar');
    }
    for (let i = 0; i < 20; i++) game.economy.log(u.id, { kind: 'x'.repeat(40), wallet: 999_999_999_999, bank: -999_999_999_999, items: game.catalog.items.slice(0, 6).map((it) => ({ id: it.id, qty: 9_999_999 })), currencies: { gems: 999, fish_tokens: 999, skin_fragments: 999 }, counterparty: '100000000000000009' });
    game.users.update(u.id, { lb_badge: 'beggar' });

    const run = async (name, opts) => (await h.command(u, name, opts)).calls[0].body.data;

    const bal = await run('balance');
    await h.click(u, findId(bal, 'bal:nw:'), bal);
    const ach = await run('achievements');
    assert.ok(await walkPages(h, u, ach, 'ach:p:') > 1);
    for (const f of ['done', 'todo']) await h.select(u, `ach:f:${u.id}`, [f], ach);
    const bl = await run('badges', { subcommand: 'list' });
    assert.ok(await walkPages(h, u, bl, 'bdgl:p:') > 1);
    const bm = await run('badges', { subcommand: 'manage' });
    await h.select(u, `bdgm:sel:${u.id}`, ['collector'], bm);
    await run('daily');
    await run('inventory');
    const inv = await run('inventory');
    await walkPages(h, u, inv, 'inv:page:');
    for (const c of ['coins', 'fish_tokens', 'skin_fragments', 'gems']) {
        const shop = await run('shop', { subcommand: 'view' });
        const view = (await h.select(u, `shop:cur:${u.id}`, [c], shop)).calls[0].body.data;
        await walkPages(h, u, view, 'shop:page:');
    }
    await walkPages(h, u, await run('craft'), 'craft:page:');
    const lb = await run('leaderboard');
    await walkPages(h, u, lb, 'lb:page:');
    const prof = await run('profile');
    for (const tab of ['work', 'gambling', 'cooldowns', 'effects']) await h.select(u, `prof:tab:${u.id}:${u.id}`, [tab], prof);
    const help = await run('help');
    for (const c of HELP_CATEGORIES) await h.select(u, `help:cat:${u.id}`, [c.id], help);
    await run('advancements', { subcommand: 'levels' });
    await run('advancements', { subcommand: 'prestige' });
    const mult = await run('multipliers');
    for (const kind of ['xp', 'luck', 'coins']) await h.select(u, `mult:kind:${u.id}`, [kind], mult);
    const log = await run('currencylog');
    await walkPages(h, u, log, 'log:page:', 5);
    for (const filter of Object.keys(LEDGER_FILTERS)) await h.select(u, `log:filter:${u.id}`, [filter], log);
    await run('title', { subcommand: 'list' });
    await run('work', { subcommand: 'list' });
    await run('item', { options: [{ type: 3, name: 'item', value: 'duct_tape' }] });
    await run('compare', { options: [{ type: 6, name: 'user', value: '200000000000000000' }], resolved: { users: { 200000000000000000: h.user('200000000000000000') } } });
    await run('premium');
    await run('adventure');

    // Earning and gambling screens at their largest: every prompt, result, timeout and animation frame.
    game.effects.setGodMode(u.id, 3_600_000);
    game.effects.grantPremium(u.id, 3_600_000);
    for (const effect of ['lucky', 'studious', 'energized', 'courage']) game.effects.apply(u.id, effect, 1_800_000);
    for (let i = 0; i < 6; i++) {
        await run('beg');
        for (const kind of ['dig', 'fish', 'hunt']) await run(kind);
        for (const name of ['search', 'crime']) {
            const prompt = await run(name);
            await h.click(u, findId(prompt, `${name}:pick:`), prompt);
        }
        await run(i % 2 ? 'search' : 'crime'); // left unanswered: its timeout edit is rendered below
        const hl = await run('highlow');
        await h.click(u, findId(hl, 'hl:guess:'), hl);
        await run('highlow');
        let meme = await run('postmemes');
        meme = (await h.select(u, findId(meme, 'pm:plat:'), [game.catalog.postmemes.platforms[i % 5].id], meme)).calls[0].body.data;
        meme = (await h.select(u, findId(meme, 'pm:style:'), [game.catalog.postmemes.styles[i % 5].id], meme)).calls[0].body.data;
        await h.click(u, findId(meme, 'pm:post:'), meme);
        await run('postmemes');
        const slot = await run('slots', { options: [{ type: 3, name: 'bet', value: 'max' }] });
        await run('snakeeyes', { options: [{ type: 3, name: 'bet', value: 'max' }] });
        await h.runFor(2_000);
        await h.click(u, findId(slot, 'sl:pay:'), slot);
        await h.runFor(62_000, 1_000);
    }
    const edits = h.api.calls.filter((c) => c.kind === 'edit').map((c) => allText(c.body));
    assert.ok(edits.some((t) => t.includes('expired high-low game')), 'high-low timeout rendered');
    assert.ok(edits.some((t) => /no meme got posted|moment passed/.test(t)), 'meme prompt timeout rendered');
    assert.ok(edits.some((t) => /nerves|hesitated|searched nowhere|nothing got searched/.test(t)), 'search/crime timeout rendered');
    assert.ok(edits.filter((t) => t.includes('Slot Machine')).length >= 18, 'every slot frame rendered');
    assert.ok(edits.some((t) => t.includes('Snake Eyes Game')), 'snake eyes result rendered');

    h.assertClean();
    assert.equal(h.api.problems.length, 0);
});
