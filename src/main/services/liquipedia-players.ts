// src/main/services/liquipedia-players.ts
//
// Player identity from Liquipedia (Settings → "Get players from Liquipedia";
// fighters wiki only, API v3). Every fighters-wiki player page is fetched once
// (about one call per 1,000 players, 2.5 s apart) into lp_players, then linked
// to your players:
//
//  1. Exact: the page's start.gg link (start.gg/user/<id>) is your player's ID.
//  2. By name: the page's ID (or an alternate ID) is your player's tag, nobody
//     else on either side has that tag, and the countries don't disagree.
//     These show as "matched by name" so you can confirm or unlink them.
//  Links you make or remove by hand (player window → Liquipedia) are never changed.
//
// What it adds: real name, team / sponsor, nationality, status, earnings and
// socials (Twitter, Twitch, YouTube). For exact matches it also fills a player's
// country and Twitter when start.gg has none (your own edits always win; it
// remembers what it filled so unlinking puts it back).
import axios from 'axios';
import { db } from '../db/database';

const BASE = 'https://api.liquipedia.net/api/v3';
const PAGE = 1000;
const GAP_MS = 2500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);

interface LpPlayerRow {
  pagename: string;
  id: string;
  alternateid: string;
  name: string;
  localizedname: string;
  nationality: string;
  region: string;
  teampagename: string;
  teamtemplate: string;
  status: string;
  earnings: number;
  links: Record<string, string> | unknown[];
  extradata: { games?: Record<string, string>; team2?: string } | unknown[];
}

export interface LiquipediaIdentity {
  page: string;
  url: string;
  /** How it was linked: by start.gg ID, by name, or by you. */
  match: 'startgg' | 'name' | 'manual';
  handle: string;
  name: string;
  localizedName: string;
  nationality: string;
  team: string;
  sponsor: string;
  status: string;
  earnings: number;
  games: string[];
  links: Record<string, string>;
  /** What the link filled in on the player (country / twitter). */
  filled: string[];
}

export interface PlayerSyncResult {
  fetched: number;
  linkedExact: number;
  linkedByName: number;
  filledCountry: number;
  filledTwitter: number;
  calls: number;
}

async function ensureTables() {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS lp_players (
      pagename TEXT PRIMARY KEY,
      handle TEXT,
      alternate TEXT,
      name TEXT,
      localized_name TEXT,
      nationality TEXT,
      region TEXT,
      team TEXT,
      sponsor TEXT,
      status TEXT,
      earnings REAL,
      links TEXT,
      games TEXT,
      startgg TEXT,
      fetched_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_lp_players_startgg ON lp_players(startgg);`);
  for (const [col, type] of [
    ['lp_page', 'TEXT'],
    ['lp_match', 'TEXT'],
    ['lp_filled', 'TEXT'],
  ]) {
    const cols = await db.all<{ name: string }>(`PRAGMA table_info(players)`);
    if (!cols.some((c) => c.name === col)) await db.run(`ALTER TABLE players ADD COLUMN ${col} ${type}`);
  }
}

const norm = (s: string) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s._\-|]+/g, '')
    .trim();

/** start.gg/user/<8 hex> (also smash.gg) → the ID. */
export function startggIdFrom(link: string | undefined): string | null {
  const m = /(?:start|smash)\.gg\/user\/([0-9a-f]{8})\b/i.exec(String(link || ''));
  return m ? m[1].toLowerCase() : null;
}

async function fetchPlayers(apiKey: string, onCall: () => void): Promise<LpPlayerRow[]> {
  const out: LpPlayerRow[] = [];
  for (let offset = 0; offset < 100000; offset += PAGE) {
    const res = await axios.get(`${BASE}/player`, {
      params: {
        wiki: 'fighters',
        query: 'pagename,id,alternateid,name,localizedname,nationality,region,teampagename,teamtemplate,status,earnings,links,extradata',
        order: 'pagename ASC',
        limit: PAGE,
        offset,
      },
      headers: { Authorization: `Apikey ${apiKey}`, 'Accept-Encoding': 'gzip', 'User-Agent': 'AFGC-Hub (desktop app)' },
      timeout: 60000,
      validateStatus: () => true,
    });
    onCall();
    const body = res.data;
    if (res.status === 429) throw new Error('Liquipedia asked us to slow down. Try again in a while.');
    if (res.status >= 400 || body?.error) {
      const msg = Array.isArray(body?.error) ? body.error.join('; ') : body?.error || res.statusText;
      throw new Error(`Liquipedia said: ${msg || res.status}`);
    }
    const page: LpPlayerRow[] = Array.isArray(body?.result) ? body.result : [];
    out.push(...page);
    if (page.length < PAGE) break;
    await sleep(GAP_MS);
  }
  return out;
}

const obj = <T extends object>(v: T | unknown[] | null | undefined): Partial<T> => (v && !Array.isArray(v) && typeof v === 'object' ? (v as T) : {});

export async function syncLiquipediaPlayers(apiKey: string): Promise<PlayerSyncResult> {
  if (!apiKey) throw new Error('Add your Liquipedia API key first (Settings → Liquipedia API key).');
  await ensureTables();
  let calls = 0;
  const list = await fetchPlayers(apiKey, () => calls++);
  const t = now();
  const rows = list
    .filter((p) => p.pagename)
    .map((p) => {
      const links = obj<Record<string, string>>(p.links as any);
      const extra = obj<{ games?: Record<string, string>; team2?: string }>(p.extradata as any);
      return [
        p.pagename,
        p.id || p.pagename.replace(/_/g, ' '),
        p.alternateid || '',
        p.name || '',
        p.localizedname || '',
        p.nationality || '',
        p.region || '',
        (p.teampagename || '').replace(/_/g, ' '),
        extra.team2 || '',
        p.status || '',
        Number(p.earnings) || 0,
        JSON.stringify(links),
        JSON.stringify(Object.values(extra.games || {})),
        startggIdFrom(links['start-gg'] || links.startgg || links.smashgg),
        t,
      ];
    });
  await db.tx(async () => {
    await db.run(`DELETE FROM lp_players`);
    await db.batch(
      `INSERT OR REPLACE INTO lp_players (pagename, handle, alternate, name, localized_name, nationality, region, team, sponsor, status, earnings, links, games, startgg, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      rows
    );
  });
  const linked = await linkPlayers();
  return { fetched: rows.length, calls, ...linked };
}

/** Links lp_players to players (keeps links you made or removed by hand). */
async function linkPlayers(): Promise<Omit<PlayerSyncResult, 'fetched' | 'calls'>> {
  const lp = await db.all<{ pagename: string; handle: string; alternate: string; nationality: string; startgg: string | null }>(
    `SELECT pagename, handle, alternate, nationality, startgg FROM lp_players`
  );
  const players = await db.all<{ d: string; tag: string; country: string; lp_match: string | null; active: number }>(
    `SELECT p.discriminator d, COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag, '') tag,
            COALESCE(NULLIF(p.custom_country, ''), p.country, '') country, p.lp_match,
            EXISTS (SELECT 1 FROM player_results pr WHERE pr.discriminator = p.discriminator) active
     FROM players p`
  );
  const byId = new Map(players.map((p) => [p.d.toLowerCase(), p]));
  const links = new Map<string, { page: string; match: 'startgg' | 'name' }>();

  // 1. Exact, by start.gg ID.
  const pageTaken = new Set<string>();
  for (const r of lp) {
    if (!r.startgg) continue;
    const p = byId.get(r.startgg);
    if (!p) continue;
    links.set(p.d, { page: r.pagename, match: 'startgg' });
    pageTaken.add(r.pagename);
  }

  // 2. By name, only when it's one-to-one on both sides.
  const lpByName = new Map<string, typeof lp>();
  for (const r of lp) {
    if (pageTaken.has(r.pagename)) continue;
    for (const n of [r.handle, ...String(r.alternate || '').split(',')].map(norm).filter((x) => x.length >= 2)) {
      const l = lpByName.get(n) || [];
      if (!l.includes(r)) l.push(r);
      lpByName.set(n, l);
    }
  }
  const ourByName = new Map<string, typeof players>();
  for (const p of players) {
    if (!p.active || links.has(p.d)) continue;
    const n = norm(p.tag);
    if (n.length < 2) continue;
    const l = ourByName.get(n) || [];
    l.push(p);
    ourByName.set(n, l);
  }
  for (const [n, ours] of ourByName) {
    const theirs = lpByName.get(n);
    if (!theirs || theirs.length !== 1 || ours.length !== 1) continue;
    const p = ours[0];
    const r = theirs[0];
    if (p.country && r.nationality && p.country.toLowerCase() !== r.nationality.toLowerCase()) continue;
    if (pageTaken.has(r.pagename)) continue;
    links.set(p.d, { page: r.pagename, match: 'name' });
    pageTaken.add(r.pagename);
  }

  // Write: auto links only where you haven't decided ('manual' / 'none').
  const updates: Array<[string | null, string | null, string]> = [];
  for (const p of players) {
    if (p.lp_match === 'manual' || p.lp_match === 'none') continue;
    const l = links.get(p.d);
    if (l) updates.push([l.page, l.match, p.d]);
    else if (p.lp_match) updates.push([null, null, p.d]);
  }
  await db.batch(`UPDATE players SET lp_page = ?, lp_match = ? WHERE discriminator = ?`, updates);
  const fill = await fillFromLiquipedia();
  return {
    linkedExact: [...links.values()].filter((l) => l.match === 'startgg').length,
    linkedByName: [...links.values()].filter((l) => l.match === 'name').length,
    ...fill,
  };
}

/**
 * Country and Twitter from Liquipedia where start.gg has none (exact and manual links
 * only). Remembered in lp_filled so unlinking can take it back.
 */
async function fillFromLiquipedia(): Promise<{ filledCountry: number; filledTwitter: number }> {
  const rows = await db.all<{ d: string; country: string | null; twitter: string | null; filled: string | null; nat: string; links: string }>(
    `SELECT p.discriminator d, p.country, p.twitter, p.lp_filled filled, l.nationality nat, l.links
     FROM players p JOIN lp_players l ON l.pagename = p.lp_page
     WHERE p.lp_match IN ('startgg', 'manual')`
  );
  let filledCountry = 0;
  let filledTwitter = 0;
  for (const r of rows) {
    const filled = new Set(String(r.filled || '').split(',').filter(Boolean));
    let country = r.country;
    let twitter = r.twitter;
    if (!String(country || '').trim() && r.nat) {
      country = r.nat;
      filled.add('country');
      filledCountry++;
    }
    let links: Record<string, string> = {};
    try {
      links = JSON.parse(r.links || '{}');
    } catch {
      links = {};
    }
    const tw = /twitter\.com\/([A-Za-z0-9_]{1,20})|x\.com\/([A-Za-z0-9_]{1,20})/i.exec(links.twitter || '');
    if (!String(twitter || '').trim() && tw) {
      twitter = tw[1] || tw[2];
      filled.add('twitter');
      filledTwitter++;
    }
    if (country !== r.country || twitter !== r.twitter)
      await db.run(`UPDATE players SET country = ?, twitter = ?, lp_filled = ? WHERE discriminator = ?`, [country, twitter, [...filled].join(','), r.d]);
  }
  return { filledCountry, filledTwitter };
}

/** The Liquipedia page linked to a player (player window). */
export async function playerIdentity(discriminator: string): Promise<LiquipediaIdentity | null> {
  await ensureTables();
  const r = await db.get<any>(
    `SELECT p.lp_match m, p.lp_filled filled, l.* FROM players p JOIN lp_players l ON l.pagename = p.lp_page
     WHERE p.discriminator = ? AND p.lp_match IN ('startgg', 'name', 'manual')`,
    [discriminator]
  );
  if (!r) return null;
  let links: Record<string, string> = {};
  let games: string[] = [];
  try {
    links = JSON.parse(r.links || '{}');
    games = JSON.parse(r.games || '[]');
  } catch {
    /* keep empty */
  }
  return {
    page: r.pagename,
    url: `https://liquipedia.net/fighters/${encodeURIComponent(r.pagename).replace(/%2F/g, '/')}`,
    match: r.m,
    handle: r.handle || '',
    name: r.name || '',
    localizedName: r.localized_name || '',
    nationality: r.nationality || '',
    team: r.team || '',
    sponsor: r.sponsor || '',
    status: r.status || '',
    earnings: r.earnings || 0,
    games,
    links,
    filled: String(r.filled || '').split(',').filter(Boolean),
  };
}

/** "liquipedia.net/fighters/Laggia" or "Laggia" → page name. */
function pageFrom(input: string): string {
  const s = String(input || '').trim();
  const m = /liquipedia\.net\/fighters\/([^?#]+)/i.exec(s);
  return decodeURIComponent(m ? m[1] : s).replace(/ /g, '_');
}

/** Links a player to a Liquipedia page by hand (needs a players sync first). */
export async function linkPlayer(discriminator: string, input: string): Promise<LiquipediaIdentity | null> {
  await ensureTables();
  const page = pageFrom(input);
  const row =
    (await db.get<{ pagename: string }>(`SELECT pagename FROM lp_players WHERE pagename = ?`, [page])) ||
    (await db.get<{ pagename: string }>(`SELECT pagename FROM lp_players WHERE LOWER(pagename) = LOWER(?) OR LOWER(handle) = LOWER(?)`, [page, page.replace(/_/g, ' ')]));
  if (!row) throw new Error('That page isn’t in the Liquipedia players list. Run “Get players from Liquipedia” in Settings first, or check the link.');
  await db.run(`UPDATE players SET lp_page = ?, lp_match = 'manual' WHERE discriminator = ?`, [row.pagename, discriminator]);
  await fillFromLiquipedia();
  return playerIdentity(discriminator);
}

/** "Not them": removes the link, puts back what it filled, and never links them automatically again. */
export async function unlinkPlayer(discriminator: string): Promise<void> {
  await ensureTables();
  const p = await db.get<{ filled: string | null }>(`SELECT lp_filled filled FROM players WHERE discriminator = ?`, [discriminator]);
  const filled = String(p?.filled || '').split(',');
  const sets = ['lp_page = NULL', "lp_match = 'none'", 'lp_filled = NULL'];
  if (filled.includes('country')) sets.push(`country = ''`);
  if (filled.includes('twitter')) sets.push(`twitter = ''`);
  await db.run(`UPDATE players SET ${sets.join(', ')} WHERE discriminator = ?`, [discriminator]);
}

/** Confirms a link made by name (so later syncs keep it). */
export async function confirmPlayer(discriminator: string): Promise<LiquipediaIdentity | null> {
  await ensureTables();
  await db.run(`UPDATE players SET lp_match = 'manual' WHERE discriminator = ? AND lp_page IS NOT NULL`, [discriminator]);
  await fillFromLiquipedia();
  return playerIdentity(discriminator);
}
