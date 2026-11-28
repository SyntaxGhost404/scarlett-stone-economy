# Scarlett Stone Economy

A Discord economy game bot written directly against the **raw Discord API**: its own REST client, Gateway client and optional HTTP interactions endpoint. It does not use discord.js, eris or any other Discord library. Its only runtime dependencies are [`ws`](https://www.npmjs.com/package/ws) (WebSocket) and [`better-sqlite3`](https://www.npmjs.com/package/better-sqlite3) (storage).

Main screens use **Components V2** (containers, text displays, separators, sections). Classic **embeds** appear where they fit better, along with buttons, select menus and **modals** (including the newer label, radio-group and checkbox components).

- 36 slash commands plus 3 owner-only admin commands
- Wallet, bank, gems, fish tokens and skin fragments, plus net worth and global rank
- Jobs with shifts and promotions, daily/weekly/monthly rewards with streaks, achievements, upkeep badges, levels and prestige
- Items, loot boxes, a shop, crafting, friends and sharing, gambling, a branching adventure, trivia, leaderboards and a currency log
- No privileged intents (it connects with intents `0`), restart-safe buttons, and exactly-once payouts

> The game content (items, achievements, badges, jobs, flavour text) is original to this project. The bot is not affiliated with any other Discord bot or brand.

## Contents

1. [Requirements](#requirements)
2. [Quick start](#quick-start)
3. [Configuration](#configuration)
4. [Custom emojis](#custom-emojis)
5. [Commands](#commands)
6. [Scripts](#scripts)
7. [HTTP interactions mode](#http-interactions-mode)
8. [Operating the bot](#operating-the-bot)
9. [Project layout](#project-layout)
10. [Development](#development)

More detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) explains how the code fits together and why.

## Requirements

- **Node.js 22.12 or newer**. Node provides the `fetch`, `process.loadEnvFile` and Ed25519 support the bot uses.
- A Discord application from the [Developer Portal](https://discord.com/developers/applications)
- No compiler: `better-sqlite3` ships prebuilt binaries for Linux (glibc and musl), macOS and Windows on x64 and arm64

## Quick start

1. **Create the application.** In the Developer Portal, open your app:
   - **Bot**: reset and copy the token. No privileged gateway intents are needed, so leave them all off.
   - **Installation**: enable **Guild Install** with the scopes `applications.commands` and `bot`. The bot needs no permissions because it only answers interactions. You can also enable **User Install** (`applications.commands`) so people can use the bot anywhere. The bot reads these settings on boot and registers its commands for the contexts you enabled.
2. **Install and configure:**

   ```bash
   npm install
   cp .env.example .env      # then set DISCORD_TOKEN (and ideally ADMIN_GUILD_ID)
   npm run check-data        # validates the game data and command definitions offline
   ```

3. **Start it:**

   ```bash
   npm start
   ```

   On boot the bot validates its configuration, applies database migrations, loads your application emojis, registers slash commands (only when they have changed), connects to the Gateway and starts its background maintenance.

4. Invite it with the install link from the **Installation** page and run `/help`.

> While developing, set `DEV_GUILD_ID` so commands register to a single server and update instantly. Global command updates can take a while to reach clients.

## Configuration

Settings come from environment variables. A `.env` file in the working directory is loaded automatically, and real environment variables take precedence over it. All problems are reported together at startup, so you can fix the configuration in one pass.

| Variable | Default | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | **required** | Bot token. It is redacted from every log line. |
| `OWNER_IDS` | | Extra bot-admin user IDs, comma separated. The application owner (or the team's owner, admins and developers) are always admins. |
| `ADMIN_GUILD_ID` | | The server where `/grant`, `/revoke` and `/godmode` are registered. If empty, the admin commands are not registered at all. |
| `DEV_GUILD_ID` | | Register every command to this server only, for instant updates during development. |
| `COMMAND_SYNC` | `auto` | `auto` syncs only when the definitions changed, `force` overwrites on every boot, `off` never touches registered commands. |
| `DATABASE_PATH` | `./data/economy.db` | SQLite database file. The directory is created if needed. |
| `EMOJI_FILE` | `./emojis.json` | Optional emoji overrides (see [Custom emojis](#custom-emojis)). |
| `ECONOMY_TIMEZONE` | `UTC` | IANA time zone for daily, weekly and monthly resets and job days. DST is handled. |
| `CURRENCY_SYMBOL` | `⏣` | Symbol shown in front of coin amounts. |
| `STORE_URL` | | Optional link on the gem balance (for example your own supporter page). If empty, the number is shown as plain text. |
| `UPKEEP_INFO_URL` | | Optional link behind "(Upkeep Required)" in `/badges list`. |
| `TRIVIA_SOURCE` | `opentdb` | `opentdb` fetches questions from the [Open Trivia Database](https://opentdb.com) (CC BY-SA 4.0, credited in the UI) with the bundled bank as backup. `local` uses only the bundled bank. |
| `SHARD_COUNT` | `auto` | Number of Gateway shards. `auto` uses Discord's recommendation. |
| `PRESENCE_STATUS` | `online` | `online`, `idle`, `dnd` or `invisible`. |
| `PRESENCE_TEXT` | `Use /help to start earning` | Custom status text, up to 128 characters. |
| `INTERACTIONS_MODE` | `gateway` | `gateway` receives interactions over the WebSocket. `http` receives them on an HTTP endpoint (see below). |
| `HTTP_PORT` | `8080` | Port for `http` mode. |
| `DISCORD_PUBLIC_KEY` | | Required in `http` mode: the app's **Public Key**. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. |
| `LOG_FORMAT` | `pretty` | `pretty` for terminals, `json` for log collectors. |
| `VALIDATE_PAYLOADS` | `warn` | Checks every outgoing message and modal against Discord's limits. `warn` logs problems, `strict` refuses to send, `off` skips the check. |

## Custom emojis

The interface refers to emojis **by name**, for example `Coin`, `Bank`, `GemsAnimated`, `Reply`, `ReplyCont`, the progress-bar pieces `PB1E`…`PB3F`, `DuctTape` and `GrindPack`. Each name is resolved in this order:

1. an entry in `EMOJI_FILE` (`{ "Coin": "<:Coin:123456789012345678>" }`)
2. an **application emoji** with that name (Developer Portal → your app → **Emojis**)
3. a built-in Unicode fallback

The bot works fine with no custom emojis at all. Application emojis are the recommended option: they belong to your app, need no "Use External Emojis" permission and render in servers, DMs and user-installed contexts.

```bash
npm run emojis                       # list every name the bot uses, its fallback and whether your app has it
npm run emojis -- upload ./emojis    # upload ./emojis/<EmojiName>.png|gif|webp|jpg (256 KiB max each)
```

Names that the bot does not use are skipped, and emojis that already exist are not uploaded again. Progress bars switch to custom pieces only when **all** regular pieces (`PB1E PB1HF PB1F PB1C PB2E PB2HF PB2F PB2C PB3E PB3HF PB3F`) exist, so a half-uploaded set never shows a mixed bar. The alternate colour pieces (`…B`) used by `/badges list` are optional too. Restart the bot after uploading.

Only upload artwork you created or are licensed to use.

## Commands

| Area | Commands |
| --- | --- |
| Money | `/balance`, `/deposit`, `/withdraw`, `/leaderboard`, `/multipliers`, `/currencylog` |
| Earning | `/beg`, `/search`, `/crime`, `/dig`, `/fish`, `/hunt`, `/postmemes`, `/trivia`, `/highlow`, `/work …`, `/adventure` |
| Gambling | `/slots`, `/snakeeyes` |
| Rewards and progress | `/daily`, `/weekly`, `/monthly`, `/achievements`, `/badges list`, `/badges manage`, `/advancements levels`, `/advancements prestige` |
| Items | `/inventory`, `/item`, `/use`, `/shop view/buy/sell`, `/craft` |
| Social | `/friends …`, `/compare`, `/profile`, `/title …` |
| Info | `/help`, `/premium` |
| Admin (owner-only, admin server only) | `/grant …`, `/revoke …`, `/godmode` |

Highlights:

- **`/balance`** (Components V2): wallet, bank and capacity, skin fragments, fish tokens and gems, plus your global rank by net worth. **Withdraw** and **Deposit** open a modal that accepts `25k`, `1.5m`, `50%`, `half` or `all`. Submitting it sends you a private confirmation and refreshes the original card. **Net worth** switches to the breakdown (coins, inventory, market, total) and **Balance** switches back. **Refresh** reloads either view.
- **`/achievements`**: rewards and progress bars for each achievement, up to 5 per page, with a filter (All / Completed / In Progress) and Back / Refresh / Next.
- **`/badges list`**: tiered progress with alternate-colour bars, upkeep markers and per-tier descriptions, with the same filter and pager. **`/badges manage`** (embed): choose a badge, then **Show in LBs**, **Show on Profile / Hide on Profile**, **Move Left** and **Move Right**.
- **`/daily`**: coins with a streak bonus, the next item milestone, and a choice of two login rewards. The chosen button turns into a green **Claimed** button, and the choice can only be made once.
- **`/multipliers`**: one page each for **Coins** (bonuses add up), **XP** (factors multiply) and **Luck** (better odds of success, rare finds and drops). Timed sources show when they expire.
- **`/currencylog`**: every transaction with its context (who it was with, which adventure or job), items, currencies, boosts, XP and titles, filterable by kind.
- **`/slots`** and **`/snakeeyes`**: embed reels that spin for a moment before stopping on the result. The round is settled before the first frame, so the animation can never change the outcome.
- **`/search`**, **`/crime`**, **`/postmemes`** and **`/highlow`**: choices as buttons and menus in the message. After you choose, the options lock and your pick turns green or red. A prompt you never answer closes itself.
- **Item names** accept typos everywhere (`/item`, `/use`, `/shop`, `/friends share`): "dimond" finds Diamond and "lc" finds Lucky Clover. If more than one item could match, the bot asks which one you meant.

Buttons and menus only respond to the person they are meant for: whoever ran the command, or the recipient of a friend request. Everyone else gets a private "this menu belongs to …" notice. Buttons keep working after a restart, because all state lives in the custom ID and the database rather than in memory.

## Scripts

| Script | What it does |
| --- | --- |
| `npm start` | Runs the bot. |
| `npm run dev` | Runs the bot with `node --watch`. |
| `npm run sync-commands` | Registers commands without starting the bot. Add `-- --force` to always overwrite, or `-- --print` to print the JSON payloads offline. |
| `npm run emojis` | Lists or uploads application emojis (see above). |
| `npm run check-data` | Validates items, loot tables, recipes, achievements, badges, jobs, adventures and every command definition offline. |
| `npm test` | Runs the test suite (Node's built-in test runner, no network). |

## HTTP interactions mode

Instead of keeping a Gateway connection open, Discord can POST interactions to a public HTTPS endpoint:

1. Set `INTERACTIONS_MODE=http`, `HTTP_PORT` and `DISCORD_PUBLIC_KEY` (General Information → Public Key).
2. Expose the port through HTTPS, for example with a reverse proxy that terminates TLS.
3. Set **Interactions Endpoint URL** in the portal to that URL. Discord sends a signed PING, and the bot verifies the Ed25519 signature and answers it.

The two modes are mutually exclusive. While an endpoint URL is set, Discord stops sending interactions over the Gateway. In `http` mode the bot answers initial responses inline in the HTTP reply when it can, and uses REST otherwise.

## Operating the bot

- **Data** lives in one SQLite file in WAL mode. Back it up while the bot runs with `sqlite3 data/economy.db ".backup backup.db"` or any tool that uses SQLite's backup API. Copying only the main `.db` file can miss recent writes that are still in the `-wal` file.
- **Migrations** run automatically on start. The schema version is stored in `PRAGMA user_version`.
- **Shutdown**: `SIGINT` or `SIGTERM` stops timers, closes the Gateway, flushes the database and exits.
- **Rate limits** are handled by the REST client (per-route buckets, the global limit, 429 retry-after). It also counts invalid requests (401, 403 and non-shared 429 responses) and logs loudly well before Discord's limit of 10,000 per 10 minutes, the point at which Discord bans the IP. A rejected token (401) stops the bot instead of retrying.
- **Logs**: `LOG_FORMAT=json` writes one JSON object per line. Every unexpected error shown to a user includes a short reference code that also appears in the log.
- **Scaling**: shards are identified while respecting `max_concurrency` and the session-start limit. One process with SQLite comfortably serves a very large number of players. If you outgrow it, the storage layer is the part to swap.

## Project layout

```
src/
  index.js            entry point: config → database → Discord → transports → scheduler
  app.js              transport-independent application (router, hooks, command sets)
  config.js           environment parsing and validation
  discord/            raw API layer: REST client, typed endpoints, Gateway shards, HTTP endpoint
  framework/          InteractionContext, router, custom IDs, command definitions and sync
  ui/                 component builders, payload validator, emoji registry, shared views
  game/               game rules (economy, inventory, jobs, rewards, progression, …) and data/
  commands/           slash commands, their buttons, select menus and modals
  db/                 SQLite connection and versioned migrations
scripts/              sync-commands, emojis, check-data
test/                 unit, integration, protocol and worst-case rendering tests
docs/ARCHITECTURE.md  design notes
Discord-llms-full.txt Discord's developer documentation used as the reference for this rewrite
```

## Development

```bash
npm test
```

The suite runs offline. It covers:

- **the specified screens**, end to end through the real router against a fake API that validates every payload, for `/balance`, `/achievements`, `/badges` and `/daily`
- **gameplay invariants**: net-worth bookkeeping, balance caps, exactly-once payouts under concurrent clicks, upkeep badges, job firing, DST-safe streaks
- **the protocol layer**: rate-limit buckets and 429s, Gateway identify, resume and zombie detection, and HTTP signature verification
- **a worst-case render test** that maxes out every stat, uses the longest names and emoji markup, and walks every page of every view to prove nothing exceeds Discord's limits
- **production-only paths**: every random game mechanic run with the real cryptographic random source (most tests use a seeded one), the scheduler's premium-expiry DMs, the Open Trivia DB fetcher and DM delivery

Adding content usually means editing a file in `src/game/data/` and running `npm run check-data`. The catalog is validated on every boot, so broken references stop the bot at startup instead of surfacing later during play. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) has recipes for adding commands, components and migrations.
