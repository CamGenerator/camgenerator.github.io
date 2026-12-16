/**
 * Propriétés de masse (V5b) d'une came pleine d'épaisseur constante t.
 *
 * Intégrales de surface calculées sur le contour (théorème de Green), exactes pour un contour
 * fait de segments et d'arcs de cercle :
 *   A = ∬ dA,  S_x = ∬ x dA,  S_y = ∬ y dA,  J = ∬ (x² + y²) dA   (par rapport à l'axe de rotation, à l'origine).
 * Segment P0 → P1, avec c = x0·y1 − x1·y0 :
 *   A += c/2,  S_x += c (x0 + x1)/6,  S_y += c (y0 + y1)/6,  J += c (x0² + x0x1 + x1² + y0² + y0y1 + y1²)/12.
 * Arc : la corde, plus (ou moins, selon le sens) le segment circulaire entre la corde et l'arc
 * (demi-angle φ, rayon r) : aire r²(2φ − sin 2φ)/2, centre de gravité à 4r sin³φ / (3(2φ − sin 2φ))
 * du centre, moment polaire au centre r⁴φ/2 − r⁴ sin 2φ (2 + cos 2φ)/12 (secteur − triangle).
 * Came : profil réel (polygone) moins l'alésage (forme exacte).
 * Unités : mm, kg/m³ → kg, kg·mm².
 */

import { bulgeArc, pointOnPiece, type PathVertex, type Pt } from './arcs';
import type { ShapeCircle, ShapePath } from './bore';

/** Intégrales de surface (orientées : négatives pour un contour parcouru en sens horaire). */
export interface AreaProps {
  A: number;
  Sx: number;
  Sy: number;
  J: number;
}

const ZERO: AreaProps = { A: 0, Sx: 0, Sy: 0, J: 0 };

function addSegment(acc: AreaProps, x0: number, y0: number, x1: number, y1: number): void {
  const c = x0 * y1 - x1 * y0;
  acc.A += c / 2;
  acc.Sx += (c * (x0 + x1)) / 6;
  acc.Sy += (c * (y0 + y1)) / 6;
  acc.J += (c * (x0 * x0 + x0 * x1 + x1 * x1 + y0 * y0 + y0 * y1 + y1 * y1)) / 12;
}

/** Polygone fermé (dernier point relié au premier). */
export function polygonProps(pts: readonly Pt[]): AreaProps {
  const acc = { ...ZERO };
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    addSegment(acc, a.x, a.y, b.x, b.y);
  }
  return acc;
}

/** Contour fermé fait de segments et d'arcs (bombés), exact. */
export function pathProps(path: readonly PathVertex[]): AreaProps {
  const acc = { ...ZERO };
  const n = path.length;
  for (let i = 0; i < n; i++) {
    const a = path[i];
    const b = path[(i + 1) % n];
    addSegment(acc, a.x, a.y, b.x, b.y);
    const g = bulgeArc(a, b, a.bulge);
    if (!g) continue;
    const phi = Math.abs(g.sweep) / 2;
    const r = g.r;
    const s2 = Math.sin(2 * phi);
    const area = (r * r * (2 * phi - s2)) / 2;
    if (!(area > 0)) continue;
    const mid = pointOnPiece(a, b, a.bulge, 0.5);
    const ux = (mid.x - g.cx) / r;
    const uy = (mid.y - g.cy) / r;
    const d = (4 * r * Math.sin(phi) ** 3) / (3 * (2 * phi - s2));
    const jc = (r ** 4 * phi) / 2 - (r ** 4 * s2 * (2 + Math.cos(2 * phi))) / 12;
    const gx = g.cx + d * ux;
    const gy = g.cy + d * uy;
    // Moment polaire ramené à l'origine : J_O = J_C + 2 C·(A d u) + A |C|².
    const jo = jc + 2 * area * d * (g.cx * ux + g.cy * uy) + area * (g.cx * g.cx + g.cy * g.cy);
    const sign = Math.sign(a.bulge);
    acc.A += sign * area;
    acc.Sx += sign * area * gx;
    acc.Sy += sign * area * gy;
    acc.J += sign * jo;
  }
  return acc;
}

/** Disque plein. */
export function circleProps(c: ShapeCircle): AreaProps {
  const A = Math.PI * c.r * c.r;
  return { A, Sx: A * c.cx, Sy: A * c.cy, J: (A * c.r * c.r) / 2 + A * (c.cx * c.cx + c.cy * c.cy) };
}

/** Intégrales d'une forme, rendues positives (sens trigo). */
export function shapeProps(shape: ShapeCircle | ShapePath | readonly Pt[]): AreaProps {
  const p = Array.isArray(shape)
    ? polygonProps(shape as readonly Pt[])
    : 'r' in (shape as ShapeCircle | ShapePath)
      ? circleProps(shape as ShapeCircle)
      : pathProps((shape as ShapePath).vertices);
  return p.A < 0 ? { A: -p.A, Sx: -p.Sx, Sy: -p.Sy, J: -p.J } : p;
}

// ---------- Matières ----------

export interface Material {
  id: string;
  label: string;
  /** Masse volumique (kg/m³) */
  rho: number;
}

/** Masses volumiques usuelles (pièce pleine ; une pièce imprimée à remplissage partiel est plus légère). */
export const MATERIALS: readonly Material[] = [
  { id: 'pla', label: 'PLA (impression 3D)', rho: 1240 },
  { id: 'petg', label: 'PETG (impression 3D)', rho: 1270 },
  { id: 'abs', label: 'ABS', rho: 1050 },
  { id: 'pa6', label: 'Nylon PA6', rho: 1140 },
  { id: 'pom', label: 'POM (Delrin)', rho: 1410 },
  { id: 'mdf', label: 'Bois (MDF, contreplaqué)', rho: 750 },
  { id: 'alu', label: 'Aluminium', rho: 2700 },
  { id: 'steel', label: 'Acier', rho: 7850 },
  { id: 'inox', label: 'Acier inoxydable', rho: 7930 },
  { id: 'cast', label: 'Fonte grise', rho: 7200 },
  { id: 'brass', label: 'Laiton', rho: 8500 },
  { id: 'bronze', label: 'Bronze', rho: 8800 },
  { id: 'ti', label: 'Titane (TA6V)', rho: 4430 },
];

export function materialById(id: string): Material | undefined {
  return MATERIALS.find((m) => m.id === id);
}

// ---------- Came ----------

export interface MassProps {
  /** Aire de la face (mm²) et volume (mm³) */
  area: number;
  volume: number;
  /** Masse (kg) */
  mass: number;
  /** Centre de masse (mm), came au repos (θ = 0), axe de rotation à l'origine */
  xG: number;
  yG: number;
  /** Excentricité e = |OG| (mm) et balourd m·e (kg·mm) */
  e: number;
  unbalance: number;
  /** Moments d'inertie autour de l'axe de rotation et autour de l'axe parallèle passant par G (kg·mm²) */
  Iz: number;
  IG: number;
}

/**
 * Propriétés de masse d'une came pleine : profil réel (polygone fermé) moins l'alésage,
 * épaisseur t (mm), masse volumique rho (kg/m³). Null si le profil n'a pas d'aire.
 * Came à rainure (V6b) : plateau rond de rayon plateR moins l'alésage sur toute l'épaisseur,
 * moins la rainure (entre le profil et la paroi extérieure) sur sa profondeur ; `area` est alors
 * l'aire du dessous (plateau − alésage).
 */
export function massProperties(
  profile: readonly Pt[],
  bore: ShapeCircle | ShapePath | null,
  thickness: number,
  rho: number,
  groove: { outer: readonly Pt[]; plateR: number; depth: number } | null = null,
): MassProps | null {
  const hole = bore ? shapeProps(bore) : ZERO;
  const face = groove ? shapeProps({ cx: 0, cy: 0, r: groove.plateR }) : shapeProps(profile);
  const A = face.A - hole.A;
  if (!(A > 0) || !(thickness > 0) || !(rho > 0)) return null;
  // Intégrales pondérées par l'épaisseur (mm³, mm⁴, mm⁵).
  let V = thickness * A;
  let Sx = thickness * (face.Sx - hole.Sx);
  let Sy = thickness * (face.Sy - hole.Sy);
  let J = thickness * (face.J - hole.J);
  if (groove) {
    const out = shapeProps(groove.outer);
    const inn = shapeProps(profile);
    const p = Math.max(0, Math.min(thickness, groove.depth));
    V -= p * (out.A - inn.A);
    Sx -= p * (out.Sx - inn.Sx);
    Sy -= p * (out.Sy - inn.Sy);
    J -= p * (out.J - inn.J);
  }
  if (!(V > 0)) return null;
  const k = rho * 1e-9; // kg par mm³
  const xG = Sx / V;
  const yG = Sy / V;
  const e = Math.hypot(xG, yG);
  const mass = k * V;
  const Iz = k * J;
  return { area: A, volume: V, mass, xG, yG, e, unbalance: mass * e, Iz, IG: Iz - mass * e * e };
}
