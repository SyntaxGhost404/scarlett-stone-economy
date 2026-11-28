import crypto from 'node:crypto';
import { InteractionType } from '../discord/constants.js';
import { errorMessage, expiredMessage } from '../ui/messages.js';
import { UserError } from '../errors.js';
import { silentLogger } from '../logger.js';

/**
 * Routes interactions to command modules.
 *
 * A command module looks like:
 *   { name, description, options?, run?(ctx), subcommands?: { name: { description, options?, run } },
 *     groups?: { name: { description, subcommands } }, autocomplete?(ctx),
 *     components?: { [namespace]: (ctx, { action, args }) => … }, modals?: { [namespace]: … } }
 */
export class Router {
    constructor({ logger = silentLogger, hooks = {} } = {}) {
        this.logger = logger;
        this.hooks = hooks;
        this.commands = new Map();
        this.components = new Map();
        this.modals = new Map();
    }

    register(module) {
        if (this.commands.has(module.name)) throw new Error(`Duplicate command /${module.name}`);
        this.commands.set(module.name, module);
        for (const [ns, handler] of Object.entries(module.components ?? {})) {
            if (this.components.has(ns)) throw new Error(`Duplicate component namespace "${ns}" (/${module.name})`);
            this.components.set(ns, { handler, command: module.name });
        }
        for (const [ns, handler] of Object.entries(module.modals ?? {})) {
            if (this.modals.has(ns)) throw new Error(`Duplicate modal namespace "${ns}" (/${module.name})`);
            this.modals.set(ns, { handler, command: module.name });
        }
        return this;
    }

    resolveCommand(ctx) {
        const module = this.commands.get(ctx.commandName);
        if (!module) return null;
        if (ctx.subcommandGroup) return module.groups?.[ctx.subcommandGroup]?.subcommands?.[ctx.subcommand]?.run ?? null;
        if (ctx.subcommand) return module.subcommands?.[ctx.subcommand]?.run ?? null;
        return module.run ?? null;
    }

    /** @param {import('./context.js').InteractionContext} ctx */
    async handle(ctx) {
        const started = Date.now();
        try {
            switch (ctx.type) {
                case InteractionType.ApplicationCommand: {
                    const run = this.resolveCommand(ctx);
                    if (!run) {
                        await ctx.reply(errorMessage('This command is not available right now. It may have been removed or renamed.'));
                        return;
                    }
                    await this.hooks.beforeCommand?.(ctx);
                    await run(ctx);
                    break;
                }
                case InteractionType.ApplicationCommandAutocomplete: {
                    const module = this.commands.get(ctx.commandName);
                    try {
                        if (module?.autocomplete) await module.autocomplete(ctx);
                    } finally {
                        if (!ctx.acknowledged) await ctx.autocomplete([]);
                    }
                    return;
                }
                case InteractionType.MessageComponent:
                case InteractionType.ModalSubmit: {
                    const table = ctx.isModal ? this.modals : this.components;
                    const parsed = ctx.parsedId;
                    const entry = parsed ? table.get(parsed.namespace) : null;
                    if (!entry) {
                        await ctx.reply(expiredMessage());
                        return;
                    }
                    await this.hooks.beforeComponent?.(ctx, entry.command);
                    await entry.handler(ctx, { action: parsed.action, args: parsed.args });
                    break;
                }
                default:
                    this.logger.debug(`Ignoring interaction type ${ctx.type}`);
                    return;
            }
            if (!ctx.acknowledged) {
                this.logger.error(`Handler for ${ctx.commandPath || ctx.customId} finished without responding`);
                await ctx.reply(errorMessage('Something went wrong while handling that. Please try again.'));
            }
            await this.hooks.after?.(ctx);
        } catch (err) {
            await this.handleError(ctx, err);
        } finally {
            ctx.dispose();
            const ms = Date.now() - started;
            if (ms > 1500) this.logger.warn(`Slow interaction ${ctx.commandPath || ctx.customId}: ${ms}ms`);
        }
    }

    async handleError(ctx, err) {
        let message;
        if (err instanceof UserError) {
            message = errorMessage(err.message, err.title);
        } else {
            const ref = crypto.randomBytes(3).toString('hex');
            this.logger.error(`Interaction ${ctx.commandPath || ctx.customId} failed (ref ${ref})`, err);
            message = errorMessage(`Something went wrong on our side. Please try again in a moment.\n-# Reference: \`${ref}\``, 'Oops');
        }
        if (ctx.isAutocomplete) return;
        try {
            if (ctx.state === 'modal' || ctx.state === 'autocompleted' || ctx.state === 'failed') return;
            if (!ctx.acknowledged) await ctx.reply(message);
            else await ctx.followUp(message);
        } catch (sendErr) {
            this.logger.warn('Could not report an interaction error to the user', { error: sendErr.message });
        }
    }
}
