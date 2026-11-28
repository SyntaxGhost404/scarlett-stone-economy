import { container, separator, text, v2 } from './components.js';
import { Colors } from './theme.js';
import { duration, ts } from './format.js';

/** Small ephemeral Components V2 card used for errors and confirmations. */
export function notice({ title, body, accent = Colors.neutral, footer, ephemeral = true }) {
    const parts = [];
    parts.push(text(title ? `### ${title}${body ? `\n${body}` : ''}` : body));
    if (footer) parts.push(text(`-# ${footer}`));
    return v2([container(parts, { accent })], { ephemeral });
}

export const errorMessage = (body, title = 'Hold up') => notice({ title, body, accent: Colors.danger });
export const successMessage = (body, title) => notice({ title, body, accent: Colors.success });
export const infoMessage = (body, title) => notice({ title, body, accent: Colors.info });

/** Cooldown card: tells the user exactly when the command becomes available again. */
export function cooldownMessage({ command, readyAt, defaultMs, premiumMs, isPremium }) {
    const lines = [`You can use \`/${command}\` again ${ts(readyAt)}.`];
    if (defaultMs && premiumMs && defaultMs !== premiumMs) {
        lines.push(`-# Cooldown: **${duration(defaultMs)}** · Premium: **${duration(premiumMs)}**${isPremium ? ' (active)' : ''}`);
    }
    return v2([container([text(`### Slow down a little\n${lines.join('\n')}`)], { accent: Colors.warning })], { ephemeral: true });
}

/** A "this menu belongs to someone else" reply. */
export const notYourMenu = (ownerId, command) =>
    errorMessage(`This menu belongs to <@${ownerId}>.${command ? ` Run \`/${command}\` to open your own.` : ''}`, 'Not your menu');

/** A "this button outlived its game/session" reply. */
export const expiredMessage = (command) =>
    errorMessage(`This ${command ? `\`/${command}\` ` : ''}menu has expired. Run the command again to start fresh.`, 'Expired');

export { separator };
