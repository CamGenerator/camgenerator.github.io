import { describe, expect, it } from 'vitest';
import { biarc, bulgeArc, distanceToPath, fitArcs, pointOnPiece, reversePath, sharpVertices, signedArea, type Pt } from '../src/core/arcs';
import { camGeometry } from '../src/core/camGeometry';
import {
  boreShape,
  buildDrawing,
  chordError,
  fileNumber,
  toDxf,
  toFusionCsv,
  toPointsCsv,
  toSvg,
  type DrawingInput,
} from '../src/core/exporters';
import { keyDefaults, type Bore } from '../src/core/cam';
import { sketchFromPoints, evaluateSketch, jumps } from '../src/core/sketch';
import { referenceLaw } from '../src/core/reference';

const PI = Math.PI;
const circle = (R: number, n: number, cx = 0, cy = 0): Pt[] =>
  Array.from({ length: n }, (_, k) => ({ x: cx + R * Math.cos((2 * PI * k) / n), y: cy + R * Math.sin((2 * PI * k) / n) }));

/** Lit un DXF : liste de paires (code, valeur). */
function dxfPairs(text: string): [number, string][] {
  const lines = text.split(/\r\n/);
  const out: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([Number(lines[i]), lines[i + 1]]);
  return out;
}

const noBore: Bore = { D: 0, kind: 'round', across: 0, keyW: 0, keyT: 0 };

describe('V5 — arcs (bombés)', () => {
  it('demi-cercle et quart de cercle', () => {
    const g = bulgeArc({ x: 1, y: 0 }, { x: -1, y: 0 }, 1)!;
    expect(g.cx).toBeCloseTo(0, 12);
    expect(g.cy).toBeCloseTo(0, 12);
    expect(g.r).toBeCloseTo(1, 12);
    expect(pointOnPiece({ x: 1, y: 0 }, { x: -1, y: 0 }, 1, 0.5).y).toBeCloseTo(1, 12);
    expect(pointOnPiece({ x: 1, y: 0 }, { x: -1, y: 0 }, -1, 0.5).y).toBeCloseTo(-1, 12);
    const q = bulgeArc({ x: 1, y: 0 }, { x: 0, y: 1 }, Math.tan(PI / 8))!;
    expect(q.cx).toBeCloseTo(0, 12);
    expect(q.cy).toBeCloseTo(0, 12);
    expect(q.sweep).toBeCloseTo(PI / 2, 12);
  });

  it('biarc entre deux points d’un même cercle : arcs sur ce cercle', () => {
    const ba = biarc({ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 0 })!;
    const g0 = bulgeArc(ba[0], ba[1], ba[0].bulge)!;
    const g1 = bulgeArc(ba[1], { x: 0, y: 1 }, ba[1].bulge)!;
    for (const g of [g0, g1]) {
      expect(g.r).toBeCloseTo(1, 9);
      expect(Math.hypot(g.cx, g.cy)).toBeCloseTo(0, 9);
    }
  });

  it('un cercle de 720 points devient quelques arcs, exacts', () => {
    const pts = circle(50, 720, 3, -2);
    const path = fitArcs(pts, 1e-6);
    expect(path.length).toBeLessThanOrEqual(8);
    for (const p of pts) expect(distanceToPath(p, path, true)).toBeLessThan(1e-6);
    expect(signedArea(path)).toBeCloseTo(PI * 2500, 4);
  });

  it('ellipse : chaque point à moins de la tolérance ; sens inversé = aire opposée', () => {
    const pts = Array.from({ length: 720 }, (_, k) => ({ x: 80 * Math.cos((2 * PI * k) / 720), y: 30 * Math.sin((2 * PI * k) / 720) }));
    const tol = 1e-3;
    const path = fitArcs(pts, tol);
    for (const p of pts) expect(distanceToPath(p, path, true)).toBeLessThanOrEqual(tol * (1 + 1e-9));
    expect(path.length).toBeLessThan(200);
    expect(signedArea(reversePath(path))).toBeCloseTo(-signedArea(path), 9);
  });

  it('angles vifs gardés : carré arrondi d’un côté', () => {
    const pts: Pt[] = [];
    for (let k = 0; k <= 20; k++) pts.push({ x: -10 + k, y: -10 });
    for (let k = 1; k <= 20; k++) pts.push({ x: 10, y: -10 + k });
    for (let k = 1; k < 60; k++) pts.push({ x: 10 * Math.cos((PI * k) / 60), y: 10 + 10 * Math.sin((PI * k) / 60) });
    for (let k = 0; k < 20; k++) pts.push({ x: -10, y: 10 - k });
    const sharp = sharpVertices(pts);
    expect(sharp).toContain(0);
    expect(sharp).toContain(20);
    const path = fitArcs(pts, 1e-4);
    for (const c of [{ x: -10, y: -10 }, { x: 10, y: -10 }]) {
      expect(path.some((v) => Math.hypot(v.x - c.x, v.y - c.y) < 1e-12)).toBe(true);
    }
    for (const p of pts) expect(distanceToPath(p, path, true)).toBeLessThanOrEqual(1e-4 * (1 + 1e-9));
  });
});

describe('V5 — dessin, DXF, SVG, CSV', () => {
  const sk = sketchFromPoints(referenceLaw());
  const geo = camGeometry(
    { law: (t) => evaluateSketch(sk, t), thetas: sk.nodes.map((n) => n.theta), jumps: jumps(sk) },
    { R0: 50, thetaF: PI / 2, sigma: -1, follower: 'knife', rg: 0 },
    720,
  );
  const base: DrawingInput = {
    real: geo.real,
    pitch: null,
    R0: 50,
    baseCircle: false,
    bore: { D: 20, kind: 'key', across: 18, keyW: keyDefaults(20).w, keyT: keyDefaults(20).t },
    psi0: PI / 2,
    marks: false,
    mode: 'segments',
    tol: 2e-5 * 130,
  };

  it('came de référence : profil + alésage à clavette, cotes exactes', () => {
    const { drawing, stats } = buildDrawing(base);
    expect(drawing.layers.map((l) => l.name)).toEqual(['PROFIL', 'ALESAGE']);
    expect(stats.points).toBe(geo.real.length);
    // Rayon max = R0 + s max = 50 + 80 mm (à θ = 45°, donc pas forcément en haut).
    expect(Math.max(...drawing.layers[0].paths[0].vertices.map((v) => Math.hypot(v.x, v.y)))).toBeCloseTo(130, 9);
    // Clavette DIN 6885 pour Ø 20 : b = 6, t2 = 2,8 → fond à 10 + 2,8 = 12,8 du centre, vers le haut.
    const key = drawing.layers[1].paths[0].vertices;
    expect(Math.max(...key.map((v) => v.y))).toBeCloseTo(12.8, 9);
    expect(stats.error).toBeLessThan(1e-3 * 130);
  });

  it('mode arcs : profil plus léger, tous les points à moins de la tolérance', () => {
    const { drawing, stats } = buildDrawing({ ...base, mode: 'arcs' });
    const path = drawing.layers[0].paths[0].vertices;
    expect(stats.arcs).toBeGreaterThan(0);
    expect(path.length).toBeLessThan(geo.real.length);
    for (const p of geo.real) expect(distanceToPath(p, path, true)).toBeLessThanOrEqual(base.tol * (1 + 1e-9));
  });

  it('DXF R12 : en-tête (unité), calques, polyligne fermée, sommets en mm ou en pouces', () => {
    const { drawing } = buildDrawing({ ...base, mode: 'arcs', baseCircle: true, marks: true });
    const txt = toDxf(drawing, 'mm');
    const pairs = dxfPairs(txt);
    const at = (code: number, value: string) => pairs.findIndex(([c, v]) => c === code && v === value);
    expect(pairs[pairs.length - 1]).toEqual([0, 'EOF']);
    expect(pairs[at(9, '$ACADVER') + 1]).toEqual([1, 'AC1009']);
    expect(pairs[at(9, '$INSUNITS') + 1]).toEqual([70, '4']);
    for (const name of ['PROFIL', 'ALESAGE', 'CERCLE_BASE', 'REPERES']) expect(at(2, name)).toBeGreaterThan(0);
    const poly = at(0, 'POLYLINE');
    expect(pairs[poly + 1]).toEqual([8, 'PROFIL']);
    expect(pairs.slice(poly, poly + 8)).toContainEqual([70, '1']);
    const nVert = pairs.filter(([c, v]) => c === 0 && v === 'VERTEX').length;
    const expected = drawing.layers.reduce((s, l) => s + l.paths.filter((p) => !(p.vertices.length === 2 && !p.closed)).reduce((t, p) => t + p.vertices.length, 0), 0);
    expect(nVert).toBe(expected);
    expect(pairs.filter(([c]) => c === 42).length).toBeGreaterThan(0);
    // Cercle de base R0 = 50 mm ; en pouces : 50 / 25,4.
    const circ = at(0, 'CIRCLE');
    expect(pairs.slice(circ, circ + 7).find(([c]) => c === 40)![1]).toBe('50');
    const inch = dxfPairs(toDxf(drawing, 'in'));
    const ci = inch.findIndex(([c, v]) => c === 0 && v === 'CIRCLE');
    expect(Number(inch.slice(ci, ci + 7).find(([c]) => c === 40)![1])).toBeCloseTo(50 / 25.4, 9);
    expect(inch[inch.findIndex(([c, v]) => c === 9 && v === '$INSUNITS') + 1]).toEqual([70, '1']);
  });

  it('SVG : taille réelle, Y vers le haut, arcs', () => {
    const { drawing } = buildDrawing({ ...base, mode: 'arcs' });
    const svg = toSvg(drawing, 'mm', 'Came');
    const w = Number(/width="([\d.]+)mm"/.exec(svg)![1]);
    expect(w).toBeCloseTo((drawing.bbox.xmax - drawing.bbox.xmin) * 1.06, 3);
    expect(svg).toMatch(/<path d="M[-\d.]+ [-\d.]+ (L|A)/);
    expect(svg).toContain(' A');
    const cm = toSvg(drawing, 'cm', 'Came');
    expect(Number(/width="([\d.]+)cm"/.exec(cm)![1])).toBeCloseTo(w / 10, 3);
  });

  it('CSV : points fermés ; Fusion 360 en cm sans en-tête (premier point = R0 + s(0))', () => {
    const csv = toPointsCsv(geo.real, 'mm').trim().split('\n');
    expect(csv[0]).toBe('x_mm,y_mm,z_mm');
    expect(csv.length).toBe(geo.real.length + 2);
    expect(csv[1]).toBe(csv[csv.length - 1]);
    const fus = toFusionCsv(geo.real).trim().split('\n');
    expect(fus.length).toBe(geo.real.length + 1);
    const [x, y, z] = fus[0].split(',').map(Number);
    // θ = 0 : point sur l'axe du suiveur (au-dessus), r = (50 + 10) mm = 6 cm.
    expect(Math.hypot(x, y)).toBeCloseTo(6, 6);
    expect(y).toBeCloseTo(6, 6);
    expect(z).toBe(0);
    expect(fus[0]).toBe(fus[fus.length - 1]);
  });

  it('alésage lisse = cercle, méplat = arc + corde à la bonne cote', () => {
    expect(boreShape({ ...noBore, D: 10 }, 0)).toEqual({ cx: 0, cy: 0, r: 5 });
    const flat = boreShape({ D: 10, kind: 'flat', across: 9, keyW: 0, keyT: 0 }, 0) as { vertices: { x: number; y: number }[] };
    // Plat à 9 − 5 = 4 mm de l'axe, côté repère 0° (ici +x).
    expect(flat.vertices[0].x).toBeCloseTo(4, 12);
    expect(flat.vertices[1].x).toBeCloseTo(4, 12);
    expect(Math.hypot(flat.vertices[0].x, flat.vertices[0].y)).toBeCloseTo(5, 12);
  });

  it('écart de corde : cercle de rayon R à N points ≈ R(1 − cos(π/N))', () => {
    expect(chordError(circle(100, 720)) / (100 * (1 - Math.cos(PI / 720)))).toBeCloseTo(1, 3);
  });

  it('nombres de fichier : point décimal, sans exposant', () => {
    expect(fileNumber(1e-7, 9)).toBe('0.0000001');
    expect(fileNumber(-0.0000000001, 6)).toBe('0');
    expect(fileNumber(12.5, 6)).toBe('12.5');
  });
});

describe('V5 — projet (.json)', () => {
  it('ouvrir un projet remplace la loi et les réglages ; un fichier illisible ne change rien', async () => {
    const { Store } = await import('../src/ui/store');
    const st = new Store();
    const sk = sketchFromPoints(referenceLaw());
    const saved = { format: 'cam-generator', version: 1, sketch: sk, D0: 80, follower: 'roller', unit: 'cm', rpm: 120 };
    expect(st.loadProject(JSON.parse(JSON.stringify(saved)))).toBe(true);
    expect(st.state.D0).toBe(80);
    expect(st.state.follower).toBe('roller');
    expect(st.state.unit).toBe('cm');
    expect(st.state.rpm).toBe(120);
    expect(st.state.sketch.nodes.length).toBe(sk.nodes.length);
    // Ce qui manque reprend sa valeur par défaut.
    expect(st.state.Da).toBe(0);
    const before = st.state;
    expect(st.loadProject({ format: 'autre', sketch: sk })).toBe(false);
    expect(st.loadProject({ sketch: { nodes: 'x' } })).toBe(false);
    expect(st.state).toBe(before);
    // Aller-retour : serialize → loadProject redonne le même état sauvegardé.
    const data = JSON.parse(JSON.stringify(st.serialize()));
    const st2 = new Store();
    expect(st2.loadProject(data)).toBe(true);
    expect(JSON.stringify(st2.serialize())).toBe(JSON.stringify(st.serialize()));
  });
});
