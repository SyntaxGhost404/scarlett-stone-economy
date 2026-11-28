// Application emoji helper.
//   npm run emojis                 → list every emoji name the bot looks for and whether your app has it
//   npm run emojis -- upload <dir> → upload <dir>/<EmojiName>.(png|gif|webp|jpg) as application emojis
// Application emojis are owned by your app (up to 2000), need no permissions and render everywhere.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig, loadDotEnv } from '../src/config.js';
import { Logger, registerSecret } from '../src/logger.js';
import { RestClient } from '../src/discord/rest.js';
import { DiscordAPI } from '../src/discord/api.js';
import { buildCatalog } from '../src/game/catalog.js';
import { PROGRESS_PIECES, UI } from '../src/ui/emoji.js';
import { SLOT_SYMBOLS } from '../src/game/gambling.js';

const MIME = { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

function wantedNames() {
    const catalog = buildCatalog();
    const names = new Map();
    const add = (name, fallback, group) => { if (name && !names.has(name)) names.set(name, { fallback, group }); };
    for (const [name, fallback] of Object.values(UI)) add(name, fallback, 'ui');
    for (const name of [...PROGRESS_PIECES.normal, ...PROGRESS_PIECES.alt]) add(name, '(bar piece)', 'progress bar');
    for (const item of catalog.items) add(item.emojiName, item.emoji, 'items');
    for (const badge of catalog.badges) for (const tier of badge.tiers) add(tier.emojiName, tier.emoji, 'badges');
    for (const s of SLOT_SYMBOLS) add(s.emojiName, s.emoji, 'slots');
    for (let i = 1; i <= 6; i++) add(`Dice${i}`, `${i}️⃣`, 'dice');
    return names;
}

loadDotEnv();
const config = loadConfig();
const logger = new Logger({ level: 'info' });
registerSecret(config.token);
const rest = new RestClient({ token: config.token, logger });
const api = new DiscordAPI(rest);

try {
    const application = await api.getCurrentApplication();
    const { items = [] } = await api.listApplicationEmojis(application.id);
    const have = new Set(items.map((e) => e.name));
    const wanted = wantedNames();
    const [command, dir] = process.argv.slice(2);

    if (command === 'upload') {
        if (!dir || !fs.existsSync(dir)) throw new Error('Usage: npm run emojis -- upload <directory>');
        for (const file of fs.readdirSync(dir).sort()) {
            const ext = path.extname(file).toLowerCase();
            const name = path.basename(file, ext);
            if (!MIME[ext]) continue;
            if (!wanted.has(name)) { logger.warn(`Skipping ${file}: the bot does not use an emoji named "${name}"`); continue; }
            if (have.has(name)) { logger.info(`Skipping ${name}: already uploaded`); continue; }
            const data = fs.readFileSync(path.join(dir, file));
            if (data.length > 256 * 1024) { logger.warn(`Skipping ${file}: emojis must be at most 256 KiB`); continue; }
            await api.createApplicationEmoji(application.id, { name, image: `data:${MIME[ext]};base64,${data.toString('base64')}` });
            logger.info(`Uploaded ${name}`);
            await sleep(500);
        }
    } else {
        const groups = new Map();
        for (const [name, info] of wanted) {
            if (!groups.has(info.group)) groups.set(info.group, []);
            groups.get(info.group).push(`${have.has(name) ? '✔' : '·'} ${name.padEnd(26)} fallback ${info.fallback}`);
        }
        for (const [group, lines] of groups) console.log(`\n${group}\n${lines.join('\n')}`);
        const missing = [...wanted.keys()].filter((n) => !have.has(n));
        console.log(`\n${wanted.size - missing.length}/${wanted.size} custom emojis present. Progress bars switch to custom pieces only when all ${PROGRESS_PIECES.normal.length} regular pieces exist.`);
    }
} catch (err) {
    logger.error(err.message);
    process.exitCode = 1;
} finally {
    rest.destroy();
}
