import { cid, intArg } from '../framework/customId.js';
import { UserError } from '../errors.js';
import { button, checkboxGroup, container, label, modal, row, separator, text, v2 } from '../ui/components.js';
import { emojis } from '../ui/emoji.js';
import { coins, fmt, ts, tree } from '../ui/format.js';
import { errorMessage, expiredMessage, notYourMenu } from '../ui/messages.js';
import { fill, itemLabel } from '../ui/views.js';
import { Colors } from '../ui/theme.js';

function itemNames(catalog, ids) {
    return ids.map((id) => {
        const item = catalog.itemById.get(id);
        return item ? `${emojis.of(item)} ${item.name}` : id;
    });
}

function overviewView(app, { ownerId, adventure, notice }) {
    const { game } = app;
    const tickets = game.inventory.count(ownerId, 'adventure_ticket');
    const ready = game.cooldowns.readyAt(ownerId, 'adventure');
    const god = game.effects.isGodMode(game.users.get(ownerId));
    const onCooldown = ready && !god;
    const lines = [
        `**Cost:** ${itemLabel(game.catalog, 'adventure_ticket', adventure.ticketCost)} (you have ${fmt(tickets)})`,
        `**Steps:** ${adventure.steps}`,
        `**Helpful gear:** ${itemNames(game.catalog, adventure.gear).join(' · ')}`,
        '-# Gear softens bad luck, but anything you bring can be lost along the way.',
    ];
    if (onCooldown) lines.push(`-# You can go on your next adventure ${ts(ready)}.`);
    const parts = [];
    if (notice) parts.push(text(notice), separator());
    parts.push(
        text(`### ${adventure.emoji} ${adventure.name}\n${adventure.description}`),
        separator(),
        text(lines.join('\n')),
        separator(),
        row(button({ id: cid('advn', 'start', ownerId, adventure.id), label: 'Start adventure', style: 'success', disabled: Boolean(onCooldown) || tickets < adventure.ticketCost })),
    );
    return v2([container(parts, { accent: Colors.purple })]);
}

function nodeView(app, { ownerId, session }) {
    const { game } = app;
    const data = session.data;
    const adventure = game.adventures.get(data.adventureId);
    const node = game.adventures.node(session);
    const step = `${data.step + 1}/${data.nodes.length}`;
    const lines = [`### ${adventure.emoji} ${adventure.name} · step ${step}`];
    const result = data.phase === 'result' ? data.last : null;
    if (!result) {
        lines.push(node.text);
    } else {
        lines.push(`> ${node.text}`, `**You chose:** ${node.options[result.option].label}`, fill(game.catalog, result.text, result));
        if (result.lostItem) lines.push(`-# You lost: ${itemNames(game.catalog, [result.lostItem])[0]}`);
        if (result.type === 'title') lines.push(`-# New title unlocked at the end of your adventure.`);
    }
    const found = Object.values(data.found).reduce((a, b) => a + b, 0);
    lines.push(`-# Backpack: ${fmt(found)} found item${found === 1 ? '' : 's'} · ${coins(data.coins)} · ${data.gear.length} gear`);
    const optionRow = row(...node.options.map((o, i) => {
        let style = 'secondary';
        if (result && result.option === i) style = ['end_loss', 'lose_item'].includes(result.type) && !result.saved ? 'danger' : 'success';
        return button({ id: cid('advn', 'opt', ownerId, session.id, i), label: o.label, style, disabled: Boolean(result) });
    }));
    const controls = row(
        button({ id: cid('advn', 'bag', ownerId, session.id), label: 'Backpack', emoji: emojis.uiPartial('backpack') }),
        ...(result ? [button({ id: cid('advn', 'next', ownerId, session.id), label: data.ended || data.step + 1 >= data.nodes.length ? 'Finish' : 'Continue', style: 'primary' })] : []),
    );
    return v2([container([text(lines.join('\n')), separator(), optionRow, controls], { accent: Colors.purple })]);
}

function summaryView(app, summary) {
    const { game } = app;
    const titles = { completed: 'Adventure complete!', ended: summary.lostAll ? 'Adventure over… you lost your loot' : 'Adventure over', expired: 'Your adventure timed out' };
    const lines = [`### ${summary.adventure.emoji} ${titles[summary.reason]}`, `**Steps:** ${summary.steps}`];
    const loot = [];
    if (summary.coins) loot.push(coins(summary.coins));
    for (const f of summary.found) loot.push(itemLabel(game.catalog, f.id, f.qty));
    lines.push(`**Loot:**\n${tree(loot.length ? loot : ['Nothing this time'])}`);
    if (summary.gearReturned.length) lines.push(`**Gear returned:** ${itemNames(game.catalog, summary.gearReturned).join(', ')}`);
    if (summary.lost.length) lines.push(`**Lost along the way:** ${itemNames(game.catalog, summary.lost).join(', ')}`);
    if (summary.titles.length) lines.push(`**Titles unlocked:** ${summary.titles.map((t) => `'${t}'`).join(', ')}`);
    const ready = game.cooldowns.readyAt(summary.userId ?? '', 'adventure');
    if (ready) lines.push(`-# Next adventure ${ts(ready)}`);
    return v2([container([text(lines.join('\n'))], { accent: summary.lostAll ? Colors.danger : Colors.success })]);
}

function expiredNotice(app, summary) {
    if (!summary) return null;
    const loot = [summary.coins ? coins(summary.coins) : null, ...summary.found.map((f) => itemLabel(app.game.catalog, f.id, f.qty))].filter(Boolean);
    return `-# Your last adventure timed out. Everything you found was saved${loot.length ? `: ${loot.join(', ')}` : ''}.`;
}

export const adventure = {
    name: 'adventure',
    description: 'Go on a choose-your-path adventure for loot.',
    async run(ctx) {
        const game = ctx.app.game;
        const { session, expired } = game.adventures.active(ctx.userId);
        if (session) return ctx.reply(nodeView(ctx.app, { ownerId: ctx.userId, session }));
        return ctx.reply(overviewView(ctx.app, { ownerId: ctx.userId, adventure: game.catalog.adventures[0], notice: expiredNotice(ctx.app, expired) }));
    },
    components: {
        async advn(ctx, { action, args }) {
            const [ownerId, ref, rawIndex] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'adventure'));
            const game = ctx.app.game;
            if (action === 'start') {
                const adv = game.adventures.get(ref);
                const owned = adv.gear.filter((id) => game.inventory.has(ownerId, id));
                if (owned.length) {
                    return ctx.showModal(modal({
                        id: cid('advm', 'gear', ownerId, adv.id),
                        title: 'Pack your backpack',
                        components: [
                            text(`Bring gear on **${adv.name}**? It helps against bad luck, but you could lose it.`),
                            label({
                                label: 'Gear to bring',
                                description: 'Leave everything unticked to travel light.',
                                component: checkboxGroup({
                                    id: 'gear',
                                    required: false,
                                    min: 0,
                                    max: owned.length,
                                    options: owned.map((id) => {
                                        const item = game.catalog.itemById.get(id);
                                        return { value: id, label: item.name, description: item.description.slice(0, 100) };
                                    }),
                                }),
                            }),
                        ],
                    }));
                }
                return startAdventure(ctx, ownerId, adv.id, []);
            }
            if (action === 'opt') {
                const r = game.adventures.choose(ownerId, ref, intArg(rawIndex, { max: 3 }));
                if (r.gone) return ctx.reply(expiredMessage('adventure'));
                return ctx.update(nodeView(ctx.app, { ownerId, session: r.session }));
            }
            if (action === 'next') {
                const r = game.adventures.proceed(ownerId, ref);
                if (r.gone) return ctx.reply(expiredMessage('adventure'));
                if (r.finished) return ctx.update(summaryView(ctx.app, { ...r.finished, userId: ownerId }));
                return ctx.update(nodeView(ctx.app, { ownerId, session: r.session }));
            }
            if (action === 'bag') {
                const session = game.sessions.get(ref, ownerId, 'adventure');
                if (!session) return ctx.reply(expiredMessage('adventure'));
                const d = session.data;
                const found = Object.entries(d.found).map(([id, qty]) => itemLabel(game.catalog, id, qty));
                const body = [
                    `**Coins found:** ${coins(d.coins)}`,
                    `**Items found:**\n${tree(found.length ? found : ['Nothing yet'])}`,
                    `**Gear:** ${d.gear.length ? itemNames(game.catalog, d.gear).join(', ') : 'none'}`,
                    d.lost.length ? `**Lost:** ${itemNames(game.catalog, d.lost).join(', ')}` : null,
                ].filter(Boolean).join('\n');
                return ctx.reply(v2([container([text(`### 🎒 Backpack\n${body}`)], { accent: Colors.info })], { ephemeral: true }));
            }
            return ctx.reply(expiredMessage('adventure'));
        },
    },
    modals: {
        async advm(ctx, { args }) {
            const [ownerId, adventureId] = args;
            if (ctx.userId !== ownerId) return ctx.reply(notYourMenu(ownerId, 'adventure'));
            const gear = ctx.field('gear');
            return startAdventure(ctx, ownerId, adventureId, Array.isArray(gear) ? gear : []);
        },
    },
};

async function startAdventure(ctx, ownerId, adventureId, gear) {
    let r;
    try {
        r = ctx.app.game.adventures.start(ownerId, adventureId, gear);
    } catch (err) {
        if (err instanceof UserError) return ctx.reply(errorMessage(err.message, err.title));
        throw err;
    }
    if (!r.ok) return ctx.reply(errorMessage(`You can go on another adventure ${ts(r.readyAt)}.`, 'Resting'));
    return ctx.update(nodeView(ctx.app, { ownerId, session: r.session }));
}
