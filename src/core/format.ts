/**
 * Graduations « 1-2-5 × 10ⁿ » et affichage des nombres (virgule décimale,
 * nombre de décimales adapté à l'échelle, µm pour les très petites cames).
 */

/** Pas « rond » 1, 2 ou 5 × 10ⁿ pour couvrir `span` avec environ `target` graduations. */
export function niceStep(span: number, target = 8): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / Math.max(1, target);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  const nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
  return nice * p;
}

/** Pas en degrés adapté aux angles : …, 1, 2, 5, 10, 15, 30, 45, 90, 180, puis 1-2-5. */
export function niceAngleStep(spanDeg: number, target = 12): number {
  const raw = spanDeg / Math.max(1, target);
  const candidates = [10, 15, 30, 45, 90, 180, 360];
  if (raw <= 5) return niceStep(spanDeg, target);
  for (const c of candidates) if (raw <= c) return c;
  return niceStep(spanDeg, target);
}

/** Graduations multiples de `step` dans [min, max]. */
export function ticks(min: number, max: number, step: number): number[] {
  if (!(step > 0) || !(max >= min)) return [];
  const out: number[] = [];
  const start = Math.ceil(min / step - 1e-9);
  const end = Math.floor(max / step + 1e-9);
  if (end - start > 10000) return [];
  for (let k = start; k <= end; k++) {
    const v = k * step;
    out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  return out;
}

/** Nombre de décimales pour afficher une graduation de pas `step`. */
export function decimalsForStep(step: number): number {
  if (!(step > 0)) return 0;
  return Math.max(0, Math.min(10, -Math.floor(Math.log10(step) + 1e-9)));
}

/** Nombre avec virgule décimale (style français). */
export function formatNumber(x: number, decimals: number): string {
  if (!Number.isFinite(x)) return '—';
  let t = x.toFixed(Math.max(0, Math.min(20, decimals)));
  if (/^-0(\.0*)?$/.test(t)) t = t.slice(1);
  return t.replace('.', ',');
}

/** Décimales pour une longueur selon la taille de la came : ≈ 4 chiffres significatifs, au moins 1. */
export function lengthDecimals(scaleMm: number): number {
  if (!(scaleMm > 0)) return 1;
  return Math.max(1, Math.min(6, 3 - Math.floor(Math.log10(scaleMm))));
}

/**
 * Unité d'affichage des longueurs choisie pour le projet (nombre d'unités par mm et symbole).
 * null (par défaut) : µm ou mm selon la taille de la came. Réglée une fois par l'interface
 * (`setLengthUnit`) ; les calculs, eux, restent en mm.
 */
let lengthUnit: { perMm: number; symbol: string } | null = null;

export function setLengthUnit(u: { perMm: number; symbol: string } | null): void {
  lengthUnit = u && u.perMm > 0 && Number.isFinite(u.perMm) ? { ...u } : null;
}

/**
 * Longueur (stockée en mm) dans l'unité du projet, décimales selon la taille de la came.
 * Sans unité choisie : µm si la came fait moins de 1 mm, sinon mm. Ex. 0,012 mm sur une came
 * de 0,5 mm → « 12,0 µm ».
 */
export function formatLength(valueMm: number, scaleMm: number): string {
  if (lengthUnit) {
    const k = lengthUnit.perMm;
    return `${formatNumber(valueMm * k, lengthDecimals(scaleMm * k))} ${lengthUnit.symbol}`;
  }
  if (scaleMm > 0 && scaleMm < 1) {
    return `${formatNumber(valueMm * 1000, lengthDecimals(scaleMm * 1000))} µm`;
  }
  return `${formatNumber(valueMm, lengthDecimals(scaleMm))} mm`;
}

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/**
 * Grandeur cinématique stockée en mm/s, mm/s² ou mm/s³ (`suffix` = « /s », « /s² »…), avec
 * l'unité adaptée à l'ordre de grandeur `scale` (le maximum sur un tour) : µm, mm ou m,
 * 3 chiffres significatifs sur `scale` et signe explicite. Ex. 1 900 mm/s² → « +1,90 m/s² ».
 * Au-delà de 10⁵ m/s… (à-coups de moteurs rapides), notation scientifique : « +1,92·10⁶ m/s³ ».
 */
export function formatRate(value: number, scale: number, suffix: string): string {
  if (!Number.isFinite(value)) return '∞';
  const ref = Math.abs(scale) > 0 && Number.isFinite(scale) ? Math.abs(scale) : Math.abs(value) || 1;
  // Pouces : in/s (pas de sous-unité usuelle) ; métrique : µm, mm ou m selon la grandeur.
  const [unit, k] =
    lengthUnit && lengthUnit.symbol === 'in'
      ? ['in', lengthUnit.perMm]
      : ref >= 1000
        ? ['m', 1e-3]
        : ref < 1
          ? ['µm', 1e3]
          : ['mm', 1];
  const sign = (t: string) => (/^[1-9]|^0,0*[1-9]/.test(t) ? '+' : '');
  if (ref * k >= 1e5) {
    const e = Math.floor(Math.log10(ref * k) + 1e-9);
    const t = formatNumber((value * k) / Math.pow(10, e), 2);
    const exp = String(e).split('').map((c) => SUPERSCRIPT[Number(c)]).join('');
    return `${sign(t)}${t}·10${exp} ${unit}${suffix}`;
  }
  const dec = Math.max(0, Math.min(9, 2 - Math.floor(Math.log10(ref * k) + 1e-9)));
  const t = formatNumber(value * k, dec);
  return `${sign(t)}${t} ${unit}${suffix}`;
}

/** Unités possibles d'une grandeur : [nom, valeur d'une unité dans l'unité de base], de la plus petite à la plus grande. */
export type UnitScale = readonly (readonly [string, number])[];

/** Masse (base kg), aire (mm²), volume (mm³), inertie (kg·mm²), balourd (kg·mm), force (N), énergie (J). */
export const MASS_UNITS: UnitScale = [
  ['mg', 1e-6],
  ['g', 1e-3],
  ['kg', 1],
  ['t', 1e3],
];
export const AREA_UNITS: UnitScale = [
  ['mm²', 1],
  ['cm²', 1e2],
  ['m²', 1e6],
];
export const VOLUME_UNITS: UnitScale = [
  ['mm³', 1],
  ['cm³', 1e3],
  ['dm³', 1e6],
  ['m³', 1e9],
];
export const INERTIA_UNITS: UnitScale = [
  ['g·mm²', 1e-3],
  ['kg·mm²', 1],
  ['kg·cm²', 1e2],
  ['kg·m²', 1e6],
];
export const UNBALANCE_UNITS: UnitScale = [
  ['g·mm', 1e-3],
  ['kg·mm', 1],
  ['kg·m', 1e3],
];
export const FORCE_UNITS: UnitScale = [
  ['mN', 1e-3],
  ['N', 1],
  ['kN', 1e3],
  ['MN', 1e6],
];
export const ENERGY_UNITS: UnitScale = [
  ['µJ', 1e-6],
  ['mJ', 1e-3],
  ['J', 1],
  ['kJ', 1e3],
  ['MJ', 1e6],
];

function superscript(e: number): string {
  return String(e)
    .split('')
    .map((c) => (c === '-' ? '⁻' : SUPERSCRIPT[Number(c)]))
    .join('');
}

/**
 * Grandeur avec unité automatique (la plus grande unité où la valeur vaut au moins 1),
 * `sig` chiffres significatifs, notation scientifique hors de [10⁻³, 10⁶[.
 * Ex. 0,6165 kg → « 617 g » ; 770,6 kg·mm² → « 7,71 kg·cm² ».
 */
export function formatAuto(value: number, units: UnitScale, sig = 3): string {
  if (!Number.isFinite(value)) return '—';
  let u = units[0];
  for (const cand of units) if (Math.abs(value) / cand[1] >= 1 - 1e-12) u = cand;
  const v = value / u[1];
  if (v === 0) return `0 ${u[0]}`;
  const e = Math.floor(Math.log10(Math.abs(v)) + 1e-12);
  if (e >= 6 || e < -3) return `${formatNumber(v / Math.pow(10, e), sig - 1)}·10${superscript(e)} ${u[0]}`;
  return `${formatNumber(v, Math.max(0, sig - 1 - e))} ${u[0]}`;
}
