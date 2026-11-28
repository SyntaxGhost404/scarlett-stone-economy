import { cid, intArg } from '../framework/customId.js';
import { button, classic, container, row, separator, stringSelect, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { fmt, fmtProgress, percent, progressBar } from '../ui/format.js';
import { notYourMenu } from '../ui/messages.js';
import { pagerRow, paginate } from '../ui/views.js';
import { Colors } from '../ui/theme.js';

const FILTERS = [
    { value: 'all', label: 'All' },
    { value: 'unlocked', label: 'Unlocked' },
    { value: 'locked', label: 'Not Unlocked' },
];
const PER_PAGE = 6;
const TEXT_BUDGET = 3400;
const TIER_NAME = { 1: 'Gold', 2: 'Platinum' };

function tierLine(prefix, tier) {
    // In-progress tiers use the alternate bar colour; completed tiers use the regular one.
    const bar = progressBar(tier.current, tier.target, { alt: !tier.met });
    return `${prefix} ${emojis.of(tier)} ${bar} \` ${percent(tier.current, tier.target)}% \` \` ${fmtProgress(tier.current)} / ${fmtProgress(tier.target)} \``;
}

function entry(app, badgeRow) {
    const { badge, tiers } = badgeRow;
    const upkeep = badge.upkeep ? (app.config.upkeepInfoUrl ? ` [(Upkeep Required)](${app.config.upkeepInfoUrl})` : ' (Upkeep Required)') : '';
    const lines = [`**${badge.name}**${upkeep}`];
    const perTierDescriptions = tiers.some((t) => t.description);
    if (perTierDescriptions) {
        for (const t of tiers) lines.push(`-# ${t.description ?? badge.description}`, tierLine(emojis.ui('reply'), t));
    } else {
        lines.push(`-# ${badge.description}`);
        tiers.forEach((t, i) => lines.push(tierLine(emojis.ui(i === tiers.length - 1 ? 'reply' : 'replyCont'), t)));
    }
    return lines.join('\n');
}

export function badgesListView(app, { ownerId, filter = 'all', page = 0 }) {
    const rows = app.game.progression.badgeRows(ownerId).filter((r) => (filter === 'unlocked' ? r.tier > 0 : filter === 'locked' ? r.tier === 0 : true));
    const pages = paginate(rows.map((r) => entry(app, r)), { perPage: PER_PAGE, budget: TEXT_BUDGET });
    const current = Math.min(Math.max(0, page), pages.length - 1);
    const body = pages[current].length ? pages[current].join('\n\n') : '-# Nothing to show here yet.';
    return v2([
        container([
            text('### Badges Progress\n-# Master the grind to earn badges. Each one boosts your coin multiplier!'),
            separator(),
            text(body),
            separator(),
            text(`-# Page ${fmt(current + 1)} of ${fmt(pages.length)}`),
            row(stringSelect({ id: cid('bdgl', 'f', ownerId), placeholder: 'Filter badges', options: FILTERS.map((f) => ({ ...f, default: f.value === filter })) })),
            pagerRow({
                back: cid('bdgl', 'p', ownerId, filter, current - 1, 'b'),
                refresh: cid('bdgl', 'p', ownerId, filter, current, 'r'),
                next: cid('bdgl', 'p', ownerId, filter, current + 1, 'n'),
                page: current,
                pages: pages.length,
            }),
        ], { accent: Colors.purple }),
    ]);
}

/** /badges manage — a classic embed with a select menu and action buttons (per the design spec). */
export function badgesManageView(app, { ownerId, selected = null }) {
    const { game } = app;
    const owned = game.progression.userBadges(ownerId);
    const user = game.users.get(ownerId);
    const index = owned.findIndex((b) => b.badge.id === selected);
    const sel = index === -1 ? null : owned[index];
    const icon = (b) => emojis.of(b.tierInfo);

    const all = owned.map(icon).join('') || 'None';
    const hidden = owned.filter((b) => b.hidden).map(icon).join('') || 'None';
    const lb = owned.find((b) => b.badge.id === user.lb_badge);

    const embed = {
        title: 'Manage your Badges',
        description: `**Badges:**\n${all}\n\n**Hidden Badges:**\n${hidden}\n\n**Leaderboards Badge**:\n${lb ? icon(lb) : 'None'}`,
        color: Colors.purple,
    };

    const options = owned.length
        ? owned.slice(0, 25).map((b) => ({
            label: `${b.badge.name}${b.badge.tiers.length > 1 ? ` (${TIER_NAME[b.tier]})` : ''}`,
            value: b.badge.id,
            emoji: emojis.partialOf(b.tierInfo),
            description: `${b.hidden ? 'Hidden from profile' : 'Shown on profile'}${b.badge.id === user.lb_badge ? ' · Leaderboard badge' : ''}`,
            default: b.badge.id === sel?.badge.id,
        }))
        : [{ label: 'You have not unlocked any badges yet', value: 'none' }];

    const selId = sel?.badge.id ?? '';
    return classic({
        embeds: [embed],
        components: [
            row(stringSelect({ id: cid('bdgm', 'sel', ownerId), placeholder: 'Select a badge', options, disabled: !owned.length })),
            row(
                button({ id: cid('bdgm', 'lb', ownerId, selId), label: 'Show in LBs', disabled: !sel || sel.badge.id === user.lb_badge }),
                button({ id: cid('bdgm', 'vis', ownerId, selId), label: sel?.hidden ? 'Show on Profile' : 'Hide on Profile', disabled: !sel }),
                button({ id: cid('bdgm', 'left', ownerId, selId), label: 'Move Left', disabled: !sel || index === 0 }),
                button({ id: cid('bdgm', 'right', ownerId, selId), label: 'Move Right', disabled: !sel || index === owned.length - 1 }),
            ),
        ],
    });
}

export const badges = {
    name: 'badges',
    description: 'View your badge progress or manage how badges are shown.',
    subcommands: {
        list: {
            description: 'See every badge and your progress towards it.',
            async run(ctx) {
                await ctx.reply(badgesListView(ctx.app, { ownerId: ctx.userId }));
            },
        },
        manage: {
            description: 'Reorder, hide or pick a leaderboard badge.',
            async run(ctx) {
                await ctx.reply(badgesManageView(ctx.app, { ownerId: ctx.userId }));
            },
        },
    },
    components: {
        async bdgl(ctx, { action, args }) {
            const [ownerId, rawFilter, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'badges list'));
            if (action === 'f') {
                const filter = FILTERS.some((f) => f.value === ctx.values[0]) ? ctx.values[0] : 'all';
                return ctx.update(badgesListView(ctx.app, { ownerId, filter, page: 0 }));
            }
            const filter = FILTERS.some((f) => f.value === rawFilter) ? rawFilter : 'all';
            return ctx.update(badgesListView(ctx.app, { ownerId, filter, page: intArg(rawPage, { max: 100 }) }));
        },
        async bdgm(ctx, { action, args }) {
            const [ownerId, badgeId] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'badges manage'));
            const progression = ctx.app.game.progression;
            if (action === 'sel') {
                const value = ctx.values[0];
                return ctx.update(badgesManageView(ctx.app, { ownerId, selected: value === 'none' ? null : value }));
            }
            if (badgeId) {
                if (action === 'lb') progression.setLeaderboardBadge(ownerId, badgeId);
                else if (action === 'vis') {
                    const current = progression.userBadges(ownerId).find((b) => b.badge.id === badgeId);
                    progression.setBadgeHidden(ownerId, badgeId, !current?.hidden);
                } else if (action === 'left') progression.moveBadge(ownerId, badgeId, -1);
                else if (action === 'right') progression.moveBadge(ownerId, badgeId, 1);
            }
            return ctx.update(badgesManageView(ctx.app, { ownerId, selected: badgeId || null }));
        },
    },
};

