/**
 * Analyse complète d'une loi pour un R0 donné : échantillons, dérivées,
 * angle de pression, R0 minimal, course, rayon max.
 * Les parties non définies (NaN) sont ignorées.
 */

import { TWO_PI, degToRad } from './angles';
import { derivatives, type Derivatives } from './derivatives';
import { DEFAULT_SAMPLES, sRange, sampleLaw, type LawPoint } from './law';
import { maxAbs, minBaseRadius, pressureAngles, slopesAtPoints } from './pressure';
import {
  corners,
  effectiveKind,
  isComplete,
  isPolyline,
  jumps,
  sRangeOf,
  sampleSketch,
  type Corner,
  type Jump,
  type Sketch,
} from './sketch';

/** Angle de pression limite par défaut (suiveur en translation) : 30°. */
export const DEFAULT_ALPHA_MAX = degToRad(30);

export interface LawAnalysis {
  /** s(θ_k), θ_k = 2πk/n (NaN si non défini) */
  samples: Float64Array;
  derivs: Derivatives;
  /** α(θ_k) signé, rad */
  alpha: Float64Array;
  /** max|α| (rad) et θ correspondant (rad) */
  maxAlpha: number;
  maxAlphaTheta: number;
  /** R0 minimal pour max|α| ≤ α_max (mm) */
  r0Min: number;
  /** Même calcul « aux points saisis » (méthode du tableur) ; null si la loi n'est pas une polyligne */
  atPoints: { maxAlpha: number; maxAlphaTheta: number; r0Min: number } | null;
  /** Course s_max − s_min (mm) */
  stroke: number;
  /** Rayon max de la courbe primitive R0 + s_max (mm) */
  rMax: number;
  /** Vrai si la loi est définie sur 360° */
  complete: boolean;
  /** Vrai si au moins une partie est définie */
  defined: boolean;
  /** Sauts de la loi (exclus du calcul de l'angle de pression) */
  jumps: Jump[];
  /** Angles vifs (changement brusque de pente) */
  corners: Corner[];
}

function atPointsMethod(points: readonly LawPoint[], R0: number, alphaMax: number) {
  const pSlopes = slopesAtPoints(points);
  const pS = points.map((p) => p.s);
  const pAlpha = pressureAngles(pS, pSlopes, R0);
  const pm = maxAbs(pAlpha);
  return {
    maxAlpha: pm.value,
    maxAlphaTheta: pm.index >= 0 ? points[pm.index].theta : 0,
    r0Min: minBaseRadius(pS, pSlopes, alphaMax),
  };
}

function analyzeSamples(
  samples: Float64Array,
  range: { min: number; max: number } | null,
  R0: number,
  alphaMax: number,
  atPoints: LawAnalysis['atPoints'],
  complete: boolean,
  jumpList: Jump[] = [],
  breaks: readonly number[] = [],
): LawAnalysis {
  const n = samples.length;
  const derivs = derivatives(samples);
  // Autour d'un saut ou du bord d'un vide, les différences finies n'ont pas de sens : dérivées
  // marquées non définies (sinon un vide de longueur nulle entre deux s différents donne une pente
  // « infinie », donc un plateau de suiveur plat de plusieurs centaines de mm).
  const h = TWO_PI / n;
  for (const t of [...jumpList.map((j) => j.theta), ...breaks]) {
    for (let k = 0; k < n; k++) {
      let d = Math.abs((TWO_PI * k) / n - t);
      d = Math.min(d, TWO_PI - d);
      if (d < 2.5 * h) {
        derivs.d1[k] = NaN;
        derivs.d2[k] = NaN;
        derivs.d3[k] = NaN;
      }
    }
  }
  const alpha = pressureAngles(samples, derivs.d1, R0);
  const m = maxAbs(alpha);
  return {
    samples,
    derivs,
    alpha,
    maxAlpha: m.value,
    maxAlphaTheta: m.index >= 0 ? (TWO_PI * m.index) / n : 0,
    r0Min: minBaseRadius(samples, derivs.d1, alphaMax),
    atPoints,
    stroke: range ? range.max - range.min : 0,
    rMax: R0 + (range ? Math.max(range.max, 0) : 0),
    complete,
    defined: range !== null,
    jumps: jumpList,
    corners: [],
  };
}

/** Analyse d'une loi par points (interpolation linéaire, fermeture automatique). */
export function analyzeLaw(
  points: readonly LawPoint[],
  R0: number,
  alphaMax: number = DEFAULT_ALPHA_MAX,
  n: number = DEFAULT_SAMPLES,
): LawAnalysis {
  const samples = sampleLaw(points, n);
  const range = points.length > 0 ? sRange(points) : null;
  const a = analyzeSamples(samples, range, R0, alphaMax, atPointsMethod(points, R0, alphaMax), points.length > 0);
  // Compatibilité V1 : rMax = R0 + s_max (même si s_max < 0).
  if (range) a.rMax = R0 + range.max;
  return a;
}

/** Analyse d'un croquis (segments typés, parties éventuellement non définies). */
/**
 * Angles des nœuds au bord d'un vide trop étroit pour contenir des échantillons non définis
 * (moins de 3 pas) : la loi y change de valeur d'un coup, comme à un saut. Un vide plus large
 * sépare déjà les deux côtés par des NaN, les différences finies s'y arrêtent seules.
 */
function narrowGapBorders(sk: Sketch, samples: number): number[] {
  const n = sk.nodes.length;
  const h = TWO_PI / samples;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (effectiveKind(sk, i) !== 'gap') continue;
    const a = sk.nodes[i].theta;
    const b = sk.nodes[(i + 1) % n].theta;
    const width = (((b - a) % TWO_PI) + TWO_PI) % TWO_PI;
    if (width < 3 * h) out.push(a, b);
  }
  return out;
}

export function analyzeSketch(
  sk: Sketch,
  R0: number,
  alphaMax: number = DEFAULT_ALPHA_MAX,
  n: number = DEFAULT_SAMPLES,
): LawAnalysis {
  const samples = sampleSketch(sk, n);
  const range = sRangeOf(sk, samples);
  const jumpList = jumps(sk);
  const at = isPolyline(sk) && jumpList.length === 0 ? atPointsMethod(sk.nodes, R0, alphaMax) : null;
  const a = analyzeSamples(samples, range, R0, alphaMax, at, isComplete(sk), jumpList, narrowGapBorders(sk, n));
  a.corners = corners(sk);
  return a;
}
