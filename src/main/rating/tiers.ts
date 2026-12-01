// src/main/rating/tiers.ts
//
// Event tiers from bracket strength, after UltRank's Tournament Tiering System,
// scaled to each anime game (nothing to set by hand):
//
//   score = entrants (DQ-only players left out) × regional multiplier
//         + points for the ranked players who came
//
//  • Ranked players: the game's world ranking at the start of the event's month
//    (only sets from before it), top K where K = 10% of that month's ranked
//    players (20–150), read onto UltRank's top-150 table (350 for a top 5 … 50).
//  • Regional multiplier: ×1 / ×2 / ×3 by how many of the game's bigger offline
//    events a region hosts (≥25% ×1, ≥8% ×2, else ×3); capped like UltRank's at
//    the game's 75th / 90th percentile sizes. Online events ×1.
//  • Per-game scale: the ladder (SP 17000 … D 250) is read against a yardstick
//    halfway (geometric mean) between the game's own biggest event and the
//    biggest event of any game, so small scenes get credit without a 7-player
//    bracket reaching the top.
//
// The rating then weighs each event a little by its tier (and by Liquipedia's
// Weekly / Monthly / Showmatch type): see tierWeight.
import { db } from '../db/database';

/** UltRank's values for ranks 1–150. */
const RANK_VALUES: Array<[number, number]> = [
  [5, 350], [10, 300], [15, 250], [20, 200], [25, 150], [30, 140], [35, 130], [40, 120], [50, 110], [60, 100], [70, 90], [80, 80], [90, 70], [100, 60], [150, 50],
];
export const LADDER: Array<[string, number]> = [
  ['SP', 17000], ['P+', 13000], ['P', 9000], ['S+', 6500], ['S', 5000], ['A+', 4000], ['A', 3000], ['B+', 2000], ['B', 1000], ['C', 500], ['D', 250],
];
export const TIER_ORDER = [...LADDER.map(([t]) => t), '—'];

/** Points for a player at `rank` in a month where `ranked` players were ranked. */
export function rankPoints(rank: number, ranked: number): number {
  const k = Math.max(20, Math.min(150, Math.round(ranked * 0.1)));
  if (rank > k) return 0;
  const eq = (rank * 150) / k;
  for (const [cut, v] of RANK_VALUES) if (eq <= cut) return v;
  return 0;
}

/**
 * Rating weight for an event: a little more for stronger brackets, less for weeklies
 * and monthlies, nothing for exhibitions. Events without a tier yet count as before (×1).
 */
export function tierWeight(tier: string | null | undefined, type: string | null | undefined): number {
  const ty = String(type ?? '').toLowerCase();
  if (/show ?match|exhibition/.test(ty)) return 0;
  const t = String(tier ?? '');
  let w = 1;
  if (t === 'SP' || t === 'P+' || t === 'P') w = 1.15;
  else if (t === 'S+' || t === 'S') w = 1.1;
  else if (t === 'A+' || t === 'A') w = 1.05;
  else if (t === 'C') w = 0.95;
  else if (t === 'D' || t === '—') w = 0.9;
  if (/weekly/.test(ty)) w *= 0.6;
  else if (/monthly/.test(ty)) w *= 0.8;
  return w;
}

/**
 * Placing high enough at a tiered event to be on the world rankings (UltRank's table:
 * top 256 at SP … top 2 at D), never deeper than the top quarter of the bracket (so a
 * small game's biggest event doesn't count everyone). Weeklies and exhibitions never
 * qualify on their own: those players are still rated (and seeded), just not listed.
 */
const QUALIFY: Record<string, number> = { SP: 256, 'P+': 192, P: 128, 'S+': 96, S: 64, 'A+': 48, A: 32, 'B+': 16, B: 8, C: 4, D: 2 };
export function qualifies(placement: number | null | undefined, entrants: number | null | undefined, tier: string | null | undefined, type: string | null | undefined): boolean {
  if (!placement || placement < 1 || !tier || !(tier in QUALIFY)) return false;
  if (/weekly|show ?match|exhibition/i.test(String(type ?? ''))) return false;
  const cap = Math.max(2, Math.ceil((entrants || 0) / 4));
  return placement <= Math.min(QUALIFY[tier], cap);
}

/** Liquipedia's 1 / 2 / 3 for a computed tier (from comparing both on your events). */
export function liquipediaEquivalent(tier: string): number {
  const i = TIER_ORDER.indexOf(tier);
  if (i < 0) return 3;
  if (i <= TIER_ORDER.indexOf('A')) return 1;
  if (i <= TIER_ORDER.indexOf('B')) return 2;
  return 3;
}

const pct = (sorted: number[], f: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] : 0);

/**
 * Score and tier for every event that has its entrants and points (written by the
 * ratings rebuild), and a note on events where Liquipedia's tier is 2+ steps away.
 */
export async function assignTiers(): Promise<{ events: number; flagged: number }> {
  const rows = await db.all<{
    event_id: number;
    game_id: number | null;
    n: number;
    pts: number;
    online: number;
    region: string | null;
    lp_tier: string | null;
    lp_source: string | null;
  }>(
    `SELECT e.event_id, e.game_id, e.tts_entrants n, COALESCE(e.tts_points, 0) pts,
            MAX(COALESCE(e.is_online, 0), COALESCE(t.is_online, 0)) online,
            COALESCE(NULLIF(t.region_override, ''), t.region) region, e.lp_tier, e.lp_source
     FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE e.tts_entrants IS NOT NULL`
  );
  const aliasRows = await db.all<{ a: number; c: number }>(`SELECT alias_startgg_id a, canonical_startgg_id c FROM game_aliases`);
  const canon = new Map(aliasRows.map((r) => [r.a, r.c]));
  const gameOf = (g: number | null) => (g == null ? -1 : canon.get(g) ?? g);
  const played = rows.filter((r) => r.n > 0);

  const sizes = new Map<number, number[]>();
  for (const r of played) {
    const g = gameOf(r.game_id);
    const list = sizes.get(g) || [];
    list.push(r.n);
    sizes.set(g, list);
  }
  for (const l of sizes.values()) l.sort((a, b) => a - b);

  // Regional multiplier per game, from where its bigger offline events happen.
  const share = new Map<string, number>();
  for (const [g, l] of sizes) {
    const big = pct(l, 0.75);
    const cnt = new Map<string, number>();
    let tot = 0;
    for (const r of played) {
      if (gameOf(r.game_id) !== g || r.online || r.n < big) continue;
      const reg = r.region || '?';
      cnt.set(reg, (cnt.get(reg) || 0) + 1);
      tot++;
    }
    for (const [reg, c] of cnt) share.set(`${g}|${reg}`, c / Math.max(1, tot));
  }
  const multOf = (g: number, region: string | null, online: number) => {
    if (online) return 1;
    const s = share.get(`${g}|${region || '?'}`) || 0;
    return s >= 0.25 ? 1 : s >= 0.08 ? 2 : 3;
  };

  const raw = new Map<number, number>();
  for (const r of played) {
    const g = gameOf(r.game_id);
    const l = sizes.get(g) || [];
    const c1 = pct(l, 0.75);
    const c2 = pct(l, 0.9);
    const m = multOf(g, r.region, r.online);
    const n = r.n;
    let ent = n;
    if (m === 3) ent = Math.min(n, c1) * 3 + Math.max(0, Math.min(n, c2) - c1) * 2 + Math.max(0, n - c2);
    else if (m === 2) ent = Math.min(n, c2) * 2 + Math.max(0, n - c2);
    raw.set(r.event_id, ent + r.pts);
  }
  const top = new Map<number, number>();
  for (const r of played) {
    const g = gameOf(r.game_id);
    top.set(g, Math.max(top.get(g) || 0, raw.get(r.event_id) || 0));
  }
  const biggest = Math.max(1, ...top.values());

  const updates: Array<[number | null, string | null, string | null, number]> = [];
  let flagged = 0;
  for (const r of rows) {
    if (r.n <= 0) {
      updates.push([null, null, null, r.event_id]);
      continue;
    }
    const g = gameOf(r.game_id);
    const yard = Math.sqrt(Math.max(1, top.get(g) || 1) * biggest);
    const scaled = Math.round(((raw.get(r.event_id) || 0) / yard) * 17000);
    const tier = LADDER.find(([, th]) => scaled >= th)?.[0] || '—';
    let flag: string | null = null;
    const lp = r.lp_source === 'auto' ? Number(r.lp_tier) : NaN;
    if (lp >= 1 && lp <= 3) {
      const eq = liquipediaEquivalent(tier);
      if (Math.abs(eq - lp) >= 2) {
        flag = lp < eq ? `Liquipedia Tier ${lp}, but the bracket scores ${tier}` : `Scores ${tier}, but Liquipedia has it as Tier ${lp}`;
        flagged++;
      }
    }
    updates.push([scaled, tier, flag, r.event_id]);
  }
  await db.batch(`UPDATE events SET tts_score = ?, tts_tier = ?, tts_flag = ? WHERE event_id = ?`, updates);
  return { events: played.length, flagged };
}

export interface TierReport {
  counts: Record<string, number>;
  untiered: number;
  flagged: Array<{ tournament: string; event: string; date: number; entrants: number; tier: string; lpTier: string; note: string }>;
}

/** Counts per tier and the events where the computed tier and Liquipedia disagree (Settings). */
export async function tierReport(): Promise<TierReport> {
  const counts: Record<string, number> = {};
  for (const r of await db.all<{ t: string | null; n: number }>(`SELECT COALESCE(tier_override, tts_tier) t, COUNT(*) n FROM events GROUP BY 1`)) {
    if (r.t) counts[r.t] = r.n;
  }
  const untiered = (await db.get<{ n: number }>(`SELECT COUNT(*) n FROM events WHERE COALESCE(tier_override, tts_tier) IS NULL`))?.n || 0;
  const flagged = await db.all<{ tournament: string; event: string; date: number; entrants: number; tier: string; lpTier: string; note: string }>(
    `SELECT t.name tournament, e.name event, COALESCE(NULLIF(e.start_at, 0), t.start_at, 0) date, COALESCE(e.tts_entrants, 0) entrants,
            e.tts_tier tier, COALESCE(e.lp_tier, '') lpTier, e.tts_flag note
     FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE e.tts_flag IS NOT NULL ORDER BY date DESC LIMIT 60`
  );
  return { counts, untiered, flagged };
}
