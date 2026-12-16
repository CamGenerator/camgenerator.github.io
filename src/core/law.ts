/**
 * Loi de déplacement s(θ) définie par des points, interpolée linéairement.
 *
 * Convention : les points sont triés par θ croissant, θ ∈ [0, 2π[ (radians), s en mm.
 * La loi est périodique : le dernier point est relié au premier (fermeture
 * automatique), via le « segment de fermeture » qui traverse 360° = 0°.
 */

import { TWO_PI, degToRad, wrapAngle } from './angles';

/** Point de la loi : θ en radians dans [0, 2π[, s en mm. */
export interface LawPoint {
  readonly theta: number;
  readonly s: number;
}

/** Écart minimal en θ entre deux points voisins : 0,01° (θ est sans dimension, donc absolu). */
export const MIN_THETA_GAP = degToRad(0.01);

/** Copie triée des points, θ ramené dans [0, 2π[. */
export function sortPoints(points: readonly LawPoint[]): LawPoint[] {
  return points
    .map((p) => ({ theta: wrapAngle(p.theta), s: p.s }))
    .sort((a, b) => a.theta - b.theta);
}

/**
 * Indice du segment qui contient θ. Le segment i va du point i au point i+1 ;
 * le segment n−1 est le segment de fermeture (du dernier point au premier + 2π).
 * Renvoie −1 s'il y a moins de 2 points.
 */
export function segmentIndexAt(points: readonly LawPoint[], theta: number): number {
  const n = points.length;
  if (n < 2) return -1;
  const t = wrapAngle(theta);
  if (t < points[0].theta || t >= points[n - 1].theta) return n - 1;
  // Recherche dichotomique du dernier point tel que θ_i ≤ t.
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].theta <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Bornes [θa, θb] d'un segment, avec θb > θa (θb peut dépasser 2π pour la fermeture). */
export function segmentBounds(
  points: readonly LawPoint[],
  index: number,
): { thetaA: number; thetaB: number; sA: number; sB: number } {
  const n = points.length;
  const a = points[index];
  const b = points[(index + 1) % n];
  const thetaB = index === n - 1 ? b.theta + TWO_PI : b.theta;
  return { thetaA: a.theta, thetaB, sA: a.s, sB: b.s };
}

/** Évalue s(θ) par interpolation linéaire périodique. Aucun point → 0 ; un point → constante. */
export function evaluateLinear(points: readonly LawPoint[], theta: number): number {
  const n = points.length;
  if (n === 0) return 0;
  if (n === 1) return points[0].s;
  const i = segmentIndexAt(points, theta);
  const { thetaA, thetaB, sA, sB } = segmentBounds(points, i);
  let t = wrapAngle(theta);
  if (t < thetaA) t += TWO_PI; // segment de fermeture, partie après 0°
  const span = thetaB - thetaA;
  if (span <= 0) return sA;
  const u = (t - thetaA) / span;
  return sA + u * (sB - sA);
}

/** Nombre d'échantillons par défaut : 720 (pas de 0,5°). */
export const DEFAULT_SAMPLES = 720;

/** Échantillonne s(θ) sur n points régulièrement espacés : θ_k = 2πk/n. */
export function sampleLaw(points: readonly LawPoint[], n: number = DEFAULT_SAMPLES): Float64Array {
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) out[k] = evaluateLinear(points, (TWO_PI * k) / n);
  return out;
}

/** Course : s_max − s_min (0 sans point). */
export function strokeOf(points: readonly LawPoint[]): number {
  if (points.length === 0) return 0;
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p.s < min) min = p.s;
    if (p.s > max) max = p.s;
  }
  return max - min;
}

/** s minimal et maximal des points (0 et 0 sans point). Pour une loi linéaire, les extrêmes sont aux points. */
export function sRange(points: readonly LawPoint[]): { min: number; max: number } {
  if (points.length === 0) return { min: 0, max: 0 };
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p.s < min) min = p.s;
    if (p.s > max) max = p.s;
  }
  return { min, max };
}
