// Registers slash commands without starting the bot.
//   npm run sync-commands            → sync when definitions changed (same rule as on boot)
//   npm run sync-commands -- --force → always overwrite
//   npm run sync-commands -- --print → print the JSON payloads only (no network)
import { loadConfig, loadDotEnv } from '../src/config.js';
import { Logger, registerSecret } from '../src/logger.js';
import { RestClient } from '../src/discord/rest.js';
import { DiscordAPI } from '../src/discord/api.js';
import { syncCommands } from '../src/framework/commands.js';
import { buildCommandSets } from '../src/app.js';
import { supportedIntegrationTypes } from '../src/bootstrap.js';
import { openDatabase, createKV } from '../src/db/database.js';

const args = new Set(process.argv.slice(2));
loadDotEnv();

if (args.has('--print')) {
    const config = loadConfig(process.env, { requireToken: false });
    for (const set of buildCommandSets(config, undefined, [0, 1])) {
        console.log(`# ${set.scope} (${set.commands.length} commands)`);
        console.log(JSON.stringify(set.commands, null, 2));
    }
    process.exit(0);
}

const config = loadConfig();
const logger = new Logger({ level: 'info' });
registerSecret(config.token);
const rest = new RestClient({ token: config.token, logger });
const api = new DiscordAPI(rest);
const db = openDatabase(config.databasePath, { logger });

try {
    const application = await api.getCurrentApplication();
    const sets = buildCommandSets(config, undefined, supportedIntegrationTypes(application));
    const results = await syncCommands({ api, applicationId: application.id, kv: createKV(db), mode: args.has('--force') ? 'force' : 'auto', sets, logger });
    for (const r of results) logger.info(`${r.scope}: ${r.changed ? 'updated' : 'already up to date'}`);
} catch (err) {
    logger.error('Command sync failed', err);
    process.exitCode = 1;
} finally {
    rest.destroy();
    db.close();
}
