# AFGC Hub

A free, open-source desktop app for fighting game tournament coverage. It pulls
tournaments, standings and sets from start.gg into a local database, builds
world rankings from every set, tracks pro-tour circuits and qualification, and
makes the graphics and post text that go with them.

It is built for and used by [AFGC News](https://x.com/AFGCNews), a
non-commercial community news account, and works for any fighting game on
start.gg that you choose to track.

## What it does

- **Results database.** Import tournaments from start.gg by link, by search,
  or by following an organizer. Standings, sets, players and characters are
  kept locally.
- **World rankings.** One rating model per game fitted over every set (see
  "How the world rankings work"), with event tiers computed from bracket
  strength, monthly history, head-to-head and bracket seeding.
- **Circuits.** Points tables, direct-qualification spots, region rules,
  tiebreaks, qualification odds, "what does this player need", and a plain
  explanation of how to qualify for each tour.
- **Graphics.** Top 8 matchups, results and champion graphics, leaderboards,
  finalists, character usage, "the race" around a cut-off, qualifier previews,
  rankings, upcoming-event and weekend schedules, each with matching post
  text. Saved as PNG.
- **Data health.** A checklist of gaps (players with no country, events with
  no results, possible duplicate players) with a jump to each fix.

Character art, logos and fonts are not part of this repository. The app reads
them from a folder you supply.

## Data sources and credits

- **start.gg.** Tournaments, events, sets, standings and entrants come from
  the start.gg GraphQL API, with your own API token.
- **Liquipedia.** Optional, with your own API key. The app uses the Liquipedia
  API (v3, fighters wiki) for three things: each event's Liquipedia tier and
  type (weekly, monthly, showmatch); player details for players it can link
  (name, team, nationality, earnings, socials); and the winner of a
  tournament's previous edition. It reads these through the API only and does
  not download Liquipedia pages or images.

  Data from [Liquipedia](https://liquipedia.net/fighters/) is licensed under
  [CC-BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/us/). Wherever
  the app shows Liquipedia data (the player card, event tiers, the Settings
  page) it credits Liquipedia next to it and links back to the page.
- **Flags.** The country flag pictures in `resources/flags` come with the app
  for convenience and belong to their respective authors.

## How it's developed

AFGC Hub is maintained by AFGC News and developed with the help of an AI
coding assistant (Claude, by Anthropic). The AI is a development tool only:
the app itself has no AI features and sends none of its data to an AI service.

The app is not affiliated with start.gg, Liquipedia, or any game publisher or
tournament organizer. Game names, logos and characters belong to their owners.

## Running it

You need Node.js 18 or newer.

```bash
npm install          # first time, and after pulling changes to package.json
npm start            # build and open the app
```

### Make the app (no more npm start)

Double-click **`Build AFGC Hub.bat`**. It builds an **`AFGC Hub`** folder with
**`AFGC Hub.exe`** inside, plus an **AFGC Hub** shortcut here in the project
folder. From then on, double-click the shortcut. It needs no internet and
takes under a minute. Run it again whenever the code changes.

### Taking it with you

- **Same laptop:** nothing to do. The app uses the same database as
  `npm start` (`%APPDATA%\afgc-electron`).
- **Any PC, from a USB stick or cloud folder:** copy the whole `AFGC Hub`
  folder there and create an empty folder named **`AFGC-Data`** inside it,
  next to `AFGC Hub.exe`. The next time you open it, it copies your database
  into `AFGC-Data` and uses it from then on, so results you import on the
  road travel with the stick. On another PC, paste your start.gg token in
  Settings once (tokens are encrypted for the Windows account that saved
  them).
- To come back, use **Settings → Import a database file** and pick
  `AFGC-Data\afgc.db`.

### Commands

| Command | What it does |
| --- | --- |
| `npm start` | Builds everything and opens the app. |
| `npm run dev` | Opens the app with a live-reloading UI. Changes under `src/renderer` show up instantly; restart it after changing anything under `src/main`. |
| `npm run exe` | Builds the `AFGC Hub` app folder (`Build AFGC Hub.bat` also makes the shortcut). |
| `npm run dist:portable` | Builds `release/AFGC-Hub-Portable.exe`. |
| `npm run dist:nsis` | Builds `release/AFGC-Hub-Setup.exe`, an installer. |
| `npm test` | Runs the tests (ratings, upgrades, imports, database). |
| `npm run typecheck` | Checks the TypeScript without building. |
| `npm run rankings:export -- "Strive"` | Writes a text report of a game's ranking to `exports/`, for checking the numbers outside the app. |
| `npm run rebuild` | Rebuilds the SQLite module for Electron, if Electron ever reports it was "compiled against a different Node.js version". |

## Your data

Everything lives in `%APPDATA%\afgc-electron` (paste that into the Explorer
address bar), the same folder the old version used:

- `afgc.db` is the database: tournaments, players, sets, circuits and settings.
- `backups\` holds copies of it. One is made every day you open the app
  (the last 12 are kept), one before every upgrade, and one whenever you click
  **Back up now** in Settings. Restore any of them from Settings.
- `afgc.log` records imports, upgrades and errors.

Your start.gg and Liquipedia tokens are stored in the database, encrypted with
Windows' own encryption, so they only work on your account on this PC.

## Everyday use

1. **Home** lists what needs attention: tournaments waiting for final results,
   new games to review, events whose game start.gg didn't know, rankings that
   are out of date.
2. **Find new events** (Tournaments page, or `Import` in the top bar) searches
   start.gg for tournaments of the games you track. **From a link** imports a
   single tournament, letting you pick its events.
3. **Update results** refreshes every tournament that is live or finished but
   not final yet. Tournaments are marked final automatically once start.gg says
   every event is complete.
4. Rankings rebuild in the background after each import. Running work shows
   in the Tasks tray at the top right, where it can be cancelled.
5. **Games → Needs review** lists games that showed up in an import. Track a
   game to include it everywhere, or block it: blocked games never show up
   again, in any list, search or import. Blocking can also delete the data
   already imported for that game.
6. Press `Ctrl+K` anywhere to jump to a player, tournament or game.

## How the world rankings work

Every set of a game goes into one model fitted over the whole network of
results at once (a time-weighted Bradley–Terry model). A win over someone
strong counts for more, and because the fit is global, results at
international events re-calibrate entire regional scenes, not just the two
players involved.

- Recent sets count more: a set from 600 days ago counts half as much as one
  from today.
- Bigger events count slightly more (0.8× for 16 entrants up to 1.2× for 512
  or more). Online sets count 0.8×, sets between players from different
  regions count 1.25×. Grand finals and close or lopsided scores nudge the
  weight a little.
- DQs and unplayed sets are left out entirely.
- Ratings use the familiar Elo scale (1500 is average, 400 points means 10:1
  odds). Each player also gets an uncertainty (RD). The ranking sorts by
  **rating − 2 × RD**, so a player with a handful of lucky sets can't jump
  over someone with a long record.
- To be ranked, a player needs at least 10 sets and an event in the last 365
  days. Both are adjustable on the Rankings page and in Settings.
- Players with no country on start.gg are placed in the region where they
  compete most (shown as an estimate).

Tested on this app's own data by predicting each set before it was played:
the old Glicko implementation picked the winner 71.4% of the time; this model
picks 75.0%, with clearly better calibrated probabilities (log-loss 0.588 →
0.504).

## Project layout

```
src/main/        Electron main process
  db/            database wrapper, migrations, backups
  rating/        world rating model and rankings
  startgg/       start.gg API client (shared rate limiter, retries)
  services/      imports, games, players, tournaments, circuits, top 8
  ipc/           everything the window can ask the main process to do
src/renderer/    the window (React + Mantine)
  pages/         one file per screen
  legacy/        the Circuits and Top 8 tools carried over from 1.x
src/shared/      types shared by both sides
tests/           npm test (Node's built-in test runner, no extra packages)
scripts/         command-line helpers
```

Database changes go in `src/main/db/schema.ts` as a new numbered migration.
The app backs up the database before running it.

## Troubleshooting

- **The app says it could not open its database.** Nothing has been changed.
  Close the app, copy the newest file from `backups\` over `afgc.db`, and open
  it again. The message also says where the log is.
- **`npm run dev` shows a blank window.** Something else is using port 5173.
  Close it, or the other `npm run dev`, and try again.
- **Imports say the token was rejected.** Create a new token at
  start.gg (Developer settings) and paste it in Settings, then use **Test
  connection**.

## License

The code is released under the MIT License (see `LICENSE`). Data fetched from
Liquipedia stays under CC-BY-SA 3.0, and data from start.gg under start.gg's
terms; neither is included in this repository.
