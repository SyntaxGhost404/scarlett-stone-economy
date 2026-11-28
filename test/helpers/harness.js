import { openDatabase } from '../../src/db/database.js';
import { buildCatalog } from '../../src/game/catalog.js';
import { Game } from '../../src/game/index.js';
import { createRng, seededSource } from '../../src/game/rng.js';
import { TriviaSource } from '../../src/game/triviaSource.js';
import { loadConfig } from '../../src/config.js';
import { createApp } from '../../src/app.js';
import { emojis } from '../../src/ui/emoji.js';
import { setCurrencySymbol } from '../../src/ui/format.js';
import { validateMessageBody, validateModal } from '../../src/ui/validate.js';
import { Logger } from '../../src/logger.js';

export const APP_ID = '900000000000000001';
export const OWNER_ID = '900000000000000099';
export const GUILD_ID = '900000000000000500';
export const CHANNEL_ID = '900000000000000600';

let interactionCounter = 0;

/** Fake DiscordAPI that records every outgoing call and validates every payload against Discord's limits. */
export function createFakeApi() {
    const calls = [];
    const problems = [];
    let messageCounter = 0;
    const check = (where, body) => {
        for (const p of validateMessageBody(body)) problems.push(`${where}: ${p}`);
    };
    return {
        calls,
        problems,
        createInteractionResponse: async (id, token, body) => {
            if (body.type === 9) for (const p of validateModal(body.data)) problems.push(`modal: ${p}`);
            else if (body.type === 4 || body.type === 7) check(`callback ${body.type}`, body.data);
            calls.push({ kind: 'callback', id, body });
            return null;
        },
        editOriginalResponse: async (appId, token, body) => { check('edit', body); calls.push({ kind: 'edit', body }); return { id: 'original' }; },
        deleteOriginalResponse: async () => { calls.push({ kind: 'delete' }); return null; },
        createFollowup: async (appId, token, body) => { check('followup', body); calls.push({ kind: 'followup', body }); return { id: `m${++messageCounter}` }; },
        editFollowup: async (appId, token, messageId, body) => { check('editFollowup', body); calls.push({ kind: 'editFollowup', messageId, body }); return { id: messageId }; },
        sendDM: async (userId, body) => { check('dm', body); calls.push({ kind: 'dm', userId, body }); return true; },
    };
}

/** `seed: null` uses the production (crypto) random source instead of the seeded one. */
export function createHarness({ seed = 1, start = Date.parse('2026-11-28T12:00:00Z'), env = {}, appEmojis = [], emojiOverrides = {} } = {}) {
    let clock = start;
    const config = { ...loadConfig({ DISCORD_TOKEN: 'test-token', ADMIN_GUILD_ID: GUILD_ID, ...env }, { requireToken: false }), validatePayloads: 'strict' };
    const db = openDatabase(':memory:');
    const catalog = buildCatalog();
    const rng = seed === null ? createRng() : createRng(seededSource(seed));
    const game = new Game({ db, catalog, config, rng, now: () => clock });
    const api = createFakeApi();
    emojis.load(appEmojis, emojiOverrides);
    setCurrencySymbol(config.currencySymbol);
    const trivia = new TriviaSource({ mode: 'local', local: catalog.trivia, rng });
    const pending = [];
    const schedule = (ms, fn) => pending.push({ at: clock + ms, fn });
    const errors = [];
    const logger = new Logger({ level: 'warn', sink: (line, level) => { if (level === 'error') errors.push(line); } });
    const app = createApp({ config, game, api, logger, trivia, ownerIds: new Set([OWNER_ID]), applicationId: APP_ID, autoDeferMs: 0, schedule });

    const userObj = (id, name = `user${id.slice(-3)}`) => ({ id, username: name, global_name: name, discriminator: '0', bot: false });

    function base(user, type, data, extra = {}) {
        interactionCounter++;
        return {
            id: String(10_000_000_000_000_000n + BigInt(interactionCounter)),
            application_id: APP_ID,
            token: `token-${interactionCounter}`,
            type,
            data,
            guild_id: GUILD_ID,
            channel_id: CHANNEL_ID,
            member: { user, nick: null, roles: [], permissions: '0' },
            locale: 'en-US',
            app_permissions: '0',
            version: 1,
            ...extra,
        };
    }

    /** Message the last callback/edit produced (used as `interaction.message` for component clicks). */
    function lastMessage() {
        for (let i = api.calls.length - 1; i >= 0; i--) {
            const c = api.calls[i];
            if ((c.kind === 'callback' && (c.body.type === 4 || c.body.type === 7)) || c.kind === 'edit') {
                const body = c.kind === 'edit' ? c.body : c.body.data;
                return { id: 'message-1', channel_id: CHANNEL_ID, flags: body.flags ?? 0, components: body.components, embeds: body.embeds ?? [] };
            }
        }
        return { id: 'message-1', channel_id: CHANNEL_ID, flags: 0, components: [], embeds: [] };
    }

    async function run(raw) {
        const from = api.calls.length;
        const ctx = await app.handleInteraction(raw);
        return { ctx, calls: api.calls.slice(from) };
    }

    return {
        app,
        game,
        api,
        errors,
        /** Asserts that nothing failed silently: no logged errors and no invalid payloads. */
        assertClean() {
            if (errors.length || api.problems.length) throw new Error(`Unexpected problems:\n${[...errors, ...api.problems].join('\n')}`);
        },
        config,
        catalog,
        get now() { return clock; },
        advance(ms) { clock += ms; },
        /** Runs delayed UI tasks that are due (advancing the clock by `ms` first). */
        async runLater(ms = 0) {
            clock += ms;
            const from = api.calls.length;
            for (const task of pending.splice(0).sort((a, b) => a.at - b.at)) {
                if (task.at <= clock) await task.fn();
                else pending.push(task);
            }
            return api.calls.slice(from);
        },
        setTime(ms) { clock = ms; },
        /** Advances time in small steps, running delayed tasks as they fall due (including tasks they schedule). */
        async runFor(ms, step = 100) {
            const from = api.calls.length;
            for (let elapsed = 0; elapsed < ms; elapsed += step) await this.runLater(step);
            return api.calls.slice(from);
        },
        user: userObj,
        lastMessage,
        command(user, name, { options = [], subcommand, group, resolved } = {}) {
            let opts = options;
            if (subcommand) opts = [{ type: 1, name: subcommand, options }];
            if (group) opts = [{ type: 2, name: group, options: opts }];
            return run(base(user, 2, { id: '1', name, type: 1, options: opts, resolved }));
        },
        click(user, customId, message = lastMessage()) {
            return run(base(user, 3, { custom_id: customId, component_type: 2 }, { message }));
        },
        select(user, customId, values, message = lastMessage()) {
            return run(base(user, 3, { custom_id: customId, component_type: 3, values }, { message }));
        },
        submit(user, customId, fields, message = lastMessage()) {
            const components = Object.entries(fields).map(([id, value]) => {
                if (Array.isArray(value)) return { type: 18, component: { type: 22, custom_id: id, values: value } };
                if (typeof value === 'boolean') return { type: 18, component: { type: 23, custom_id: id, value } };
                return { type: 18, component: { type: 4, custom_id: id, value } };
            });
            return run(base(user, 5, { custom_id: customId, components }, { message }));
        },
        radio(user, customId, fields, message = lastMessage()) {
            const components = Object.entries(fields).map(([id, value]) => ({ type: 18, component: { type: 21, custom_id: id, value } }));
            return run(base(user, 5, { custom_id: customId, components }, { message }));
        },
        autocomplete(user, name, options) {
            return run(base(user, 4, { id: '1', name, type: 1, options }));
        },
    };
}

/** Collects all custom_ids in a component tree. */
export function customIds(components = []) {
    const out = [];
    const walk = (c) => {
        if (!c) return;
        if (c.custom_id) out.push(c.custom_id);
        (c.components ?? []).forEach(walk);
        if (c.accessory) walk(c.accessory);
        if (c.component) walk(c.component);
    };
    components.forEach(walk);
    return out;
}

/** Concatenates every text display / embed description in a payload. */
export function allText(body = {}) {
    const parts = [];
    const walk = (c) => {
        if (!c) return;
        if (c.type === 10) parts.push(c.content);
        if (c.label) parts.push(c.label);
        (c.components ?? []).forEach(walk);
        if (c.accessory) walk(c.accessory);
        if (c.component) walk(c.component);
    };
    (body.components ?? []).forEach(walk);
    for (const e of body.embeds ?? []) parts.push(e.title ?? '', e.description ?? '', ...(e.fields ?? []).map((f) => `${f.name}\n${f.value}`));
    if (body.content) parts.push(body.content);
    return parts.join('\n');
}

export const findId = (body, prefix) => customIds(body.components).find((id) => id.startsWith(prefix));

/** Finds a component (button, select, …) by custom_id anywhere in a payload. */
export function findComponent(body, customId) {
    let found = null;
    const walk = (c) => {
        if (!c || found) return;
        if (c.custom_id === customId) {
            found = c;
            return;
        }
        (c.components ?? []).forEach(walk);
        if (c.accessory) walk(c.accessory);
        if (c.component) walk(c.component);
    };
    (body.components ?? []).forEach(walk);
    return found;
}
