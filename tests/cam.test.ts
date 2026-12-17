/**
 * V3 : came réelle (pointe, galet, plat), courbure, alésage, Dmax, paroi, R0 minimal, coincement.
 * Cas exacts : un disque excentré (rayon Rc, excentration e) donne une loi connue pour chaque suiveur,
 * et le profil réel recalculé doit redonner ce disque.
 */

import { describe, expect, it } from 'vitest';
import { analyzeLaw } from '../src/core/analysis';
import { TWO_PI, degToRad, radToDeg } from '../src/core/angles';
import {
  analyzeCam,
  boreOutline,
  inZones,
  keyDefaults,
  maskZones,
  r0Limits,
  type CamConfig,
  type FollowerKind,
} from '../src/core/cam';
import { camGeometry } from '../src/core/camGeometry';
import { derivatives } from '../src/core/derivatives';
import { REFERENCE_R0, referenceLaw } from '../src/core/reference';

const N = 720;

function sampled(law: (t: number) => number) {
  const s = new Float64Array(N);
  for (let k = 0; k < N; k++) s[k] = law((TWO_PI * k) / N);
  const d = derivatives(s);
  return { samples: s, d1: d.d1, d2: d.d2 };
}

function config(patch: Partial<CamConfig> = {}): CamConfig {
  return {
    R0: 30,
    thetaF: degToRad(90),
    sigma: -1,
    follower: 'knife',
    rg: 0,
    alphaMax: degToRad(30),
    bore: { D: 0, kind: 'round', across: 0, keyW: 0, keyT: 0 },
    Dmax: 0,
    wallMin: 0,
    friction: null,
    ...patch,
  };
}

/** Écart max des sommets du profil réel au cercle (centre E, rayon Rc). */
function circleError(pts: { x: number; y: number }[], ex: number, ey: number, Rc: number): number {
  let err = 0;
  for (const p of pts) err = Math.max(err, Math.abs(Math.hypot(p.x - ex, p.y - ey) - Rc));
  return err;
}

describe('disque excentré : profil réel exact', () => {
  const Rc = 40;
  const e = 10;
  const R0 = Rc - e;
  const orientations: [number, 1 | -1][] = [
    [90, -1],
    [90, 1],
    [0, -1],
    [217, 1],
  ];

  for (const [thetaFDeg, sigma] of orientations) {
    const thetaF = degToRad(thetaFDeg);
    const ex = e * Math.cos(thetaF);
    const ey = e * Math.sin(thetaF);

    it(`pointe (θ_f = ${thetaFDeg}°, σ = ${sigma})`, () => {
      const law = (t: number) => e * Math.cos(t) + Math.sqrt(Rc * Rc - e * e * Math.sin(t) ** 2) - R0;
      const g = camGeometry({ law }, config({ R0, thetaF, sigma }));
      expect(g.valid).toBe(true);
      expect(g.real).toBe(g.pitch);
      expect(circleError(g.real, ex, ey, Rc)).toBeLessThan(1e-9);
    });

    it(`galet r_g = 8 (θ_f = ${thetaFDeg}°, σ = ${sigma})`, () => {
      const rg = 8;
      const Rp = R0 + rg;
      const law = (t: number) => e * Math.cos(t) + Math.sqrt((Rc + rg) ** 2 - e * e * Math.sin(t) ** 2) - Rp;
      const cfg = config({ R0, thetaF, sigma, follower: 'roller', rg });
      const g = camGeometry({ law }, cfg);
      expect(g.valid).toBe(true);
      expect(circleError(g.pitch, ex, ey, Rc + rg)).toBeLessThan(1e-9);
      // Érosion sur des cordes de la primitive : écart ≤ flèche des cordes (≈ 5·10⁻⁴ mm ici).
      expect(circleError(g.real, ex, ey, Rc)).toBeLessThan(1e-3);
      expect(g.lost).toEqual([]);
      // Sommets dans l'ordre de θ.
      for (let i = 1; i < g.real.length; i++) expect(g.real[i].theta).toBeGreaterThanOrEqual(g.real[i - 1].theta - 1e-9);
      const a = analyzeCam(sampled(law), cfg);
      expect(a.rhoConvex!.value).toBeCloseTo(Rc, 2);
      expect(a.rhoConcave).toBeNull();
      expect(a.cuspZones).toEqual([]);
      expect(a.outerDiameter).toBeCloseTo(2 * (Rc + e), 9);
    });

    it(`plat (θ_f = ${thetaFDeg}°, σ = ${sigma})`, () => {
      // Support du disque : h = Rc + e·cos θ, donc s = e·(1 + cos θ) avec R0 = Rc − e.
      const law = (t: number) => e * (1 + Math.cos(t));
      const cfg = config({ R0, thetaF, sigma, follower: 'flat' });
      const g = camGeometry({ law }, cfg);
      expect(g.valid).toBe(true);
      expect(circleError(g.real, ex, ey, Rc)).toBeLessThan(1e-9);
      expect(g.lost).toEqual([]);
      const a = analyzeCam(sampled(law), cfg);
      expect(a.maxAlpha).toBe(0);
      expect(a.rhoConvex!.value).toBeCloseTo(Rc, 3);
      // Contact décalé de e = −σ·s' = ±10·sin θ : plateau centré 2 × 10 mm + 10 %.
      expect(a.plate!.eMax).toBeCloseTo(e, 3);
      expect(a.plate!.eMin).toBeCloseTo(-e, 3);
      expect(a.plate!.width).toBeCloseTo(22, 2);
    });
  }
});

describe('profil qui se recoupe', () => {
  // s = 10·(1 − cos 3θ) : bosses serrées à 60°, 180°, 300° (s'' = −90 mm/rad²).
  const law = (t: number) => 10 * (1 - Math.cos(3 * t));
  const S = sampled(law);

  it('galet trop gros : contact perdu sur les bosses, R0 minimal imposé par la courbure', () => {
    // α max large : seule la courbure compte ici.
    const cfg = config({ R0: 5, follower: 'roller', rg: 20, alphaMax: degToRad(80) });
    const g = camGeometry({ law }, cfg);
    expect(g.valid).toBe(true);
    expect(g.lost.length).toBe(3);
    for (const deg of [60, 180, 300]) expect(inZones(degToRad(deg), g.lost)).toBe(true);
    expect(inZones(degToRad(0), g.lost)).toBe(false);
    const a = analyzeCam(S, cfg);
    expect(a.cuspZones.length).toBe(3);
    // Au sommet : ρ = r² / (r + 90) ≥ 20 ⇔ r ≥ 10 + √1900, r = R0 + r_g + 20.
    const expected = 10 + Math.sqrt(1900) - 40;
    expect(a.r0.curvature).toBeCloseTo(expected, 2);
    expect(a.r0.governing).toBe('curvature');
    // Avec ce R0 (arrondi au-dessus), plus de contact perdu.
    const ok = config({ R0: Math.ceil(expected * 10) / 10, follower: 'roller', rg: 20, alphaMax: degToRad(80) });
    expect(camGeometry({ law }, ok).lost).toEqual([]);
    expect(analyzeCam(S, ok).cuspZones).toEqual([]);
  });

  it('plat : rebroussement si R0 + s + s″ ≤ 0', () => {
    const cfg = config({ R0: 50, follower: 'flat' });
    const a = analyzeCam(S, cfg);
    // ρ = 60 + 80·cos 3θ : négatif autour de 60°, 180°, 300°.
    expect(a.cuspZones.length).toBe(3);
    expect(camGeometry({ law }, cfg).lost.length).toBe(3);
    // min(s + s″) = −70 → R0 ≥ 70.
    expect(a.r0.curvature).toBeCloseTo(70, 1);
    expect(a.r0.governing).toBe('curvature');
    const ok = config({ R0: 71, follower: 'flat' });
    expect(camGeometry({ law }, ok).lost).toEqual([]);
    expect(analyzeCam(S, ok).cuspZones).toEqual([]);
  });

  it('profil qui passe par l’axe : géométrie invalide', () => {
    expect(camGeometry({ law: (t) => -40 + 10 * Math.cos(t) }, config({ R0: 30 })).valid).toBe(false);
    const a = analyzeCam(sampled((t) => -40 + 10 * Math.cos(t)), config({ R0: 30 }));
    expect(a.centerCrossing).toBe(true);
  });
});

describe('cas de référence avec les nouveaux suiveurs', () => {
  const law = analyzeLaw(referenceLaw(), REFERENCE_R0);
  const S = { samples: law.samples, d1: law.derivs.d1, d2: law.derivs.d2 };

  it('pointe : mêmes résultats que la V1 (63,96° ; R0 min 334,95 mm)', () => {
    const a = analyzeCam(S, config({ R0: REFERENCE_R0 }));
    expect(radToDeg(a.maxAlpha)).toBeCloseTo(63.96, 2);
    expect(a.maxAlpha).toBe(law.maxAlpha);
    expect(a.r0.alpha).toBeCloseTo(law.r0Min, 9);
    expect(a.r0.min).toBeCloseTo(334.95, 1);
    expect(a.r0.governing).toBe('alpha');
    expect(a.outerDiameter).toBe(2 * 130);
    // Zones où α > 30° : la montée 5–45°, la descente 45–50°, etc.
    expect(inZones(degToRad(20), a.alphaZones)).toBe(true);
    expect(inZones(degToRad(75), a.alphaZones)).toBe(false);
  });

  it('galet : α calculé au centre du galet, R0 minimal plus petit de r_g', () => {
    const a = analyzeCam(S, config({ R0: REFERENCE_R0, follower: 'roller', rg: 10 }));
    const knife = analyzeCam(S, config({ R0: REFERENCE_R0 + 10 }));
    expect(a.maxAlpha).toBeCloseTo(knife.maxAlpha, 12);
    expect(a.r0.alpha).toBeCloseTo(knife.r0.alpha - 10, 6);
  });

  it('plat : angle de pression nul', () => {
    const a = analyzeCam(S, config({ R0: REFERENCE_R0, follower: 'flat' }));
    expect(a.maxAlpha).toBe(0);
    expect(a.alphaZones).toEqual([]);
    expect(a.r0.alpha).toBe(0);
  });

  it('conflit Dmax / angle de pression : solutions chiffrées', () => {
    const cfg = config({ R0: REFERENCE_R0, Dmax: 400 });
    const a = analyzeCam(S, cfg);
    expect(a.dmax!.exceeded).toBe(false);
    expect(a.r0.max).toBe(200 - 80);
    const c = a.conflict!;
    expect(c.r0Needed).toBeCloseTo(334.95, 1);
    expect(c.r0Allowed).toBe(120);
    // α obtenu en prenant le plus grand R0 permis.
    const at120 = analyzeCam(S, config({ R0: 120 }));
    expect(c.alphaAtAllowed).toBeCloseTo(at120.maxAlpha, 12);
    // Course réduite : la loi mise à l'échelle passe tout juste.
    const k = c.strokeAllowed! / 70;
    expect(k).toBeGreaterThan(0);
    expect(k).toBeLessThan(1);
    const s2 = { samples: S.samples.map((v) => v * k), d1: S.d1.map((v) => v * k), d2: S.d2.map((v) => v * k) };
    const lim = r0Limits(s2.samples, s2.d1, s2.d2, cfg);
    expect(lim.min + 80 * k).toBeCloseTo(200, 3);
    expect(c.flatR0).not.toBeNull();
  });

  it('Dmax dépassé : excès et zones', () => {
    const a = analyzeCam(S, config({ R0: REFERENCE_R0, Dmax: 240 }));
    expect(a.dmax!.exceeded).toBe(true);
    expect(a.dmax!.excess).toBeCloseTo(10, 12);
    expect(inZones(degToRad(45), a.dmax!.zones)).toBe(true);
    expect(inZones(degToRad(180), a.dmax!.zones)).toBe(false);
  });

  it('coincement : tan α ≥ L / (2·f·b)', () => {
    const a = analyzeCam(S, config({ R0: REFERENCE_R0, friction: { f: 0.2, L: 40, b: 60 } }));
    expect(radToDeg(a.jam!.limit)).toBeCloseTo(radToDeg(Math.atan(40 / 24)), 9);
    expect(a.jam!.zones.length).toBeGreaterThan(0);
    for (const z of a.jam!.zones) {
      const k = Math.round((z.from / TWO_PI) * N) % N;
      expect(Math.abs(a.alpha[k])).toBeGreaterThanOrEqual(a.jam!.limit);
    }
    const flat = analyzeCam(S, config({ R0: REFERENCE_R0, follower: 'flat', friction: { f: 0.2, L: 40, b: 60 } }));
    expect(flat.jam!.kind).toBe('offset');
    expect(flat.jam!.limit).toBe(100);
  });
});

describe('alésage et paroi', () => {
  const law = (t: number) => 5 * (1 - Math.cos(t));
  const S = sampled(law);

  it('dépassement invisible d’une spline sous s = 0 : pas de fausse alerte de paroi', () => {
    // s descend à −35 nm (spline) ; alésage Ø40, paroi 10, R0 = 30 : la paroi vaut 10 mm à 35 nm près.
    const dip = sampled((t) => 10 * (1 - Math.cos(t)) - 3.5e-5 * Math.exp(-(t ** 2) * 50));
    const cfg = config({ bore: { D: 40, kind: 'round', across: 0, keyW: 0, keyT: 0 }, wallMin: 10 });
    const c = analyzeCam(dip, cfg);
    expect(c.wall!.value).toBeLessThan(10);
    expect(c.wall!.ok).toBe(true);
    expect(c.r0.min).toBeLessThanOrEqual(30);
    // Un vrai manque (0,01 mm sur une came de 60 mm) reste signalé.
    const thin = analyzeCam(dip, config({ ...cfg, R0: 29.99 }));
    expect(thin.wall!.ok).toBe(false);
    expect(thin.r0.min).toBeGreaterThan(29.99);
  });

  it('clavettes DIN 6885 et proportions hors tableau', () => {
    expect(keyDefaults(20)).toEqual({ w: 6, t: 2.8 });
    expect(keyDefaults(40)).toEqual({ w: 12, t: 3.3 });
    expect(keyDefaults(8)).toEqual({ w: 2, t: 1 });
    expect(keyDefaults(3).w).toBeCloseTo(1, 12);
    expect(keyDefaults(400).w).toBe(100);
  });

  it('paroi = R0 + s_min − rayon de l’alésage (coins du fond de clavette compris)', () => {
    const round = analyzeCam(S, config({ R0: 30, bore: { D: 20, kind: 'round', across: 0, keyW: 0, keyT: 0 }, wallMin: 5 }));
    expect(round.wall!.value).toBeCloseTo(20, 9);
    expect(round.wall!.ok).toBe(true);
    const key = analyzeCam(S, config({ R0: 30, bore: { D: 20, kind: 'key', across: 0, keyW: 6, keyT: 2.8 }, wallMin: 5 }));
    // Pire cas : les coins du fond de rainure, à √(12,8² + 3²) de l'axe.
    expect(key.wall!.value).toBeCloseTo(30 - Math.hypot(12.8, 3), 9);
    expect(key.r0.wall).toBeCloseTo(Math.hypot(12.8, 3) + 5, 3);
    const thin = analyzeCam(S, config({ R0: 12, bore: { D: 20, kind: 'round', across: 0, keyW: 0, keyT: 0 }, wallMin: 5 }));
    expect(thin.wall!.ok).toBe(false);
    expect(thin.wall!.breaks).toBe(false);
    expect(thin.r0.min).toBeCloseTo(15, 3);
    expect(thin.r0.governing).toBe('wall');
  });

  it('contours : méplat et rainure de clavette', () => {
    const flat = boreOutline({ D: 10, kind: 'flat', across: 9, keyW: 0, keyT: 0 }, 0);
    for (const p of flat) expect(p.x).toBeLessThanOrEqual(4 + 1e-12);
    expect(Math.max(...flat.map((p) => Math.hypot(p.x, p.y)))).toBeCloseTo(5, 9);
    const key = boreOutline({ D: 20, kind: 'key', across: 0, keyW: 6, keyT: 2.8 }, Math.PI / 2);
    const top = key.reduce((m, p) => Math.max(m, p.y), -Infinity);
    expect(top).toBeCloseTo(12.8, 9);
    expect(Math.max(...key.map((p) => Math.abs(p.x)))).toBeCloseTo(10, 3);
  });
});

describe('zones et échelles', () => {
  it('zones : regroupement à travers 0°', () => {
    const mask = new Array<boolean>(N).fill(false);
    for (const k of [718, 719, 0, 1, 100]) mask[k] = true;
    const z = maskZones(mask);
    expect(z.length).toBe(2);
    const h = TWO_PI / N;
    expect(z[1].from).toBeCloseTo(718 * h, 12);
    expect(z[1].to).toBeCloseTo(721 * h, 12);
    expect(z[0].from).toBeCloseTo(100 * h, 12);
    expect(inZones(0, z)).toBe(true);
    expect(inZones(TWO_PI - h / 2, z)).toBe(true);
    expect(inZones(degToRad(10), z)).toBe(false);
  });

  const kinds: FollowerKind[] = ['knife', 'roller', 'flat'];
  for (const kind of kinds) {
    it(`came de montre et grosse came : tout se met à l’échelle (${kind})`, () => {
      const law = (t: number) => 10 * (1 - Math.cos(t)) + 2 * Math.sin(2 * t);
      const ref = config({ R0: 40, follower: kind, rg: 6, bore: { D: 12, kind: 'key', across: 0, keyW: 4, keyT: 1.8 }, wallMin: 3, Dmax: 140 });
      const a = analyzeCam(sampled(law), ref);
      const gRef = camGeometry({ law }, ref);
      for (const k of [1e-3, 10]) {
        const cfg = config({
          ...ref,
          R0: ref.R0 * k,
          rg: ref.rg * k,
          bore: { ...ref.bore, D: ref.bore.D * k, keyW: ref.bore.keyW * k, keyT: ref.bore.keyT * k },
          wallMin: ref.wallMin * k,
          Dmax: ref.Dmax * k,
        });
        const b = analyzeCam(sampled((t) => k * law(t)), cfg);
        expect(b.maxAlpha).toBeCloseTo(a.maxAlpha, 9);
        expect(b.r0.min / k).toBeCloseTo(a.r0.min, 6);
        expect(b.r0.governing).toBe(a.r0.governing);
        expect(b.wall!.value / k).toBeCloseTo(a.wall!.value, 6);
        const g = camGeometry({ law: (t) => k * law(t) }, cfg);
        expect(g.real.length).toBe(gRef.real.length);
        expect(g.lost.length).toBe(gRef.lost.length);
        const i = Math.floor(g.real.length / 3);
        expect(g.real[i].x / k).toBeCloseTo(gRef.real[i].x, 6);
      }
    });
  }
});

describe('V3 — angles vifs', () => {
  it('détecte les changements brusques de pente et les exclut de la courbure', async () => {
    const { corners, sketchFromPoints } = await import('../src/core/sketch');
    const sk = sketchFromPoints([
      { theta: 0, s: 0 },
      { theta: Math.PI / 2, s: 10 },
      { theta: Math.PI, s: 0 },
    ]);
    const c = corners(sk);
    // Triangle : arête saillante au sommet (pente baisse), creux aux deux bases.
    expect(c.map((x) => x.index).sort()).toEqual([0, 1, 2]);
    const top = c.find((x) => x.index === 1)!;
    expect(top.after).toBeLessThan(top.before);
  });
});
