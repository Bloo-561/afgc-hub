// src/main/services/external-import.ts
//
// Results from brackets that aren't on start.gg (Tonamel, Challonge, anything you can copy a
// standings list from). start.gg players stay the one identity: every outside name is matched to
// a player already in the database, you confirm the unsure ones, and each confirmed link is
// remembered (external_names) so the next event from that organizer matches by itself.
//
//   parseStandings   pasted text → placement + name per line
//   matchRows        each name → candidates among your players (remembered link, same tag, close tag)
//   rememberLinks    save "this outside name = this player"
//   challongeStandings   a Challonge bracket's final standings through its API (your own key)
import axios from 'axios';
import { db } from '../db/database';
import { getSecret } from '../settings';
import { dePlacement } from './qualification-sim';

export type ExternalSite = 'tonamel' | 'challonge' | 'other';
export interface PastedRow {
  placement: number;
  /** The line as it was given (what a link is remembered under). */
  raw: string;
  sponsor: string;
  name: string;
}
export interface MatchCandidate {
  discriminator: string;
  tag: string;
  prefix: string;
  country: string;
  /** Results this player has in the game (0 = in the database, never seen in this game). */
  results: number;
  why: 'remembered' | 'exact' | 'close';
}
export interface MatchedRow extends PastedRow {
  candidates: MatchCandidate[];
  /** The app's pick (null = none good enough: choose, or add as a new player). */
  pick: string | null;
  /** True when there's no real doubt (a remembered link, or one player with this exact tag). */
  sure: boolean;
}

const norm = (s: string) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-.'’"|｜・]/g, '');

/** "1 Name", "1st Name", "1位 Name", "T-5 Name", "5-6 Name", "1.\tName\textra", or just names in order. */
export function parseStandings(text: string): PastedRow[] {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: Array<{ placement: number | null; rest: string }> = lines.map((l) => {
    const m = l.match(/^(?:#|T-?)?(\d{1,4})(?:\s*[-–~]\s*\d{1,4})?\s*(?:st|nd|rd|th|位|\.|\)|:)?[\s\t]+(.+)$/i);
    return m ? { placement: Number(m[1]), rest: m[2] } : { placement: null, rest: l };
  });
  // No placements at all: the order is the standings, with a double-elimination bracket's shared places.
  const numbered = rows.some((r) => r.placement != null);
  return rows
    .map((r, i) => {
      const cell = r.rest.split('\t').map((c) => c.trim()).filter(Boolean)[0] || r.rest;
      const parts = cell.split(/\s*[|｜]\s*/);
      const name = (parts.length > 1 ? parts[parts.length - 1] : cell).trim();
      const sponsor = parts.length > 1 ? parts.slice(0, -1).join(' ').trim() : '';
      return { placement: r.placement ?? (numbered ? i + 1 : dePlacement(i + 1)), raw: cell, sponsor, name };
    })
    .filter((r) => r.name);
}

function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

async function ensureTable() {
  await db.run(
    `CREATE TABLE IF NOT EXISTS external_names (site TEXT NOT NULL, name TEXT NOT NULL, discriminator TEXT NOT NULL, raw TEXT, saved_at INTEGER, PRIMARY KEY (site, name))`
  );
}

export async function matchRows(rows: PastedRow[], gameId: number, site: ExternalSite): Promise<MatchedRow[]> {
  await ensureTable();
  const counts = new Map<string, number>();
  for (const r of await db.all<{ d: string; n: number }>(
    `SELECT pr.discriminator AS d, COUNT(*) AS n FROM player_results pr JOIN events e ON e.event_id = pr.event_id WHERE e.game_id = ? GROUP BY pr.discriminator`,
    [gameId || 0]
  ))
    counts.set(String(r.d), r.n);
  const players = (
    await db.all<{ discriminator: string; tag: string; prefix: string; country: string }>(
      `SELECT discriminator, COALESCE(NULLIF(custom_gamertag, ''), gamertag, '') AS tag, COALESCE(NULLIF(custom_prefix, ''), prefix, '') AS prefix,
              COALESCE(NULLIF(custom_country, ''), country, '') AS country FROM players`
    )
  ).map((p) => ({ ...p, discriminator: String(p.discriminator), key: norm(p.tag), results: counts.get(String(p.discriminator)) || 0 }));
  const byKey = new Map<string, typeof players>();
  for (const p of players) {
    if (!p.key) continue;
    const l = byKey.get(p.key);
    if (l) l.push(p);
    else byKey.set(p.key, [p]);
  }
  const byDisc = new Map(players.map((p) => [p.discriminator, p]));
  const active = players.filter((p) => p.results > 0 && p.key.length >= 3);
  const links = new Map<string, { site: string; discriminator: string }[]>();
  for (const l of await db.all<{ site: string; name: string; discriminator: string }>('SELECT site, name, discriminator FROM external_names')) {
    const list = links.get(l.name) || [];
    list.push({ site: l.site, discriminator: String(l.discriminator) });
    links.set(l.name, list);
  }

  return rows.map((row) => {
    const out: MatchCandidate[] = [];
    const add = (p: (typeof players)[number] | undefined, why: MatchCandidate['why']) => {
      if (p && !out.some((c) => c.discriminator === p.discriminator)) out.push({ discriminator: p.discriminator, tag: p.tag, prefix: p.prefix, country: p.country, results: p.results, why });
    };
    // 1. A link you confirmed before (this site first).
    const known = [...(links.get(norm(row.raw)) || []), ...(links.get(norm(row.name)) || [])].sort((a, b) => Number(b.site === site) - Number(a.site === site));
    for (const k of known) add(byDisc.get(k.discriminator), 'remembered');
    const remembered = out.length > 0;
    // 2. The same tag (with or without the sponsor in front), players of this game first.
    const exact = [...(byKey.get(norm(row.name)) || []), ...(row.sponsor ? [] : byKey.get(norm(row.raw)) || [])].sort((a, b) => b.results - a.results);
    for (const p of exact) add(p, 'exact');
    // 3. Nearly the same tag, among players of this game only.
    const key = norm(row.name);
    if (!exact.length && key.length >= 4) {
      const max = key.length >= 8 ? 2 : 1;
      const close = active
        .map((p) => ({ p, d: distance(key, p.key, max) }))
        .filter((x) => x.d <= max)
        .sort((a, b) => a.d - b.d || b.p.results - a.p.results)
        .slice(0, 4);
      for (const c of close) add(c.p, 'close');
    }
    const inGame = exact.filter((p) => p.results > 0);
    const sure = remembered || inGame.length === 1 || (exact.length === 1 && !inGame.length);
    const pick = remembered || exact.length ? out[0].discriminator : null;
    return { ...row, candidates: out.slice(0, 6), pick, sure: sure && !!pick };
  });
}

export async function rememberLinks(site: ExternalSite, links: Array<{ raw: string; discriminator: string }>): Promise<number> {
  await ensureTable();
  let n = 0;
  for (const l of links) {
    const key = norm(l.raw);
    // Players made up for this import ("custom_…") aren't worth remembering as a start.gg identity.
    if (!key || !l.discriminator || String(l.discriminator).startsWith('custom_')) continue;
    await db.run('INSERT OR REPLACE INTO external_names (site, name, discriminator, raw, saved_at) VALUES (?, ?, ?, ?, ?)', [site, key, String(l.discriminator), l.raw, Math.floor(Date.now() / 1000)]);
    n++;
  }
  return n;
}

/** "https://challonge.com/abc123", "https://org.challonge.com/abc123", "challonge.com/ja/abc123" → the API's tournament id. */
export function challongeId(url: string): string | null {
  const m = String(url || '')
    .trim()
    .match(/^(?:https?:\/\/)?(?:([a-z0-9-]+)\.)?challonge\.com\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?([A-Za-z0-9_]+)/i);
  if (!m) return null;
  const sub = m[1] && !/^(www|api)$/i.test(m[1]) ? m[1] : '';
  return sub ? `${sub}-${m[2]}` : m[2];
}

export async function challongeStandings(url: string): Promise<{ title: string; startAt: number; rows: PastedRow[] }> {
  const id = challongeId(url);
  if (!id) throw new Error("That doesn't look like a Challonge bracket link (challonge.com/<bracket>).");
  const key = await getSecret('challonge');
  if (!key) throw new Error('Save your Challonge API key first (Challonge → Settings → Developer API).');
  const get = async (path: string) => {
    try {
      return (await axios.get(`https://api.challonge.com/v1/tournaments/${encodeURIComponent(id)}${path}`, { params: { api_key: key }, timeout: 20000 })).data;
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401) throw new Error('Challonge refused the key (401). Check the API key.');
      if (status === 404) throw new Error("Challonge couldn't find that bracket, or your key isn't allowed to read it (404).");
      throw new Error(`Challonge didn't answer${status ? ` (${status})` : ''}: ${err?.message || err}`);
    }
  };
  const t = (await get('.json'))?.tournament || {};
  const list: any[] = (await get('/participants.json')) || [];
  const people = list.map((x) => x?.participant || x).filter(Boolean);
  if (!people.length) throw new Error('That bracket has no participants.');
  if (!people.some((p) => p.final_rank != null)) throw new Error("That bracket has no final standings yet (it isn't finished or finalized on Challonge).");
  const rows = people
    .filter((p) => p.final_rank != null)
    .sort((a, b) => a.final_rank - b.final_rank || (a.seed || 0) - (b.seed || 0))
    .map((p) => {
      const shown = String(p.display_name || p.name || p.challonge_username || p.username || '').trim();
      const parts = shown.split(/\s*[|｜]\s*/);
      return { placement: Number(p.final_rank), raw: shown, sponsor: parts.length > 1 ? parts.slice(0, -1).join(' ') : '', name: parts[parts.length - 1] };
    })
    .filter((r) => r.name);
  const when = Date.parse(t.completed_at || t.started_at || t.start_at || '');
  return { title: String(t.name || ''), startAt: Number.isFinite(when) ? Math.floor(when / 1000) : 0, rows };
}
