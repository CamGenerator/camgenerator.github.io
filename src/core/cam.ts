/**
 * Came réelle (V3) : type de suiveur, angle de pression, courbure, encombrement
 * (alésage, Dmax, paroi), frottement et R0 minimal. Fonctions pures.
 *
 * Convention : R0 = D0 / 2 est le rayon de base de la came RÉELLE (le cercle qu'on usine).
 * - pointe : la pointe décrit r = R0 + s ; profil réel = courbe primitive ;
 * - galet de rayon r_g : le centre du galet décrit la courbe primitive r = R0 + r_g + s ;
 *   le profil réel est cette courbe décalée de r_g vers l'intérieur (enveloppe du galet) ;
 *   tan α = s' / (R0 + r_g + s) ;
 * - plat (plateau perpendiculaire à l'axe du suiveur) : la face est à la distance h = R0 + s
 *   du centre ; α = 0 ; le point de contact est décalé de e = −σ·s' le long de la face ;
 *   rayon de courbure du profil ρ = R0 + s + s'' (rebroussement si ρ ≤ 0).
 * Dans les trois cas, le rayon extérieur du profil réel vaut R0 + s_max et le rayon intérieur R0 + s_min.
 *
 * Came à rainure (V6b, galet seulement) : le galet roule entre deux parois, à r_w = r_g + j/2 de la
 * courbe primitive (j = jeu). Paroi intérieure = profil réel (rayon R0 + s − j/2), paroi extérieure à
 * R0 + r_g + s + r_w ; plateau rond autour. Les creux de la primitive plus serrés que r_w coupent la
 * paroi extérieure (le galet ne la touche plus), comme les bosses pour la paroi intérieure.
 */

import { TWO_PI } from './angles';
import { boreOuterRadius, hasHole } from './bore';
import { maxAbs, minBaseRadius, pressureAngle } from './pressure';
import type { CamSettings } from './profile';

export type FollowerKind = 'knife' | 'roller' | 'flat';
/** Forme de l'axe : voir `bore.ts` (point = pas de trou). */
export type BoreKind = 'point' | 'round' | 'flat' | 'dflat' | 'key' | 'polygon';

export const BORE_KINDS: readonly BoreKind[] = ['point', 'round', 'flat', 'dflat', 'key', 'polygon'];

export interface Bore {
  /** Diamètre d'alésage Da (mm) ; 0 = pas d'alésage */
  D: number;
  kind: BoreKind;
  /** Méplat : cote sur plat (mm) ; double méplat : distance entre les plats */
  across: number;
  /** Clavette : largeur b et profondeur t2 dans le moyeu (mm) */
  keyW: number;
  keyT: number;
  /** Polygone : nombre de côtés (3 à 12, 6 par défaut) ; D = cote sur plats */
  sides?: number;
  /**
   * Orientation (rad, sens trigo) des méplats, de la clavette ou du polygone, comptée depuis la
   * direction du suiveur au repos ; 0 (par défaut) = tourné vers le suiveur.
   */
  angle?: number;
}

export interface Friction {
  /** Coefficient de frottement dans le guide */
  f: number;
  /** Longueur du guide (mm) */
  L: number;
  /** Porte-à-faux : distance du guide au point de contact (mm) */
  b: number;
}

/** Came à rainure (V6b) : le galet est guidé des deux côtés. */
export interface Groove {
  /** Profondeur de la rainure p (mm), 0 < p < épaisseur */
  depth: number;
  /** Ø du plateau (mm) ; 0 = proposé : couronne d’une largeur de rainure autour de la paroi extérieure (groovePlate) */
  outerD: number;
  /** Jeu j = largeur de la rainure − Ø du galet (mm) */
  clearance: number;
}

export interface CamConfig extends CamSettings {
  follower: FollowerKind;
  /** Rayon du galet r_g (mm), utilisé pour un galet */
  rg: number;
  /** Angle de pression limite (rad) */
  alphaMax: number;
  bore: Bore;
  /** Diamètre max à ne pas dépasser (mm) ; 0 = non renseigné */
  Dmax: number;
  /** Paroi minimale entre alésage et profil (mm) */
  wallMin: number;
  /** Frottement dans le guide (option) ; null = pas de vérification de coincement */
  friction: Friction | null;
  /** Came à rainure (galet seulement) ; null ou absent = came ouverte, le suiveur est rappelé par un ressort */
  groove?: Groove | null;
}

type GrooveCfg = Pick<CamConfig, 'follower' | 'rg'> & { groove?: Groove | null };

/** Rainure active : seulement avec un galet (ou un jeu) non nul. */
export function activeGroove(cfg: GrooveCfg): Groove | null {
  if (cfg.follower !== 'roller' || !cfg.groove) return null;
  return Math.max(0, cfg.rg) + Math.max(0, cfg.groove.clearance) / 2 > 0 ? cfg.groove : null;
}

/** Décalage des parois du galet par rapport à la courbe primitive : r_g, plus j/2 pour une came à rainure. */
export function wallOffset(cfg: GrooveCfg): number {
  if (cfg.follower !== 'roller') return 0;
  const g = activeGroove(cfg);
  return Math.max(0, cfg.rg) + (g ? Math.max(0, g.clearance) / 2 : 0);
}

/**
 * Plateau d'une came à rainure, pour une course max s_max : rayon max de la paroi extérieure
 * (R0 + r_g + s_max + r_w), rayon du plateau (choisi, ou proposé avec une couronne d’une largeur
 * de rainure, 2·r_w) et paroi restante entre la rainure et le bord.
 */
export function groovePlate(
  cfg: Pick<CamConfig, 'R0' | 'follower' | 'rg'> & { groove?: Groove | null },
  sMax: number,
): { rw: number; outerWall: number; plateR: number; auto: boolean; ring: number } | null {
  const g = activeGroove(cfg);
  if (!g) return null;
  const rw = wallOffset(cfg);
  const outerWall = cfg.R0 + Math.max(0, cfg.rg) + sMax + rw;
  const auto = !(g.outerD > 0);
  const plateR = auto ? outerWall + 2 * rw : g.outerD / 2;
  return { rw, outerWall, plateR, auto, ring: plateR - outerWall };
}

/** Intervalle de θ (rad), to ≥ from ; to peut dépasser 2π (zone qui traverse 0°). */
export interface Zone {
  from: number;
  to: number;
}

/** Rayon de la courbe primitive pour s = 0 : R0 (+ r_g pour un galet). */
export function primeRadius(cfg: Pick<CamConfig, 'R0' | 'follower' | 'rg'>): number {
  return cfg.R0 + (cfg.follower === 'roller' ? cfg.rg : 0);
}

// ---------- Alésage ----------

/** Clavettes parallèles DIN 6885-1 : [d max, largeur b, profondeur t2 dans le moyeu] (mm). */
const DIN6885: readonly [number, number, number][] = [
  [8, 2, 1.0],
  [10, 3, 1.4],
  [12, 4, 1.8],
  [17, 5, 2.3],
  [22, 6, 2.8],
  [30, 8, 3.3],
  [38, 10, 3.3],
  [44, 12, 3.3],
  [50, 14, 3.8],
  [58, 16, 4.3],
  [65, 18, 4.4],
  [75, 20, 4.9],
  [85, 22, 5.4],
  [95, 25, 5.4],
  [110, 28, 6.4],
  [130, 32, 7.4],
];

/** Clavette proposée pour un alésage D : tableau DIN 6885 de 6 à 130 mm, proportions au-delà. */
export function keyDefaults(D: number): { w: number; t: number } {
  if (D > 6 && D <= 130) {
    const row = DIN6885.find((r) => D <= r[0])!;
    return { w: row[1], t: row[2] };
  }
  if (D <= 6) return { w: D / 3, t: D / 6 };
  return { w: 0.25 * D, t: 0.057 * D };
}

/**
 * Cote sur plat proposée : méplat 0,9 × D (arbres de moteurs « en D ») ;
 * double méplat 0,8 × D entre les plats (potentiomètres, codeurs, servos).
 */
export function flatDefault(D: number, kind: BoreKind = 'flat'): number {
  return (kind === 'dflat' ? 0.8 : 0.9) * D;
}

/** Paroi minimale proposée : 25 % du diamètre d'alésage (moyeu ≥ 1,5 × D). */
export function wallDefault(D: number): number {
  return 0.25 * D;
}

/**
 * Rayon mini du profil réel (paroi intérieure d'une rainure) : R0 + s_min, moins j/2 avec une rainure
 * à jeu. L'axe de la came doit rester strictement à l'intérieur.
 */
export function innerRadius(cfg: GrooveCfg & Pick<CamConfig, 'R0'>, sMin: number): number {
  const rg = cfg.follower === 'roller' ? Math.max(0, cfg.rg) : 0;
  return cfg.R0 + sMin - (wallOffset(cfg) - rg);
}

/**
 * Limite de l'axe dans le repère de la loi : le profil touche l'axe si s descend à cette valeur
 * (rayon extérieur de l'axe − R0, plus j/2 avec une rainure). null s'il n'y a pas de trou.
 */
export function axisFloor(cfg: GrooveCfg & Pick<CamConfig, 'R0' | 'bore'>): number | null {
  if (!hasHole(cfg.bore)) return null;
  const rg = cfg.follower === 'roller' ? Math.max(0, cfg.rg) : 0;
  return boreOuterRadius(cfg.bore) - cfg.R0 + (wallOffset(cfg) - rg);
}

/**
 * Plus grand diamètre d'axe D (au sens de `boreFor`, cotes proposées comprises) dont le rayon
 * extérieur reste < rInner. Dichotomie : le rayon extérieur croît avec D et vaut au moins D/2.
 */
export function maxBoreDiameter(boreFor: (D: number) => Bore, rInner: number): number {
  if (!(rInner > 0)) return 0;
  let lo = 0;
  let hi = 2 * rInner;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (boreOuterRadius(boreFor(mid)) < rInner) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Contours et encombrement de l'alésage : voir bore.ts (réexportés ici).
export { boreOuterRadius, boreOutline } from './bore';

// ---------- Outils ----------

/** Zones (rad) où le masque est vrai, sur n échantillons réguliers θ_k = 2πk/n ; une zone peut traverser 0°. */
export function maskZones(mask: ArrayLike<boolean>): Zone[] {
  const n = mask.length;
  if (n === 0) return [];
  const h = TWO_PI / n;
  let k0 = -1;
  for (let k = 0; k < n; k++) {
    if (!mask[k]) {
      k0 = k;
      break;
    }
  }
  if (k0 < 0) return [{ from: 0, to: TWO_PI }];
  const out: Zone[] = [];
  let start = -1;
  for (let j = 1; j <= n; j++) {
    const k = (k0 + j) % n;
    if (mask[k] && start < 0) start = k0 + j;
    if (!mask[k] && start >= 0) {
      let from = start * h;
      let to = (k0 + j - 1) * h;
      if (from >= TWO_PI - 1e-12) {
        from -= TWO_PI;
        to -= TWO_PI;
      }
      out.push({ from, to });
      start = -1;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

/** Vrai si θ (rad) est dans une des zones (à `pad` près). */
export function inZones(theta: number, zones: readonly Zone[], pad = 0): boolean {
  for (const z of zones) {
    // θ ramené dans [from − pad, from − pad + 2π[.
    const start = z.from - pad;
    const t = start + (((theta - start) % TWO_PI) + TWO_PI) % TWO_PI;
    if (t <= z.to + pad) return true;
  }
  return false;
}

/**
 * Rayon de courbure signé d'une courbe polaire r(ψ), avec r' = dr/dψ et r'' = d²r/dψ² :
 * ρ = (r² + r'²)^(3/2) / (r² + 2r'² − r·r''). ρ > 0 : bosse (convexe) ; ρ < 0 : creux.
 */
export function polarCurvatureRadius(r: number, r1: number, r2: number): number {
  const den = r * r + 2 * r1 * r1 - r * r2;
  const num = Math.pow(r * r + r1 * r1, 1.5);
  if (den === 0) return Infinity;
  return num / den;
}

/**
 * Galet : vrai si la courbe primitive a partout un rayon de courbure ≥ r_g sur ses bosses
 * (et, pour une came à rainure, aussi dans ses creux : `both`).
 */
function rollerFits(
  s: ArrayLike<number>,
  d1: ArrayLike<number>,
  d2: ArrayLike<number>,
  Rp: number,
  rg: number,
  skip: ArrayLike<number> | null,
  both = false,
): boolean {
  for (let i = 0; i < s.length; i++) {
    if (skip && skip[i]) continue;
    if (!Number.isFinite(s[i]) || !Number.isFinite(d1[i]) || !Number.isFinite(d2[i])) continue;
    const r = Rp + s[i];
    if (r <= rg) return false;
    const num = Math.pow(r * r + d1[i] * d1[i], 1.5);
    const den = r * r + 2 * d1[i] * d1[i] - r * d2[i];
    if (num < rg * den) return false;
    if (both && den < 0 && num < -rg * den) return false;
  }
  return true;
}

/**
 * Tolérance sur la paroi minimale autour de l'alésage : 10⁻⁵ de la taille de la came (moyeu +
 * paroi + course). Une spline qui dépasse de quelques nanomètres sous s = 0 ne doit pas faire
 * afficher « Paroi 10,00 mm < 10,00 mm ». La même tolérance sert à l'alerte et à R0 minimal.
 */
export function wallTolerance(
  cfg: Pick<CamConfig, 'bore' | 'wallMin'>,
  range: { min: number; max: number } | null,
): number {
  const course = range ? Math.max(Math.abs(range.min), Math.abs(range.max)) : 0;
  return 1e-5 * (boreOuterRadius(cfg.bore) + Math.max(0, cfg.wallMin) + course);
}

function finiteRange(s: ArrayLike<number>): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < s.length; i++) {
    if (!Number.isFinite(s[i])) continue;
    min = Math.min(min, s[i]);
    max = Math.max(max, s[i]);
  }
  return Number.isFinite(min) ? { min, max } : null;
}

// ---------- R0 minimal ----------

export type R0Constraint = 'alpha' | 'wall' | 'curvature';

export interface R0Limits {
  /** R0 minimal pour α ≤ α_max (pointe, galet) */
  alpha: number;
  /** R0 minimal pour la paroi autour de l'alésage */
  wall: number;
  /** R0 minimal pour la courbure (galet : ρ ≥ r_g ; plat : pas de rebroussement) */
  curvature: number;
  /** R0 minimal global (le plus grand des trois, et R0 + s_min > 0) */
  min: number;
  /** Contrainte qui l'impose (null : aucune, seulement R0 + s > 0) */
  governing: R0Constraint | null;
  /** R0 maximal permis par Dmax : Dmax/2 − s_max (null sans Dmax) */
  max: number | null;
}

/**
 * R0 minimal (rayon de base de la came réelle) qui respecte : l'angle de pression,
 * la paroi minimale autour de l'alésage, la courbure (galet, plat) et R0 + s > 0.
 * Les dérivées sont en mm/rad, mm/rad² ; les valeurs NaN (non défini, sauts) sont ignorées.
 * `skip` : échantillons à ignorer pour la courbure (autour des angles vifs, où s'' n'a pas de sens).
 */
export function r0Limits(
  s: ArrayLike<number>,
  d1: ArrayLike<number>,
  d2: ArrayLike<number>,
  cfg: Pick<CamConfig, 'follower' | 'rg' | 'alphaMax' | 'bore' | 'wallMin' | 'Dmax'> & { groove?: Groove | null },
  range: { min: number; max: number } | null = finiteRange(s),
  skip: ArrayLike<number> | null = null,
): R0Limits {
  const sMin = range ? range.min : 0;
  const sMax = range ? range.max : 0;
  const base = Math.max(0, -sMin);
  const rg = cfg.follower === 'roller' ? Math.max(0, cfg.rg) : 0;
  const rw = wallOffset(cfg);
  const g = activeGroove(cfg);
  let scale = Math.max(Math.abs(sMin), Math.abs(sMax), rw, 1e-12);
  for (let i = 0; i < d1.length; i++) if (Number.isFinite(d1[i])) scale = Math.max(scale, Math.abs(d1[i]));

  let alpha = base;
  if (cfg.follower !== 'flat') alpha = Math.max(base, minBaseRadius(s, d1, cfg.alphaMax) - rg);

  let wall = base;
  // Paroi intérieure d'une rainure avec jeu : à R0 + s − j/2.
  if (hasHole(cfg.bore))
    wall = Math.max(base, boreOuterRadius(cfg.bore) + Math.max(0, cfg.wallMin) - sMin + (rw - rg) - wallTolerance(cfg, range));

  let curvature = base;
  if (cfg.follower === 'flat') {
    // ρ = R0 + s + s'' > 0, avec une petite marge relative.
    let worst = -Infinity;
    for (let i = 0; i < s.length; i++) {
      if (skip && skip[i]) continue;
      if (!Number.isFinite(s[i]) || !Number.isFinite(d2[i])) continue;
      worst = Math.max(worst, -(s[i] + d2[i]));
    }
    if (Number.isFinite(worst)) curvature = Math.max(base, worst + 1e-6 * scale);
  } else if (cfg.follower === 'roller' && rw > 0) {
    const both = g !== null;
    let lo = base;
    if (!rollerFits(s, d1, d2, lo + rg, rw, skip, both)) {
      let hi = lo + scale + rw;
      let guard = 0;
      while (!rollerFits(s, d1, d2, hi + rg, rw, skip, both) && guard++ < 80) hi = lo + (hi - lo) * 2;
      for (let k = 0; k < 100; k++) {
        if (hi - lo <= 1e-9 * Math.max(hi, scale)) break;
        const mid = (lo + hi) / 2;
        if (rollerFits(s, d1, d2, mid + rg, rw, skip, both)) hi = mid;
        else lo = mid;
      }
      curvature = hi;
    }
  }

  const min = Math.max(base, alpha, wall, curvature);
  let governing: R0Constraint | null = null;
  const tol = 1e-12 * Math.max(min, 1);
  if (min > base + tol) {
    if (alpha >= min - tol) governing = 'alpha';
    else if (curvature >= min - tol) governing = 'curvature';
    else governing = 'wall';
  }
  // R0 max : Dmax ; came à rainure : la paroi extérieure doit rester dans le plateau choisi,
  // ou le plateau proposé (couronne de 2·r_w) dans Dmax.
  let max: number | null = cfg.Dmax > 0 ? cfg.Dmax / 2 - sMax : null;
  if (g) {
    const reach = rg + rw;
    if (g.outerD > 0) max = g.outerD / 2 - sMax - reach;
    else if (cfg.Dmax > 0) max = cfg.Dmax / 2 - sMax - reach - 2 * rw;
  }
  return { alpha, wall, curvature, min, governing, max };
}

// ---------- Analyse complète ----------

export interface Conflict {
  /** R0 minimal demandé par les contraintes */
  r0Needed: number;
  /** R0 maximal permis par Dmax */
  r0Allowed: number;
  /** α max obtenu si l'on prend R0 = r0Allowed (pointe, galet) ; null si impossible */
  alphaAtAllowed: number | null;
  /** Course max compatible (loi mise à l'échelle) ; null si même une course nulle ne passe pas */
  strokeAllowed: number | null;
  /** R0 minimal avec un suiveur plat (α = 0) ; null s'il est déjà plat */
  flatR0: number | null;
}

export interface CamAnalysis {
  follower: FollowerKind;
  /** Angle de pression signé (rad) par échantillon (0 pour un plat) */
  alpha: Float64Array;
  maxAlpha: number;
  maxAlphaTheta: number;
  /** Zones où |α| > α_max */
  alphaZones: Zone[];
  /** Rayon de courbure signé du profil réel (> 0 bosse, < 0 creux) */
  rho: Float64Array;
  /** Plus petit rayon des bosses et des creux du profil réel (null s'il n'y en a pas) */
  rhoConvex: { value: number; theta: number } | null;
  rhoConcave: { value: number; theta: number } | null;
  /** Zones où le profil se recoupe localement (galet trop gros ; plat : rebroussement) */
  cuspZones: Zone[];
  sMin: number;
  sMax: number;
  stroke: number;
  /** Diamètre extérieur du profil réel : 2·(R0 + s_max) */
  outerDiameter: number;
  dmax: { exceeded: boolean; excess: number; zones: Zone[] } | null;
  /** Rayon mini du profil réel (paroi intérieure d'une rainure) : l'axe doit rester dedans */
  rInner: number;
  /** Paroi la plus mince entre l'alésage (fond de clavette compris) et le profil */
  wall: { value: number; min: number; ok: boolean; breaks: boolean } | null;
  /** R0 + s ≤ 0 quelque part : le profil passe par l'axe */
  centerCrossing: boolean;
  r0: R0Limits;
  conflict: Conflict | null;
  /** Coincement dans le guide (si le frottement est renseigné) */
  jam: { limit: number; kind: 'alpha' | 'offset'; zones: Zone[] } | null;
  /** Suiveur plat : décalage du point de contact e = −σ·s' et largeur de plateau conseillée */
  plate: { eMin: number; eMax: number; width: number } | null;
  /**
   * Came à rainure : décalage des parois r_w, largeur 2·r_w, profondeur, rayon max de la paroi
   * extérieure, plateau (rayon, proposé ou non, paroi restante), zones où la paroi extérieure
   * se recoupe (creux de la primitive plus serrés que r_w).
   */
  groove: {
    rw: number;
    width: number;
    depth: number;
    outerWall: number;
    plateR: number;
    plateAuto: boolean;
    ring: number;
    cuspZones: Zone[];
  } | null;
}

/** α max (rad) pour un R0 donné (pointe, galet). */
function maxAlphaFor(s: ArrayLike<number>, d1: ArrayLike<number>, Rp: number): number {
  let m = 0;
  for (let i = 0; i < s.length; i++) {
    if (!Number.isFinite(s[i]) || !Number.isFinite(d1[i])) continue;
    m = Math.max(m, Math.abs(pressureAngle(d1[i], s[i], Rp)));
  }
  return m;
}

function scaled(a: ArrayLike<number>, k: number): Float64Array {
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] * k;
  return out;
}

/** Échantillons à ± 2 pas d'un angle vif (s'' y vaut « l'infini » discrétisé). */
export function cornerMask(n: number, thetas: readonly number[]): Uint8Array {
  const out = new Uint8Array(n);
  const h = TWO_PI / n;
  for (const t of thetas) {
    for (let k = 0; k < n; k++) {
      let d = Math.abs((TWO_PI * k) / n - t);
      d = Math.min(d, TWO_PI - d);
      if (d < 2.5 * h) out[k] = 1;
    }
  }
  return out;
}

/**
 * Analyse de la came réelle à partir des échantillons de la loi (s, s', s'' sur n points
 * réguliers ; NaN = non défini) et des réglages. Les angles vifs (`corners`, θ en rad) sont exclus
 * des calculs de courbure : ils sont signalés à part.
 */
export function analyzeCam(
  law: { samples: ArrayLike<number>; d1: ArrayLike<number>; d2: ArrayLike<number>; corners?: readonly number[] },
  cfg: CamConfig,
  range: { min: number; max: number } | null = finiteRange(law.samples),
): CamAnalysis {
  const { samples: s, d1, d2 } = law;
  const n = s.length;
  const skip = law.corners && law.corners.length ? cornerMask(n, law.corners) : null;
  const R0 = cfg.R0;
  const rg = cfg.follower === 'roller' ? Math.max(0, cfg.rg) : 0;
  const rw = wallOffset(cfg);
  const g = activeGroove(cfg);
  const Rp = R0 + rg;
  const sMin = range ? range.min : 0;
  const sMax = range ? range.max : 0;
  const gp = groovePlate(cfg, sMax);

  // Angle de pression.
  const alpha = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(s[i]) || !Number.isFinite(d1[i])) alpha[i] = NaN;
    else alpha[i] = cfg.follower === 'flat' ? 0 : pressureAngle(d1[i], s[i], Rp);
  }
  const m = maxAbs(alpha);
  const over = new Array<boolean>(n);
  for (let i = 0; i < n; i++) over[i] = Math.abs(alpha[i]) > cfg.alphaMax + 1e-12;

  // Courbure du profil réel.
  const rho = new Float64Array(n);
  const cusp = new Array<boolean>(n).fill(false);
  const cuspOuter = new Array<boolean>(n).fill(false);
  let rc: { value: number; theta: number } | null = null;
  let rcc: { value: number; theta: number } | null = null;
  for (let i = 0; i < n; i++) {
    if ((skip && skip[i]) || !Number.isFinite(s[i]) || !Number.isFinite(d1[i]) || !Number.isFinite(d2[i])) {
      rho[i] = NaN;
      continue;
    }
    let r: number;
    if (cfg.follower === 'flat') {
      r = R0 + s[i] + d2[i];
      if (r <= 0) cusp[i] = true;
    } else {
      const rp = polarCurvatureRadius(Rp + s[i], d1[i], d2[i]);
      r = rp - rw;
      // Galet : bosse de la primitive plus serrée que le galet → le profil réel se recoupe.
      if (rw > 0 && rp > 0 && rp < rw) cusp[i] = true;
      // Rainure : creux plus serré → la paroi extérieure se recoupe.
      if (g && rp < 0 && -rp < rw) cuspOuter[i] = true;
    }
    rho[i] = r;
    if (cusp[i]) continue;
    const t = (TWO_PI * i) / n;
    if (r > 0 && (!rc || r < rc.value)) rc = { value: r, theta: t };
    if (r < 0 && (!rcc || -r < rcc.value)) rcc = { value: -r, theta: t };
  }

  // Encombrement.
  const outerDiameter = gp ? 2 * gp.plateR : 2 * (R0 + sMax);
  let dmax: CamAnalysis['dmax'] = null;
  if (cfg.Dmax > 0 && gp) {
    // Plateau rond : il dépasse tout autour ou pas du tout.
    const excess = gp.plateR - cfg.Dmax / 2;
    dmax = { exceeded: excess > 1e-12 * cfg.Dmax, excess, zones: [] };
  } else if (cfg.Dmax > 0) {
    const lim = cfg.Dmax / 2;
    const mask = new Array<boolean>(n);
    for (let i = 0; i < n; i++) mask[i] = Number.isFinite(s[i]) && R0 + s[i] > lim * (1 + 1e-12);
    const excess = R0 + sMax - lim;
    dmax = { exceeded: excess > 1e-12 * lim, excess, zones: maskZones(mask) };
  }
  let wall: CamAnalysis['wall'] = null;
  if (hasHole(cfg.bore)) {
    const value = R0 + sMin - (rw - rg) - boreOuterRadius(cfg.bore);
    wall = { value, min: cfg.wallMin, ok: value >= cfg.wallMin - wallTolerance(cfg, range), breaks: value <= 0 };
  }

  const r0 = r0Limits(s, d1, d2, cfg, range, skip);

  // Conflit Dmax / angle de pression (ou paroi, courbure).
  let conflict: Conflict | null = null;
  if (r0.max !== null && r0.min > r0.max + 1e-9 * Math.max(1, r0.max)) {
    const allowed = r0.max;
    const alphaAtAllowed =
      cfg.follower !== 'flat' && allowed + sMin > 0 ? maxAlphaFor(s, d1, allowed + rg) : null;
    // Course max : on réduit la loi d'un facteur k jusqu'à ce que R0 min + k·s_max ≤ Dmax/2.
    const fits = (k: number) => {
      const lim = r0Limits(scaled(s, k), scaled(d1, k), scaled(d2, k), cfg, range ? { min: range.min * k, max: range.max * k } : null, skip);
      return lim.max !== null && lim.min <= lim.max;
    };
    let strokeAllowed: number | null = null;
    if (fits(1e-9)) {
      let lo = 1e-9;
      let hi = 1;
      for (let it = 0; it < 40; it++) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid;
        else hi = mid;
      }
      strokeAllowed = lo * (sMax - sMin);
    }
    let flatR0: number | null = null;
    if (cfg.follower !== 'flat') flatR0 = r0Limits(s, d1, d2, { ...cfg, follower: 'flat' }, range, skip).min;
    conflict = { r0Needed: r0.min, r0Allowed: allowed, alphaAtAllowed, strokeAllowed, flatR0 };
  }

  // Coincement dans le guide (modèle simplifié) : tan α ≥ L / (2·f·b) ; plat : |e| ≥ L / (2·f).
  let jam: CamAnalysis['jam'] = null;
  const fr = cfg.friction;
  if (fr && fr.f > 0 && fr.L > 0 && (cfg.follower === 'flat' || fr.b > 0)) {
    const mask = new Array<boolean>(n);
    if (cfg.follower === 'flat') {
      const limit = fr.L / (2 * fr.f);
      for (let i = 0; i < n; i++) mask[i] = Number.isFinite(d1[i]) && Math.abs(d1[i]) >= limit;
      jam = { limit, kind: 'offset', zones: maskZones(mask) };
    } else {
      const limit = Math.atan(fr.L / (2 * fr.f * fr.b));
      for (let i = 0; i < n; i++) mask[i] = Number.isFinite(alpha[i]) && Math.abs(alpha[i]) >= limit;
      jam = { limit, kind: 'alpha', zones: maskZones(mask) };
    }
  }

  // Plateau : le contact se décale de e = −σ·s'.
  let plate: CamAnalysis['plate'] = null;
  if (cfg.follower === 'flat') {
    let eMin = 0;
    let eMax = 0;
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(d1[i])) continue;
      const e = -cfg.sigma * d1[i];
      eMin = Math.min(eMin, e);
      eMax = Math.max(eMax, e);
    }
    // Plateau centré sur l'axe : 2·max|e|, plus 10 % de marge.
    plate = { eMin, eMax, width: 2 * Math.max(-eMin, eMax) * 1.1 };
  }

  return {
    follower: cfg.follower,
    alpha,
    maxAlpha: m.value,
    maxAlphaTheta: m.index >= 0 ? (TWO_PI * m.index) / n : 0,
    alphaZones: cfg.follower === 'flat' ? [] : maskZones(over),
    rho,
    rhoConvex: rc,
    rhoConcave: rcc,
    cuspZones: maskZones(cusp),
    sMin,
    sMax,
    stroke: sMax - sMin,
    outerDiameter,
    dmax,
    rInner: innerRadius(cfg, sMin),
    wall,
    centerCrossing: range !== null && R0 + sMin <= 0,
    r0,
    conflict,
    jam,
    plate,
    groove:
      g && gp
        ? {
            rw,
            width: 2 * rw,
            depth: g.depth,
            outerWall: gp.outerWall,
            plateR: gp.plateR,
            plateAuto: gp.auto,
            ring: gp.ring,
            cuspZones: maskZones(cuspOuter),
          }
        : null,
  };
}

/**
 * Paroi réelle autour d'un alésage orienté (méplat, clavette, polygone) : l'analyse de base suppose
 * le pire cas (fond de clavette face au point le plus bas du profil, quelle que soit l'orientation).
 * `clearanceAt(R0, coarse)` donne la plus petite distance entre l'alésage orienté et le profil réel
 * pour ce R0 (null : profil impossible) ; `coarse` = calcul plus léger, pendant la dichotomie.
 * La paroi retenue est la plus grande des deux valeurs (le pire cas reste une borne vraie), et le
 * R0 minimal imposé par la paroi est recherché par dichotomie entre les autres contraintes et le pire cas.
 */
export function withRealWall(
  a: CamAnalysis,
  cfg: Pick<CamConfig, 'R0' | 'bore' | 'wallMin'>,
  range: { min: number; max: number } | null,
  clearanceAt: (R0: number, coarse: boolean) => number | null,
): CamAnalysis {
  if (!a.wall || !hasHole(cfg.bore) || cfg.bore.kind === 'round') return a;
  const now = clearanceAt(cfg.R0, false);
  if (now === null) return a;
  const tol = wallTolerance(cfg, range);
  const need = Math.max(0, cfg.wallMin);
  // Pire cas pour un autre R0 : il suit R0 (le profil grandit d'autant à s_min).
  const worst = (R0: number) => a.wall!.value + (R0 - cfg.R0);
  const value = Math.max(a.wall.value, now);
  const wall = { value, min: a.wall.min, ok: value >= a.wall.min - tol, breaks: value <= 0 };

  const r0 = a.r0;
  const others = Math.max(r0.alpha, r0.curvature);
  let w = r0.wall;
  if (w > others) {
    const ok = (R0: number) => {
      const d = clearanceAt(R0, true);
      return d !== null && Math.max(d, worst(R0)) >= need - tol;
    };
    let lo = others;
    let hi = w;
    if (ok(lo)) hi = lo;
    else
      for (let k = 0; k < 40 && hi - lo > 1e-6 * Math.max(hi, 1e-9); k++) {
        const mid = (lo + hi) / 2;
        if (ok(mid)) hi = mid;
        else lo = mid;
      }
    w = hi;
  }
  const base = Math.max(0, -(range ? range.min : 0));
  const min = Math.max(base, r0.alpha, w, r0.curvature);
  let governing: R0Constraint | null = null;
  const t = 1e-12 * Math.max(min, 1);
  if (min > base + t) {
    if (r0.alpha >= min - t) governing = 'alpha';
    else if (r0.curvature >= min - t) governing = 'curvature';
    else governing = 'wall';
  }
  return { ...a, wall, r0: { ...r0, wall: w, min, governing } };
}
