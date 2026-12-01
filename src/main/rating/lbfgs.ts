// src/main/rating/lbfgs.ts
// Minimal limited-memory BFGS with Armijo backtracking. Enough for smooth,
// convex objectives like the rating model's regularised log-likelihood.

export type Objective = (x: Float64Array, grad: Float64Array) => number;

export interface LbfgsOptions {
  memory?: number;
  maxIterations?: number;
  gradientTolerance?: number;
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Minimises f starting at x0. Async so long fits periodically hand control
 * back to the event loop (keeps the app responsive during rebuilds).
 */
export async function minimize(f: Objective, x0: Float64Array, opts: LbfgsOptions = {}): Promise<{ x: Float64Array; value: number; iterations: number }> {
  const m = opts.memory ?? 8;
  const maxIter = opts.maxIterations ?? 400;
  const gtol = opts.gradientTolerance ?? 1e-6;
  const n = x0.length;

  let x = Float64Array.from(x0);
  let g = new Float64Array(n);
  let fx = f(x, g);

  const S: Float64Array[] = [];
  const Y: Float64Array[] = [];
  const R: number[] = [];
  const alpha = new Array<number>(m).fill(0);
  const d = new Float64Array(n);
  const xn = new Float64Array(n);
  let gn = new Float64Array(n);

  let iter = 0;
  let lastYield = Date.now();
  for (; iter < maxIter; iter++) {
    if (Date.now() - lastYield > 30) {
      await yieldToEventLoop();
      lastYield = Date.now();
    }
    let gmax = 0;
    for (let i = 0; i < n; i++) gmax = Math.max(gmax, Math.abs(g[i]));
    if (gmax < gtol) break;

    // Two-loop recursion: d = -H·g
    d.set(g);
    for (let k = S.length - 1; k >= 0; k--) {
      alpha[k] = R[k] * dot(S[k], d);
      const y = Y[k];
      for (let i = 0; i < n; i++) d[i] -= alpha[k] * y[i];
    }
    if (S.length) {
      const last = S.length - 1;
      const gamma = dot(S[last], Y[last]) / dot(Y[last], Y[last]);
      for (let i = 0; i < n; i++) d[i] *= gamma;
    } else {
      const gn2 = Math.sqrt(dot(g, g)) || 1;
      for (let i = 0; i < n; i++) d[i] /= gn2;
    }
    for (let k = 0; k < S.length; k++) {
      const beta = R[k] * dot(Y[k], d);
      const s = S[k];
      for (let i = 0; i < n; i++) d[i] += s[i] * (alpha[k] - beta);
    }
    for (let i = 0; i < n; i++) d[i] = -d[i];

    let gd = dot(g, d);
    if (gd >= 0) {
      // Not a descent direction: restart from steepest descent.
      S.length = 0;
      Y.length = 0;
      R.length = 0;
      for (let i = 0; i < n; i++) d[i] = -g[i];
      gd = dot(g, d);
    }

    let step = 1;
    let fnew = 0;
    let accepted = false;
    for (let ls = 0; ls < 40; ls++) {
      for (let i = 0; i < n; i++) xn[i] = x[i] + step * d[i];
      fnew = f(xn, gn);
      if (fnew <= fx + 1e-4 * step * gd) {
        accepted = true;
        break;
      }
      step *= 0.5;
    }
    if (!accepted) break;

    const s = new Float64Array(n);
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      s[i] = xn[i] - x[i];
      y[i] = gn[i] - g[i];
    }
    const sy = dot(s, y);
    if (sy > 1e-12) {
      if (S.length === m) {
        S.shift();
        Y.shift();
        R.shift();
      }
      S.push(s);
      Y.push(y);
      R.push(1 / sy);
    }

    const improvement = Math.abs(fx - fnew) / Math.max(1, Math.abs(fnew));
    x = Float64Array.from(xn);
    const tmp = g;
    g = gn;
    gn = tmp;
    fx = fnew;
    if (improvement < 1e-12) break;
  }
  return { x, value: fx, iterations: iter };
}
