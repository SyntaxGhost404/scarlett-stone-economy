import { opt } from '../framework/commands.js';
import { cid, intArg } from '../framework/customId.js';
import { button, container, row, separator, stringSelect, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, fmt, possessive, safeName, ts, tree } from '../ui/format.js';
import { cooldownMessage, errorMessage, expiredMessage, notYourMenu, successMessage } from '../ui/messages.js';
import { pagerRow, paginate } from '../ui/views.js';
import { Colors } from '../ui/theme.js';
import { namedChoices } from './choices.js';

const PER_PAGE = 5;
const V2_FLAG = 1 << 15;

function jobsView(app, { ownerId, page = 0 }) {
    const { game } = app;
    const shifts = game.jobs.totalShifts(ownerId);
    const user = game.users.get(ownerId);
    const entries = game.catalog.jobs.map((job) => {
        const unlocked = shifts >= job.requiredShifts;
        const current = user.job_id === job.id ? ' *(current job)*' : '';
        return `${emojis.ui(unlocked ? 'check' : 'cross')} ${job.emoji} **${job.name}**${current}\n${tree([
            `Shifts required per day: \`${job.dailyShifts}\``,
            `Time between shifts: \`${job.cooldown}m\``,
            `Total shifts to unlock: \`${fmt(job.requiredShifts)}\``,
            `Salary: \`${coins(job.salary)} per shift\` · Multiplier: \`+${job.multiplier}%\``,
        ])}`;
    });
    const pages = paginate(entries, { perPage: PER_PAGE, budget: 3300 });
    const current = Math.min(Math.max(0, page), pages.length - 1);
    const start = current * PER_PAGE;
    const pageJobs = game.catalog.jobs.slice(start, start + PER_PAGE).filter((j) => shifts >= j.requiredShifts && j.id !== user.job_id);
    const parts = [
        text(`### Available Jobs\n-# Jobs marked ${emojis.ui('cross')} are locked. You have worked **${fmt(shifts)}** shifts in total.`),
        separator(),
        text(pages[current].join('\n\n')),
        separator(),
        text(`-# Page ${current + 1} of ${pages.length}`),
    ];
    if (pageJobs.length && !user.job_id) {
        parts.push(row(stringSelect({
            id: cid('work', 'apply', ownerId),
            placeholder: 'Apply for a job on this page…',
            options: pageJobs.map((j) => ({ label: j.name, value: j.id, emoji: { name: j.emoji }, description: `${coins(j.salary)} per shift` })),
        })));
    }
    parts.push(pagerRow({
        back: cid('work', 'page', ownerId, current - 1, 'b'),
        refresh: cid('work', 'page', ownerId, current, 'r'),
        next: cid('work', 'page', ownerId, current + 1, 'n'),
        page: current,
        pages: pages.length,
    }));
    return v2([container(parts, { accent: Colors.info })]);
}

function hiredMessage(job) {
    return successMessage(
        `You now work as a **${job.emoji} ${job.name}**.\nWork with \`/work shift\`${job.dailyShifts ? ` at least **${job.dailyShifts}** time${job.dailyShifts === 1 ? '' : 's'} a day from tomorrow on, or you'll be fired` : ''}.\nYour salary starts at **${coins(job.salary)}** per shift.`,
        'You\'re hired!',
    );
}

function prompt(game) {
    if (game.kind === 'unscramble') return `Unscramble this word: **\`${game.prompt}\`**`;
    if (game.kind === 'spot') return `Quick! Click the ${game.prompt} before time runs out!`;
    return `Your boss asks: what is **${game.prompt}**?`;
}

function shiftView({ ownerId, sessionId, job, game, expiresAt, result }) {
    const lines = [`### Shift: ${job.emoji} ${job.name}`, prompt(game)];
    if (result) lines.push('', ...result.lines);
    else lines.push(`-# Answer ${ts(expiresAt)}.`);
    const buttonsRow = row(...game.options.map((option, i) => {
        let style = 'secondary';
        if (result && option === game.answer) style = 'success';
        else if (result && i === result.chosen && option !== game.answer) style = 'danger';
        const display = game.kind === 'spot' ? { emoji: { name: option } } : { label: option };
        return button({ id: cid('work', 'ans', ownerId, sessionId, i), ...display, style, disabled: Boolean(result) });
    }));
    const accent = !result ? Colors.info : result.success ? Colors.success : Colors.warning;
    return v2([container([text(lines.join('\n')), separator(), buttonsRow], { accent })]);
}

function infoView(app, ownerId, name) {
    const { game } = app;
    game.jobs.settle(ownerId);
    const user = game.users.get(ownerId);
    const job = user.job_id ? game.catalog.jobById.get(user.job_id) : null;
    const progress = game.jobs.progress(ownerId);
    const stars = progress.filter((p) => p.star).map((p) => game.catalog.jobById.get(p.job_id)).filter(Boolean);
    const lines = [`### ${possessive(safeName(name))} Work`];
    if (job) {
        const p = game.jobs.jobProgress(ownerId, job.id);
        const { promotionEvery, maxPromotions } = game.catalog.settings.work;
        lines.push(
            `Working as **${job.emoji} ${job.name}**`,
            tree([
                `Salary: **${coins(game.jobs.salaryFor(ownerId, job))}** per shift`,
                `Shifts today: **${user.job_shifts_today}**${job.dailyShifts ? ` / ${job.dailyShifts} required` : ''}`,
                `Promotions: **${p.promotions} / ${maxPromotions}**${p.promotions < maxPromotions ? ` · next in ${promotionEvery - (p.shifts % promotionEvery)} good shifts` : ''}`,
            ]),
        );
        const ready = game.cooldowns.readyAt(ownerId, 'work');
        lines.push(ready ? `-# Next shift ${ts(ready)}` : '-# You can work a shift right now with `/work shift`.');
    } else {
        lines.push('You are unemployed. Browse jobs with `/work list`.');
    }
    lines.push('', `**Total shifts:** ${fmt(game.jobs.totalShifts(ownerId))}`, `**Work stars:** ${stars.length ? stars.map((j) => `${emojis.ui('star')} ${j.name}`).join(', ') : 'none yet — max out promotions at a job to earn one'}`);
    return v2([container([text(lines.join('\n'))], { accent: Colors.info })]);
}

export const work = {
    name: 'work',
    description: 'Get a job, work shifts and climb the career ladder.',
    subcommands: {
        list: {
            description: 'Browse every job and its requirements.',
            async run(ctx) {
                await ctx.reply(jobsView(ctx.app, { ownerId: ctx.userId }));
            },
        },
        apply: {
            description: 'Apply for a job.',
            options: [opt.string('job', 'The job to apply for', { required: true, autocomplete: true })],
            async run(ctx) {
                const job = ctx.app.game.jobs.apply(ctx.userId, ctx.option('job'));
                await ctx.reply({ ...hiredMessage(job), ephemeral: false });
            },
        },
        resign: {
            description: 'Quit your current job.',
            async run(ctx) {
                const user = ctx.app.game.users.get(ctx.userId);
                const job = user.job_id ? ctx.app.game.catalog.jobById.get(user.job_id) : null;
                if (!job) return ctx.reply(errorMessage('You don\'t have a job to resign from.', 'Unemployed'));
                return ctx.reply(v2([container([
                    text(`### Resign?\nAre you sure you want to quit your job as **${job.emoji} ${job.name}**? Your promotions there are kept if you come back.`),
                    separator(),
                    row(button({ id: cid('work', 'resign', ctx.userId), label: 'Resign', style: 'danger' }), button({ id: cid('work', 'keep', ctx.userId), label: 'Cancel' })),
                ], { accent: Colors.warning })]));
            },
        },
        shift: {
            description: 'Work a shift to earn your salary.',
            async run(ctx) {
                const game = ctx.app.game;
                const r = game.jobs.startShift(ctx.userId);
                if (!r.ok) {
                    const user = game.users.get(ctx.userId);
                    const full = r.job.cooldown * 60_000;
                    return ctx.reply(cooldownMessage({ command: 'work shift', readyAt: r.readyAt, defaultMs: full, premiumMs: full / 2, isPremium: game.effects.isPremium(user) }));
                }
                await ctx.reply(shiftView({ ownerId: ctx.userId, sessionId: r.sessionId, job: r.job, game: r.game, expiresAt: r.expiresAt }));
                const { applicationId, token, userId } = ctx;
                ctx.app.later(r.expiresAt - game.now() + 500, async () => {
                    if (!game.sessions.take(r.sessionId, userId, 'work')) return;
                    const result = { success: false, chosen: -1, lines: ['😴 You fell asleep at your desk. No pay for this shift.'] };
                    await ctx.api.editOriginalResponse(applicationId, token, { flags: V2_FLAG, components: shiftView({ ownerId: userId, sessionId: r.sessionId, job: r.job, game: r.game, result }).components });
                });
            },
        },
        info: {
            description: 'See your job, promotions and work stars.',
            async run(ctx) {
                await ctx.reply(infoView(ctx.app, ctx.userId, ctx.displayName));
            },
        },
    },
    async autocomplete(ctx) {
        const game = ctx.app.game;
        const shifts = game.jobs.totalShifts(ctx.userId);
        const unlocked = game.catalog.jobs.filter((j) => shifts >= j.requiredShifts);
        await ctx.autocomplete(namedChoices(unlocked, ctx.focused.value, {
            keys: (j) => [j.name, j.id.replaceAll('_', ' ')],
            name: (j) => `${j.name} — ${j.salary.toLocaleString('en-US')} per shift`,
            value: (j) => j.id,
        }));
    },
    components: {
        async work(ctx, { action, args }) {
            const [ownerId, a1, a2] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'work'));
            const game = ctx.app.game;
            if (action === 'page') return ctx.update(jobsView(ctx.app, { ownerId, page: intArg(a1, { max: 100 }) }));
            if (action === 'apply') {
                const job = game.jobs.apply(ownerId, ctx.values[0]);
                await ctx.update(jobsView(ctx.app, { ownerId, page: 0 }));
                return ctx.followUp({ ...hiredMessage(job), ephemeral: true });
            }
            if (action === 'resign') {
                const job = game.jobs.resign(ownerId);
                return ctx.update(v2([container([text(`### Resigned\nYou quit your job as **${job.emoji} ${job.name}**. Find a new one with \`/work list\`.`)], { accent: Colors.neutral })]));
            }
            if (action === 'keep') return ctx.update(v2([container([text('### Still employed\nYou decided to keep your job.')], { accent: Colors.neutral })]));
            if (action === 'ans') {
                const r = game.jobs.finishShift(ownerId, a1, intArg(a2, { max: 9 }));
                if (!r) return ctx.reply(expiredMessage('work shift'));
                const lines = [];
                if (r.success) lines.push(`✅ Great work! You earned **${coins(r.pay)}**.`);
                else lines.push(`❌ Not quite${r.kind === 'spot' ? '' : `, the answer was **${r.answer}**`}. You still earned **${coins(r.pay)}** for showing up.`);
                if (r.dailyShifts) lines.push(`-# Shifts today: ${r.shiftsToday} / ${r.dailyShifts} required`);
                if (r.promoted) lines.push(`🎉 You got a **promotion**! Your salary is now **${coins(r.salary)}** per shift.`);
                if (r.star) lines.push(`${emojis.ui('star')} You earned a **work star** for mastering **${r.job.name}**!`);
                const gameData = { kind: r.kind, prompt: r.prompt, options: r.options, answer: r.answer };
                return ctx.update(shiftView({ ownerId, sessionId: a1, job: r.job, game: gameData, result: { success: r.success, chosen: r.chosen, lines } }));
            }
            return ctx.reply(expiredMessage('work'));
        },
    },
};
