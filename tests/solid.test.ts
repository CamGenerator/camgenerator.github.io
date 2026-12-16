import { describe, expect, it } from 'vitest';
import type { Pt } from '../src/core/arcs';
import { boreOutline, boreShape } from '../src/core/bore';
import type { Bore } from '../src/core/cam';
import { camGeometry } from '../src/core/camGeometry';
import { evaluateSketch, jumps, sketchFromPoints } from '../src/core/sketch';
import { referenceLaw } from '../src/core/reference';
import { capTriangles, crc32, extrudeMesh, meshCheck, polarLoop, to3mf, toStl, zipStore } from '../src/core/solid';
import { evalBSpline, fitBSpline, interpolateBSpline, stepReal, toStep } from '../src/core/step';
import { checkStep } from './stepCheck';

const PI = Math.PI;
const bore = (kind: Bore['kind'], D: number, extra: Partial<Bore> = {}): Bore => ({ D, kind, across: 0, keyW: 0, keyT: 0, ...extra });
const sk = sketchFromPoints(referenceLaw());
const src = { law: (t: number) => evaluateSketch(sk, t), thetas: sk.nodes.map((n) => n.theta), jumps: jumps(sk) };
const geoOf = (follower: 'knife' | 'roller' | 'flat', n = 720) =>
  camGeometry(src, { R0: 50, thetaF: PI / 2, sigma: -1, follower, rg: follower === 'roller' ? 10 : 0 }, n);

function area(loop: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < loop.length; i++) a += loop[i].x * loop[(i + 1) % loop.length].y - loop[(i + 1) % loop.length].x * loop[i].y;
  return a / 2;
}

describe('V6 — maillage de la came extrudée', () => {
  const bores: Bore[] = [
    bore('point', 0),
    bore('round', 20),
    bore('key', 20, { keyW: 6, keyT: 2.8 }),
    bore('flat', 20, { across: 18 }),
    bore('dflat', 20, { across: 16 }),
    bore('polygon', 20, { sides: 6 }),
  ];
  for (const follower of ['knife', 'roller', 'flat'] as const) {
    it(`${follower} : étanche, sans triangle retourné ni chevauchement, volume = aire × t (toutes formes d’axe)`, () => {
      const geo = geoOf(follower);
      for (const b of bores) {
        const hole = b.kind === 'point' ? null : boreOutline(b, PI / 2, 360);
        const m = extrudeMesh(geo.real, hole, 10);
        const chk = meshCheck(m);
        expect(chk.watertight).toBe(true);
        expect(chk.degenerate).toBe(0);
        const A = area(m.outer) - (m.inner ? area(m.inner) : 0);
        expect(chk.volume / (A * 10)).toBeCloseTo(1, 9);
        // Faces du dessus : triangles tous dans le sens trigo, et leurs aires s'additionnent exactement.
        const pts = m.inner ? [...m.inner, ...m.outer] : [...m.outer, { x: 0, y: 0 }];
        let sum = 0;
        for (const [a, c, d] of capTriangles(m.outer, m.inner)) {
          const s = ((pts[c].x - pts[a].x) * (pts[d].y - pts[a].y) - (pts[c].y - pts[a].y) * (pts[d].x - pts[a].x)) / 2;
          expect(s).toBeGreaterThanOrEqual(-1e-12 * A);
          sum += Math.abs(s);
        }
        expect(sum / A).toBeCloseTo(1, 9);
      }
    });
  }

  it('contour : sens trigo et départ au plus petit angle polaire', () => {
    const sq: Pt[] = [
      { x: 1, y: -1 },
      { x: -1, y: -1 },
      { x: -1, y: 1 },
      { x: 1, y: 1 },
    ];
    const l = polarLoop(sq, 1);
    expect(area(l)).toBeGreaterThan(0);
    expect(l[0]).toEqual({ x: 1, y: 1 });
  });
});

describe('V6 — STL et 3MF', () => {
  const m = extrudeMesh(geoOf('knife').real, boreOutline(bore('round', 20), 0, 180), 10);
  it('STL binaire : en-tête, nombre de triangles, taille', () => {
    const buf = toStl(m, 'came');
    const dv = new DataView(buf);
    const nT = m.triangles.length / 3;
    expect(dv.getUint32(80, true)).toBe(nT);
    expect(buf.byteLength).toBe(84 + 50 * nT);
    // Premier triangle : normale unitaire.
    const n = [0, 1, 2].map((k) => dv.getFloat32(84 + 4 * k, true));
    expect(Math.hypot(...n)).toBeCloseTo(1, 5);
  });

  it('CRC-32 et archive ZIP relue', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const files = [
      { name: 'a.txt', data: new TextEncoder().encode('bonjour') },
      { name: 'dossier/b.xml', data: new TextEncoder().encode('<x/>') },
    ];
    const zip = zipStore(files);
    const dv = new DataView(zip.buffer);
    const end = zip.length - 22;
    expect(dv.getUint32(end, true)).toBe(0x06054b50);
    expect(dv.getUint16(end + 10, true)).toBe(2);
    // Relecture via le répertoire central.
    let cd = dv.getUint32(end + 16, true);
    for (const f of files) {
      expect(dv.getUint32(cd, true)).toBe(0x02014b50);
      const nameLen = dv.getUint16(cd + 28, true);
      const off = dv.getUint32(cd + 42, true);
      expect(new TextDecoder().decode(zip.subarray(cd + 46, cd + 46 + nameLen))).toBe(f.name);
      const size = dv.getUint32(off + 18, true);
      const data = zip.subarray(off + 30 + dv.getUint16(off + 26, true), off + 30 + dv.getUint16(off + 26, true) + size);
      expect(new TextDecoder().decode(data)).toBe(new TextDecoder().decode(f.data));
      expect(crc32(data)).toBe(dv.getUint32(off + 14, true));
      cd += 46 + nameLen;
    }
  });

  it('3MF : unité déclarée, sommets convertis', () => {
    const z = to3mf(m, 'cm', 'Came');
    const txt = new TextDecoder().decode(z);
    expect(txt).toContain('[Content_Types].xml');
    expect(txt).toContain('unit="centimeter"');
    expect((txt.match(/<vertex /g) ?? []).length).toBe(m.positions.length / 3);
    expect((txt.match(/<triangle /g) ?? []).length).toBe(m.triangles.length / 3);
    expect(txt).toMatch(/z="1"/); // épaisseur 10 mm = 1 cm
  });
});

describe('V6 — B-splines', () => {
  it('interpolation : passe par les points, tangentes imposées aux bouts', () => {
    const Q = [
      { x: 0, y: 0 },
      { x: 1, y: 2 },
      { x: 3, y: 3 },
      { x: 4, y: 1 },
      { x: 6, y: 0 },
    ];
    const { spline, params } = interpolateBSpline(Q, { x: 5, y: 5 }, { x: 5, y: -2 });
    Q.forEach((q, k) => {
      const p = evalBSpline(spline, params[k]);
      expect(p.x).toBeCloseTo(q.x, 10);
      expect(p.y).toBeCloseTo(q.y, 10);
    });
    const h = 1e-6;
    const d0 = evalBSpline(spline, h);
    expect(d0.x / h).toBeCloseTo(5, 3);
    expect(d0.y / h).toBeCloseTo(5, 3);
    expect(spline.ctrl.length).toBe(Q.length + 2);
  });

  it('arc de cercle de 720 points : quelques points de contrôle, écart ≤ tolérance', () => {
    const pts = Array.from({ length: 361 }, (_, k) => ({ x: 50 * Math.cos((PI * k) / 360), y: 50 * Math.sin((PI * k) / 360) }));
    const { spline, error } = fitBSpline(pts, { x: 0, y: 1 }, { x: 0, y: -1 }, 1e-4);
    expect(error).toBeLessThanOrEqual(1e-4);
    expect(spline.ctrl.length).toBeLessThan(60);
    for (let u = 0; u <= 1; u += 0.01) expect(Math.abs(Math.hypot(evalBSpline(spline, u).x, evalBSpline(spline, u).y) - 50)).toBeLessThan(2e-4);
  });

  it('réels STEP', () => {
    expect(stepReal(10)).toBe('10.');
    expect(stepReal(-2.5)).toBe('-2.5');
    expect(stepReal(1e-7)).toBe('1.E-7');
    expect(stepReal(0)).toBe('0.');
  });
});

describe('V6 — STEP (solide exact)', () => {
  const meta = { name: 'Came', date: new Date('2026-12-16T12:00:00Z') };
  it('came de référence + clavette : solide fermé et cohérent, B-splines à la tolérance', () => {
    const geo = geoOf('knife');
    const tol = 2e-5 * 130;
    const { text, stats } = toStep(geo.real, boreShape(bore('key', 20, { keyW: 6, keyT: 2.8 }), PI / 2), 10, tol, meta);
    expect(text.startsWith('ISO-10303-21;')).toBe(true);
    expect(text).toContain("FILE_SCHEMA(('AUTOMOTIVE_DESIGN");
    expect(text).toContain('SI_UNIT(.MILLI.,.METRE.)');
    expect(stats.error).toBeLessThanOrEqual(tol);
    expect(stats.splines).toBeGreaterThan(1);
    // Les B-splines sont bien plus légères que les points du profil.
    expect(stats.controlPoints).toBeLessThan(geo.real.length);
    checkStep(text, true);
  });

  it('axe « point » (sans trou), galet, plat, polygone, méplats : solides fermés', () => {
    expect(checkStep(toStep(geoOf('knife').real, null, 10, 1e-3, meta).text, false).faces).toBeGreaterThan(3);
    for (const f of ['roller', 'flat'] as const) {
      const geo = geoOf(f);
      for (const b of [bore('round', 20), bore('polygon', 20, { sides: 5 }), bore('flat', 20, { across: 18 }), bore('dflat', 20, { across: 15 })])
        checkStep(toStep(geo.real, boreShape(b, PI / 2), 10, 1e-3, meta).text, true);
    }
  });

  it('came lisse (cercle excentré) : 4 B-splines raccordées, écart ≤ tolérance', () => {
    const pts = Array.from({ length: 720 }, (_, k) => ({ x: 5 + 40 * Math.cos((2 * PI * k) / 720), y: 40 * Math.sin((2 * PI * k) / 720) }));
    const { text, stats } = toStep(pts, { cx: 0, cy: 0, r: 4 }, 8, 1e-5, meta);
    expect(stats.splines).toBe(4);
    expect(stats.error).toBeLessThanOrEqual(1e-5);
    expect(stats.arcs).toBe(2);
    checkStep(text, true);
  });
});
