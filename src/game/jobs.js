import { dayNumber } from './time.js';
import { UserError } from '../errors.js';

const SHIFT_TTL_MS = 60_000;
const SPOT_EMOJIS = ['🍎', '🍌', '🍇', '🍉', '🍒', '🥝', '🍍', '🥥', '🥕', '🌽', '🍄', '🥨'];

export class Jobs {
    constructor(game) {
        this.game = game;
    }

    get tz() {
        return this.game.config.timeZone;
    }

    today() {
        return dayNumber(this.game.now(), this.tz);
    }

    /**
     * Rolls the shift counters into the current day and fires users who missed their daily requirement.
     * Evaluated lazily (no cron), so downtime can never skip or double-run the daily check.
     */
    settle(userId) {
        return this.game.tx(() => {
            const user = this.game.users.get(userId);
            if (!user.job_id) return { fired: null };
            const today = this.today();
            if (user.job_day === today) return { fired: null };
            const job = this.game.catalog.jobById.get(user.job_id);
            let fired = !job;
            if (job && job.dailyShifts > 0) {
                // The day you were hired is a grace day; every later full day must meet the requirement.
                const lastCounted = user.job_day;
                if (lastCounted > user.job_hired_day && user.job_shifts_today < job.dailyShifts) fired = true;
                // Any skipped day after the grace day counts as zero shifts.
                if (today - 1 > Math.max(lastCounted, user.job_hired_day)) fired = true;
            }
            if (fired) {
                this.game.users.update(userId, { job_id: null, job_day: today, job_shifts_today: 0, job_success_today: 0 });
                return { fired: job ?? { name: 'your old job' } };
            }
            this.game.users.update(userId, { job_day: today, job_shifts_today: 0, job_success_today: 0 });
            return { fired: null };
        });
    }

    progress(userId) {
        return this.game.db.all('SELECT * FROM job_progress WHERE user_id = ?', userId);
    }

    jobProgress(userId, jobId) {
        return this.game.db.get('SELECT * FROM job_progress WHERE user_id = ? AND job_id = ?', userId, jobId) ?? { shifts: 0, promotions: 0, star: 0 };
    }

    totalShifts(userId) {
        return this.game.stats.counters(userId).total_shifts ?? 0;
    }

    apply(userId, jobId) {
        const job = this.game.catalog.jobById.get(jobId);
        if (!job) throw new UserError('That job does not exist. Pick one from the list.', { title: 'Unknown job' });
        return this.game.tx(() => {
            this.settle(userId);
            const user = this.game.users.get(userId);
            if (user.job_id === job.id) throw new UserError(`You already work as a **${job.name}**.`);
            if (user.job_id) throw new UserError('You already have a job. Use `/work resign` first.', { title: 'Already employed' });
            const shifts = this.totalShifts(userId);
            if (shifts < job.requiredShifts) {
                throw new UserError(`**${job.name}** needs **${job.requiredShifts}** total shifts. You have worked **${shifts}**.`, { title: 'Not qualified yet' });
            }
            const today = this.today();
            this.game.users.update(userId, { job_id: job.id, job_day: today, job_hired_day: today, job_shifts_today: 0, job_success_today: 0 });
            return job;
        });
    }

    resign(userId) {
        return this.game.tx(() => {
            const user = this.game.users.get(userId);
            const job = user.job_id ? this.game.catalog.jobById.get(user.job_id) : null;
            if (!user.job_id) throw new UserError('You don\'t have a job to resign from.', { title: 'Unemployed' });
            this.game.users.update(userId, { job_id: null, job_shifts_today: 0, job_success_today: 0 });
            return job;
        });
    }

    salaryFor(userId, job) {
        const { promotionBonus } = this.game.catalog.settings.work;
        const { promotions } = this.jobProgress(userId, job.id);
        return Math.floor(job.salary * (1 + promotions * promotionBonus));
    }

    shiftCooldownSeconds(user, job) {
        const minutes = this.game.effects.isPremium(user) ? job.cooldown / 2 : job.cooldown;
        return Math.round(minutes * 60);
    }

    /** Starts a shift: checks cooldown and creates a minigame session. */
    startShift(userId) {
        return this.game.tx(() => {
            const { fired } = this.settle(userId);
            if (fired) throw new UserError(`You were **fired** from your job as **${fired.name}** for missing your daily shifts. Apply again with \`/work apply\`.`, { title: 'You\'re fired!' });
            const user = this.game.users.get(userId);
            const job = this.game.catalog.jobById.get(user.job_id);
            if (!job) throw new UserError('You need a job first. Browse them with `/work list` and apply with `/work apply`.', { title: 'Unemployed' });
            const cd = this.game.cooldowns.tryUse(userId, 'work', this.shiftCooldownSeconds(user, job));
            if (!cd.ok) return { ok: false, readyAt: cd.readyAt, job };

            const rng = this.game.rng;
            const kind = rng.pick(['unscramble', 'spot', 'math']);
            let data;
            if (kind === 'unscramble') {
                const word = rng.pick(job.words);
                let scrambled = word;
                for (let i = 0; i < 10 && scrambled === word; i++) scrambled = rng.shuffle([...word]).join('');
                const pool = [...new Set(this.game.catalog.jobs.flatMap((j) => j.words))].filter((w) => w !== word);
                data = { kind, prompt: scrambled.toUpperCase(), options: rng.shuffle([word, ...rng.sample(pool, 3)]), answer: word };
            } else if (kind === 'spot') {
                const options = rng.sample(SPOT_EMOJIS, 5);
                data = { kind, prompt: rng.pick(options), options, answer: null };
                data.answer = data.prompt;
            } else {
                const a = rng.int(12, 89);
                const b = rng.int(11, 79);
                const answer = String(a + b);
                const wrong = new Set();
                while (wrong.size < 3) {
                    const delta = rng.pick([-10, -2, -1, 1, 2, 10, 11, -11]);
                    if (a + b + delta > 0) wrong.add(String(a + b + delta));
                }
                data = { kind, prompt: `${a} + ${b}`, options: rng.shuffle([answer, ...wrong]), answer };
            }
            const sessionId = this.game.sessions.create(userId, 'work', { ...data, jobId: job.id, startedAt: this.game.now() }, SHIFT_TTL_MS);
            return { ok: true, job, sessionId, game: data, expiresAt: this.game.now() + SHIFT_TTL_MS };
        });
    }

    /**
     * Completes a shift from a minigame answer (by option index; the session is consumed atomically).
     * @returns {null | { success: boolean, pay: number, job, promoted: boolean, star: boolean, answer: string }}
     */
    finishShift(userId, sessionId, index) {
        return this.game.tx(() => {
            const session = this.game.sessions.consume(sessionId, userId, 'work');
            if (!session) return null;
            const data = session.data;
            const choice = data.options[index];
            const job = this.game.catalog.jobById.get(data.jobId);
            const user = this.game.users.get(userId);
            if (!job || user.job_id !== job.id) return null;
            const success = choice === data.answer;
            const { partialPay, promotionEvery, maxPromotions } = this.game.catalog.settings.work;
            const pay = Math.floor(this.salaryFor(userId, job) * (success ? 1 : partialPay));
            const credited = this.game.economy.credit(userId, pay);
            this.game.economy.log(userId, { kind: 'work', wallet: credited, details: { context: [`${job.emoji} ${job.name}`] } });
            this.game.stats.inc(userId, 'work_earnings', credited);
            this.game.stats.inc(userId, 'total_shifts');

            const shiftsToday = user.job_shifts_today + 1;
            const successToday = user.job_success_today + (success ? 1 : 0);
            this.game.users.update(userId, { job_shifts_today: shiftsToday, job_success_today: successToday });
            this.game.stats.max(userId, 'best_shift_day', successToday);

            let promoted = false;
            let star = false;
            if (success) {
                const prog = this.jobProgress(userId, job.id);
                const shifts = prog.shifts + 1;
                let promotions = prog.promotions;
                if (shifts % promotionEvery === 0 && promotions < maxPromotions) {
                    promotions++;
                    promoted = true;
                    this.game.stats.inc(userId, 'promotions');
                }
                const earnedStar = promotions >= maxPromotions && !prog.star;
                star = earnedStar;
                this.game.db.run(
                    `INSERT INTO job_progress (user_id, job_id, shifts, promotions, star) VALUES (?, ?, ?, ?, ?)
                     ON CONFLICT (user_id, job_id) DO UPDATE SET shifts = excluded.shifts, promotions = excluded.promotions, star = MAX(star, excluded.star)`,
                    userId, job.id, shifts, promotions, earnedStar || prog.star ? 1 : 0,
                );
            }
            this.game.progression.addXp(userId, this.game.catalog.settings.xp.profit, { boosted: true });
            return { success, pay: credited, job, promoted, star, answer: data.answer, options: data.options, chosen: index, kind: data.kind, prompt: data.prompt, shiftsToday, dailyShifts: job.dailyShifts, salary: this.salaryFor(userId, job) };
        });
    }
}
