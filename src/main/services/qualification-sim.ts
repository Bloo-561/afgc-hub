// src/main/services/qualification-sim.ts
//
// Monte Carlo projection of a circuit's qualification race. Pure: no DB or
// network, so it can be tested on its own. The circuit service gathers the
// inputs (tour events, start.gg registrations, travel history, ratings).

export interface TierRule {
  bestLimit: number;
  points: Array<{ placement: string; points: number }>;
  /** Max events counted from the player's main region for this tier (region rules). */
  regionMax: number | null;
  autoQual: { slots: number; cascadeTo: number } | null;
}

export interface ScoredResult {
  tier: string;
  region: string;
  points: number;
}

export interface SimEvent {
  eventId: number;
  name: string;
  tier: string;
  region: string;
  startAt: number;
  /** start.gg registrations (discriminators); null when they couldn't be fetched. */
  registered: Set<string> | null;
  /** Registration closed or event under way: the entrant list is final. */
  registrationFinal: boolean;
  /** Expected final field size. */
  expectedSize: number;
  /** Ratings of the kind of player who usually enters (fills the rest of the field). */
  fillerPool: number[];
  /** Only players from this region can enter (a regional online qualifier, say). */
  regionOnly?: string;
}

export interface SimPlayer {
  discriminator: string;
  mainRegion: string;
  results: ScoredResult[];
  totalPoints: number;
  autoQualified: boolean;
  rating: number;
  rd: number;
  /** Chance of attending a not-yet-registered event, per event id. */
  attendChance: Map<number, number>;
}

export interface PlayerOdds {
  discriminator: string;
  /** Chance to qualify on the global list: top `slots` on points, or auto-qualifying. Not the regional spot. */
  odds: number;
  /** Any way in, the regional spot included. */
  overallOdds: number;
  autoQualOdds: number;
  /** Share of runs where the player got in as their region's top non-qualified player. */
  regionalOdds: number;
  medianPoints: number;
  highPoints: number;
  maxPossible: number;
  /** Can't make the global top `slots` any more (the regional spot may still be open). */
  clinched: boolean;
  eliminated: boolean;
  upcoming: Array<{ eventId: number; name: string; tier: string; region: string; startAt: number; chance: number; registered: boolean }>;
}

/* ───────────── scoring ───────────── */

export function pointsForPlacement(rule: TierRule | undefined, placement: number): number {
  if (!rule) return 0;
  for (const c of rule.points) {
    const p = c.placement.toLowerCase().trim();
    const exact = /^(\d+)(st|nd|rd|th)$/.exec(p);
    if (exact) {
      if (placement === Number(exact[1])) return c.points;
      continue;
    }
    if (p.startsWith('top') && p.includes(' ')) {
      const n = parseInt(p.split(' ')[1]);
      if (placement <= n) return c.points;
      continue;
    }
    if (p.includes('-') && p.includes('th')) {
      const [a, b] = p.split('-').map((x) => parseInt(x));
      if (!isNaN(a) && !isNaN(b) && placement >= a && placement <= b) return c.points;
    }
  }
  return 0;
}

/** Same selection the leaderboard uses: best N per tier, with region caps. */
export function scoreResults(results: ScoredResult[], tiers: Record<string, TierRule>): number {
  const byTier: Record<string, ScoredResult[]> = {};
  for (const r of results) (byTier[r.tier] ||= []).push(r);
  let total = 0;
  for (const tier in byTier) {
    const rule = tiers[tier];
    const bestLimit = rule ? rule.bestLimit : 1;
    const list = byTier[tier];
    if (rule && rule.regionMax != null) {
      const byRegion: Record<string, ScoredResult[]> = {};
      for (const r of list) (byRegion[r.region || 'Unknown'] ||= []).push(r);
      let main = '';
      let best = -1;
      for (const reg in byRegion) {
        const s = byRegion[reg].reduce((a, r) => a + r.points, 0);
        if (s > best) { best = s; main = reg; }
      }
      const inMain = byRegion[main].map((r) => r.points).sort((a, b) => b - a).slice(0, rule.regionMax);
      const others: number[] = [];
      for (const reg in byRegion) if (reg !== main) for (const r of byRegion[reg]) others.push(r.points);
      others.sort((a, b) => b - a);
      const extra = others.slice(0, Math.max(0, bestLimit - rule.regionMax));
      total += inMain.reduce((a, b) => a + b, 0) + extra.reduce((a, b) => a + b, 0);
    } else {
      total += list.map((r) => r.points).sort((a, b) => b - a).slice(0, bestLimit).reduce((a, b) => a + b, 0);
    }
  }
  return total;
}

/** Double-elimination placement for a finishing rank: 1,2,3,4,5,5,7,7,9×4,13×4,17×8… */
export function dePlacement(rank: number): number {
  if (rank <= 4) return rank;
  let start = 5;
  let size = 2;
  for (;;) {
    for (let k = 0; k < 2; k++) {
      if (rank < start + size) return start;
      start += size;
    }
    size *= 2;
  }
}

/* ───────────── randomness ───────────── */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rnd: () => number): number {
  const u = Math.max(rnd(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

function gumbel(rnd: () => number): number {
  return -Math.log(-Math.log(Math.max(rnd(), 1e-12)));
}

/* ───────────── simulation ───────────── */

/** Where the line fell across the simulated seasons (points of the last player in). */
export interface LineStats {
  /** Seasons where this line existed. */
  runs: number;
  today: number;
  p10: number;
  p25: number;
  median: number;
  p75: number;
  p90: number;
  min: number;
  max: number;
  /** Share of seasons the last spot went to exactly this total, most common first (99% of seasons covered). */
  common: Array<{ points: number; share: number }>;
  /** Finishing on this total gets you in (at or above the line) in `share` of seasons. */
  enough: Array<{ points: number; share: number }>;
}
export interface PointLines {
  /** The global top-N line. */
  top: LineStats | null;
  /** Each region's spot (the regional point leader who qualified that way). */
  regions: Record<string, LineStats>;
}
export type SimResult = PlayerOdds[] & { lines?: PointLines };

export function lineStats(samples: number[], today: number): LineStats | null {
  if (!samples.length) return null;
  const s = [...samples].sort((a, b) => a - b);
  const q = (f: number) => s[Math.min(s.length - 1, Math.floor(f * s.length))];
  const counts = new Map<number, number>();
  for (const v of s) counts.set(v, (counts.get(v) || 0) + 1);
  const byShare = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const common: Array<{ points: number; share: number }> = [];
  let covered = 0;
  for (const [points, c] of byShare) {
    common.push({ points, share: c / s.length });
    covered += c;
    if (covered / s.length >= 0.99 || common.length >= 12) break;
  }
  // "Enough" for each total the line landed on (ties at the line count as in).
  const enough = [...counts.keys()].sort((a, b) => a - b).map((points) => ({ points, share: s.filter((v) => v <= points).length / s.length }));
  return { runs: s.length, today, p10: q(0.1), p25: q(0.25), median: q(0.5), p75: q(0.75), p90: q(0.9), min: s[0], max: s[s.length - 1], common, enough };
}

export interface SimOptions {
  slots: number;
  runs?: number;
  /** Rating points per unit of logistic noise (the rating model's scale). */
  ratingScale: number;
  /**
   * A tournament is many sets, so the better player wins it more often than
   * one set would suggest. Below 1 narrows the noise accordingly.
   */
  tournamentNoise?: number;
  now: number;
  seed?: number;
  /**
   * Regional point leaders: after auto-qualifiers and the global top `slots`,
   * the best `regionalSlots` remaining players of each of these regions also
   * qualify. Empty or 0 turns it off.
   */
  regions?: string[];
  regionalSlots?: number;
}

/**
 * Who qualifies from final totals: auto-qualifiers, then the global top
 * `slots`, then each region's best remaining players. Ties at a cut share the
 * remaining places. Returns qualification credit and regional credit per index.
 */
export function qualifiers(
  totals: number[],
  auto: ArrayLike<number>,
  regionOf: string[],
  slots: number,
  regions: string[],
  regionalSlots: number
): { credit: Float64Array; regional: Float64Array } {
  const n = totals.length;
  const credit = new Float64Array(n);
  const regional = new Float64Array(n);
  const taken = new Uint8Array(n);
  const pool: number[] = [];
  for (let i = 0; i < n; i++) {
    if (auto[i]) { credit[i] = 1; taken[i] = 1; } else pool.push(i);
  }
  const pick = (cands: number[], k: number, out: Float64Array | null) => {
    cands.sort((a, b) => totals[b] - totals[a]);
    if (cands.length <= k) {
      for (const i of cands) if (totals[i] > 0) { credit[i] += 1; taken[i] = 1; if (out) out[i] += 1; }
      return;
    }
    const cutoff = totals[cands[k - 1]];
    if (cutoff <= 0) {
      for (const i of cands) if (totals[i] > 0) { credit[i] += 1; taken[i] = 1; if (out) out[i] += 1; }
      return;
    }
    const above = cands.filter((i) => totals[i] > cutoff);
    const tied = cands.filter((i) => totals[i] === cutoff);
    for (const i of above) { credit[i] += 1; taken[i] = 1; if (out) out[i] += 1; }
    const share = (k - above.length) / tied.length;
    for (const i of tied) { credit[i] += share; taken[i] = 1; if (out) out[i] += share; }
  };
  if (slots > 0) pick(pool, slots, null);
  if (regionalSlots > 0) {
    for (const r of regions) {
      const cands = pool.filter((i) => !taken[i] && regionOf[i] === r);
      if (cands.length) pick(cands, regionalSlots, regional);
    }
  }
  return { credit, regional };
}

export function attendanceChance(p: SimPlayer, e: SimEvent, now: number): number {
  if (e.registered?.has(p.discriminator)) return e.registrationFinal ? 0.97 : 0.92;
  if (e.registrationFinal) return 0;
  if (e.regionOnly && p.mainRegion !== e.regionOnly) return 0;
  const base = p.attendChance.get(e.eventId) ?? 0;
  if (!e.registered) return base;
  // Most players register well ahead; not being registered close to the
  // event makes attending less likely.
  const days = (e.startAt - now) / 86400;
  return base * Math.min(1, Math.max(0.2, days / 28));
}

export function simulate(players: SimPlayer[], events: SimEvent[], tiers: Record<string, TierRule>, opts: SimOptions): SimResult {
  const runs = opts.runs ?? 4000;
  const noise = opts.ratingScale * (opts.tournamentNoise ?? 0.6);
  const rnd = mulberry32(opts.seed ?? 20261031);
  const n = players.length;
  const ordered = [...events].sort((a, b) => a.startAt - b.startAt);

  const chance = ordered.map((e) => players.map((p) => attendanceChance(p, e, opts.now)));

  // Points per placement, worked out once per tier (pointsForPlacement parses text on every call).
  const maxField = Math.max(64, ...ordered.map((e) => Math.ceil(e.expectedSize * 1.5) + n));
  const pointsTable: Record<string, Float64Array> = {};
  for (const tier of new Set(ordered.map((e) => e.tier))) {
    const t = new Float64Array(maxField + 2);
    for (let pl = 1; pl <= maxField + 1; pl++) t[pl] = pointsForPlacement(tiers[tier], pl);
    pointsTable[tier] = t;
  }
  const placementOf = new Int32Array(maxField + 2);
  for (let r = 1; r <= maxField + 1; r++) placementOf[r] = dePlacement(r);

  const qualifiedCount = new Float64Array(n);
  const autoCount = new Float64Array(n);
  const regionalCount = new Float64Array(n);
  const regions = opts.regions || [];
  const regionalSlots = regions.length ? opts.regionalSlots || 0 : 0;
  const regionOf = players.map((p) => p.mainRegion);
  const finals: number[][] = players.map(() => []);

  const extra: ScoredResult[][] = players.map(() => []);
  // Where the lines fell each season.
  const topLine: number[] = [];
  const regionLine: Record<string, number[]> = {};
  const strength = new Float64Array(n);
  const auto = new Uint8Array(n);

  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < n; i++) {
      extra[i].length = 0;
      strength[i] = players[i].rating + players[i].rd * normal(rnd);
      auto[i] = players[i].autoQualified ? 1 : 0;
    }

    for (let ei = 0; ei < ordered.length; ei++) {
      const e = ordered[ei];
      const rule = tiers[e.tier];
      const field: Array<{ idx: number; perf: number }> = [];
      for (let i = 0; i < n; i++) {
        if (rnd() < chance[ei][i]) field.push({ idx: i, perf: strength[i] + noise * gumbel(rnd) });
      }
      const fillers = Math.max(0, Math.round(e.expectedSize) - field.length);
      const pool = e.fillerPool;
      for (let f = 0; f < fillers && pool.length; f++) {
        const r = pool[Math.floor(rnd() * pool.length)];
        field.push({ idx: -1, perf: r + noise * gumbel(rnd) });
      }
      field.sort((a, b) => b.perf - a.perf);

      let autoAwarded = 0;
      const table = pointsTable[e.tier];
      for (let rank = 0; rank < field.length; rank++) {
        const { idx } = field[rank];
        if (idx < 0) continue;
        const placement = rank + 1 < placementOf.length ? placementOf[rank + 1] : dePlacement(rank + 1);
        const pts = placement < table.length ? table[placement] : pointsForPlacement(rule, placement);
        if (rule?.autoQual && autoAwarded < rule.autoQual.slots && placement <= rule.autoQual.cascadeTo && !auto[idx]) {
          auto[idx] = 1;
          autoAwarded++;
          autoCount[idx]++;
        }
        if (pts > 0) extra[idx].push({ tier: e.tier, region: e.region, points: pts });
        if (placement > 64 && !rule?.autoQual) break; // nothing left to score
      }
    }

    // Auto-qualifiers, then the global points race, then regional leaders.
    const totals = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      totals[i] = extra[i].length ? scoreResults([...players[i].results, ...extra[i]], tiers) : players[i].totalPoints;
      finals[i].push(totals[i]);
    }
    const { credit, regional } = qualifiers(totals, auto, regionOf, opts.slots, regions, regionalSlots);
    for (let i = 0; i < n; i++) {
      qualifiedCount[i] += credit[i];
      regionalCount[i] += regional[i];
    }
    const line = lowestIn(totals, auto, credit, regional);
    if (line > 0) topLine.push(line);
    for (const r of regions) {
      let low = Infinity;
      for (let i = 0; i < n; i++) if (regional[i] > 0 && regionOf[i] === r && totals[i] < low) low = totals[i];
      if (low < Infinity && low > 0) (regionLine[r] ||= []).push(low);
    }
  }

  // ── Mathematical clinch / elimination ──
  const maxPossible = players.map((p) => {
    const wins: ScoredResult[] = ordered.map((e) => {
      const rule = tiers[e.tier];
      const top = rule ? Math.max(0, ...rule.points.map((c) => c.points)) : 0;
      return { tier: e.tier, region: e.region, points: top };
    });
    return scoreResults([...p.results, ...wins], tiers);
  });
  const remainingAutoQual = ordered.some((e) => tiers[e.tier]?.autoQual);

  const nonAuto = players.map((p, i) => ({ p, i })).filter((x) => !x.p.autoQualified);
  const todayTotals = players.map((p) => p.totalPoints);
  const todayAuto = players.map((p) => (p.autoQualified ? 1 : 0));
  const todayQ = qualifiers(todayTotals, todayAuto, regionOf, opts.slots, regions, regionalSlots);
  const lines: PointLines = {
    top: lineStats(topLine, lowestIn(todayTotals, todayAuto, todayQ.credit, todayQ.regional)),
    regions: {},
  };
  for (const r of regions) {
    const today = Math.min(...players.map((p, i) => (todayQ.regional[i] > 0 && p.mainRegion === r ? p.totalPoints : Infinity)));
    const st = lineStats(regionLine[r] || [], Number.isFinite(today) ? today : 0);
    if (st) lines.regions[r] = st;
  }
  const out: SimResult = players.map((p, i) => {
    const sorted = finals[i].sort((a, b) => a - b);
    const q = (f: number) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] ?? p.totalPoints;
    let clinched = p.autoQualified;
    let eliminated = false; // out of the global top `slots`
    let outAltogether = false; // and the regional spot too
    if (!p.autoQualified) {
      const canPass = nonAuto.filter((x) => x.i !== i && maxPossible[x.i] >= p.totalPoints).length;
      clinched = canPass < opts.slots;
      const alreadyAbove = nonAuto.filter((x) => x.i !== i && x.p.totalPoints > maxPossible[i]).length;
      eliminated = !remainingAutoQual && alreadyAbove >= opts.slots;
      outAltogether = eliminated;
      if (eliminated && regionalSlots > 0 && regions.includes(p.mainRegion)) {
        // Still alive for the regional spot unless enough region-mates are
        // already out of reach that some of them must miss the global cut.
        const mates = nonAuto.filter((x) => x.i !== i && x.p.mainRegion === p.mainRegion && x.p.totalPoints > maxPossible[i]).length;
        outAltogether = mates >= opts.slots + regionalSlots;
      }
    }
    return {
      discriminator: p.discriminator,
      odds: clinched ? 1 : eliminated ? 0 : Math.max(0, qualifiedCount[i] - regionalCount[i]) / runs,
      overallOdds: clinched ? 1 : outAltogether ? 0 : qualifiedCount[i] / runs,
      autoQualOdds: autoCount[i] / runs,
      regionalOdds: clinched ? 0 : regionalCount[i] / runs,
      medianPoints: q(0.5),
      highPoints: q(0.9),
      maxPossible: maxPossible[i],
      clinched,
      eliminated,
      upcoming: ordered.map((e, ei) => ({
        eventId: e.eventId,
        name: e.name,
        tier: e.tier,
        region: e.region,
        startAt: e.startAt,
        chance: chance[ei][i],
        registered: !!e.registered?.has(p.discriminator),
      })),
    };
  });
  out.lines = lines;
  return out;
}

/** Points of the last player in on points (not auto, not a region spot): the top-N line. */
function lowestIn(totals: number[], auto: ArrayLike<number>, credit: Float64Array, regional: Float64Array): number {
  let low = Infinity;
  for (let i = 0; i < totals.length; i++) if (!auto[i] && credit[i] - regional[i] > 0 && totals[i] < low) low = totals[i];
  return Number.isFinite(low) ? low : 0;
}

/** Smoothed attendance rate: (hits + prior·strength) / (tries + strength). */
export function smoothedRate(hits: number, tries: number, prior: number, strength: number): number {
  return (hits + prior * strength) / (tries + strength);
}
