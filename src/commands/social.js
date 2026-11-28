import { opt } from '../framework/commands.js';
import { cid, intArg } from '../framework/customId.js';
import { UserError } from '../errors.js';
import { button, classic, container, row, section, separator, stringSelect, text, thumbnail, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, compact, duration, escapeMarkdown, fmt, possessive, progressBar, safeName, ts, truncate } from '../ui/format.js';
import { errorMessage, expiredMessage, notYourMenu } from '../ui/messages.js';
import { itemLabel, pagerRow } from '../ui/views.js';
import { Colors } from '../ui/theme.js';
import { xpForNextLevel } from '../game/data/levels.js';

const SHARE_TTL_MS = 2 * 60_000;

function requireHuman(target, what = 'do that with') {
    if (!target) throw new UserError('Pick a user.');
    if (target.bot) throw new UserError(`You can't ${what} a bot.`);
}

function rememberTarget(game, target) {
    game.users.ensure(target.id, { username: target.username, displayName: target.displayName, avatar: target.avatar ?? null });
}

export function avatarUrl(userId, avatar) {
    if (avatar) return `https://cdn.discordapp.com/avatars/${userId}/${avatar}.${avatar.startsWith('a_') ? 'gif' : 'png'}?size=256`;
    const index = Number((BigInt(userId) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

// ── /friends ────────────────────────────────────────────────────────────────

function shareConfirmView(game, { ownerId, sessionId, data, status }) {
    const what = data.kind === 'coins' ? `**${coins(data.amount)}**` : `**${itemLabel(game.catalog, data.itemId, data.qty)}**`;
    const lines = [`### Share with ${safeName(game.users.displayName(data.to))}`, `Send ${what} to <@${data.to}>?`];
    if (data.message) lines.push(`> ${escapeMarkdown(truncate(data.message, 200))}`);
    if (status) lines.push('', status);
    else lines.push('-# Shared coins and items cannot be returned.');
    const parts = [text(lines.join('\n'))];
    if (!status) parts.push(separator(), row(button({ id: cid('fr', 'send', ownerId, sessionId), label: 'Send', style: 'success' }), button({ id: cid('fr', 'cancel', ownerId, sessionId), label: 'Cancel' })));
    return v2([container(parts, { accent: status ? Colors.neutral : Colors.warning })]);
}

function friendsListView(game, userId, name) {
    const list = game.friends.list(userId);
    const max = game.catalog.settings.friends.max;
    const lines = list.map((f) => `<@${f.id}> · ${safeName(f.name)}\n-# Friends since ${ts(f.since, 'D')} (${ts(f.since)})`);
    return v2([container([
        text(`### ${possessive(safeName(name))} Friends\n-# ${list.length} / ${max} slots used`),
        separator(),
        text(lines.length ? lines.join('\n') : '-# No friends yet. Add someone with `/friends add`.'),
    ], { accent: Colors.info })]);
}

export const friends = {
    name: 'friends',
    description: 'Manage your friends and share coins or items with them.',
    subcommands: {
        add: {
            description: 'Send a friend request.',
            options: [opt.user('user', 'Who to befriend', { required: true })],
            async run(ctx) {
                const target = ctx.optionUser('user');
                requireHuman(target, 'befriend');
                const game = ctx.app.game;
                rememberTarget(game, target);
                const sessionId = game.friends.request(ctx.userId, target.id);
                await ctx.reply({
                    ...v2([container([
                        text(`### Friend request\n<@${ctx.userId}> wants to be friends with <@${target.id}>!\n- Friends can share coins and items with each other.\n- Only accept people you trust: shared coins cannot be taken back.\n-# Expires ${ts(game.now() + 5 * 60_000)}`),
                        separator(),
                        row(button({ id: cid('fr', 'accept', sessionId), label: 'Accept', style: 'success' }), button({ id: cid('fr', 'decline', sessionId), label: 'Decline', style: 'danger' })),
                    ], { accent: Colors.info })]),
                    allowedMentions: { users: [target.id] },
                });
            },
        },
        remove: {
            description: 'Remove a friend.',
            options: [opt.user('user', 'Who to remove', { required: true })],
            async run(ctx) {
                const target = ctx.optionUser('user');
                if (!ctx.app.game.friends.areFriends(ctx.userId, target.id)) throw new UserError('You are not friends with them.');
                await ctx.reply(v2([container([
                    text(`### Remove friend?\nRemove <@${target.id}> from your friends? You won't be able to add them again for 24 hours.`),
                    separator(),
                    row(button({ id: cid('fr', 'remove', ctx.userId, target.id), label: 'Remove', style: 'danger' }), button({ id: cid('fr', 'keep', ctx.userId), label: 'Cancel' })),
                ], { accent: Colors.warning })]));
            },
        },
        list: {
            description: 'See your friends.',
            async run(ctx) {
                await ctx.reply(friendsListView(ctx.app.game, ctx.userId, ctx.displayName));
            },
        },
        inspect: {
            description: 'See your history with a friend.',
            options: [opt.user('user', 'Which friend', { required: true })],
            async run(ctx) {
                const target = ctx.optionUser('user');
                const game = ctx.app.game;
                if (!game.friends.areFriends(ctx.userId, target.id)) throw new UserError('You are not friends with them.');
                const info = game.friends.inspect(ctx.userId, target.id);
                await ctx.reply(v2([container([
                    text(`### You & ${safeName(target.displayName)}\n-# Friends since ${ts(info.since, 'D')} (${ts(info.since)})`),
                    separator(),
                    text(`**Coins sent:** ${coins(info.sentCoins)}\n**Coins received:** ${coins(info.receivedCoins)}\n**Item gifts sent:** ${fmt(info.sentItems)}\n**Item gifts received:** ${fmt(info.receivedItems)}`),
                ], { accent: Colors.info })]));
            },
        },
    },
    groups: {
        share: {
            description: 'Share coins or items with a friend.',
            subcommands: {
                coins: {
                    description: 'Send coins to a friend.',
                    options: [
                        opt.user('user', 'Which friend', { required: true }),
                        opt.string('amount', 'How much (e.g. 10k, 50%, all)', { required: true, max_length: 32 }),
                        opt.string('message', 'An optional note', { max_length: 200 }),
                    ],
                    async run(ctx) {
                        const target = ctx.optionUser('user');
                        requireHuman(target, 'share with');
                        const game = ctx.app.game;
                        game.friends.requireFriend(ctx.userId, target.id);
                        const wallet = game.users.get(ctx.userId).wallet;
                        const qty = game.items.parseQuantity(ctx.option('amount'), wallet, 'amount');
                        if (qty > wallet) throw new UserError(`You only have **${coins(wallet)}** in your wallet.`);
                        const data = { kind: 'coins', to: target.id, amount: qty, message: ctx.option('message') };
                        const sessionId = game.sessions.create(ctx.userId, 'share', data, SHARE_TTL_MS);
                        await ctx.reply(shareConfirmView(game, { ownerId: ctx.userId, sessionId, data }));
                    },
                },
                items: {
                    description: 'Send items to a friend.',
                    options: [
                        opt.user('user', 'Which friend', { required: true }),
                        opt.string('item', 'Which item', { required: true, autocomplete: true }),
                        opt.string('quantity', 'How many (default 1, supports "all")', { max_length: 32 }),
                        opt.string('message', 'An optional note', { max_length: 200 }),
                    ],
                    async run(ctx) {
                        const target = ctx.optionUser('user');
                        requireHuman(target, 'share with');
                        const game = ctx.app.game;
                        game.friends.requireFriend(ctx.userId, target.id);
                        const item = game.items.requireItem(ctx.option('item'));
                        const owned = game.inventory.count(ctx.userId, item.id);
                        if (!owned) throw new UserError(`You don't own any **${item.name}**.`);
                        const qty = game.items.parseQuantity(ctx.option('quantity') ?? '1', owned);
                        if (qty > owned) throw new UserError(`You only have **${fmt(owned)}** ${item.name}.`);
                        const data = { kind: 'items', to: target.id, itemId: item.id, qty, message: ctx.option('message') };
                        const sessionId = game.sessions.create(ctx.userId, 'share', data, SHARE_TTL_MS);
                        await ctx.reply(shareConfirmView(game, { ownerId: ctx.userId, sessionId, data }));
                    },
                },
            },
        },
    },
    async autocomplete(ctx) {
        const game = ctx.app.game;
        const query = ctx.focused.value.toLowerCase();
        await ctx.autocomplete(game.inventory.list(ctx.userId)
            .filter((e) => e.item.sellable !== false && e.item.name.toLowerCase().includes(query))
            .slice(0, 25)
            .map((e) => ({ name: `${e.item.name} (${e.quantity.toLocaleString('en-US')} owned)`, value: e.item.id })));
    },
    components: {
        async fr(ctx, { action, args }) {
            const game = ctx.app.game;
            if (action === 'accept' || action === 'decline') {
                const result = game.friends.respond(args[0], ctx.userId, action === 'accept');
                if (result.status === 'expired') return ctx.reply(expiredMessage('friends add'));
                if (result.status === 'forbidden') return ctx.reply(errorMessage(`Only <@${result.data.to}> can answer this friend request.`, 'Not for you'));
                const { from, to } = result.data;
                const lines = {
                    accepted: `### You are now friends!\n<@${from}> and <@${to}> are friends. Share with \`/friends share\`.`,
                    declined: `### Request declined\n<@${to}> declined the friend request from <@${from}>.`,
                    cancelled: `### Request cancelled\n<@${from}> cancelled the friend request.`,
                }[result.status];
                return ctx.update(v2([container([text(lines)], { accent: result.status === 'accepted' ? Colors.success : Colors.neutral })]));
            }
            const [ownerId, target] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'friends'));
            if (action === 'remove') {
                game.friends.remove(ownerId, target);
                return ctx.update(v2([container([text(`### Friend removed\n<@${target}> is no longer your friend.`)], { accent: Colors.neutral })]));
            }
            if (action === 'keep') return ctx.update(v2([container([text('### Cancelled\nNothing changed.')], { accent: Colors.neutral })]));
            if (action === 'send' || action === 'cancel') {
                const session = game.sessions.consume(target, ownerId, 'share');
                if (!session) return ctx.reply(expiredMessage('friends share'));
                const data = session.data;
                if (action === 'cancel') return ctx.update(shareConfirmView(game, { ownerId, sessionId: target, data, status: 'Cancelled. Nothing was sent.' }));
                if (data.kind === 'coins') game.friends.shareCoins(ownerId, data.to, String(data.amount));
                else game.friends.shareItems(ownerId, data.to, data.itemId, String(data.qty));
                await ctx.update(shareConfirmView(game, { ownerId, sessionId: target, data, status: '✅ Sent!' }));
                const what = data.kind === 'coins' ? coins(data.amount) : itemLabel(game.catalog, data.itemId, data.qty);
                const note = data.message ? `\n\n> ${escapeMarkdown(truncate(data.message, 200))}` : '';
                void ctx.api.sendDM(data.to, {
                    embeds: [{ title: 'You received a gift!', description: `Your friend <@${ownerId}> sent you **${what}**.${note}`, color: Colors.success }],
                    allowed_mentions: { parse: [] },
                }).catch(() => undefined);
                return undefined;
            }
            return ctx.reply(expiredMessage('friends'));
        },
    },
};

// ── /compare ────────────────────────────────────────────────────────────────

export const compare = {
    name: 'compare',
    description: 'Compare your stats with another player.',
    options: [opt.user('user', 'Who to compare with', { required: true })],
    async run(ctx) {
        const target = ctx.optionUser('user');
        requireHuman(target, 'compare yourself with');
        if (target.id === ctx.userId) throw new UserError('Comparing yourself with yourself is always a tie.');
        const game = ctx.app.game;
        rememberTarget(game, target);
        const statsFor = (id) => {
            const u = game.users.get(id);
            const s = game.stats.counters(id);
            const inv = game.inventory.totals(id);
            return {
                Level: u.level,
                Prestige: u.prestige,
                Commands: s.commands_run ?? 0,
                Wallet: u.wallet,
                Bank: u.bank,
                'Net Worth': u.net_worth,
                Items: inv.total,
                Badges: game.db.get('SELECT COUNT(*) AS n FROM badges WHERE user_id = ?', id).n,
                'Gambling Net': (s.slots_won ?? 0) + (s.snakeeyes_won ?? 0) - (s.slots_lost ?? 0) - (s.snakeeyes_lost ?? 0),
            };
        };
        const a = statsFor(ctx.userId);
        const b = statsFor(target.id);
        const nameA = safeName(ctx.displayName, 20);
        const nameB = safeName(target.displayName, 20);
        const fields = Object.keys(a).map((key) => {
            const crown = (x, y) => (x > y ? ' 👑' : '');
            return { name: key, value: `${nameA}: \`${compact(a[key])}\`${crown(a[key], b[key])}\n${nameB}: \`${compact(b[key])}\`${crown(b[key], a[key])}`, inline: true };
        });
        const winsA = Object.keys(a).filter((k) => a[k] > b[k]).length;
        const winsB = Object.keys(a).filter((k) => b[k] > a[k]).length;
        await ctx.reply(classic({
            embeds: [{
                title: `${truncate(ctx.displayName, 60)} vs ${truncate(target.displayName, 60)}`,
                description: winsA === winsB ? 'It is a dead heat!' : `**${winsA > winsB ? nameA : nameB}** leads in ${Math.max(winsA, winsB)} of ${fields.length} categories.`,
                color: Colors.info,
                fields,
            }],
        }));
    },
};

// ── /profile ────────────────────────────────────────────────────────────────

const TABS = [
    { value: 'main', label: 'Profile', emoji: '👤' },
    { value: 'work', label: 'Work', emoji: '💼' },
    { value: 'gambling', label: 'Gambling', emoji: '🎰' },
    { value: 'cooldowns', label: 'Cooldowns', emoji: '⏰' },
    { value: 'effects', label: 'Active effects', emoji: '✨' },
];

function profileView(app, { ownerId, targetId, tab = 'main' }) {
    const { game } = app;
    const user = game.users.get(targetId);
    const name = safeName(user.display_name || user.username || 'Unknown user');
    const badges = game.progression.userBadges(targetId).filter((b) => !b.hidden).map((b) => emojis.of(b.tierInfo)).join('');
    const title = user.title ? ` · *${escapeMarkdown(user.title)}*` : '';
    const header = section([
        text(`### ${name}${title}`),
        text(`${badges || '-# No badges on display'}\n-# Prestige ${fmt(user.prestige)} · Level ${fmt(user.level)}${game.effects.isPremium(user) ? ' · 💖 Premium' : ''}`),
    ], thumbnail(avatarUrl(targetId, user.avatar), { description: `${user.display_name || 'User'}'s avatar` }));

    const stats = game.stats.counters(targetId);
    let body;
    if (tab === 'work') {
        const job = user.job_id ? game.catalog.jobById.get(user.job_id) : null;
        const stars = game.jobs.progress(targetId).filter((p) => p.star).length;
        body = [`**Job:** ${job ? `${job.emoji} ${job.name}` : 'Unemployed'}`, `**Total shifts:** ${fmt(stats.total_shifts ?? 0)}`, `**Promotions:** ${fmt(stats.promotions ?? 0)}`, `**Work stars:** ${fmt(stars)}`, `**Earned from work:** ${coins(stats.work_earnings ?? 0)}`].join('\n');
    } else if (tab === 'gambling') {
        const line = (label0, played, wins, won, lost) => `**${label0}** (${fmt(played)} played)\nWins: ${fmt(wins)} (${played ? Math.round((wins / played) * 100) : 0}%) · Won: ${coins(won)} · Lost: ${coins(lost)}`;
        body = [
            line('Slots', stats.slots_played ?? 0, stats.slots_wins ?? 0, stats.slots_won ?? 0, stats.slots_lost ?? 0),
            line('Snake eyes', stats.snakeeyes_played ?? 0, stats.snakeeyes_wins ?? 0, stats.snakeeyes_won ?? 0, stats.snakeeyes_lost ?? 0),
            `**High-low** (${fmt(stats.highlow_played ?? 0)} played)\nWins: ${fmt(stats.highlow_wins ?? 0)} · Jackpots: ${fmt(stats.highlow_jackpots ?? 0)}`,
        ].join('\n\n');
    } else if (tab === 'cooldowns') {
        const active = game.cooldowns.active(targetId).filter((c) => !c.key.startsWith('friend_'));
        body = game.effects.isGodMode(user) ? '⚡ **God mode** is active: no cooldowns apply.' : active.length ? active.map((c) => `**/${c.key.replace('_', ' ')}** ready ${ts(c.expires_at)}`).join('\n') : 'No active cooldowns. Go earn some coins!';
    } else if (tab === 'effects') {
        const effects = game.effects.active(targetId);
        const lines = effects.map((e) => `**${e.effect}** ends ${ts(e.expires_at)} (${duration(e.expires_at - game.now())} left)`);
        if (game.effects.isPremium(user)) lines.unshift(user.premium_until === -1 ? '💖 **Premium** (permanent)' : `💖 **Premium** ends ${ts(user.premium_until)}`);
        body = lines.length ? lines.join('\n') : 'No active effects. Try a Lucky Clover or an Energy Drink!';
    } else {
        const need = xpForNextLevel(user.level);
        const totals = game.inventory.totals(targetId);
        const fav = game.favoriteCommand(targetId);
        body = [
            `**Level**\nLevel \`${fmt(user.level)}\` · XP \`${fmt(user.xp)} / ${fmt(need)}\`\n${progressBar(user.xp, need, { minVisible: true })}`,
            `**Coins**\nWallet \`${coins(user.wallet)}\` · Bank \`${coins(user.bank)}\` · Net \`${coins(user.net_worth)}\``,
            `**Items**\nUnique \`${fmt(totals.unique_items)}\` · Total \`${fmt(totals.total)}\` · Worth \`${coins(user.inv_value)}\``,
            `**Commands**\nTotal \`${fmt(stats.commands_run ?? 0)}\` · Favorite \`${fav ? `/${fav.command}` : 'none yet'}\``,
        ].join('\n\n');
    }

    return v2([container([
        header,
        separator(),
        text(body),
        separator(),
        row(stringSelect({ id: cid('prof', 'tab', ownerId, targetId), placeholder: 'Choose a section', options: TABS.map((t) => ({ label: t.label, value: t.value, emoji: { name: t.emoji }, default: t.value === tab })) })),
    ], { accent: Colors.brand })]);
}

export const profile = {
    name: 'profile',
    description: 'View your (or someone else\'s) profile and stats.',
    options: [opt.user('user', 'Whose profile to view')],
    async run(ctx) {
        const target = ctx.optionUser('user') ?? { ...ctx.user, displayName: ctx.displayName };
        requireHuman(target, 'view the profile of');
        rememberTarget(ctx.app.game, target);
        await ctx.reply(profileView(ctx.app, { ownerId: ctx.userId, targetId: target.id }));
    },
    components: {
        async prof(ctx, { args }) {
            const [ownerId, targetId] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'profile'));
            const tab = TABS.some((t) => t.value === ctx.values[0]) ? ctx.values[0] : 'main';
            return ctx.update(profileView(ctx.app, { ownerId, targetId, tab }));
        },
    },
};

// ── /leaderboard ────────────────────────────────────────────────────────────

const BOARDS = [
    { value: 'net_worth', label: 'Net Worth', format: (v) => coins(v) },
    { value: 'wallet', label: 'Wallet', format: (v) => coins(v) },
    { value: 'level', label: 'Level', format: (v, r) => `Level ${fmt(v)}${r.prestige ? ` · Prestige ${fmt(r.prestige)}` : ''}` },
    { value: 'streak', label: 'Daily Streak', format: (v) => `${fmt(v)} days` },
];
const LB_PER_PAGE = 10;

function leaderboardView(app, { ownerId, kind = 'net_worth', page = 0 }) {
    const { game } = app;
    const board = BOARDS.find((b) => b.value === kind) ?? BOARDS[0];
    const { total } = game.economy.leaderboard(board.value, { limit: 1 });
    const pages = Math.max(1, Math.ceil(total / LB_PER_PAGE));
    const current = Math.min(Math.max(0, page), pages - 1);
    const { rows } = game.economy.leaderboard(board.value, { limit: LB_PER_PAGE, offset: current * LB_PER_PAGE });
    const lines = rows.map((r, i) => {
        const place = current * LB_PER_PAGE + i + 1;
        const medal = ['🥇', '🥈', '🥉'][place - 1] ?? `\`#${place}\``;
        const badge = r.lb_badge ? game.progression.userBadges(r.id).find((b) => b.badge.id === r.lb_badge) : null;
        return `${medal} ${badge ? `${emojis.of(badge.tierInfo)} ` : ''}**${safeName(r.display_name || r.username || 'Unknown', 24)}** ─ ${board.format(r.value, r)}`;
    });
    const mine = game.economy.leaderboardPosition(board.value, ownerId);
    return v2([container([
        text(`### Leaderboard: ${board.label}\n-# Global ranking across every player`),
        separator(),
        text(lines.length ? lines.join('\n') : '-# Nobody is on this leaderboard yet.'),
        separator(),
        text(`-# Page ${current + 1} of ${pages} · Your rank: ${mine ? `#${fmt(mine)}` : 'unranked'}`),
        row(stringSelect({ id: cid('lb', 'kind', ownerId), placeholder: 'Choose a leaderboard', options: BOARDS.map((b) => ({ label: b.label, value: b.value, default: b.value === board.value })) })),
        pagerRow({
            back: cid('lb', 'page', ownerId, board.value, current - 1, 'b'),
            refresh: cid('lb', 'page', ownerId, board.value, current, 'r'),
            next: cid('lb', 'page', ownerId, board.value, current + 1, 'n'),
            page: current,
            pages,
        }),
    ], { accent: Colors.gold })]);
}

export const leaderboard = {
    name: 'leaderboard',
    description: 'See the richest and most dedicated players.',
    options: [opt.string('type', 'Which leaderboard', { choices: BOARDS.map((b) => ({ name: b.label, value: b.value })) })],
    async run(ctx) {
        await ctx.reply(leaderboardView(ctx.app, { ownerId: ctx.userId, kind: ctx.option('type') ?? 'net_worth' }));
    },
    components: {
        async lb(ctx, { action, args }) {
            const [ownerId, rawKind, rawPage] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'leaderboard'));
            if (action === 'kind') return ctx.update(leaderboardView(ctx.app, { ownerId, kind: ctx.values[0], page: 0 }));
            return ctx.update(leaderboardView(ctx.app, { ownerId, kind: rawKind, page: intArg(rawPage, { max: 100_000 }) }));
        },
    },
};

