import { ApplicationIntegrationType } from './discord/constants.js';

/** Bot admins: the application owner (or team owner + admin/developer members) plus OWNER_IDS. */
export function resolveOwners(application, extraIds = []) {
    const ids = new Set(extraIds);
    const team = application.team;
    if (team) {
        if (team.owner_user_id) ids.add(team.owner_user_id);
        for (const member of team.members ?? []) {
            // membership_state 2 = accepted; roles per the Teams documentation.
            if (member.membership_state === 2 && ['admin', 'developer'].includes(member.role)) ids.add(member.user.id);
        }
    } else if (application.owner?.id) {
        ids.add(application.owner.id);
    }
    return ids;
}

/** Installation contexts enabled for the app in the Developer Portal (registering others would fail). */
export function supportedIntegrationTypes(application) {
    const config = application.integration_types_config;
    if (!config || typeof config !== 'object') return [ApplicationIntegrationType.GuildInstall];
    const types = Object.keys(config).map(Number).filter((n) => n === 0 || n === 1);
    return types.length ? types : [ApplicationIntegrationType.GuildInstall];
}

/** Presence shown under the bot's name (custom status). */
export function presenceFor(config) {
    return {
        since: null,
        activities: [{ name: 'Custom Status', type: 4, state: config.presence.text }],
        status: config.presence.status,
        afk: false,
    };
}
