/**
 * Profil de came et cas de test d'échelle (de l'horlogerie à l'industrie).
 */

import { describe, expect, it } from 'vitest';
import { analyzeLaw } from '../src/core/analysis';
import { TWO_PI, degToRad, radToDeg } from '../src/core/angles';
import { lawToCsv, parseLawCsv } from '../src/core/csv';
import { derivatives } from '../src/core/derivatives';
import { sampleLaw, type LawPoint } from '../src/core/law';
import { minBaseRadius, pressureAngles, maxAbs } from '../src/core/pressure';
import {
  camRotation,
  polarAngle,
  profilePoint,
  profilePolyline,
  thetaAtDirection,
  type CamSettings,
} from '../src/core/profile';

const P = (deg: number, s: number): LawPoint => ({ theta: degToRad(deg), s });

describe('profil de came', () => {
  const settings: CamSettings = { R0: 50, thetaF: Math.PI / 2, sigma: -1 };

  it('θ = 0 est sous le suiveur (en haut), r = R0 + s', () => {
    const p = profilePoint(0, 10, settings);
    expect(p.x).toBeCloseTo(0, 12);
    expect(p.y).toBeCloseTo(60, 12);
  });

  it('sens horaire : ψ = θ_f + θ ; sens trigo : ψ = θ_f − θ', () => {
    expect(polarAngle(degToRad(30), settings)).toBeCloseTo(degToRad(120), 12);
    expect(polarAngle(degToRad(30), { ...settings, sigma: 1 })).toBeCloseTo(degToRad(60), 12);
  });

  it('après une rotation de θ, le point de paramètre θ est sous le suiveur', () => {
    for (const sigma of [1, -1] as const) {
      const st = { ...settings, sigma };
      const theta = degToRad(137);
      const psi = polarAngle(theta, st) + camRotation(theta, st);
      expect(Math.cos(psi)).toBeCloseTo(0, 12);
      expect(Math.sin(psi)).toBeCloseTo(1, 12);
    }
  });

  it('survol de la came : direction → paramètre θ (inverse exact)', () => {
    for (const sigma of [1, -1] as const) {
      const st = { ...settings, sigma };
      const theta = degToRad(211);
      const rot = degToRad(40);
      const psi = polarAngle(theta, st) + rot;
      expect(thetaAtDirection(Math.cos(psi), Math.sin(psi), st, rot)).toBeCloseTo(theta, 12);
    }
  });

  it('polyligne : contient les angles vifs des points saisis, r = R0 + s partout', () => {
    const pts = [P(0, 10), P(45.3, 80), P(200, 20)];
    const poly = profilePolyline(pts, settings, 720);
    expect(poly.some((v) => Math.abs(v.theta - degToRad(45.3)) < 1e-12)).toBe(true);
    const v = poly.find((q) => Math.abs(q.theta - degToRad(45.3)) < 1e-12)!;
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(130, 10);
    expect(poly.length).toBe(721); // 720 + 45,3° (0° et 200° sont déjà sur la grille de 0,5°)
  });
});

describe('cas de test d’échelle', () => {
  it('came « cœur » de chronographe : R0 = 1 mm, montée linéaire de 1,5 mm sur 180°', () => {
    const pts = [P(0, 0), P(180, 1.5)];
    const a = analyzeLaw(pts, 1);
    const slope = 1.5 / Math.PI;
    // Pire cas à 0,5° : s = 1,5·0,5/180 mm.
    const expected = Math.atan(slope / (1 + (1.5 * 0.5) / 180));
    expect(a.maxAlpha).toBeCloseTo(expected, 12);
    expect(a.stroke).toBe(1.5);
    expect(a.rMax).toBe(2.5);
    // Profil fermé et sans perte de précision : rayon exact aux sommets (au nm près et bien mieux).
    const poly = profilePolyline(pts, { R0: 1, thetaF: Math.PI / 2, sigma: -1 });
    const top = poly.find((v) => Math.abs(v.theta - Math.PI) < 1e-12)!;
    expect(Math.abs(Math.hypot(top.x, top.y) - 2.5)).toBeLessThan(1e-12);
    // Export CSV → import : les µm sont conservés.
    const back = parseLawCsv(lawToCsv(pts));
    expect(back.points[1].s).toBe(1.5);
  });

  it('came de moteur : R0 = 18 mm, levée 10 mm sur 120° (loi 3-4-5), repos ensuite', () => {
    const h = 10;
    const beta = degToRad(120);
    const law345 = (u: number) => h * (10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5);
    const pts: LawPoint[] = [];
    for (let d = 0; d <= 120; d += 0.5) pts.push(P(d, law345(d / 120)));
    pts.push(P(240, 10), P(359.5, 0)); // descente linéaire grossière, hors du test
    const a = analyzeLaw(pts, 18);
    // α max analytique sur la montée.
    let alphaRise = 0;
    for (let k = 0; k <= 10000; k++) {
      const u = k / 10000;
      const ds = (h / beta) * (30 * u * u - 60 * u ** 3 + 30 * u ** 4);
      alphaRise = Math.max(alphaRise, Math.atan(ds / (18 + law345(u))));
    }
    const alphaOnRise = maxAbs(a.alpha.subarray(0, 241));
    expect(radToDeg(alphaOnRise.value)).toBeCloseTo(radToDeg(alphaRise), 1);
    expect(radToDeg(alphaRise)).toBeGreaterThan(19);
    expect(radToDeg(alphaRise)).toBeLessThan(23);
  });

  it('grosse came : R0 = 400 mm, course 200 mm ; R0 minimal à la même précision relative', () => {
    const pts = [P(0, 0), P(90, 200), P(180, 200), P(270, 0)];
    const a = analyzeLaw(pts, 400);
    expect(a.stroke).toBe(200);
    const s = sampleLaw(pts);
    const { d1 } = derivatives(s);
    const r0 = a.r0Min;
    expect(radToDeg(maxAbs(pressureAngles(s, d1, r0)).value)).toBeCloseTo(30, 6);
    expect(radToDeg(maxAbs(pressureAngles(s, d1, r0 * (1 - 1e-6))).value)).toBeGreaterThan(30);
  });

  it('aucune constante absolue : la loi ×k donne R0 minimal ×k (de 1 µm à 1 m)', () => {
    const base = [P(0, 0), P(60, 1), P(200, 0.4), P(300, 0.1)];
    const s = sampleLaw(base);
    const { d1 } = derivatives(s);
    const r1 = minBaseRadius(s, d1, degToRad(30));
    for (const k of [1e-3, 1, 1e3]) {
      const sk = s.map((v) => v * k);
      const dk = d1.map((v) => v * k);
      expect(minBaseRadius(sk, dk, degToRad(30)) / (r1 * k)).toBeCloseTo(1, 8);
    }
  });

  it('loi plate : aucun angle de pression, R0 minimal = 0', () => {
    const a = analyzeLaw([P(0, 5)], 10);
    expect(a.maxAlpha).toBe(0);
    expect(a.r0Min).toBe(0);
    // Sous le cercle de base (s < 0), R0 doit compenser : R0 + s > 0.
    const s = new Float64Array(720).fill(-2);
    expect(minBaseRadius(s, new Float64Array(720), degToRad(30))).toBe(2);
    expect(TWO_PI).toBeCloseTo(2 * Math.PI, 15);
  });
});
