// src/main/services/qualification-lock.ts
//
// Is a player's Finals spot locked? Instead of the simulation's odds, this looks for ONE way
// the remaining events could go that leaves the player out, with the real rules: one player per
// placement (two 5ths, two 7ths…), best-of limits and region caps, top N on points, then each
// region's best remaining player. The player in question is assumed to score nothing more; a
// direct-qualifying spot (a win at an auto-qualifying tier) is assumed to go to someone harmless.
//
// "anyone" mode lets anybody enter an event whose entrant list isn't final, plus newcomers with no
// points yet. "registered" mode only lets the players registered on start.gg score (anyone, where
// registrations couldn't be read). Locked in "anyone" = Clinched; locked only in "registered" = Safe.
import { dePlacement, pointsForPlacement, scoreResults, ScoredResult, SimEvent, SimPlayer, TierRule } from './qualification-sim';

export type LockMode = 'anyone' | 'registered';
export interface LockOptions {
  slots: number;
  regions: string[];
  regionalSlots: number;
  /** Search steps per check; past it the answer is "not proven" (treated as not locked). */
  budget?: number;
}
export interface Lock {
  /** In the global top N (or auto-qualified) whatever happens. */
  top: boolean;
  /** In Finals one way or another (top N or their region's spot) whatever happens. */
  any: boolean;
  /** False when the search ran out of steps (then top / any are false). */
  exact: boolean;
  /** One way the events left could go that keeps them out (of the top N; of Finals when `top` is all they lack). */
  breaker?: Breaker;
}
/** Who places where: per remaining event (same order as given), player index (-1 = someone new) and placement. */
export type Breaker = Array<Array<{ player: number; placement: number }>>;

interface Place {
  points: number;
  cap: number;
  placement: number;
}
interface Ev {
  tier: string;
  region: string;
  places: Place[];
  open: boolean;
  registered: Set<string> | null;
  regionOnly?: string;
}

class OutOfSteps extends Error {}

/** A place somebody already holds in a what-if ("say they finish 2nd at X"): nobody else can have it. */
export interface TakenPlace {
  /** Index into `events`. */
  event: number;
  placement: number;
}

export function lockCheck(
  players: SimPlayer[],
  events: SimEvent[],
  tiers: Record<string, TierRule>,
  opts: LockOptions,
  mode: LockMode,
  targets?: number[],
  taken: TakenPlace[] = []
): Map<number, Lock> {
  const budget = opts.budget ?? 150000;
  // Paid places per event, equal placements merged (DE: 5th ×2, 7th ×2, 9th ×4…).
  const evs: Ev[] = events.map((e) => {
    const rule = tiers[e.tier];
    const byPlacement = new Map<number, Place>();
    // The direct-qualifying places go to someone who's harmless to the question (they leave the points race).
    const direct = rule?.autoQual ? rule.autoQual.slots : 0;
    for (let rank = 1; rank <= 64; rank++) {
      if (rank <= direct) continue;
      const placement = dePlacement(rank);
      const pts = pointsForPlacement(rule, placement);
      if (pts <= 0) continue;
      const pl = byPlacement.get(placement);
      if (pl) pl.cap++;
      else byPlacement.set(placement, { points: pts, cap: 1, placement });
    }
    const places = [...byPlacement.entries()].sort((a, b) => a[0] - b[0]).map(([, p]) => ({ ...p }));
    for (const t of taken) if (events[t.event] === e) for (const p of places) if (p.placement === t.placement) p.cap--;
    const regFinal = !!(e.registrationFinal && e.registered);
    return {
      tier: e.tier,
      region: e.region,
      places: places.filter((p) => p.cap > 0),
      open: mode === 'anyone' ? !regFinal : !e.registered,
      registered: e.registered,
      regionOnly: e.regionOnly,
    };
  });
  // `newcomerRegion`: someone new from that region ('' = any region, for those who only need to finish above someone).
  const canPlay = (p: SimPlayer | null, ei: number, newcomerRegion: string) => {
    const e = evs[ei];
    if (!p) return e.open && (!e.regionOnly || !newcomerRegion || newcomerRegion === e.regionOnly); // a newcomer nobody knows about yet
    if (e.registered?.has(p.discriminator)) return true;
    return e.open && (!e.regionOnly || p.mainRegion === e.regionOnly);
  };

  // A player's ways to reach a total: per event a place index or -1 (not placing), only the
  // least-demanding ones (a better place than needed is never needed: whoever holds the worse
  // place could swap up).
  type Way = { at: number[]; total: number };
  const waysCache = new Map<string, Way[]>();
  const waysFor = (pi: number, p: SimPlayer | null, thr: number, newcomerRegion = ''): Way[] => {
    const key = `${pi}|${thr}|${newcomerRegion}`;
    const hit = waysCache.get(key);
    if (hit) return hit;
    const results = p ? p.results : [];
    const base = p ? p.totalPoints : 0;
    const out: Way[] = [];
    if (base >= thr) out.push({ at: evs.map(() => -1), total: base });
    else {
      const choice = evs.map((e, ei) => (canPlay(p, ei, newcomerRegion) ? e.places.length : 0));
      const at = evs.map(() => -1);
      const all: Way[] = [];
      let guard = 0;
      const walk = (ei: number) => {
        if (++guard > 50000) throw new OutOfSteps(); // too many events left to list every way
        if (ei === evs.length) {
          if (at.every((x) => x < 0)) return;
          const added: ScoredResult[] = [];
          at.forEach((k, j) => k >= 0 && added.push({ tier: evs[j].tier, region: evs[j].region, points: evs[j].places[k].points }));
          const total = scoreResults([...results, ...added], tiers);
          if (total >= thr) all.push({ at: [...at], total });
          return;
        }
        at[ei] = -1;
        walk(ei + 1);
        for (let k = 0; k < choice[ei]; k++) {
          at[ei] = k;
          walk(ei + 1);
        }
        at[ei] = -1;
      };
      walk(0);
      // Keep the least-demanding: drop a way if another asks for an equal or worse place everywhere.
      const worseOrEq = (a: Way, b: Way) => a.at.every((k, j) => (k < 0 ? true : b.at[j] >= 0 && k >= b.at[j]));
      for (const w of all) if (!all.some((o) => o !== w && worseOrEq(o, w) && !worseOrEq(w, o))) out.push(w);
      // identical duplicates
      const seen = new Set<string>();
      for (let i = out.length - 1; i >= 0; i--) {
        const k = out[i].at.join(',');
        if (seen.has(k)) out.splice(i, 1);
        else seen.add(k);
      }
    }
    waysCache.set(key, out);
    return out;
  };

  const caps = evs.map((e) => e.places.map((p) => p.cap));
  const take = (w: Way, d: number) => w.at.forEach((k, j) => k >= 0 && (caps[j][k] += d));
  const fits = (w: Way) => w.at.every((k, j) => k < 0 || caps[j][k] > 0);
  const nonAuto = players.map((p, i) => i).filter((i) => !players[i].autoQualified);
  const phantomPossible = evs.some((e) => e.open);
  // (a newcomer who must be from one region is checked per event in canPlay)

  /** Can at least `need` players (not in `skip`) all finish on `thr` or more, with the places still free? */
  const chosen: Array<{ player: number; way: Way }> = [];
  const enough = (need: number, thr: number, skip: Set<number>, steps: { left: number }): boolean => {
    let have = 0;
    const pool: Array<{ ways: Way[]; phantom: boolean; player: number }> = [];
    for (const i of nonAuto) {
      if (skip.has(i)) continue;
      if (players[i].totalPoints >= thr) {
        have++;
        continue;
      }
      const ways = waysFor(i, players[i], thr);
      if (ways.length) pool.push({ ways, phantom: false, player: i });
    }
    if (have >= need) return true;
    if (phantomPossible) {
      const ways = waysFor(-1, null, thr);
      if (ways.length) for (let k = 0; k < need - have; k++) pool.push({ ways, phantom: true, player: -1 });
    }
    // Closest to the total first, so the outcome found is the likeliest-looking one (newcomers last).
    pool.sort((a, b) => Number(a.phantom) - Number(b.phantom) || (b.player >= 0 ? players[b.player].totalPoints : 0) - (a.player >= 0 ? players[a.player].totalPoints : 0));
    const dfs = (k: number, got: number, lastPhantomWay: number): boolean => {
      if (got >= need) return true;
      if (got + pool.length - k < need) return false;
      if (--steps.left < 0) throw new OutOfSteps();
      const c = pool[k];
      for (let w = c.phantom ? lastPhantomWay : 0; w < c.ways.length; w++) {
        const way = c.ways[w];
        if (!fits(way)) continue;
        take(way, -1);
        chosen.push({ player: c.player, way });
        const ok = dfs(k + 1, got + 1, c.phantom ? w : lastPhantomWay);
        take(way, 1);
        if (ok) return true;
        chosen.pop();
      }
      // Leaving a phantom out leaves the rest out too (they're all alike).
      if (c.phantom) return false;
      return dfs(k + 1, got, lastPhantomWay);
    };
    return dfs(0, have, 0);
  };

  const out = new Map<number, Lock>();
  for (const ti of targets ?? players.map((_, i) => i)) {
    const T = players[ti];
    if (T.autoQualified) {
      out.set(ti, { top: true, any: true, exact: true });
      continue;
    }
    const t = T.totalPoints;
    const steps = { left: budget };
    const snapshot = (): Breaker => evs.map((e, j) => chosen.filter((c) => c.way.at[j] >= 0).map((c) => ({ player: c.player, placement: e.places[c.way.at[j]].placement })).sort((a, b) => a.placement - b.placement));
    let breaker: Breaker | undefined;
    try {
      // Out of the top N: N others on T's total or more (a tie at the line shares the spot).
      const skipT = new Set([ti]);
      chosen.length = 0;
      const topFails = t <= 0 || enough(opts.slots, t, skipT, steps);
      if (topFails) breaker = snapshot();
      let anyFails = topFails;
      const regional = opts.regionalSlots > 0 && opts.regions.includes(T.mainRegion);
      if (topFails && regional && t > 0) {
        // Out of the region spot too: a region-mate on T's total or more who is outside the top N
        // (N others on their total or more). One mate per region spot; the cheapest ways for them.
        anyFails = false;
        chosen.length = 0;
        const mates = nonAuto.filter((i) => i !== ti && players[i].mainRegion === T.mainRegion).sort((x, y) => players[y].totalPoints - players[x].totalPoints);
        const blocker = (mi: number, p: SimPlayer | null, newcomerRegion = ''): boolean => {
          for (const w of waysFor(mi, p, t, newcomerRegion)) {
            if (!fits(w)) continue;
            take(w, -1);
            chosen.push({ player: mi, way: w });
            const skip = new Set([ti]);
            if (mi >= 0) skip.add(mi);
            const ok = enough(opts.slots, w.total, skip, steps);
            take(w, 1);
            if (ok) return true;
            chosen.pop();
          }
          return false;
        };
        if (opts.regionalSlots === 1) {
          for (const mi of mates) if (blocker(mi, players[mi])) { anyFails = true; break; }
          if (!anyFails && phantomPossible && blocker(-1, null, T.mainRegion)) anyFails = true;
          if (anyFails) breaker = snapshot();
        } else {
          // Several spots per region: not modelled exactly; only call it locked through the top N.
          anyFails = true;
        }
      }
      out.set(ti, { top: !topFails, any: !anyFails, exact: true, breaker });
    } catch (e) {
      if (!(e instanceof OutOfSteps)) throw e;
      out.set(ti, { top: false, any: false, exact: false });
    }
  }
  return out;
}
