import { describe, expect, it } from 'vitest';
import { boreOuterRadius, boreOutline, boreShape, hasHole, polygonSides } from '../src/core/bore';
import type { Bore } from '../src/core/cam';
import { camGeometry } from '../src/core/camGeometry';
import { buildDrawing, toDxf, toSvg } from '../src/core/exporters';
import { ENERGY_UNITS, INERTIA_UNITS, MASS_UNITS, formatAuto } from '../src/core/format';
import { MATERIALS, massProperties, pathProps, polygonProps, shapeProps } from '../src/core/mass';
import type { Pt } from '../src/core/arcs';

const PI = Math.PI;
const circle = (R: number, n: number, cx = 0, cy = 0): Pt[] =>
  Array.from({ length: n }, (_, k) => ({ x: cx + R * Math.cos((2 * PI * k) / n), y: cy + R * Math.sin((2 * PI * k) / n) }));
const bore = (kind: Bore['kind'], D: number, extra: Partial<Bore> = {}): Bore => ({ D, kind, across: 0, keyW: 0, keyT: 0, ...extra });

describe('V5b — formes d’axe', () => {
  it('point : pas de trou ; polygone : cote sur plats = Ø inscrit, un côté face au repère', () => {
    expect(hasHole(bore('point', 10))).toBe(false);
    expect(boreShape(bore('point', 10), 0)).toBeNull();
    expect(boreOuterRadius(bore('point', 10))).toBe(0);
    const hex = boreShape(bore('polygon', 10, { sides: 6 }), PI / 2) as { vertices: Pt[] };
    expect(hex.vertices.length).toBe(6);
    // Côté du haut (repère à 90°) horizontal, à 5 mm de l'axe.
    const top = hex.vertices.filter((v) => v.y > 4.9);
    expect(top.length).toBe(2);
    for (const v of top) expect(v.y).toBeCloseTo(5, 12);
    expect(boreOuterRadius(bore('polygon', 10, { sides: 6 }))).toBeCloseTo(5 / Math.cos(PI / 6), 12);
    expect(polygonSides({ sides: 40 })).toBe(12);
    expect(polygonSides({ sides: 2 })).toBe(3);
    expect(polygonSides({})).toBe(6);
  });

  it('double méplat : deux plats à ± cote/2, arcs sur le cercle', () => {
    const b = bore('dflat', 10, { across: 8 });
    const out = boreOutline(b, 0);
    expect(Math.max(...out.map((p) => p.x))).toBeCloseTo(4, 12);
    expect(Math.min(...out.map((p) => p.x))).toBeCloseTo(-4, 12);
    expect(Math.max(...out.map((p) => Math.hypot(p.x, p.y)))).toBeCloseTo(5, 9);
    expect(Math.max(...out.map((p) => p.y))).toBeCloseTo(5, 2);
  });
});

describe('V5b — intégrales de surface exactes', () => {
  it('disque fait de deux demi-cercles (bombés) : A = πr², J = πr⁴/2, décalé : théorème de Huygens', () => {
    const r = 7;
    const P = (cx: number, cy: number) =>
      pathProps([
        { x: cx + r, y: cy, bulge: 1 },
        { x: cx - r, y: cy, bulge: 1 },
      ]);
    const p = P(0, 0);
    expect(p.A).toBeCloseTo(PI * r * r, 10);
    expect(p.J).toBeCloseTo((PI * r ** 4) / 2, 8);
    const q = P(3, -4);
    expect(q.Sx / q.A).toBeCloseTo(3, 10);
    expect(q.Sy / q.A).toBeCloseTo(-4, 10);
    expect(q.J).toBeCloseTo((PI * r ** 4) / 2 + PI * r * r * 25, 6);
  });

  it('carré : A = a², J = a⁴/6 ; sens horaire rendu positif', () => {
    const sq: Pt[] = [
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: 1, y: 1 },
      { x: -1, y: 1 },
    ];
    expect(polygonProps(sq).A).toBe(4);
    expect(polygonProps(sq).J).toBeCloseTo(16 / 6, 14);
    expect(shapeProps([...sq].reverse()).A).toBe(4);
  });

  it('méplat, double méplat, clavette, polygone : formules exactes = polygone très fin (contrôle indépendant)', () => {
    const shapes: Bore[] = [
      bore('flat', 10, { across: 8.5 }),
      bore('dflat', 10, { across: 7 }),
      bore('key', 10, { keyW: 3, keyT: 1.4 }),
      bore('polygon', 10, { sides: 5 }),
    ];
    for (const b of shapes) {
      const shape = boreShape(b, 0.7)!;
      const exact = shapeProps(shape);
      const fine = shapeProps(boreOutline(b, 0.7, 20000));
      expect(Math.abs(fine.A - exact.A) / exact.A).toBeLessThan(1e-7);
      expect(Math.abs(fine.Sx - exact.Sx)).toBeLessThan(1e-7 * exact.A * 5);
      expect(Math.abs(fine.Sy - exact.Sy)).toBeLessThan(1e-7 * exact.A * 5);
      expect(Math.abs(fine.J - exact.J) / exact.J).toBeLessThan(1e-7);
      // Méplat et clavette décalent le centre de gravité du trou ; double méplat et polygone régulier non.
      const off = Math.hypot(exact.Sx, exact.Sy) / exact.A;
      if (b.kind === 'flat' || b.kind === 'key') expect(off).toBeGreaterThan(1e-2);
      else expect(off).toBeLessThan(1e-12);
    }
  });
});

describe('V5b — propriétés de masse', () => {
  it('disque d’acier Ø100 × 10 mm percé Ø20 : masse, inertie, pas de balourd', () => {
    const steel = MATERIALS.find((m) => m.id === 'steel')!.rho;
    const p = massProperties(circle(50, 7200), { cx: 0, cy: 0, r: 10 }, 10, steel)!;
    const m = steel * 1e-9 * 10 * PI * (2500 - 100);
    expect(p.mass / m).toBeCloseTo(1, 6);
    // I = m (R² + r²) / 2 pour un disque percé.
    expect(p.Iz / ((m * (2500 + 100)) / 2)).toBeCloseTo(1, 6);
    expect(p.e).toBeLessThan(1e-9);
    expect(p.IG).toBeCloseTo(p.Iz, 9);
  });

  it('disque excentré (came excentrique) : centre de masse et balourd m·e', () => {
    const p = massProperties(circle(40, 7200, 5, 0), null, 8, 1000)!;
    expect(p.xG).toBeCloseTo(5, 6);
    expect(p.yG).toBeCloseTo(0, 9);
    expect(p.unbalance).toBeCloseTo(p.mass * 5, 9);
    // I_z = I_G + m e².
    expect(p.Iz - p.IG).toBeCloseTo(p.mass * 25, 9);
    expect(p.IG / ((p.mass * 1600) / 2)).toBeCloseTo(1, 5);
  });

  it('came de référence : profil fermé, masse cohérente, trou retiré', () => {
    const geo = camGeometry(
      { law: (t) => 10 + 30 * (1 - Math.cos(t)), thetas: [0], jumps: [] },
      { R0: 50, thetaF: PI / 2, sigma: -1, follower: 'knife', rg: 0 },
      720,
    );
    const full = massProperties(geo.real, null, 10, 1240)!;
    const holed = massProperties(geo.real, boreShape(bore('polygon', 12, { sides: 6 }), PI / 2), 10, 1240)!;
    // Hexagone de 12 sur plats : aire 2√3·6² = 124,7 mm².
    expect(full.area - holed.area).toBeCloseTo(2 * Math.sqrt(3) * 36, 9);
    // Loi symétrique par rapport à θ = π : G sur l'axe du suiveur, côté opposé (le profil va jusqu'à 110 mm en bas).
    expect(Math.abs(full.xG)).toBeLessThan(1e-6 * 100);
    expect(full.yG).toBeLessThan(0);
  });

  it('unités automatiques', () => {
    expect(formatAuto(0.6165, MASS_UNITS)).toBe('617 g');
    expect(formatAuto(1.5, MASS_UNITS)).toBe('1,50 kg');
    expect(formatAuto(9.4e-6, MASS_UNITS)).toBe('9,40 mg');
    expect(formatAuto(770.6, INERTIA_UNITS)).toBe('7,71 kg·cm²');
    expect(formatAuto(48, INERTIA_UNITS)).toBe('48,0 kg·mm²');
    expect(formatAuto(5e-6, INERTIA_UNITS)).toBe('0,00500 g·mm²');
    expect(formatAuto(2e-9, ENERGY_UNITS)).toBe('0,00200 µJ');
    expect(formatAuto(2e-10, ENERGY_UNITS)).toBe('2,00·10⁻⁴ µJ');
    expect(formatAuto(3.2e7, ENERGY_UNITS)).toBe('32,0 MJ');
  });
});

describe('V5b — exports des formes d’axe', () => {
  const geo = camGeometry({ law: () => 0, thetas: [], jumps: [] }, { R0: 30, thetaF: PI / 2, sigma: -1, follower: 'knife', rg: 0 }, 360);
  const draw = (b: Bore) =>
    buildDrawing({ real: geo.real, pitch: null, R0: 30, baseCircle: false, bore: b, psi0: PI / 2, marks: false, mode: 'segments', tol: 1e-3 }).drawing;

  it('point → entité POINT au centre (calque AXE) ; polygone → polyligne fermée à n sommets', () => {
    const dp = toDxf(draw(bore('point', 0)), 'mm').split('\r\n');
    const i = dp.indexOf('POINT');
    expect(dp[i + 2]).toBe('AXE');
    expect([dp[i + 4], dp[i + 6]]).toEqual(['0', '0']);
    expect(toSvg(draw(bore('point', 0)), 'mm', 'x')).toContain('<g id="axe"');
    const d = draw(bore('polygon', 10, { sides: 4 }));
    const sq = d.layers.find((l) => l.name === 'ALESAGE')!.paths[0];
    expect(sq.vertices.length).toBe(4);
    expect(sq.closed).toBe(true);
  });
});
