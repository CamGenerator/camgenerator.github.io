/**
 * Cinématique du suiveur (V4) : vitesse, accélération et à-coup pour une vitesse de rotation donnée,
 * et repérage des chocs aux discontinuités de la loi.
 *
 * Avec ω = 2π·N/60 (rad/s, N en tr/min) : v = ω·s′, a = ω²·s″, j = ω³·s‴ (mm/s, mm/s², mm/s³).
 * Une discontinuité de s donne une vitesse infinie (choc dur), une discontinuité de s′ une
 * accélération infinie (choc), une discontinuité de s″ un à-coup infini (choc « doux »).
 */

import { TWO_PI } from './angles';
import type { Derivatives } from './derivatives';
import { corners, edgeEnds, effectiveKind, evalEdge, jumps, type Sketch } from './sketch';

export type ShockKind = 'jump' | 'velocity' | 'accel';

export interface Shock {
  /** Angle de came (rad) */
  theta: number;
  /** jump : s saute ; velocity : s′ saute ; accel : s″ saute */
  kind: ShockKind;
  /** Valeur juste avant et juste après : s (mm), s′ (mm/rad) ou s″ (mm/rad²) selon le type */
  before: number;
  after: number;
}

export interface Extremum {
  /** Valeur signée de plus grande valeur absolue (0 si rien de défini) */
  value: number;
  theta: number;
}

export interface Kinematics {
  /** Vitesse angulaire (rad/s) et durée d'un tour (s) */
  omega: number;
  period: number;
  /** Échantillons réguliers θ_k = 2πk/n ; NaN si non défini ou infini (près d'un choc) */
  s: Float64Array;
  v: Float64Array;
  a: Float64Array;
  j: Float64Array;
  maxV: Extremum;
  maxA: Extremum;
  maxJ: Extremum;
  shocks: Shock[];
}

/** Vitesse angulaire (rad/s) pour N tr/min. */
export function rpmToOmega(rpm: number): number {
  return (TWO_PI * rpm) / 60;
}

/** s″ d'un côté d'un nœud, par différences finies extrapolées (ordre 2) sur le segment i. */
function oneSidedSecond(sk: Sketch, i: number, side: 'start' | 'end'): number {
  const e = edgeEnds(sk, i);
  const L = e.tb - e.ta;
  const h = Math.min(1e-3, L / 10);
  const f = (k: number) => (side === 'start' ? evalEdge(sk, i, e.ta + k * h) : evalEdge(sk, i, e.tb - k * h));
  // s″ estimé en 2h et en 4h, puis extrapolé linéairement jusqu'au nœud.
  const d2At2 = (f(1) - 2 * f(2) + f(3)) / (h * h);
  const d2At4 = (f(3) - 2 * f(4) + f(5)) / (h * h);
  return 2 * d2At2 - d2At4;
}

/**
 * Chocs de la loi, triés par θ : sauts de s, angles vifs (saut de s′), sauts de s″ aux nœuds.
 * `stroke` (course, mm) fixe la tolérance relative du saut de s″ : 10⁻³ × course (en mm/rad²).
 */
export function lawShocks(sk: Sketch, stroke: number): Shock[] {
  const out: Shock[] = [];
  const n = sk.nodes.length;
  if (n < 1) return out;
  for (const jp of jumps(sk)) out.push({ theta: jp.theta, kind: 'jump', before: jp.from, after: jp.to });
  const cornerSet = new Set<number>();
  for (const c of corners(sk)) {
    cornerSet.add(c.index);
    out.push({ theta: c.theta, kind: 'velocity', before: c.before, after: c.after });
  }
  const tol = 1e-3 * Math.max(stroke, 1e-12);
  sk.nodes.forEach((nd, i) => {
    if (nd.s2 !== undefined || cornerSet.has(i)) return;
    const prev = (i - 1 + n) % n;
    if (effectiveKind(sk, prev) === 'gap' || effectiveKind(sk, i) === 'gap') return;
    const before = oneSidedSecond(sk, prev, 'end');
    const after = oneSidedSecond(sk, i, 'start');
    if (!Number.isFinite(before) || !Number.isFinite(after)) return;
    if (Math.abs(after - before) > tol) out.push({ theta: nd.theta, kind: 'accel', before, after });
  });
  return out.sort((p, q) => p.theta - q.theta);
}

function extremum(x: Float64Array): Extremum {
  let best = 0;
  let idx = -1;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (Number.isFinite(v) && Math.abs(v) > Math.abs(best)) {
      best = v;
      idx = i;
    }
  }
  return { value: best, theta: idx >= 0 ? (TWO_PI * idx) / x.length : 0 };
}

/**
 * Vitesse, accélération et à-coup échantillonnés pour N tr/min.
 * `derivs` : dérivées de la loi (mm/rad…), déjà non définies autour des sauts de s.
 * Autour d'un angle vif, a et j sont infinis : marqués NaN (± 1,5 et 2,5 pas) ; autour d'un saut de s″, j aussi.
 * Les valeurs au niveau du bruit des différences finies sont mises à zéro (loi par segments droits : a = 0).
 */
export function kinematics(samples: Float64Array, derivs: Derivatives, shocks: readonly Shock[], rpm: number): Kinematics {
  const n = samples.length;
  const omega = rpmToOmega(rpm);
  const v = new Float64Array(n);
  const a = new Float64Array(n);
  const j = new Float64Array(n);
  const h = TWO_PI / n;
  // Bruit des différences finies (arrondis flottants) : en dessous de 10⁻¹⁰ × taille / hᵏ, la valeur est nulle.
  let size = 0;
  for (let i = 0; i < n; i++) if (Number.isFinite(samples[i])) size = Math.max(size, Math.abs(samples[i]));
  const floor1 = (1e-10 * size) / h;
  const floor2 = floor1 / h;
  const floor3 = floor2 / h;
  const clean = (x: number, fl: number) => (Math.abs(x) < fl ? 0 : x);
  for (let i = 0; i < n; i++) {
    v[i] = omega * clean(derivs.d1[i], floor1);
    a[i] = omega * omega * clean(derivs.d2[i], floor2);
    j[i] = omega * omega * omega * clean(derivs.d3[i], floor3);
  }
  const mask = (arr: Float64Array, theta: number, width: number) => {
    const k0 = Math.round(theta / h);
    const span = Math.ceil(width) + 1;
    for (let k = k0 - span; k <= k0 + span; k++) {
      let d = Math.abs(k * h - theta);
      d = Math.min(d, TWO_PI - d);
      if (d < width * h) arr[((k % n) + n) % n] = NaN;
    }
  };
  for (const sh of shocks) {
    if (sh.kind === 'jump') {
      mask(v, sh.theta, 2.5);
      mask(a, sh.theta, 2.5);
      mask(j, sh.theta, 2.5);
    } else if (sh.kind === 'velocity') {
      mask(a, sh.theta, 1.5);
      mask(j, sh.theta, 2.5);
    } else {
      mask(j, sh.theta, 2.5);
    }
  }
  return {
    omega,
    period: omega > 0 ? TWO_PI / omega : Infinity,
    s: samples,
    v,
    a,
    j,
    maxV: extremum(v),
    maxA: extremum(a),
    maxJ: extremum(j),
    shocks: [...shocks],
  };
}

/** Valeur échantillonnée interpolée linéairement en θ (NaN si un des deux voisins est NaN). */
export function sampleAt(x: Float64Array, theta: number): number {
  const n = x.length;
  if (n === 0) return NaN;
  const u = ((((theta / TWO_PI) % 1) + 1) % 1) * n;
  const k = Math.floor(u);
  const f = u - k;
  const p = x[k % n];
  const q = x[(k + 1) % n];
  return p + (q - p) * f;
}
