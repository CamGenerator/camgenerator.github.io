/**
 * Angle de pression d'un suiveur radial (pointe, en translation) :
 *   tan α = s'(θ) / (R0 + s(θ))
 * et R0 minimal tel que max|α| ≤ α_max (recherche par dichotomie).
 *
 * Deux méthodes de calcul de s' :
 * - « échantillons » : 720 points réguliers (pas 0,5°), différences centrées. C'est la référence de l'appli.
 * - « aux points saisis » : différences centrées sur les points eux-mêmes (pas non régulier),
 *   comme dans un tableur. Plus grossière : elle lisse les pentes raides entre deux points.
 */

import { TWO_PI } from './angles';
import type { LawPoint } from './law';

/** Angle de pression signé (rad) pour un échantillon. r = R0 + s ≤ 0 → ±π/2 (came impossible). */
export function pressureAngle(slope: number, s: number, R0: number): number {
  const r = R0 + s;
  if (r <= 0) return slope === 0 ? 0 : Math.sign(slope) * (Math.PI / 2);
  return Math.atan(slope / r);
}

/** Angles de pression (rad) pour des tableaux s et s'. */
export function pressureAngles(s: ArrayLike<number>, slopes: ArrayLike<number>, R0: number): Float64Array {
  const out = new Float64Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = pressureAngle(slopes[i], s[i], R0);
  return out;
}

/** Valeur absolue maximale et son indice (−1 si aucune valeur finie). Les NaN (loi non définie) sont ignorés. */
export function maxAbs(values: ArrayLike<number>): { value: number; index: number } {
  let value = 0;
  let index = -1;
  for (let i = 0; i < values.length; i++) {
    const a = Math.abs(values[i]);
    if (!Number.isFinite(a)) continue;
    if (index < 0 || a > value) {
      value = a;
      index = i;
    }
  }
  return { value, index };
}

/** Vrai si max|α| ≤ α_max pour ce R0. */
function satisfies(s: ArrayLike<number>, slopes: ArrayLike<number>, R0: number, alphaMax: number): boolean {
  const tanMax = Math.tan(alphaMax);
  for (let i = 0; i < s.length; i++) {
    if (!Number.isFinite(s[i]) || !Number.isFinite(slopes[i])) continue; // partie non définie
    const r = R0 + s[i];
    if (r <= 0) {
      if (slopes[i] !== 0) return false;
      continue;
    }
    if (Math.abs(slopes[i]) > tanMax * r) return false;
  }
  return true;
}

/**
 * Plus petit R0 tel que max|α| ≤ α_max, par dichotomie.
 * Tolérance relative (10⁻⁹ × R0) : marche de la came de montre à la came industrielle.
 * Borne basse : max(0, −min(s)), pour que R0 + s reste positif.
 */
export function minBaseRadius(s: ArrayLike<number>, slopes: ArrayLike<number>, alphaMax: number): number {
  let sMin = Infinity;
  let scale = 0;
  for (let i = 0; i < s.length; i++) {
    if (!Number.isFinite(s[i]) || !Number.isFinite(slopes[i])) continue;
    sMin = Math.min(sMin, s[i]);
    scale = Math.max(scale, Math.abs(s[i]), Math.abs(slopes[i]));
  }
  if (!Number.isFinite(sMin)) return 0; // rien de défini
  // R0 ≥ 0, et R0 + s > 0 partout.
  let lo = Math.max(0, -sMin);
  if (satisfies(s, slopes, lo, alphaMax)) return lo;
  let hi = lo + Math.max(scale, Number.MIN_VALUE);
  let guard = 0;
  while (!satisfies(s, slopes, hi, alphaMax) && guard++ < 200) hi = lo + (hi - lo) * 2;
  for (let k = 0; k < 200; k++) {
    if (hi - lo <= 1e-9 * Math.max(Math.abs(hi), scale)) break;
    const mid = (lo + hi) / 2;
    if (satisfies(s, slopes, mid, alphaMax)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Pente s' (mm/rad) en chaque point saisi, par différences centrées sur les voisins (périodique). */
export function slopesAtPoints(points: readonly LawPoint[]): Float64Array {
  const n = points.length;
  const out = new Float64Array(n);
  if (n < 2) return out;
  for (let i = 0; i < n; i++) {
    const prev = i === 0 ? points[n - 1] : points[i - 1];
    const next = i === n - 1 ? points[0] : points[i + 1];
    const tPrev = i === 0 ? prev.theta - TWO_PI : prev.theta;
    const tNext = i === n - 1 ? next.theta + TWO_PI : next.theta;
    out[i] = (next.s - prev.s) / (tNext - tPrev);
  }
  return out;
}
