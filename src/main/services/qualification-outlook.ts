// src/main/services/qualification-outlook.ts
//
// One question, asked the same way everywhere (Road to…, Player paths): "say this player finishes
// Nth at this event: are they in?" Three answers, each from the tour's real rules:
//   sure       in whatever else happens (the lock search: nobody can keep them out)
//   standstill in if nothing else changed today
//   possible   in at least one way the events left could go (others helping where it takes help)
// with who-places-where stories for "what would stop them" and "what help they need".
import { Breaker, Lock, lockCheck, LockMode, LockOptions } from './qualification-lock';
import { dePlacement, pointsForPlacement, qualifiers, scoreResults, ScoredResult, SimEvent, SimPlayer, TierRule } from './qualification-sim';

export interface WhatIf {
  /** Index into `events`. */
  event: number;
  /** Their placement there; null = they play it and score nothing (or don't play). */
  placement: number | null;
}
export interface Outlook {
  /** Counted points with the what-if result. */
  total: number;
  /** The what-if result is a direct spot. */
  direct: boolean;
  sure: Lock;
  standstill: boolean;
  standstillTop: boolean;
  possible: boolean;
  possibleTop: boolean;
  /** The help it takes when `possible` but not `standstill` (the player's own extra wins included, as their index). */
  help?: Breaker;
}

/** Can this player enter that event (registered; or the list isn't final and the event takes their region)? */
export function canEnter(p: SimPlayer, e: SimEvent, mode: LockMode): boolean {
  if (e.registered?.has(p.discriminator)) return true;
  const open = mode === 'anyone' ? !(e.registrationFinal && e.registered) : !e.registered;
  return open && (!e.regionOnly || p.mainRegion === e.regionOnly);
}

/** The placements of an event that pay points or a direct spot, best first. */
export function paidPlacements(e: SimEvent, tiers: Record<string, TierRule>): Array<{ placement: number; points: number; cap: number; direct: boolean }> {
  const rule = tiers[e.tier];
  const direct = rule?.autoQual ? rule.autoQual.slots : 0;
  const by = new Map<number, { placement: number; points: number; cap: number; direct: boolean }>();
  for (let rank = 1; rank <= 64; rank++) {
    const placement = dePlacement(rank);
    const isDirect = rank <= direct;
    const points = pointsForPlacement(rule, placement);
    if (points <= 0 && !isDirect) continue;
    const hit = by.get(placement);
    if (hit) hit.cap++;
    else by.set(placement, { placement, points, cap: 1, direct: isDirect });
  }
  return [...by.values()].sort((a, b) => a.placement - b.placement);
}

export function outlook(
  players: SimPlayer[],
  events: SimEvent[],
  tiers: Record<string, TierRule>,
  opts: LockOptions,
  mode: LockMode,
  ti: number,
  whatIf?: WhatIf
): Outlook {
  const T = players[ti];
  const regionOf = players.map((p) => p.mainRegion);
  const allSure: Lock = { top: true, any: true, exact: true };
  if (T.autoQualified) return { total: T.totalPoints, direct: true, sure: allSure, standstill: true, standstillTop: true, possible: true, possibleTop: true };

  // ── The what-if result ──
  let mine: ScoredResult[] = T.results;
  let taken: Array<{ event: number; placement: number }> = [];
  if (whatIf && whatIf.placement != null) {
    const e = events[whatIf.event];
    const place = paidPlacements(e, tiers).find((p) => p.placement === whatIf.placement);
    if (place?.direct) return { total: T.totalPoints, direct: true, sure: allSure, standstill: true, standstillTop: true, possible: true, possibleTop: true };
    if (place && place.points > 0) {
      mine = [...T.results, { tier: e.tier, region: e.region, points: place.points }];
      taken = [{ event: whatIf.event, placement: place.placement }];
    }
  }
  const total = mine === T.results ? T.totalPoints : scoreResults(mine, tiers);
  const withMe = players.map((p, i) => (i === ti ? { ...p, results: mine, totalPoints: total } : p));

  // ── Sure: nobody can keep them out (they score nothing more anywhere else) ──
  // The what-if event is closed to them in the search by construction: the target never scores.
  const sure = lockCheck(withMe, events, tiers, opts, mode, [ti], taken).get(ti) || { top: false, any: false, exact: false };

  // ── Standstill: everyone else exactly as today ──
  const auto0 = players.map((p) => (p.autoQualified ? 1 : 0));
  const judge = (totals: number[], auto: number[]) => {
    const q = qualifiers(totals, auto, regionOf, opts.slots, opts.regions, opts.regionalSlots);
    return { any: q.credit[ti] > 0, top: q.credit[ti] - q.regional[ti] > 0 };
  };
  const totals0 = withMe.map((p) => p.totalPoints);
  const still = judge(totals0, auto0);
  if (sure.any && sure.top) return { total, direct: false, sure, standstill: true, standstillTop: true, possible: true, possibleTop: true };

  // ── Possible: the best that could still happen for them ──
  // Their own best: also winning every other event they can still enter.
  const others = events.map((e, j) => j).filter((j) => (!whatIf || j !== whatIf.event) && canEnter(T, events[j], mode));
  const wins = others.map((j) => ({ j, place: paidPlacements(events[j], tiers)[0] })).filter((w) => w.place);
  const variants: Array<{ total: number; auto: boolean; used: Array<{ event: number; placement: number }> }> = [{ total, auto: false, used: taken }];
  if (wins.length) {
    const direct = wins.some((w) => w.place.direct);
    const res = wins.filter((w) => !w.place.direct && w.place.points > 0).map((w) => ({ tier: events[w.j].tier, region: events[w.j].region, points: w.place.points }));
    variants.push({ total: scoreResults([...mine, ...res], tiers), auto: direct, used: [...taken, ...wins.map((w) => ({ event: w.j, placement: w.place.placement }))] });
  }
  let possible = still.any;
  let possibleTop = still.top;
  let help: Breaker | undefined;
  for (const v of variants) {
    if (possible && possibleTop) break;
    const myWins: Breaker = events.map((_, j) => v.used.filter((u) => u.event === j && !taken.includes(u as any)).map((u) => ({ player: ti, placement: u.placement })));
    if (v.auto) {
      if (!possible) help = myWins;
      possible = possibleTop = true;
      break;
    }
    const totals = totals0.map((t, i) => (i === ti ? v.total : t));
    const base = judge(totals, auto0);
    if (base.any && !possible) {
      possible = true;
      help = myWins;
    }
    if (base.top) possibleTop = true;
    if (possible && possibleTop) break;

    // Places still free (theirs taken).
    const free = events.map((e, j) => {
      const list = paidPlacements(e, tiers).map((p) => ({ ...p }));
      for (const u of v.used) if (u.event === j) for (const p of list) if (p.placement === u.placement) p.cap--;
      return list;
    });
    const nonAuto = players.map((_, i) => i).filter((i) => i !== ti && !players[i].autoQualified);
    const above = nonAuto.filter((i) => totals[i] > v.total).sort((a, b) => totals[b] - totals[a]);

    // Top-N route with help: enough players above them take direct spots and leave the points race.
    if (!possibleTop) {
      const need = above.length - opts.slots + 1;
      const story: Breaker = events.map(() => []);
      const used = new Set<number>();
      let got = 0;
      for (let j = 0; j < events.length && got < need; j++)
        for (const pl of free[j].filter((p) => p.direct)) {
          for (let c = pl.cap; c > 0 && got < need; c--) {
            const who = above.find((i) => !used.has(i) && canEnter(players[i], events[j], mode));
            if (who == null) break;
            used.add(who);
            story[j].push({ player: who, placement: pl.placement });
            got++;
          }
        }
      if (need > 0 && got >= need) {
        const auto = auto0.map((a, i) => (used.has(i) ? 1 : a));
        const r = judge(totals, auto);
        if (r.top) {
          possibleTop = true;
          if (!possible) {
            possible = true;
            help = story.map((s, j) => [...s, ...myWins[j]]);
          }
        }
      }
    }

    // Region route with help: every region-mate above them gets into the top N (or takes a direct spot).
    if (!possible && opts.regionalSlots > 0 && opts.regions.includes(T.mainRegion)) {
      const q0 = qualifiers(totals, auto0, regionOf, opts.slots, opts.regions, opts.regionalSlots);
      const blockers = above.filter((i) => players[i].mainRegion === T.mainRegion && q0.credit[i] - q0.regional[i] <= 0);
      if (blockers.length && blockers.length <= 3) {
        // Each blocker's options: a top-3 place at each event they can enter (or none there), at least one.
        const optionsOf = (i: number) => {
          const perEvent = events.map((e, j) => (canEnter(players[i], e, mode) ? free[j].slice(0, 3).map((_, k) => k) : []));
          const out: number[][] = [];
          const walk = (j: number, cur: number[]) => {
            if (out.length > 200) return;
            if (j === events.length) {
              if (cur.some((k) => k >= 0)) out.push([...cur]);
              return;
            }
            for (const k of perEvent[j]) walk(j + 1, [...cur, k]);
            walk(j + 1, [...cur, -1]);
          };
          walk(0, []);
          return out;
        };
        const opts2 = blockers.map(optionsOf);
        let steps = 0;
        const pick: number[][] = [];
        const tryAll = (b: number): boolean => {
          if (b === blockers.length) {
            if (++steps > 20000) return false;
            const t2 = [...totals];
            const a2 = [...auto0];
            blockers.forEach((i, n) => {
              const res: ScoredResult[] = [];
              pick[n].forEach((k, j) => {
                if (k < 0) return;
                const pl = free[j][k];
                if (pl.direct) a2[i] = 1;
                else res.push({ tier: events[j].tier, region: events[j].region, points: pl.points });
              });
              t2[i] = res.length ? scoreResults([...players[i].results, ...res], tiers) : totals[i];
            });
            return judge(t2, a2).any;
          }
          for (const o of opts2[b]) {
            if (!o.every((k, j) => k < 0 || free[j][k].cap > 0)) continue;
            o.forEach((k, j) => k >= 0 && free[j][k].cap--);
            pick[b] = o;
            const ok = tryAll(b + 1);
            o.forEach((k, j) => k >= 0 && free[j][k].cap++);
            if (ok) return true;
          }
          return false;
        };
        if (tryAll(0)) {
          possible = true;
          help = events.map((_, j) => [
            ...blockers.map((i, n) => ({ i, k: pick[n][j] })).filter((x) => x.k >= 0).map((x) => ({ player: x.i, placement: free[j][x.k].placement })),
            ...myWins[j],
          ]);
        }
      }
    }
  }
  return { total, direct: false, sure, standstill: still.any, standstillTop: still.top, possible: possible || sure.any, possibleTop: possibleTop || sure.top, help: still.any ? undefined : help };
}

const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;

/**
 * A who-places-where story in words: "Ti wins MINDSET", "Shio is 2nd at MINDSET and wins FWAT".
 * `self` (a player index) reads as "they".
 */
export function tell(b: Breaker | undefined, eventName: (j: number) => string, playerName: (i: number) => string, self = -2, max = 3): string {
  if (!b) return '';
  const by = new Map<number, string[]>();
  b.forEach((places, j) =>
    places.forEach((x) => {
      const list = by.get(x.player) || [];
      const me = x.player === self;
      list.push(x.placement === 1 ? `${me ? 'win' : 'wins'} ${eventName(j)}` : `${me ? 'are' : 'is'} ${nth(x.placement)} at ${eventName(j)}`);
      by.set(x.player, list);
    })
  );
  const parts = [...by.entries()].map(([i, acts]) => `${i === self ? 'they' : i < 0 ? 'someone new' : playerName(i)} ${acts.join(' and ')}`);
  if (parts.length > max) return `${parts.slice(0, max).join(', ')} and ${parts.length - max} more result${parts.length - max === 1 ? '' : 's'} like that`;
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || '';
}
