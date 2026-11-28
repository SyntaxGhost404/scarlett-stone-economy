import { Colors } from './ui/theme.js';

/**
 * Background jobs. Everything here is idempotent and safe to run at any interval or after downtime:
 * game rules (job firing, streaks, cooldowns) are evaluated lazily and never depend on a timer firing.
 */
export function startScheduler({ game, api, logger, trivia, config }) {
    const timers = [];
    const every = (ms, name, fn) => {
        let running = false;
        const run = async () => {
            if (running) return;
            running = true;
            try {
                await fn();
            } catch (err) {
                logger.error(`Scheduled task "${name}" failed`, err);
            } finally {
                running = false;
            }
        };
        const timer = setInterval(run, ms);
        timer.unref?.();
        timers.push(timer);
        return run;
    };

    every(5 * 60_000, 'maintenance', () => {
        const result = game.maintenance();
        if (Object.values(result).some((v) => v > 0)) logger.debug('Maintenance finished', result);
    });

    every(60_000, 'premium-expiry', async () => {
        for (const { id } of game.effects.expiredPremium(25)) {
            // Mark first so a failing DM can never cause repeated notifications.
            game.effects.markPremiumNotified(id);
            await api.sendDM(id, {
                embeds: [{
                    title: 'Your Premium has expired',
                    description: 'Thanks for supporting the bot! Your cooldowns are back to normal. Use another **Premium Pass** from `/shop` whenever you like.',
                    color: Colors.neutral,
                }],
                allowed_mentions: { parse: [] },
            }).catch((err) => logger.debug('Could not DM premium expiry', { userId: id, error: err.message }));
        }
    });

    if (config.triviaSource === 'opentdb' && trivia) {
        const refill = every(60_000, 'trivia-refill', () => trivia.refill());
        void refill();
    }

    return {
        stop() {
            for (const timer of timers) clearInterval(timer);
        },
    };
}
