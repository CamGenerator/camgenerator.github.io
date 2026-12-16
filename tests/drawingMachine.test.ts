import { describe, expect, it } from 'vitest';
import { TWO_PI, degToRad } from '../src/core/angles';
import { inZones, type CamConfig, type Groove } from '../src/core/cam';
import { camGeometry } from '../src/core/camGeometry';
import {
  advancePerTurn,
  followerTravel,
  paperSize,
  penTrace,
  planSheet,
  proposeGears,
  traceSvg,
} from '../src/core/drawingMachine';

type Cfg = Pick<CamConfig, 'R0' | 'thetaF' | 'sigma' | 'follower' | 'rg'> & { groove?: Groove | null };
const cfg = (patch: Partial<Cfg> = {}): Cfg => ({ R0: 40, thetaF: degToRad(90), sigma: -1, follower: 'knife', rg: 0, ...patch });
const travel = (law: (t: number) => number, c: Cfg, thetas?: number[], jumps?: { theta: number; from: number; to: number }[]) => {
  const src = { law, thetas, jumps };
  const t = followerTravel(src, camGeometry(src, c), c);
  if (!t) throw new Error('profil non valable');
  return t;
};
const at = (deg: number) => Math.round((deg / 360) * 720) % 720;

describe('V7 — machine à dessiner : position réelle du suiveur', () => {
  const smooth = (t: number) => 10 * (1 - Math.cos(t));

  it('loi lisse : le stylo reproduit la loi pour les 3 suiveurs, quels que soient le sens et la position', () => {
    for (const follower of ['knife', 'roller', 'flat'] as const) {
      for (const sigma of [-1, 1] as const) {
        for (const thetaF of [0, 90, 200]) {
          const t = travel(smooth, cfg({ follower, sigma, thetaF: degToRad(thetaF), rg: follower === 'roller' ? 8 : 0 }));
          expect(t.zones).toEqual([]);
          // Écart dû aux cordes du profil (720 points) : bien sous la tolérance de 10⁻⁴ × taille.
          expect(t.maxDev).toBeLessThan(follower === 'knife' ? 1e-7 * 60 : 2e-3);
          expect(t.sMin).toBeCloseTo(0, 2);
          expect(t.sMax).toBeCloseTo(20, 2);
        }
      }
    }
  });

  it('pointe : la loi est suivie exactement, angles vifs compris', () => {
    // Montée linéaire 0 → 15 mm sur 90°, palier, descente linéaire : 4 angles vifs.
    const law = (t: number) => {
      const d = (t * 180) / Math.PI;
      if (d < 90) return (15 * d) / 90;
      if (d < 180) return 15;
      if (d < 270) return 15 * (1 - (d - 180) / 90);
      return 0;
    };
    const t = travel(law, cfg(), [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]);
    expect(t.maxDev).toBeLessThan(1e-7 * 55);
    expect(t.s[at(45)]).toBeCloseTo(7.5, 6);
  });

  it('saut (chute) : pas d’écart compté au saut pour la pointe ; le galet, lui, arrondit la marche', () => {
    // Dent de scie : montée linéaire 0 → 10 mm sur le tour, chute à 0°.
    const saw = (t: number) => (10 * t) / TWO_PI;
    const jumps = [{ theta: 0, from: 10, to: 0 }];
    const knife = travel(saw, cfg(), [], jumps);
    expect(knife.zones).toEqual([]);
    expect(knife.maxDev).toBeLessThan(1e-7 * 50);
    const roller = travel(saw, cfg({ follower: 'roller', rg: 5 }), [], jumps);
    expect(roller.zones.length).toBeGreaterThan(0);
    expect(roller.s[at(355)]).toBeLessThan(roller.law[at(355)] - 0.05);
  });

  // Trilobe s = −10 + 10·cos 3θ : sommets pointus (rayon de courbure < galet) et creux serrés.
  const tri = (t: number) => -10 + 10 * Math.cos(3 * t);
  const rollerTri = (groove: Groove | null) => travel(tri, cfg({ follower: 'roller', R0: 22, rg: 8, groove }));

  it('galet avec ressort : rogné sur les sommets (il passe sur l’arête) et les flancs trop raides, exact au fond des creux', () => {
    const t = rollerTri(null);
    for (const peak of [0, 120, 240]) {
      expect(inZones(degToRad(peak), t.zones)).toBe(true);
      expect(t.s[at(peak)]).toBeLessThan(t.law[at(peak)] - 0.02);
    }
    for (const valley of [60, 180, 300]) expect(Math.abs(t.s[at(valley)] - t.law[at(valley)])).toBeLessThan(t.tol);
    for (let k = 0; k < 720; k++) expect(t.s[k]).toBeLessThanOrEqual(t.law[k] + t.tol);
  });

  it('came à rainure sans jeu : rogné sur les sommets, et le galet ne descend pas au fond des creux trop serrés', () => {
    const t = rollerTri({ depth: 5, outerD: 0, clearance: 0 });
    expect(t.s[at(0)]).toBeLessThan(t.law[at(0)] - 0.02);
    for (const valley of [60, 180, 300]) {
      expect(inZones(degToRad(valley), t.zones)).toBe(true);
      expect(t.s[at(valley)]).toBeGreaterThan(t.law[at(valley)] + 0.05);
    }
    // Entre les deux, la loi est suivie (les deux parois tiennent le galet).
    expect(Math.abs(t.s[at(30)] - t.law[at(30)])).toBeLessThan(t.tol);
  });

  it('came à rainure avec jeu j : le stylo flotte de ± j/2 au plus, monte sur une paroi et descend sur l’autre', () => {
    const j = 0.6;
    const t = travel(smooth, cfg({ follower: 'roller', rg: 8, groove: { depth: 5, outerD: 0, clearance: j } }));
    expect(t.maxDev).toBeGreaterThan(j / 2 - 1e-3);
    expect(t.maxDev).toBeLessThan(j / 2 + t.tol);
    // Montée (0 → 180°) : poussé par le profil, en dessous ; descente : retenu par la paroi extérieure, au-dessus.
    expect(t.s[at(90)] - t.law[at(90)]).toBeCloseTo(-j / 2, 2);
    expect(t.s[at(270)] - t.law[at(270)]).toBeCloseTo(j / 2, 2);
  });

  it('plat : rebroussement (R0 + s + s″ ≤ 0) → le plateau ne descend pas dans le creux', () => {
    // s = 8·cos 4θ : s″ = −128·cos 4θ ; avec R0 = 40, R0 + s + s″ = 40 − 120 < 0 aux sommets... et creux à θ = 45°.
    const law = (t: number) => 8 * Math.cos(4 * t);
    const t = travel(law, cfg({ follower: 'flat', R0: 40 }));
    expect(t.zones.length).toBeGreaterThan(0);
    for (let k = 0; k < 720; k++) expect(t.s[k]).toBeLessThanOrEqual(t.law[k] + t.tol);
  });
});

describe('V7 — roue, engrenages et feuille', () => {
  it('avance par tour de came L = π·D·Z2/Z1', () => {
    expect(advancePerTurn(30, 20, 25)).toBeCloseTo(Math.PI * 30 * 1.25, 12);
  });

  it('engrenages proposés : rapport exact avec le moins de dents, sinon le plus proche, dans les bornes', () => {
    expect(proposeGears(30, Math.PI * 30 * 1.25)).toMatchObject({ z1: 12, z2: 15 });
    const g = proposeGears(28, 138.5);
    const ideal = 138.5 / (Math.PI * 28);
    for (let z1 = 12; z1 <= 60; z1++)
      for (let z2 = 12; z2 <= 60; z2++)
        expect(Math.abs(Math.log(g.z2 / g.z1 / ideal))).toBeLessThanOrEqual(Math.abs(Math.log(z2 / z1 / ideal)) + 1e-12);
    expect(proposeGears(10, 1e6)).toMatchObject({ z1: 12, z2: 60 });
    expect(proposeGears(10, 1e-6)).toMatchObject({ z1: 60, z2: 12 });
  });

  it('feuille : marges, départ à gauche, tracé centré en hauteur, tours tracés', () => {
    const { w, h } = paperSize('A4', true);
    expect([w, h]).toEqual([297, 210]);
    expect(paperSize('A4', false)).toEqual({ w: 210, h: 297 });
    const p = planSheet(w, h, 100, -5, 15);
    expect(p.margin).toBeCloseTo(10.5, 12);
    expect(p.x0).toBeCloseTo(10.5, 12);
    expect(p.x1).toBeCloseTo(286.5, 12);
    expect(p.turns).toBeCloseTo(2.76, 12);
    expect(p.y0 + (-5 + 15) / 2).toBeCloseTo(105, 12);
    expect(p.fits).toBe(true);
    expect(planSheet(w, h, 100, 0, 200).fits).toBe(false);
  });

  it('tracé du stylo : un point par échantillon, le dernier interpolé, la loi répétée à chaque tour', () => {
    const pts = penTrace([0, 1, 2, 3], 8, 10, 100, 9);
    expect(pts.map((p) => [p.x, p.y])).toEqual([
      [10, 100],
      [12, 101],
      [14, 102],
      [16, 103],
      [18, 100],
      [19, 100.5],
    ]);
    expect(penTrace([0, 1], 8, 0, 0, 8)).toHaveLength(3);
  });

  it('SVG du dessin : taille de la feuille en mm, y retourné', () => {
    const svg = traceSvg([{ x: 10, y: 20 }, { x: 30, y: 40 }], 297, 210, 'Dessin <test>');
    expect(svg).toContain('width="297mm" height="210mm" viewBox="0 0 297 210"');
    expect(svg).toContain('points="10,190 30,170"');
    expect(svg).toContain('<title>Dessin &lt;test></title>');
  });

  it('loi complète sur plusieurs tours : x = x0 + L·θ/2π', () => {
    const s = Float64Array.from({ length: 720 }, (_, k) => Math.sin((TWO_PI * k) / 720));
    const pts = penTrace(s, 360, 0, 0, 720);
    expect(pts).toHaveLength(1441);
    expect(pts[180].y).toBeCloseTo(1, 12);
    expect(pts[900].y).toBeCloseTo(1, 12);
  });
});
