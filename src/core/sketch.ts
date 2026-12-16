/**
 * Croquis de la loi s(θ) : une suite de nœuds triés par θ, reliés par des segments typés.
 *
 *   nœuds  : N0, N1, …, N(n−1), θ ∈ [0, 2π[ strictement croissants
 *   segment i : de Ni à N(i+1) ; le dernier (i = n−1) est le segment de fermeture,
 *               de N(n−1) à N0 + 2π (il traverse 360° = 0°).
 *
 * Types de segment :
 *   - gap    : non défini (la came y reste le cercle de base, en pointillés) ;
 *              avec `autoClose`, le segment de fermeture vide devient une ligne automatique ;
 *   - line   : droite ;
 *   - dwell  : palier (s constant, les deux nœuds ont le même s) ;
 *   - arc    : arc de cercle dans le repère (X = k·θ, Y = s), k en mm/rad, fixé à la création
 *              pour que l'arc soit un vrai cercle à l'écran à ce moment-là ; défini par sa
 *              « flèche » relative (bulge = tan(φ/4), φ angle au centre, convention DXF) ;
 *   - spline : courbe de Bézier cubique ; poignées relatives à leur nœud (dt en rad, ds en mm) ;
 *   - law    : loi standard (harmonique, cycloïdale, 3-4-5, 4-5-6-7) entre les deux nœuds ;
 *   - smooth : interpolation lissée des points imposés (spline cubique C2 ou PCHIP) ; les pentes
 *              aux nœuds (m1, m2) sont recalculées à chaque correction ;
 *   - expr   : morceau de fonction s(θ) tapé par l'utilisateur (math.js) ; il impose ses valeurs
 *              aux deux nœuds.
 *
 * Saut (chute brutale) : un nœud peut porter deux valeurs, `s` juste avant θ et `s2` juste après.
 *
 * Contrainte essentielle : s doit rester une fonction de θ. Toutes les opérations
 * corrigent les poignées et les flèches pour qu'aucun segment ne revienne en arrière en θ.
 *
 * Toutes les fonctions sont pures : elles renvoient un nouveau croquis.
 */

import { TWO_PI, degToRad, wrapAngle } from './angles';
import { exprAt } from './expr';
import { cubicSlopes, hermite, pchipSlopes } from './interp';
import { MIN_THETA_GAP, type LawPoint } from './law';
import { lawDerivs, lawValue, type LawKind } from './laws';

export interface SNode {
  readonly theta: number;
  /** s juste avant θ (fin du segment qui arrive) */
  readonly s: number;
  /** Continuité C1 (tangente) imposée à ce nœud */
  readonly c1?: boolean;
  /** s juste après θ, s'il y a un saut (début du segment qui part) */
  readonly s2?: number;
}

/** Valeur juste après le nœud (début du segment qui en part). */
export function rightValue(nd: SNode): number {
  return nd.s2 ?? nd.s;
}

export type SmoothMethod = 'cubic' | 'pchip';

export interface Handle {
  /** Décalage en θ (rad) par rapport au nœud */
  readonly dt: number;
  /** Décalage en s (mm) par rapport au nœud */
  readonly ds: number;
}

export type EdgeKind = 'gap' | 'line' | 'dwell' | 'arc' | 'spline' | 'law' | 'smooth' | 'expr';

export type Edge =
  | { readonly kind: 'gap' }
  | { readonly kind: 'line' }
  | { readonly kind: 'dwell' }
  | { readonly kind: 'arc'; readonly bulge: number; readonly k: number }
  | { readonly kind: 'spline'; readonly h1: Handle; readonly h2: Handle }
  /** Loi standard ; u0, u1 (0 et 1 par défaut) : partie de la loi gardée après une découpe */
  | { readonly kind: 'law'; readonly law: LawKind; readonly u0?: number; readonly u1?: number }
  | { readonly kind: 'smooth'; readonly method: SmoothMethod; readonly m1: number; readonly m2: number }
  | { readonly kind: 'expr'; readonly expr: string; readonly deg: boolean; /** mm par unité de l'expression (unité du projet à la saisie ; 1 si absent) */ readonly scale?: number };

export interface Sketch {
  readonly nodes: readonly SNode[];
  readonly edges: readonly Edge[];
  /** Le segment de fermeture vide est remplacé par une ligne (fermeture automatique) */
  readonly autoClose: boolean;
}

export const GAP: Edge = { kind: 'gap' };
export const LINE: Edge = { kind: 'line' };
export const DWELL: Edge = { kind: 'dwell' };

/** Marge angulaire contre les tangentes verticales (arcs) : 1°. */
const ARC_MARGIN = degToRad(1);
/** Facteur de sécurité pour les poignées de spline (reste strictement monotone). */
const SPLINE_SAFETY = 0.999;

export function emptySketch(autoClose = true): Sketch {
  return { nodes: [], edges: [], autoClose };
}

/**
 * Croquis « polyligne » à partir de points (V1) : lignes entre points, fermeture automatique.
 * Deux points au même θ donnent un saut : le premier est la valeur avant, le dernier la valeur après.
 */
export function sketchFromPoints(points: readonly LawPoint[], autoClose = true): Sketch {
  const sorted = points
    .map((p, order) => ({ theta: wrapAngle(p.theta), s: p.s, order }))
    .sort((a, b) => a.theta - b.theta || a.order - b.order);
  const nodes: SNode[] = [];
  for (const p of sorted) {
    const last = nodes[nodes.length - 1];
    if (last && p.theta - last.theta < MIN_THETA_GAP / 2) {
      nodes[nodes.length - 1] = p.s !== last.s ? { theta: last.theta, s: last.s, s2: p.s } : last;
      continue;
    }
    nodes.push({ theta: p.theta, s: p.s });
  }
  const edges = nodes.map((_, i) => (i === nodes.length - 1 ? GAP : LINE));
  return fixSketch({ nodes, edges, autoClose });
}

// ---------------------------------------------------------------------------
// Accès de base
// ---------------------------------------------------------------------------

export interface EdgeEnds {
  ta: number;
  sa: number;
  /** θ de fin, > ta (dépasse 2π pour le segment de fermeture) */
  tb: number;
  sb: number;
}

export function edgeEnds(sk: Sketch, i: number): EdgeEnds {
  const n = sk.nodes.length;
  const a = sk.nodes[i];
  const b = sk.nodes[(i + 1) % n];
  return { ta: a.theta, sa: rightValue(a), tb: i === n - 1 ? b.theta + TWO_PI : b.theta, sb: b.s };
}

/** Vrai si le segment i est la ligne de fermeture automatique. */
export function isAuto(sk: Sketch, i: number): boolean {
  return sk.autoClose && i === sk.nodes.length - 1 && sk.edges[i]?.kind === 'gap';
}

/** Type effectif (la fermeture automatique se comporte comme une ligne). */
export function effectiveKind(sk: Sketch, i: number): EdgeKind {
  return isAuto(sk, i) ? 'line' : sk.edges[i].kind;
}

/** Indice du segment qui contient θ (−1 sans nœud). */
export function edgeIndexAt(sk: Sketch, theta: number): number {
  const nodes = sk.nodes;
  const n = nodes.length;
  if (n === 0) return -1;
  if (n === 1) return 0;
  const t = wrapAngle(theta);
  if (t < nodes[0].theta || t >= nodes[n - 1].theta) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid].theta <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Ramène θ dans l'intervalle déplié [ta, tb] du segment. */
function unwrapInto(theta: number, ta: number): number {
  let t = wrapAngle(theta);
  if (t < ta) t += TWO_PI;
  return t;
}

/** Indice d'un nœud à moins de MIN_THETA_GAP de θ (périodique), ou −1. */
export function nodeNear(sk: Sketch, theta: number, except = -1): number {
  const t = wrapAngle(theta);
  for (let i = 0; i < sk.nodes.length; i++) {
    if (i === except) continue;
    const d = Math.abs(sk.nodes[i].theta - t);
    if (Math.min(d, TWO_PI - d) < MIN_THETA_GAP) return i;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// Arc de cercle
// ---------------------------------------------------------------------------

export interface ArcGeometry {
  cx: number;
  cy: number;
  r: number;
  /** milieu de l'arc (repère normalisé X = k·θ) */
  mx: number;
  my: number;
  /** l'arc est sur la moitié haute du cercle */
  upper: boolean;
  /** angle de la corde (rad) */
  gamma: number;
}

/** Géométrie de l'arc (null si la flèche est nulle : c'est une droite). */
export function arcGeometry(e: EdgeEnds, bulge: number, k: number): ArcGeometry | null {
  const ax = e.ta * k;
  const bx = e.tb * k;
  const dx = bx - ax;
  const dy = e.sb - e.sa;
  const c = Math.hypot(dx, dy);
  const gamma = Math.atan2(dy, dx);
  if (!(c > 0) || Math.abs(bulge) < 1e-9) return null;
  const h = (bulge * c) / 2; // flèche signée (> 0 : au-dessus de la corde)
  const nx = -dy / c;
  const ny = dx / c;
  const mx = (ax + bx) / 2 + nx * h;
  const my = (e.sa + e.sb) / 2 + ny * h;
  const r = (c * c) / 4 / (2 * Math.abs(h)) + Math.abs(h) / 2;
  const sg = Math.sign(h);
  const cx = mx - sg * nx * r;
  const cy = my - sg * ny * r;
  return { cx, cy, r, mx, my, upper: my > cy, gamma };
}

/** Flèche relative maximale pour que l'arc reste une fonction de θ (pas de tangente verticale). */
export function maxBulge(e: EdgeEnds, k: number): number {
  const gamma = Math.atan2(e.sb - e.sa, (e.tb - e.ta) * k);
  const half = (Math.PI / 2 - ARC_MARGIN - Math.abs(gamma)) / 2;
  return half > 0 ? Math.tan(half) : 0;
}

function arcEval(e: EdgeEnds, bulge: number, k: number, t: number): number {
  const g = arcGeometry(e, bulge, k);
  if (!g) return e.sa + ((t - e.ta) / (e.tb - e.ta)) * (e.sb - e.sa);
  const X = t * k;
  const q = Math.sqrt(Math.max(0, g.r * g.r - (X - g.cx) * (X - g.cx)));
  return g.upper ? g.cy + q : g.cy - q;
}

/** Pente ds/dθ (mm/rad) d'un arc à son début ou à sa fin. */
function arcSlope(e: EdgeEnds, bulge: number, k: number, end: 'start' | 'end'): number {
  const gamma = Math.atan2(e.sb - e.sa, (e.tb - e.ta) * k);
  const half = 2 * Math.atan(bulge);
  const tau = end === 'start' ? gamma + half : gamma - half;
  return k * Math.tan(tau);
}

/** Flèche relative telle que l'arc passe par le point (θ, s) (projeté sur la médiatrice). */
export function bulgeThrough(e: EdgeEnds, k: number, theta: number, s: number): number {
  const ax = e.ta * k;
  const bx = e.tb * k;
  const dx = bx - ax;
  const dy = e.sb - e.sa;
  const c = Math.hypot(dx, dy);
  if (!(c > 0)) return 0;
  const h = (theta * k - (ax + bx) / 2) * (-dy / c) + (s - (e.sa + e.sb) / 2) * (dx / c);
  const b = (2 * h) / c;
  const m = maxBulge(e, k);
  return Math.max(-m, Math.min(m, b));
}

// ---------------------------------------------------------------------------
// Spline (Bézier cubique)
// ---------------------------------------------------------------------------

interface Bez {
  x0: number;
  x1: number;
  x2: number;
  x3: number;
  y0: number;
  y1: number;
  y2: number;
  y3: number;
}

function bezOf(e: EdgeEnds, h1: Handle, h2: Handle): Bez {
  return {
    x0: e.ta,
    x1: e.ta + h1.dt,
    x2: e.tb + h2.dt,
    x3: e.tb,
    y0: e.sa,
    y1: e.sa + h1.ds,
    y2: e.sb + h2.ds,
    y3: e.sb,
  };
}

function cubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/** Paramètre t tel que x(t) = θ (x monotone), par dichotomie. */
function solveT(b: Bez, theta: number): number {
  if (theta <= b.x0) return 0;
  if (theta >= b.x3) return 1;
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (cubic(b.x0, b.x1, b.x2, b.x3, mid) < theta) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-14) break;
  }
  return (lo + hi) / 2;
}

/** x(t) est-il croissant ? a = x1−x0 ≥ 0, c = x3−x2 ≥ 0, b = x2−x1 ≥ −√(ac). */
export function splineIsMonotone(L: number, h1: Handle, h2: Handle): boolean {
  const a = h1.dt;
  const c = -h2.dt;
  if (a < 0 || c < 0) return false;
  const b = L - a - c;
  return b >= -Math.sqrt(a * c) - 1e-12 * L;
}

/** θ-longueur maximale d'une poignée, l'autre ayant la θ-longueur `other`, sur un segment de longueur L. */
export function maxHandleDt(L: number, other: number): number {
  // Une poignée ne dépasse jamais 4L/3 (atteint quand l'autre vaut L/3).
  const c = Math.max(0, Math.min(other, (4 * L) / 3));
  const r = (Math.sqrt(c) + Math.sqrt(Math.max(0, 4 * L - 3 * c))) / 2;
  return r * r * SPLINE_SAFETY;
}

/** θ-longueur minimale d'une poignée : si l'autre dépasse L, celle-ci ne peut pas être nulle. */
export function minHandleDt(L: number, other: number): number {
  const c = Math.max(0, Math.min(other, (4 * L) / 3));
  if (c <= L) return 0;
  const r = (Math.sqrt(c) - Math.sqrt(Math.max(0, 4 * L - 3 * c))) / 2;
  return (r * r) / SPLINE_SAFETY;
}

/** Corrige les poignées pour que la spline reste une fonction : θ des poignées vers l'intérieur, puis réduction homothétique. */
export function clampSplineHandles(L: number, h1: Handle, h2: Handle): { h1: Handle; h2: Handle } {
  let a = h1.dt;
  let a2 = h1.ds;
  if (a < 0) {
    a = 0;
    a2 = h1.ds;
  }
  let c = -h2.dt;
  let c2 = h2.ds;
  if (c < 0) {
    c = 0;
    c2 = h2.ds;
  }
  let out1: Handle = { dt: a, ds: a2 };
  let out2: Handle = { dt: -c, ds: c2 };
  if (!splineIsMonotone(L, out1, out2)) {
    const denom = a + c - Math.sqrt(a * c);
    const f = denom > 0 ? Math.min(1, (L / denom) * SPLINE_SAFETY) : 1;
    out1 = { dt: a * f, ds: a2 * f };
    out2 = { dt: -c * f, ds: c2 * f };
  }
  return { h1: out1, h2: out2 };
}

function splineEval(e: EdgeEnds, h1: Handle, h2: Handle, t: number): number {
  const b = bezOf(e, h1, h2);
  const u = solveT(b, t);
  return cubic(b.y0, b.y1, b.y2, b.y3, u);
}

function splineSlope(e: EdgeEnds, h1: Handle, h2: Handle, end: 'start' | 'end'): number {
  const b = bezOf(e, h1, h2);
  if (end === 'start') {
    const pairs: [number, number][] = [
      [b.x1 - b.x0, b.y1 - b.y0],
      [b.x2 - b.x0, b.y2 - b.y0],
      [b.x3 - b.x0, b.y3 - b.y0],
    ];
    for (const [dx, dy] of pairs) if (dx > 1e-15) return dy / dx;
    return 0;
  }
  const pairs: [number, number][] = [
    [b.x3 - b.x2, b.y3 - b.y2],
    [b.x3 - b.x1, b.y3 - b.y1],
    [b.x3 - b.x0, b.y3 - b.y0],
  ];
  for (const [dx, dy] of pairs) if (dx > 1e-15) return dy / dx;
  return 0;
}

/** Poignées par défaut : horizontales, au tiers (départ et arrivée à vitesse nulle). */
export function defaultHandles(L: number): { h1: Handle; h2: Handle } {
  return { h1: { dt: L / 3, ds: 0 }, h2: { dt: -L / 3, ds: 0 } };
}

// ---------------------------------------------------------------------------
// Évaluation
// ---------------------------------------------------------------------------

/** s sur le segment i au θ déplié t ∈ [ta, tb] ; NaN si le segment est vide. */
export function evalEdge(sk: Sketch, i: number, t: number): number {
  const e = edgeEnds(sk, i);
  const edge = sk.edges[i];
  const kind = effectiveKind(sk, i);
  switch (kind) {
    case 'gap':
      return NaN;
    case 'line': {
      const span = e.tb - e.ta;
      return span > 0 ? e.sa + ((t - e.ta) / span) * (e.sb - e.sa) : e.sa;
    }
    case 'dwell':
      return e.sa;
    case 'arc':
      return edge.kind === 'arc' ? arcEval(e, edge.bulge, edge.k, t) : NaN;
    case 'spline':
      return edge.kind === 'spline' ? splineEval(e, edge.h1, edge.h2, t) : NaN;
    case 'law':
      return edge.kind === 'law' ? e.sa + (e.sb - e.sa) * lawPart(edge.law, edge.u0, edge.u1, (t - e.ta) / (e.tb - e.ta)) : NaN;
    case 'smooth':
      return edge.kind === 'smooth' ? hermite(e.ta, e.sa, edge.m1, e.tb, e.sb, edge.m2, t) : NaN;
    case 'expr':
      return edge.kind === 'expr' ? exprAt(edge.expr, edge.deg, t) * (edge.scale ?? 1) : NaN;
  }
}

/**
 * Avancement d'une partie [u0, u1] d'une loi standard, ramenée à [0, 1] :
 * g(v) = (f(u0 + (u1 − u0)·v) − f(u0)) / (f(u1) − f(u0)). La loi entière : g = f.
 */
function lawPart(law: LawKind, u0 = 0, u1 = 1, v: number): number {
  const vv = Math.min(1, Math.max(0, v));
  const f0 = lawValue(law, u0);
  const df = lawValue(law, u1) - f0;
  if (!(df > 1e-12)) return vv;
  return (lawValue(law, u0 + (u1 - u0) * vv) - f0) / df;
}

/** Pente dg/dv aux bouts d'une partie de loi standard. */
function lawPartSlope(law: LawKind, u0 = 0, u1 = 1, end: 'start' | 'end'): number {
  const df = lawValue(law, u1) - lawValue(law, u0);
  if (!(df > 1e-12)) return 1;
  return (lawDerivs(law, end === 'start' ? u0 : u1)[1] * (u1 - u0)) / df;
}

/** Pente d'un morceau de fonction à une extrémité (différences finies d'ordre 2). */
/** Pente d'un morceau de fonction dans une autre unité (null reste null). */
function scaleSlope(m: number | null, scale: number | undefined): number | null {
  return m === null ? null : m * (scale ?? 1);
}

function exprSlope(expr: string, deg: boolean, e: EdgeEnds, end: 'start' | 'end'): number | null {
  const h = (e.tb - e.ta) * 1e-4;
  const f = (t: number) => exprAt(expr, deg, t);
  const m =
    end === 'start'
      ? (-3 * f(e.ta) + 4 * f(e.ta + h) - f(e.ta + 2 * h)) / (2 * h)
      : (3 * f(e.tb) - 4 * f(e.tb - h) + f(e.tb - 2 * h)) / (2 * h);
  return Number.isFinite(m) ? m : null;
}

/** s(θ) du croquis ; NaN là où la loi n'est pas définie. */
export function evaluateSketch(sk: Sketch, theta: number): number {
  const i = edgeIndexAt(sk, theta);
  if (i < 0) return NaN;
  const t = unwrapInto(theta, sk.nodes[i].theta);
  return evalEdge(sk, i, t);
}

/** Échantillonne s(θ) sur n points (NaN aux endroits non définis). */
export function sampleSketch(sk: Sketch, n = 720): Float64Array {
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) out[k] = evaluateSketch(sk, (TWO_PI * k) / n);
  return out;
}

/** Pente ds/dθ (mm/rad) au début ou à la fin du segment i ; null si vide. */
export function edgeSlope(sk: Sketch, i: number, end: 'start' | 'end'): number | null {
  const e = edgeEnds(sk, i);
  const edge = sk.edges[i];
  switch (effectiveKind(sk, i)) {
    case 'gap':
      return null;
    case 'line':
      return (e.sb - e.sa) / (e.tb - e.ta);
    case 'dwell':
      return 0;
    case 'arc':
      return edge.kind === 'arc' ? arcSlope(e, edge.bulge, edge.k, end) : null;
    case 'spline':
      return edge.kind === 'spline' ? splineSlope(e, edge.h1, edge.h2, end) : null;
    case 'law':
      // Une loi entière part et arrive à vitesse nulle ; une partie de loi, non.
      return edge.kind === 'law' ? ((e.sb - e.sa) * lawPartSlope(edge.law, edge.u0, edge.u1, end)) / (e.tb - e.ta) : null;
    case 'smooth':
      return edge.kind === 'smooth' ? (end === 'start' ? edge.m1 : edge.m2) : null;
    case 'expr':
      return edge.kind === 'expr' ? scaleSlope(exprSlope(edge.expr, edge.deg, e, end), edge.scale) : null;
  }
}

/** Points (θ déplié, s) pour dessiner le segment i ; vide pour un segment non défini. */
export function edgePath(sk: Sketch, i: number, steps = 48): { theta: number; s: number }[] {
  const e = edgeEnds(sk, i);
  const edge = sk.edges[i];
  switch (effectiveKind(sk, i)) {
    case 'gap':
      return [];
    case 'line':
      return [
        { theta: e.ta, s: e.sa },
        { theta: e.tb, s: e.sb },
      ];
    case 'dwell':
      return [
        { theta: e.ta, s: e.sa },
        { theta: e.tb, s: e.sa },
      ];
    case 'arc': {
      if (edge.kind !== 'arc') return [];
      const g = arcGeometry(e, edge.bulge, edge.k);
      if (!g) {
        return [
          { theta: e.ta, s: e.sa },
          { theta: e.tb, s: e.sb },
        ];
      }
      const a0 = Math.atan2(e.sa - g.cy, e.ta * edge.k - g.cx);
      let a1 = Math.atan2(e.sb - g.cy, e.tb * edge.k - g.cx);
      // Sens de parcours : par le haut (horaire) si l'arc est en haut.
      if (g.upper) {
        while (a1 > a0) a1 -= TWO_PI;
      } else {
        while (a1 < a0) a1 += TWO_PI;
      }
      const out: { theta: number; s: number }[] = [];
      for (let j = 0; j <= steps; j++) {
        const a = a0 + ((a1 - a0) * j) / steps;
        out.push({ theta: (g.cx + g.r * Math.cos(a)) / edge.k, s: g.cy + g.r * Math.sin(a) });
      }
      out[0] = { theta: e.ta, s: e.sa };
      out[steps] = { theta: e.tb, s: e.sb };
      return out;
    }
    case 'spline': {
      if (edge.kind !== 'spline') return [];
      const b = bezOf(e, edge.h1, edge.h2);
      const out: { theta: number; s: number }[] = [];
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        out.push({ theta: cubic(b.x0, b.x1, b.x2, b.x3, t), s: cubic(b.y0, b.y1, b.y2, b.y3, t) });
      }
      return out;
    }
    case 'law':
    case 'smooth':
    case 'expr': {
      // Échantillonnage régulier en θ (plus fin pour une fonction quelconque).
      const N = edge.kind === 'expr' ? Math.max(steps, 160) : steps;
      const out: { theta: number; s: number }[] = [];
      for (let j = 0; j <= N; j++) {
        const t = e.ta + ((e.tb - e.ta) * j) / N;
        out.push({ theta: t, s: evalEdge(sk, i, t) });
      }
      return out.filter((q) => Number.isFinite(q.s));
    }
  }
}

/** Points de contrôle absolus d'une spline (pour les poignées) ou milieu d'un arc. */
export function splineControls(sk: Sketch, i: number): { p1: LawPoint; p2: LawPoint } | null {
  const edge = sk.edges[i];
  if (edge?.kind !== 'spline') return null;
  const e = edgeEnds(sk, i);
  return {
    p1: { theta: e.ta + edge.h1.dt, s: e.sa + edge.h1.ds },
    p2: { theta: e.tb + edge.h2.dt, s: e.sb + edge.h2.ds },
  };
}

export function arcMidpoint(sk: Sketch, i: number): LawPoint | null {
  const edge = sk.edges[i];
  if (edge?.kind !== 'arc') return null;
  const e = edgeEnds(sk, i);
  const g = arcGeometry(e, edge.bulge, edge.k);
  if (!g) return { theta: (e.ta + e.tb) / 2, s: (e.sa + e.sb) / 2 };
  return { theta: g.mx / edge.k, s: g.my };
}

/** Vrai si toute la loi est définie (360° couverts). */
export function isComplete(sk: Sketch): boolean {
  if (sk.nodes.length === 0) return false;
  return sk.edges.every((_, i) => effectiveKind(sk, i) !== 'gap');
}

/** Vrai si le croquis n'est fait que de lignes (polyligne de la V1). */
export function isPolyline(sk: Sketch): boolean {
  return sk.nodes.length > 0 && sk.edges.every((_, i) => effectiveKind(sk, i) === 'line');
}

/** Échelle de longueur du croquis (pour les tolérances relatives). */
export function sketchScale(sk: Sketch): number {
  let m = 0;
  for (const nd of sk.nodes) m = Math.max(m, Math.abs(nd.s), Math.abs(nd.s2 ?? 0));
  return m > 0 ? m : 1;
}

/** Extrema de s sur la partie définie (échantillons + nœuds) ; null si rien n'est défini. */
export function sRangeOf(sk: Sketch, samples?: Float64Array): { min: number; max: number } | null {
  const s = samples ?? sampleSketch(sk);
  let min = Infinity;
  let max = -Infinity;
  for (const v of s) {
    if (Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  sk.nodes.forEach((nd, i) => {
    const n = sk.nodes.length;
    if (effectiveKind(sk, (i - 1 + n) % n) !== 'gap') {
      min = Math.min(min, nd.s);
      max = Math.max(max, nd.s);
    }
    if (effectiveKind(sk, i) !== 'gap') {
      min = Math.min(min, rightValue(nd));
      max = Math.max(max, rightValue(nd));
    }
  });
  return Number.isFinite(min) ? { min, max } : null;
}

export interface Jump {
  /** Indice du nœud */
  index: number;
  theta: number;
  /** s juste avant et juste après (mm) */
  from: number;
  to: number;
}

/** Sauts (chutes ou montées brutales) entre deux parties définies. */
export function jumps(sk: Sketch): Jump[] {
  const n = sk.nodes.length;
  const out: Jump[] = [];
  sk.nodes.forEach((nd, i) => {
    if (nd.s2 === undefined) return;
    if (effectiveKind(sk, (i - 1 + n) % n) === 'gap' || effectiveKind(sk, i) === 'gap') return;
    out.push({ index: i, theta: nd.theta, from: nd.s, to: nd.s2 });
  });
  return out;
}

export interface Corner {
  /** Indice du nœud */
  index: number;
  theta: number;
  /** Pente s' (mm/rad) juste avant et juste après */
  before: number;
  after: number;
}

/**
 * Angles vifs : nœuds (sans saut) où la pente change brusquement. Sur la came, ce sont des arêtes ;
 * si la pente baisse (after < before), l'arête est saillante : un galet ou un plat ne peut pas la suivre.
 */
export function corners(sk: Sketch): Corner[] {
  const n = sk.nodes.length;
  const out: Corner[] = [];
  if (n < 1) return out;
  // Tolérance relative à la taille de la loi : la pente d'une expression est calculée par différences
  // finies (erreur ~1e-8 × échelle), qui ne doivent pas passer pour un angle vif.
  const floor = 1e-6 * sketchScale(sk) + 1e-12;
  sk.nodes.forEach((nd, i) => {
    if (nd.s2 !== undefined) return;
    const before = edgeSlope(sk, (i - 1 + n) % n, 'end');
    const after = edgeSlope(sk, i, 'start');
    if (before === null || after === null) return;
    const tol = 1e-6 * Math.max(Math.abs(before), Math.abs(after)) + floor;
    if (Math.abs(after - before) > tol) out.push({ index: i, theta: nd.theta, before, after });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Opérations
// ---------------------------------------------------------------------------

function withArrays(sk: Sketch, nodes: SNode[], edges: Edge[]): Sketch {
  return { nodes, edges, autoClose: sk.autoClose };
}

/** Coupe un segment en deux au θ déplié t, sans changer sa forme. */
function splitEdgeShape(sk: Sketch, i: number, t: number): { left: Edge; right: Edge; s: number } {
  const e = edgeEnds(sk, i);
  const edge = sk.edges[i];
  const s = evalEdge(sk, i, t);
  switch (edge.kind) {
    case 'gap':
    case 'line':
    case 'dwell':
    case 'expr': // même expression des deux côtés : forme exacte
    case 'smooth': // pentes recalculées (la courbe passe toujours par les points)
      return { left: edge, right: edge, s };
    case 'law': {
      // Deux parties de la même loi : forme exacte.
      const u0 = edge.u0 ?? 0;
      const u1 = edge.u1 ?? 1;
      const um = u0 + ((u1 - u0) * (t - e.ta)) / (e.tb - e.ta);
      return { left: { kind: 'law', law: edge.law, u0, u1: um }, right: { kind: 'law', law: edge.law, u0: um, u1 }, s };
    }
    case 'arc': {
      const g = arcGeometry(e, edge.bulge, edge.k);
      if (!g) return { left: LINE, right: LINE, s };
      const ang = (x: number, y: number) => Math.atan2(y - g.cy, x * edge.k - g.cx);
      const phi = 4 * Math.atan(Math.abs(edge.bulge));
      let d = Math.abs(ang(t, s) - ang(e.ta, e.sa));
      if (d > Math.PI) d = TWO_PI - d;
      const sg = Math.sign(edge.bulge);
      return {
        left: { kind: 'arc', k: edge.k, bulge: sg * Math.tan(d / 4) },
        right: { kind: 'arc', k: edge.k, bulge: sg * Math.tan(Math.max(0, phi - d) / 4) },
        s,
      };
    }
    case 'spline': {
      const b = bezOf(e, edge.h1, edge.h2);
      const u = solveT(b, t);
      const lerp = (p: number, q: number) => p + (q - p) * u;
      const ax = lerp(b.x0, b.x1);
      const ay = lerp(b.y0, b.y1);
      const bx = lerp(b.x1, b.x2);
      const by = lerp(b.y1, b.y2);
      const cx = lerp(b.x2, b.x3);
      const cy = lerp(b.y2, b.y3);
      const dx = lerp(ax, bx);
      const dy = lerp(ay, by);
      const ex = lerp(bx, cx);
      const ey = lerp(by, cy);
      const fx = lerp(dx, ex);
      const fy = lerp(dy, ey);
      return {
        left: { kind: 'spline', h1: { dt: ax - b.x0, ds: ay - b.y0 }, h2: { dt: dx - fx, ds: dy - fy } },
        right: { kind: 'spline', h1: { dt: ex - fx, ds: ey - fy }, h2: { dt: cx - b.x3, ds: cy - b.y3 } },
        s: fy,
      };
    }
  }
}

/**
 * Ajoute un nœud à θ sur le segment qui le contient, sans changer la forme de la loi.
 * Si le segment est vide, le nœud prend la valeur `sIfGap`. Renvoie l'indice du nœud.
 * Si un nœud existe déjà à cet angle, il est renvoyé tel quel.
 */
export function splitAt(sk: Sketch, theta: number, sIfGap: number): { sketch: Sketch; index: number } {
  const n = sk.nodes.length;
  const tw = wrapAngle(theta);
  if (n === 0) {
    return { sketch: withArrays(sk, [{ theta: tw, s: sIfGap }], [GAP]), index: 0 };
  }
  const near = nodeNear(sk, tw);
  if (near >= 0) return { sketch: sk, index: near };
  const i = edgeIndexAt(sk, tw);
  const t = unwrapInto(tw, sk.nodes[i].theta);
  const parts = splitEdgeShape(sk, i, t);
  const s = Number.isFinite(parts.s) ? parts.s : sIfGap;
  const node: SNode = { theta: tw, s };
  const nodes = [...sk.nodes];
  const edges = [...sk.edges];
  if (i === n - 1 && tw < sk.nodes[0].theta) {
    // Nouveau premier nœud (fermeture coupée après 360°).
    nodes.unshift(node);
    edges[n - 1] = parts.left;
    edges.unshift(parts.right);
    return { sketch: withArrays(sk, nodes, edges), index: 0 };
  }
  nodes.splice(i + 1, 0, node);
  edges[i] = parts.left;
  edges.splice(i + 1, 0, parts.right);
  return { sketch: withArrays(sk, nodes, edges), index: i + 1 };
}

/** Change le s d'un nœud (sans propagation) ; `right` : la valeur après le saut s'il y en a un. */
function setNodeS(sk: Sketch, i: number, s: number, side: 'left' | 'right' = 'left'): Sketch {
  const nodes = sk.nodes.map((nd, j) =>
    j !== i ? nd : side === 'right' && nd.s2 !== undefined ? { ...nd, s2: s } : { ...nd, s },
  );
  return withArrays(sk, nodes, [...sk.edges]);
}

/** Tolérance relative à la taille du croquis. */
function epsS(sk: Sketch): number {
  return 1e-9 * sketchScale(sk);
}

/**
 * Outil « point » (comme en V1) : ajoute un nœud (θ, s). Un segment vide coupé devient
 * deux lignes (sauf la partie qui reste segment de fermeture). Renvoie null si un nœud
 * existe déjà à cet angle.
 */
export function addPoint(sk: Sketch, theta: number, s: number): { sketch: Sketch; index: number } | null {
  if (!Number.isFinite(theta) || !Number.isFinite(s)) return null;
  if (nodeNear(sk, theta) >= 0) return null;
  const wasGap = sk.nodes.length > 0 && sk.edges[edgeIndexAt(sk, theta)].kind === 'gap';
  const r = splitAt(sk, theta, s);
  let out = setNodeS(r.sketch, r.index, s);
  const n = out.nodes.length;
  const edges = [...out.edges];
  const left = (r.index - 1 + n) % n;
  const right = r.index;
  if (n >= 2) {
    for (const j of [left, right]) {
      const ed = edges[j];
      if (wasGap && ed.kind === 'gap' && j !== n - 1) edges[j] = LINE;
      if (ed.kind === 'dwell') edges[j] = LINE; // un palier coupé hors de son niveau devient une ligne
    }
  }
  out = withArrays(out, [...out.nodes], edges);
  return { sketch: fixSketch(out), index: r.index };
}

/** Supprime le nœud i ; ses deux segments fusionnent. */
export function removeNode(sk: Sketch, i: number): Sketch {
  const n = sk.nodes.length;
  if (i < 0 || i >= n) return sk;
  if (n === 1) return withArrays(sk, [], []);
  const L = sk.edges[(i - 1 + n) % n];
  const R = sk.edges[i];
  let merged: Edge;
  if (L.kind === 'gap' || R.kind === 'gap') merged = GAP;
  else if (L.kind === 'dwell' && R.kind === 'dwell') merged = DWELL;
  else if (L.kind === 'expr' && R.kind === 'expr' && L.expr === R.expr && L.deg === R.deg && (L.scale ?? 1) === (R.scale ?? 1)) merged = L;
  else if (L.kind === 'smooth' && R.kind === 'smooth' && L.method === R.method) merged = L;
  else if (L.kind === 'law' && R.kind === 'law' && L.law === R.law) {
    const u0 = L.u0 ?? 0;
    const u1 = R.u1 ?? 1;
    merged = u0 === 0 && u1 === 1 ? { kind: 'law', law: L.law } : { kind: 'law', law: L.law, u0, u1 };
  }
  else merged = LINE;
  const nodes = [...sk.nodes];
  const edges = [...sk.edges];
  if (i === 0) {
    nodes.shift();
    edges[n - 1] = merged;
    edges.shift();
  } else {
    edges[i - 1] = merged;
    edges.splice(i, 1);
    nodes.splice(i, 1);
  }
  return fixSketch(withArrays(sk, nodes, edges));
}

/** Retire les nœuds isolés (entre deux segments vides). */
function pruneOrphans(sk: Sketch): Sketch {
  let out = sk;
  for (let guard = 0; guard < 10000; guard++) {
    const n = out.nodes.length;
    let found = -1;
    for (let i = 0; i < n; i++) {
      const left = out.edges[(i - 1 + n) % n];
      const right = out.edges[i];
      if (left.kind === 'gap' && right.kind === 'gap') {
        found = i;
        break;
      }
    }
    if (found < 0) return out;
    out = removeNode(out, found);
  }
  return out;
}

/** Supprime le segment i (il devient vide) ; les nœuds devenus isolés sont retirés. */
export function deleteEdge(sk: Sketch, i: number): Sketch {
  if (i < 0 || i >= sk.edges.length) return sk;
  const edges = [...sk.edges];
  edges[i] = GAP;
  return fixSketch(pruneOrphans(withArrays(sk, [...sk.nodes], edges)));
}

/** Bornes de θ pour le nœud i (entre ses voisins, sans franchir 0° / 360°). */
export function nodeThetaLimits(sk: Sketch, i: number): { min: number; max: number } {
  const n = sk.nodes.length;
  const min = i > 0 ? sk.nodes[i - 1].theta + MIN_THETA_GAP : 0;
  const max = i < n - 1 ? sk.nodes[i + 1].theta - MIN_THETA_GAP : TWO_PI - MIN_THETA_GAP;
  return { min, max: Math.max(min, max) };
}

/**
 * Déplace le nœud i : θ bloqué entre ses voisins (s reste une fonction),
 * s propagé le long des paliers voisins (un palier reste horizontal).
 */
export function moveNode(sk: Sketch, i: number, theta: number, s: number): Sketch {
  const n = sk.nodes.length;
  if (i < 0 || i >= n || !Number.isFinite(theta) || !Number.isFinite(s)) return sk;
  const { min, max } = nodeThetaLimits(sk, i);
  const t = Math.min(max, Math.max(min, theta));
  const nodes: SNode[] = sk.nodes.map((nd) => ({ ...nd }));
  const old = nodes[i];
  // Un saut garde sa hauteur quand on déplace le nœud.
  nodes[i] = old.s2 !== undefined ? { ...old, theta: t, s, s2: old.s2 + (s - old.s) } : { ...old, theta: t, s };
  // Propagation le long des paliers, dans les deux sens (arrêt sur un saut).
  const vr = rightValue(nodes[i]);
  for (let j = i, k = 0; k < n - 1 && sk.edges[j].kind === 'dwell'; k++) {
    j = (j + 1) % n;
    if (j === i) break;
    nodes[j] = { ...nodes[j], s: vr };
    if (nodes[j].s2 !== undefined) break;
  }
  for (let j = i, k = 0; k < n - 1 && sk.edges[(j - 1 + n) % n].kind === 'dwell'; k++) {
    j = (j - 1 + n) % n;
    if (j === i) break;
    if (nodes[j].s2 !== undefined) {
      nodes[j] = { ...nodes[j], s2: s };
      break;
    }
    nodes[j] = { ...nodes[j], s };
  }
  return fixSketch(withArrays(sk, nodes, [...sk.edges]));
}

/** Règle la valeur après le saut du nœud i ; `undefined` supprime le saut. */
export function setJump(sk: Sketch, i: number, s2: number | undefined): Sketch {
  if (i < 0 || i >= sk.nodes.length) return sk;
  const nodes = sk.nodes.map((nd, j) => {
    if (j !== i) return nd;
    const { s2: _old, ...rest } = nd;
    void _old;
    return s2 === undefined || !Number.isFinite(s2) ? rest : { ...rest, s2 };
  });
  return fixSketch(withArrays(sk, nodes, [...sk.edges]));
}

/**
 * Déplace une poignée de spline (which = 1 : début, 2 : fin) vers le point absolu (θ, s).
 * La θ-longueur est bornée pour que la spline reste une fonction.
 */
export function moveHandle(sk: Sketch, i: number, which: 1 | 2, theta: number, s: number): Sketch {
  const edge = sk.edges[i];
  if (edge?.kind !== 'spline') return sk;
  const e = edgeEnds(sk, i);
  const L = e.tb - e.ta;
  let t = theta;
  // θ déplié proche du segment.
  while (t < e.ta - Math.PI) t += TWO_PI;
  while (t > e.tb + Math.PI) t -= TWO_PI;
  let h1 = edge.h1;
  let h2 = edge.h2;
  if (which === 1) {
    const dt = Math.max(minHandleDt(L, -h2.dt), Math.min(maxHandleDt(L, -h2.dt), t - e.ta));
    h1 = { dt, ds: s - e.sa };
  } else {
    const dt = Math.max(minHandleDt(L, h1.dt), Math.min(maxHandleDt(L, h1.dt), e.tb - t));
    h2 = { dt: -dt, ds: s - e.sb };
  }
  const edges = [...sk.edges];
  edges[i] = { kind: 'spline', h1, h2 };
  const n = sk.nodes.length;
  // Le nœud de cette poignée garde sa continuité C1 en privilégiant ce côté.
  const nodeIdx = which === 1 ? i : (i + 1) % n;
  const prefer: Prefer = { node: nodeIdx, side: which === 1 ? 'right' : 'left' };
  return fixSketch(withArrays(sk, [...sk.nodes], edges), prefer);
}

/** Règle la flèche d'un arc pour qu'il passe au plus près de (θ, s). */
export function moveArcMid(sk: Sketch, i: number, theta: number, s: number): Sketch {
  const edge = sk.edges[i];
  if (edge?.kind !== 'arc') return sk;
  const e = edgeEnds(sk, i);
  let t = theta;
  while (t < e.ta - Math.PI) t += TWO_PI;
  while (t > e.tb + Math.PI) t -= TWO_PI;
  const edges = [...sk.edges];
  edges[i] = { kind: 'arc', k: edge.k, bulge: bulgeThrough(e, edge.k, t, s) };
  return fixSketch(withArrays(sk, [...sk.nodes], edges));
}

/** Change le type du segment i. `k` (mm/rad) sert à un nouvel arc. */
export function setEdgeKind(sk: Sketch, i: number, kind: EdgeKind, k = 1): Sketch {
  const n = sk.nodes.length;
  if (i < 0 || i >= n) return sk;
  const e = edgeEnds(sk, i);
  const edges = [...sk.edges];
  let nodes = [...sk.nodes];
  switch (kind) {
    case 'gap':
      return deleteEdge(sk, i);
    case 'line':
      edges[i] = LINE;
      break;
    case 'dwell': {
      edges[i] = DWELL;
      const j = (i + 1) % n;
      nodes = nodes.map((nd, idx) => (idx === j ? { ...nd, s: e.sa } : nd));
      break;
    }
    case 'arc': {
      const kk = k > 0 && Number.isFinite(k) ? k : 1;
      edges[i] = { kind: 'arc', k: kk, bulge: Math.min(0.25, maxBulge(e, kk)) };
      break;
    }
    case 'spline':
      edges[i] = { kind: 'spline', ...defaultHandles(e.tb - e.ta) };
      break;
    case 'law':
      edges[i] = { kind: 'law', law: 'poly345' };
      break;
    case 'smooth':
      edges[i] = { kind: 'smooth', method: 'cubic', m1: 0, m2: 0 };
      break;
    case 'expr':
      return sk; // un morceau de fonction se crée depuis l'onglet « Fonction »
  }
  return fixSketch(withArrays(sk, nodes, edges));
}

/** Remplace le segment i par `edge` (un palier aligne son nœud de fin). */
export function setEdge(sk: Sketch, i: number, edge: Edge): Sketch {
  const n = sk.nodes.length;
  if (i < 0 || i >= n) return sk;
  if (edge.kind === 'gap') return deleteEdge(sk, i);
  const e = edgeEnds(sk, i);
  const edges = [...sk.edges];
  edges[i] = edge;
  let nodes = [...sk.nodes];
  if (edge.kind === 'dwell') {
    const j = (i + 1) % n;
    nodes = nodes.map((nd, idx) => (idx === j ? { ...nd, s: e.sa } : nd));
  }
  return fixSketch(withArrays(sk, nodes, edges));
}

/**
 * Interpolation des points imposés : les segments ligne et lissés (et la fermeture automatique)
 * deviennent des lignes (« linear ») ou des segments lissés (spline cubique ou PCHIP).
 */
export function setInterpolation(sk: Sketch, method: 'linear' | SmoothMethod): Sketch {
  const edges = sk.edges.map((ed, i): Edge => {
    const target = ed.kind === 'line' || ed.kind === 'smooth' || isAuto(sk, i);
    if (!target) return ed;
    if (method === 'linear') return isAuto(sk, i) ? ed : LINE;
    return { kind: 'smooth', method, m1: 0, m2: 0 };
  });
  return fixSketch(withArrays(sk, [...sk.nodes], edges));
}

/** Interpolation actuelle des points imposés (d'après le premier segment lissé). */
export function interpolationOf(sk: Sketch): 'linear' | SmoothMethod {
  const e = sk.edges.find((ed) => ed.kind === 'smooth');
  return e?.kind === 'smooth' ? e.method : 'linear';
}

/** Active ou non la continuité C1 au nœud i. */
export function setNodeC1(sk: Sketch, i: number, on: boolean): Sketch {
  if (i < 0 || i >= sk.nodes.length) return sk;
  const nodes = sk.nodes.map((nd, j) => (j === i ? { ...nd, c1: on } : nd));
  return fixSketch(withArrays(sk, nodes, [...sk.edges]));
}

export function setAutoClose(sk: Sketch, on: boolean): Sketch {
  return fixSketch({ ...sk, autoClose: on });
}

/** S'assure qu'un nœud existe à θ avec la valeur s (coupe le segment si besoin). */
function ensureNode(sk: Sketch, theta: number, s: number, side: 'left' | 'right'): { sketch: Sketch; index: number } {
  const near = nodeNear(sk, theta);
  if (near >= 0) {
    // Voisin rigide (fonction, palier) qui ne passe pas par la valeur demandée : saut plutôt que déformation.
    const n = sk.nodes.length;
    const nd = sk.nodes[near];
    const eps = epsS(sk);
    if (side === 'right' && nd.s2 === undefined && Math.abs(s - nd.s) > eps) {
      const k = effectiveKind(sk, (near - 1 + n) % n);
      if (n > 1 && (k === 'expr' || k === 'dwell')) {
        const nodes = sk.nodes.map((x, j) => (j === near ? { ...x, s2: s } : x));
        return { sketch: withArrays(sk, nodes, [...sk.edges]), index: near };
      }
    }
    if (side === 'left' && nd.s2 === undefined && Math.abs(s - nd.s) > eps && n > 1 && effectiveKind(sk, near) === 'expr') {
      const nodes = sk.nodes.map((x, j) => (j === near ? { ...x, s, s2: x.s } : x));
      return { sketch: withArrays(sk, nodes, [...sk.edges]), index: near };
    }
    return { sketch: setNodeS(sk, near, s, side), index: near };
  }
  const r = splitAt(sk, theta, s);
  return { sketch: setNodeS(r.sketch, r.index, s), index: r.index };
}

/**
 * Outils ligne, arc, spline, palier : trace un segment de (ta, sa) à (tb, sb), ta < tb ≤ 2π.
 * Les nœuds strictement entre les deux sont retirés (le nouveau segment remplace l'ancien tracé).
 * Renvoie le croquis et l'indice du nœud de départ, ou null si le segment est trop court.
 */
export function insertEdge(
  sk: Sketch,
  ta: number,
  sa: number,
  tb: number,
  sb: number,
  edge: Edge,
): { sketch: Sketch; start: number; end: number } | null {
  if (!(tb - ta >= MIN_THETA_GAP) || ta < 0 || tb > TWO_PI + 1e-12) return null;
  if (edge.kind === 'dwell') sb = sa;
  const full = tb - ta > TWO_PI - MIN_THETA_GAP;
  let cur = ensureNode(sk, ta, sa, 'right').sketch;
  if (!full) cur = ensureNode(cur, tb, sb, 'left').sketch;
  // Retire les nœuds strictement à l'intérieur de ]ta, tb[.
  const inside = (th: number) => th > ta + MIN_THETA_GAP / 2 && th < tb - MIN_THETA_GAP / 2;
  for (let guard = 0; guard < 100000; guard++) {
    const idx = cur.nodes.findIndex((nd) => inside(nd.theta));
    if (idx < 0) break;
    cur = removeNodeRaw(cur, idx);
  }
  const iA = nodeNear(cur, ta);
  if (full && Math.abs(sb - sa) > epsS(cur)) {
    // 360° d'un seul segment qui ne se referme pas : saut au nœud de départ.
    const nodes = cur.nodes.map((nd, j) => (j === iA ? { ...nd, s: sb, s2: sa } : nd));
    cur = withArrays(cur, nodes, [...cur.edges]);
  }
  const edges = [...cur.edges];
  let finalEdge = edge;
  if (edge.kind === 'spline') {
    const e = edgeEnds(cur, iA);
    finalEdge = { kind: 'spline', ...clampSplineHandles(e.tb - e.ta, edge.h1, edge.h2) };
  }
  edges[iA] = finalEdge;
  const out = fixSketch(withArrays(cur, [...cur.nodes], edges));
  const start = nodeNear(out, ta);
  const end = full ? start : nodeNear(out, tb);
  return { sketch: out, start, end };
}

/** Comme removeNode mais sans correction (utilisé pendant insertEdge). */
function removeNodeRaw(sk: Sketch, i: number): Sketch {
  const n = sk.nodes.length;
  if (n <= 1) return withArrays(sk, [], []);
  const nodes = [...sk.nodes];
  const edges = [...sk.edges];
  if (i === 0) {
    nodes.shift();
    edges[n - 1] = GAP;
    edges.shift();
  } else {
    edges[i - 1] = GAP;
    edges.splice(i, 1);
    nodes.splice(i, 1);
  }
  return withArrays(sk, nodes, edges);
}

/**
 * Saisie d'un nœud au clavier : déplacement s'il reste entre ses voisins, sinon le nœud
 * est retiré puis ajouté à sa nouvelle place (comme un point). Null si un nœud existe déjà là.
 */
export function setNode(sk: Sketch, i: number, theta: number, s: number): { sketch: Sketch; index: number } | null {
  if (!Number.isFinite(theta) || !Number.isFinite(s)) return null;
  const t = wrapAngle(theta);
  if (nodeNear(sk, t, i) >= 0) return null;
  const { min, max } = nodeThetaLimits(sk, i);
  if (t >= min && t <= max) return { sketch: moveNode(sk, i, t, s), index: i };
  return addPoint(removeNode(sk, i), t, s);
}

// ---------------------------------------------------------------------------
// Corrections automatiques (contraintes)
// ---------------------------------------------------------------------------

export interface Prefer {
  node: number;
  side: 'left' | 'right';
}

/**
 * Règle la pente d'une spline à une extrémité : la poignée pivote autour de son nœud en gardant
 * sa longueur, mesurée dans le rectangle du segment (θ / L, s / H). Une pente raide donne donc
 * une poignée presque verticale, au lieu d'une poignée immense.
 */
function withSlope(edge: Edge, L: number, H: number, end: 'start' | 'end', m: number): Edge {
  if (edge.kind !== 'spline') return edge;
  const h = end === 'start' ? edge.h1 : { dt: -edge.h2.dt, ds: -edge.h2.ds };
  if (Math.abs(h.ds - m * h.dt) <= 1e-12 * (Math.abs(h.ds) + Math.abs(m * h.dt) + H)) return edge; // déjà tangent
  let len = Math.hypot(h.dt / L, h.ds / H);
  if (!(len > 1e-9)) len = 1 / 3;
  const dt = (L * len) / Math.hypot(1, (m * L) / H);
  if (end === 'start') return { ...edge, h1: { dt, ds: m * dt } };
  return { ...edge, h2: { dt: -dt, ds: -m * dt } };
}

/** Calcule les pentes aux nœuds des segments lissés (par chaînes de segments lissés consécutifs). */
function computeSmoothSlopes(nodes: readonly SNode[], edges: Edge[]): void {
  const n = nodes.length;
  if (!edges.some((ed) => ed.kind === 'smooth')) return;
  const method = (i: number): SmoothMethod | null => {
    const ed = edges[i];
    return ed.kind === 'smooth' ? ed.method : null;
  };
  // La chaîne continue au nœud j si les deux segments voisins sont lissés de la même façon, sans saut.
  const cont = (j: number): boolean => {
    const l = method((j - 1 + n) % n);
    return l !== null && l === method(j) && nodes[j].s2 === undefined;
  };
  const len = (i: number): number => (i === n - 1 ? nodes[0].theta + TWO_PI : nodes[i + 1].theta) - nodes[i].theta;
  const slopesOf = (m: SmoothMethod, x: number[], y: number[], period?: number) =>
    m === 'cubic' ? cubicSlopes(x, y, period) : pchipSlopes(x, y, period);
  const assign = (i: number, m1: number, m2: number) => {
    const ed = edges[i];
    if (ed.kind === 'smooth') edges[i] = { ...ed, m1, m2 };
  };
  if (nodes.every((_, j) => cont(j))) {
    // Boucle complète : interpolation périodique.
    const m = slopesOf(method(0)!, nodes.map((nd) => nd.theta), nodes.map((nd) => nd.s), TWO_PI);
    for (let i = 0; i < n; i++) assign(i, m[i], m[(i + 1) % n]);
    return;
  }
  for (let j = 0; j < n; j++) {
    const mj = method(j);
    if (mj === null || cont(j)) continue;
    const run = [j];
    for (let k = (j + 1) % n; k !== j && cont(k); k = (k + 1) % n) run.push(k);
    const x = [nodes[j].theta];
    const y = [rightValue(nodes[j])];
    for (const i of run) {
      x.push(x[x.length - 1] + len(i));
      y.push(nodes[(i + 1) % n].s);
    }
    const m = slopesOf(mj, x, y);
    run.forEach((i, r) => assign(i, m[r], m[r + 1]));
  }
}

/**
 * Applique les contraintes, dans l'ordre :
 *   1. un morceau de fonction impose la valeur de son nœud de fin ;
 *   2. un palier impose sa valeur à son nœud de fin ;
 *   3. un morceau de fonction impose sa valeur de début (saut si le côté gauche est imposé) ;
 *   4. sauts nuls ou inutiles (à côté d'une partie vide) supprimés ;
 *   5. pentes des segments lissés ;
 *   6. splines et arcs monotones en θ ;
 *   7. continuité C1 aux nœuds marqués (quand un côté est une spline).
 */
export function fixSketch(sk: Sketch, prefer?: Prefer): Sketch {
  const n = sk.nodes.length;
  if (n === 0) return sk;
  const nodes: SNode[] = [...sk.nodes];
  const edges = [...sk.edges];
  const view = (): Sketch => ({ nodes, edges, autoClose: sk.autoClose });

  // 1. Fin des morceaux de fonction.
  for (let i = 0; i < n; i++) {
    const ed = edges[i];
    if (ed.kind !== 'expr') continue;
    const vb = exprAt(ed.expr, ed.deg, edgeEnds(view(), i).tb) * (ed.scale ?? 1);
    const j = (i + 1) % n;
    if (Number.isFinite(vb) && nodes[j].s !== vb) nodes[j] = { ...nodes[j], s: vb };
  }
  // 2. Paliers (propagation de proche en proche).
  for (let pass = 0; pass < n; pass++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (edges[i].kind !== 'dwell') continue;
      const j = (i + 1) % n;
      const v = rightValue(nodes[i]);
      if (nodes[j].s !== v) {
        nodes[j] = { ...nodes[j], s: v };
        changed = true;
      }
    }
    if (!changed) break;
  }
  // 3. Début des morceaux de fonction.
  for (let i = 0; i < n; i++) {
    const ed = edges[i];
    if (ed.kind !== 'expr') continue;
    const va = exprAt(ed.expr, ed.deg, nodes[i].theta) * (ed.scale ?? 1);
    if (!Number.isFinite(va)) continue;
    const left = edges[(i - 1 + n) % n];
    const rigidLeft = n === 1 || left.kind === 'expr' || left.kind === 'dwell';
    const nd = nodes[i];
    if (nd.s2 !== undefined || rigidLeft) {
      if (nd.s2 !== va) nodes[i] = { ...nd, s2: va };
    } else if (nd.s !== va) {
      nodes[i] = { ...nd, s: va };
    }
  }
  // 4. Sauts.
  let scale = 0;
  for (const nd of nodes) scale = Math.max(scale, Math.abs(nd.s), Math.abs(nd.s2 ?? 0));
  const eps = 1e-9 * (scale > 0 ? scale : 1);
  for (let i = 0; i < n; i++) {
    const nd = nodes[i];
    if (nd.s2 === undefined) continue;
    const leftGap = effectiveKind(view(), (i - 1 + n) % n) === 'gap';
    const rightGap = effectiveKind(view(), i) === 'gap';
    if (leftGap && !rightGap) {
      const { s2, ...rest } = nd;
      nodes[i] = { ...rest, s: s2 };
    } else if (rightGap || Math.abs(nd.s2 - nd.s) <= eps) {
      const { s2: _drop, ...rest } = nd;
      void _drop;
      nodes[i] = rest;
    }
  }
  // 5. Segments lissés.
  computeSmoothSlopes(nodes, edges);

  // 6. Splines et arcs.
  const clampAll = () => {
    for (let i = 0; i < n; i++) {
      const ed = edges[i];
      const e = edgeEnds(view(), i);
      if (ed.kind === 'dwell' && Math.abs(e.sb - e.sa) > eps) edges[i] = LINE;
      else if (ed.kind === 'spline') edges[i] = { kind: 'spline', ...clampSplineHandles(e.tb - e.ta, ed.h1, ed.h2) };
      else if (ed.kind === 'arc') {
        const m = maxBulge(e, ed.k);
        if (Math.abs(ed.bulge) > m) edges[i] = { ...ed, bulge: Math.sign(ed.bulge) * m };
      }
    }
  };
  clampAll();

  // 7. Continuité C1.
  if (n >= 2 && nodes.some((nd) => nd.c1)) {
    const sc = sketchScale(view());
    for (let i = 0; i < n; i++) {
      if (!nodes[i].c1 || nodes[i].s2 !== undefined) continue;
      const li = (i - 1 + n) % n;
      const ri = i;
      const kl = effectiveKind(view(), li);
      const kr = effectiveKind(view(), ri);
      if (kl === 'gap' || kr === 'gap') continue;
      const Ll = edgeEnds(view(), li);
      const Lr = edgeEnds(view(), ri);
      // Hauteur de référence des poignées : dénivelé du segment, au moins 10 % de la taille du croquis.
      const Hl = Math.max(Math.abs(Ll.sb - Ll.sa), 0.1 * sc);
      const Hr = Math.max(Math.abs(Lr.sb - Lr.sa), 0.1 * sc);
      const sl = edgeSlope(view(), li, 'end');
      const sr = edgeSlope(view(), ri, 'start');
      if (sl === null || sr === null) continue;
      const lSpline = kl === 'spline';
      const rSpline = kr === 'spline';
      if (lSpline && rSpline) {
        let m = (sl + sr) / 2;
        if (prefer?.node === i) m = prefer.side === 'left' ? sl : sr;
        edges[li] = withSlope(edges[li], Ll.tb - Ll.ta, Hl, 'end', m);
        edges[ri] = withSlope(edges[ri], Lr.tb - Lr.ta, Hr, 'start', m);
      } else if (lSpline) {
        edges[li] = withSlope(edges[li], Ll.tb - Ll.ta, Hl, 'end', sr);
      } else if (rSpline) {
        edges[ri] = withSlope(edges[ri], Lr.tb - Lr.ta, Hr, 'start', sl);
      }
    }
    clampAll();
  }
  return { nodes, edges, autoClose: sk.autoClose };
}

/** Nœuds C1 dont la tangente ne peut pas être imposée (aucun côté n'est une spline), avec l'écart de pente. */
export function c1Issues(sk: Sketch): number[] {
  const n = sk.nodes.length;
  const out: number[] = [];
  for (let i = 0; i < n && n >= 2; i++) {
    if (!sk.nodes[i].c1) continue;
    const sl = edgeSlope(sk, (i - 1 + n) % n, 'end');
    const sr = edgeSlope(sk, i, 'start');
    if (sl === null || sr === null) continue;
    const tol = 1e-6 * Math.max(1, Math.abs(sl), Math.abs(sr));
    if (Math.abs(sl - sr) > tol) out.push(i);
  }
  return out;
}

/** Vérifie que chaque segment est bien une fonction de θ (pour les tests et le contrôle). */
export function isFunctionOfTheta(sk: Sketch): boolean {
  const n = sk.nodes.length;
  for (let i = 1; i < n; i++) if (!(sk.nodes[i].theta > sk.nodes[i - 1].theta)) return false;
  for (let i = 0; i < n; i++) {
    const ed = sk.edges[i];
    const e = edgeEnds(sk, i);
    if (ed.kind === 'spline' && !splineIsMonotone(e.tb - e.ta, ed.h1, ed.h2)) return false;
    if (ed.kind === 'arc' && Math.abs(ed.bulge) > maxBulge(e, ed.k) + 1e-12) return false;
  }
  return true;
}

/**
 * Plus grand intervalle non défini, coupé à 360° : [ta, tb] ⊂ [0, 2π] et les valeurs connues
 * aux bouts (NaN si le bout est 0° / 360° au milieu d'un vide). Croquis vide : tout le tour.
 */
export function largestGap(sk: Sketch): { ta: number; tb: number; sa: number; sb: number } | null {
  const n = sk.nodes.length;
  if (n === 0) return { ta: 0, tb: TWO_PI, sa: NaN, sb: NaN };
  let best: { ta: number; tb: number; sa: number; sb: number } | null = null;
  let bestLen = MIN_THETA_GAP;
  for (let i = 0; i < n; i++) {
    if (effectiveKind(sk, i) !== 'gap') continue;
    const e = edgeEnds(sk, i);
    const sa = rightValue(sk.nodes[i]);
    const sb = sk.nodes[(i + 1) % n].s;
    const parts: [number, number, number, number][] =
      e.tb > TWO_PI + 1e-12
        ? [
            [e.ta, TWO_PI, sa, NaN],
            [0, e.tb - TWO_PI, NaN, sb],
          ]
        : [[e.ta, e.tb, sa, sb]];
    for (const [ta, tb, a, b] of parts) {
      if (tb - ta > bestLen) {
        bestLen = tb - ta;
        best = { ta, tb, sa: a, sb: b };
      }
    }
  }
  return best;
}

/**
 * Amène le nœud i au θ d'un autre nœud : les deux fusionnent en un saut
 * (valeur avant = celle du nœud existant, valeur après = s). Null s'il n'y a pas de nœud à ce θ.
 */
export function jumpTo(sk: Sketch, i: number, theta: number, s: number): { sketch: Sketch; index: number } | null {
  const t = wrapAngle(theta);
  if (nodeNear(sk, t, i) < 0 || !Number.isFinite(s)) return null;
  const rem = removeNode(sk, i);
  const j = nodeNear(rem, t);
  if (j < 0) return null;
  return { sketch: setJump(rem, j, s), index: j };
}
