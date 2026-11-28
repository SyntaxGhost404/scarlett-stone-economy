import crypto from 'node:crypto';
import { ApplicationIntegrationType, InteractionContextType, OptionType } from '../discord/constants.js';

const NAME_RE = /^[-_ʼ\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

/** Option builders producing raw application-command option JSON. */
export const opt = {
    string: (name, description, extra = {}) => ({ type: OptionType.String, name, description, ...extra }),
    integer: (name, description, extra = {}) => ({ type: OptionType.Integer, name, description, ...extra }),
    number: (name, description, extra = {}) => ({ type: OptionType.Number, name, description, ...extra }),
    boolean: (name, description, extra = {}) => ({ type: OptionType.Boolean, name, description, ...extra }),
    user: (name, description, extra = {}) => ({ type: OptionType.User, name, description, ...extra }),
};

/**
 * Converts a command module into the JSON accepted by "Bulk Overwrite Application Commands".
 * Modules declare either `run` or `subcommands` (and optionally `groups`).
 */
export function toApplicationCommand(module, { integrationTypes = [ApplicationIntegrationType.GuildInstall], guildScoped = false } = {}) {
    const json = { name: module.name, description: module.description, type: 1 };
    const options = [];
    for (const [groupName, group] of Object.entries(module.groups ?? {})) {
        options.push({
            type: OptionType.SubcommandGroup,
            name: groupName,
            description: group.description,
            options: Object.entries(group.subcommands).map(([name, sub]) => ({ type: OptionType.Subcommand, name, description: sub.description, options: sub.options ?? [] })),
        });
    }
    for (const [name, sub] of Object.entries(module.subcommands ?? {})) {
        options.push({ type: OptionType.Subcommand, name, description: sub.description, options: sub.options ?? [] });
    }
    if (!module.subcommands && !module.groups && module.options) options.push(...module.options);
    if (options.length) json.options = options;

    if (module.defaultMemberPermissions !== undefined) json.default_member_permissions = module.defaultMemberPermissions;
    if (!guildScoped) {
        const wanted = module.integrationTypes ?? [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall];
        const types = wanted.filter((t) => integrationTypes.includes(t));
        json.integration_types = types.length ? types : [ApplicationIntegrationType.GuildInstall];
        const contexts = module.contexts ?? [InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel];
        // PRIVATE_CHANNEL is only meaningful for user-installed commands.
        json.contexts = json.integration_types.includes(ApplicationIntegrationType.UserInstall)
            ? contexts
            : contexts.filter((c) => c !== InteractionContextType.PrivateChannel);
    }
    return json;
}

function checkOptions(path, options, problems, depth) {
    if (options.length > 25) problems.push(`${path}: at most 25 options`);
    const names = new Set();
    let sawOptional = false;
    for (const o of options) {
        const p = `${path} > ${o.name}`;
        if (!NAME_RE.test(o.name ?? '') || o.name !== o.name.toLowerCase()) problems.push(`${p}: invalid option name`);
        if (names.has(o.name)) problems.push(`${p}: duplicate option name`);
        names.add(o.name);
        if (!o.description || o.description.length > 100) problems.push(`${p}: description must be 1-100 characters`);
        if (o.type === OptionType.Subcommand || o.type === OptionType.SubcommandGroup) {
            if (depth >= (o.type === OptionType.SubcommandGroup ? 1 : 2)) problems.push(`${p}: invalid subcommand nesting`);
            if (o.type === OptionType.SubcommandGroup && (o.options ?? []).some((x) => x.type !== OptionType.Subcommand)) problems.push(`${p}: groups may only contain subcommands`);
            checkOptions(p, o.options ?? [], problems, depth + 1);
            continue;
        }
        if (o.required) {
            if (sawOptional) problems.push(`${p}: required options must come before optional ones`);
        } else sawOptional = true;
        if (o.choices) {
            if (o.autocomplete) problems.push(`${p}: autocomplete cannot be combined with choices`);
            if (o.choices.length > 25) problems.push(`${p}: at most 25 choices`);
            for (const c of o.choices) {
                if (!c.name || c.name.length > 100) problems.push(`${p}: choice names must be 1-100 characters`);
                if (typeof c.value === 'string' && c.value.length > 100) problems.push(`${p}: string choice values must be ≤100 characters`);
            }
        }
        if (o.min_length !== undefined && (o.min_length < 0 || o.min_length > 6000)) problems.push(`${p}: min_length must be 0-6000`);
        if (o.max_length !== undefined && (o.max_length < 1 || o.max_length > 6000)) problems.push(`${p}: max_length must be 1-6000`);
    }
}

/** Validates command JSON against the documented naming and structure rules. */
export function validateCommands(commands) {
    const problems = [];
    const names = new Set();
    for (const cmd of commands) {
        if (!NAME_RE.test(cmd.name ?? '') || cmd.name !== cmd.name.toLowerCase()) problems.push(`/${cmd.name}: invalid command name`);
        if (names.has(cmd.name)) problems.push(`/${cmd.name}: duplicate command name`);
        names.add(cmd.name);
        if (!cmd.description || cmd.description.length > 100) problems.push(`/${cmd.name}: description must be 1-100 characters`);
        const opts = cmd.options ?? [];
        const hasSub = opts.some((o) => o.type === OptionType.Subcommand || o.type === OptionType.SubcommandGroup);
        if (hasSub && opts.some((o) => o.type !== OptionType.Subcommand && o.type !== OptionType.SubcommandGroup)) {
            problems.push(`/${cmd.name}: cannot mix subcommands with regular options`);
        }
        checkOptions(`/${cmd.name}`, opts, problems, 0);
    }
    if (commands.length > 100) problems.push('at most 100 global slash commands');
    return problems;
}

export function hashCommands(commands) {
    return crypto.createHash('sha256').update(JSON.stringify(commands)).digest('hex');
}

/**
 * Pushes command definitions to Discord only when they changed since the last successful sync.
 * @returns {Promise<{ scope: string, changed: boolean }[]>}
 */
export async function syncCommands({ api, applicationId, kv, mode, sets, logger }) {
    const results = [];
    for (const { scope, guildId, commands } of sets) {
        const key = `commands:${applicationId}:${guildId ?? 'global'}`;
        const hash = hashCommands(commands);
        if (mode === 'off') {
            results.push({ scope, changed: false });
            continue;
        }
        if (mode !== 'force' && kv.get(key) === hash) {
            logger.debug(`Commands for ${scope} are up to date`);
            results.push({ scope, changed: false });
            continue;
        }
        if (guildId) await api.bulkOverwriteGuildCommands(applicationId, guildId, commands);
        else await api.bulkOverwriteGlobalCommands(applicationId, commands);
        kv.set(key, hash);
        logger.info(`Synced ${commands.length} command(s) to ${scope}`);
        results.push({ scope, changed: true });
    }
    return results;
}
