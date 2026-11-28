import { ConfigError, loadConfig, loadDotEnv } from './config.js';
import { Logger, registerSecret } from './logger.js';
import { RestClient } from './discord/rest.js';
import { DiscordAPI } from './discord/api.js';
import { GatewayManager } from './discord/gateway/manager.js';
import { HttpInteractionServer } from './discord/http.js';
import { openDatabase } from './db/database.js';
import { buildCatalog, CatalogError } from './game/catalog.js';
import { Game } from './game/index.js';
import { TriviaSource } from './game/triviaSource.js';
import { syncCommands } from './framework/commands.js';
import { emojis, EmojiRegistry } from './ui/emoji.js';
import { setCurrencySymbol } from './ui/format.js';
import { createApp } from './app.js';
import { startScheduler } from './scheduler.js';
import { presenceFor, resolveOwners, supportedIntegrationTypes } from './bootstrap.js';

async function main() {
    loadDotEnv();
    let config;
    try {
        config = loadConfig();
    } catch (err) {
        if (err instanceof ConfigError) {
            console.error(err.message);
            process.exit(1);
        }
        throw err;
    }

    const logger = new Logger({ level: config.logLevel, format: config.logFormat });
    registerSecret(config.token);
    setCurrencySymbol(config.currencySymbol);

    let catalog;
    try {
        catalog = buildCatalog();
    } catch (err) {
        if (err instanceof CatalogError) {
            logger.error(err.message);
            process.exit(1);
        }
        throw err;
    }

    const db = openDatabase(config.databasePath, { logger });
    const game = new Game({ db, catalog, config });
    logger.info(`Database ready at ${config.databasePath}`);

    let shuttingDown = false;
    let gateway = null;
    let server = null;
    let scheduler = null;
    let app = null;
    const rest = new RestClient({
        token: config.token,
        logger: logger.child({ component: 'rest' }),
        onInvalidToken: () => {
            logger.error('Discord rejected the bot token (401). Check DISCORD_TOKEN.');
            void shutdown(1);
        },
    });
    const api = new DiscordAPI(rest);

    async function shutdown(code = 0) {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info('Shutting down…');
        scheduler?.stop();
        gateway?.destroy();
        await server?.stop().catch(() => undefined);
        app?.shutdown();
        rest.destroy();
        try {
            db.close();
        } catch {
            /* already closed */
        }
        process.exit(code);
    }
    process.once('SIGINT', () => void shutdown(0));
    process.once('SIGTERM', () => void shutdown(0));
    process.on('unhandledRejection', (err) => logger.error('Unhandled promise rejection', err));
    process.on('uncaughtException', (err) => {
        logger.error('Uncaught exception', err);
        void shutdown(1);
    });

    const application = await api.getCurrentApplication();
    const ownerIds = resolveOwners(application, config.ownerIds);
    logger.info(`Logged in as application ${application.name} (${application.id}); ${ownerIds.size} bot admin(s)`);

    try {
        const { items = [] } = await api.listApplicationEmojis(application.id);
        emojis.load(items, EmojiRegistry.readOverrides(config.emojiFile));
        logger.info(`Loaded ${items.length} application emoji(s); missing names fall back to Unicode`);
    } catch (err) {
        emojis.load([], {});
        logger.warn('Could not load application emojis; using Unicode fallbacks', { error: err.message });
    }

    const trivia = new TriviaSource({ mode: config.triviaSource, local: catalog.trivia, rng: game.rng, logger });
    app = createApp({ config, game, api, logger, trivia, ownerIds, applicationId: application.id });

    const sets = app.commandSets(supportedIntegrationTypes(application));
    if (!config.adminGuildId) logger.warn('ADMIN_GUILD_ID is not set: /grant, /revoke and /godmode are not registered.');
    await syncCommands({ api, applicationId: application.id, kv: game.kv, mode: config.commandSync, sets, logger });

    const handle = (raw, options) => app.handleInteraction(raw, options).catch((err) => logger.error('Interaction pipeline failed', err));

    if (config.interactionsMode === 'http') {
        server = new HttpInteractionServer({
            port: config.httpPort,
            publicKeyHex: config.publicKey,
            logger,
            onInteraction: (raw, respond) => handle(raw, {
                sendInitial: async (body) => {
                    if (!respond(body)) await api.createInteractionResponse(raw.id, raw.token, body);
                },
            }),
        });
        await server.start();
    } else {
        gateway = new GatewayManager({
            api,
            token: config.token,
            intents: 0, // Interactions need no intents; no privileged data is requested.
            shardCount: config.shardCount,
            presence: presenceFor(config),
            logger: logger.child({ component: 'gateway' }),
        });
        gateway.on('dispatch', ({ t, d }) => {
            if (t === 'INTERACTION_CREATE') void handle(d);
        });
        gateway.on('fatal', (err) => {
            logger.error(`Fatal gateway error: ${err.message}`);
            void shutdown(1);
        });
        await gateway.start();
    }

    scheduler = startScheduler({ game, api, logger, trivia, config });
    logger.info(`Ready (${config.interactionsMode} mode)`);
}

main().catch((err) => {
    console.error('Failed to start:', err);
    process.exit(1);
});
