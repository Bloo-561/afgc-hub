// src/main/services/tour-pulse.ts
//
// Home → "Tours": where each tour stands and who moved at its latest event. Read-only and quick:
// the leaderboard today against the same leaderboard without the latest event's results
// (no start.gg calls, no simulations).
import { db } from '../db/database';
import { CircuitService, circuitLogoFile } from './circuit.service';
import { qualifiers, scoreResults, ScoredResult, TierRule } from './qualification-sim';
import { regionLabel } from './graphics.service';
import { imageDataUrl } from './upcoming.service';

export interface PulseMover {
  discriminator: string;
  name: string;
  /** Points and rank on points before and after the latest event (rank 0 = not on the board). */
  before: number;
  now: number;
  rankBefore: number;
  rankNow: number;
  /** What changed for them: took a direct spot, moved into / out of a Finals spot, or just climbed. */
  note: 'direct' | 'in' | 'out' | '';
  placement: number;
}
export interface TourPulse {
  id: number;
  name: string;
  logo: string;
  hasPoints: boolean;
  slots: number;
  /** Points of the last player in on points today (0 = none). */
  line: number;
  direct: number;
  regionSpots: number;
  eventsLeft: number;
  next: { name: string; startAt: number; tier: string } | null;
  last: { name: string; startAt: number; tier: string } | null;
  movers: PulseMover[];
  /** Players who held a spot before the latest event and don't now. */
  dropped: string[];
  leaders: Array<{ name: string; points: number; note: string }>;
  /** Everyone who changed at the latest event (only when one tour is asked for). */
  all?: PulseMover[];
}

const DAY = 86400;
const short = (s: string) => String(s || '').replace(/\s+20\d\d$/, '');

export async function tourPulse(only?: number): Promise<TourPulse[]> {
  const circuits = new CircuitService();
  const now = Math.floor(Date.now() / 1000);
  const out: TourPulse[] = [];
  for (const c of (await circuits.getAll()) as any[]) {
    if (only ? c.id !== only : c.archived) continue;
    try {
      const events = await db.all<any>(
        `SELECT ct.event_id, ct.tier_name, COALESCE(t.start_at, e.start_at, 0) AS start_at, t.name AS tname,
                (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = ct.event_id) AS n
         FROM circuit_tournaments ct JOIN events e ON e.event_id = ct.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
         WHERE ct.circuit_id = ?`,
        [c.id]
      );
      if (!events.length) continue;
      const played = events.filter((e) => e.n > 0).sort((a, b) => b.start_at - a.start_at);
      const left = events.filter((e) => e.n === 0 && e.start_at > now - 5 * DAY).sort((a, b) => a.start_at - b.start_at);
      // A tour that ended a while ago and has nothing left isn't news.
      if (!only && !left.length && (!played.length || played[0].start_at < now - 45 * DAY)) continue;

      // Rules (the same tables the leaderboard and the odds read).
      const usesRegions = Number(c.uses_regions) > 0;
      const tiers: Record<string, TierRule> = {};
      for (const p of (await circuits.getPointsConfig(c.id)) as any[]) {
        const t = (tiers[p.tier_name] ||= { bestLimit: p.best_limit || 1, points: [], regionMax: null, autoQual: null });
        t.points.push({ placement: p.placement, points: p.points });
      }
      if (usesRegions)
        for (const r of await db.all<{ max_events: number; tier_group: string }>('SELECT max_events, tier_group FROM circuit_region_rules WHERE circuit_id = ?', [c.id]))
          if (tiers[r.tier_group]) tiers[r.tier_group].regionMax = Math.max(tiers[r.tier_group].regionMax ?? 0, r.max_events);
      const hasPoints = !!c.has_points;
      const slots = hasPoints ? Number(c.qualification_limit) || 0 : 0;
      const regionalSlots = usesRegions ? Math.max(0, Number(c.regional_leaders || 0)) : 0;
      const tourRegions = regionalSlots
        ? (await db.all<{ region: string }>(`SELECT DISTINCT COALESCE(region, '') AS region FROM circuit_tournaments WHERE circuit_id = ? AND COALESCE(region, '') NOT IN ('', 'Unknown')`, [c.id])).map((r) => r.region).sort()
        : [];

      const board = ((await circuits.getLeaderboard(c.id)) as any[]) || [];
      const last = played[0] || null;
      const name = (s: any) => [s.prefix, s.gamertag].filter(Boolean).join(' ') || String(s.discriminator);
      const res = (s: any, skip: number | null): ScoredResult[] =>
        (s.events || []).filter((x: any) => x.points > 0 && x.event_id !== skip).map((x: any) => ({ tier: x.tier, region: x.region || 'Unknown', points: x.points }));
      const nowPts = board.map((s) => Number(s.totalPoints) || 0);
      const nowAuto = board.map((s) => (s.autoQualified ? 1 : 0));
      const prePts = board.map((s, i) => (last && (s.events || []).some((x: any) => x.event_id === last.event_id) ? scoreResults(res(s, last.event_id), tiers) : nowPts[i]));
      const preAuto = board.map((s) => ((s.events || []).some((x: any) => x.auto_qualified && (!last || x.event_id !== last.event_id)) ? 1 : 0));
      const regionOf = board.map((s) => String(s.mainRegion || ''));
      const qNow = qualifiers(nowPts, nowAuto, regionOf, slots, tourRegions, regionalSlots);
      const qPre = qualifiers(prePts, preAuto, regionOf, slots, tourRegions, regionalSlots);
      const rank = (pts: number[], auto: number[], i: number) => (auto[i] || pts[i] <= 0 ? 0 : 1 + pts.filter((p, j) => !auto[j] && p > pts[i]).length);

      const movers: PulseMover[] = [];
      const dropped: string[] = [];
      if (last)
        board.forEach((s, i) => {
          const at = (s.events || []).find((x: any) => x.event_id === last.event_id);
          const inNow = qNow.credit[i] > 0;
          const inPre = qPre.credit[i] > 0;
          if (!at) {
            if (inPre && !inNow) dropped.push(name(s));
            return;
          }
          const direct = !!at.auto_qualified;
          const rb = rank(prePts, preAuto, i);
          const rn = rank(nowPts, nowAuto, i);
          if (!direct && nowPts[i] === prePts[i] && inNow === inPre) return;
          movers.push({ discriminator: String(s.discriminator || ''), name: name(s), before: prePts[i], now: nowPts[i], rankBefore: rb, rankNow: rn, note: direct ? 'direct' : inNow && !inPre ? 'in' : !inNow && inPre ? 'out' : '', placement: Number(at.placement) || 0 });
        });
      const weight = (m: PulseMover) => (m.note === 'direct' ? 3 : m.note === 'in' ? 2 : m.note === 'out' ? 1 : 0);
      movers.sort((a, b) => weight(b) - weight(a) || (a.rankNow || 999) - (b.rankNow || 999));

      let line = 0;
      board.forEach((_, i) => {
        if (!nowAuto[i] && qNow.credit[i] - qNow.regional[i] > 0 && (line === 0 || nowPts[i] < line)) line = nowPts[i];
      });
      const order = board.map((_, i) => i).filter((i) => !nowAuto[i] && nowPts[i] > 0).sort((a, b) => nowPts[b] - nowPts[a]);
      const leaders = hasPoints
        ? order.slice(0, 5).map((i) => ({ name: name(board[i]), points: nowPts[i], note: qNow.regional[i] > 0 ? `${regionLabel(regionOf[i]) || regionOf[i]} spot` : '' }))
        : board
            .filter((s) => s.autoQualified)
            .slice(-5)
            .map((s) => ({ name: name(s), points: 0, note: short((s.events || []).find((x: any) => x.auto_qualified)?.tournament_name || '') }));
      const logoFile = circuitLogoFile(c);
      out.push({
        id: c.id,
        name: String(c.name || ''),
        logo: logoFile ? imageDataUrl(logoFile, 240) : '',
        hasPoints,
        slots,
        line,
        direct: nowAuto.reduce<number>((a, b) => a + b, 0),
        regionSpots: Math.round(qNow.regional.reduce((a, b) => a + b, 0)),
        eventsLeft: left.length,
        next: left[0] ? { name: short(left[0].tname), startAt: left[0].start_at, tier: left[0].tier_name || '' } : null,
        last: last ? { name: short(last.tname), startAt: last.start_at, tier: last.tier_name || '' } : null,
        movers: movers.slice(0, 6),
        all: only ? movers : undefined,
        dropped: dropped.slice(0, 4),
        leaders,
      });
    } catch (err) {
      console.warn(`Tour pulse: ${c?.name}:`, err);
    }
  }
  // Tours with something coming first, soonest first.
  return out.sort((a, b) => (a.next ? a.next.startAt : Infinity) - (b.next ? b.next.startAt : Infinity));
}
