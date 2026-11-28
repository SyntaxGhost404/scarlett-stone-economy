import { ComponentType, ErrorCodes, InteractionCallbackType as CB, InteractionType, MessageFlags } from '../discord/constants.js';
import { isDiscordError } from '../discord/errors.js';
import { PayloadValidationError, validateMessageBody, validateModal } from '../ui/validate.js';
import { silentLogger } from '../logger.js';
import { parseCid } from './customId.js';

/** Respond before Discord's 3 second deadline even if a handler is unexpectedly slow. */
const AUTO_DEFER_MS = 2_400;

export { UserError } from '../errors.js';

/**
 * Serialises a message descriptor into a Discord message body.
 * @param {{ v2?: boolean, components?: any[], content?: string, embeds?: any[], ephemeral?: boolean, allowedMentions?: object }} message
 * @param {{ edit?: boolean }} options `edit` drops flags that can only be set on creation.
 */
export function toMessageBody(message, { edit = false } = {}) {
    let flags = 0;
    if (message.v2) flags |= MessageFlags.IsComponentsV2;
    if (message.ephemeral && !edit) flags |= MessageFlags.Ephemeral;
    if (message.silent && !edit) flags |= MessageFlags.SuppressNotifications;
    const body = { allowed_mentions: message.allowedMentions ?? { parse: [] } };
    if (flags) body.flags = flags;
    if (message.v2) {
        body.components = message.components ?? [];
    } else {
        if (message.content !== undefined) body.content = message.content;
        if (message.embeds !== undefined) body.embeds = message.embeds;
        body.components = message.components ?? [];
    }
    return body;
}

function collectModalValues(components, out = new Map()) {
    for (const c of components ?? []) {
        if (c.type === ComponentType.Label && c.component) collectModalValues([c.component], out);
        else if (c.type === ComponentType.ActionRow) collectModalValues(c.components, out);
        else if (c.custom_id) {
            if (c.type === ComponentType.TextInput || c.type === ComponentType.RadioGroup) out.set(c.custom_id, c.value ?? null);
            else if (c.type === ComponentType.Checkbox) out.set(c.custom_id, Boolean(c.value));
            else out.set(c.custom_id, c.values ?? []);
        }
    }
    return out;
}

export class InteractionContext {
    /**
     * @param {object} raw Interaction payload from Discord.
     * @param {object} deps
     * @param {import('../discord/api.js').DiscordAPI} deps.api
     * @param {(body: object) => Promise<any>} [deps.sendInitial] Sends the initial callback (defaults to the REST callback).
     */
    constructor(raw, { api, app, logger = silentLogger, validation = 'warn', sendInitial, receivedAt = Date.now(), autoDeferMs = AUTO_DEFER_MS }) {
        this.raw = raw;
        this.api = api;
        this.app = app;
        this.logger = logger;
        this.validation = validation;
        this.sendInitialImpl = sendInitial ?? ((body) => api.createInteractionResponse(raw.id, raw.token, body));
        this.state = 'pending';
        this.deferredEphemeral = false;
        this.notices = [];
        this.receivedAt = receivedAt;

        const data = raw.data ?? {};
        let opts = data.options ?? [];
        if (opts[0]?.type === 2) {
            this.subcommandGroup = opts[0].name;
            opts = opts[0].options ?? [];
        }
        if (opts[0]?.type === 1) {
            this.subcommand = opts[0].name;
            opts = opts[0].options ?? [];
        }
        this.optionMap = new Map(opts.map((o) => [o.name, o]));
        this.modalValues = raw.type === InteractionType.ModalSubmit ? collectModalValues(data.components) : new Map();
        this.parsedId = data.custom_id ? parseCid(data.custom_id) : null;

        const needsResponse = raw.type !== InteractionType.Ping && raw.type !== InteractionType.ApplicationCommandAutocomplete;
        if (needsResponse && autoDeferMs > 0) {
            const wait = Math.max(0, autoDeferMs - (Date.now() - receivedAt));
            this.autoDeferTimer = setTimeout(() => void this.autoDefer(), wait);
            this.autoDeferTimer.unref?.();
        }
    }

    // ── Identity ─────────────────────────────────────────────────────────────
    get id() { return this.raw.id; }
    get token() { return this.raw.token; }
    get type() { return this.raw.type; }
    get data() { return this.raw.data ?? {}; }
    get applicationId() { return this.raw.application_id; }
    get guildId() { return this.raw.guild_id ?? null; }
    get channelId() { return this.raw.channel_id ?? this.raw.channel?.id ?? null; }
    get locale() { return this.raw.locale; }
    get member() { return this.raw.member ?? null; }
    get user() { return this.raw.member?.user ?? this.raw.user; }
    get userId() { return this.user.id; }
    get message() { return this.raw.message ?? null; }
    get displayName() {
        return this.raw.member?.nick ?? this.user.global_name ?? this.user.username;
    }

    get isCommand() { return this.type === InteractionType.ApplicationCommand; }
    get isComponent() { return this.type === InteractionType.MessageComponent; }
    get isModal() { return this.type === InteractionType.ModalSubmit; }
    get isAutocomplete() { return this.type === InteractionType.ApplicationCommandAutocomplete; }

    get commandName() { return this.data.name; }
    get commandPath() { return [this.data.name, this.subcommandGroup, this.subcommand].filter(Boolean).join(' '); }

    // ── Options ──────────────────────────────────────────────────────────────
    option(name, fallback = null) {
        const opt = this.optionMap.get(name);
        return opt === undefined || opt.value === undefined ? fallback : opt.value;
    }

    /** Resolved user (+ member) for a USER option, or null. */
    optionUser(name) {
        const id = this.option(name);
        if (!id) return null;
        const user = this.data.resolved?.users?.[id] ?? { id, username: 'unknown' };
        const member = this.data.resolved?.members?.[id] ?? null;
        return { ...user, displayName: member?.nick ?? user.global_name ?? user.username };
    }

    get focused() {
        for (const opt of this.optionMap.values()) if (opt.focused) return { name: opt.name, value: String(opt.value ?? '') };
        return { name: null, value: '' };
    }

    // ── Components / modals ──────────────────────────────────────────────────
    get customId() { return this.data.custom_id; }
    get values() { return this.data.values ?? []; }
    field(customId) {
        return this.modalValues.has(customId) ? this.modalValues.get(customId) : null;
    }

    /** Collects a progression notice (level up, achievement, …) shown after the main response. */
    notify(...items) {
        this.notices.push(...items.flat().filter(Boolean));
    }

    // ── Responses ────────────────────────────────────────────────────────────
    get acknowledged() {
        return this.state !== 'pending';
    }

    checkPayload(kind, body) {
        if (this.validation === 'off') return;
        const problems = kind === 'modal' ? validateModal(body) : validateMessageBody(body);
        if (!problems.length) return;
        const err = new PayloadValidationError(problems);
        if (this.validation === 'strict') throw err;
        this.logger.error(`Outgoing ${kind} payload for ${this.commandPath || this.customId} failed validation`, { problems });
    }

    async sendInitial(type, data, nextState) {
        if (this.state !== 'pending') throw new Error(`Interaction already acknowledged (state: ${this.state})`);
        this.state = nextState;
        clearTimeout(this.autoDeferTimer);
        try {
            await this.sendInitialImpl(data === undefined ? { type } : { type, data });
        } catch (err) {
            // A retried callback can report "already acknowledged" although the first attempt succeeded.
            if (isDiscordError(err, ErrorCodes.InteractionAlreadyAcknowledged)) return;
            this.state = 'failed';
            throw err;
        }
    }

    async autoDefer() {
        if (this.state !== 'pending') return;
        this.logger.warn(`Handler for ${this.commandPath || this.customId} is slow; auto-deferring`);
        const updateable = this.isComponent || (this.isModal && this.message);
        try {
            if (updateable) await this.sendInitial(CB.DeferredUpdateMessage, undefined, 'deferredUpdate');
            else await this.sendInitial(CB.DeferredChannelMessageWithSource, undefined, 'deferred');
        } catch (err) {
            this.logger.error('Auto-defer failed', err);
        }
    }

    /** Sends a new message as the response (or the deferred one / a follow-up when already acknowledged). */
    async reply(message) {
        if (this.state === 'deferred') {
            if (message.ephemeral && !this.deferredEphemeral) {
                // The loading message is public; replace it with an ephemeral follow-up.
                await this.api.deleteOriginalResponse(this.applicationId, this.token).catch(() => undefined);
                return this.followUp(message);
            }
            return this.editReply(message);
        }
        if (this.state !== 'pending') return this.followUp(message);
        const body = toMessageBody(message);
        this.checkPayload('message', body);
        await this.sendInitial(CB.ChannelMessageWithSource, body, 'replied');
        return null;
    }

    /** Edits the message the component is attached to. */
    async update(message) {
        if (this.state === 'deferredUpdate') return this.editReply(message);
        if (this.state !== 'pending') throw new Error(`Cannot update after acknowledging (${this.state})`);
        if (!this.isComponent && !(this.isModal && this.message)) return this.reply(message);
        const body = toMessageBody(message, { edit: true });
        this.checkPayload('message', body);
        await this.sendInitial(CB.UpdateMessage, body, 'updated');
        return null;
    }

    async defer({ ephemeral = false } = {}) {
        this.deferredEphemeral = ephemeral;
        await this.sendInitial(CB.DeferredChannelMessageWithSource, ephemeral ? { flags: MessageFlags.Ephemeral } : undefined, 'deferred');
    }

    async deferUpdate() {
        await this.sendInitial(CB.DeferredUpdateMessage, undefined, 'deferredUpdate');
    }

    async showModal(modalData) {
        this.checkPayload('modal', modalData);
        await this.sendInitial(CB.Modal, modalData, 'modal');
    }

    async autocomplete(choices) {
        if (this.state !== 'pending') return;
        const safe = choices.slice(0, 25).map((c) => ({ name: String(c.name).slice(0, 100), value: typeof c.value === 'string' ? c.value.slice(0, 100) : c.value }));
        await this.sendInitial(CB.ApplicationCommandAutocompleteResult, { choices: safe }, 'autocompleted');
    }

    /** Edits the original response (the reply, or the updated component message). */
    async editReply(message) {
        const body = toMessageBody(message, { edit: true });
        this.checkPayload('message', body);
        return this.api.editOriginalResponse(this.applicationId, this.token, body);
    }

    async followUp(message) {
        const body = toMessageBody(message);
        this.checkPayload('message', body);
        return this.api.createFollowup(this.applicationId, this.token, body);
    }

    dispose() {
        clearTimeout(this.autoDeferTimer);
    }
}
