import { InteractionContext } from './framework/context.js';
import { Router } from './framework/router.js';
import { toApplicationCommand, validateCommands } from './framework/commands.js';
import { noticesMessage } from './ui/views.js';
import { silentLogger } from './logger.js';
import { commands as allCommands } from './commands/index.js';

/**
 * Converts command modules into the registration sets: global (or the dev guild) plus the admin guild.
 * Admin commands are never registered globally.
 */
export function buildCommandSets(config, commands = allCommands, integrationTypes = [0]) {
    const regular = commands.filter((m) => !m.admin);
    const admin = commands.filter((m) => m.admin);
    const globalJson = regular.map((m) => toApplicationCommand(m, { integrationTypes, guildScoped: Boolean(config.devGuildId) }));
    const adminJson = admin.map((m) => toApplicationCommand(m, { guildScoped: true }));
    const problems = validateCommands([...globalJson, ...adminJson]);
    if (problems.length) throw new Error(`Invalid command definitions:\n${problems.join('\n')}`);
    const sets = [];
    if (config.devGuildId) {
        const devCommands = config.adminGuildId === config.devGuildId ? [...globalJson, ...adminJson] : globalJson;
        sets.push({ scope: `dev guild ${config.devGuildId}`, guildId: config.devGuildId, commands: devCommands });
    } else {
        sets.push({ scope: 'global', guildId: null, commands: globalJson });
    }
    if (config.adminGuildId && config.adminGuildId !== config.devGuildId) {
        sets.push({ scope: `admin guild ${config.adminGuildId}`, guildId: config.adminGuildId, commands: adminJson });
    }
    return sets;
}

/**
 * Builds the transport-independent application: routing, hooks and command definitions.
 * Gateway and HTTP transports both funnel raw interactions into `handleInteraction`.
 */
export function createApp({ config, game, api, logger = silentLogger, trivia, ownerIds = new Set(), applicationId, commands = allCommands, autoDeferMs, schedule }) {
    const app = {
        config,
        game,
        api,
        logger,
        trivia,
        applicationId,
        ownerIds,
        isOwner: (userId) => ownerIds.has(userId),
        timers: new Set(),
        /** Schedules best-effort UI follow-ups (e.g. "time's up" edits); cleared on shutdown. */
        later(ms, fn) {
            if (schedule) return schedule(ms, () => Promise.resolve().then(fn).catch((err) => logger.warn('Delayed task failed', { error: err.message })));
            const timer = setTimeout(() => {
                app.timers.delete(timer);
                Promise.resolve().then(fn).catch((err) => logger.warn('Delayed task failed', { error: err.message }));
            }, ms);
            timer.unref?.();
            app.timers.add(timer);
        },
    };

    const profileOf = (ctx) => ({ username: ctx.user.username, displayName: ctx.displayName, avatar: ctx.user.avatar ?? null });

    const router = new Router({
        logger,
        hooks: {
            beforeCommand(ctx) {
                game.recordCommand(ctx.userId, ctx.commandPath, profileOf(ctx));
            },
            beforeComponent(ctx) {
                game.users.ensure(ctx.userId, profileOf(ctx));
            },
            async after(ctx) {
                const notices = [...ctx.notices, ...game.progression.evaluate(ctx.userId)];
                const message = noticesMessage(game.catalog, notices);
                if (message) await ctx.followUp(message).catch((err) => logger.warn('Could not send progression notices', { error: err.message }));
            },
        },
    });
    for (const module of commands) router.register(module);
    app.router = router;

    app.commandSets = (integrationTypes) => buildCommandSets(config, commands, integrationTypes);

    /**
     * @param {object} raw Interaction payload
     * @param {{ sendInitial?: (body: object) => Promise<any> }} [options]
     */
    app.handleInteraction = async (raw, { sendInitial } = {}) => {
        const ctx = new InteractionContext(raw, {
            api,
            app,
            logger,
            validation: config.validatePayloads,
            sendInitial,
            ...(autoDeferMs !== undefined ? { autoDeferMs } : {}),
        });
        await router.handle(ctx);
        return ctx;
    };

    app.shutdown = () => {
        for (const timer of app.timers) clearTimeout(timer);
        app.timers.clear();
    };

    return app;
}
