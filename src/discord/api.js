import { ErrorCodes } from './constants.js';
import { isDiscordError } from './errors.js';

/** Thin, typed wrappers around the raw HTTP endpoints the bot uses. */
export class DiscordAPI {
    /** @param {import('./rest.js').RestClient} rest */
    constructor(rest) {
        this.rest = rest;
        this.dmChannels = new Map();
    }

    // ── Application ──────────────────────────────────────────────────────────
    getCurrentApplication() {
        return this.rest.get('/applications/@me');
    }

    getGatewayBot() {
        return this.rest.get('/gateway/bot');
    }

    listApplicationEmojis(applicationId) {
        return this.rest.get(`/applications/${applicationId}/emojis`);
    }

    createApplicationEmoji(applicationId, { name, image }) {
        return this.rest.post(`/applications/${applicationId}/emojis`, { body: { name, image } });
    }

    // ── Commands ─────────────────────────────────────────────────────────────
    getGlobalCommands(applicationId) {
        return this.rest.get(`/applications/${applicationId}/commands`);
    }

    bulkOverwriteGlobalCommands(applicationId, commands) {
        return this.rest.put(`/applications/${applicationId}/commands`, { body: commands });
    }

    bulkOverwriteGuildCommands(applicationId, guildId, commands) {
        return this.rest.put(`/applications/${applicationId}/guilds/${guildId}/commands`, { body: commands });
    }

    // ── Interactions ─────────────────────────────────────────────────────────
    createInteractionResponse(interactionId, token, body, { withResponse = false } = {}) {
        return this.rest.post(`/interactions/${interactionId}/${token}/callback`, {
            body,
            query: withResponse ? { with_response: true } : undefined,
            auth: false,
        });
    }

    editOriginalResponse(applicationId, token, body) {
        return this.rest.patch(`/webhooks/${applicationId}/${token}/messages/@original`, { body, auth: false });
    }

    deleteOriginalResponse(applicationId, token) {
        return this.rest.delete(`/webhooks/${applicationId}/${token}/messages/@original`, { auth: false });
    }

    createFollowup(applicationId, token, body) {
        return this.rest.post(`/webhooks/${applicationId}/${token}`, { body, auth: false });
    }

    editFollowup(applicationId, token, messageId, body) {
        return this.rest.patch(`/webhooks/${applicationId}/${token}/messages/${messageId}`, { body, auth: false });
    }

    // ── Users / DMs ──────────────────────────────────────────────────────────
    async getDMChannelId(userId) {
        const cached = this.dmChannels.get(userId);
        if (cached) return cached;
        const channel = await this.rest.post('/users/@me/channels', { body: { recipient_id: userId } });
        if (this.dmChannels.size > 5000) this.dmChannels.delete(this.dmChannels.keys().next().value);
        this.dmChannels.set(userId, channel.id);
        return channel.id;
    }

    createMessage(channelId, body) {
        return this.rest.post(`/channels/${channelId}/messages`, { body });
    }

    /**
     * Sends a DM. Returns false (instead of throwing) when the user does not accept DMs from the bot.
     */
    async sendDM(userId, body) {
        try {
            const channelId = await this.getDMChannelId(userId);
            await this.createMessage(channelId, body);
            return true;
        } catch (err) {
            if (isDiscordError(err, ErrorCodes.CannotSendMessagesToUser) || isDiscordError(err, ErrorCodes.UnknownChannel)) {
                this.dmChannels.delete(userId);
                return false;
            }
            throw err;
        }
    }
}
