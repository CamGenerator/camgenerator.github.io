/**
 * Formes de l'axe (alésage) de la came, aux cotes exactes : cercle, ou contour fait de segments
 * et d'arcs (bombés). Sert au dessin, à l'export et aux propriétés de masse.
 *
 * - `point`   : pas de trou, seulement le centre de rotation (à percer plus tard, ou came de démonstration) ;
 * - `round`   : alésage lisse Ø D ;
 * - `flat`    : méplat (arbre « en D »), cote sur plat `across` mesurée du plat au côté opposé ;
 * - `dflat`   : double méplat (arbre « DD »), `across` = distance entre les deux plats ;
 * - `key`     : rainure de clavette (largeur `keyW`, profondeur `keyT` dans le moyeu) ;
 * - `polygon` : polygone régulier à `sides` côtés, D = cote sur plats (Ø du cercle inscrit).
 * Les méplats, la clavette et un côté du polygone sont tournés vers l'angle polaire ψ (repère 0°).
 */

import { TWO_PI } from './angles';
import { pointOnPiece, bulgeArc, type PathVertex, type Pt } from './arcs';
import type { Bore } from './cam';

export interface ShapeCircle {
  cx: number;
  cy: number;
  r: number;
}

export interface ShapePath {
  /** Sommets dans le sens trigo ; bulge = bombé du morceau qui part du sommet */
  vertices: PathVertex[];
  closed: boolean;
}

/** Nombre de côtés d'un axe polygonal : entier de 3 à 12, 6 par défaut. */
export function polygonSides(bore: Pick<Bore, 'sides'>): number {
  const n = Math.round(bore.sides ?? 6);
  return Number.isFinite(n) ? Math.max(3, Math.min(12, n)) : 6;
}

/** L'alésage a-t-il un trou ? (« point » ou diamètre nul : non) */
export function hasHole(bore: Bore): boolean {
  return bore.kind !== 'point' && bore.D > 0;
}

/** Contour exact de l'alésage (came au repos), ou null s'il n'y a pas de trou. */
export function boreShape(bore: Bore, psi: number): ShapeCircle | ShapePath | null {
  if (!hasHole(bore)) return null;
  const R = bore.D / 2;
  if (bore.kind === 'round') return { cx: 0, cy: 0, r: R };
  const c = Math.cos(psi);
  const s = Math.sin(psi);
  // Repère local : u le long de ψ, v perpendiculaire.
  const P = (u: number, v: number, bulge = 0): PathVertex => ({ x: u * c - v * s, y: u * s + v * c, bulge });
  if (bore.kind === 'flat') {
    // Plat à la distance d = cote − R de l'axe, côté ψ.
    const d = Math.max(-R * 0.999, Math.min(R, bore.across - R));
    if (d >= R) return { cx: 0, cy: 0, r: R };
    const a = Math.acos(d / R);
    const b = Math.tan((TWO_PI - 2 * a) / 4);
    return { closed: true, vertices: [P(d, R * Math.sin(a), b), P(d, -R * Math.sin(a))] };
  }
  if (bore.kind === 'dflat') {
    // Deux plats à ± d de l'axe, perpendiculaires à ψ.
    const d = Math.max(R * 0.001, Math.min(R, bore.across / 2));
    if (d >= R) return { cx: 0, cy: 0, r: R };
    const a = Math.acos(d / R);
    const h = R * Math.sin(a);
    const b = Math.tan((Math.PI - 2 * a) / 4);
    return { closed: true, vertices: [P(d, h, b), P(-d, h), P(-d, -h, b), P(d, -h)] };
  }
  if (bore.kind === 'polygon') {
    const n = polygonSides(bore);
    const Rc = R / Math.cos(Math.PI / n);
    const vertices: PathVertex[] = [];
    for (let k = 0; k < n; k++) {
      const t = Math.PI / n + (TWO_PI * k) / n;
      vertices.push(P(Rc * Math.cos(t), Rc * Math.sin(t)));
    }
    return { closed: true, vertices };
  }
  // Clavette : rainure vers ψ.
  const hw = Math.min(Math.max(0, bore.keyW) / 2, R * 0.999);
  const a = Math.asin(hw / R);
  const b = Math.tan((TWO_PI - 2 * a) / 4);
  const bottom = R + Math.max(0, bore.keyT);
  return {
    closed: true,
    vertices: [P(R * Math.cos(a), hw, b), P(R * Math.cos(a), -hw), P(bottom, -hw), P(bottom, hw)],
  };
}

/** Rayon maximal de l'alésage (fond de clavette, sommets du polygone), mesuré depuis l'axe. */
export function boreOuterRadius(bore: Bore): number {
  if (!hasHole(bore)) return 0;
  const R = bore.D / 2;
  if (bore.kind === 'key') return R + Math.max(0, bore.keyT);
  if (bore.kind === 'polygon') return R / Math.cos(Math.PI / polygonSides(bore));
  return R;
}

/**
 * Contour de l'alésage en polygone fermé (dernier point relié au premier), pour le dessin :
 * un cercle complet en `nArc` points, un arc en proportion de son angle.
 */
export function boreOutline(bore: Bore, psi: number, nArc = 144): Pt[] {
  const shape = boreShape(bore, psi);
  if (!shape) return [];
  if ('r' in shape) {
    const out: Pt[] = [];
    for (let k = 0; k < nArc; k++) {
      const t = psi + (TWO_PI * k) / nArc;
      out.push({ x: shape.cx + shape.r * Math.cos(t), y: shape.cy + shape.r * Math.sin(t) });
    }
    return out;
  }
  const v = shape.vertices;
  const out: Pt[] = [];
  for (let i = 0; i < v.length; i++) {
    const a = v[i];
    const b = v[(i + 1) % v.length];
    out.push({ x: a.x, y: a.y });
    const g = bulgeArc(a, b, a.bulge);
    if (!g) continue;
    const steps = Math.abs(g.sweep) > Math.PI ? nArc : Math.max(8, Math.ceil((nArc * Math.abs(g.sweep)) / TWO_PI));
    for (let k = 1; k < steps; k++) out.push(pointOnPiece(a, b, a.bulge, k / steps));
  }
  return out;
}

/** Nom court de la forme de l'axe, pour les textes. */
export function boreLabel(bore: Bore): string {
  switch (bore.kind) {
    case 'point':
      return 'axe : point (sans trou)';
    case 'round':
      return 'alésage lisse';
    case 'flat':
      return 'alésage à méplat';
    case 'dflat':
      return 'alésage à double méplat';
    case 'key':
      return 'alésage à clavette';
    case 'polygon':
      return `axe ${POLYGON_NAMES[polygonSides(bore)] ?? `à ${polygonSides(bore)} côtés`}`;
  }
}

/** Noms des polygones réguliers usuels. */
export const POLYGON_NAMES: Record<number, string> = {
  3: 'triangulaire',
  4: 'carré',
  5: 'pentagonal',
  6: 'hexagonal',
  8: 'octogonal',
};
