import { cid } from '../framework/customId.js';
import { classic, container, row, separator, stringSelect, text, v2 } from '../ui/components.js';
import { ts } from '../ui/format.js';
import { notYourMenu } from '../ui/messages.js';
import { Colors } from '../ui/theme.js';

export const HELP_CATEGORIES = [
    { id: 'economy', label: 'Economy', emoji: '🏦', commands: ['balance', 'deposit', 'withdraw', 'leaderboard', 'multipliers', 'currencylog'] },
    { id: 'income', label: 'Income', emoji: '💸', commands: ['beg', 'search', 'crime', 'dig', 'fish', 'hunt', 'postmemes', 'trivia', 'highlow', 'work', 'adventure'] },
    { id: 'gambling', label: 'Gambling', emoji: '🎰', commands: ['slots', 'snakeeyes'] },
    { id: 'rewards', label: 'Rewards', emoji: '🎁', commands: ['daily', 'weekly', 'monthly', 'achievements', 'badges', 'advancements'] },
    { id: 'items', label: 'Items', emoji: '🎒', commands: ['inventory', 'item', 'use', 'shop', 'craft'] },
    { id: 'social', label: 'Social', emoji: '🤝', commands: ['friends', 'compare', 'profile', 'title'] },
    { id: 'info', label: 'Info', emoji: 'ℹ️', commands: ['help', 'premium'] },
];

function commandLines(router, names) {
    const lines = [];
    for (const name of names) {
        const module = router.commands.get(name);
        if (!module) continue;
        if (module.subcommands || module.groups) {
            for (const [sub, def] of Object.entries(module.subcommands ?? {})) lines.push(`\`/${name} ${sub}\` — ${def.description}`);
            for (const [group, g] of Object.entries(module.groups ?? {})) {
                for (const [sub, def] of Object.entries(g.subcommands)) lines.push(`\`/${name} ${group} ${sub}\` — ${def.description}`);
            }
        } else lines.push(`\`/${name}\` — ${module.description}`);
    }
    return lines;
}

function helpView(app, { ownerId, category = 'economy' }) {
    const cat = HELP_CATEGORIES.find((c) => c.id === category) ?? HELP_CATEGORIES[0];
    return classic({
        embeds: [{
            title: `${cat.emoji} ${cat.label} commands`,
            description: commandLines(app.router, cat.commands).join('\n') || 'No commands here yet.',
            color: Colors.brand,
            footer: { text: 'Pick another category from the menu below.' },
        }],
        components: [row(stringSelect({
            id: cid('help', 'cat', ownerId),
            placeholder: 'Choose a category',
            options: HELP_CATEGORIES.map((c) => ({ label: c.label, value: c.id, emoji: { name: c.emoji }, default: c.id === cat.id })),
        }))],
    });
}

export const help = {
    name: 'help',
    description: 'Learn what every command does.',
    async run(ctx) {
        await ctx.reply(helpView(ctx.app, { ownerId: ctx.userId }));
    },
    components: {
        async help(ctx, { args }) {
            const [ownerId] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'help'));
            return ctx.update(helpView(ctx.app, { ownerId, category: ctx.values[0] }));
        },
    },
};

export const premium = {
    name: 'premium',
    description: 'Check your Premium status and perks.',
    async run(ctx) {
        const game = ctx.app.game;
        const user = game.users.get(ctx.userId);
        const active = game.effects.isPremium(user);
        const status = !active ? 'You do not have Premium right now.' : user.premium_until === -1 ? '💖 You have **permanent** Premium!' : `💖 Premium is active until ${ts(user.premium_until, 'f')} (${ts(user.premium_until)}).`;
        await ctx.reply(v2([container([
            text(`### Premium\n${status}`),
            separator(),
            text('**Perks**\n- Much shorter cooldowns on income and game commands\n- Work shifts recharge twice as fast\n- +50% coin multiplier, 1.25x XP and +10% luck\n- Bonus coins on `/daily`, `/weekly` and `/monthly`'),
            separator(),
            text('-# Unlock Premium with a **Premium Pass** (buy one with gems in `/shop`, then `/use` it).'),
        ], { accent: active ? Colors.gold : Colors.neutral })]));
    },
};
