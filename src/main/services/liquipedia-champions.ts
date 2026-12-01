// src/main/services/liquipedia-champions.ts
//
// Last year's champions, for the Upcoming Event's featured characters.
//
// When a tournament ran before (Astral Finish 2025 → Astral Finish 2026), its
// Liquipedia pages are already in lp_tournaments (Settings → "Get tiers from
// Liquipedia"), one per game ("Astral_Finish/2025/GGST"). This finds the most
// recent earlier edition, matches its pages to the games on the graphic, and
// asks Liquipedia (fighters wiki, API v3) for each page's winner and the
// character(s) they won with. Answers are kept in config so each edition is
// fetched once.
import axios from 'axios';
import { db } from '../db/database';
import { log } from '../logger';
import { characterImageFile } from './circuit.service';

const BASE = 'https://api.liquipedia.net/api/v3';
const DAY = 86400;

export interface LastChampion {
  character: string;
  player: string;
  /** e.g. "Astral Finish 2025". */
  edition: string;
}

interface LpRow {
  pagename: string;
  name: string;
  shortname?: string;
  game: string;
  startdate: string;
  seriespage: string;
}

/** Your game → Liquipedia's game code on the fighters wiki. */
const GAME_CODES: Array<[RegExp, string]> = [
  [/strive/i, 'ggst'],
  [/xrd/i, 'ggxrd'],
  [/accent core|\bxx\b/i, 'ggxx'],
  [/granblue.*rising|gbvsr/i, 'gbvsr'],
  [/granblue|gbvs/i, 'gbvs'],
  [/central ?fiction|bbcf/i, 'bbcf'],
  [/cross ?tag|bbtag/i, 'bbctb'],
  [/type ?lumina|mbtl/i, 'mbtl'],
  [/actress again|mbaacc/i, 'mbaa'],
  [/sys:? ?celes|under ?night.*\bii\b|uni2/i, 'uni2'],
  [/under ?night|uniclr|unist/i, 'unib'],
  [/persona 4|p4au/i, 'p4a'],
  [/avatar legends/i, 'al'],
  [/tokon/i, 'tokon'],
  [/arcana heart/i, 'ah3'],
  [/dragon ?ball fighterz|dbfz/i, 'dbfz'],
  [/dnf duel/i, 'dnfduel'],
  [/hunter ?x ?hunter/i, 'hxhni'],
  [/idol showdown/i, 'idol showdown'],
  [/vampire savior|darkstalkers/i, 'vsav'],
];

const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ts = (d: string) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? Math.floor(Date.parse(`${d.slice(0, 10)}T12:00:00Z`) / 1000) : 0);
/** "Astral Finish 2026" / "Midwest Mixfest '26" → "astralfinish" / "midwestmixfest". */
const baseName = (s: string) => norm(String(s || '').replace(/['’]?\b(19|20)?\d{2}\b/g, ' '));
/** Team and duo brackets aren't the singles champion. */
const SIDE_PAGE = /\/(3v3|2v2|duos|teams?|crew|side|amateur|redemption|ladder)/i;

function lpCode(gameName: string, short: string): string {
  for (const [re, code] of GAME_CODES) if (re.test(gameName) || re.test(short)) return code;
  return '';
}

/** The tournament's Liquipedia series (from its own page this year, else by name). */
async function findSeries(name: string, startAt: number | null): Promise<string> {
  const want = baseName(name);
  if (!want) return '';
  if (startAt) {
    const from = new Date((startAt - 5 * DAY) * 1000).toISOString().slice(0, 10);
    const to = new Date((startAt + 5 * DAY) * 1000).toISOString().slice(0, 10);
    const rows = await db.all<LpRow>(`SELECT pagename, name, shortname, game, startdate, seriespage FROM lp_tournaments WHERE startdate BETWEEN ? AND ?`, [from, to]).catch(() => []);
    // By name ("Astral Finish"), else by its short name ("TGU" = Thaiger Uppercut).
    const hit =
      rows.find((r) => r.seriespage && (baseName(r.name) === want || baseName(r.pagename.split('/')[0].replace(/_/g, ' ')) === want)) ||
      rows.find((r) => r.seriespage && r.shortname && baseName(r.shortname) === want);
    if (hit) return hit.seriespage;
  }
  const all = await db.all<{ seriespage: string }>(`SELECT DISTINCT seriespage FROM lp_tournaments WHERE seriespage IS NOT NULL AND seriespage != ''`).catch(() => []);
  return all.find((r) => baseName(r.seriespage.replace(/_/g, ' ')) === want)?.seriespage || '';
}

/** Matches "Lee", "Sol", "Ky Kiske"… to a character you have art for. */
async function characterFor(gameId: number | null, gameName: string, heads: string): Promise<string> {
  const tokens = String(heads || '')
    .split(/[,;/]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (!tokens.length) return '';
  const roster = (
    gameId
      ? await db.all<{ name: string }>(`SELECT name FROM characters WHERE game_id = ?`, [gameId]).catch(() => [])
      : await db.all<{ name: string }>(`SELECT c.name FROM characters c JOIN games g ON g.startgg_id = c.game_id WHERE g.name = ?`, [gameName]).catch(() => [])
  ).map((r) => r.name);
  for (const t of tokens) {
    const n = norm(t);
    const exact = roster.find((r) => norm(r) === n);
    const loose = exact || roster.find((r) => norm(r).startsWith(n) || n.startsWith(norm(r)) || norm(r.split(/\s+/)[0]) === n);
    for (const cand of [exact, loose, t]) if (cand && characterImageFile(gameName, cand)) return cand;
  }
  return '';
}

async function lpGet(apiKey: string, endpoint: string, params: Record<string, unknown>): Promise<any[]> {
  const res = await axios.get(`${BASE}/${endpoint}`, {
    params: { wiki: 'fighters', limit: 100, ...params },
    headers: { Authorization: `Apikey ${apiKey}`, 'Accept-Encoding': 'gzip', 'User-Agent': 'AFGC-Hub (desktop app)' },
    timeout: 30000,
    validateStatus: () => true,
  });
  if (res.status === 429) throw new Error('Liquipedia asked us to slow down.');
  if (res.status >= 400 || res.data?.error) throw new Error(`Liquipedia said: ${Array.isArray(res.data?.error) ? res.data.error.join('; ') : res.data?.error || res.status}`);
  return Array.isArray(res.data?.result) ? res.data.result : [];
}

/** Winner and their character(s) for each page: one call, plus one for pages missing the characters. */
async function winners(apiKey: string, pages: string[]): Promise<Record<string, { player: string; heads: string }>> {
  const key = `lpchamps.${pages.slice().sort().join('|')}`;
  const cached = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [key]).catch(() => null);
  if (cached?.value) {
    try {
      return JSON.parse(cached.value);
    } catch {
      /* fetch again */
    }
  }
  const out: Record<string, { player: string; heads: string }> = {};
  const or = pages.map((p) => `[[pagename::${p}]]`).join(' OR ');
  const ts1 = await lpGet(apiKey, 'tournament', { conditions: or, query: 'pagename,extradata' });
  for (const t of ts1) {
    const x = t?.extradata || {};
    out[t.pagename] = { player: String(x.winner || ''), heads: String(x.winnerheads || '') };
  }
  const missing = pages.filter((p) => !out[p]?.heads);
  if (missing.length) {
    const pl = await lpGet(apiKey, 'placement', {
      conditions: `(${missing.map((p) => `[[pagename::${p}]]`).join(' OR ')}) AND [[placement::1]]`,
      query: 'pagename,opponentname,opponentplayers',
    }).catch(() => []);
    for (const r of pl) {
      const op = r?.opponentplayers || {};
      const heads = String(op.p1chars || op.p1heads || '');
      if (!heads && out[r.pagename]?.heads) continue;
      out[r.pagename] = { player: out[r.pagename]?.player || String(op.p1dn || op.p1 || r.opponentname || ''), heads };
    }
  }
  // Only keep it once the edition is decided (everything has a winner).
  if (pages.every((p) => out[p]?.player)) await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [key, JSON.stringify(out)]).catch(() => undefined);
  return out;
}

/**
 * For each game: the character last edition's champion won it with (when you have
 * art for that character). Games the tournament didn't run last time are left out.
 */
export async function lastChampions(
  apiKey: string,
  t: { name: string; startAt: number | null; games: Array<{ key: string; gameId: number | null; gameName: string; short: string }> }
): Promise<Record<string, LastChampion>> {
  const out: Record<string, LastChampion> = {};
  if (!apiKey || !t.games.length) return out;
  const series = await findSeries(t.name, t.startAt);
  if (!series) return out;
  const before = new Date(((t.startAt || Date.now() / 1000) - 30 * DAY) * 1000).toISOString().slice(0, 10);
  const rows = await db.all<LpRow>(`SELECT pagename, name, game, startdate, seriespage FROM lp_tournaments WHERE seriespage = ? AND startdate < ? ORDER BY startdate DESC`, [series, before]).catch(() => []);
  const singles = rows.filter((r) => !SIDE_PAGE.test(r.pagename));
  if (!singles.length) return out;
  // The most recent earlier edition (all its game pages share the year in the page name).
  const year = (r: LpRow) => /\/((?:19|20)\d{2})(?:\/|$)/.exec(r.pagename)?.[1] || r.startdate.slice(0, 4);
  const lastYear = year(singles[0]);
  const edition = singles.filter((r) => year(r) === lastYear && Math.abs(ts(r.startdate) - ts(singles[0].startdate)) < 20 * DAY);
  const editionName = edition[0]?.name || `${series.replace(/_/g, ' ')} ${lastYear}`;

  const pick = new Map<string, LpRow>();
  for (const g of t.games) {
    const code = lpCode(g.gameName, g.short);
    const hit =
      (code && edition.find((r) => r.game === code)) ||
      edition.find((r) => {
        const suffix = norm(r.pagename.split('/').slice(2).join(''));
        return suffix && (suffix === norm(g.short) || suffix === norm(g.gameName));
      });
    if (hit) pick.set(g.key, hit);
  }
  if (!pick.size) return out;
  let found: Record<string, { player: string; heads: string }>;
  try {
    found = await winners(apiKey, [...new Set([...pick.values()].map((r) => r.pagename))]);
  } catch (err) {
    log(`Last champions: ${(err as Error)?.message || err}`);
    return out;
  }
  for (const g of t.games) {
    const r = pick.get(g.key);
    const w = r && found[r.pagename];
    if (!w?.heads) continue;
    const character = await characterFor(g.gameId, g.gameName, w.heads);
    if (character) out[g.key] = { character, player: w.player, edition: editionName };
  }
  return out;
}
