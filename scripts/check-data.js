// Validates game data and command definitions without connecting to Discord.
import { loadConfig } from '../src/config.js';
import { buildCatalog } from '../src/game/catalog.js';
import { buildCommandSets } from '../src/app.js';

try {
    const catalog = buildCatalog();
    const config = loadConfig({ ...process.env, DISCORD_TOKEN: 'unused', ADMIN_GUILD_ID: process.env.ADMIN_GUILD_ID || '100000000000000000' }, { requireToken: false });
    const sets = buildCommandSets(config, undefined, [0, 1]);
    console.log(`✔ ${catalog.items.length} items, ${catalog.recipes.length} recipes, ${catalog.shop.length} shop listings`);
    console.log(`✔ ${catalog.achievements.length} achievements, ${catalog.badges.length} badges, ${catalog.jobs.length} jobs, ${catalog.adventures.length} adventure(s)`);
    for (const set of sets) console.log(`✔ ${set.commands.length} commands for ${set.scope}`);
} catch (err) {
    console.error(err.message);
    process.exit(1);
}
