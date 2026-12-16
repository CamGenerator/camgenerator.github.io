/**
 * Unité du projet (choisie à l'accueil ou dans la barre du haut) : toutes les longueurs saisies,
 * affichées et exportées sont dans cette unité. Le stockage et les calculs restent en mm :
 * on convertit à la saisie (`fromU`) et à l'affichage (`toU`, `formatLength`).
 * Changer d'unité reconstruit l'écran (voir main.ts) : chaque écran lit l'unité à sa création.
 */

import { UNITS, type ExportUnit } from '../core/exporters';
import { lengthDecimals, setLengthUnit } from '../core/format';

export const UNIT_ORDER: readonly ExportUnit[] = ['um', 'mm', 'cm', 'm', 'in'];

let current: ExportUnit = 'mm';

/** Règle l'unité du projet (affichage des longueurs compris). */
export function setUnit(u: ExportUnit): void {
  current = u;
  setLengthUnit({ perMm: UNITS[u].perMm, symbol: unitSymbol(u) });
}

/** Unité du projet. */
export function unit(): ExportUnit {
  return current;
}

/** Symbole après un nombre : µm, mm, cm, m, in. */
export function unitSymbol(u: ExportUnit = current): string {
  return u === 'in' ? 'in' : UNITS[u].label;
}

/** Nom pour un bouton de choix : µm, mm, cm, m, pouce. */
export function unitName(u: ExportUnit): string {
  return UNITS[u].label;
}

/** Unités par mm (1000 pour le µm, 1/25,4 pour le pouce). */
export function perMm(): number {
  return UNITS[current].perMm;
}

/** mm → unité du projet. */
export function toU(mm: number): number {
  return mm * UNITS[current].perMm;
}

/** Unité du projet → mm. */
export function fromU(v: number): number {
  return v / UNITS[current].perMm;
}

/** Décimales pour une longueur dans l'unité du projet, d'après une taille en mm. */
export function uDecimals(scaleMm: number): number {
  return lengthDecimals(scaleMm * UNITS[current].perMm);
}

/** Nombre pour un champ de saisie (virgule décimale, 10 chiffres significatifs), converti dans l'unité du projet. */
export function showU(mm: number): string {
  return String(Number(toU(mm).toPrecision(10))).replace('.', ',');
}

/** Unité d'un morceau de fonction d'après son échelle (mm par unité de l'expression ; 1 = mm). */
export function unitOfScale(scale = 1): ExportUnit {
  for (const u of UNIT_ORDER) {
    const s = 1 / UNITS[u].perMm;
    if (Math.abs(s - scale) <= 1e-9 * Math.max(s, scale)) return u;
  }
  return 'mm';
}

/** Longueur courte pour un texte (6 chiffres significatifs au plus, sans zéros inutiles) : « 3,6 cm ». */
export function lenShort(mm: number): string {
  return `${String(Number(toU(mm).toPrecision(6))).replace('.', ',')} ${unitSymbol()}`;
}
