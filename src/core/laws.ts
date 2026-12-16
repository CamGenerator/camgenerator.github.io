/**
 * Lois standards de came, normalisées : u ∈ [0, 1] (avancement en θ), f(u) ∈ [0, 1] (avancement en s).
 * Sur un intervalle [θa, θb] : s(θ) = sa + (sb − sa) · f((θ − θa) / (θb − θa)).
 *
 *   uniforme      f = u                                    (chocs : vitesse discontinue)
 *   harmonique    f = (1 − cos πu) / 2                     (accélération discontinue aux bouts)
 *   cycloïdale    f = u − sin(2πu) / (2π)                  (accélération nulle aux bouts)
 *   3-4-5         f = 10u³ − 15u⁴ + 6u⁵                     (vitesse et accélération nulles aux bouts)
 *   4-5-6-7       f = 35u⁴ − 84u⁵ + 70u⁶ − 20u⁷              (vitesse, accélération et à-coup nuls)
 * Le palier (s constant) et l'uniforme (ligne) sont des segments à part dans le croquis.
 */

export type LawKind = 'harmonic' | 'cycloidal' | 'poly345' | 'poly4567';

export const LAW_KINDS: readonly LawKind[] = ['harmonic', 'cycloidal', 'poly345', 'poly4567'];

export const LAW_LABELS: Record<LawKind, string> = {
  harmonic: 'Harmonique (cosinus)',
  cycloidal: 'Cycloïdale',
  poly345: 'Polynomiale 3-4-5',
  poly4567: 'Polynomiale 4-5-6-7',
};

export function isLawKind(x: unknown): x is LawKind {
  return typeof x === 'string' && (LAW_KINDS as readonly string[]).includes(x);
}

const PI = Math.PI;

/** f(u) et ses dérivées f', f'', f''' par rapport à u, pour u ∈ [0, 1]. */
export function lawDerivs(kind: LawKind, u: number): [number, number, number, number] {
  switch (kind) {
    case 'harmonic':
      return [
        (1 - Math.cos(PI * u)) / 2,
        (PI / 2) * Math.sin(PI * u),
        ((PI * PI) / 2) * Math.cos(PI * u),
        -((PI * PI * PI) / 2) * Math.sin(PI * u),
      ];
    case 'cycloidal':
      return [
        u - Math.sin(2 * PI * u) / (2 * PI),
        1 - Math.cos(2 * PI * u),
        2 * PI * Math.sin(2 * PI * u),
        4 * PI * PI * Math.cos(2 * PI * u),
      ];
    case 'poly345': {
      const u2 = u * u;
      const u3 = u2 * u;
      return [
        10 * u3 - 15 * u3 * u + 6 * u3 * u2,
        30 * u2 - 60 * u3 + 30 * u2 * u2,
        60 * u - 180 * u2 + 120 * u3,
        60 - 360 * u + 360 * u2,
      ];
    }
    case 'poly4567': {
      const u2 = u * u;
      const u3 = u2 * u;
      const u4 = u2 * u2;
      return [
        35 * u4 - 84 * u4 * u + 70 * u4 * u2 - 20 * u4 * u3,
        140 * u3 - 420 * u4 + 420 * u4 * u - 140 * u4 * u2,
        420 * u2 - 1680 * u3 + 2100 * u4 - 840 * u4 * u,
        840 * u - 5040 * u2 + 8400 * u3 - 4200 * u4,
      ];
    }
  }
}

/** f(u), u borné à [0, 1]. */
export function lawValue(kind: LawKind, u: number): number {
  return lawDerivs(kind, Math.min(1, Math.max(0, u)))[0];
}

/**
 * Coefficients sans dimension (maxima de |f'|, |f''|, |f'''| sur [0, 1]) :
 * v max = Cv·h/β, a max = Ca·h/β², j max = Cj·h/β³ (h course, β ouverture en rad).
 */
export function lawCoefficients(kind: LawKind): { cv: number; ca: number; cj: number } {
  let cv = 0;
  let ca = 0;
  let cj = 0;
  const N = 2000;
  for (let k = 0; k <= N; k++) {
    const [, d1, d2, d3] = lawDerivs(kind, k / N);
    cv = Math.max(cv, Math.abs(d1));
    ca = Math.max(ca, Math.abs(d2));
    cj = Math.max(cj, Math.abs(d3));
  }
  return { cv, ca, cj };
}

/** Commentaire court affiché dans l'onglet « Lois standards ». */
export const LAW_NOTES: Record<LawKind | 'uniform' | 'dwell', string> = {
  uniform: 'Vitesse constante. Chocs aux extrémités (accélération infinie) : à éviter sauf à basse vitesse.',
  harmonic: 'Vitesse nulle aux extrémités, mais accélération discontinue (à-coups).',
  cycloidal: 'Vitesse et accélération nulles aux extrémités. Très douce, accélération un peu plus forte.',
  poly345: 'Vitesse et accélération nulles aux extrémités. Bon compromis, très utilisée.',
  poly4567: 'Vitesse, accélération et à-coup nuls aux extrémités. La plus douce pour les hautes vitesses.',
  dwell: 's constant : le suiveur reste immobile.',
};
