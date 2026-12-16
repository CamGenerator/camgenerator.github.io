/**
 * Export STEP (V6) écrit à la main, sans bibliothèque : solide exact (B-rep) de la came extrudée.
 *
 * - Profil réel découpé aux sommets anguleux (et en 4 morceaux s'il est lisse partout) ; chaque
 *   morceau lisse devient une **B-spline cubique** (interpolation, tangentes imposées aux bouts,
 *   donc raccords tangents entre morceaux) avec le moins de points de contrôle possible pour rester
 *   à moins de la tolérance ; une marche radiale (saut de la loi) devient un segment droit.
 * - Alésage aux cotes exactes : arcs de cercle (cylindres) et segments (plans) ; un cercle complet
 *   est coupé en deux demi-cercles.
 * - Faces : dessous (z = 0), dessus (z = t), une face latérale par morceau (surface d'extrusion
 *   de la B-spline, plan ou cylindre). Chaque arête appartient à exactement deux faces.
 * - Fichier AP214 (« automotive_design »), unité mm, lu par Fusion 360, SolidWorks, CATIA, FreeCAD…
 */

import { besselTangent, bulgeArc, endTangent, sharpVertices, type PathVertex, type Pt } from './arcs';
import type { ShapeCircle, ShapePath } from './bore';

// ---------- B-splines cubiques ----------

export interface BSpline {
  /** Degré 3, nœuds « serrés » aux bouts : knots = valeurs distinctes, mults = multiplicités */
  ctrl: Pt[];
  knots: number[];
  mults: number[];
}

/** Vecteur de nœuds complet. */
function fullKnots(b: BSpline): number[] {
  const U: number[] = [];
  b.knots.forEach((k, i) => {
    for (let m = 0; m < b.mults[i]; m++) U.push(k);
  });
  return U;
}

/** Point de la B-spline au paramètre u (algorithme de de Boor). */
export function evalBSpline(b: BSpline, u: number): Pt {
  const U = fullKnots(b);
  const p = 3;
  const n = b.ctrl.length - 1;
  u = Math.max(U[p], Math.min(U[n + 1], u));
  let s = p;
  while (s < n && u >= U[s + 1]) s++;
  const d = Array.from({ length: p + 1 }, (_, j) => ({ ...b.ctrl[s - p + j] }));
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = s - p + j;
      const den = U[i + p - r + 1] - U[i];
      const a = den > 0 ? (u - U[i]) / den : 0;
      d[j] = { x: (1 - a) * d[j - 1].x + a * d[j].x, y: (1 - a) * d[j - 1].y + a * d[j].y };
    }
  }
  return d[p];
}

/** Fonctions de base non nulles N_{s−3..s} au paramètre u (s = intervalle de nœuds). */
function basis(U: number[], s: number, u: number): number[] {
  const p = 3;
  const N = [1, 0, 0, 0];
  const left = [0, 0, 0, 0];
  const right = [0, 0, 0, 0];
  for (let j = 1; j <= p; j++) {
    left[j] = u - U[s + 1 - j];
    right[j] = U[s + j] - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const den = right[r + 1] + left[j - r];
      const tmp = den !== 0 ? N[r] / den : 0;
      N[r] = saved + right[r + 1] * tmp;
      saved = left[j - r] * tmp;
    }
    N[j] = saved;
  }
  return N;
}

/**
 * B-spline cubique passant par les points Q (paramètres en longueur de corde), avec les dérivées
 * D0 et D1 imposées aux bouts (par rapport au paramètre u ∈ [0, 1]). n + 3 points de contrôle.
 */
export function interpolateBSpline(Q: readonly Pt[], D0: Pt, D1: Pt): { spline: BSpline; params: number[] } {
  const n = Q.length - 1;
  const params = [0];
  let total = 0;
  for (let k = 1; k <= n; k++) {
    total += Math.hypot(Q[k].x - Q[k - 1].x, Q[k].y - Q[k - 1].y);
    params.push(total);
  }
  for (let k = 0; k <= n; k++) params[k] = total > 0 ? params[k] / total : k / n;
  params[n] = 1;
  const U = [0, 0, 0, 0, ...params.slice(1, n), 1, 1, 1, 1];
  const m = n + 3; // nombre de points de contrôle
  // Système en bande (largeur 3 de chaque côté), sans pivot (matrice de collocation totalement positive).
  const W = 3;
  const A = Array.from({ length: m }, () => new Float64Array(2 * W + 1));
  const bx = new Float64Array(m);
  const by = new Float64Array(m);
  const set = (row: number, col: number, v: number) => {
    A[row][col - row + W] = v;
  };
  set(0, 0, 1);
  bx[0] = Q[0].x;
  by[0] = Q[0].y;
  const h0 = params[1] / 3;
  set(1, 0, -1);
  set(1, 1, 1);
  bx[1] = h0 * D0.x;
  by[1] = h0 * D0.y;
  for (let k = 1; k < n; k++) {
    const u = params[k];
    let s = 3;
    while (s < m - 1 && u >= U[s + 1]) s++;
    const N = basis(U, s, u);
    for (let j = 0; j < 4; j++) if (N[j] !== 0) set(k + 1, s - 3 + j, N[j]);
    bx[k + 1] = Q[k].x;
    by[k + 1] = Q[k].y;
  }
  const h1 = (1 - params[n - 1]) / 3;
  set(m - 2, m - 2, -1);
  set(m - 2, m - 1, 1);
  bx[m - 2] = h1 * D1.x;
  by[m - 2] = h1 * D1.y;
  set(m - 1, m - 1, 1);
  bx[m - 1] = Q[n].x;
  by[m - 1] = Q[n].y;
  // Élimination.
  const get = (row: number, col: number) => (Math.abs(col - row) <= W ? A[row][col - row + W] : 0);
  for (let j = 0; j < m; j++) {
    const piv = get(j, j);
    for (let i = j + 1; i <= Math.min(m - 1, j + W); i++) {
      const f = get(i, j) / piv;
      if (f === 0) continue;
      for (let c = j; c <= Math.min(m - 1, j + W); c++) A[i][c - i + W] -= f * get(j, c);
      bx[i] -= f * bx[j];
      by[i] -= f * by[j];
    }
  }
  const ctrl: Pt[] = new Array(m);
  for (let i = m - 1; i >= 0; i--) {
    let sx = bx[i];
    let sy = by[i];
    for (let c = i + 1; c <= Math.min(m - 1, i + W); c++) {
      sx -= get(i, c) * ctrl[c].x;
      sy -= get(i, c) * ctrl[c].y;
    }
    ctrl[i] = { x: sx / get(i, i), y: sy / get(i, i) };
  }
  const knots = [0, ...params.slice(1, n), 1];
  const mults = knots.map((_, i) => (i === 0 || i === knots.length - 1 ? 4 : 1));
  return { spline: { ctrl, knots, mults }, params };
}

/** Distance d'un point à la B-spline, en partant du paramètre u0 (quelques pas de Newton). */
function distanceNear(b: BSpline, q: Pt, u0: number): number {
  let u = u0;
  const h = 1e-7;
  for (let it = 0; it < 6; it++) {
    const p = evalBSpline(b, u);
    const p1 = evalBSpline(b, u + h);
    const p0 = evalBSpline(b, u - h);
    const tx = (p1.x - p0.x) / (2 * h);
    const ty = (p1.y - p0.y) / (2 * h);
    const t2 = tx * tx + ty * ty;
    if (!(t2 > 0)) break;
    const du = ((q.x - p.x) * tx + (q.y - p.y) * ty) / t2;
    u = Math.max(0, Math.min(1, u + du));
    if (Math.abs(du) < 1e-12) break;
  }
  const p = evalBSpline(b, u);
  return Math.hypot(q.x - p.x, q.y - p.y);
}

/**
 * B-spline d'un morceau lisse : interpolation d'un point sur `stride`, le plus grand pas qui garde
 * tous les points à moins de `tol`. Tangentes unitaires t0, t1 imposées aux bouts.
 */
export function fitBSpline(pts: readonly Pt[], t0: Pt, t1: Pt, tol: number): { spline: BSpline; error: number } {
  const n = pts.length - 1;
  let L = 0;
  for (let k = 1; k <= n; k++) L += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  const D0 = { x: t0.x * L, y: t0.y * L };
  const D1 = { x: t1.x * L, y: t1.y * L };
  const attempt = (stride: number) => {
    const idx: number[] = [];
    for (let k = 0; k < n; k += stride) idx.push(k);
    idx.push(n);
    // Ne pas laisser un dernier intervalle minuscule.
    if (idx.length > 2 && n - idx[idx.length - 2] < stride / 2) idx.splice(idx.length - 2, 1);
    const { spline, params } = interpolateBSpline(
      idx.map((k) => pts[k]),
      D0,
      D1,
    );
    // Écart aux points sautés (paramètre de départ : interpolé le long de la corde).
    let err = 0;
    for (let a = 0; a + 1 < idx.length; a++) {
      const k0 = idx[a];
      const k1 = idx[a + 1];
      let seg = 0;
      const cum = [0];
      for (let k = k0 + 1; k <= k1; k++) {
        seg += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
        cum.push(seg);
      }
      for (let k = k0 + 1; k < k1; k++) {
        const u = params[a] + (seg > 0 ? cum[k - k0] / seg : 0) * (params[a + 1] - params[a]);
        err = Math.max(err, distanceNear(spline, pts[k], u));
      }
    }
    return { spline, error: err };
  };
  let best = attempt(1);
  let fails = 0;
  for (const stride of [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128]) {
    if (stride * 2 > n) break;
    const r = attempt(stride);
    if (r.error <= tol) {
      best = r;
      fails = 0;
    } else if (++fails >= 2) break;
  }
  return best;
}

// ---------- Contour de la came en morceaux ----------

export type ProfilePiece = { kind: 'line'; a: Pt; b: Pt } | { kind: 'bspline'; a: Pt; b: Pt; spline: BSpline; error: number };

/** Profil réel (sens trigo, fermé sans point répété) → morceaux droits ou B-splines. */
export function profilePieces(loop: readonly Pt[], tol: number): ProfilePiece[] {
  const n = loop.length;
  const P = (i: number) => loop[((i % n) + n) % n];
  const sharp = sharpVertices(loop);
  const isSharp = new Set(sharp);
  let breaks = [...sharp].sort((a, b) => a - b);
  if (breaks.length === 0) breaks = [0, Math.round(n / 4), Math.round(n / 2), Math.round((3 * n) / 4)];
  else if (breaks.length === 1) breaks.push(breaks[0] + Math.round(n / 2));
  const tangent = (i: number, side: 'start' | 'end'): Pt => {
    if (!isSharp.has(((i % n) + n) % n)) return besselTangent(P(i - 1), P(i), P(i + 1));
    if (side === 'start') return endTangent(P(i), P(i + 1), P(i + 2));
    const t = endTangent(P(i), P(i - 1), P(i - 2));
    return { x: -t.x, y: -t.y };
  };
  const out: ProfilePiece[] = [];
  for (let j = 0; j < breaks.length; j++) {
    const i0 = breaks[j];
    const i1 = j + 1 < breaks.length ? breaks[j + 1] : breaks[0] + n;
    const a = P(i0);
    const b = P(i1);
    if (i1 - i0 === 1) {
      out.push({ kind: 'line', a, b });
      continue;
    }
    const pts: Pt[] = [];
    for (let k = i0; k <= i1; k++) pts.push(P(k));
    const { spline, error } = fitBSpline(pts, tangent(i0, 'start'), tangent(i1, 'end'), tol);
    out.push({ kind: 'bspline', a, b, spline, error });
  }
  return out;
}

// ---------- Écriture STEP ----------

/** Réel au format STEP : toujours un point décimal, exposant en E. */
export function stepReal(x: number): string {
  if (!Number.isFinite(x) || Math.abs(x) < 1e-300) return '0.';
  const s = String(Number(x.toPrecision(15)));
  const [mant, exp] = s.split('e');
  const m = mant.includes('.') ? mant : `${mant}.`;
  return exp !== undefined ? `${m}E${exp}` : m;
}

interface V3 {
  x: number;
  y: number;
  z: number;
}

class StepWriter {
  private lines: string[] = [];
  private n = 0;
  add(def: string): number {
    this.n++;
    this.lines.push(`#${this.n}=${def};`);
    return this.n;
  }
  get body(): string {
    return this.lines.join('\n');
  }
  point(p: V3): number {
    return this.add(`CARTESIAN_POINT('',(${stepReal(p.x)},${stepReal(p.y)},${stepReal(p.z)}))`);
  }
  dir(x: number, y: number, z: number): number {
    const L = Math.hypot(x, y, z) || 1;
    return this.add(`DIRECTION('',(${stepReal(x / L)},${stepReal(y / L)},${stepReal(z / L)}))`);
  }
  axis(o: V3, z: [number, number, number], x: [number, number, number]): number {
    const po = this.point(o);
    const dz = this.dir(...z);
    const dx = this.dir(...x);
    return this.add(`AXIS2_PLACEMENT_3D('',#${po},#${dz},#${dx})`);
  }
}

/** Morceau 2D orienté d'une boucle (extérieur : sens trigo ; alésage : sens horaire). */
type Piece2D =
  | { kind: 'line'; a: Pt; b: Pt }
  | { kind: 'arc'; a: Pt; b: Pt; c: Pt; r: number; ccw: boolean }
  | { kind: 'bspline'; a: Pt; b: Pt; spline: BSpline };

/** Alésage en morceaux parcourus en sens horaire (la matière est alors à gauche, le trou à droite). */
export function borePieces(shape: ShapeCircle | ShapePath): Piece2D[] {
  let verts: PathVertex[];
  if ('r' in shape) {
    // Cercle : deux demi-cercles (sens trigo, inversés plus bas).
    verts = [
      { x: shape.cx + shape.r, y: shape.cy, bulge: 1 },
      { x: shape.cx - shape.r, y: shape.cy, bulge: 1 },
    ];
  } else verts = shape.vertices;
  // Sens horaire : ordre inversé, bombés de signe opposé et décalés.
  const n = verts.length;
  const rev: PathVertex[] = [];
  for (let i = 0; i < n; i++) {
    const v = verts[(n - i) % n];
    const prev = verts[(n - i - 1 + n) % n];
    rev.push({ x: v.x, y: v.y, bulge: -prev.bulge });
  }
  const out: Piece2D[] = [];
  for (let i = 0; i < n; i++) {
    const a = rev[i];
    const b = rev[(i + 1) % n];
    const g = bulgeArc(a, b, a.bulge);
    if (g) out.push({ kind: 'arc', a, b, c: { x: g.cx, y: g.cy }, r: g.r, ccw: g.sweep > 0 });
    else out.push({ kind: 'line', a, b });
  }
  return out;
}

export interface StepStats {
  splines: number;
  controlPoints: number;
  lines: number;
  arcs: number;
  faces: number;
  error: number;
}

/** Came à rainure (V6b) : paroi extérieure de la rainure (polygone fermé), rayon du plateau, profondeur (mm). */
export interface GrooveSolid {
  outer: readonly Pt[];
  plateR: number;
  depth: number;
}

/** Paroi latérale de z0 à z1 : morceaux parcourus avec la matière à gauche (normale sortante à droite). */
interface SideSpec {
  pieces: Piece2D[];
  z0: number;
  z1: number;
}
/** Face plane à la hauteur z (normale +z si up), bordée par le haut (z1) ou le bas (z0) de parois ; la première boucle est l'extérieure. */
interface CapSpec {
  z: number;
  up: boolean;
  loops: { side: number; at: 'z0' | 'z1' }[];
}

/**
 * Fichier STEP du solide : profil réel (polygone fermé, mm), forme exacte de l'alésage (ou null),
 * épaisseur t (mm), tolérance d'ajustement des B-splines (mm). Avec une rainure : plateau rond,
 * rainure de profondeur p entre le profil (paroi intérieure) et la paroi extérieure, fond plat.
 */
export function toStep(
  profile: readonly Pt[],
  bore: ShapeCircle | ShapePath | null,
  t: number,
  tol: number,
  meta: { name: string; date: Date },
  groove: GrooveSolid | null = null,
): { text: string; stats: StepStats } {
  const loop = cleanLoop(profile);
  const asPieces = (ps: ProfilePiece[]): Piece2D[] => ps.map((p) => (p.kind === 'line' ? p : { kind: 'bspline', a: p.a, b: p.b, spline: p.spline }));
  const fitted = profilePieces(loop, tol);
  const boreP = bore ? borePieces(bore) : [];
  const sides: SideSpec[] = [];
  const caps: CapSpec[] = [];
  const allFitted = [...fitted];
  let size = 0;
  for (const p of loop) size = Math.max(size, Math.hypot(p.x, p.y));
  if (!groove) {
    sides.push({ pieces: asPieces(fitted), z0: 0, z1: t });
    if (boreP.length) sides.push({ pieces: boreP, z0: 0, z1: t });
    const loops = (at: 'z0' | 'z1') => (boreP.length ? [{ side: 0, at }, { side: 1, at }] : [{ side: 0, at }]);
    caps.push({ z: t, up: true, loops: loops('z1') }, { z: 0, up: false, loops: loops('z0') });
  } else {
    const zf = t - groove.depth;
    const R = groove.plateR;
    size = Math.max(size, R);
    const O = { x: 0, y: 0 };
    const plate: Piece2D[] = [
      { kind: 'arc', a: { x: R, y: 0 }, b: { x: -R, y: 0 }, c: O, r: R, ccw: true },
      { kind: 'arc', a: { x: -R, y: 0 }, b: { x: R, y: 0 }, c: O, r: R, ccw: true },
    ];
    // Paroi extérieure parcourue en sens horaire : la couronne (matière) est à gauche.
    const wall = profilePieces(cleanLoop(groove.outer).reverse(), tol);
    allFitted.push(...wall);
    sides.push({ pieces: plate, z0: 0, z1: t }); // 0 : plateau
    sides.push({ pieces: asPieces(wall), z0: zf, z1: t }); // 1 : paroi extérieure de la rainure
    sides.push({ pieces: asPieces(fitted), z0: zf, z1: t }); // 2 : paroi intérieure (profil réel)
    if (boreP.length) sides.push({ pieces: boreP, z0: 0, z1: t }); // 3 : alésage
    const hole = (at: 'z0' | 'z1') => (boreP.length ? [{ side: 3, at }] : []);
    caps.push(
      { z: 0, up: false, loops: [{ side: 0, at: 'z0' }, ...hole('z0')] },
      { z: t, up: true, loops: [{ side: 0, at: 'z1' }, { side: 1, at: 'z1' }] },
      { z: zf, up: true, loops: [{ side: 1, at: 'z0' }, { side: 2, at: 'z0' }] },
      { z: t, up: true, loops: [{ side: 2, at: 'z1' }, ...hole('z1')] },
    );
  }
  const error = Math.max(0, ...allFitted.map((p) => (p.kind === 'bspline' ? p.error : 0)));
  const w = new StepWriter();
  const Z: [number, number, number] = [0, 0, 1];

  // Contexte, unités, produit.
  const app = w.add("APPLICATION_CONTEXT('automotive design')");
  w.add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${app})`);
  const pctx = w.add(`PRODUCT_CONTEXT('',#${app},'mechanical')`);
  const prod = w.add(`PRODUCT('${meta.name}','${meta.name}','',(#${pctx}))`);
  w.add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#${prod}))`);
  const pdf = w.add(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
  const pdctx = w.add(`PRODUCT_DEFINITION_CONTEXT('part definition',#${app},'design')`);
  const pd = w.add(`PRODUCT_DEFINITION('design','',#${pdf},#${pdctx})`);
  const pds = w.add(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
  const mm = w.add('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))');
  const rad = w.add('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
  const sr = w.add('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
  const unc = w.add(
    `UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(${stepReal(Math.max(1e-7, 1e-9 * size))}),#${mm},'distance_accuracy_value','confusion accuracy')`,
  );
  const ctx = w.add(
    `(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#${mm},#${rad},#${sr}))REPRESENTATION_CONTEXT('Came',''))`,
  );

  // Sommets et arêtes verticales, communs aux faces voisines.
  const vertexCache = new Map<string, number>();
  const vertex = (x: number, y: number, z: number): number => {
    const key = `${x},${y},${z}`;
    let v = vertexCache.get(key);
    if (v === undefined) {
      v = w.add(`VERTEX_POINT('',#${w.point({ x, y, z })})`);
      vertexCache.set(key, v);
    }
    return v;
  };
  type Node = { b: number; t: number; vert: number };
  const nodeCache = new Map<string, Node>();
  const node = (p: Pt, z0: number, z1: number): Node => {
    const key = `${p.x},${p.y},${z0},${z1}`;
    const hit = nodeCache.get(key);
    if (hit) return hit;
    const vb = vertex(p.x, p.y, z0);
    const vt = vertex(p.x, p.y, z1);
    const line = w.add(`LINE('',#${w.point({ x: p.x, y: p.y, z: z0 })},#${w.add(`VECTOR('',#${w.dir(0, 0, 1)},${stepReal(z1 - z0)})`)})`);
    const vert = w.add(`EDGE_CURVE('',#${vb},#${vt},#${line},.T.)`);
    const n = { b: vb, t: vt, vert };
    nodeCache.set(key, n);
    return n;
  };

  // Courbe d'un morceau à la hauteur z ; renvoie [courbe, même sens que le morceau].
  const curveAt = (pc: Piece2D, z: number): [number, boolean] => {
    if (pc.kind === 'line') {
      const dx = pc.b.x - pc.a.x;
      const dy = pc.b.y - pc.a.y;
      const v = w.add(`VECTOR('',#${w.dir(dx, dy, 0)},${stepReal(Math.hypot(dx, dy))})`);
      return [w.add(`LINE('',#${w.point({ x: pc.a.x, y: pc.a.y, z })},#${v})`), true];
    }
    if (pc.kind === 'arc') {
      const ax = w.axis({ x: pc.c.x, y: pc.c.y, z }, Z, [1, 0, 0]);
      return [w.add(`CIRCLE('',#${ax},${stepReal(pc.r)})`), pc.ccw];
    }
    const sp = pc.spline;
    const cps = sp.ctrl.map((q) => `#${w.point({ x: q.x, y: q.y, z })}`).join(',');
    return [
      w.add(
        `B_SPLINE_CURVE_WITH_KNOTS('',3,(${cps}),.UNSPECIFIED.,.F.,.F.,(${sp.mults.join(',')}),(${sp.knots.map(stepReal).join(',')}),.UNSPECIFIED.)`,
      ),
      true,
    ];
  };

  const oe = (e: number, f: boolean) => w.add(`ORIENTED_EDGE('',*,*,#${e},${f ? '.T.' : '.F.'})`);
  const faces: number[] = [];
  type Built = { bottom: number; top: number };
  const buildSide = (sd: SideSpec): Built[] => {
    const built: Built[] = [];
    for (const pc of sd.pieces) {
      const A = node(pc.a, sd.z0, sd.z1);
      const B = node(pc.b, sd.z0, sd.z1);
      const [cb, sb] = curveAt(pc, sd.z0);
      const [ct, stp] = curveAt(pc, sd.z1);
      const bottom = w.add(`EDGE_CURVE('',#${A.b},#${B.b},#${cb},${sb ? '.T.' : '.F.'})`);
      const top = w.add(`EDGE_CURVE('',#${A.t},#${B.t},#${ct},${stp ? '.T.' : '.F.'})`);
      // Face latérale : la matière est à gauche du sens de parcours, la normale sortante à droite.
      let surf: number;
      let sense = true;
      if (pc.kind === 'line') {
        const dx = pc.b.x - pc.a.x;
        const dy = pc.b.y - pc.a.y;
        surf = w.add(`PLANE('',#${w.axis({ x: pc.a.x, y: pc.a.y, z: sd.z0 }, [dy, -dx, 0], [dx, dy, 0])})`);
      } else if (pc.kind === 'arc') {
        surf = w.add(`CYLINDRICAL_SURFACE('',#${w.axis({ x: pc.c.x, y: pc.c.y, z: sd.z0 }, Z, [1, 0, 0])},${stepReal(pc.r)})`);
        // Normale du cylindre : en s'éloignant de l'axe ; parcours trigo → la droite est à l'extérieur du cercle.
        sense = pc.ccw;
      } else {
        const v = w.add(`VECTOR('',#${w.dir(0, 0, 1)},${stepReal(sd.z1 - sd.z0)})`);
        surf = w.add(`SURFACE_OF_LINEAR_EXTRUSION('',#${cb},#${v})`);
      }
      const lp = w.add(`EDGE_LOOP('',(#${oe(bottom, true)},#${oe(B.vert, true)},#${oe(top, false)},#${oe(A.vert, false)}))`);
      const fb = w.add(`FACE_OUTER_BOUND('',#${lp},.T.)`);
      faces.push(w.add(`ADVANCED_FACE('',(#${fb}),#${surf},${sense ? '.T.' : '.F.'})`));
      built.push({ bottom, top });
    }
    return built;
  };
  const builtSides = sides.map(buildSide);

  // Faces planes : en haut d'une paroi, ses arêtes dans l'ordre ; en bas, à rebours.
  for (const cap of caps) {
    const bounds = cap.loops.map((l, i) => {
      const b = builtSides[l.side];
      const edges = l.at === 'z1' ? b.map((e) => `#${oe(e.top, true)}`) : [...b].reverse().map((e) => `#${oe(e.bottom, false)}`);
      const lp = w.add(`EDGE_LOOP('',(${edges.join(',')}))`);
      return `#${w.add(`${i === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',#${lp},.T.)`)}`;
    });
    const plane = w.add(`PLANE('',#${w.axis({ x: 0, y: 0, z: cap.z }, Z, [1, 0, 0])})`);
    faces.push(w.add(`ADVANCED_FACE('',(${bounds.join(',')}),#${plane},${cap.up ? '.T.' : '.F.'})`));
  }

  const shell = w.add(`CLOSED_SHELL('',(${faces.map((f) => `#${f}`).join(',')}))`);
  const solid = w.add(`MANIFOLD_SOLID_BREP('${meta.name}',#${shell})`);
  const origin = w.axis({ x: 0, y: 0, z: 0 }, Z, [1, 0, 0]);
  const rep = w.add(`ADVANCED_BREP_SHAPE_REPRESENTATION('${meta.name}',(#${solid},#${origin}),#${ctx})`);
  w.add(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${rep})`);

  const iso = meta.date.toISOString().slice(0, 19);
  const text = [
    'ISO-10303-21;',
    'HEADER;',
    groove ? "FILE_DESCRIPTION(('Came a rainure - Cam Generator'),'2;1');" : "FILE_DESCRIPTION(('Came extrudee - Cam Generator'),'2;1');",
    `FILE_NAME('${meta.name}.step','${iso}',(''),(''),'Cam Generator','Cam Generator','');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
    'ENDSEC;',
    'DATA;',
    w.body,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');
  const all = sides.flatMap((sd) => sd.pieces);
  const splines = all.filter((p) => p.kind === 'bspline') as Extract<Piece2D, { kind: 'bspline' }>[];
  return {
    text,
    stats: {
      splines: splines.length,
      controlPoints: splines.reduce((n, p) => n + p.spline.ctrl.length, 0),
      lines: all.filter((p) => p.kind === 'line').length,
      arcs: all.filter((p) => p.kind === 'arc').length,
      faces: faces.length,
      error,
    },
  };
}

/** Contour fermé : points confondus retirés, sens trigo. */
function cleanLoop(pts: readonly Pt[]): Pt[] {
  let size = 0;
  for (const p of pts) size = Math.max(size, Math.hypot(p.x, p.y));
  const eps = 1e-12 * Math.max(size, 1e-300);
  const out: Pt[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) > eps) out.push({ x: p.x, y: p.y });
  }
  while (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= eps) out.pop();
  let area = 0;
  for (let i = 0; i < out.length; i++) area += out[i].x * out[(i + 1) % out.length].y - out[(i + 1) % out.length].x * out[i].y;
  if (area < 0) out.reverse();
  return out;
}
