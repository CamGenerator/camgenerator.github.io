/**
 * Came extrudée (V6) : maillage fermé (étanche, orienté vers l'extérieur) pour la vue 3D,
 * l'export STL (binaire, mm) et l'export 3MF (archive ZIP + XML, unité déclarée).
 *
 * Le profil réel et l'alésage sont tous deux « étoilés » autour de l'axe de rotation (une seule
 * intersection par demi-droite issue du centre : le profil est calculé direction par direction).
 * Les faces du dessus et du dessous sont donc triangulées en « cousant » les deux contours dans
 * l'ordre de l'angle polaire ; sans trou (axe « point »), en éventail depuis le centre.
 * Came à rainure (V6b) : plateau rond, rainure à fond plat entre le profil et la paroi extérieure
 * (dilatation de la courbe primitive, étoilée elle aussi) ; mêmes coutures, sur quatre niveaux.
 */

import { TWO_PI } from './angles';
import type { Pt } from './arcs';
import type { ExportUnit } from './exporters';

/** Paroi verticale : contour (sens trigo) de z0 à z1 ; side = +1 si la matière est dans le contour, −1 si elle est autour. */
export interface MeshWall {
  loop: Pt[];
  z0: number;
  z1: number;
  side: 1 | -1;
}

export interface Mesh {
  /** Sommets x, y, z (mm) à la suite */
  positions: Float64Array;
  /** Triangles : trois indices de sommets, sens trigo vu de l'extérieur */
  triangles: Uint32Array;
  /** Contour extérieur de la pièce (profil, ou plateau d'une came à rainure) et alésage (null : pas de trou), sens trigo */
  outer: Pt[];
  inner: Pt[] | null;
  /** Parois verticales (vue 3D : normales et arêtes) */
  walls: MeshWall[];
  thickness: number;
}

/** Came à rainure : paroi extérieure (polygone), rayon du plateau, profondeur, points sur le cercle du plateau. */
export interface GrooveMesh {
  outer: readonly Pt[];
  plateR: number;
  depth: number;
  nCircle: number;
}

/** Contour fermé nettoyé : points confondus retirés, sens trigo, départ au plus petit angle polaire. */
export function polarLoop(pts: readonly Pt[], size: number): Pt[] {
  const eps = 1e-12 * Math.max(size, 1e-300);
  const out: Pt[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) > eps) out.push({ x: p.x, y: p.y });
  }
  while (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= eps) out.pop();
  let area = 0;
  for (let i = 0; i < out.length; i++) {
    const a = out[i];
    const b = out[(i + 1) % out.length];
    area += a.x * b.y - b.x * a.y;
  }
  if (area < 0) out.reverse();
  let k0 = 0;
  let best = Infinity;
  out.forEach((p, i) => {
    const a = polarAngle(p);
    if (a < best) {
      best = a;
      k0 = i;
    }
  });
  return [...out.slice(k0), ...out.slice(0, k0)];
}

function polarAngle(p: Pt): number {
  const a = Math.atan2(p.y, p.x);
  return a < 0 ? a + TWO_PI : a;
}

/** Angles polaires croissants le long d'un contour (déroulés), plus l'angle de retour au départ (+2π). */
function unwrappedAngles(loop: readonly Pt[]): number[] {
  const out: number[] = [];
  let prev = polarAngle(loop[0]);
  out.push(prev);
  for (let i = 1; i < loop.length; i++) {
    let a = polarAngle(loop[i]);
    while (a < prev - Math.PI) a += TWO_PI;
    while (a > prev + Math.PI) a -= TWO_PI;
    out.push(a);
    prev = a;
  }
  out.push(out[0] + TWO_PI);
  return out;
}

/**
 * Triangles (sens trigo) de la couronne entre un contour intérieur et un contour extérieur,
 * indices : intérieur 0..nI−1, extérieur nI..nI+nO−1. Sans contour intérieur : éventail depuis
 * un point central d'indice nO (extérieur 0..nO−1).
 */
export function capTriangles(outer: readonly Pt[], inner: readonly Pt[] | null): [number, number, number][] {
  const nO = outer.length;
  const tris: [number, number, number][] = [];
  if (!inner) {
    for (let j = 0; j < nO; j++) tris.push([nO, j, (j + 1) % nO]);
    return tris;
  }
  const nI = inner.length;
  const aO = unwrappedAngles(outer);
  const aI = unwrappedAngles(inner);
  let i = 0;
  let j = 0;
  const I = (k: number) => k % nI;
  const O = (k: number) => nI + (k % nO);
  while (i < nI || j < nO) {
    const advanceOuter = j < nO && (i >= nI || aO[j + 1] <= aI[i + 1]);
    if (advanceOuter) {
      tris.push([I(i), O(j), O(j + 1)]);
      j++;
    } else {
      tris.push([I(i), O(j), I(i + 1)]);
      i++;
    }
  }
  return tris;
}

/**
 * Maillage de la came extrudée sur l'épaisseur t (z de 0 à t), alésage traversant.
 * `hole` : contour de l'alésage (polygone) ou null (axe « point », pas de trou).
 * `groove` : came à rainure (plateau rond, rainure de profondeur p ouverte sur le dessus).
 */
export function extrudeMesh(profile: readonly Pt[], hole: readonly Pt[] | null, t: number, groove: GrooveMesh | null = null): Mesh {
  let size = groove ? groove.plateR : 0;
  for (const p of profile) size = Math.max(size, Math.hypot(p.x, p.y));
  const prof = polarLoop(profile, size);
  const inner = hole && hole.length >= 3 ? polarLoop(hole, size) : null;
  const pos: number[] = [];
  const tris: number[] = [];
  // Un anneau de sommets par contour et par hauteur.
  const rings = new Map<string, number>();
  const ring = (loop: Pt[], z: number): number => {
    const key = `${loops.indexOf(loop)}@${z}`;
    let base = rings.get(key);
    if (base === undefined) {
      base = pos.length / 3;
      for (const p of loop) pos.push(p.x, p.y, z);
      rings.set(key, base);
    }
    return base;
  };
  const centers = new Map<number, number>();
  const center = (z: number): number => {
    let c = centers.get(z);
    if (c === undefined) {
      c = pos.length / 3;
      pos.push(0, 0, z);
      centers.set(z, c);
    }
    return c;
  };
  const walls: MeshWall[] = [];
  const wall = (loop: Pt[], z0: number, z1: number, side: 1 | -1) => {
    walls.push({ loop, z0, z1, side });
    const n = loop.length;
    const B = ring(loop, z0);
    const T = ring(loop, z1);
    const b = (k: number) => B + (k % n);
    const u = (k: number) => T + (k % n);
    for (let j = 0; j < n; j++) {
      if (side > 0) tris.push(b(j), b(j + 1), u(j + 1), b(j), u(j + 1), u(j));
      else tris.push(b(j), u(j + 1), b(j + 1), b(j), u(j), u(j + 1));
    }
  };
  // Couronne plane entre deux contours (ou disque sans contour intérieur), normale +z si up.
  const cap = (out: Pt[], inn: Pt[] | null, z: number, up: boolean) => {
    const nI = inn ? inn.length : 0;
    const nO = out.length;
    const O = ring(out, z);
    const I = inn ? ring(inn, z) : -1;
    const idx = (k: number) => (inn ? (k < nI ? I + k : O + (k - nI)) : k === nO ? center(z) : O + k);
    for (const [x, y, w] of capTriangles(out, inn)) {
      if (up) tris.push(idx(x), idx(y), idx(w));
      else tris.push(idx(x), idx(w), idx(y));
    }
  };
  let loops: Pt[][];
  let outerMost: Pt[];
  if (!groove) {
    loops = [prof, ...(inner ? [inner] : [])];
    outerMost = prof;
    wall(prof, 0, t, 1);
    if (inner) wall(inner, 0, t, -1);
    cap(prof, inner, t, true);
    cap(prof, inner, 0, false);
  } else {
    const n = Math.max(12, Math.round(groove.nCircle));
    const circle: Pt[] = [];
    for (let k = 0; k < n; k++) circle.push({ x: groove.plateR * Math.cos((TWO_PI * k) / n), y: groove.plateR * Math.sin((TWO_PI * k) / n) });
    const outerWall = polarLoop(groove.outer, size);
    const zf = t - groove.depth;
    loops = [circle, outerWall, prof, ...(inner ? [inner] : [])];
    outerMost = circle;
    wall(circle, 0, t, 1);
    wall(outerWall, zf, t, -1);
    wall(prof, zf, t, 1);
    if (inner) wall(inner, 0, t, -1);
    cap(circle, inner, 0, false); // dessous
    cap(circle, outerWall, t, true); // dessus de la couronne
    cap(outerWall, prof, zf, true); // fond de la rainure
    cap(prof, inner, t, true); // dessus du noyau
  }
  return { positions: Float64Array.from(pos), triangles: Uint32Array.from(tris), outer: outerMost, inner, walls, thickness: t };
}

/** Volume (intégrale de divergence) et contrôle d'étanchéité : chaque arête vue deux fois, en sens opposés. */
export function meshCheck(m: Mesh): { volume: number; watertight: boolean; degenerate: number } {
  const P = m.positions;
  const T = m.triangles;
  let vol = 0;
  let degenerate = 0;
  const edges = new Map<string, number>();
  for (let k = 0; k < T.length; k += 3) {
    const [a, b, c] = [T[k], T[k + 1], T[k + 2]];
    const ax = P[3 * a];
    const ay = P[3 * a + 1];
    const az = P[3 * a + 2];
    const bx = P[3 * b];
    const by = P[3 * b + 1];
    const bz = P[3 * b + 2];
    const cx = P[3 * c];
    const cy = P[3 * c + 1];
    const cz = P[3 * c + 2];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.hypot(nx, ny, nz) === 0) degenerate++;
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = `${u},${v}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let watertight = true;
  for (const [key, count] of edges) {
    const [u, v] = key.split(',');
    if (count !== 1 || edges.get(`${v},${u}`) !== 1) {
      watertight = false;
      break;
    }
  }
  return { volume: vol, watertight, degenerate };
}

// ---------- STL ----------

/** STL binaire (unité implicite : mm, comme l'attendent les trancheurs). */
export function toStl(m: Mesh, title: string): ArrayBuffer {
  const nT = m.triangles.length / 3;
  const buf = new ArrayBuffer(84 + 50 * nT);
  const dv = new DataView(buf);
  const head = `Cam Generator - ${title} - mm`.slice(0, 80);
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i) & 0x7f);
  dv.setUint32(80, nT, true);
  const P = m.positions;
  let o = 84;
  for (let k = 0; k < nT; k++) {
    const idx = [m.triangles[3 * k], m.triangles[3 * k + 1], m.triangles[3 * k + 2]];
    const v = idx.map((i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]);
    const ux = v[1][0] - v[0][0];
    const uy = v[1][1] - v[0][1];
    const uz = v[1][2] - v[0][2];
    const wx = v[2][0] - v[0][0];
    const wy = v[2][1] - v[0][1];
    const wz = v[2][2] - v[0][2];
    let nx = uy * wz - uz * wy;
    let ny = uz * wx - ux * wz;
    let nz = ux * wy - uy * wx;
    const L = Math.hypot(nx, ny, nz) || 1;
    nx /= L;
    ny /= L;
    nz /= L;
    for (const c of [nx, ny, nz, ...v[0], ...v[1], ...v[2]]) {
      dv.setFloat32(o, c, true);
      o += 4;
    }
    dv.setUint16(o, 0, true);
    o += 2;
  }
  return buf;
}

// ---------- 3MF (archive ZIP) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (celui des archives ZIP). */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Archive ZIP sans compression (méthode « stockée »), lisible par tous les décompresseurs. */
export function zipStore(files: { name: string; data: Uint8Array }[], date = new Date(2026, 0, 1)): Uint8Array {
  const enc = new TextEncoder();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // noms en UTF-8
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, dosTime, true);
    cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, f.data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let o = 0;
  for (const c of all) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** Unités du format 3MF. */
const UNIT_3MF: Record<ExportUnit, { name: string; perMm: number }> = {
  um: { name: 'micron', perMm: 1000 },
  mm: { name: 'millimeter', perMm: 1 },
  cm: { name: 'centimeter', perMm: 0.1 },
  m: { name: 'meter', perMm: 0.001 },
  in: { name: 'inch', perMm: 1 / 25.4 },
};

function xmlEscape(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Fichier 3MF : maillage indexé avec son unité (Bambu Studio, PrusaSlicer, Cura, Windows). */
export function to3mf(m: Mesh, unit: ExportUnit, title: string): Uint8Array {
  const u = UNIT_3MF[unit];
  let size = 0;
  for (const p of m.outer) size = Math.max(size, Math.abs(p.x), Math.abs(p.y));
  const dec = Math.max(3, Math.min(12, Math.ceil(9 - Math.log10(Math.max(size * u.perMm, 1e-12)))));
  const num = (x: number) => {
    let s = (x * u.perMm).toFixed(dec);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  };
  const P = m.positions;
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<model unit="${u.name}" xml:lang="fr-FR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`,
    ` <metadata name="Title">${xmlEscape(title)}</metadata>`,
    ' <metadata name="Application">Cam Generator</metadata>',
    ' <resources>',
    '  <object id="1" type="model" name="Came">',
    '   <mesh>',
    '    <vertices>',
  ];
  for (let k = 0; k < P.length; k += 3) parts.push(`     <vertex x="${num(P[k])}" y="${num(P[k + 1])}" z="${num(P[k + 2])}"/>`);
  parts.push('    </vertices>', '    <triangles>');
  const T = m.triangles;
  for (let k = 0; k < T.length; k += 3) parts.push(`     <triangle v1="${T[k]}" v2="${T[k + 1]}" v3="${T[k + 2]}"/>`);
  parts.push('    </triangles>', '   </mesh>', '  </object>', ' </resources>', ' <build>', '  <item objectid="1"/>', ' </build>', '</model>');
  const enc = new TextEncoder();
  return zipStore([
    {
      name: '[Content_Types].xml',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n',
      ),
    },
    {
      name: '_rels/.rels',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n',
      ),
    },
    { name: '3D/3dmodel.model', data: enc.encode(parts.join('\n') + '\n') },
  ]);
}
