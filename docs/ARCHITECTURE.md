# Architecture

This document explains how the bot is put together, which Discord rules each part implements, and how to extend it without breaking its guarantees. The reference for every protocol detail is Discord's own documentation, bundled in the repository as `Discord-llms-full.txt`.

## Principles

1. **The database is the source of truth.** Every change to the economy runs inside one synchronous SQLite transaction. The bot keeps no state in memory that correctness depends on, so a restart or crash between two clicks can never duplicate a reward or lose one.
2. **Rules are evaluated lazily.** Job firing, streak resets, cooldowns and premium expiry are worked out from stored timestamps the next time they matter. Timers exist only for cosmetic edits (such as "time's up") and housekeeping, so downtime cannot skip or double-run game logic.
3. **Discord's documented rules are implemented, not hoped for.** Rate-limit buckets, the 3-second interaction deadline, Gateway resume semantics and component limits are all handled in code, and the tests check them.
4. **Constraints back up the code.** `CHECK` constraints, foreign keys and triggers reject impossible states, such as a negative wallet or a net worth that disagrees with the inventory, even if a bug slips through.
5. **Everything can be injected.** The clock, RNG, Discord API, fetch, scheduler and database are passed in, so tests run deterministically and offline.

## Request flow

```
Discord ── Gateway (WebSocket) ──► GatewayShard ──► GatewayManager ──┐
       └── HTTPS POST (signed) ──► HttpInteractionServer ────────────┤
                                                                     ▼
                                                 app.handleInteraction(raw)
                                                                     ▼
                                InteractionContext  (deadline + response state machine)
                                                                     ▼
                       Router  ── hooks: beforeCommand · beforeComponent · after
                                                                     ▼
                     command module (src/commands)  ──►  views (src/ui)
                                                                     ▼
                                game services (src/game)  ──►  SQLite (src/db)
```

Both transports hand the raw interaction to the same function, `createApp().handleInteraction`, so command code never knows how an interaction arrived.

## Discord layer (`src/discord`)

### REST client (`rest.js`)

- **Route keys.** Each request maps to a route made of the method and the path template. The *major parameters* (channel ID, guild ID, webhook ID with its token) keep their real values and every other ID is templated, as the rate-limit documentation requires. Discord's `X-RateLimit-Bucket` hash maps routes onto shared bucket queues.
- **Bucket queues.** Requests in a bucket run one at a time. The client waits when `remaining` reaches 0 until `reset-after`.
- **Global limit.** The client allows 50 requests per second. Interaction callbacks and webhook-token routes are exempt from the global limit and are sent **without** the `Authorization` header, as the documentation says.
- **429 handling.** The client honours `retry_after`, `X-RateLimit-Global` (which blocks every route) and `X-RateLimit-Scope`. A `shared` 429 does not count as an invalid request.
- **Invalid requests.** 401, 403 and non-shared 429 responses are counted over a rolling 10 minutes, with loud logs well before Discord's ban threshold of 10,000. After a 401 the token is marked invalid and the bot shuts down instead of hammering the API.
- **Retries.** Idempotent requests retry with backoff after network errors and 5xx responses. Non-idempotent POSTs retry only on 502 and 503, which mean the request was never served, so a message is never posted twice.
- **Errors.** `DiscordAPIError` carries the status, the JSON error code and flattened form errors. Tokens are redacted from paths before anything is logged.

`api.js` wraps the endpoints the bot uses: interaction callbacks, original-response edits and deletes, follow-ups, command sync, application emojis and DMs.

### Gateway (`gateway/shard.js`, `gateway/manager.js`)

- **Connection.** On **Hello** the shard starts heartbeating with jitter on the first beat and sends the last sequence number. A missing **Heartbeat ACK** marks the connection as zombied, so the shard reconnects and resumes.
- **Sessions.** **Identify** uses intents `0`, because interactions need no intents and no privileged data. **Ready** stores `session_id` and `resume_gateway_url`. **Resume** (op 6) replays missed events. The shard also handles **Reconnect** (op 7) and **Invalid Session** (op 9, resuming when `d` is true and otherwise identifying fresh after 1–5 s).
- **Close codes.** 4004 and 4010–4014 (bad token, sharding or intent problems) are fatal and stop the bot with a clear message. 4007 and 4009 force a fresh identify. Every other code resumes.
- **Outbound limits.** Sends are limited to 120 per 60 s, with headroom kept for heartbeats, and to 4096-byte payloads.
- **The manager.** It reads `GET /gateway/bot`, waits if the session-start limit is exhausted, and identifies shards through an `IdentifyQueue`. Shards that share `shard_id % max_concurrency` identify at most once every 5 s.

### HTTP interactions (`http.js`)

The HTTP endpoint is optional and replaces the Gateway for interactions. It works as follows:

1. It reads the raw body, capped in size, and verifies `X-Signature-Ed25519` over `timestamp + body` with Node's built-in Ed25519.
2. It answers PING with PONG.
3. It sends the first response inline in the HTTP reply, or a bare `202` when the handler answered through REST instead.

## Framework (`src/framework`)

### InteractionContext (`context.js`)

The context is a small state machine (`pending → deferred | replied | updated | modal | autocompleted | failed`) that hides Discord's response rules from command code:

- **Auto-defer.** 2.4 s after receipt, a context that has not been answered is deferred automatically, with type 5 for commands and type 6 (deferred update) for components. A slow handler therefore never misses the 3-second deadline.
- **`reply()`** sends the first response. After a defer, it edits the original response instead. Components V2 cannot be flagged on a deferred response, so the flag goes on the edit. An *ephemeral* reply after a *public* defer deletes the loading message and sends an ephemeral follow-up, so private content never appears publicly.
- **`update()`** edits the message that holds the component (type 7, or an edit after a deferred update). That includes updating it from a modal submit.
- **`followUp()`, `showModal()` and `autocomplete()`** do what their names say.
- **"Already acknowledged".** Error 40060 means another path already answered. The context then counts as replied and later replies become follow-ups.
- **Mentions.** `allowed_mentions` defaults to `{ parse: [] }`, so player-supplied text can never ping anyone.
- **Validation.** Every payload is checked against Discord's limits before it is sent (`VALIDATE_PAYLOADS`).

### Router (`router.js`)

- **Registration.** Command modules register their slash command and the `components` and `modals` namespaces they own. Duplicate names or namespaces fail at startup.
- **Hooks.** `beforeCommand` records the user and command usage, `beforeComponent` keeps the profile fresh, and `after` collects progression notices (described under [Progression](#progression)).
- **Error boundary.** A `UserError` is shown to the user as-is. Any other error is logged with a random reference that the user also sees, in an ephemeral message. A component whose namespace no longer exists gets a friendly "this has expired" reply.

### Custom IDs (`customId.js`)

Custom IDs use the format `namespace:action:arg:arg…`, are checked to be at most 100 characters, and never contain separators inside arguments. They carry *public* routing state only (owner ID, page, filter, session ID). Anything secret, such as trivia answers, minigame outcomes or adventure loot, lives in the `sessions` table, and the ID only points at it. Handlers compare the owner ID with the clicker and answer anyone else with an ephemeral "this menu belongs to …".

### Commands (`commands.js`)

- **Definitions.** `opt.*` helpers build options. `toApplicationCommand` sets `integration_types` and `contexts` (it drops `PRIVATE_CHANNEL` unless user install is enabled).
- **Validation.** `validateCommands` enforces Discord's documented rules: name format, description length, required options before optional ones, no subcommands mixed with plain options, and choice and length limits.
- **Sync.** `syncCommands` hashes each command set and bulk-overwrites only when the hash differs from the one saved in `kv`. A restart costs no API calls and causes no command flicker.
- **Admin commands.** They are registered **only** in `ADMIN_GUILD_ID` with `default_member_permissions: "0"`, and each handler also checks the bot-owner list at runtime. Server administrators cannot grant themselves coins.

## UI (`src/ui`)

| Module | Responsibility |
| --- | --- |
| `components.js` | Builders for Components V2 (container, text, separator, section, thumbnail, gallery), buttons, selects and modals (label, text input, radio group, checkbox group). `v2()` and `classic()` describe a message; `toMessageBody` turns it into a Discord payload. |
| `validate.js` | Offline validator. It checks the 40-component limit (nested components included), 4000 characters of text per message, the 5-row limit for classic messages, select option counts and lengths, custom ID length and uniqueness, emoji shape, embed limits and modal structure. The test fake API runs it in strict mode on every call. |
| `emoji.js` | The registry described in the README: overrides, then application emojis by name, then Unicode. Progress-bar pieces are all-or-nothing. |
| `format.js` | Number formatting (`3,920,463,860`, `100M`), Markdown escaping, durations, Discord timestamps and the five-segment progress bar. |
| `views.js`, `messages.js`, `theme.js` | Shared views (progression notices, pagination), standard error and expired replies, and accent colours. |

**When to use Components V2 and when to use classic messages:**

- **Components V2** is for rich, structured cards that people interact with: `/balance`, net worth, `/achievements`, `/badges list`, `/daily`, `/multipliers`, profile, inventory, shop, crafting, the currency log, and the `/search`, `/crime`, `/postmemes`, `/highlow` and `/trivia` games. Sections and separators give the layout, and buttons and selects sit inside the card.
- **Embeds** are used where they read better or the design asks for them. `/badges manage` uses one as specified, and `/slots` and `/snakeeyes` keep their original embed design (a coloured result, big reel rows and a bet footer). `/help`, `/compare` and `/item` use embeds because inline field grids suit quick reference, and DMs use them to stay small and compatible. CV2 messages cannot carry `content` or `embeds`, so each message is one kind or the other.
- **Modals** handle typed input such as amounts, quantities and gift notes. They use Label components, which give space for descriptions, and radio and checkbox groups for small choices.
- **Ephemeral** messages are used for confirmations, errors, "not your menu" and progression notices.

## Game (`src/game`)

`Game` (in `index.js`) wires every service to the shared database, clock (`now()`), RNG, catalog and config, and exposes `tx(fn)` for transactions.

| Service | Responsibility |
| --- | --- |
| `users`, `economy` | Profiles, the wallet and bank (deposit, withdraw, capacity), coin caps and the ledger behind `/currencylog` |
| `inventory`, `items` | Item counts, using and opening items, the shop and crafting |
| `stats`, `progression`, `titles` | Counters, XP and levels, achievements, badges with upkeep, and titles |
| `rewards`, `jobs`, `income`, `gambling`, `adventure`, `friends` | Daily, weekly and monthly rewards with streaks; jobs and shifts; earning commands; games of chance; adventures; friends and gifts |
| `cooldowns`, `effects`, `sessions`, `multipliers` | Persistent cooldowns, timed effects (premium, boosts), session state for multi-step interactions, and the coin, XP and luck multipliers |
| `time`, `rng`, `amount`, `duration`, `search` | Calendar math in `ECONOMY_TIMEZONE`, injectable randomness, the amount and duration parsers, and fuzzy name matching |

### Invariants and how they are enforced

| Invariant | Mechanism |
| --- | --- |
| Balances are whole numbers between 0 and `MAX_COINS` | `credit` clamps at the cap, `debit` refuses rather than paying partially, and `CHECK (wallet >= 0)` (and similar) catch the rest |
| Net worth always equals wallet + bank + inventory value | Inventory triggers keep `inv_value` exact, and `net_worth` is a generated, indexed column, so a rank is one `COUNT(*)` on an index |
| A payout happens exactly once | `sessions.consume` / `take` use `DELETE … RETURNING`, so only one caller gets the row. Daily login choices use `UPDATE … WHERE chosen IS NULL` |
| Two clicks cannot both advance a game | `sessions.advance` is a compare-and-swap on `data.version`. A stale click gets a "stale" result and changes nothing |
| A "time's up" edit cannot race a late answer | Timeout handlers use `take()`, which ignores expiry. Whichever path removes the row first wins, and the other does nothing |
| Gear taken on an expired adventure is not lost | Maintenance finalizes expired adventures (returning gear and loot) before it purges old sessions |
| Daily, weekly and monthly periods respect local time | Day, week (Monday start) and month numbers are computed with `Intl` in the configured zone, so DST changes never create a 23- or 25-hour "day" bug |
| A missed required work day fires you, even after downtime | `jobs.settle` checks the stored day numbers lazily. There is no cron job that can be missed |
| Game data is consistent | `catalog.js` validates every reference, every loot table and every requirement at startup and in `npm run check-data` |

### Progression

After every handled interaction, the router's `after` hook runs `progression.evaluate(userId)`. That call levels the user up, completes achievements (each exactly once, enforced by the primary key), awards badge tiers, and **removes** upkeep badges whose requirement is no longer met, clearing the leaderboard badge when needed. All notices from one interaction are sent as **one** ephemeral Components V2 follow-up instead of DMs.

### Multipliers

`multipliers.js` computes three kinds of bonus from the same kinds of sources (Premium, prestige, timed effects, passive collectables, jobs, badges and levels):

- **Coins**: percentages that add up, applied to every earning command's coin reward.
- **XP**: factors that multiply, applied to gameplay XP. A command grants only 1–2 XP, so the boosted amount is rounded stochastically: 1.25x on 2 XP gives 3 XP half the time, which keeps the average exact.
- **Luck**: percentages that add up and scale success, rare-find and drop chances, never above `settings.luck.maxChance`. With no luck the odds are exactly the base odds.

### Randomness

Production draws 53-bit floats from `crypto.randomFillSync`, batched so that one system call serves 256 draws. Most tests use a seeded generator, so every outcome (loot, crimes, slot spins) is reproducible. `test/production-rng.test.js` runs the random game mechanics with the real source as well, so a fault in the production path cannot hide behind the seeded one.

## Persistence (`src/db`)

- **better-sqlite3** is synchronous. A transaction runs from start to finish without yielding to the event loop, so no two interactions can interleave inside one, and no in-process locks are needed.
- **Pragmas:** `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`.
- **Tables** are `STRICT`, and most use `WITHOUT ROWID` on composite keys.
- **Migrations** (`migrations.js`) are forward-only SQL strings. The applied version is stored in `PRAGMA user_version`, and each migration runs in its own transaction. Never edit a migration that has shipped; append a new one.
- **`kv`** holds small bookkeeping values such as the command-sync hashes.

## Background work (`src/scheduler.js`)

Every task here is idempotent and guarded against overlapping runs:

- **Maintenance** (every 5 minutes) finalizes expired adventures, purges expired sessions, cooldowns and effects, and trims each player's ledger to the newest `ledger.keepPerUser` entries.
- **Premium expiry** (every minute) marks the player as notified *before* sending the DM, so a failing DM can never repeat.
- **Trivia refill** keeps a cache of Open Trivia DB questions, with the bundled bank as the fallback.

## Problems in the previous version and how this design removes them

| Previous behaviour | Now |
| --- | --- |
| Server administrators could run `/grant`, `/revoke` and `/godmode` | Owner-only, registered in one admin server, checked at runtime |
| Cooldowns and button collectors lived in memory and broke on restart | Cooldowns and sessions are stored in SQLite, and stateless custom IDs survive restarts |
| Double clicks could pay twice | Atomic consume and compare-and-swap sessions |
| Tools could not be obtained (no shop), and level rewards pointed at 33 missing items | A shop with buy and sell, and catalog validation on boot |
| Loot tables did not add up | Weights are validated |
| Daily, weekly and monthly resets were wrong around time zones and DST | `Intl`-based calendar math in one configured zone |
| `/postmemes` crashed (missing import) | Every command is exercised by the test suite |
| Adventures could lose tickets or duplicate loot | Compare-and-swap steps, plus finalization on expiry |
| The amount parser accepted `Infinity` | A strict parser with explicit errors and caps |
| Slots paid out only after five rapid edits per spin | The round is settled before the first frame. The animation is three edits spaced to stay inside the per-message rate limit |
| The bot requested the privileged MESSAGE_CONTENT intent | Intents `0` |
| Job firing depended on a 06:00 cron run | Lazy settlement |
| Work stars were never awarded, and the friend re-add cooldown was missing | Both implemented |
| A database file was committed, and the ledger was pruned on every insert | The database is created at runtime (and git-ignored), and the ledger is trimmed periodically |
| Level-ups were announced by DM | One ephemeral notice in the conversation |

## Extending the bot

### A new command

1. Create or extend a module in `src/commands/` with `{ name, description, options, run(ctx) }`, or use `subcommands` or `groups`.
2. Add it to the list in `src/commands/index.js`.
3. Run `npm run check-data` and `npm test`. Definitions are validated, and with `COMMAND_SYNC=auto` the next start registers them.

### A button, select menu or modal

1. Choose a namespace that no other module uses, and add a handler under `components: { ns: (ctx, { action, args }) => … }` (or under `modals`).
2. Build IDs with `cid(ns, action, ownerId, …)`. The first thing the handler should do is compare `ownerId` with `ctx.userId`.
3. Respond with `ctx.update(view)` to change the message in place, or with `ctx.reply(message)` for a new (usually ephemeral) message.
4. Keep secrets in a session (`game.sessions.create(...)`) and put only the session ID in the custom ID.

### Items, achievements, badges and jobs

Edit the files in `src/game/data/`. Every item needs an `emojiName` and a Unicode `emoji` fallback. `npm run check-data` reports dangling references, bad weights and unknown stats.

### A schema change

Append a new SQL string to `migrations` in `src/db/migrations.js`. Use `ALTER TABLE … ADD COLUMN` or create new tables, and keep `STRICT` and `CHECK` constraints in place.

### Tests

`test/helpers/harness.js` creates a complete in-memory app with a fake clock, a seeded RNG and a fake Discord API that validates every payload strictly:

```js
const h = createHarness({ seed: 1, start: Date.parse('2026-01-01T12:00:00Z') });
const user = h.user('100000000000000001');
const res = await h.command(user, 'balance');
const msg = res.calls[0].body.data;
await h.click(user, findId(msg, 'bal:nw:'), msg);
h.advance(24 * 60 * 60 * 1000);
h.assertClean(); // no invalid payloads, no unexpected errors
```
