import { balance, deposit, withdraw } from './balance.js';
import { achievements } from './achievements.js';
import { badges } from './badges.js';
import { daily, weekly, monthly } from './rewards.js';
import { beg, search, crime, dig, fish, hunt, postmemes, trivia, highlow } from './income.js';
import { slots, snakeeyes } from './gambling.js';
import { work } from './work.js';
import { inventory, item, use, shop, craft } from './items.js';
import { friends, compare, profile, leaderboard } from './social.js';
import { advancements, title, multipliers, currencylog } from './progress.js';
import { adventure } from './adventure.js';
import { help, premium } from './info.js';
import { grant, revoke, godmode } from './admin.js';

/** Every command module the bot registers. Admin modules set `admin: true` (guild-scoped, owner-only). */
export const commands = [
    balance, deposit, withdraw, leaderboard, multipliers, currencylog,
    beg, search, crime, dig, fish, hunt, postmemes, trivia, highlow, work, adventure,
    slots, snakeeyes,
    daily, weekly, monthly, achievements, badges, advancements,
    inventory, item, use, shop, craft,
    friends, compare, profile, title,
    help, premium,
    grant, revoke, godmode,
];
