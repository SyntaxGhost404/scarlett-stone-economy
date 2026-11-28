import { ButtonStyle, ComponentType as T } from '../discord/constants.js';

// Validates outgoing payloads against the limits in the Discord component / message reference.
// Catching these locally turns a production 400 into a failing test.

const SELECTS = new Set([T.StringSelect, T.UserSelect, T.RoleSelect, T.MentionableSelect, T.ChannelSelect]);
const V2_TOP_LEVEL = new Set([T.ActionRow, T.Section, T.TextDisplay, T.MediaGallery, T.File, T.Separator, T.Container]);
const CONTAINER_CHILDREN = new Set([T.ActionRow, T.Section, T.TextDisplay, T.MediaGallery, T.File, T.Separator]);
const LABEL_CHILDREN = new Set([T.TextInput, T.StringSelect, T.UserSelect, T.RoleSelect, T.MentionableSelect, T.ChannelSelect, T.FileUpload, T.RadioGroup, T.CheckboxGroup, T.Checkbox]);
const MODAL_TOP_LEVEL = new Set([T.Label, T.TextDisplay, T.ActionRow]);

export class PayloadValidationError extends Error {
    constructor(problems) {
        super(`Invalid Discord payload:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
        this.name = 'PayloadValidationError';
        this.problems = problems;
    }
}

class Checker {
    constructor() {
        this.problems = [];
        this.customIds = new Set();
        this.count = 0;
        this.textLength = 0;
    }

    fail(path, msg) {
        this.problems.push(`${path}: ${msg}`);
    }

    str(path, value, { min = 0, max, required = false } = {}) {
        if (value === undefined || value === null) {
            if (required) this.fail(path, 'is required');
            return;
        }
        if (typeof value !== 'string') return this.fail(path, `must be a string (got ${typeof value})`);
        if (value.length < min) this.fail(path, `must be at least ${min} characters`);
        if (max !== undefined && value.length > max) this.fail(path, `must be at most ${max} characters (got ${value.length})`);
    }

    customId(path, id) {
        this.str(path, id, { min: 1, max: 100, required: true });
        if (typeof id === 'string') {
            if (this.customIds.has(id)) this.fail(path, `duplicate custom_id "${id}"`);
            this.customIds.add(id);
        }
    }

    emoji(path, emoji) {
        if (emoji === undefined) return;
        if (!emoji || typeof emoji !== 'object') return this.fail(path, 'must be a partial emoji object');
        if (emoji.id !== undefined && emoji.id !== null && !/^\d{17,21}$/.test(String(emoji.id))) this.fail(`${path}.id`, 'must be a snowflake');
        if (!emoji.id && !emoji.name) this.fail(path, 'needs a name (unicode) or id (custom)');
    }

    button(path, b, inModal) {
        if (inModal) this.fail(path, 'buttons are not allowed in modals');
        if (!Object.values(ButtonStyle).includes(b.style)) this.fail(`${path}.style`, `invalid style ${b.style}`);
        if (b.style === ButtonStyle.Link) {
            this.str(`${path}.url`, b.url, { min: 1, max: 512, required: true });
            if (b.custom_id !== undefined) this.fail(path, 'link buttons cannot have a custom_id');
        } else if (b.style === ButtonStyle.Premium) {
            if (!b.sku_id) this.fail(path, 'premium buttons need a sku_id');
        } else {
            this.customId(`${path}.custom_id`, b.custom_id);
            if (b.url !== undefined) this.fail(path, 'non-link buttons cannot have a url');
        }
        this.str(`${path}.label`, b.label, { max: 80 });
        if (!b.label && !b.emoji && b.style !== ButtonStyle.Premium) this.fail(path, 'needs a label or an emoji');
        this.emoji(`${path}.emoji`, b.emoji);
    }

    select(path, s, inModal) {
        this.customId(`${path}.custom_id`, s.custom_id);
        this.str(`${path}.placeholder`, s.placeholder, { max: 150 });
        if (inModal && s.disabled !== undefined) this.fail(path, 'disabled is not allowed in modals');
        const min = s.min_values ?? 1;
        const max = s.max_values ?? 1;
        if (min < 0 || min > 25) this.fail(`${path}.min_values`, 'must be 0-25');
        if (max < 1 || max > 25) this.fail(`${path}.max_values`, 'must be 1-25');
        if (min > max) this.fail(path, 'min_values cannot exceed max_values');
        if (s.type === T.StringSelect) {
            if (!Array.isArray(s.options) || s.options.length < 1 || s.options.length > 25) {
                this.fail(`${path}.options`, 'must contain 1-25 options');
                return;
            }
            if (max > s.options.length) this.fail(`${path}.max_values`, 'cannot exceed the number of options');
            const values = new Set();
            let defaults = 0;
            s.options.forEach((o, i) => {
                const p = `${path}.options[${i}]`;
                this.str(`${p}.label`, o.label, { min: 1, max: 100, required: true });
                this.str(`${p}.value`, o.value, { min: 1, max: 100, required: true });
                this.str(`${p}.description`, o.description, { max: 100 });
                this.emoji(`${p}.emoji`, o.emoji);
                if (values.has(o.value)) this.fail(p, `duplicate option value "${o.value}"`);
                values.add(o.value);
                if (o.default) defaults++;
            });
            if (defaults > max) this.fail(path, 'more default options than max_values');
        }
    }

    component(path, c, ctx) {
        if (!c || typeof c !== 'object') return this.fail(path, 'must be a component object');
        this.count++;
        switch (c.type) {
            case T.ActionRow: {
                const kids = c.components ?? [];
                if (kids.length === 0) return this.fail(path, 'action rows need at least one component');
                const buttons = kids.filter((k) => k.type === T.Button).length;
                const selects = kids.filter((k) => SELECTS.has(k.type)).length;
                if (selects > 0 && (selects !== 1 || kids.length !== 1)) this.fail(path, 'a select must be the only component in its action row');
                if (buttons > 5) this.fail(path, 'action rows hold at most 5 buttons');
                kids.forEach((k, i) => {
                    const p = `${path}.components[${i}]`;
                    if (k.type === T.TextInput && ctx.modal) {
                        this.count++;
                        this.textInput(p, k, true);
                    } else if (k.type === T.Button || SELECTS.has(k.type)) this.component(p, k, ctx);
                    else this.fail(p, `type ${k.type} cannot be placed in an action row`);
                });
                break;
            }
            case T.Button:
                this.button(path, c, ctx.modal);
                break;
            case T.StringSelect:
            case T.UserSelect:
            case T.RoleSelect:
            case T.MentionableSelect:
            case T.ChannelSelect:
                this.select(path, c, ctx.modal);
                break;
            case T.TextDisplay:
                this.str(`${path}.content`, c.content, { min: 1, max: 4000, required: true });
                if (typeof c.content === 'string') this.textLength += c.content.length;
                break;
            case T.Section: {
                const kids = c.components ?? [];
                if (kids.length < 1 || kids.length > 3) this.fail(path, 'sections hold 1-3 text displays');
                kids.forEach((k, i) => {
                    if (k.type !== T.TextDisplay) this.fail(`${path}.components[${i}]`, 'section children must be text displays');
                    this.component(`${path}.components[${i}]`, k, ctx);
                });
                if (!c.accessory) this.fail(path, 'sections need an accessory');
                else if (c.accessory.type !== T.Button && c.accessory.type !== T.Thumbnail) this.fail(`${path}.accessory`, 'must be a button or thumbnail');
                else this.component(`${path}.accessory`, c.accessory, ctx);
                break;
            }
            case T.Thumbnail:
                this.str(`${path}.media.url`, c.media?.url, { min: 1, required: true });
                this.str(`${path}.description`, c.description, { max: 1024 });
                break;
            case T.MediaGallery:
                if (!Array.isArray(c.items) || c.items.length < 1 || c.items.length > 10) this.fail(`${path}.items`, 'must contain 1-10 items');
                (c.items ?? []).forEach((item, i) => {
                    this.str(`${path}.items[${i}].media.url`, item.media?.url, { min: 1, required: true });
                    this.str(`${path}.items[${i}].description`, item.description, { max: 1024 });
                });
                break;
            case T.File:
                if (!c.file?.url?.startsWith('attachment://')) this.fail(`${path}.file.url`, 'must use attachment://');
                break;
            case T.Separator:
                if (c.spacing !== undefined && c.spacing !== 1 && c.spacing !== 2) this.fail(`${path}.spacing`, 'must be 1 or 2');
                break;
            case T.Container:
                if (c.accent_color !== undefined && c.accent_color !== null && (!Number.isInteger(c.accent_color) || c.accent_color < 0 || c.accent_color > 0xffffff)) {
                    this.fail(`${path}.accent_color`, 'must be an RGB integer');
                }
                if (!Array.isArray(c.components) || c.components.length === 0) this.fail(path, 'containers need at least one component');
                (c.components ?? []).forEach((k, i) => {
                    if (!CONTAINER_CHILDREN.has(k.type)) this.fail(`${path}.components[${i}]`, `type ${k.type} cannot be placed in a container`);
                    this.component(`${path}.components[${i}]`, k, ctx);
                });
                break;
            case T.Label:
                if (!ctx.modal) this.fail(path, 'labels are only valid in modals');
                this.str(`${path}.label`, c.label, { min: 1, max: 45, required: true });
                this.str(`${path}.description`, c.description, { max: 100 });
                if (!c.component || !LABEL_CHILDREN.has(c.component.type)) this.fail(`${path}.component`, 'invalid label child');
                else if (c.component.type === T.TextInput) {
                    this.count++;
                    this.textInput(`${path}.component`, c.component, false);
                } else this.modalInput(`${path}.component`, c.component, ctx);
                break;
            default:
                this.fail(path, `unsupported component type ${c.type}`);
        }
    }

    textInput(path, input, legacyLabel) {
        this.customId(`${path}.custom_id`, input.custom_id);
        if (input.style !== 1 && input.style !== 2) this.fail(`${path}.style`, 'must be 1 or 2');
        if (legacyLabel) this.str(`${path}.label`, input.label, { min: 1, max: 45, required: true });
        else if (input.label !== undefined) this.fail(`${path}.label`, 'text inputs inside a Label must not set label');
        this.str(`${path}.placeholder`, input.placeholder, { max: 100 });
        this.str(`${path}.value`, input.value, { max: 4000 });
        if (input.min_length !== undefined && (input.min_length < 0 || input.min_length > 4000)) this.fail(`${path}.min_length`, 'must be 0-4000');
        if (input.max_length !== undefined && (input.max_length < 1 || input.max_length > 4000)) this.fail(`${path}.max_length`, 'must be 1-4000');
        if (input.min_length !== undefined && input.max_length !== undefined && input.min_length > input.max_length) this.fail(path, 'min_length > max_length');
    }

    modalInput(path, c, ctx) {
        this.count++;
        if (SELECTS.has(c.type)) {
            this.count--;
            this.component(path, c, ctx);
            return;
        }
        if (c.type === T.RadioGroup || c.type === T.CheckboxGroup) {
            this.customId(`${path}.custom_id`, c.custom_id);
            const n = c.options?.length ?? 0;
            const [lo, hi] = c.type === T.RadioGroup ? [2, 10] : [1, 10];
            if (n < lo || n > hi) this.fail(`${path}.options`, `must contain ${lo}-${hi} options`);
            const values = new Set();
            (c.options ?? []).forEach((o, i) => {
                this.str(`${path}.options[${i}].label`, o.label, { min: 1, max: 100, required: true });
                this.str(`${path}.options[${i}].value`, o.value, { min: 1, max: 100, required: true });
                this.str(`${path}.options[${i}].description`, o.description, { max: 100 });
                if (values.has(o.value)) this.fail(`${path}.options[${i}]`, 'duplicate value');
                values.add(o.value);
            });
            if (c.type === T.CheckboxGroup) {
                if (c.min_values !== undefined && (c.min_values < 0 || c.min_values > 10)) this.fail(`${path}.min_values`, 'must be 0-10');
                if (c.max_values !== undefined && (c.max_values < 1 || c.max_values > 10 || c.max_values > n)) this.fail(`${path}.max_values`, 'must be 1-10 and ≤ options');
                if (c.required !== false && c.min_values === 0) this.fail(`${path}.min_values`, 'must be ≥1 when required');
            }
        } else if (c.type === T.Checkbox) {
            this.customId(`${path}.custom_id`, c.custom_id);
        } else if (c.type === T.FileUpload) {
            this.customId(`${path}.custom_id`, c.custom_id);
        }
    }
}

function embedProblems(embeds, checker) {
    if (!Array.isArray(embeds)) return;
    if (embeds.length > 10) checker.fail('embeds', 'at most 10 embeds');
    let total = 0;
    embeds.forEach((e, i) => {
        const p = `embeds[${i}]`;
        checker.str(`${p}.title`, e.title, { max: 256 });
        checker.str(`${p}.description`, e.description, { max: 4096 });
        checker.str(`${p}.footer.text`, e.footer?.text, { max: 2048 });
        checker.str(`${p}.author.name`, e.author?.name, { max: 256 });
        if (e.color !== undefined && (!Number.isInteger(e.color) || e.color < 0 || e.color > 0xffffff)) checker.fail(`${p}.color`, 'must be an RGB integer');
        if ((e.fields?.length ?? 0) > 25) checker.fail(`${p}.fields`, 'at most 25 fields');
        (e.fields ?? []).forEach((f, j) => {
            checker.str(`${p}.fields[${j}].name`, f.name, { min: 1, max: 256, required: true });
            checker.str(`${p}.fields[${j}].value`, f.value, { min: 1, max: 1024, required: true });
            total += (f.name?.length ?? 0) + (f.value?.length ?? 0);
        });
        total += (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text?.length ?? 0) + (e.author?.name?.length ?? 0);
    });
    if (total > 6000) checker.fail('embeds', `combined embed text must be ≤ 6000 characters (got ${total})`);
}

/**
 * Validates a message body (as sent to Discord). Returns a list of problems (empty = valid).
 * @param {object} body
 */
export function validateMessageBody(body) {
    const checker = new Checker();
    const isV2 = ((body.flags ?? 0) & (1 << 15)) !== 0;
    const components = body.components ?? [];
    if (isV2) {
        if (body.content) checker.fail('content', 'cannot be used with IS_COMPONENTS_V2');
        if (body.embeds?.length) checker.fail('embeds', 'cannot be used with IS_COMPONENTS_V2');
        components.forEach((c, i) => {
            if (!V2_TOP_LEVEL.has(c.type)) checker.fail(`components[${i}]`, `type ${c.type} is not allowed at the top level`);
            checker.component(`components[${i}]`, c, { modal: false });
        });
        if (checker.count > 40) checker.fail('components', `a message may contain at most 40 components (got ${checker.count})`);
        if (checker.textLength > 4000) checker.fail('components', `text displays may total at most 4000 characters (got ${checker.textLength})`);
        if (components.length === 0) checker.fail('components', 'a Components V2 message needs at least one component');
    } else {
        checker.str('content', body.content, { max: 2000 });
        if (components.length > 5) checker.fail('components', 'legacy messages allow at most 5 action rows');
        components.forEach((c, i) => {
            if (c.type !== T.ActionRow) checker.fail(`components[${i}]`, 'legacy messages only allow action rows at the top level');
            checker.component(`components[${i}]`, c, { modal: false });
        });
        embedProblems(body.embeds, checker);
        if (!body.content && !body.embeds?.length && !components.length) checker.fail('<root>', 'message would be empty');
    }
    return checker.problems;
}

/** Validates the `data` of a MODAL interaction response. */
export function validateModal(data) {
    const checker = new Checker();
    checker.customId('custom_id', data.custom_id);
    checker.str('title', data.title, { min: 1, max: 45, required: true });
    const components = data.components ?? [];
    if (components.length < 1 || components.length > 5) checker.fail('components', 'modals need 1-5 components');
    components.forEach((c, i) => {
        if (!MODAL_TOP_LEVEL.has(c.type)) checker.fail(`components[${i}]`, `type ${c.type} is not allowed in modals`);
        checker.component(`components[${i}]`, c, { modal: true });
    });
    if (checker.textLength > 4000) checker.fail('components', 'text displays may total at most 4000 characters');
    return checker.problems;
}

export function assertValidMessage(body) {
    const problems = validateMessageBody(body);
    if (problems.length) throw new PayloadValidationError(problems);
}

export function assertValidModal(data) {
    const problems = validateModal(data);
    if (problems.length) throw new PayloadValidationError(problems);
}

/** Counts text-display characters in a component tree (used for budget-aware pagination). */
export function textLength(components) {
    let total = 0;
    const walk = (c) => {
        if (!c) return;
        if (c.type === T.TextDisplay) total += c.content.length;
        if (Array.isArray(c.components)) c.components.forEach(walk);
        if (c.accessory) walk(c.accessory);
    };
    components.forEach(walk);
    return total;
}
