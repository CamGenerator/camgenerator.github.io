/**
 * V2b : lois standards, fonctions tapées (math.js), interpolations (spline C2, PCHIP),
 * sauts (deux valeurs au même θ), combinaison des modes par intervalles de θ.
 */

import { describe, expect, it } from 'vitest';
import { analyzeSketch } from '../src/core/analysis';
import { TWO_PI, degToRad } from '../src/core/angles';
import { checkExpr, compileExpr, exprAt } from '../src/core/expr';
import { cubicSlopes, hermite, pchipSlopes } from '../src/core/interp';
import { LAW_KINDS, lawCoefficients, lawDerivs } from '../src/core/laws';
import { profilePolyline } from '../src/core/profile';
import { referenceLaw } from '../src/core/reference';
import {
  addPoint,
  edgeEnds,
  edgeSlope,
  emptySketch,
  evaluateSketch,
  insertEdge,
  isComplete,
  jumps,
  moveNode,
  removeNode,
  setEdge,
  setInterpolation,
  setJump,
  sketchFromPoints,
  type Sketch,
} from '../src/core/sketch';

const D = degToRad;

describe('Lois standards', () => {
  it('f(0) = 0, f(1) = 1, vitesse nulle aux deux bouts, croissante', () => {
    for (const k of LAW_KINDS) {
      expect(lawDerivs(k, 0)[0]).toBeCloseTo(0, 14);
      expect(lawDerivs(k, 1)[0]).toBeCloseTo(1, 14);
      expect(lawDerivs(k, 0)[1]).toBeCloseTo(0, 12);
      expect(lawDerivs(k, 1)[1]).toBeCloseTo(0, 12);
      for (let u = 0.01; u < 1; u += 0.01) expect(lawDerivs(k, u)[1]).toBeGreaterThan(0);
    }
  });

  it('accélération nulle aux bouts (cycloïdale, 3-4-5, 4-5-6-7), à-coup nul (4-5-6-7)', () => {
    for (const k of ['cycloidal', 'poly345', 'poly4567'] as const) {
      expect(lawDerivs(k, 0)[2]).toBeCloseTo(0, 10);
      expect(lawDerivs(k, 1)[2]).toBeCloseTo(0, 10);
    }
    expect(Math.abs(lawDerivs('harmonic', 0)[2])).toBeGreaterThan(1); // à-coups de l'harmonique
    expect(lawDerivs('poly4567', 0)[3]).toBeCloseTo(0, 10);
    expect(lawDerivs('poly4567', 1)[3]).toBeCloseTo(0, 10);
  });

  it('dérivées cohérentes avec des différences finies', () => {
    const h = 1e-5;
    for (const k of LAW_KINDS) {
      for (const u of [0.2, 0.5, 0.77]) {
        const [, d1, d2] = lawDerivs(k, u);
        expect((lawDerivs(k, u + h)[0] - lawDerivs(k, u - h)[0]) / (2 * h)).toBeCloseTo(d1, 6);
        expect((lawDerivs(k, u + h)[1] - lawDerivs(k, u - h)[1]) / (2 * h)).toBeCloseTo(d2, 4);
      }
    }
  });

  it('coefficients classiques (Cv, Ca)', () => {
    expect(lawCoefficients('harmonic').cv).toBeCloseTo(Math.PI / 2, 4);
    expect(lawCoefficients('cycloidal').cv).toBeCloseTo(2, 4);
    expect(lawCoefficients('cycloidal').ca).toBeCloseTo(2 * Math.PI, 3);
    expect(lawCoefficients('poly345').cv).toBeCloseTo(1.875, 4);
    expect(lawCoefficients('poly345').ca).toBeCloseTo(5.7735, 3);
    expect(lawCoefficients('poly4567').cv).toBeCloseTo(2.1875, 4);
  });
});

describe('Fonctions tapées (math.js)', () => {
  it('degrés : θ et la trigonométrie en degrés', () => {
    expect(exprAt('20*(1-cos(theta))', true, Math.PI)).toBeCloseTo(40, 12);
    expect(exprAt('20*(1-cos(θ))', true, D(90))).toBeCloseTo(20, 12);
    expect(exprAt('theta / 2', true, D(90))).toBeCloseTo(45, 12);
  });

  it('radians : comme math.js', () => {
    expect(exprAt('20*(1-cos(theta))', false, Math.PI)).toBeCloseTo(40, 12);
    expect(exprAt('t^2 + x', false, 2)).toBeCloseTo(6, 12);
    expect(exprAt('theta < pi ? 10 : 5', false, 1)).toBe(10);
  });

  it('erreurs en français', () => {
    const a = compileExpr('2*(3', true);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error).toMatch(/Parenthèse/);
    const b = compileExpr('y + 1', true);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error).toMatch(/« y »/);
    const c = compileExpr('foo(theta)', true);
    if (!c.ok) expect(c.error).toMatch(/Fonction inconnue/);
    expect(compileExpr('', true).ok).toBe(false);
  });

  it('vérifie que la fonction est définie et finie sur l’intervalle', () => {
    expect(checkExpr('10 + theta/10', true, 0, Math.PI).ok).toBe(true);
    const r = checkExpr('sqrt(theta - 90)', true, 0, Math.PI);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/θ = 0°/);
    expect(checkExpr('1/(theta - 90)', true, 0, Math.PI).ok).toBe(false);
    expect(checkExpr('log(theta)', true, D(10), D(90)).ok).toBe(true);
  });
});

/** Dérivée seconde d'une cubique d'Hermite aux bouts. */
function hermiteD2(L: number, y0: number, y1: number, m0: number, m1: number) {
  const d = (y1 - y0) / (L * L);
  return { start: 6 * d - (4 * m0 + 2 * m1) / L, end: -6 * d + (2 * m0 + 4 * m1) / L };
}

describe('Interpolations', () => {
  it('spline cubique périodique : C2 aux nœuds, y compris à la fermeture', () => {
    const x = [0, 0.7, 1.5, 2.9, 4.0, 5.2];
    const y = [10, 25, 18, 40, 12, 9];
    const m = cubicSlopes(x, y, TWO_PI);
    const n = x.length;
    for (let i = 0; i < n; i++) {
      const im = (i - 1 + n) % n;
      const Ll = i === 0 ? x[0] + TWO_PI - x[n - 1] : x[i] - x[i - 1];
      const Lr = i === n - 1 ? x[0] + TWO_PI - x[i] : x[i + 1] - x[i];
      const left = hermiteD2(Ll, y[im], y[i], m[im], m[i]).end;
      const right = hermiteD2(Lr, y[i], y[(i + 1) % n], m[i], m[(i + 1) % n]).start;
      expect(right).toBeCloseTo(left, 9);
    }
  });

  it('spline cubique naturelle : s’’ = 0 aux extrémités', () => {
    const x = [0, 1, 2.5, 3];
    const y = [0, 4, 1, 2];
    const m = cubicSlopes(x, y);
    expect(hermiteD2(1, y[0], y[1], m[0], m[1]).start).toBeCloseTo(0, 10);
    expect(hermiteD2(0.5, y[2], y[3], m[2], m[3]).end).toBeCloseTo(0, 10);
  });

  it('spline périodique d’un sinus : proche du sinus', () => {
    const N = 24;
    const x = Array.from({ length: N }, (_, k) => (TWO_PI * k) / N);
    const y = x.map(Math.sin);
    const m = cubicSlopes(x, y, TWO_PI);
    m.forEach((mi, k) => expect(mi).toBeCloseTo(Math.cos(x[k]), 3));
  });

  it('PCHIP : pas de dépassement entre les points, palier respecté', () => {
    const x = [0, 1, 2, 3, 4, 5];
    const y = [0, 0, 10, 10.5, 30, 30];
    const m = pchipSlopes(x, y);
    for (let i = 0; i < x.length - 1; i++) {
      const lo = Math.min(y[i], y[i + 1]);
      const hi = Math.max(y[i], y[i + 1]);
      let prev = -Infinity;
      for (let k = 0; k <= 50; k++) {
        const v = hermite(x[i], y[i], m[i], x[i + 1], y[i + 1], m[i + 1], x[i] + (k / 50) * (x[i + 1] - x[i]));
        expect(v).toBeGreaterThanOrEqual(lo - 1e-12);
        expect(v).toBeLessThanOrEqual(hi + 1e-12);
        expect(v).toBeGreaterThanOrEqual(prev - 1e-12); // monotone (données croissantes)
        prev = v;
      }
    }
  });
});

/** Échantillonne s(θ) sur une grille fine (sans les nœuds). */
function fine(sk: Sketch, n = 3600): number[] {
  return Array.from({ length: n }, (_, k) => evaluateSketch(sk, (TWO_PI * (k + 0.5)) / n));
}

describe('Croquis : lois standards', () => {
  it('came de moteur : levée 10 mm sur 120° en 3-4-5, repos ailleurs', () => {
    let sk = insertEdge(emptySketch(false), 0, 0, D(120), 10, { kind: 'law', law: 'poly345' })!.sketch;
    sk = insertEdge(sk, D(120), 10, D(180), 10, { kind: 'dwell' })!.sketch;
    sk = insertEdge(sk, D(180), 10, D(300), 0, { kind: 'law', law: 'poly345' })!.sketch;
    sk = insertEdge(sk, D(300), 0, TWO_PI, 0, { kind: 'dwell' })!.sketch;
    expect(isComplete(sk)).toBe(true);
    expect(evaluateSketch(sk, D(60))).toBeCloseTo(5, 12);
    expect(evaluateSketch(sk, D(30))).toBeCloseTo(10 * (10 / 64 - 15 / 256 + 6 / 1024), 12);
    expect(edgeSlope(sk, 0, 'end')).toBe(0);
    const a = analyzeSketch(sk, 18);
    expect(a.jumps).toEqual([]);
    // v max = 1,875 · h / β
    const vmax = Math.max(...Array.from(a.derivs.d1).map(Math.abs));
    expect(vmax).toBeCloseTo((1.875 * 10) / D(120), 1);
  });

  it('ajouter un point sur une loi la découpe sans la déformer', () => {
    const sk = insertEdge(emptySketch(false), 0, 0, D(120), 10, { kind: 'law', law: 'cycloidal' })!.sketch;
    const before = [10, 40, 80, 110].map((d) => evaluateSketch(sk, D(d)));
    const r = addPoint(sk, D(50), evaluateSketch(sk, D(50)))!;
    expect(r.sketch.edges[0]).toMatchObject({ kind: 'law', law: 'cycloidal' });
    [10, 40, 80, 110].forEach((d, k) => expect(evaluateSketch(r.sketch, D(d))).toBeCloseTo(before[k], 10));
    // Supprimer le point recolle la loi entière.
    const back = removeNode(r.sketch, r.index);
    expect(back.edges[0]).toEqual({ kind: 'law', law: 'cycloidal' });
  });
});

describe('Croquis : fonctions par morceaux', () => {
  it('une fonction sur 360° : came complète, valeurs exactes', () => {
    const sk = insertEdge(emptySketch(false), 0, 0, TWO_PI, 0, { kind: 'expr', expr: '20*(1-cos(theta))', deg: true })!.sketch;
    expect(isComplete(sk)).toBe(true);
    expect(evaluateSketch(sk, D(90))).toBeCloseTo(20, 12);
    expect(evaluateSketch(sk, D(180))).toBeCloseTo(40, 12);
    expect(jumps(sk)).toEqual([]);
  });

  it('le morceau impose ses valeurs aux nœuds, même si on les déplace', () => {
    let sk = insertEdge(emptySketch(false), 0, 0, D(180), 0, { kind: 'expr', expr: 'theta/10', deg: true })!.sketch;
    expect(sk.nodes[1].s).toBeCloseTo(18, 12);
    sk = moveNode(sk, 1, D(200), 50);
    expect(sk.nodes[1].theta).toBeCloseTo(D(200), 12);
    expect(sk.nodes[1].s).toBeCloseTo(20, 12);
  });

  it('deux morceaux qui ne se raccordent pas : sauts signalés, α ignoré au saut', () => {
    let sk = insertEdge(emptySketch(false), 0, 10, D(180), 10, { kind: 'expr', expr: '10', deg: true })!.sketch;
    sk = insertEdge(sk, D(180), 5, TWO_PI, 5, { kind: 'expr', expr: '5', deg: true })!.sketch;
    expect(isComplete(sk)).toBe(true);
    const j = jumps(sk);
    expect(j.map((x) => [Math.round((x.theta * 180) / Math.PI), x.from, x.to])).toEqual([
      [0, 5, 10],
      [180, 10, 5],
    ]);
    const a = analyzeSketch(sk, 50);
    expect(a.maxAlpha).toBeCloseTo(0, 12);
    // Profil : deux sommets au même θ (marche radiale).
    const poly = profilePolyline([], { R0: 50, thetaF: Math.PI / 2, sigma: -1 }, 72, (t) => evaluateSketch(sk, t), j);
    expect(poly.filter((v) => Math.abs(v.theta - Math.PI) < 1e-12).length).toBe(2);
  });

  it('morceau de fonction puis ligne : raccord continu, ou saut si la valeur demandée diffère', () => {
    const base = insertEdge(emptySketch(false), 0, 0, D(90), 0, { kind: 'expr', expr: '30*sin(theta)', deg: true })!.sketch;
    const ok = insertEdge(base, D(90), 30, TWO_PI, 0, { kind: 'line' })!.sketch;
    expect(evaluateSketch(ok, D(90))).toBeCloseTo(30, 12);
    expect(edgeEnds(ok, 1).sa).toBeCloseTo(30, 12);
    expect(jumps(ok)).toEqual([]);
    const jump = insertEdge(base, D(90), 0, TWO_PI, 0, { kind: 'line' })!.sketch;
    expect(jumps(jump).map((j) => [j.from, j.to])).toEqual([[30, 0]]);
  });
});

describe('Croquis : points imposés et interpolation', () => {
  const ref = sketchFromPoints(referenceLaw(), true);

  it('spline cubique : passe par tous les points, C1 et C2 partout (périodique)', () => {
    const sk = setInterpolation(ref, 'cubic');
    expect(isComplete(sk)).toBe(true);
    for (const nd of sk.nodes) expect(evaluateSketch(sk, nd.theta)).toBeCloseTo(nd.s, 10);
    const n = sk.nodes.length;
    for (let i = 0; i < n; i++) {
      const l = edgeSlope(sk, (i - 1 + n) % n, 'end')!;
      const r = edgeSlope(sk, i, 'start')!;
      expect(r).toBeCloseTo(l, 9);
    }
  });

  it('PCHIP : passe par les points et ne dépasse pas (palier 60–90° exact, s ≥ 10)', () => {
    const sk = setInterpolation(ref, 'pchip');
    for (const nd of sk.nodes) expect(evaluateSketch(sk, nd.theta)).toBeCloseTo(nd.s, 10);
    for (let d = 60; d <= 90; d += 0.5) expect(evaluateSketch(sk, D(d))).toBeCloseTo(60, 10);
    const all = fine(sk);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(Math.max(...all)).toBeLessThanOrEqual(80 + 1e-9);
  });

  it('retour au linéaire : identique à la V1', () => {
    const sk = setInterpolation(setInterpolation(ref, 'cubic'), 'linear');
    expect(fine(sk, 720)).toEqual(fine(ref, 720));
  });

  it('deux valeurs au même θ : saut, gardé par l’interpolation', () => {
    const pts = [
      { theta: 0, s: 10 },
      { theta: D(90), s: 40 },
      { theta: D(90), s: 15 },
      { theta: D(200), s: 10 },
    ];
    const sk = sketchFromPoints(pts, true);
    expect(sk.nodes.length).toBe(3);
    expect(sk.nodes[1]).toMatchObject({ s: 40, s2: 15 });
    expect(evaluateSketch(sk, D(89.999))).toBeCloseTo(40, 2);
    expect(evaluateSketch(sk, D(90.001))).toBeCloseTo(15, 2);
    const cub = setInterpolation(sk, 'cubic');
    expect(jumps(cub).length).toBe(1);
    expect(evaluateSketch(cub, D(89.9999))).toBeCloseTo(40, 2);
    expect(evaluateSketch(cub, D(90.0001))).toBeCloseTo(15, 2);
  });

  it('déplacer un nœud à saut garde la hauteur du saut ; supprimer le saut', () => {
    const sk = sketchFromPoints(
      [
        { theta: 0, s: 10 },
        { theta: D(90), s: 40 },
        { theta: D(90), s: 15 },
        { theta: D(200), s: 10 },
      ],
      true,
    );
    const m = moveNode(sk, 1, D(100), 45);
    expect(m.nodes[1]).toMatchObject({ s: 45, s2: 20 });
    const no = setJump(m, 1, undefined);
    expect(no.nodes[1].s2).toBeUndefined();
    expect(jumps(no)).toEqual([]);
  });

  it('un saut nul disparaît', () => {
    const sk = setJump(sketchFromPoints(referenceLaw(), true), 3, 36.25);
    expect(sk.nodes[3].s2).toBeUndefined();
  });

  it('setEdge : un palier aligne son nœud de fin', () => {
    const sk = setEdge(sketchFromPoints(referenceLaw(), true), 0, { kind: 'dwell' });
    expect(sk.nodes[1].s).toBe(10);
  });
});

describe('Croquis : aides pour les formulaires', () => {
  it('plus grand vide, coupé à 360°', async () => {
    const { largestGap } = await import('../src/core/sketch');
    expect(largestGap(emptySketch(false))).toMatchObject({ ta: 0, tb: TWO_PI });
    const sk = insertEdge(emptySketch(false), D(30), 5, D(90), 10, { kind: 'line' })!.sketch;
    const g = largestGap(sk)!;
    expect(g.ta).toBeCloseTo(D(90), 12);
    expect(g.tb).toBeCloseTo(TWO_PI, 12);
    expect(g.sa).toBe(10);
  });

  it('taper un θ déjà présent crée un saut', async () => {
    const { jumpTo } = await import('../src/core/sketch');
    const sk = sketchFromPoints(referenceLaw(), true);
    const i = sk.nodes.findIndex((nd) => Math.abs(nd.theta - D(50)) < 1e-9);
    const r = jumpTo(sk, i, D(45), 60)!;
    const nd = r.sketch.nodes[r.index];
    expect(nd).toMatchObject({ s: 80, s2: 60 });
    expect(jumps(r.sketch).length).toBe(1);
  });
});

describe('Export CSV d’un croquis', () => {
  it('lignes avec sauts (dont un à 0°) : aller-retour exact', async () => {
    const { lawToCsv, parseLawCsv, sketchCsvPoints } = await import('../src/core/csv');
    const sk = sketchFromPoints(
      [
        { theta: 0, s: 30 },
        { theta: 0, s: 10 },
        { theta: D(90), s: 40 },
        { theta: D(90), s: 15 },
        { theta: D(200), s: 30 },
      ],
      true,
    );
    expect(jumps(sk).length).toBe(2);
    const r = sketchCsvPoints(sk);
    expect(r.sampled).toBe(false);
    const csv = lawToCsv(r.points, r.s360);
    expect(csv).toMatch(/^theta_deg,s_mm\n0,10\n90,40\n90,15\n200,30\n360,30\n$/);
    const back = sketchFromPoints(parseLawCsv(csv).points, true);
    expect(back.nodes).toEqual(sk.nodes);
  });

  it('loi échantillonnée : les deux valeurs du saut sont écrites', async () => {
    const { sketchCsvPoints } = await import('../src/core/csv');
    let sk = insertEdge(emptySketch(false), 0, 0, D(180), 20, { kind: 'law', law: 'poly345' })!.sketch;
    sk = insertEdge(sk, D(180), 20, TWO_PI, 0, { kind: 'line' })!.sketch;
    sk = setJump(sk, 1, 5);
    const r = sketchCsvPoints(sk);
    expect(r.sampled).toBe(true);
    const at180 = r.points.filter((p) => Math.abs(p.theta - Math.PI) < 1e-12).map((p) => p.s);
    expect(at180).toEqual([20, 5]);
    expect(r.points.length).toBe(721);
  });
});
