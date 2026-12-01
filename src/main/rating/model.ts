// src/main/rating/model.ts
//
// AFGC world rating model: a time-weighted Bradley–Terry model fitted over the
// whole match network at once (maximum a-posteriori with a Gaussian prior).
//
// Why not plain Elo/Glicko: those only update the two players in each set, so
// a regional scene that rarely travels keeps whatever level it drifted to.
// A global fit lets every international result re-calibrate *everyone*
// connected to it, which is what "best players in the world" needs.
//
// Backtested on this app's own data (Jan 2024 → Oct 2026, ~38k sets across
// GGST, GBVSR, UNI2, MBTL, BBCF, DBFZ), predicting each set before it happened:
//   old Glicko-2 implementation  → 71.4% correct, log-loss 0.588
//   this model                    → 75.0% correct, log-loss 0.504
import { minimize } from './lbfgs';

export const RATING_PARAMS = {
  version: 'bt-2026.11-tts-q-rep',
  /** A set this many days old counts half as much as one played today. */
  halfLifeDays: 600,
  /** Prior precision on log-odds strength (pulls low-sample players to average). */
  priorPrecision: 0.25,
  /** Converts log-odds to the familiar Elo/Glicko scale (400 points = 10:1). */
  scale: 400 / Math.LN10,
  base: 1500,
  /** Ranking score = rating − k × uncertainty. */
  conservativeK: 2,
  onlineWeight: 0.8,
  crossRegionWeight: 1.25,
  sizeWeightMin: 0.8,
  sizeWeightMax: 1.2,
  minWeight: 0.4,
  maxWeight: 1.8,
  /** Weeklies/monthlies: the nth set vs the same player within this many days counts 1/√n … */
  repeatWindowDays: 30,
  /** … but never less than this. */
  repeatFloor: 0.5,
};

export interface RatedSet {
  winner: string;
  loser: string;
  /** Unix seconds when the event started. */
  time: number;
  /** Weight before recency is applied. */
  weight: number;
}

/** 0.8 for ≤16 entrants rising to 1.2 for ≥512 (log scale). */
export function sizeWeight(entrants: number): number {
  const p = RATING_PARAMS;
  if (!entrants || entrants <= 0) return 1;
  const t = Math.min(1, Math.max(0, (Math.log2(Math.max(entrants, 16)) - 4) / 5));
  return p.sizeWeightMin + (p.sizeWeightMax - p.sizeWeightMin) * t;
}

export function roundWeight(roundText: string | null | undefined): number {
  const t = (roundText || '').toLowerCase();
  if (t.includes('grand final')) return 1.15;
  if (t.includes('winners final') || t.includes('losers final')) return 1.1;
  if (t.includes('semi')) return 1.05;
  return 1;
}

export function marginWeight(a: number | null | undefined, b: number | null | undefined): number {
  if (a == null || b == null || a === b) return 1;
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  if (lo === 0 && hi >= 2) return 1.05;
  if (hi - lo === 1) return 0.9;
  return 1;
}

export function setBaseWeight(opts: {
  entrants: number;
  online: boolean;
  roundText?: string | null;
  scoreA?: number | null;
  scoreB?: number | null;
  crossRegion: boolean;
}): number {
  const p = RATING_PARAMS;
  let w = sizeWeight(opts.entrants) * (opts.online ? p.onlineWeight : 1);
  w *= roundWeight(opts.roundText) * marginWeight(opts.scoreA, opts.scoreB);
  if (opts.crossRegion) w *= p.crossRegionWeight;
  return Math.min(p.maxWeight, Math.max(p.minWeight, w));
}

export interface FitResult {
  /** Strength in log-odds units, one per player index. */
  theta: Float64Array;
  /** Standard error in log-odds units. */
  se: Float64Array;
  /** 1 when the player has at least one set before the reference time. */
  seen: Uint8Array;
  iterations: number;
}

export class RatingProblem {
  readonly players: string[] = [];
  readonly index = new Map<string, number>();
  readonly winner: Int32Array;
  readonly loser: Int32Array;
  readonly time: Float64Array;
  readonly weight: Float64Array;

  constructor(sets: RatedSet[]) {
    const sorted = [...sets].sort((a, b) => a.time - b.time);
    const id = (d: string) => {
      let i = this.index.get(d);
      if (i === undefined) {
        i = this.players.length;
        this.players.push(d);
        this.index.set(d, i);
      }
      return i;
    };
    this.winner = new Int32Array(sorted.length);
    this.loser = new Int32Array(sorted.length);
    this.time = new Float64Array(sorted.length);
    this.weight = new Float64Array(sorted.length);
    sorted.forEach((s, k) => {
      this.winner[k] = id(s.winner);
      this.loser[k] = id(s.loser);
      this.time[k] = s.time;
      this.weight[k] = s.weight;
    });
  }

  get size() {
    return this.players.length;
  }

  /** Number of sets with time < t (sets are sorted by time). */
  private countBefore(t: number): number {
    let lo = 0;
    let hi = this.time.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.time[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Fits strengths using every set played before `refTime`. */
  async fit(refTime: number, warmStart?: Float64Array): Promise<FitResult> {
    const p = RATING_PARAMS;
    const n = this.players.length;
    const K = this.countBefore(refTime);
    const w = new Float64Array(K);
    const halfLifeSec = p.halfLifeDays * 86400;
    for (let k = 0; k < K; k++) w[k] = this.weight[k] * Math.pow(0.5, (refTime - this.time[k]) / halfLifeSec);
    const win = this.winner;
    const los = this.loser;
    const lam = p.priorPrecision;

    const objective = (x: Float64Array, grad: Float64Array): number => {
      let nll = 0;
      for (let i = 0; i < n; i++) {
        grad[i] = lam * x[i];
        nll += 0.5 * lam * x[i] * x[i];
      }
      for (let k = 0; k < K; k++) {
        const a = win[k];
        const b = los[k];
        const d = x[a] - x[b];
        // -log(sigmoid(d)) computed stably
        nll += w[k] * (d > 0 ? Math.log1p(Math.exp(-d)) : -d + Math.log1p(Math.exp(d)));
        const pr = 1 / (1 + Math.exp(-d));
        const c = w[k] * (1 - pr);
        grad[a] -= c;
        grad[b] += c;
      }
      return nll;
    };

    const x0 = warmStart && warmStart.length === n ? warmStart : new Float64Array(n);
    const { x, iterations } = await minimize(objective, x0, { maxIterations: 500, gradientTolerance: 1e-5 });

    const info = new Float64Array(n).fill(lam);
    const seen = new Uint8Array(n);
    for (let k = 0; k < K; k++) {
      const a = win[k];
      const b = los[k];
      const pr = 1 / (1 + Math.exp(-(x[a] - x[b])));
      const v = w[k] * pr * (1 - pr);
      info[a] += v;
      info[b] += v;
      seen[a] = 1;
      seen[b] = 1;
    }
    const se = new Float64Array(n);
    for (let i = 0; i < n; i++) se[i] = 1 / Math.sqrt(info[i]);
    return { theta: x, se, seen, iterations };
  }
}

export function toRating(theta: number): number {
  return RATING_PARAMS.base + theta * RATING_PARAMS.scale;
}

export function toRd(se: number): number {
  return se * RATING_PARAMS.scale;
}

export function rankScore(rating: number, rd: number): number {
  return rating - RATING_PARAMS.conservativeK * rd;
}

/** Probability that A beats B given display ratings. */
export function winProbability(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.exp(-(ratingA - ratingB) / RATING_PARAMS.scale));
}
