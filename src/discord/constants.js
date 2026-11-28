// Enumerations from the official Discord API documentation (API v10).

export const API_VERSION = 10;
export const API_BASE = 'https://discord.com/api';

export const GatewayOpcodes = Object.freeze({
    Dispatch: 0,
    Heartbeat: 1,
    Identify: 2,
    PresenceUpdate: 3,
    VoiceStateUpdate: 4,
    Resume: 6,
    Reconnect: 7,
    RequestGuildMembers: 8,
    InvalidSession: 9,
    Hello: 10,
    HeartbeatAck: 11,
});

/** Close codes after which reconnecting is pointless (configuration errors). */
export const FATAL_CLOSE_CODES = new Map([
    [4004, 'Authentication failed — the bot token is invalid'],
    [4010, 'Invalid shard'],
    [4011, 'Sharding required — increase SHARD_COUNT'],
    [4012, 'Invalid API version'],
    [4013, 'Invalid intents'],
    [4014, 'Disallowed intents — enable them in the Developer Portal or stop requesting them'],
]);

/** Close codes after which the session cannot be resumed and a fresh IDENTIFY is required. */
export const NON_RESUMABLE_CLOSE_CODES = new Set([4007, 4009]);

export const InteractionType = Object.freeze({
    Ping: 1,
    ApplicationCommand: 2,
    MessageComponent: 3,
    ApplicationCommandAutocomplete: 4,
    ModalSubmit: 5,
});

export const InteractionCallbackType = Object.freeze({
    Pong: 1,
    ChannelMessageWithSource: 4,
    DeferredChannelMessageWithSource: 5,
    DeferredUpdateMessage: 6,
    UpdateMessage: 7,
    ApplicationCommandAutocompleteResult: 8,
    Modal: 9,
});

export const InteractionContextType = Object.freeze({ Guild: 0, BotDM: 1, PrivateChannel: 2 });
export const ApplicationIntegrationType = Object.freeze({ GuildInstall: 0, UserInstall: 1 });

export const ApplicationCommandType = Object.freeze({ ChatInput: 1, User: 2, Message: 3 });

export const OptionType = Object.freeze({
    Subcommand: 1,
    SubcommandGroup: 2,
    String: 3,
    Integer: 4,
    Boolean: 5,
    User: 6,
    Channel: 7,
    Role: 8,
    Mentionable: 9,
    Number: 10,
    Attachment: 11,
});

export const ComponentType = Object.freeze({
    ActionRow: 1,
    Button: 2,
    StringSelect: 3,
    TextInput: 4,
    UserSelect: 5,
    RoleSelect: 6,
    MentionableSelect: 7,
    ChannelSelect: 8,
    Section: 9,
    TextDisplay: 10,
    Thumbnail: 11,
    MediaGallery: 12,
    File: 13,
    Separator: 14,
    Container: 17,
    Label: 18,
    FileUpload: 19,
    RadioGroup: 21,
    CheckboxGroup: 22,
    Checkbox: 23,
});

export const ButtonStyle = Object.freeze({ Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5, Premium: 6 });
export const TextInputStyle = Object.freeze({ Short: 1, Paragraph: 2 });
export const SeparatorSpacing = Object.freeze({ Small: 1, Large: 2 });

export const MessageFlags = Object.freeze({
    SuppressEmbeds: 1 << 2,
    Ephemeral: 1 << 6,
    Loading: 1 << 7,
    SuppressNotifications: 1 << 12,
    IsComponentsV2: 1 << 15,
});

export const Permissions = Object.freeze({
    Administrator: 1n << 3n,
    EmbedLinks: 1n << 14n,
    UseExternalEmojis: 1n << 18n,
});

/** JSON error codes the bot reacts to explicitly. */
export const ErrorCodes = Object.freeze({
    UnknownChannel: 10003,
    UnknownMessage: 10008,
    UnknownWebhook: 10015,
    UnknownInteraction: 10062,
    CannotSendMessagesToUser: 50007,
    InvalidFormBody: 50035,
    InteractionAlreadyAcknowledged: 40060,
});
