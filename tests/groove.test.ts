import { describe, expect, it } from 'vitest';
import { TWO_PI, degToRad } from '../src/core/angles';
import type { Pt } from '../src/core/arcs';
import { boreOutline, boreShape } from '../src/core/bore';
import { analyzeCam, groovePlate, inZones, type CamConfig, type Groove } from '../src/core/cam';
import { camGeometry } from '../src/core/camGeometry';
import { derivatives } from '../src/core/derivatives';
import { buildDrawing, toDxf } from '../src/core/exporters';
import { massProperties } from '../src/core/mass';
import { extrudeMesh, meshCheck } from '../src/core/solid';
import { toStep } from '../src/core/step';
import { checkStep } from './stepCheck';

const N = 720;
function sampled(law: (t: number) => number) {
  const s = new Float64Array(N);
  for (let k = 0; k < N; k++) s[k] = law((TWO_PI * k) / N);
  const d = derivatives(s);
  return { samples: s, d1: d.d1, d2: d.d2 };
}
function config(patch: Partial<CamConfig> = {}): CamConfig {
  return {
    R0: 40,
    thetaF: degToRad(90),
    sigma: -1,
    follower: 'roller',
    rg: 8,
    alphaMax: degToRad(30),
    bore: { D: 0, kind: 'point', across: 0, keyW: 0, keyT: 0 },
    Dmax: 0,
    wallMin: 0,
    friction: null,
    ...patch,
  };
}
const groove = (patch: Partial<Groove> = {}): Groove => ({ depth: 7, outerD: 0, clearance: 0.5, ...patch });

/** Distance d'un point à une polyligne fermée. */
function distToLoop(q: Pt, loop: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const u = l2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(q.x - a.x - u * dx, q.y - a.y - u * dy));
  }
  return best;
}

describe('V6b — came à rainure : parois', () => {
  // Loi harmonique lisse : s = 10·(1 − cos θ), course 20 mm.
  const law = (t: number) => 10 * (1 - Math.cos(t));
  const cfg = config({ groove: groove() });
  const geo = camGeometry({ law }, cfg);
  const rw = 8 + 0.25;

  it('les deux parois sont à r_g + j/2 de la courbe primitive (milieu de la rainure)', () => {
    expect(geo.valid).toBe(true);
    expect(geo.outer && geo.outer.length).toBeGreaterThan(700);
    for (const wall of [geo.real, geo.outer!]) {
      let err = 0;
      for (const p of wall) err = Math.max(err, Math.abs(distToLoop(p, geo.pitch) - rw));
      expect(err).toBeLessThan(1e-9 * 80);
    }
    expect(geo.lost).toEqual([]);
    expect(geo.lostOuter).toEqual([]);
  });

  it('rayons extrêmes : paroi intérieure à R0 − j/2, paroi extérieure à R0 + r_g + s max + r_w', () => {
    const rIn = Math.min(...geo.real.map((p) => Math.hypot(p.x, p.y)));
    const rOut = Math.max(...geo.outer!.map((p) => Math.hypot(p.x, p.y)));
    // Paroi intérieure : à la flèche des cordes de la primitive près (720 points, ≈ 0,3 µm ici).
    expect(rIn).toBeCloseTo(40 - 0.25, 3);
    expect(rOut).toBeCloseTo(40 + 8 + 20 + rw, 9);
  });

  it('plateau proposé, plateau choisi, R0 max avec Dmax', () => {
    const auto = groovePlate(cfg, 20)!;
    expect(auto.outerWall).toBeCloseTo(76.25, 12);
    expect(auto.plateR).toBeCloseTo(76.25 + 2 * rw, 12);
    expect(auto.auto).toBe(true);
    const chosen = groovePlate({ ...cfg, groove: groove({ outerD: 200 }) }, 20)!;
    expect(chosen.plateR).toBe(100);
    expect(chosen.ring).toBeCloseTo(23.75, 12);
    expect(groovePlate({ ...cfg, follower: 'knife' }, 20)).toBeNull();
    const a = analyzeCam(sampled(law), { ...cfg, Dmax: 180 });
    expect(a.groove!.width).toBeCloseTo(16.5, 12);
    expect(a.outerDiameter).toBeCloseTo(2 * auto.plateR, 9);
    expect(a.r0.max).toBeCloseTo(90 - 20 - 8 - rw - 2 * rw, 9);
    expect(a.dmax!.exceeded).toBe(true);
    // Plateau choisi : la rainure doit y tenir.
    const b = analyzeCam(sampled(law), { ...cfg, groove: groove({ outerD: 150 }) });
    expect(b.r0.max).toBeCloseTo(75 - 20 - 8 - rw, 9);
    expect(b.groove!.ring).toBeCloseTo(75 - 76.25, 9);
  });

  it('paroi intérieure avec jeu : la paroi autour de l’alésage perd j/2', () => {
    const withBore = { ...cfg, bore: { D: 20, kind: 'round' as const, across: 0, keyW: 0, keyT: 0 }, wallMin: 5 };
    const a = analyzeCam(sampled(law), withBore);
    expect(a.wall!.value).toBeCloseTo(40 - 0.25 - 10, 9);
    // Moins la tolérance de paroi (10⁻⁵ de la taille : moyeu + paroi + course).
    expect(a.r0.wall).toBeCloseTo(10 + 5 + 0.25, 3);
  });
});

describe('V6b — creux trop serrés pour la rainure', () => {
  // s = −10 + 10·cos 3θ : bosses à 0°, 120°, 240° (s″ = −90), creux à 60°, 180°, 300° (s″ = +90).
  const law = (t: number) => -10 + 10 * Math.cos(3 * t);
  const S = sampled(law);
  const roller = config({ R0: 30, rg: 10, alphaMax: degToRad(80) });
  const grooved = { ...roller, groove: groove({ clearance: 0 }) };

  it('le galet seul passe, la rainure non : la paroi extérieure se recoupe dans les creux', () => {
    expect(camGeometry({ law }, roller).lost).toEqual([]);
    const g = camGeometry({ law }, grooved);
    expect(g.lost).toEqual([]);
    expect(g.lostOuter!.length).toBe(3);
    for (const deg of [60, 180, 300]) expect(inZones(degToRad(deg), g.lostOuter!)).toBe(true);
    const a = analyzeCam(S, grooved);
    expect(a.cuspZones).toEqual([]);
    expect(a.groove!.cuspZones.length).toBe(3);
  });

  it('R0 minimal de courbure : bosses pour le galet, creux en plus pour la rainure', () => {
    // Bosse : ρ = r²/(r + 90) ≥ 10 avec r = R0 + 10 ; creux : r²/(90 − r) ≥ 10 avec r = R0 + 10 − 20.
    const root = (-10 + Math.sqrt(100 + 3600)) / 2;
    expect(analyzeCam(S, roller).r0.curvature).toBeCloseTo(root + 10 - 10, 1);
    expect(analyzeCam(S, grooved).r0.curvature).toBeCloseTo(root + 20 - 10, 1);
    const ok = { ...grooved, R0: Math.ceil((root + 10) * 10) / 10 };
    expect(camGeometry({ law }, ok).lostOuter).toEqual([]);
    expect(analyzeCam(S, ok).groove!.cuspZones).toEqual([]);
  });
});

describe('V6b — pièce 3D, masse, STEP et DXF', () => {
  const law = (t: number) => 10 * (1 - Math.cos(t));
  const bore = { D: 20, kind: 'round' as const, across: 0, keyW: 0, keyT: 0 };
  const cfg = config({ groove: groove(), bore });
  const geo = camGeometry({ law }, cfg);
  const plateR = groovePlate(cfg, 20)!.plateR;
  const t = 12;
  const p = 7;

  it('maillage étanche, volume = masse calculée exactement (plateau − alésage − rainure)', () => {
    const n = 6000;
    const m = extrudeMesh(geo.real, boreOutline(bore, cfg.thetaF, n), t, { outer: geo.outer!, plateR, depth: p, nCircle: n });
    const chk = meshCheck(m);
    expect(chk.watertight).toBe(true);
    expect(chk.degenerate).toBe(0);
    expect(m.walls.length).toBe(4);
    const mp = massProperties(geo.real, boreShape(bore, cfg.thetaF), t, 1000, { outer: geo.outer!, plateR, depth: p })!;
    expect(chk.volume / mp.volume).toBeCloseTo(1, 6);
    // Plein moins rainure : même résultat en retirant la rainure d'une came pleine de même plateau.
    const full = Math.PI * (plateR * plateR - 100) * t;
    expect(mp.volume).toBeLessThan(full);
    expect(mp.area).toBeCloseTo(Math.PI * (plateR * plateR - 100), 9);
    // Sans rainure, retirer « rien » redonne une came pleine.
    const solid = massProperties(geo.real, boreShape(bore, cfg.thetaF), t, 1000, { outer: geo.outer!, plateR, depth: 0 })!;
    expect(solid.volume).toBeCloseTo(full, 6);
    // La rainure, plus loin de l'axe d'un côté (course), décale G de l'autre côté.
    expect(mp.e).toBeGreaterThan(0);
  });

  it('sans trou : maillage étanche aussi', () => {
    const m = extrudeMesh(geo.real, null, t, { outer: geo.outer!, plateR, depth: p, nCircle: 360 });
    const chk = meshCheck(m);
    expect(chk.watertight).toBe(true);
    expect(chk.degenerate).toBe(0);
  });

  it('STEP : solide fermé à quatre faces planes (dessous, couronne, fond, noyau)', () => {
    const meta = { name: 'Came', date: new Date('2026-12-16T12:00:00Z') };
    const tol = 1e-3;
    const { text, stats } = toStep(geo.real, boreShape(bore, cfg.thetaF), t, tol, meta, { outer: geo.outer!, plateR, depth: p });
    expect(text).toContain('Came a rainure');
    expect(stats.error).toBeLessThanOrEqual(tol);
    expect(stats.arcs).toBe(4); // plateau + alésage : 2 demi-cercles chacun
    const r = checkStep(text, true);
    // 4 faces planes + 2 demi-cylindres du plateau + 2 de l’alésage + une face par morceau des deux parois.
    expect(r.faces).toBe(stats.faces);
    expect(stats.faces).toBe(4 + 2 + 2 + stats.splines + stats.lines);
    // Plans à z = 0, t − p et t (deux faces à z = t).
    expect(text).toMatch(new RegExp(`CARTESIAN_POINT\\('',\\(0\\.,0\\.,${t - p}\\.\\)\\)`));
    expect(checkStep(toStep(geo.real, null, t, tol, meta, { outer: geo.outer!, plateR, depth: p }).text, false).faces).toBeGreaterThan(6);
  }, 30000); // lent (gros solide) : marge contre les dépassements de temps quand la machine est chargée

  it('DXF : calques RAINURE (paroi extérieure) et PLATEAU (cercle)', () => {
    const { drawing } = buildDrawing({
      real: geo.real,
      pitch: null,
      R0: 40,
      baseCircle: false,
      bore,
      psi0: cfg.thetaF,
      marks: false,
      mode: 'arcs',
      tol: 1e-3,
      groove: { outer: geo.outer!, plateR },
    });
    expect(drawing.layers.map((l) => l.name)).toEqual(['PROFIL', 'RAINURE', 'PLATEAU', 'ALESAGE']);
    expect(drawing.bbox.xmax).toBeCloseTo(plateR, 9);
    const dxf = toDxf(drawing, 'mm');
    expect(dxf).toContain('RAINURE');
    expect((dxf.match(/\r\nCIRCLE\r\n/g) ?? []).length).toBe(2);
  });
});
