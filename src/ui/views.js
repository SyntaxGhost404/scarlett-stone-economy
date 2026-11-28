import { button, container, row, separator, text, v2 } from './components.js';
import { emojis } from './emoji.js';
import { coins, fmt, escapeMarkdown } from './format.js';
import { Colors } from './theme.js';
import { CURRENCIES } from '../game/data/shop.js';

/** "1 🩹 Duct Tape" */
export function itemLabel(catalog, id, qty) {
    const item = catalog.itemById.get(id);
    if (!item) return `${fmt(qty)} ${id}`;
    return `${fmt(qty)} ${emojis.of(item)} ${item.name}`;
}

export function currencyLabel(currency, amount) {
    if (currency === 'coins') return coins(amount);
    const info = CURRENCIES[currency];
    return `${emojis.ui(info.emoji)} ${fmt(amount)} ${info.name}`;
}

/** Lines describing a rewards/granted bundle, e.g. for reply trees. */
export function rewardLines(catalog, rewards) {
    const lines = [];
    if (rewards.coins) lines.push(coins(rewards.coins));
    for (const it of rewards.items ?? []) lines.push(itemLabel(catalog, it.id, it.qty));
    for (const c of ['gems', 'fish_tokens', 'skin_fragments']) if (rewards[c]) lines.push(currencyLabel(c, rewards[c]));
    if (rewards.title) lines.push(`'${escapeMarkdown(rewards.title)}' Title`);
    return lines;
}

/** Fills {coins}, {item}, {fine} placeholders in flavour text. */
export function fill(catalog, template, { coins: amount = 0, item, fine = 0 } = {}) {
    return template
        .replaceAll('{coins}', `**${coins(amount)}**`)
        .replaceAll('{fine}', `**${coins(fine)}**`)
        .replaceAll('{item}', item ? `**${itemLabel(catalog, item.id, item.qty)}**` : 'something');
}

/** Footer line describing a coin multiplier bonus. */
export function multiplierLine(result) {
    if (!result?.bonus) return null;
    return `-# Multiplier bonus: +${result.percent}% (${coins(result.bonus)})`;
}

const TIER_NAME = { 1: 'Gold', 2: 'Platinum' };

/**
 * Renders progression notices (level-ups, achievements, badges) as one ephemeral Components V2 card.
 * Stays inside the 4000-character text budget by summarising overflow.
 */
export function noticesMessage(catalog, notices) {
    const blocks = [];
    for (const n of notices) {
        if (n.type === 'level') {
            const lines = rewardLines(catalog, n.granted);
            if (n.bankGain > 0) lines.push(`${emojis.ui('bank')} +${fmt(n.bankGain)} bank space`);
            for (const t of n.titles) lines.push(`'${escapeMarkdown(t)}' Title`);
            blocks.push(`### ${emojis.ui('level')} Level up!\nYou went from level **${fmt(n.from)}** to **${fmt(n.to)}**.${lines.length ? `\n${lines.map((l) => `- ${l}`).join('\n')}` : ''}`);
        } else if (n.type === 'achievement') {
            const lines = rewardLines(catalog, n.granted);
            blocks.push(`### ${emojis.ui('trophy')} Achievement unlocked\n**${n.achievement.name}**${lines.length ? `\n${lines.map((l) => `- ${l}`).join('\n')}` : ''}`);
        } else if (n.type === 'badge') {
            const tier = n.badge.tiers.find((t) => t.tier === n.tier) ?? n.badge.tiers[0];
            const icon = emojis.of(tier);
            const tierName = n.badge.tiers.length > 1 ? ` (${TIER_NAME[n.tier]})` : '';
            const text0 = {
                gained: `### ${icon} New badge\n**${n.badge.name}**${tierName}`,
                upgraded: `### ${icon} Badge upgraded\n**${n.badge.name}** is now **${TIER_NAME[n.tier]}**!`,
                downgraded: `### ${icon} Badge downgraded\n**${n.badge.name}** dropped to **${TIER_NAME[n.tier]}** because its requirement is no longer met.`,
                lost: `### ${emojis.ui('warning')} Badge lost\n**${n.badge.name}** was removed because you no longer meet its requirement.`,
            }[n.change];
            blocks.push(text0);
        }
    }
    if (!blocks.length) return null;
    const parts = [];
    let used = 0;
    let skipped = 0;
    for (const block of blocks) {
        if (used + block.length > 3600) {
            skipped++;
            continue;
        }
        if (parts.length) parts.push(separator({ divider: false }));
        parts.push(text(block));
        used += block.length;
    }
    if (skipped) parts.push(text(`-# …and ${skipped} more update${skipped === 1 ? '' : 's'}.`));
    const accent = notices.some((n) => n.type === 'badge' && (n.change === 'lost' || n.change === 'downgraded')) ? Colors.warning : Colors.gold;
    return v2([container(parts, { accent })], { ephemeral: true });
}

/**
 * Splits rendered entries into pages that respect both a per-page count and a character budget,
 * so pages never exceed Discord's 4000-character text limit no matter how long emoji markup is.
 */
export function paginate(entries, { perPage, budget }) {
    const pages = [];
    let current = [];
    let size = 0;
    for (const entry of entries) {
        const length = entry.length + 2;
        if (current.length && (current.length >= perPage || size + length > budget)) {
            pages.push(current);
            current = [];
            size = 0;
        }
        current.push(entry);
        size += length;
    }
    if (current.length || !pages.length) pages.push(current);
    return pages;
}

/** Back / refresh / next row used by paginated views. */
export function pagerRow({ back, refresh, next, page, pages }) {
    return row(
        button({ id: back, label: 'Back', disabled: page <= 0 }),
        button({ id: refresh, emoji: emojis.uiPartial('refresh') }),
        button({ id: next, label: 'Next', disabled: page >= pages - 1 }),
    );
}
