// scripts/export-rankings.js
//
// Writes a plain-text report of one game's world ranking, with each top
// player's recent sets, for reviewing the numbers outside the app.
// Opens the database read-only, so it is safe to run while the app is open.
//
//   npm run rankings:export -- "Guilty Gear" [topN=25] [setsPerPlayer=15]
//
// Set AFGC_DB_PATH to read a different database file.
const path = require('path');
const fs = require('fs');
const os = require('os');
const sqlite3 = require('sqlite3');

const DB_PATH = process.env.AFGC_DB_PATH || path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'afgc-electron', 'afgc.db');
const [gameArg, topArg, setsArg] = process.argv.slice(2);
const topN = parseInt(topArg, 10) || 25;
const perPlayer = parseInt(setsArg, 10) || 15;
// Same eligibility rules as the app's defaults (Rankings page).
const MIN_SETS = 10;
const ACTIVE_DAYS = 365;
const K = 2; // ranking score = rating − K × uncertainty

if (!gameArg) {
  console.error('Usage: npm run rankings:export -- "Game name" [topN] [setsPerPlayer]');
  process.exit(1);
}

const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY, (err) => {
  if (err) {
    console.error(`Could not open ${DB_PATH}: ${err.message}`);
    process.exit(1);
  }
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  }).finally(() => db.close());
});

const all = (sql, params = []) => new Promise((res, rej) => db.all(sql, params, (e, rows) => (e ? rej(e) : res(rows || []))));
const day = (ts) => (ts ? new Date(ts * 1000).toISOString().slice(0, 10) : '-');
const pad = (v, n) => String(v ?? '').slice(0, n - 1).padEnd(n);

async function main() {
  const [game] = await all(
    `SELECT startgg_id, name FROM games WHERE status = 'active' AND (LOWER(name) = LOWER(?) OR LOWER(name) LIKE LOWER(?) OR LOWER(abbr) = LOWER(?))
     ORDER BY (SELECT COUNT(*) FROM player_ratings pr WHERE pr.game_id = games.startgg_id) DESC LIMIT 1`,
    [gameArg, `%${gameArg}%`, gameArg]
  );
  if (!game) throw new Error(`No tracked game matches "${gameArg}"`);

  const now = Math.floor(Date.now() / 1000);
  const rated = await all(
    `SELECT pr.*, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, pr.discriminator) AS tag,
            COALESCE(NULLIF(p.custom_prefix, ''), p.prefix, '') AS prefix,
            COALESCE(NULLIF(p.custom_country, ''), p.country, '') AS country
     FROM player_ratings pr LEFT JOIN players p ON p.discriminator = pr.discriminator WHERE pr.game_id = ?`,
    [game.startgg_id]
  );
  const ranked = rated
    .map((r) => ({ ...r, score: r.rating - K * r.rd }))
    .filter((r) => r.matches_played >= MIN_SETS && r.last_event_at && now - r.last_event_at <= ACTIVE_DAYS * 86400)
    .sort((a, b) => b.score - a.score);

  const name = (r) => (r.prefix ? `${r.prefix} | ` : '') + r.tag;
  let out = `${game.name}: world ranking\nGenerated ${new Date().toISOString()} from ${DB_PATH}\n`;
  out += `${rated.length} rated players, ${ranked.length} ranked (at least ${MIN_SETS} sets and active in the last ${ACTIVE_DAYS} days)\n\n`;
  out += `${pad('#', 5)}${pad('Player', 32)}${pad('Country', 16)}${pad('Score', 7)}${pad('Rating', 8)}${pad('RD', 5)}${pad('W-L', 10)}Last event\n`;
  ranked.slice(0, topN).forEach((r, i) => {
    out += `${pad(i + 1, 5)}${pad(name(r), 32)}${pad(r.country || (r.home_country ? `(${r.home_country})` : ''), 16)}${pad(Math.round(r.score), 7)}${pad(Math.round(r.rating), 8)}${pad(Math.round(r.rd), 5)}${pad(`${r.wins}-${r.losses}`, 10)}${day(r.last_event_at)}\n`;
  });

  for (const [i, r] of ranked.slice(0, topN).entries()) {
    const sets = await all(
      `SELECT s.winner_discriminator = ? AS won, s.p1_score, s.p2_score, s.user1_discriminator = ? AS p1,
              COALESCE(NULLIF(e.start_at, 0), t.start_at) AS at, t.name AS tournament, e.num_entrants AS entrants,
              COALESCE(NULLIF(op.custom_gamertag, ''), op.gamertag, '?') AS opp
       FROM sets s JOIN events e ON e.event_id = s.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
       LEFT JOIN players op ON op.discriminator = CASE WHEN s.user1_discriminator = ? THEN s.user2_discriminator ELSE s.user1_discriminator END
       WHERE e.game_id = ? AND COALESCE(s.is_dq, 0) = 0 AND ? IN (s.user1_discriminator, s.user2_discriminator)
       ORDER BY at DESC LIMIT ?`,
      [r.discriminator, r.discriminator, r.discriminator, game.startgg_id, r.discriminator, perPlayer]
    );
    out += `\n#${i + 1} ${name(r)}  rating ${Math.round(r.rating)} ± ${Math.round(r.rd)}, ${r.wins}-${r.losses} in ${r.events_played} events, ${r.xregion_sets} sets against other regions\n`;
    for (const s of sets) {
      const mine = s.p1 ? s.p1_score : s.p2_score;
      const theirs = s.p1 ? s.p2_score : s.p1_score;
      const score = mine == null ? '' : `${mine}-${theirs}`;
      out += `  ${day(s.at)}  ${s.won ? 'W' : 'L'} ${pad(score, 5)} vs ${pad(s.opp, 26)} ${s.tournament} (${s.entrants || '?'})\n`;
    }
  }

  const dir = path.join(process.cwd(), 'exports');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `rankings_${game.name.replace(/[^a-z0-9]+/gi, '_')}_${day(now)}.txt`);
  fs.writeFileSync(file, out);
  console.log(`Wrote ${file}`);
}
