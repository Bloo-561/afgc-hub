# What changed in 2.0

## Your data

- The first launch upgrades the database in a few seconds and saves a full
  copy of the old one first (`%APPDATA%\afgc-electron\backups`). A window
  then lists what the upgrade changed.
- Fake "preview" sets are gone. start.gg creates placeholder sets with a
  made-up winner before a bracket is played; the old importer saved them as
  real results, which skewed rankings.
- DQs are flagged and no longer count as wins.
- Duplicate standings rows (the same player twice in one event) are removed,
  and the database now refuses new duplicates.
- start.gg links work again. Old links had `tournament/` in them twice.
- Events start.gg filed under a stand-in game such as "x" or "Other" are
  matched to their real game by name (all 107 in your data).
- Custom tournaments and events get their own ID range, so they can never
  collide with real start.gg IDs.
- The app makes a daily backup, keeps the last 12, and can restore any of
  them from Settings. Restoring backs up the current database first.
- Settings, tokens and preferences live in the database, so they travel with
  backups. Tokens are encrypted with Windows' own encryption. Your token is
  picked up automatically from the old version (or from `.env`).

## World rankings

- A new rating model fits every set of a game at once, so results at
  international events re-calibrate whole regions. On your own data it
  predicts set winners better than the old Glicko code (75.0% vs 71.4%).
- Rankings sort by a conservative score (rating minus twice its uncertainty),
  so a few lucky sets can't put someone at the top.
- Players need 10 sets and an event in the last year to be ranked; both are
  adjustable. Filtering by region or country never changes a player's world
  rank.
- Each player card shows their rating history, rank trend, best results,
  head-to-head records and the sets behind their rating.
- **Seed by rating** orders the entrants of an upcoming start.gg event by
  world ranking.

## Blocked games

- There is now one block list. The old version had two (one in the Games
  manager, one in the import dialog) that didn't know about each other, which
  is why blocked games kept coming back. Both old lists are merged into it.
- A blocked game never shows up again: not in lists, counts, search,
  discovery or imports, including tournament refreshes. Tournaments and
  players you only know from a blocked game are hidden with it. Blocking a
  game also blocks every other start.gg entry merged into it.
- Blocking can delete the game's existing events, sets and standings in the
  same step.
- New games found during imports wait in **Games → Needs review** instead of
  being tracked automatically.

## Imports

- Roughly 9× faster in testing. All start.gg requests share one rate limiter
  that stays just under start.gg's limit, so no time is lost to waiting or
  retries.
- Imports run in the background. The Tasks tray shows progress and can
  cancel them; you can keep using the app.
- **Find new events** searches start.gg for tournaments of your tracked games
  over a date range and lets you tick what to import.
- **Update results** refreshes every tournament that is live or waiting for
  results, and marks tournaments final once start.gg says they're complete.
- Importing a tournament again updates it in place without creating
  duplicates. A player's newer tag or sponsor is never overwritten by an
  older event.

## Look and workflow

- A new interface built around the rankings, with a Home page that lists
  what needs attention, global search (`Ctrl+K`) and a quick import
  (`Ctrl+I`).
- Tournaments and players open in side panels instead of separate screens,
  so you never lose your place.
- Circuits and Top 8 graphics are restyled to match and work as before,
  with two fixes: **Export CSV** in Top 8 now exports on the first click with
  fresh player data, and **Sponsor for all** in the circuit export changes
  that export only (it used to overwrite every player's saved sponsor).
- Settings has one place for your token (with **Test connection**), import
  and ranking preferences, backups and maintenance.
- If a screen ever hits an error it shows a message with **Try again**
  instead of going blank.

## Top 8 posts and flags

- Copied posts follow your format: flag emoji before every player, the
  tournament hashtag and the pro tour hashtag after the headline, and
  "(Qualifies for … Finals)" after the places you tick. A preview shows the
  post and each player's flag before you copy it.
- The bracket post now pairs the right players (it used to match winners
  semi 1 against winners semi 2).
- Hashtags are remembered: the tournament's comes from start.gg when it has
  one, and anything you type is saved for next time (the pro tour hashtag and
  qualifier note per circuit).
- CSV exports fill the "Country Flag" column with the flag picture's path.
  Settings → Top 8 graphics picks the flags folder; it uses your
  AFGC 2026 v2 flags by default, and the app carries its own copy of all 261.

## Top 8 brackets from start.gg

- The Top 8 screens pick a **phase** (Bracket, Top 48, Top 24, Top 8…) and
  then the **bracket** in it, straight from start.gg, so later phases show up
  even before they're played or imported.
- Choosing a Top 8 bracket places the players from start.gg's matches into
  the right slots (winners semis and losers round 1), including Top 8s that
  haven't started yet.

## Linking games in one series

- **Games → Link series** suggests start.gg listings that are the same game
  or one series (Skullgirls and Skullgirls 2nd Encore, the Asuka 120%
  releases, both Hunter x Hunter listings…). Linked listings share events,
  players and one world ranking. Games with different short names, like
  UNICLR and UNI2, are never suggested.

## Running it

- `Build AFGC Hub.bat` makes an `AFGC Hub` app folder and a shortcut, so you
  don't need `npm start`. No downloads or special permissions needed.
- Portable mode: an `AFGC-Data` folder next to `AFGC Hub.exe` holds the
  database, so the folder can travel on a USB stick.

## Under the hood

- One safe database connection: transactions can no longer interleave, which
  could leave half-imported events behind.
- Database upgrades are versioned and run once, each one recorded.
- The window runs sandboxed with a strict content security policy; links
  open in your browser.
- `npm run dev` now really live-reloads (the old one showed the last build).
- 49 automated tests (`npm test`) cover ratings, upgrades from the old
  database, imports and blocking.
- Removed unused packages and scripts (`fix-db.bat` deleted your database).
