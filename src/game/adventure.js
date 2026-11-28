import { UserError } from '../errors.js';

const STEP_TTL_MS = 10 * 60_000;

export class Adventures {
    constructor(game) {
        this.game = game;
    }

    get catalog() {
        return this.game.catalog;
    }

    get(adventureId) {
        const adv = this.catalog.adventureById.get(adventureId);
        if (!adv) throw new UserError('That adventure does not exist.');
        return adv;
    }

    /** The user's running adventure. Expired runs are finalized (loot returned) and reported once. */
    active(userId) {
        const session = this.game.sessions.latest(userId, 'adventure');
        if (!session) return { session: null, expired: null };
        if (session.expiresAt <= this.game.now()) return { session: null, expired: this.finalize(session, 'expired') };
        return { session, expired: null };
    }

    start(userId, adventureId, gearIds = []) {
        const adv = this.get(adventureId);
        return this.game.tx(() => {
            const { session, expired } = this.active(userId);
            if (session) throw new UserError('You are already on an adventure. Finish it first!', { title: 'Already adventuring' });
            const ready = this.game.cooldowns.readyAt(userId, 'adventure');
            if (ready && !this.game.effects.isGodMode(this.game.users.get(userId))) return { ok: false, readyAt: ready, expired };

            const gear = [...new Set(gearIds)].filter((id) => adv.gear.includes(id));
            const tickets = this.game.inventory.count(userId, 'adventure_ticket');
            if (tickets < adv.ticketCost) {
                throw new UserError(`You need **${adv.ticketCost}** Adventure Ticket${adv.ticketCost === 1 ? '' : 's'} to go on this adventure. Get one from \`/shop\` or \`/craft\`.`, { title: 'No ticket' });
            }
            for (const id of gear) {
                if (!this.game.inventory.has(userId, id)) throw new UserError(`You no longer own a **${this.catalog.itemById.get(id).name}**.`);
            }
            this.game.inventory.remove(userId, 'adventure_ticket', adv.ticketCost);
            for (const id of gear) this.game.inventory.remove(userId, id, 1);
            this.game.economy.log(userId, { kind: 'adventure start', items: [{ id: 'adventure_ticket', qty: -adv.ticketCost }, ...gear.map((id) => ({ id, qty: -1 }))], details: { context: [`${adv.emoji ? `${adv.emoji} ` : ''}${adv.name}`] } });

            // Nodes marked `final` (e.g. the exit) always close the run; the rest are drawn at random.
            const finals = adv.nodes.filter((n) => n.final);
            const regular = this.game.rng.sample(adv.nodes.filter((n) => !n.final), adv.steps - (finals.length ? 1 : 0));
            const nodes = [...regular, ...(finals.length ? [this.game.rng.pick(finals)] : [])].map((n) => n.id);
            const data = { adventureId: adv.id, nodes, step: 0, phase: 'choose', gear, coins: 0, found: {}, lost: [], titles: [], last: null, ended: false, lostAll: false, version: 0 };
            const id = this.game.sessions.create(userId, 'adventure', data, STEP_TTL_MS, { replace: false });
            return { ok: true, session: this.game.sessions.get(id, userId, 'adventure'), adventure: adv, expired };
        });
    }

    node(session) {
        const adv = this.get(session.data.adventureId);
        return adv.nodes.find((n) => n.id === session.data.nodes[session.data.step]);
    }

    /** Applies gear modifiers to an option's outcome weights. */
    weightedOutcomes(outcomes, gear) {
        const effects = this.catalog.gearEffects;
        return outcomes.map((o) => {
            let weight = o.weight;
            for (const g of gear) weight *= effects[g]?.[o.type] ?? 1;
            return { ...o, weight };
        });
    }

    choose(userId, sessionId, optionIndex) {
        return this.game.tx(() => {
            const session = this.game.sessions.get(sessionId, userId, 'adventure');
            if (!session) return { gone: true };
            const data = structuredClone(session.data);
            if (data.phase !== 'choose') return { stale: true, session };
            const node = this.node(session);
            const option = node?.options[optionIndex];
            if (!option) return { stale: true, session };

            const rng = this.game.rng;
            const outcome = rng.weighted(this.weightedOutcomes(option.outcomes, data.gear));
            const result = { type: outcome.type, text: outcome.text, coins: 0, item: null, lostItem: null, saved: false };
            switch (outcome.type) {
                case 'coins': {
                    const bonus = data.gear.includes('lucky_clover') ? 1 + this.catalog.gearEffects.lucky_clover.coinBonus : 1;
                    result.coins = Math.floor(rng.int(...outcome.amount) * bonus);
                    data.coins += result.coins;
                    break;
                }
                case 'item': {
                    const qty = rng.int(...outcome.qty);
                    data.found[outcome.id] = (data.found[outcome.id] ?? 0) + qty;
                    result.item = { id: outcome.id, qty };
                    break;
                }
                case 'title':
                    if (!data.titles.includes(outcome.title)) data.titles.push(outcome.title);
                    break;
                case 'lose_item': {
                    const pack = [...data.gear.map((id) => ({ id, from: 'gear' })), ...Object.entries(data.found).filter(([, q]) => q > 0).map(([id]) => ({ id, from: 'found' }))];
                    if (pack.length) {
                        const pick = rng.pick(pack);
                        if (pick.from === 'gear') data.gear.splice(data.gear.indexOf(pick.id), 1);
                        else if (--data.found[pick.id] <= 0) delete data.found[pick.id];
                        data.lost.push(pick.id);
                        result.lostItem = pick.id;
                    } else {
                        result.text = 'Something grabs at your backpack, but it is empty. Ha!';
                    }
                    break;
                }
                case 'end':
                    data.ended = true;
                    break;
                case 'end_loss':
                    if (data.gear.includes('life_saver')) {
                        data.gear.splice(data.gear.indexOf('life_saver'), 1);
                        result.saved = true;
                        result.text = `${outcome.text}\n…but your **Life Saver** pulls you out just in time! (It was used up.)`;
                    } else {
                        data.ended = true;
                        data.lostAll = true;
                        data.coins = 0;
                        data.found = {};
                    }
                    break;
                default:
                    break;
            }
            data.phase = 'result';
            data.last = { nodeId: node.id, option: optionIndex, ...result };
            const next = this.game.sessions.advance(session, data, STEP_TTL_MS);
            if (!next) return { stale: true, session: this.game.sessions.get(sessionId, userId, 'adventure') };
            return { session: next, node, result };
        });
    }

    /** Moves to the next step, or finishes the run. */
    proceed(userId, sessionId) {
        return this.game.tx(() => {
            const session = this.game.sessions.get(sessionId, userId, 'adventure');
            if (!session) return { gone: true };
            const data = structuredClone(session.data);
            if (data.phase !== 'result') return { stale: true, session };
            data.step++;
            if (data.ended || data.step >= data.nodes.length) {
                return { finished: this.finalize(session, data.ended ? 'ended' : 'completed', data) };
            }
            data.phase = 'choose';
            data.last = null;
            const next = this.game.sessions.advance(session, data, STEP_TTL_MS);
            if (!next) return { stale: true, session: this.game.sessions.get(sessionId, userId, 'adventure') };
            return { session: next };
        });
    }

    /** Pays out an adventure exactly once (the session row is deleted atomically). */
    finalize(session, reason, dataOverride) {
        return this.game.tx(() => {
            const row = this.game.db.get('DELETE FROM sessions WHERE id = ? RETURNING *', session.id);
            if (!row) return null;
            const data = dataOverride ?? JSON.parse(row.data);
            const adv = this.get(data.adventureId);
            const items = new Map(Object.entries(data.found));
            for (const g of data.gear) items.set(g, (items.get(g) ?? 0) + 1);
            const titles = data.titles.filter((t) => this.game.titles.unlock(row.user_id, t));
            const granted = this.game.economy.grant(row.user_id, { coins: data.coins, items: [...items].map(([id, qty]) => ({ id, qty })) }, {
                kind: 'adventure',
                details: { context: [`${adv.emoji ? `${adv.emoji} ` : ''}${adv.name}`], title: titles.length ? titles : undefined },
            });
            if (reason !== 'expired') {
                this.game.stats.inc(row.user_id, 'adventures_completed');
                this.game.progression.addXp(row.user_id, this.catalog.settings.xp.profit * 3, { boosted: true });
                this.game.cooldowns.set(row.user_id, 'adventure', this.game.cooldowns.durationFor(row.user_id, 'adventure'));
            }
            const visited = reason === 'expired' ? data.step + (data.phase === 'result' ? 1 : 0) : data.step;
            return {
                adventure: adv,
                reason,
                coins: granted.coins,
                found: Object.entries(data.found).map(([id, qty]) => ({ id, qty })),
                gearReturned: data.gear,
                lost: data.lost,
                lostAll: data.lostAll,
                titles: data.titles,
                steps: Math.min(visited, data.nodes.length),
            };
        });
    }

    /** Finalizes every expired adventure (called by the scheduler) so gear and loot are never lost to a timeout. */
    finalizeExpired() {
        let count = 0;
        for (const session of this.game.sessions.expired('adventure')) if (this.finalize(session, 'expired')) count++;
        return count;
    }
}
