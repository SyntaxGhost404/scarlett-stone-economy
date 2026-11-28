import { opt } from '../framework/commands.js';
import { cid } from '../framework/customId.js';
import { UserError } from '../errors.js';
import { button, container, label, modal, row, separator, text, textInput, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, fmt, possessive, safeName } from '../ui/format.js';
import { errorMessage, notYourMenu } from '../ui/messages.js';
import { Colors } from '../ui/theme.js';

const VIEWS = new Set(['bal', 'nw']);

/** Renders the /balance (view "bal") or net worth (view "nw") card. */
export function balanceView(app, { ownerId, targetId, name, view = 'bal' }) {
    const { game, config } = app;
    const user = game.users.get(targetId);
    const rank = game.economy.rank(targetId);
    const self = ownerId === targetId;
    const display = safeName(name);
    let header;
    let body;

    if (view === 'nw') {
        const nw = game.economy.netWorth(targetId);
        header = `### ${possessive(display)} Net Worth\n-# Global Rank: #${fmt(rank)}`;
        body = [
            `-# Coins\n${emojis.ui('coin')} ${fmt(nw.coins)}`,
            `-# Inventory\n${emojis.ui('backpack')} ${fmt(nw.inventory)}`,
            `-# Market\n${emojis.ui('market')} ${fmt(nw.market)}`,
            `-# Total\n${emojis.ui('netWorth')} ${fmt(nw.total)}`,
        ].join('\n\n');
    } else {
        const capacity = game.economy.bankCapacity(user);
        const gems = config.storeUrl ? `[${fmt(user.gems)}](${config.storeUrl})` : fmt(user.gems);
        header = `### ${possessive(display)} Balances\n-# Global Rank: #${fmt(rank)}`;
        body = [
            `${emojis.ui('coin')} ${fmt(user.wallet)}`,
            `${emojis.ui('bank')} ${fmt(user.bank)} / ${fmt(capacity)}`,
            `${emojis.ui('skinFragments')} ${fmt(user.skin_fragments)}`,
            `${emojis.ui('fishToken')} ${fmt(user.fish_tokens)}`,
            `${emojis.ui('gems')} ${gems}`,
        ].join('\n');
    }

    const toggle = view === 'nw'
        ? button({ id: cid('bal', 'bal', ownerId, targetId), label: 'Balance' })
        : button({ id: cid('bal', 'nw', ownerId, targetId), label: 'Net worth' });

    return v2([
        container([
            text(header),
            separator(),
            text(body),
            separator(),
            row(
                button({ id: cid('bal', 'wd', ownerId, targetId, view), label: 'Withdraw', disabled: !self }),
                button({ id: cid('bal', 'dp', ownerId, targetId, view), label: 'Deposit', disabled: !self }),
                toggle,
                button({ id: cid('bal', 'rf', ownerId, targetId, view), emoji: emojis.uiPartial('refresh') }),
            ),
        ], { accent: Colors.brand }),
    ]);
}

/** Ephemeral (or public) confirmation card after a deposit / withdrawal. */
export function transferCard(app, kind, result, { ephemeral = true } = {}) {
    const verb = kind === 'wd' ? 'withdrew' : 'deposited';
    const title = kind === 'wd' ? 'Withdrawal complete' : 'Deposit complete';
    const where = kind === 'wd' ? 'from your bank into your wallet' : 'from your wallet into your bank';
    return v2([
        container([
            text(`### ${title}\nYou ${verb} **${coins(result.amount)}** ${where}.`),
            separator(),
            text(`${emojis.ui('coin')} ${fmt(result.wallet)}\n${emojis.ui('bank')} ${fmt(result.bank)} / ${fmt(result.capacity)}`),
        ], { accent: Colors.success }),
    ], { ephemeral });
}

function amountModal(app, action, ownerId, view) {
    const user = app.game.users.get(ownerId);
    const capacity = app.game.economy.bankCapacity(user);
    const isWithdraw = action === 'wd';
    const description = isWithdraw
        ? `Bank: ${coins(user.bank)} · Try 25k, 1.5m, 50%, half or all`
        : `Wallet: ${coins(user.wallet)} · Free space: ${coins(Math.max(0, capacity - user.bank))}`;
    return modal({
        id: cid('balm', action, ownerId, view),
        title: isWithdraw ? 'Withdraw' : 'Deposit',
        components: [
            label({
                label: isWithdraw ? 'How much do you want to withdraw?' : 'How much do you want to deposit?',
                description: description.slice(0, 100),
                component: textInput({ id: 'amount', placeholder: 'e.g. 25k, 50%, all', min: 1, max: 32 }),
            }),
        ],
    });
}

function targetName(ctx, targetId) {
    return targetId === ctx.userId ? ctx.displayName : ctx.app.game.users.displayName(targetId);
}

export const balance = {
    name: 'balance',
    description: 'See your wallet, bank and other currencies (or someone else\'s).',
    options: [opt.user('user', 'Whose balance to view')],
    async run(ctx) {
        const target = ctx.optionUser('user') ?? { ...ctx.user, displayName: ctx.displayName };
        if (target.bot) throw new UserError('Bots don\'t take part in the economy.');
        if (target.id !== ctx.userId) ctx.app.game.users.ensure(target.id, { username: target.username, displayName: target.displayName, avatar: target.avatar ?? null });
        await ctx.reply(balanceView(ctx.app, { ownerId: ctx.userId, targetId: target.id, name: target.displayName, view: 'bal' }));
    },
    components: {
        async bal(ctx, { action, args }) {
            const [ownerId, targetId, rawView] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'balance'));
            const view = VIEWS.has(rawView) ? rawView : 'bal';
            if (action === 'wd' || action === 'dp') {
                if (targetId !== ownerId) return ctx.reply(errorMessage('You can only move your own coins.'));
                return ctx.showModal(amountModal(ctx.app, action, ownerId, view));
            }
            const next = action === 'nw' ? 'nw' : action === 'bal' ? 'bal' : view;
            return ctx.update(balanceView(ctx.app, { ownerId, targetId, name: targetName(ctx, targetId), view: next }));
        },
    },
    modals: {
        async balm(ctx, { action, args }) {
            const [ownerId, rawView] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'balance'));
            const view = VIEWS.has(rawView) ? rawView : 'bal';
            const amount = ctx.field('amount');
            const economy = ctx.app.game.economy;
            let result;
            try {
                result = action === 'wd' ? economy.withdraw(ownerId, amount) : economy.deposit(ownerId, amount);
            } catch (err) {
                if (err instanceof UserError) return ctx.reply(errorMessage(err.message, err.title));
                throw err;
            }
            await ctx.update(balanceView(ctx.app, { ownerId, targetId: ownerId, name: ctx.displayName, view }));
            await ctx.followUp(transferCard(ctx.app, action, result));
        },
    },
};

export const deposit = {
    name: 'deposit',
    description: 'Move coins from your wallet into your bank.',
    options: [opt.string('amount', 'How much (e.g. 25k, 50%, half, all)', { required: true, max_length: 32 })],
    async run(ctx) {
        const result = ctx.app.game.economy.deposit(ctx.userId, ctx.option('amount'));
        await ctx.reply(transferCard(ctx.app, 'dp', result, { ephemeral: false }));
    },
};

export const withdraw = {
    name: 'withdraw',
    description: 'Move coins from your bank into your wallet.',
    options: [opt.string('amount', 'How much (e.g. 25k, 50%, half, all)', { required: true, max_length: 32 })],
    async run(ctx) {
        const result = ctx.app.game.economy.withdraw(ctx.userId, ctx.option('amount'));
        await ctx.reply(transferCard(ctx.app, 'wd', result, { ephemeral: false }));
    },
};
