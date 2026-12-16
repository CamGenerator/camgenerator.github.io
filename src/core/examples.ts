/**
 * Exemple public de l'éditeur (bouton « Charger l'exemple ») : came de démonstration qui respecte
 * l'angle de pression limite de 30° avec un suiveur à pointe, sans angle vif ni saut.
 *
 * Loi : montée cycloïdale de 20 mm sur 120°, repos haut sur 60°, descente cycloïdale sur 120°,
 * repos bas sur 60°. Elle est donnée par des points tous les 10°, reliés par une spline cubique
 * périodique (lisse, C2), comme si l'utilisateur les avait tapés dans « Points imposés ».
 */

import { degToRad } from './angles';
import type { LawPoint } from './law';
import { compileExpr } from './expr';
import { emptySketch, insertEdge, setInterpolation, sketchFromPoints, type Edge, type Sketch } from './sketch';

/** Levée de l'exemple (mm). */
export const DEMO_LIFT = 20;

/** Diamètre de base de l'exemple (mm) : α max ≈ 26° (< 30°, R0 minimal ≈ 24,3 mm) avec un suiveur à pointe. */
export const DEMO_D0 = 60;

/** Déplacement cycloïdal normalisé : 0 → 1 pour u de 0 à 1, vitesse et accélération nulles aux bouts. */
function cycloid(u: number): number {
  return u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
}

/** s(θ) de l'exemple, θ en degrés dans [0, 360[ (mm). */
export function demoLawDeg(deg: number): number {
  const d = ((deg % 360) + 360) % 360;
  if (d < 120) return DEMO_LIFT * cycloid(d / 120);
  if (d < 180) return DEMO_LIFT;
  if (d < 300) return DEMO_LIFT * (1 - cycloid((d - 180) / 120));
  return 0;
}

/** Points de l'exemple : tous les 10° de 0° à 350° (360° = 0° par fermeture), arrondis au µm. */
export function demoPoints(): LawPoint[] {
  const out: LawPoint[] = [];
  for (let deg = 0; deg < 360; deg += 10) {
    out.push({ theta: degToRad(deg), s: Math.round(demoLawDeg(deg) * 1000) / 1000 });
  }
  return out;
}

// ---------- Tous les exemples proposés par le site ----------


/** Un exemple prêt à charger : loi, diamètre de base proposé (mm). */
export interface SiteExample {
  id: string;
  label: string;
  D0: number;
  sketch: () => Sketch;
}

/** Croquis fait de morceaux [θ début °, θ fin °, expression de θ en degrés]. */
function fromExpressions(pieces: readonly [number, number, string][]): Sketch {
  let sk = emptySketch(true);
  for (const [a, b, expr] of pieces) {
    const ta = degToRad(a);
    const tb = degToRad(b);
    const c = compileExpr(expr, true);
    if (!c.ok) throw new Error(`Exemple invalide : ${expr}`);
    sk = insertEdge(sk, ta, c.fn(ta), tb, c.fn(tb), { kind: 'expr', expr, deg: true })?.sketch ?? sk;
  }
  return sk;
}

/** Morceaux d'un exemple de l'onglet Fonction (pour l'affichage dans le formulaire). */
export interface FnExample extends SiteExample {
  pieces: readonly [number, number, string][];
}

const fnExample = (id: string, label: string, D0: number, pieces: [number, number, string][]): FnExample => ({
  id,
  label,
  D0,
  pieces,
  sketch: () => fromExpressions(pieces),
});

/**
 * Exemples de l'onglet Fonction (θ en degrés, s en mm) : chacun passe tous les contrôles avec le D0
 * proposé (angle de pression ≤ 30°, ni saut ni angle vif, profil fermé), quel que soit le suiveur.
 */
export const FN_EXAMPLES: readonly FnExample[] = [
  fnExample('coeur', 'Came en cœur : 20·(1 − cos θ) sur 360°', 50, [[0, 360, '20*(1-cos(theta))']]),
  fnExample('morceaux', 'Par morceaux : montée cycloïdale, repos, descente, repos', 30, [
    [0, 120, '10*(theta/120 - sin(3*theta)/(2*pi))'],
    [120, 180, '10'],
    [180, 300, '10*(1 - ((theta-180)/120 - sin(3*(theta-180))/(2*pi)))'],
    [300, 360, '0'],
  ]),
  fnExample('harmonique', 'Montée et descente harmoniques : 6·(1 − cos θ) en deux morceaux', 40, [
    [0, 180, '6*(1-cos(theta))'],
    [180, 360, '6*(1-cos(theta))'],
  ]),
];

/** Exemple de l'onglet Lois standards : came de moteur, levée 10 mm sur 120° en 3-4-5. */
export const LAW_EXAMPLE: SiteExample = {
  id: 'moteur',
  label: 'Came de moteur',
  D0: 36,
  sketch: () => {
    let sk = emptySketch(true);
    const steps: [number, number, number, number, Edge][] = [
      [0, 0, 120, 10, { kind: 'law', law: 'poly345' }],
      [120, 10, 180, 10, { kind: 'dwell' }],
      [180, 10, 300, 0, { kind: 'law', law: 'poly345' }],
      [300, 0, 360, 0, { kind: 'dwell' }],
    ];
    for (const [a, sa, b, sb, edge] of steps) sk = insertEdge(sk, degToRad(a), sa, degToRad(b), sb, edge)?.sketch ?? sk;
    return sk;
  },
};

/** Exemple « Charger l'exemple » (onglets Dessin et Points imposés). */
export const DEMO_EXAMPLE: SiteExample = {
  id: 'demo',
  label: 'Exemple',
  D0: DEMO_D0,
  sketch: () => setInterpolation(sketchFromPoints(demoPoints(), true), 'cubic'),
};

/** Tous les exemples du site (pour les tests). */
export const ALL_EXAMPLES: readonly SiteExample[] = [DEMO_EXAMPLE, LAW_EXAMPLE, ...FN_EXAMPLES];
