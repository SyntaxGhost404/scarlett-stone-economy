import { cid, intArg } from '../framework/customId.js';
import { button, container, row, separator, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { fmt, inDays, possessive, safeName, ts, tree } from '../ui/format.js';
import { errorMessage, notYourMenu } from '../ui/messages.js';
import { itemLabel, rewardLines } from '../ui/views.js';
import { Colors } from '../ui/theme.js';

function optionLabel(catalog, option) {
    return option.items.map((it) => itemLabel(catalog, it.id, it.qty)).join(' + ');
}

function optionEmoji(catalog, option) {
    const item = catalog.itemById.get(option.items[0]?.id);
    return item ? emojis.partialOf(item) : emojis.uiPartial('gift');
}

/** The "pick one" section: two Choose buttons that turn into a green Claimed / grey disabled pair. */
function loginSection(app, ownerId, choice) {
    const { catalog } = app.game;
    return [
        text(`### Daily Login Rewards (pick one)\n${choice.options.map((o) => optionLabel(catalog, o)).join('\n')}`),
        separator(),
        row(...choice.options.map((o, i) => {
            const claimed = choice.chosen === i;
            return button({
                id: cid('daily', 'pick', ownerId, choice.day, i),
                label: claimed ? 'Claimed' : 'Choose',
                emoji: optionEmoji(catalog, o),
                style: claimed ? 'success' : 'secondary',
                disabled: choice.chosen !== null && choice.chosen !== undefined,
            });
        })),
    ];
}

function nextRewardLine(app, next) {
    if (!next) return null;
    const parts = rewardLines(app.game.catalog, { items: next.items, gems: next.gems });
    return `-# Next Item Reward: ${parts.join(', ')} ${inDays(next.days)}`;
}

export function dailyView(app, { ownerId, name, summary, choice }) {
    const earned = rewardLines(app.game.catalog, { coins: summary.coins, items: summary.milestone.items, gems: summary.milestone.gems });
    const lines = [
        `### ${possessive(safeName(name))} Daily Rewards`,
        'You Earned:',
        tree(earned.length ? earned : ['Nothing this time']),
        `-# Current Streak: **${fmt(summary.streak)}**`,
    ];
    if (summary.lostStreak) lines.push(`-# You lost your **${fmt(summary.lostStreak)}** day streak, so it starts again today.`);
    const next = nextRewardLine(app, summary.next);
    if (next) lines.push(next);
    return v2([
        container([text(lines.join('\n')), separator(), ...loginSection(app, ownerId, choice)], { accent: Colors.gold }),
    ]);
}

function claimedView(app, { ownerId, name, streak, nextAt, choice }) {
    const parts = [text(`### ${possessive(safeName(name))} Daily Rewards\nYou already claimed today's daily rewards.\n-# Next daily ${ts(nextAt)} · Current Streak: **${fmt(streak)}**`)];
    if (choice && choice.chosen === null) parts.push(separator(), ...loginSection(app, ownerId, choice));
    return v2([container(parts, { accent: Colors.neutral })], { ephemeral: true });
}

export const daily = {
    name: 'daily',
    description: 'Claim your daily coins, keep your streak and pick a login reward.',
    async run(ctx) {
        const result = ctx.app.game.rewards.claimDaily(ctx.userId);
        if (!result.ok) {
            const pending = result.choice && result.choice.chosen === null ? result.choice : null;
            return ctx.reply(claimedView(ctx.app, { ownerId: ctx.userId, name: ctx.displayName, streak: result.streak, nextAt: result.nextAt, choice: pending }));
        }
        return ctx.reply(dailyView(ctx.app, { ownerId: ctx.userId, name: ctx.displayName, summary: result, choice: result.choice }));
    },
    components: {
        async daily(ctx, { args }) {
            const [ownerId, rawDay, rawIndex] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'daily'));
            const day = intArg(rawDay, { fallback: -1 });
            const index = intArg(rawIndex, { max: 1 });
            const outcome = ctx.app.game.rewards.chooseLoginReward(ownerId, day, index);
            if (outcome.status === 'expired') return ctx.reply(errorMessage('This login reward has expired. Claim your next `/daily` to get a new choice.', 'Expired'));
            const choice = outcome.choice;
            const view = choice.summary
                ? dailyView(ctx.app, { ownerId, name: ctx.displayName, summary: choice.summary, choice })
                : v2([container(loginSection(ctx.app, ownerId, choice), { accent: Colors.gold })]);
            await ctx.update(view);
            if (outcome.status === 'claimed') await ctx.followUp(errorMessage('You already picked today\'s login reward.', 'Already claimed'));
        },
    },
};

function periodicCommand(kind, description, title) {
    return {
        name: kind,
        description,
        async run(ctx) {
            const result = ctx.app.game.rewards.claimPeriodic(ctx.userId, kind);
            const name = possessive(safeName(ctx.displayName));
            if (!result.ok) {
                return ctx.reply(v2([container([text(`### ${name} ${title}\nYou already claimed this one.\n-# Next ${kind} reward ${ts(result.nextAt)}`)], { accent: Colors.neutral })], { ephemeral: true }));
            }
            const lines = rewardLines(ctx.app.game.catalog, result.granted);
            const bonus = result.bonus ? `\n-# Includes a premium bonus of **${fmt(result.bonus)}** coins.` : '';
            return ctx.reply(v2([container([
                text(`### ${name} ${title}\nYou Earned:\n${tree(lines)}${bonus}`),
                separator(),
                text(`-# Next ${kind} reward ${ts(result.nextAt)}`),
            ], { accent: kind === 'weekly' ? Colors.warning : Colors.purple })]));
        },
    };
}

export const weekly = periodicCommand('weekly', 'Claim a big pile of coins once per week.', 'Weekly Rewards');
export const monthly = periodicCommand('monthly', 'Claim a huge reward once per month.', 'Monthly Rewards');
