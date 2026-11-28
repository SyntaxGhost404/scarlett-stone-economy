import { ButtonStyle, ComponentType, SeparatorSpacing, TextInputStyle } from '../discord/constants.js';

// Small, dependency-free builders that produce raw Discord component JSON.
// Messages built from these are rendered with the IS_COMPONENTS_V2 flag unless noted otherwise.

const clean = (obj) => {
    for (const key of Object.keys(obj)) if (obj[key] === undefined) delete obj[key];
    return obj;
};

/** Container: a card with an optional accent colour bar. */
export const container = (components, { accent, spoiler } = {}) =>
    clean({ type: ComponentType.Container, components: components.filter(Boolean), accent_color: accent ?? undefined, spoiler: spoiler || undefined });

/** Text Display: markdown text. */
export const text = (content) => ({ type: ComponentType.TextDisplay, content });

/** Separator: vertical spacing, optionally with a divider line. */
export const separator = ({ divider = true, large = false } = {}) => ({
    type: ComponentType.Separator,
    divider,
    spacing: large ? SeparatorSpacing.Large : SeparatorSpacing.Small,
});

/** Action Row with up to 5 buttons or exactly one select. */
export const row = (...components) => ({ type: ComponentType.ActionRow, components: components.flat().filter(Boolean) });

/** Section: 1-3 text displays with a button or thumbnail accessory. */
export const section = (texts, accessory) => ({
    type: ComponentType.Section,
    components: (Array.isArray(texts) ? texts : [texts]).map((t) => (typeof t === 'string' ? text(t) : t)),
    accessory,
});

export const thumbnail = (url, { description, spoiler } = {}) =>
    clean({ type: ComponentType.Thumbnail, media: { url }, description, spoiler: spoiler || undefined });

export const gallery = (items) => ({
    type: ComponentType.MediaGallery,
    items: items.map((item) => (typeof item === 'string' ? { media: { url: item } } : clean({ media: { url: item.url }, description: item.description, spoiler: item.spoiler }))),
});

const STYLE = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };

/**
 * @param {{ id?: string, url?: string, label?: string, emoji?: object|null, style?: 'primary'|'secondary'|'success'|'danger', disabled?: boolean }} options
 */
export const button = ({ id, url, label, emoji, style = 'secondary', disabled = false }) =>
    clean({
        type: ComponentType.Button,
        style: url ? ButtonStyle.Link : STYLE[style] ?? ButtonStyle.Secondary,
        custom_id: url ? undefined : id,
        url,
        label: label || undefined,
        emoji: emoji || undefined,
        disabled: disabled || undefined,
    });

/**
 * @param {{ id: string, options: Array<{label: string, value: string, description?: string, emoji?: object, default?: boolean}>,
 *           placeholder?: string, min?: number, max?: number, disabled?: boolean, required?: boolean }} options
 */
export const stringSelect = ({ id, options, placeholder, min, max, disabled, required }) =>
    clean({
        type: ComponentType.StringSelect,
        custom_id: id,
        options: options.map((o) => clean({ label: o.label, value: o.value, description: o.description || undefined, emoji: o.emoji || undefined, default: o.default || undefined })),
        placeholder,
        min_values: min,
        max_values: max,
        disabled: disabled || undefined,
        required,
    });

export const userSelect = ({ id, placeholder, min, max, disabled, required, defaults }) =>
    clean({
        type: ComponentType.UserSelect,
        custom_id: id,
        placeholder,
        min_values: min,
        max_values: max,
        disabled: disabled || undefined,
        required,
        default_values: defaults?.map((uid) => ({ id: uid, type: 'user' })),
    });

// ── Modals ──────────────────────────────────────────────────────────────────

export const modal = ({ id, title, components }) => ({ custom_id: id, title, components: components.filter(Boolean) });

/** Label wraps one modal input with a title (≤45 chars) and description (≤100 chars). */
export const label = ({ label: labelText, description, component }) =>
    clean({ type: ComponentType.Label, label: labelText, description: description || undefined, component });

export const textInput = ({ id, style = 'short', placeholder, value, min, max, required = true }) =>
    clean({
        type: ComponentType.TextInput,
        custom_id: id,
        style: style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short,
        placeholder,
        value,
        min_length: min,
        max_length: max,
        required,
    });

export const radioGroup = ({ id, options, required = true }) => ({
    type: ComponentType.RadioGroup,
    custom_id: id,
    options: options.map((o) => clean({ value: o.value, label: o.label, description: o.description || undefined, default: o.default || undefined })),
    required,
});

export const checkboxGroup = ({ id, options, min, max, required = true }) =>
    clean({
        type: ComponentType.CheckboxGroup,
        custom_id: id,
        options: options.map((o) => clean({ value: o.value, label: o.label, description: o.description || undefined, default: o.default || undefined })),
        min_values: min,
        max_values: max,
        required,
    });

// ── Messages ────────────────────────────────────────────────────────────────

/** A Components V2 message. */
export const v2 = (components, { ephemeral = false } = {}) => ({ v2: true, components: components.filter(Boolean), ephemeral });

/** A classic message (content / embeds + legacy action rows). */
export const classic = ({ content, embeds, components, ephemeral = false }) => ({ v2: false, content, embeds, components, ephemeral });
