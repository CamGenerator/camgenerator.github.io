import { expect } from 'vitest';

/** Lecture d'un fichier STEP : entités #n = TYPE(args). */
export function parseStep(text: string): Map<number, { type: string; args: string }> {
  const out = new Map<number, { type: string; args: string }>();
  const data = text.split('DATA;')[1].split('ENDSEC;')[0];
  for (const m of data.matchAll(/#(\d+)=([A-Z_0-9]*)\(([\s\S]*?)\);\n/g)) out.set(Number(m[1]), { type: m[2], args: m[3] });
  return out;
}
const refs = (s: string) => [...s.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
const coords = (s: string) => s.match(/\(([^()]*)\)$/)![1].split(',').map(Number);

export function checkStep(text: string, hole: boolean) {
  const E = parseStep(text);
  // Toutes les références existent.
  for (const [, e] of E) for (const r of refs(e.args)) expect(E.has(r)).toBe(true);
  const point = (id: number) => coords(E.get(id)!.args);
  const vertexPt = (v: number) => point(refs(E.get(v)!.args)[0]);
  const faces = [...E].filter(([, e]) => e.type === 'ADVANCED_FACE');
  const use = new Map<number, string[]>();
  let loops = 0;
  const verts = new Set<number>();
  for (const [, f] of faces) {
    const bounds = refs(f.args.split('),')[0]);
    for (const b of bounds) {
      const loop = refs(E.get(b)!.args)[0];
      loops++;
      const oes = refs(E.get(loop)!.args);
      // Chaînage des sommets.
      const ends = oes.map((oe) => {
        const a = E.get(oe)!.args;
        const edge = refs(a)[0];
        const fwd = a.trim().endsWith('.T.');
        const [v1, v2] = refs(E.get(edge)!.args);
        verts.add(v1).add(v2);
        use.set(edge, [...(use.get(edge) ?? []), fwd ? 'T' : 'F']);
        return fwd ? [v1, v2] : [v2, v1];
      });
      for (let i = 0; i < ends.length; i++) expect(ends[i][1]).toBe(ends[(i + 1) % ends.length][0]);
    }
  }
  // Variété : chaque arête dans deux faces, une fois dans chaque sens.
  for (const [, u] of use) expect(u.sort()).toEqual(['F', 'T']);
  // Euler–Poincaré : V − E + F − (L − F) = 2 (S − G), S = 1, G = 1 avec un trou traversant.
  const V = verts.size;
  const Ed = use.size;
  const F = faces.length;
  expect(V - Ed + F - (loops - F)).toBe(hole ? 0 : 2);
  // Les sommets sont sur leurs courbes (début / fin de B-spline, rayon des cercles, droites).
  for (const [edge] of use) {
    const [v1, v2, curve] = refs(E.get(edge)!.args);
    const c = E.get(curve)!;
    const p1 = vertexPt(v1);
    const p2 = vertexPt(v2);
    if (c.type === 'B_SPLINE_CURVE_WITH_KNOTS') {
      const cps = refs(c.args.split('),')[0]);
      const sameSense = E.get(edge)!.args.trim().endsWith('.T.');
      const [s, e] = sameSense ? [cps[0], cps[cps.length - 1]] : [cps[cps.length - 1], cps[0]];
      expect(point(s)).toEqual(p1);
      expect(point(e)).toEqual(p2);
    } else if (c.type === 'CIRCLE') {
      const [ax] = refs(c.args);
      const center = point(refs(E.get(ax)!.args)[0]);
      const r = Number(c.args.split(',').pop());
      for (const p of [p1, p2]) expect(Math.hypot(p[0] - center[0], p[1] - center[1])).toBeCloseTo(r, 9);
    } else expect(c.type).toBe('LINE');
  }
  return { faces: F, edges: Ed, vertices: V };
}
