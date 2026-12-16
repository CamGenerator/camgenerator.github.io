/**
 * Croquis V2 : segments ligne, arc, spline, palier ; contraintes (s reste une fonction),
 * continuité C1, découpe sans déformation, compatibilité avec la V1.
 */

import { describe, expect, it } from 'vitest';
import { analyzeLaw, analyzeSketch } from '../src/core/analysis';
import { TWO_PI, degToRad, radToDeg } from '../src/core/angles';
import { canRedo, canUndo, createHistory, pushState, redo, replaceState, undo } from '../src/core/history';
import { evaluateLinear } from '../src/core/law';
import { REFERENCE_R0, referenceLaw } from '../src/core/reference';
import {
  addPoint,
  arcMidpoint,
  c1Issues,
  defaultHandles,
  deleteEdge,
  edgeEnds,
  edgePath,
  edgeSlope,
  emptySketch,
  evaluateSketch,
  insertEdge,
  isComplete,
  isFunctionOfTheta,
  maxBulge,
  moveArcMid,
  moveHandle,
  moveNode,
  removeNode,
  setEdgeKind,
  setNode,
  setNodeC1,
  sketchFromPoints,
  splitAt,
  splineControls,
  type Sketch,
} from '../src/core/sketch';

const D = degToRad;

/** Croquis vide sans fermeture automatique + un segment. */
function single(kind: 'line' | 'dwell' | 'spline' | 'arc', ta = 30, sa = 10, tb = 120, sb = 40, k = 1): Sketch {
  const base = insertEdge(emptySketch(false), D(ta), sa, D(tb), sb, { kind: 'line' })!.sketch;
  return kind === 'line' ? base : setEdgeKind(base, 0, kind, k);
}

/** s doit être une fonction : les points du tracé de chaque segment ont θ croissant. */
function pathIsMonotone(sk: Sketch): boolean {
  return sk.edges.every((_, i) => {
    const p = edgePath(sk, i, 200);
    return p.every((q, j) => j === 0 || q.theta >= p[j - 1].theta - 1e-12);
  });
}

describe('compatibilité V1 : polyligne de la loi de référence', () => {
  const pts = referenceLaw();
  const sk = sketchFromPoints(pts);

  it('même s(θ) que l’interpolation linéaire de la V1, partout', () => {
    for (let d = 0; d < 360; d += 0.37) {
      expect(evaluateSketch(sk, D(d))).toBeCloseTo(evaluateLinear(pts, D(d)), 10);
    }
    expect(isComplete(sk)).toBe(true);
  });

  it('même analyse : 63,96° / 334,95 mm (720 points) et 55,56° / 154,9 mm (aux points)', () => {
    const a = analyzeSketch(sk, REFERENCE_R0);
    const b = analyzeLaw(pts, REFERENCE_R0);
    expect(a.maxAlpha).toBeCloseTo(b.maxAlpha, 12);
    expect(a.r0Min).toBeCloseTo(b.r0Min, 6);
    expect(a.atPoints!.maxAlpha).toBeCloseTo(b.atPoints!.maxAlpha, 12);
    expect(a.atPoints!.r0Min).toBeCloseTo(b.atPoints!.r0Min, 6);
    expect(a.stroke).toBe(70);
    expect(a.rMax).toBe(130);
  });
});

describe('outil point (comme en V1)', () => {
  it('1 point : came circulaire ; 2 points : ligne + fermeture automatique', () => {
    const one = addPoint(emptySketch(), D(90), 20)!.sketch;
    expect(evaluateSketch(one, D(300))).toBe(20);
    const two = addPoint(one, D(180), 40)!.sketch;
    expect(evaluateSketch(two, D(135))).toBeCloseTo(30, 10);
    // Fermeture de 180° (40) à 450° (20) : à 360°, on a fait 180° sur 270°.
    expect(evaluateSketch(two, D(0))).toBeCloseTo(40 - (20 * 180) / 270, 10);
    expect(isComplete(two)).toBe(true);
  });

  it('sans fermeture automatique, le segment de fermeture reste non défini', () => {
    let sk = addPoint(emptySketch(false), D(90), 20)!.sketch;
    sk = addPoint(sk, D(180), 40)!.sketch;
    expect(evaluateSketch(sk, D(135))).toBeCloseTo(30, 10);
    expect(evaluateSketch(sk, D(270))).toBeNaN();
    expect(isComplete(sk)).toBe(false);
  });

  it('refusé si un nœud existe déjà à cet angle', () => {
    const sk = addPoint(emptySketch(), D(90), 20)!.sketch;
    expect(addPoint(sk, D(90), 50)).toBeNull();
  });
});

describe('outils ligne, palier, spline, arc', () => {
  it('ligne isolée : définie seulement sur son intervalle', () => {
    const sk = single('line');
    expect(evaluateSketch(sk, D(75))).toBeCloseTo(25, 10);
    expect(evaluateSketch(sk, D(200))).toBeNaN();
    expect(evaluateSketch(sk, D(10))).toBeNaN();
    const a = analyzeSketch(sk, 50);
    expect(a.complete).toBe(false);
    expect(a.defined).toBe(true);
    expect(a.stroke).toBe(30);
    // α calculé seulement sur la partie définie (bords exclus : différences centrées).
    const slope = 30 / D(90);
    expect(radToDeg(a.maxAlpha)).toBeCloseTo(radToDeg(Math.atan(slope / (50 + 10 + 30 * (0.5 / 90)))), 6);
  });

  it('tracer par-dessus : les nœuds intérieurs sont retirés, le reste garde sa forme', () => {
    const poly = sketchFromPoints([10, 20, 30, 40, 50].map((d, i) => ({ theta: D(d * 3), s: i * 5 })));
    const r = insertEdge(poly, D(45), 12, D(135), 30, { kind: 'dwell' })!;
    const sk = r.sketch;
    expect(sk.nodes.map((n) => Math.round(radToDeg(n.theta)))).toEqual([30, 45, 135, 150]);
    // Palier : s(135°) forcé à s(45°).
    expect(evaluateSketch(sk, D(100))).toBe(12);
    expect(sk.nodes[2].s).toBe(12);
    // Avant 45° : la ligne 30°→60° a été coupée puis son extrémité déplacée à 12.
    expect(evaluateSketch(sk, D(30))).toBe(0);
  });

  it('palier : déplacer un nœud entraîne l’autre (il reste horizontal)', () => {
    const sk = single('dwell', 30, 10, 120, 99);
    expect(evaluateSketch(sk, D(100))).toBe(10);
    const moved = moveNode(sk, 1, D(130), 25);
    expect(moved.nodes[0].s).toBe(25);
    expect(evaluateSketch(moved, D(60))).toBe(25);
  });

  it('spline par défaut : départ et arrivée à pente nulle, symétrique', () => {
    const sk = single('spline', 0, 0, 90, 10);
    expect(edgeSlope(sk, 0, 'start')).toBeCloseTo(0, 12);
    expect(edgeSlope(sk, 0, 'end')).toBeCloseTo(0, 12);
    expect(evaluateSketch(sk, D(45))).toBeCloseTo(5, 9);
    expect(isFunctionOfTheta(sk)).toBe(true);
  });

  it('spline : une poignée tirée en arrière est bloquée (s reste une fonction)', () => {
    const sk = single('spline', 0, 0, 90, 10);
    const back = moveHandle(sk, 0, 1, D(-40), 30);
    expect(splineControls(back, 0)!.p1.theta).toBeCloseTo(0, 12);
    const far = moveHandle(sk, 0, 1, D(400), 30);
    expect(isFunctionOfTheta(far)).toBe(true);
    expect(pathIsMonotone(far)).toBe(true);
    // Les deux poignées croisées au maximum : toujours une fonction.
    let x = moveHandle(sk, 0, 2, D(-200), -20);
    x = moveHandle(x, 0, 1, D(500), 40);
    expect(isFunctionOfTheta(x)).toBe(true);
    expect(pathIsMonotone(x)).toBe(true);
  });

  it('spline : tirer une poignée ne modifie pas l’autre (elle est bloquée, pas l’autre réduite)', () => {
    const sk = single('spline', 0, 0, 90, 10);
    const a = moveHandle(sk, 0, 1, D(500), 30); // poignée 1 au maximum (4L/3 avec l'autre à L/3)
    const h1 = splineControls(a, 0)!.p1;
    expect(h1.theta).toBeCloseTo(D(120) * 0.999, 9);
    const b = moveHandle(a, 0, 2, D(-200), -20);
    expect(splineControls(b, 0)!.p1.theta).toBeCloseTo(h1.theta, 12);
    expect(splineControls(b, 0)!.p1.s).toBeCloseTo(h1.s, 12);
    expect(isFunctionOfTheta(b)).toBe(true);
    expect(pathIsMonotone(b)).toBe(true);
  });

  it('spline : rapprocher les nœuds réduit les poignées au lieu de casser la fonction', () => {
    let sk = single('spline', 0, 0, 90, 10);
    sk = moveHandle(sk, 0, 1, D(80), 20);
    sk = moveHandle(sk, 0, 2, D(10), -10);
    const squeezed = moveNode(sk, 1, D(20), 10);
    expect(isFunctionOfTheta(squeezed)).toBe(true);
    expect(pathIsMonotone(squeezed)).toBe(true);
  });

  it('arc : passe par son point milieu, flèche bornée (pas de tangente verticale)', () => {
    const k = 1 / D(1); // 1 mm par degré
    const sk = single('arc', 0, 0, 90, 0, k);
    const mid = arcMidpoint(sk, 0)!;
    expect(evaluateSketch(sk, mid.theta)).toBeCloseTo(mid.s, 9);
    // On tire le milieu très haut : la flèche est bornée par la marge de 1°.
    const big = moveArcMid(sk, 0, D(45), 1000);
    const edge = big.edges[0];
    expect(edge.kind).toBe('arc');
    if (edge.kind === 'arc') expect(edge.bulge).toBeCloseTo(maxBulge(edgeEnds(big, 0), k), 12);
    expect(pathIsMonotone(big)).toBe(true);
    // Corde horizontale de 90 « mm » : demi-cercle presque complet, flèche ≈ 45 mm.
    expect(arcMidpoint(big, 0)!.s).toBeGreaterThan(40);
    expect(arcMidpoint(big, 0)!.s).toBeLessThan(45);
  });

  it('arc : pentes aux extrémités cohérentes avec la courbe', () => {
    const k = 1 / D(1);
    let sk = single('arc', 0, 0, 90, 30, k);
    sk = moveArcMid(sk, 0, D(40), 30);
    const h = 1e-6;
    const numStart = (evaluateSketch(sk, h) - evaluateSketch(sk, 0)) / h;
    expect(edgeSlope(sk, 0, 'start')!).toBeCloseTo(numStart, 2);
  });
});

describe('découpe d’un segment sans changer sa forme', () => {
  const check = (sk: Sketch, at: number) => {
    const r = splitAt(sk, D(at), 0);
    for (let d = 31; d < 119; d += 3.3) {
      expect(evaluateSketch(r.sketch, D(d))).toBeCloseTo(evaluateSketch(sk, D(d)), 8);
    }
    expect(r.sketch.nodes.length).toBe(sk.nodes.length + 1);
  };

  it('spline (de Casteljau)', () => {
    let sk = single('spline');
    sk = moveHandle(sk, 0, 1, D(70), 50);
    check(sk, 57);
  });

  it('arc (même cercle)', () => {
    let sk = single('arc', 30, 10, 120, 40, 1 / D(1));
    sk = moveArcMid(sk, 0, D(70), 35);
    check(sk, 88);
  });

  it('ligne et palier', () => {
    check(single('line'), 50);
    check(single('dwell'), 50);
  });
});

describe('continuité C1', () => {
  it('ligne puis spline : la spline part avec la pente de la ligne', () => {
    let sk = insertEdge(emptySketch(false), D(0), 0, D(60), 30, { kind: 'line' })!.sketch;
    sk = insertEdge(sk, D(60), 30, D(150), 40, { kind: 'line' })!.sketch;
    sk = setEdgeKind(sk, 1, 'spline');
    expect(edgeSlope(sk, 1, 'start')).toBeCloseTo(0, 12);
    sk = setNodeC1(sk, 1, true);
    expect(edgeSlope(sk, 1, 'start')!).toBeCloseTo(edgeSlope(sk, 0, 'end')!, 9);
    expect(c1Issues(sk)).toEqual([]);
    // Déplacer le nœud de départ change la pente de la ligne : la spline suit.
    sk = moveNode(sk, 0, D(0), 10);
    expect(edgeSlope(sk, 1, 'start')!).toBeCloseTo(edgeSlope(sk, 0, 'end')!, 9);
  });

  it('deux splines : la poignée tirée impose sa pente à l’autre côté', () => {
    let sk = insertEdge(emptySketch(false), D(0), 0, D(90), 20, { kind: 'line' })!.sketch;
    sk = insertEdge(sk, D(90), 20, D(180), 0, { kind: 'line' })!.sketch;
    sk = setEdgeKind(setEdgeKind(sk, 0, 'spline'), 1, 'spline');
    sk = setNodeC1(sk, 1, true);
    sk = moveHandle(sk, 0, 2, D(60), 5); // pente imposée par la gauche
    expect(edgeSlope(sk, 1, 'start')!).toBeCloseTo(edgeSlope(sk, 0, 'end')!, 9);
    expect(edgeSlope(sk, 0, 'end')!).toBeCloseTo(15 / D(30), 9);
    expect(isFunctionOfTheta(sk)).toBe(true);
  });

  it('spline puis arc raide : la poignée pivote (pas de plongeon de la spline)', () => {
    const k = 1 / D(1);
    let sk = insertEdge(emptySketch(false), D(0), 10, D(90), 0, { kind: 'spline', ...defaultHandles(D(90)) })!.sketch;
    sk = insertEdge(sk, D(90), 0, D(180), 0, { kind: 'arc', k, bulge: 0 })!.sketch;
    sk = moveArcMid(sk, 1, D(135), 1000); // arc presque en demi-cercle : départ très raide
    sk = setNodeC1(sk, 1, true);
    expect(edgeSlope(sk, 0, 'end')!).toBeCloseTo(edgeSlope(sk, 1, 'start')!, 6);
    let min = Infinity;
    for (let d = 0; d <= 90; d += 0.5) min = Math.min(min, evaluateSketch(sk, D(d)));
    expect(min).toBeGreaterThan(-10 / 2); // au plus une demi-hauteur sous le nœud
    expect(isFunctionOfTheta(sk)).toBe(true);
    // Appliquer les contraintes une seconde fois ne change rien (pas de dérive).
    const again = setNodeC1(sk, 1, true);
    expect(again.edges[0]).toEqual(sk.edges[0]);
  });

  it('deux lignes : C1 impossible, signalé', () => {
    let sk = insertEdge(emptySketch(false), D(0), 0, D(60), 30, { kind: 'line' })!.sketch;
    sk = insertEdge(sk, D(60), 30, D(150), 40, { kind: 'line' })!.sketch;
    sk = setNodeC1(sk, 1, true);
    expect(c1Issues(sk)).toEqual([1]);
  });
});

describe('suppression et saisie au clavier', () => {
  it('supprimer un nœud fusionne ses segments ; supprimer un segment retire les nœuds isolés', () => {
    const poly = sketchFromPoints([0, 90, 180, 270].map((d) => ({ theta: D(d), s: d / 10 })));
    const r = removeNode(poly, 1);
    expect(r.nodes.length).toBe(3);
    expect(evaluateSketch(r, D(90))).toBeCloseTo(9, 10);
    const lone = single('line');
    expect(deleteEdge(lone, 0).nodes.length).toBe(0);
    const d = deleteEdge(poly, 1);
    expect(evaluateSketch(d, D(135))).toBeNaN();
    expect(d.nodes.length).toBe(4);
  });

  it('θ saisi hors des voisins : le nœud change de place', () => {
    const poly = sketchFromPoints([0, 90, 180, 270].map((d) => ({ theta: D(d), s: d / 10 })));
    const r = setNode(poly, 1, D(200), 50)!;
    expect(r.sketch.nodes.map((n) => Math.round(radToDeg(n.theta)))).toEqual([0, 180, 200, 270]);
    expect(evaluateSketch(r.sketch, D(200))).toBe(50);
    expect(setNode(poly, 1, D(180), 50)).toBeNull();
  });

  it('un segment ne franchit jamais ses voisins (glissement bloqué)', () => {
    const poly = sketchFromPoints([0, 90, 180].map((d) => ({ theta: D(d), s: 1 })));
    const m = moveNode(poly, 1, D(300), 5);
    expect(m.nodes[1].theta).toBeLessThan(D(180));
    expect(isFunctionOfTheta(m)).toBe(true);
  });

  it('segment jusqu’à 360° : le nœud de fin est celui de 0°', () => {
    const sk = insertEdge(emptySketch(false), D(270), 5, TWO_PI, 0, { kind: 'line' })!.sketch;
    expect(sk.nodes.map((n) => Math.round(radToDeg(n.theta)))).toEqual([0, 270]);
    expect(evaluateSketch(sk, D(315))).toBeCloseTo(2.5, 10);
    expect(evaluateSketch(sk, D(100))).toBeNaN();
  });
});

describe('échelle horlogère : rien d’absolu', () => {
  it('spline de 1,5 µm de course : contraintes et découpe exactes', () => {
    let sk = insertEdge(emptySketch(false), D(0), 0, D(180), 0.0015, { kind: 'spline', h1: { dt: 1, ds: 0 }, h2: { dt: -1, ds: 0 } })!.sketch;
    sk = moveHandle(sk, 0, 1, D(170), 0.002);
    expect(isFunctionOfTheta(sk)).toBe(true);
    const r = splitAt(sk, D(77), 0);
    expect(evaluateSketch(r.sketch, D(120))).toBeCloseTo(evaluateSketch(sk, D(120)), 14);
  });
});

describe('annuler / rétablir', () => {
  it('pile d’historique', () => {
    let h = createHistory(1);
    h = pushState(h, 2);
    h = pushState(h, 3);
    h = replaceState(h, 4); // glissement : pas de nouvelle étape
    expect(h.present).toBe(4);
    h = undo(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(4);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    expect(canUndo(h)).toBe(false);
    h = pushState(h, 9);
    expect(canRedo(h)).toBe(false);
  });
});
