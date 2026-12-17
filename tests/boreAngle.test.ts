/**
 * Orientation de l'axe (méplat, clavette, polygone) et paroi réelle mesurée sur le profil :
 * tourner la clavette vers une zone épaisse du profil doit épaissir la paroi et baisser R0 minimal.
 */

import { describe, expect, it } from 'vitest';
import { TWO_PI, degToRad } from '../src/core/angles';
import { boreClearance, boreOutline, boreShape } from '../src/core/bore';
import { analyzeCam, withRealWall, type Bore, type CamConfig } from '../src/core/cam';
import { camGeometry } from '../src/core/camGeometry';
import { derivatives } from '../src/core/derivatives';

const N = 720;
/** Montée douce de 10 mm sur un tour : s = 0 en θ = 0, s = 10 en θ = 180°. */
const law = (t: number) => 5 * (1 - Math.cos(t));

function sampled() {
  const s = new Float64Array(N);
  for (let k = 0; k < N; k++) s[k] = law((TWO_PI * k) / N);
  const d = derivatives(s);
  return { samples: s, d1: d.d1, d2: d.d2 };
}

const key = (angle = 0): Bore => ({ D: 20, kind: 'key', across: 0, keyW: 6, keyT: 2.8, angle });

function config(bore: Bore, R0 = 15): CamConfig {
  return {
    R0,
    thetaF: degToRad(90),
    sigma: -1,
    follower: 'knife',
    rg: 0,
    alphaMax: degToRad(60),
    bore,
    Dmax: 0,
    wallMin: 5,
    friction: null,
  };
}

/** Paroi réelle pour un R0 donné, comme dans le site. */
const clearance = (cfg: CamConfig) => (R0: number, coarse: boolean) => {
  const g = camGeometry({ law }, { ...cfg, R0 }, coarse ? 360 : 720);
  return g.valid ? boreClearance(g.real, cfg.bore, cfg.thetaF, coarse ? 72 : 144) : null;
};

describe('orientation de l’axe', () => {
  it('l’angle tourne la forme : clavette à 90° = clavette à 0° avec ψ + 90°', () => {
    const psi = 0.3;
    const a = boreShape(key(Math.PI / 2), psi);
    const b = boreShape(key(0), psi + Math.PI / 2);
    expect(a).toEqual(b);
    // Sans angle : comme avant.
    expect(boreShape({ ...key(), angle: undefined }, psi)).toEqual(boreShape(key(0), psi));
  });

  it('paroi d’un rond dans un cercle : R − r (cordes : un peu moins, jamais plus)', () => {
    const profile = Array.from({ length: 720 }, (_, k) => ({ x: 30 * Math.cos((TWO_PI * k) / 720), y: 30 * Math.sin((TWO_PI * k) / 720) }));
    const d = boreClearance(profile, { D: 20, kind: 'round', across: 0, keyW: 0, keyT: 0 }, 0)!;
    expect(d).toBeLessThanOrEqual(20 + 1e-12);
    expect(d).toBeGreaterThan(20 - 1e-3);
    // Axe plus grand que le profil : valeur négative.
    expect(boreClearance(profile, { D: 70, kind: 'round', across: 0, keyW: 0, keyT: 0 }, 0)!).toBeLessThan(0);
    expect(boreClearance(profile, { ...key(), kind: 'point' }, 0)).toBeNull();
  });

  it('clavette vers le suiveur (s = 0) : paroi mince ; tournée de 180° (s = 10) : paroi limitée par le rond', () => {
    const cfg0 = config(key(0));
    const g = camGeometry({ law }, cfg0);
    const w0 = boreClearance(g.real, key(0), cfg0.thetaF)!;
    const w180 = boreClearance(g.real, key(Math.PI), cfg0.thetaF)!;
    // Les coins du fond de clavette (±3 ; 12,8) sont à 13,15 mm de l'axe ; le profil remonte un peu à côté.
    expect(w0).toBeGreaterThan(15 - Math.hypot(12.8, 3));
    expect(w0).toBeLessThan(2.2);
    expect(w180).toBeGreaterThan(4.9);
    expect(w180).toBeLessThanOrEqual(5 + 1e-9);
  });

  it('analyse : paroi réelle et R0 minimal plus petits quand la clavette est tournée vers la bosse', () => {
    const S = sampled();
    const range = { min: 0, max: 10 };
    const c0 = config(key(0));
    const a0 = withRealWall(analyzeCam(S, c0, range), c0, range, clearance(c0));
    expect(a0.wall!.ok).toBe(false);
    expect(a0.wall!.value).toBeCloseTo(boreClearance(camGeometry({ law }, c0).real, c0.bore, c0.thetaF)!, 9);
    expect(a0.wall!.value).toBeLessThan(2.2);
    // R0 minimal du pire cas : coin de clavette (13,15 mm) + 5 mm.
    expect(analyzeCam(S, c0, range).r0.wall).toBeCloseTo(Math.hypot(12.8, 3) + 5, 3);

    const c1 = config(key(Math.PI));
    const base = analyzeCam(S, c1, range);
    const a1 = withRealWall(base, c1, range, clearance(c1));
    expect(a1.wall!.value).toBeGreaterThan(4.9);
    // Le rond seul impose R0 ≥ 10 + 5 = 15 ; la clavette côté bosse ne gêne plus.
    expect(a1.r0.wall).toBeLessThan(base.r0.wall - 2);
    expect(a1.r0.wall).toBeGreaterThan(15 - 0.05);
    // Au R0 trouvé, la paroi demandée est bien là.
    expect(clearance(c1)(a1.r0.wall, true)!).toBeGreaterThanOrEqual(5 - 1e-3);
    // Rond : rien ne change.
    const cr = config({ D: 20, kind: 'round', across: 0, keyW: 0, keyT: 0 });
    const ar = analyzeCam(S, cr, range);
    expect(withRealWall(ar, cr, range, clearance(cr))).toBe(ar);
  });

  it('le contour dessiné suit l’orientation', () => {
    const far = (b: Bore) => {
      const pts = boreOutline(b, 0);
      return pts.reduce((m, p) => (Math.hypot(p.x, p.y) > Math.hypot(m.x, m.y) ? p : m));
    };
    const p = far(key(Math.PI / 2));
    expect(p.y).toBeGreaterThan(12);
    expect(Math.abs(p.x)).toBeLessThan(3.1);
  });
});
