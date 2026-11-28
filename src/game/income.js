import { UserError } from '../errors.js';

const CHOICE_TTL_MS = 30_000;
export const TRIVIA_ANSWER_MS = 15_000;
const TRIVIA_REWARDS = { easy: [1_000, 1_600], medium: [1_500, 2_600], hard: [2_500, 4_000] };

/** Income commands. Every action is one transaction: cooldown + outcome + rewards + stats. */
export class Income {
    constructor(game) {
        this.game = game;
    }

    get catalog() {
        return this.game.catalog;
    }

    get rng() {
        return this.game.rng;
    }

    xp(userId, profit) {
        this.game.progression.addXp(userId, profit ? this.catalog.settings.xp.profit : this.catalog.settings.xp.neutral, { boosted: true });
    }

    /** A probability scaled by the user's luck (see Multipliers.lucky). */
    lucky(probability, luck) {
        return this.game.multipliers.lucky(probability, luck);
    }

    /** Credits a multiplied coin reward and returns the breakdown. */
    payout(userId, base) {
        const m = this.game.multipliers.apply(userId, base);
        const amount = this.game.economy.credit(userId, m.amount);
        return { coins: amount, bonus: Math.max(0, amount - base), percent: m.percent };
    }

    // ── /beg ─────────────────────────────────────────────────────────────────

    beg(userId) {
        return this.game.tx(() => {
            const cd = this.game.cooldowns.tryUse(userId, 'beg');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            const luck = this.game.multipliers.luck(userId);
            const persona = this.rng.pick(this.catalog.beg.personas);
            if (persona.special && this.rng.chance(this.lucky(persona.special.chance, luck))) {
                const pay = this.payout(userId, this.rng.int(...persona.special.coins));
                const qty = this.rng.int(...persona.special.qty);
                const added = this.game.inventory.add(userId, persona.special.item, qty);
                this.game.economy.log(userId, { kind: 'beg', wallet: pay.coins, items: [{ id: persona.special.item, qty: added }], details: { context: [persona.name] } });
                this.game.stats.inc(userId, 'beg_success');
                this.xp(userId, true);
                return { ok: true, persona, outcome: 'special', template: persona.special.text, ...pay, item: { id: persona.special.item, qty: added } };
            }
            if (this.rng.chance(this.lucky(persona.chance, luck))) {
                const pay = this.payout(userId, this.rng.int(...this.catalog.beg.coins));
                this.game.economy.log(userId, { kind: 'beg', wallet: pay.coins, details: { context: [persona.name] } });
                this.game.stats.inc(userId, 'beg_success');
                this.xp(userId, true);
                return { ok: true, persona, outcome: 'success', template: this.rng.pick(persona.success), ...pay };
            }
            this.xp(userId, false);
            const remark = this.rng.pick(persona.remarks ?? this.catalog.beg.failRemarks);
            return { ok: true, persona, outcome: 'fail', template: this.rng.pick(persona.fail), remark, coins: 0 };
        });
    }

    // ── /search ──────────────────────────────────────────────────────────────

    searchStart(userId) {
        return this.game.tx(() => {
            const cd = this.game.cooldowns.tryUse(userId, 'search');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            const locations = this.rng.sample(this.catalog.search.locations, 3);
            const sessionId = this.game.sessions.create(userId, 'search', { options: locations.map((l) => l.id) }, CHOICE_TTL_MS);
            return { ok: true, sessionId, locations, expiresAt: this.game.now() + CHOICE_TTL_MS };
        });
    }

    searchPick(userId, sessionId, locationId) {
        return this.game.tx(() => {
            const session = this.game.sessions.consume(sessionId, userId, 'search');
            if (!session || !session.data.options.includes(locationId)) return null;
            const loc = this.catalog.searchById.get(locationId);
            const options = session.data.options;
            const luck = this.game.multipliers.luck(userId);
            if (loc.special && this.rng.chance(this.lucky(loc.special.chance, luck))) {
                const pay = this.payout(userId, this.rng.int(...loc.special.coins));
                const added = this.game.inventory.add(userId, loc.special.item, 1);
                this.game.economy.log(userId, { kind: 'search', wallet: pay.coins, items: [{ id: loc.special.item, qty: added }], details: { context: [loc.name] } });
                this.game.stats.inc(userId, 'search_success');
                this.xp(userId, true);
                return { location: loc, options, outcome: 'special', template: loc.special.text, ...pay, item: { id: loc.special.item, qty: added } };
            }
            if (this.rng.chance(this.lucky(loc.chance, luck))) {
                const pay = this.payout(userId, this.rng.int(...loc.coins));
                let item = null;
                if (loc.drops?.length && this.rng.chance(this.lucky(this.catalog.search.itemDropChance, luck))) {
                    const drop = this.rng.weighted(loc.drops);
                    item = { id: drop.id, qty: this.game.inventory.add(userId, drop.id, 1) };
                }
                this.game.economy.log(userId, { kind: 'search', wallet: pay.coins, items: item ? [item] : [], details: { context: [loc.name] } });
                this.game.stats.inc(userId, 'search_success');
                this.xp(userId, true);
                const extra = item ? this.rng.pick(this.catalog.search.foundItem) : null;
                return { location: loc, options, outcome: 'success', template: this.rng.pick(loc.success), extra, ...pay, item };
            }
            this.xp(userId, false);
            return { location: loc, options, outcome: 'fail', template: this.rng.pick(loc.fail), coins: 0 };
        });
    }

    // ── /crime ───────────────────────────────────────────────────────────────

    crimeStart(userId) {
        return this.game.tx(() => {
            const min = this.catalog.settings.crime.minWallet;
            if (this.game.users.get(userId).wallet < min) {
                throw new UserError(`You need at least **${min.toLocaleString('en-US')}** coins in your wallet to commit a crime. Bail money isn't free.`, { title: 'Too broke for crime' });
            }
            const cd = this.game.cooldowns.tryUse(userId, 'crime');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            const crimes = this.rng.sample(this.catalog.crime.crimes, 3);
            const sessionId = this.game.sessions.create(userId, 'crime', { options: crimes.map((c) => c.id) }, CHOICE_TTL_MS);
            return { ok: true, sessionId, crimes, expiresAt: this.game.now() + CHOICE_TTL_MS };
        });
    }

    crimePick(userId, sessionId, crimeId) {
        return this.game.tx(() => {
            const session = this.game.sessions.consume(sessionId, userId, 'crime');
            if (!session || !session.data.options.includes(crimeId)) return null;
            const crime = this.catalog.crimeById.get(crimeId);
            const options = session.data.options;
            const luck = this.game.multipliers.luck(userId);
            if (crime.special && this.rng.chance(this.lucky(crime.special.chance, luck))) {
                const pay = this.payout(userId, this.rng.int(...crime.special.coins));
                const added = this.game.inventory.add(userId, crime.special.item, 1);
                this.game.economy.log(userId, { kind: 'crime', wallet: pay.coins, items: [{ id: crime.special.item, qty: added }], details: { context: [crime.name] } });
                this.game.stats.inc(userId, 'crime_success');
                this.xp(userId, true);
                return { crime, options, outcome: 'special', template: crime.special.text, ...pay, item: { id: crime.special.item, qty: added } };
            }
            const courage = this.game.effects.has(userId, 'courage') ? this.catalog.settings.effects.courageCrimeBonus : 0;
            if (this.rng.chance(this.lucky(Math.min(0.95, crime.chance + courage), luck))) {
                const pay = this.payout(userId, this.rng.int(...crime.coins));
                this.game.economy.log(userId, { kind: 'crime', wallet: pay.coins, details: { context: [crime.name] } });
                this.game.stats.inc(userId, 'crime_success');
                this.xp(userId, true);
                return { crime, options, outcome: 'success', template: this.rng.pick(crime.success), ...pay };
            }
            this.xp(userId, false);
            if (this.rng.chance(this.catalog.crime.caughtFineChance)) {
                const fine = this.game.economy.debitUpTo(userId, this.rng.int(...crime.fine));
                if (fine > 0) this.game.economy.log(userId, { kind: 'crime fine', wallet: -fine, details: { context: [crime.name] } });
                return { crime, options, outcome: 'fined', template: this.rng.pick(crime.caughtFined), coins: 0, fine };
            }
            return { crime, options, outcome: 'fail', template: this.rng.pick(crime.caughtSafe), coins: 0 };
        });
    }

    // ── /dig /fish /hunt ─────────────────────────────────────────────────────

    gather(userId, kind) {
        const g = this.catalog.gathering[kind];
        return this.game.tx(() => {
            const toolId = this.game.inventory.firstOwned(userId, g.tools);
            if (!toolId) {
                const basic = this.catalog.itemById.get(g.tools[g.tools.length - 1]);
                throw new UserError(`You need a **${basic.name}** to ${kind}. Buy one in \`/shop\` or craft it with \`/craft\`.`, { title: 'Missing tool' });
            }
            const cd = this.game.cooldowns.tryUse(userId, kind);
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };

            const luck = this.game.multipliers.luck(userId);
            const outcome = this.rng.weighted(Object.entries(g.outcomes).map(([key, weight]) => ({ key, weight: key === 'fail' ? weight / (1 + luck / 100) : weight }))).key;
            const result = { ok: true, kind, outcome, template: this.rng.pick(g.messages[outcome]), coins: 0, bonus: 0, percent: 0, item: null, tokens: 0, broke: null, tool: toolId };
            const items = [];
            if (outcome === 'coins' || outcome === 'both') Object.assign(result, this.payout(userId, this.rng.int(...g.coins)));
            if (outcome === 'item' || outcome === 'both') {
                const loot = this.rng.weighted(g.loot);
                const added = this.game.inventory.add(userId, loot.id, 1);
                result.item = { id: loot.id, qty: added };
                items.push(result.item);
            }
            if (g.tokens && outcome !== 'fail') result.tokens = this.game.economy.addCurrency(userId, 'fish_tokens', this.rng.int(...g.tokens));
            if (outcome !== 'fail') this.game.stats.inc(userId, g.stat);

            const breakable = !toolId.startsWith('golden_');
            if (breakable && this.rng.chance(this.catalog.settings.toolBreakChance[kind])) {
                this.game.inventory.remove(userId, toolId, 1);
                result.broke = toolId;
                items.push({ id: toolId, qty: -1 });
            }
            if (result.coins || items.length || result.tokens) {
                this.game.economy.log(userId, { kind, wallet: result.coins, items, currencies: result.tokens ? { fish_tokens: result.tokens } : {} });
            }
            this.xp(userId, outcome !== 'fail');
            return result;
        });
    }

    // ── /postmemes ───────────────────────────────────────────────────────────

    /**
     * Posts a meme. With `sessionId` (the prompt message), the prompt is consumed in the same transaction,
     * so a double click posts once and an error leaves the prompt usable.
     */
    postmeme(userId, platformId, styleId, { sessionId } = {}) {
        const pm = this.catalog.postmemes;
        const platform = pm.platforms.find((p) => p.id === platformId);
        const style = pm.styles.find((s) => s.id === styleId);
        if (!platform || !style) throw new UserError('Pick a platform and a meme style.');
        return this.game.tx(() => {
            if (!this.game.inventory.has(userId, 'laptop')) throw new UserError('You need a **Laptop** to post memes. Buy one in `/shop` or craft it with `/craft`.', { title: 'Missing tool' });
            if (sessionId && !this.game.sessions.get(sessionId, userId, 'postmemes')) return { ok: false, expired: true };
            const cd = this.game.cooldowns.tryUse(userId, 'postmemes');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            if (sessionId) this.game.sessions.consume(sessionId, userId, 'postmemes');

            const luck = this.game.multipliers.luck(userId);
            const weights = Object.entries(platform.outcomes).map(([key, w]) => ({ key, weight: w * (style.modifiers[key] ?? 1) * (key === 'viral' || key === 'good' ? 1 + luck / 100 : 1) }));
            const outcome = this.rng.weighted(weights).key;
            const result = {
                ok: true, platform, style, outcome, headline: this.rng.pick(pm.headlines[outcome]), template: this.rng.pick(pm.bodies[outcome]),
                coins: 0, bonus: 0, percent: 0, item: null, broke: false, readyAt: cd.readyAt,
            };
            const reward = pm.rewards[outcome];
            const items = [];
            if (reward) {
                Object.assign(result, this.payout(userId, this.rng.int(...reward.coins)));
                if (this.rng.chance(reward.itemChance)) {
                    const id = this.rng.pick(reward.items);
                    result.item = { id, qty: this.game.inventory.add(userId, id, 1) };
                    items.push(result.item);
                }
                this.game.stats.inc(userId, 'postmemes_success');
            }
            if (outcome === 'dead') {
                const [deadDefault] = this.catalog.settings.cooldowns.postmemes_dead;
                result.readyAt = this.game.cooldowns.set(userId, 'postmemes', deadDefault * 1000);
            }
            if (this.rng.chance(this.catalog.settings.toolBreakChance.postmemes)) {
                this.game.inventory.remove(userId, 'laptop', 1);
                result.broke = true;
                items.push({ id: 'laptop', qty: -1 });
            }
            if (result.coins || items.length) this.game.economy.log(userId, { kind: 'postmemes', wallet: result.coins, items, details: { context: [`${platform.name} · ${style.name}`] } });
            this.xp(userId, Boolean(reward));
            return result;
        });
    }

    // ── /trivia ──────────────────────────────────────────────────────────────

    triviaStart(userId, question) {
        return this.game.tx(() => {
            const cd = this.game.cooldowns.tryUse(userId, 'trivia');
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt };
            const answers = this.rng.shuffle([question.correct, ...question.incorrect]);
            const correctIndex = answers.indexOf(question.correct);
            const now = this.game.now();
            const q = { question: question.question, category: question.category, difficulty: question.difficulty, source: question.source ?? null };
            const sessionId = this.game.sessions.create(userId, 'trivia', { correctIndex, answers, difficulty: question.difficulty, startedAt: now, q }, TRIVIA_ANSWER_MS + 10_000);
            return { ok: true, sessionId, question, answers, deadline: now + TRIVIA_ANSWER_MS };
        });
    }

    triviaAnswer(userId, sessionId, index) {
        return this.game.tx(() => {
            const session = this.game.sessions.consume(sessionId, userId, 'trivia');
            if (!session) return null;
            const { correctIndex, answers, difficulty, startedAt, q } = session.data;
            const elapsed = this.game.now() - startedAt;
            const timedOut = elapsed > TRIVIA_ANSWER_MS;
            const correct = !timedOut && index === correctIndex;
            this.game.stats.inc(userId, 'trivia_played');
            const result = { correct, timedOut, answers, correctIndex, chosen: index, elapsed, q, coins: 0, bonus: 0, percent: 0, item: null };
            if (correct) {
                Object.assign(result, this.payout(userId, this.rng.int(...(TRIVIA_REWARDS[difficulty] ?? TRIVIA_REWARDS.medium))));
                if (this.rng.chance(this.lucky(0.2, this.game.multipliers.luck(userId)))) result.item = { id: 'trivia_trophy', qty: this.game.inventory.add(userId, 'trivia_trophy', 1) };
                this.game.economy.log(userId, { kind: 'trivia', wallet: result.coins, items: result.item ? [result.item] : [] });
                this.game.stats.inc(userId, 'trivia_correct');
            }
            this.xp(userId, correct);
            return result;
        });
    }
}
