/**
 * Textes communs à l'éditeur et à l'écran Came : zones d'angles, raison du R0 minimal,
 * diamètre de base arrondi.
 */

import { radToDeg } from '../core/angles';
import type { FollowerKind, R0Constraint, Zone } from '../core/cam';
import { formatLength, formatNumber, lengthDecimals } from '../core/format';
import type { EditorState } from './store';
import { perMm } from './units';

/** Angle en degrés, sans décimale s'il est entier (au 0,1° près). */
function degText(rad: number): string {
  const d = Math.round(radToDeg(rad) * 10) / 10;
  const m = ((d % 360) + 360) % 360;
  return formatNumber(m, Number.isInteger(m) ? 0 : 1);
}

/** « 5–46°, 96–110° » ; une zone d'un seul échantillon : « 45° ». */
export function zonesText(zones: readonly Zone[], max = 6): string {
  if (zones.length === 0) return '';
  const parts = zones.slice(0, max).map((z) => {
    if (z.to - z.from < 1e-9) return `${degText(z.from)}°`;
    if (z.to - z.from >= 2 * Math.PI - 1e-9) return 'tout le tour';
    return `${degText(z.from)}–${degText(z.to)}°`;
  });
  if (zones.length > max) parts.push(`… (${zones.length} zones)`);
  return parts.join(', ');
}

/** Ce qui impose le R0 minimal. */
export function r0Reason(g: R0Constraint | null, follower: FollowerKind, groove = false): string {
  switch (g) {
    case 'alpha':
      return 'imposé par l’angle de pression';
    case 'wall':
      return 'imposé par la paroi autour de l’alésage';
    case 'curvature':
      if (follower === 'flat') return 'imposé par la courbure (pas de rebroussement)';
      return groove ? 'imposé par la courbure (galet : bosses et creux de la rainure)' : 'imposé par la courbure (galet)';
    default:
      return 'seulement R0 + s > 0';
  }
}

/** Diamètre de base 2·R0 (mm), arrondi au-dessus à la précision d'affichage dans l'unité du projet. */
/** Petit écart de longueur (ce qui manque), avec 1 ou 2 chiffres significatifs : « 0,003 mm ». */
export function lackText(mm: number): string {
  const d = Math.max(mm, 0);
  return formatLength(d, Math.max(d * 1000, 1e-9));
}

export function d0For(r0: number): number {
  const u = perMm();
  const f = Math.pow(10, lengthDecimals(Math.max(r0 * u, 1e-9)));
  return (2 * Math.ceil(r0 * u * f - 1e-9)) / f / u;
}

/** Résumé du suiveur pour l'en-tête du panneau Came. */
export function followerSummary(st: EditorState): string {
  const kind = st.follower === 'roller' ? (st.groove ? 'à galet, came à rainure' : 'à galet') : st.follower === 'flat' ? 'plat' : 'à pointe';
  const deg = (((Math.round(radToDeg(st.thetaF) * 10) / 10) % 360) + 360) % 360;
  const pos =
    deg === 90 ? 'au-dessus' : deg === 270 ? 'en dessous' : deg === 0 ? 'à droite' : deg === 180 ? 'à gauche' : `à ${formatNumber(deg, 1)}°`;
  return `suiveur ${kind} · ${pos}`;
}
