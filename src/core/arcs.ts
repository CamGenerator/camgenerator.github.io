/**
 * Contours faits de segments et d'arcs (V5), au format « bulge » du DXF : chaque sommet porte
 * le bombé b = tan(θ/4) du morceau qui va vers le sommet suivant (θ = angle balayé, > 0 sens trigo ;
 * b = 0 : segment droit).
 *
 * `fitArcs` remplace une suite de points par des **biarcs** (deux arcs tangents entre eux) :
 * le contour est lisse (tangente continue) sauf aux angles vifs, et passe à moins de `tol` de chaque
 * point. Les arcs sont compris par tous les logiciels de CAO et de FAO, et par les machines (G2/G3).
 */

import { TWO_PI } from './angles';

export interface Pt {
  x: number;
  y: number;
}

export interface PathVertex extends Pt {
  /** Bombé du morceau vers le sommet suivant : tan(angle balayé / 4) ; 0 = segment */
  bulge: number;
}

export interface ArcGeom {
  cx: number;
  cy: number;
  r: number;
  /** Angle de départ (rad) et angle balayé signé (rad, > 0 sens trigo) */
  a0: number;
  sweep: number;
}

const BULGE_EPS = 1e-12;

/** Cercle porteur du morceau de A à B de bombé b ; null pour un segment (ou A = B). */
export function bulgeArc(a: Pt, b: Pt, bulge: number): ArcGeom | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (Math.abs(bulge) < BULGE_EPS || L === 0) return null;
  const sweep = 4 * Math.atan(bulge);
  const r = L / (2 * Math.abs(Math.sin(sweep / 2)));
  // Centre à gauche de la corde pour un arc trigo (plus petit qu'un demi-tour), à droite sinon.
  const k = L / 2 / Math.tan(sweep / 2);
  const cx = (a.x + b.x) / 2 - (dy / L) * k;
  const cy = (a.y + b.y) / 2 + (dx / L) * k;
  return { cx, cy, r, a0: Math.atan2(a.y - cy, a.x - cx), sweep };
}

/** Distance d'un point à un morceau (segment ou arc). */
export function distanceToPiece(q: Pt, a: Pt, b: Pt, bulge: number): number {
  const g = bulgeArc(a, b, bulge);
  if (!g) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0;
    return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
  }
  const ang = Math.atan2(q.y - g.cy, q.x - g.cx);
  let rel = g.sweep > 0 ? ang - g.a0 : g.a0 - ang;
  rel = ((rel % TWO_PI) + TWO_PI) % TWO_PI;
  if (rel <= Math.abs(g.sweep)) return Math.abs(Math.hypot(q.x - g.cx, q.y - g.cy) - g.r);
  return Math.min(Math.hypot(q.x - a.x, q.y - a.y), Math.hypot(q.x - b.x, q.y - b.y));
}

/** Distance d'un point à un contour (fermé ou non). */
export function distanceToPath(q: Pt, path: readonly PathVertex[], closed: boolean): number {
  let best = Infinity;
  const n = path.length;
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) best = Math.min(best, distanceToPiece(q, path[i], path[(i + 1) % n], path[i].bulge));
  return best;
}

/** Point d'un morceau au paramètre u ∈ [0, 1] (pour dessiner ou vérifier). */
export function pointOnPiece(a: Pt, b: Pt, bulge: number, u: number): Pt {
  const g = bulgeArc(a, b, bulge);
  if (!g) return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  const t = g.a0 + g.sweep * u;
  return { x: g.cx + g.r * Math.cos(t), y: g.cy + g.r * Math.sin(t) };
}

/** Bombé de l'arc qui part de A avec la tangente unitaire T et arrive en B. */
function bulgeFromTangent(a: Pt, t: Pt, b: Pt): number {
  const cx = b.x - a.x;
  const cy = b.y - a.y;
  const phi = Math.atan2(t.x * cy - t.y * cx, t.x * cx + t.y * cy);
  return Math.tan(phi / 2);
}

function unit(x: number, y: number): Pt {
  const L = Math.hypot(x, y);
  return L > 0 ? { x: x / L, y: y / L } : { x: 1, y: 0 };
}

/**
 * Biarc de P0 (tangente T0) à P1 (tangente T1), à paramètres égaux : deux arcs tangents entre eux.
 * Renvoie les deux sommets (P0 et le point de jonction) avec leurs bombés, ou null s'il n'existe pas.
 */
export function biarc(p0: Pt, t0: Pt, p1: Pt, t1: Pt): [PathVertex, PathVertex] | null {
  const vx = p1.x - p0.x;
  const vy = p1.y - p0.y;
  const vv = vx * vx + vy * vy;
  if (vv === 0) return null;
  const tx = t0.x + t1.x;
  const ty = t0.y + t1.y;
  const vt = vx * tx + vy * ty;
  const denom = 2 * (1 - (t0.x * t1.x + t0.y * t1.y));
  let d: number;
  if (Math.abs(denom) < 1e-12) {
    const vt1 = vx * t1.x + vy * t1.y;
    if (Math.abs(vt1) < 1e-12 * Math.sqrt(vv)) return null;
    d = vv / (4 * vt1);
  } else {
    d = (-vt + Math.sqrt(vt * vt + denom * vv)) / denom;
  }
  if (!(d > 0) || !Number.isFinite(d)) return null;
  const q0 = { x: p0.x + d * t0.x, y: p0.y + d * t0.y };
  const q1 = { x: p1.x - d * t1.x, y: p1.y - d * t1.y };
  const m = { x: (q0.x + q1.x) / 2, y: (q0.y + q1.y) / 2 };
  const tm = unit(q1.x - q0.x, q1.y - q0.y);
  return [
    { x: p0.x, y: p0.y, bulge: bulgeFromTangent(p0, t0, m) },
    { x: m.x, y: m.y, bulge: bulgeFromTangent(m, tm, p1) },
  ];
}

/** Tangente au cercle passant par a, b, c, prise en b (tangente de Bessel). */
export function besselTangent(a: Pt, b: Pt, c: Pt): Pt {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const wx = c.x - b.x;
  const wy = c.y - b.y;
  const u2 = ux * ux + uy * uy;
  const w2 = wx * wx + wy * wy;
  return unit(w2 * ux + u2 * wx, w2 * uy + u2 * wy);
}

/** Tangente en a du cercle passant par a, b, c (symétrique de celle en b par rapport à la corde ab). */
export function endTangent(a: Pt, b: Pt, c: Pt): Pt {
  const tb = besselTangent(a, b, c);
  const u = unit(b.x - a.x, b.y - a.y);
  const k = 2 * (tb.x * u.x + tb.y * u.y);
  return unit(k * u.x - tb.x, k * u.y - tb.y);
}

/** Angle (rad, 0 à π) dont la direction tourne au sommet b. */
function turning(a: Pt, b: Pt, c: Pt): number {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const wx = c.x - b.x;
  const wy = c.y - b.y;
  return Math.abs(Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy));
}

/** Sommets anguleux d'un contour fermé : virage net (> 8°) et bien plus fort qu'à un des voisins. */
export function sharpVertices(pts: readonly Pt[]): number[] {
  const n = pts.length;
  if (n < 4) return [];
  const turn = new Float64Array(n);
  for (let i = 0; i < n; i++) turn[i] = turning(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n]);
  const out: number[] = [];
  const minTurn = (8 * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const nb = Math.min(turn[(i - 1 + n) % n], turn[(i + 1) % n]);
    if (turn[i] > minTurn && turn[i] > 2.5 * nb) out.push(i);
  }
  return out;
}

/**
 * Remplace le contour fermé `pts` (sans point répété à la fin) par des arcs tangents :
 * chaque point d'origine est à moins de `tol` du résultat. Les sommets anguleux sont gardés.
 */
export function fitArcs(pts: readonly Pt[], tol: number): PathVertex[] {
  // Points confondus retirés.
  const clean: Pt[] = [];
  for (const p of pts) {
    const q = clean[clean.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) > 1e-12 * (Math.abs(p.x) + Math.abs(p.y) + 1)) clean.push(p);
  }
  while (clean.length > 1) {
    const a = clean[0];
    const b = clean[clean.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) > 1e-12 * (Math.abs(a.x) + Math.abs(a.y) + 1)) break;
    clean.pop();
  }
  const n = clean.length;
  if (n < 3) return clean.map((p) => ({ ...p, bulge: 0 }));
  const P = (i: number) => clean[((i % n) + n) % n];

  // Morceaux lisses entre deux sommets anguleux (ou deux moitiés si le contour est lisse partout).
  const sharp = sharpVertices(clean);
  const breaks = sharp.length >= 1 ? sharp : [0, n >> 1];
  if (breaks.length === 1) breaks.push(breaks[0] + (n >> 1));
  const isSharp = new Set(sharp);
  const tangentAt = (i: number, side: 'start' | 'end'): Pt => {
    const k = ((i % n) + n) % n;
    if (!isSharp.has(k)) return besselTangent(P(i - 1), P(i), P(i + 1));
    if (side === 'start') return endTangent(P(i), P(i + 1), P(i + 2));
    const t = endTangent(P(i), P(i - 1), P(i - 2));
    return { x: -t.x, y: -t.y };
  };

  const out: PathVertex[] = [];
  const fit = (i0: number, i1: number, t0: Pt, t1: Pt, depth: number): void => {
    const a = P(i0);
    const b = P(i1);
    if (i1 - i0 === 1) {
      const ba = biarc(a, t0, b, t1);
      // Un seul intervalle : biarc s'il reste près de la corde, sinon segment.
      if (ba && depth > 0 && Math.abs(ba[0].bulge) < 0.2 && Math.abs(ba[1].bulge) < 0.2) out.push(ba[0], ba[1]);
      else out.push({ x: a.x, y: a.y, bulge: 0 });
      return;
    }
    const ba = biarc(a, t0, b, t1);
    if (ba) {
      let worst = 0;
      for (let k = i0 + 1; k < i1 && worst <= tol; k++) {
        const q = P(k);
        worst = Math.max(worst, Math.min(distanceToPiece(q, ba[0], ba[1], ba[0].bulge), distanceToPiece(q, ba[1], b, ba[1].bulge)));
      }
      if (worst <= tol) {
        out.push(ba[0], ba[1]);
        return;
      }
    }
    const m = (i0 + i1) >> 1;
    const tm = besselTangent(P(m - 1), P(m), P(m + 1));
    fit(i0, m, t0, tm, depth + 1);
    fit(m, i1, tm, t1, depth + 1);
  };
  const sorted = [...breaks].sort((p, q) => p - q);
  for (let j = 0; j < sorted.length; j++) {
    const i0 = sorted[j];
    const i1 = j + 1 < sorted.length ? sorted[j + 1] : sorted[0] + n;
    fit(i0, i1, tangentAt(i0, 'start'), tangentAt(i1, 'end'), 0);
  }
  return out;
}

/** Contour en segments droits (bombés nuls). */
export function polylinePath(pts: readonly Pt[]): PathVertex[] {
  return pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));
}

/** Aire signée d'un contour fermé (> 0 sens trigo), arcs compris. */
export function signedArea(path: readonly PathVertex[]): number {
  const n = path.length;
  let A = 0;
  for (let i = 0; i < n; i++) {
    const a = path[i];
    const b = path[(i + 1) % n];
    A += (a.x * b.y - b.x * a.y) / 2;
    const g = bulgeArc(a, b, a.bulge);
    // Segment circulaire entre la corde et l'arc.
    if (g) A += ((g.r * g.r) / 2) * (g.sweep - Math.sin(g.sweep));
  }
  return A;
}

/** Contour parcouru dans l'autre sens (les bombés changent de signe et de sommet). */
export function reversePath(path: readonly PathVertex[]): PathVertex[] {
  const n = path.length;
  const out: PathVertex[] = [];
  for (let k = 0; k < n; k++) {
    const i = (n - k) % n;
    const prev = path[(i - 1 + n) % n];
    out.push({ x: path[i].x, y: path[i].y, bulge: -prev.bulge });
  }
  return out;
}
