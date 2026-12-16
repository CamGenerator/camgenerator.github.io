/**
 * Pentes aux nœuds pour l'interpolation par points imposés (cubique d'Hermite sur chaque intervalle).
 *
 *   - spline cubique (C2) : pentes solutions d'un système tridiagonal ; extrémités « naturelles »
 *     (s'' = 0) pour une chaîne ouverte, conditions périodiques pour une boucle de 360° ;
 *   - PCHIP (Fritsch–Carlson, comme pchip de Matlab / SciPy) : monotone, sans dépassement
 *     entre les points (pente nulle aux extrema locaux).
 *
 * Chaîne ouverte : x[0..m], y[0..m] (m + 1 points). Boucle : x[0..m−1], y[0..m−1] et la période P.
 * La courbe passe exactement par les points ; seules les pentes sont calculées ici.
 */

/** Résout un système tridiagonal (a : sous-diagonale, b : diagonale, c : sur-diagonale). */
function solveTridiagonal(a: number[], b: number[], c: number[], d: number[]): number[] {
  const n = b.length;
  const cp = new Array<number>(n).fill(0);
  const dp = new Array<number>(n).fill(0);
  cp[0] = c[0] / b[0];
  dp[0] = d[0] / b[0];
  for (let i = 1; i < n; i++) {
    const den = b[i] - a[i] * cp[i - 1];
    cp[i] = c[i] / den;
    dp[i] = (d[i] - a[i] * dp[i - 1]) / den;
  }
  const x = new Array<number>(n).fill(0);
  x[n - 1] = dp[n - 1];
  for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp[i] * x[i + 1];
  return x;
}

/** Système tridiagonal cyclique (coins a[0] et c[n−1]), par Sherman–Morrison. */
function solveCyclic(a: number[], b: number[], c: number[], d: number[]): number[] {
  const n = b.length;
  if (n === 1) return [d[0] / (b[0] + a[0] + c[0])];
  if (n === 2) {
    // Système 2×2 plein.
    const m00 = b[0];
    const m01 = c[0] + a[0];
    const m10 = a[1] + c[1];
    const m11 = b[1];
    const det = m00 * m11 - m01 * m10;
    return [(d[0] * m11 - m01 * d[1]) / det, (m00 * d[1] - m10 * d[0]) / det];
  }
  const alpha = c[n - 1];
  const beta = a[0];
  const gamma = -b[0];
  const bb = [...b];
  bb[0] = b[0] - gamma;
  bb[n - 1] = b[n - 1] - (alpha * beta) / gamma;
  const aa = [...a];
  const cc = [...c];
  aa[0] = 0;
  cc[n - 1] = 0;
  const x = solveTridiagonal(aa, bb, cc, d);
  const u = new Array<number>(n).fill(0);
  u[0] = gamma;
  u[n - 1] = alpha;
  const z = solveTridiagonal(aa, bb, cc, u);
  const fact = (x[0] + (beta * x[n - 1]) / gamma) / (1 + z[0] + (beta * z[n - 1]) / gamma);
  return x.map((xi, i) => xi - fact * z[i]);
}

/** Pentes de la spline cubique C2 (naturelle si ouverte, périodique si `period` est donné). */
export function cubicSlopes(x: readonly number[], y: readonly number[], period?: number): number[] {
  if (period !== undefined) {
    const m = x.length;
    if (m === 1) return [0];
    const h = (i: number) => (i === m - 1 ? x[0] + period - x[m - 1] : x[i + 1] - x[i]);
    const delta = (i: number) => ((i === m - 1 ? y[0] : y[i + 1]) - y[i]) / h(i);
    const a: number[] = [];
    const b: number[] = [];
    const c: number[] = [];
    const d: number[] = [];
    for (let i = 0; i < m; i++) {
      const im = (i - 1 + m) % m;
      const hl = h(im);
      const hr = h(i);
      a.push(hr);
      b.push(2 * (hl + hr));
      c.push(hl);
      d.push(3 * (hr * delta(im) + hl * delta(i)));
    }
    return solveCyclic(a, b, c, d);
  }
  const n = x.length;
  if (n < 2) return n === 1 ? [0] : [];
  if (n === 2) {
    const s = (y[1] - y[0]) / (x[1] - x[0]);
    return [s, s];
  }
  const h = (i: number) => x[i + 1] - x[i];
  const delta = (i: number) => (y[i + 1] - y[i]) / h(i);
  const a: number[] = [0];
  const b: number[] = [2];
  const c: number[] = [1];
  const d: number[] = [3 * delta(0)];
  for (let i = 1; i < n - 1; i++) {
    a.push(h(i));
    b.push(2 * (h(i - 1) + h(i)));
    c.push(h(i - 1));
    d.push(3 * (h(i) * delta(i - 1) + h(i - 1) * delta(i)));
  }
  a.push(1);
  b.push(2);
  c.push(0);
  d.push(3 * delta(n - 2));
  return solveTridiagonal(a, b, c, d);
}

/** Pente intérieure de Fritsch–Carlson (moyenne harmonique pondérée, 0 aux extrema). */
function pchipInner(hl: number, hr: number, dl: number, dr: number): number {
  if (dl === 0 || dr === 0 || Math.sign(dl) !== Math.sign(dr)) return 0;
  const w1 = 2 * hr + hl;
  const w2 = hr + 2 * hl;
  return (w1 + w2) / (w1 / dl + w2 / dr);
}

/** Pente d'extrémité (formule à trois points, rendue monotone), comme SciPy. */
function pchipEnd(h0: number, h1: number, d0: number, d1: number): number {
  let m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
  if (Math.sign(m) !== Math.sign(d0)) m = 0;
  else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(m) > Math.abs(3 * d0)) m = 3 * d0;
  return m;
}

/** Pentes PCHIP (ouverte ou périodique). */
export function pchipSlopes(x: readonly number[], y: readonly number[], period?: number): number[] {
  if (period !== undefined) {
    const m = x.length;
    if (m === 1) return [0];
    const h = (i: number) => (i === m - 1 ? x[0] + period - x[m - 1] : x[i + 1] - x[i]);
    const delta = (i: number) => ((i === m - 1 ? y[0] : y[i + 1]) - y[i]) / h(i);
    const out: number[] = [];
    for (let i = 0; i < m; i++) {
      const im = (i - 1 + m) % m;
      out.push(pchipInner(h(im), h(i), delta(im), delta(i)));
    }
    return out;
  }
  const n = x.length;
  if (n < 2) return n === 1 ? [0] : [];
  const h = (i: number) => x[i + 1] - x[i];
  const delta = (i: number) => (y[i + 1] - y[i]) / h(i);
  if (n === 2) return [delta(0), delta(0)];
  const out: number[] = [pchipEnd(h(0), h(1), delta(0), delta(1))];
  for (let i = 1; i < n - 1; i++) out.push(pchipInner(h(i - 1), h(i), delta(i - 1), delta(i)));
  out.push(pchipEnd(h(n - 2), h(n - 3), delta(n - 2), delta(n - 3)));
  return out;
}

/** Cubique d'Hermite entre (x0, y0, pente m0) et (x1, y1, pente m1), évaluée en x. */
export function hermite(x0: number, y0: number, m0: number, x1: number, y1: number, m1: number, x: number): number {
  const L = x1 - x0;
  if (!(L > 0)) return y0;
  const u = (x - x0) / L;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * L * m0 + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * L * m1;
}
