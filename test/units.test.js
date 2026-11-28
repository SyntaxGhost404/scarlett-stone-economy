import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compact, escapeMarkdown, fmt, fmtProgress, percent, progressBar, duration } from '../src/ui/format.js';
import { emojis, EmojiRegistry, PROGRESS_PIECES, parseEmojiMarkup } from '../src/ui/emoji.js';
import { parseAmount } from '../src/game/amount.js';
import { parseDuration } from '../src/game/duration.js';
import { SLOT_SYMBOLS, SNAKE_EYES, slotPayout } from '../src/game/gambling.js';
import { validateCommands, toApplicationCommand } from '../src/framework/commands.js';
import { cid, parseCid, intArg } from '../src/framework/customId.js';
import { buildCommandSets } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const fakeEmoji = (name, i) => ({ id: String(1_000_000_000_000_000_000n + BigInt(i)), name, animated: false });

test('number formatting', () => {
    assert.equal(fmt(3920463860), '3,920,463,860');
    assert.equal(compact(100_000_000), '100M');
    assert.equal(compact(1_500), '1.5K');
    assert.equal(compact(999_950), '999.9K');
    assert.equal(compact(2_000_000_000_000), '2T');
    assert.equal(fmtProgress(10_000), '10,000');
    assert.equal(fmtProgress(100_000_000), '100M');
    assert.equal(percent(32, 98), 32);
    assert.equal(percent(5, 0), 100);
    assert.equal(duration(3_725_000), '1h 2m');
    assert.equal(escapeMarkdown('**bold**_x_ <@1>'), '\\*\\*bold\\*\\*\\_x\\_ \\<@1\\>');
});

test('progress bars match every example from the design spec (custom emoji pieces)', () => {
    const all = [...PROGRESS_PIECES.normal, ...PROGRESS_PIECES.alt].map(fakeEmoji);
    emojis.load(all, {});
    const bar = (c, t, opts) => progressBar(c, t, opts).match(/:(PB\w+):/g).map((m) => m.slice(1, -1)).join(' ');
    // /achievements (normal colour, any progress is visible)
    assert.equal(bar(1, 1, { minVisible: true }), 'PB1C PB2C PB2C PB2C PB3F');
    assert.equal(bar(7, 25, { minVisible: true }), 'PB1C PB2HF PB2E PB2E PB3E');
    assert.equal(bar(7, 250, { minVisible: true }), 'PB1HF PB2E PB2E PB2E PB3E');
    // /badges list (alternate colour while in progress)
    assert.equal(bar(0, 28, { alt: true }), 'PB1E PB2E PB2E PB2E PB3E');
    assert.equal(bar(32, 98, { alt: true }), 'PB1CB PB2HFB PB2E PB2E PB3E');
    assert.equal(bar(13, 420, { alt: true }), 'PB1E PB2E PB2E PB2E PB3E');
    assert.equal(bar(790, 10_000, { alt: true }), 'PB1HFB PB2E PB2E PB2E PB3E');
    assert.equal(bar(790, 15_000, { alt: true }), 'PB1HFB PB2E PB2E PB2E PB3E');
    assert.equal(bar(3186, 10_000, { alt: true }), 'PB1CB PB2HFB PB2E PB2E PB3E');
    assert.equal(bar(3186, 15_000, { alt: true }), 'PB1FB PB2E PB2E PB2E PB3E');
    assert.equal(bar(226, 10_000, { alt: true }), 'PB1E PB2E PB2E PB2E PB3E');
    // never full before completion
    assert.equal(bar(999, 1000), 'PB1C PB2C PB2C PB2C PB3HF');
    emojis.load([], {});
});

test('emoji registry: app emojis by name, overrides, fallbacks and all-or-nothing bar pieces', () => {
    const reg = new EmojiRegistry().load([{ id: '123456789012345678', name: 'Coin' }, { id: '223456789012345678', name: 'GemsAnimated', animated: true }], { Bank: '<:Bank:323456789012345678>' });
    assert.equal(reg.markup('Coin', '🪙'), '<:Coin:123456789012345678>');
    assert.equal(reg.markup('GemsAnimated', '💎'), '<a:GemsAnimated:223456789012345678>');
    assert.equal(reg.markup('Bank', '🏦'), '<:Bank:323456789012345678>');
    assert.equal(reg.markup('Missing', '❓'), '❓');
    assert.deepEqual(reg.partial('Coin', '🪙'), { id: '123456789012345678', name: 'Coin', animated: undefined });
    assert.deepEqual(reg.partial('Missing', '❓'), { name: '❓' });
    assert.equal(reg.barPiece(1, 'C'), '🟩', 'incomplete bar set falls back entirely');
    assert.deepEqual(parseEmojiMarkup('<a:x_y:123456789012345678>'), { id: '123456789012345678', name: 'x_y', animated: true });
    assert.ok(reg.missing().includes('PB1C'));
});

test('amount parser', () => {
    const ok = (s, available, expected) => assert.deepEqual(parseAmount(s, { available }).value, expected, s);
    ok('25000', 0, 25000);
    ok('25k', 0, 25000);
    ok('1.5m', 0, 1_500_000);
    ok('2,500', 0, 2500);
    ok('1e3', 0, 1000);
    ok('50%', 1001, 500);
    ok('half', 9, 4);
    ok('all', 77, 77);
    for (const bad of ['', 'abc', '-5', 'Infinity', 'NaN', '1..5', '0x10', '5%%', '101%']) assert.equal(parseAmount(bad, { available: 100 }).ok, false, bad);
    assert.equal(parseAmount('0', {}).reason, 'zero');
    assert.equal(parseAmount('all', { available: 0 }).reason, 'zero');
    assert.equal(parseAmount('2q', {}).ok, false);
    assert.equal(parseAmount('1e30', {}).reason, 'too_large');
});

test('duration parser', () => {
    assert.equal(parseDuration('1h30m'), 5_400_000);
    assert.equal(parseDuration('7d'), 7 * 86_400_000);
    assert.equal(parseDuration('2 weeks'), 14 * 86_400_000);
    assert.equal(parseDuration('permanent'), null);
    assert.equal(parseDuration('soon'), undefined);
    assert.equal(parseDuration('5 parsecs'), undefined);
});

test('slot machine and snake eyes return-to-player stay below 100%', () => {
    const total = SLOT_SYMBOLS.reduce((s, x) => s + x.weight, 0);
    let rtp = 0;
    for (const a of SLOT_SYMBOLS) for (const b of SLOT_SYMBOLS) for (const c of SLOT_SYMBOLS) {
        rtp += ((a.weight * b.weight * c.weight) / total ** 3) * slotPayout([a, b, c]).multiplier;
    }
    assert.ok(rtp > 0.9 && rtp < 1, `slots RTP ${rtp}`);
    const snake = (10 / 36) * SNAKE_EYES.one + (1 / 36) * SNAKE_EYES.both;
    assert.ok(snake > 0.9 && snake < 1, `snake eyes RTP ${snake}`);
    const [cherry, lemon] = SLOT_SYMBOLS;
    assert.equal(slotPayout([lemon, cherry, lemon]).kind, 'pair');
});

test('custom ids are compact, validated and parse back', () => {
    const id = cid('bal', 'wd', '100000000000000001', '100000000000000001', 'bal');
    assert.deepEqual(parseCid(id), { namespace: 'bal', action: 'wd', args: ['100000000000000001', '100000000000000001', 'bal'] });
    assert.throws(() => cid('x', 'y', 'a:b'));
    assert.throws(() => cid('x', 'y', 'z'.repeat(100)));
    assert.equal(intArg('7'), 7);
    assert.equal(intArg('-1'), 0);
    assert.equal(intArg('999', { max: 5 }), 5);
    assert.equal(intArg('abc', { fallback: 3 }), 3);
});

test('command validation catches documented violations', () => {
    const bad = [
        { name: 'Bad Name', description: 'x', type: 1 },
        { name: 'ok', description: '', type: 1 },
        { name: 'opts', description: 'x', type: 1, options: [{ type: 3, name: 'b', description: 'b' }, { type: 3, name: 'a', description: 'a', required: true }] },
        { name: 'mix', description: 'x', type: 1, options: [{ type: 1, name: 'sub', description: 's' }, { type: 3, name: 'v', description: 'v' }] },
    ];
    const problems = validateCommands(bad);
    assert.ok(problems.some((p) => p.includes('/Bad Name')));
    assert.ok(problems.some((p) => p.includes('/ok: description')));
    assert.ok(problems.some((p) => p.includes('required options must come before')));
    assert.ok(problems.some((p) => p.includes('cannot mix subcommands')));
    const json = toApplicationCommand({ name: 'x', description: 'y' }, { integrationTypes: [0] });
    assert.deepEqual(json.contexts, [0, 1], 'PRIVATE_CHANNEL dropped without user install');
});

test('command sets keep admin commands out of the global scope', () => {
    const config = loadConfig({ DISCORD_TOKEN: 't', ADMIN_GUILD_ID: '100000000000000777' });
    const sets = buildCommandSets(config, undefined, [0, 1]);
    assert.equal(sets[0].scope, 'global');
    assert.ok(!sets[0].commands.some((c) => ['grant', 'revoke', 'godmode'].includes(c.name)));
    assert.deepEqual(sets[1].commands.map((c) => c.name).sort(), ['godmode', 'grant', 'revoke']);
    assert.ok(sets[1].commands.every((c) => c.default_member_permissions === '0'));
    const dev = buildCommandSets(loadConfig({ DISCORD_TOKEN: 't', DEV_GUILD_ID: '100000000000000888', ADMIN_GUILD_ID: '100000000000000888' }), undefined, [0]);
    assert.equal(dev.length, 1);
    assert.ok(dev[0].commands.some((c) => c.name === 'grant'));
});

test('config validation reports every problem at once', () => {
    assert.throws(() => loadConfig({ DISCORD_TOKEN: '', ECONOMY_TIMEZONE: 'Mars/Base', SHARD_COUNT: '-2', STORE_URL: 'ftp://x' }), (err) => err.problems.length >= 4);
});
