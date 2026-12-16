/**
 * Opérations d'édition sur la liste de points (fonctions pures : elles renvoient
 * une nouvelle liste). Elles garantissent que s(θ) reste une fonction :
 * θ strictement croissant, écart minimal MIN_THETA_GAP, θ ∈ [0, 2π[.
 */

import { TWO_PI, wrapAngle } from './angles';
import { MIN_THETA_GAP, evaluateLinear, type LawPoint } from './law';

/** Distance angulaire (rad) entre deux θ, en tenant compte de la périodicité. */
function periodicDistance(a: number, b: number): number {
  const d = Math.abs(wrapAngle(a) - wrapAngle(b));
  return Math.min(d, TWO_PI - d);
}

/** Vrai si un point existe déjà à moins de MIN_THETA_GAP de θ (en ignorant l'indice `except`). */
export function hasPointNear(points: readonly LawPoint[], theta: number, except = -1): boolean {
  return points.some((p, i) => i !== except && periodicDistance(p.theta, theta) < MIN_THETA_GAP);
}

/**
 * Ajoute un point (θ, s). Renvoie la nouvelle liste et l'indice du point,
 * ou null si un point existe déjà à cet angle.
 */
export function addPoint(
  points: readonly LawPoint[],
  theta: number,
  s: number,
): { points: LawPoint[]; index: number } | null {
  if (!Number.isFinite(theta) || !Number.isFinite(s)) return null;
  const t = wrapAngle(theta);
  if (hasPointNear(points, t)) return null;
  const next = [...points, { theta: t, s }].sort((a, b) => a.theta - b.theta);
  return { points: next, index: next.findIndex((p) => p.theta === t && p.s === s) };
}

/** Supprime le point d'indice `index`. */
export function removePoint(points: readonly LawPoint[], index: number): LawPoint[] {
  return points.filter((_, i) => i !== index);
}

/** Bornes autorisées pour θ du point `index` lors d'un glissement (sans croiser ses voisins ni 0°/360°). */
export function thetaLimits(points: readonly LawPoint[], index: number): { min: number; max: number } {
  const n = points.length;
  const min = index > 0 ? points[index - 1].theta + MIN_THETA_GAP : 0;
  const max = index < n - 1 ? points[index + 1].theta - MIN_THETA_GAP : TWO_PI - MIN_THETA_GAP;
  return { min, max: Math.max(min, max) };
}

/**
 * Déplace le point `index` en (θ, s) lors d'un glissement : θ est bloqué entre
 * ses voisins, donc l'ordre ne change jamais et s reste une fonction.
 */
export function movePoint(points: readonly LawPoint[], index: number, theta: number, s: number): LawPoint[] {
  if (index < 0 || index >= points.length || !Number.isFinite(theta) || !Number.isFinite(s)) {
    return [...points];
  }
  const { min, max } = thetaLimits(points, index);
  const t = Math.min(max, Math.max(min, theta));
  return points.map((p, i) => (i === index ? { theta: t, s } : p));
}

/**
 * Remplace le point `index` par (θ, s) saisi au clavier : le point peut changer
 * de place dans la liste. Renvoie null si un autre point existe déjà à cet angle.
 */
export function setPoint(
  points: readonly LawPoint[],
  index: number,
  theta: number,
  s: number,
): { points: LawPoint[]; index: number } | null {
  if (!Number.isFinite(theta) || !Number.isFinite(s)) return null;
  const t = wrapAngle(theta);
  if (hasPointNear(points, t, index)) return null;
  const next = points.map((p, i) => (i === index ? { theta: t, s } : p)).sort((a, b) => a.theta - b.theta);
  return { points: next, index: next.findIndex((p) => p.theta === t && p.s === s) };
}

/**
 * Propose un nouveau point au milieu du plus grand intervalle (fermeture comprise),
 * sur la loi actuelle. Sans point : θ = 0, s = 0.
 */
export function pointInLargestGap(points: readonly LawPoint[]): LawPoint {
  const n = points.length;
  if (n === 0) return { theta: 0, s: 0 };
  let best = -1;
  let bestMid = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i].theta;
    const b = i === n - 1 ? points[0].theta + TWO_PI : points[i + 1].theta;
    if (b - a > best) {
      best = b - a;
      bestMid = (a + b) / 2;
    }
  }
  const theta = wrapAngle(bestMid);
  return { theta, s: evaluateLinear(points, theta) };
}
