import { cid, intArg } from '../framework/customId.js';
import { container, row, separator, stringSelect, text, v2 } from '../ui/components.js';
import { fmt, fmtProgress, progressBar, tree } from '../ui/format.js';
import { notYourMenu } from '../ui/messages.js';
import { pagerRow, paginate, rewardLines } from '../ui/views.js';
import { Colors } from '../ui/theme.js';

const FILTERS = [
    { value: 'all', label: 'All' },
    { value: 'done', label: 'Completed' },
    { value: 'todo', label: 'In Progress' },
];
const PER_PAGE = 5;
const TEXT_BUDGET = 3400;

function entry(catalog, row0) {
    const a = row0.achievement;
    const bar = progressBar(row0.current, a.target, { minVisible: true });
    const lines = [...rewardLines(catalog, a.rewards ?? {}), `${bar} \` ${fmtProgress(row0.current)} / ${fmtProgress(a.target)} \``];
    return `**${a.name}**\n${tree(lines)}`;
}

export function achievementsView(app, { ownerId, filter = 'all', page = 0 }) {
    const { game } = app;
    const rows = game.progression.achievementRows(ownerId).filter((r) => (filter === 'done' ? r.completed : filter === 'todo' ? !r.completed : true));
    const pages = paginate(rows.map((r) => entry(game.catalog, r)), { perPage: PER_PAGE, budget: TEXT_BUDGET });
    const current = Math.min(Math.max(0, page), pages.length - 1);
    const body = pages[current].length ? pages[current].join('\n') : '-# Nothing to show here yet.';
    const completed = game.progression.achievementRows(ownerId).filter((r) => r.completed).length;

    return v2([
        container([
            text('### Achievements\n-# Complete these difficult achievements, if you can!'),
            separator(),
            text(body),
            separator(),
            text(`-# Page ${fmt(current + 1)} of ${fmt(pages.length)} · ${fmt(completed)}/${fmt(game.catalog.achievements.length)} completed`),
            row(stringSelect({
                id: cid('ach', 'f', ownerId),
                placeholder: 'Filter achievements',
                options: FILTERS.map((f) => ({ ...f, default: f.value === filter })),
            })),
            pagerRow({
                back: cid('ach', 'p', ownerId, filter, current - 1, 'b'),
                refresh: cid('ach', 'p', ownerId, filter, current, 'r'),
                next: cid('ach', 'p', ownerId, filter, current + 1, 'n'),
                page: current,
                pages: pages.length,
            }),
        ], { accent: Colors.gold }),
    ]);
}

export const achievements = {
    name: 'achievements',
    description: 'Track your achievements and their rewards.',
    async run(ctx) {
        await ctx.reply(achievementsView(ctx.app, { ownerId: ctx.userId }));
    },
    components: {
        async ach(ctx, { action, args }) {
            const [ownerId, rawFilter, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'achievements'));
            if (action === 'f') {
                const filter = FILTERS.some((f) => f.value === ctx.values[0]) ? ctx.values[0] : 'all';
                return ctx.update(achievementsView(ctx.app, { ownerId, filter, page: 0 }));
            }
            const filter = FILTERS.some((f) => f.value === rawFilter) ? rawFilter : 'all';
            return ctx.update(achievementsView(ctx.app, { ownerId, filter, page: intArg(rawPage, { max: 1000 }) }));
        },
    },
};
