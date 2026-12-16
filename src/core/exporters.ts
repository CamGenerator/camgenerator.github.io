/**
 * Exports (V5) : dessin de la came au repos (θ = 0, comme à l'écran) → DXF, SVG, CSV.
 *
 * - Le dessin est fait de calques : profil réel, alésage (cercle, ou arc + segments pour un méplat
 *   ou une clavette, cotes exactes), et en option courbe primitive (galet), cercle de base, repères.
 * - DXF R12 (AC1009) : le format le plus largement relu (Fusion 360, FreeCAD, LibreCAD, Inkscape,
 *   logiciels de découpe). Contours en POLYLINE fermées avec bombés (arcs exacts), unité dans
 *   l'en-tête ($INSUNITS).
 * - SVG : taille physique réelle (width / height en mm, cm ou pouces), y vers le haut comme en CAO.
 * - CSV : points X, Y, Z du profil réel ; variante Fusion 360 en cm, sans en-tête, pour le script
 *   ImportSplineCSV (même format que `docs/exemple-came/came_fusion_cm.csv`).
 * Toutes les tolérances sont relatives à la taille de la came.
 */

import { fitArcs, polylinePath, reversePath, signedArea, bulgeArc, type PathVertex, type Pt } from './arcs';
import { TWO_PI } from './angles';
import { boreShape } from './bore';
import type { Bore } from './cam';

export type ExportUnit = 'um' | 'mm' | 'cm' | 'm' | 'in';

export const UNITS: Record<ExportUnit, { label: string; perMm: number; insunits: number; csv: string }> = {
  um: { label: 'µm', perMm: 1000, insunits: 13, csv: 'um' },
  mm: { label: 'mm', perMm: 1, insunits: 4, csv: 'mm' },
  cm: { label: 'cm', perMm: 0.1, insunits: 5, csv: 'cm' },
  m: { label: 'm', perMm: 0.001, insunits: 6, csv: 'm' },
  in: { label: 'pouce', perMm: 1 / 25.4, insunits: 1, csv: 'in' },
};

export function isExportUnit(x: unknown): x is ExportUnit {
  return typeof x === 'string' && x in UNITS;
}

export type Quality = 'draft' | 'standard' | 'precise';

/** Niveaux de qualité : nombre de points du profil, et écart toléré des arcs (× rayon max). */
export const QUALITIES: Record<Quality, { label: string; n: number; tolRel: number }> = {
  draft: { label: 'Brouillon', n: 360, tolRel: 1e-4 },
  standard: { label: 'Standard', n: 720, tolRel: 2e-5 },
  precise: { label: 'Précis', n: 3600, tolRel: 2e-6 },
};

export function isQuality(x: unknown): x is Quality {
  return typeof x === 'string' && x in QUALITIES;
}

export type TraceMode = 'segments' | 'arcs';

export interface DrawPath {
  vertices: PathVertex[];
  closed: boolean;
}

export interface DrawCircle {
  cx: number;
  cy: number;
  r: number;
}

export interface DrawLayer {
  /** Nom du calque (DXF : majuscules sans espace) */
  name: string;
  /** Couleur AutoCAD (ACI) et couleur SVG */
  aci: number;
  color: string;
  paths: DrawPath[];
  circles: DrawCircle[];
  /** Points seuls (centre d'un axe « point » : à pointer ou percer) */
  points: Pt[];
}

export interface Drawing {
  layers: DrawLayer[];
  /** Boîte englobante (mm) */
  bbox: { xmin: number; ymin: number; xmax: number; ymax: number };
}

export interface DrawingInput {
  /** Profil réel (mm), dans l'ordre, sans point répété à la fin */
  real: readonly Pt[];
  /** Courbe primitive (galet) ; null si non demandée */
  pitch: readonly Pt[] | null;
  /** Rayon de base R0 (mm) et cercle de base dessiné ou non */
  R0: number;
  baseCircle: boolean;
  bore: Bore;
  /** Angle polaire du repère 0° (rad) : méplat, clavette, trait de repère */
  psi0: number;
  /** Croix d'axe et trait du repère 0° */
  marks: boolean;
  mode: TraceMode;
  /** Écart maximal des arcs aux points (mm) */
  tol: number;
  /** Came à rainure (V6b) : paroi extérieure de la rainure (mm) et rayon du plateau ; calques RAINURE et PLATEAU */
  groove?: { outer: readonly Pt[]; plateR: number } | null;
}

export interface DrawingStats {
  /** Points du profil, morceaux (segments + arcs) du contour exporté */
  points: number;
  pieces: number;
  arcs: number;
  /** Écart maximal estimé entre le contour exporté et le profil exact (mm) */
  error: number;
}

export { boreShape };

/** Rayon du cercle passant par trois points (Infinity s'ils sont alignés). */
function circumradius(a: Pt, b: Pt, c: Pt): number {
  const ab = Math.hypot(b.x - a.x, b.y - a.y);
  const bc = Math.hypot(c.x - b.x, c.y - b.y);
  const ca = Math.hypot(a.x - c.x, a.y - c.y);
  const cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  return cross > 0 ? (ab * bc * ca) / (2 * cross) : Infinity;
}

/**
 * Écart de corde estimé d'un polygone fermé : pour chaque côté de longueur L, L² / 8ρ, avec ρ le plus
 * grand des deux cercles passant par ce côté et un voisin (à un angle vif, le côté lisse l'emporte :
 * le polygone passe exactement par le sommet, il n'y a pas d'écart à cet endroit).
 */
export function chordError(pts: readonly Pt[]): number {
  const n = pts.length;
  if (n < 4) return 0;
  const P = (i: number) => pts[((i % n) + n) % n];
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const b = P(i);
    const c = P(i + 1);
    const L = Math.hypot(c.x - b.x, c.y - b.y);
    const rho = Math.max(circumradius(P(i - 1), b, c), circumradius(b, c, P(i + 2)));
    if (Number.isFinite(rho)) worst = Math.max(worst, (L * L) / (8 * rho));
  }
  return worst;
}

/** Assemble les calques du dessin et ses statistiques. */
export function buildDrawing(inp: DrawingInput): { drawing: Drawing; stats: DrawingStats } {
  const layers: DrawLayer[] = [];
  const layer = (name: string, aci: number, color: string): DrawLayer => {
    const l: DrawLayer = { name, aci, color, paths: [], circles: [], points: [] };
    layers.push(l);
    return l;
  };
  // Profil réel, parcouru dans le sens trigo.
  let profile = inp.mode === 'arcs' ? fitArcs(inp.real, inp.tol) : polylinePath(inp.real);
  if (signedArea(profile) < 0) profile = reversePath(profile);
  const prof = layer('PROFIL', 7, '#000000');
  if (profile.length >= 3) prof.paths.push({ vertices: profile, closed: true });
  const arcs = profile.filter((v) => Math.abs(v.bulge) > 1e-12).length;
  const stats: DrawingStats = {
    points: inp.real.length,
    pieces: profile.length,
    arcs,
    error: inp.mode === 'arcs' ? inp.tol : chordError(inp.real),
  };
  if (inp.groove && inp.groove.outer.length >= 3) {
    // Paroi extérieure de la rainure (même tracé que le profil) et bord du plateau.
    let wall = inp.mode === 'arcs' ? fitArcs(inp.groove.outer, inp.tol) : polylinePath(inp.groove.outer);
    if (signedArea(wall) < 0) wall = reversePath(wall);
    layer('RAINURE', 5, '#3366CC').paths.push({ vertices: wall, closed: true });
    layer('PLATEAU', 7, '#000000').circles.push({ cx: 0, cy: 0, r: inp.groove.plateR });
    stats.points += inp.groove.outer.length;
    stats.pieces += wall.length;
    stats.arcs += wall.filter((v) => Math.abs(v.bulge) > 1e-12).length;
    if (inp.mode !== 'arcs') stats.error = Math.max(stats.error, chordError(inp.groove.outer));
  }

  const bore = boreShape(inp.bore, inp.psi0);
  if (inp.bore.kind === 'point') layer('AXE', 1, '#D73333').points.push({ x: 0, y: 0 });
  else if (bore) {
    const l = layer('ALESAGE', 1, '#D73333');
    if ('r' in bore) l.circles.push(bore);
    else l.paths.push(bore);
  }
  if (inp.pitch && inp.pitch.length >= 3) layer('PRIMITIVE', 8, '#808080').paths.push({ vertices: polylinePath(inp.pitch), closed: true });
  if (inp.baseCircle && inp.R0 > 0) layer('CERCLE_BASE', 8, '#808080').circles.push({ cx: 0, cy: 0, r: inp.R0 });

  // Boîte englobante (arcs compris, échantillonnés finement).
  const box = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity };
  const add = (x: number, y: number) => {
    box.xmin = Math.min(box.xmin, x);
    box.xmax = Math.max(box.xmax, x);
    box.ymin = Math.min(box.ymin, y);
    box.ymax = Math.max(box.ymax, y);
  };
  for (const l of layers) {
    for (const p of l.points) add(p.x, p.y);
    for (const c of l.circles) {
      add(c.cx - c.r, c.cy - c.r);
      add(c.cx + c.r, c.cy + c.r);
    }
    for (const p of l.paths) {
      const v = p.vertices;
      for (let i = 0; i < v.length; i++) {
        add(v[i].x, v[i].y);
        const g = i < v.length - 1 || p.closed ? bulgeArc(v[i], v[(i + 1) % v.length], v[i].bulge) : null;
        if (g) {
          // Extrêmes du cercle compris dans l'arc.
          for (let q = 0; q < 4; q++) {
            const ang = (q * Math.PI) / 2;
            let rel = g.sweep > 0 ? ang - g.a0 : g.a0 - ang;
            rel = ((rel % TWO_PI) + TWO_PI) % TWO_PI;
            if (rel <= Math.abs(g.sweep)) add(g.cx + g.r * Math.cos(ang), g.cy + g.r * Math.sin(ang));
          }
        }
      }
    }
  }
  if (!Number.isFinite(box.xmin)) Object.assign(box, { xmin: -1, ymin: -1, xmax: 1, ymax: 1 });

  if (inp.marks) {
    // Croix d'axe et trait vers le repère 0° (côté suiveur à θ = 0).
    const size = Math.max(box.xmax - box.xmin, box.ymax - box.ymin);
    const k = 0.04 * size;
    const l = layer('REPERES', 3, '#14866D');
    const seg = (ax: number, ay: number, bx: number, by: number): DrawPath => ({
      closed: false,
      vertices: [
        { x: ax, y: ay, bulge: 0 },
        { x: bx, y: by, bulge: 0 },
      ],
    });
    l.paths.push(seg(-k, 0, k, 0), seg(0, -k, 0, k));
    const r0 = inp.R0 > 0 ? inp.R0 : 0.5 * size;
    const c = Math.cos(inp.psi0);
    const s = Math.sin(inp.psi0);
    l.paths.push(seg(1.5 * k * c, 1.5 * k * s, 0.9 * r0 * c, 0.9 * r0 * s));
  }
  return { drawing: { layers, bbox: box }, stats };
}

// ---------- Écriture des nombres ----------

/** Décimales pour garder ≈ 9 chiffres significatifs sur une pièce de taille `size` (dans l'unité du fichier). */
export function fileDecimals(size: number, significant = 9): number {
  if (!(size > 0) || !Number.isFinite(size)) return 6;
  return Math.max(3, Math.min(12, Math.ceil(significant - Math.log10(size))));
}

/** Nombre au point décimal, sans exposant ni zéros inutiles. */
export function fileNumber(x: number, decimals: number): string {
  let t = x.toFixed(decimals);
  if (t.includes('.')) t = t.replace(/0+$/, '').replace(/\.$/, '');
  if (t === '-0') t = '0';
  return t;
}

function drawingSize(d: Drawing): number {
  return Math.max(d.bbox.xmax - d.bbox.xmin, d.bbox.ymax - d.bbox.ymin, 1e-12);
}

// ---------- DXF ----------

/** DXF R12 (AC1009) : calques, POLYLINE fermées à bombés, CIRCLE ; unité dans $INSUNITS. */
export function toDxf(d: Drawing, unit: ExportUnit): string {
  const k = UNITS[unit].perMm;
  const dec = fileDecimals(drawingSize(d) * k);
  const N = (x: number) => fileNumber(x * k, dec);
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), String(value));
  g(0, 'SECTION');
  g(2, 'HEADER');
  g(9, '$ACADVER');
  g(1, 'AC1009');
  g(9, '$INSUNITS');
  g(70, UNITS[unit].insunits);
  g(9, '$MEASUREMENT');
  g(70, unit === 'in' ? 0 : 1);
  g(9, '$EXTMIN');
  g(10, N(d.bbox.xmin));
  g(20, N(d.bbox.ymin));
  g(30, 0);
  g(9, '$EXTMAX');
  g(10, N(d.bbox.xmax));
  g(20, N(d.bbox.ymax));
  g(30, 0);
  g(0, 'ENDSEC');
  g(0, 'SECTION');
  g(2, 'TABLES');
  g(0, 'TABLE');
  g(2, 'LTYPE');
  g(70, 1);
  g(0, 'LTYPE');
  g(2, 'CONTINUOUS');
  g(70, 0);
  g(3, 'Solid line');
  g(72, 65);
  g(73, 0);
  g(40, 0);
  g(0, 'ENDTAB');
  g(0, 'TABLE');
  g(2, 'LAYER');
  g(70, d.layers.length + 1);
  for (const l of [{ name: '0', aci: 7 }, ...d.layers]) {
    g(0, 'LAYER');
    g(2, l.name);
    g(70, 0);
    g(62, l.aci);
    g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION');
  g(2, 'ENTITIES');
  for (const l of d.layers) {
    for (const pt of l.points) {
      g(0, 'POINT');
      g(8, l.name);
      g(10, N(pt.x));
      g(20, N(pt.y));
      g(30, 0);
    }
    for (const c of l.circles) {
      g(0, 'CIRCLE');
      g(8, l.name);
      g(10, N(c.cx));
      g(20, N(c.cy));
      g(30, 0);
      g(40, N(c.r));
    }
    for (const p of l.paths) {
      if (!p.closed && p.vertices.length === 2 && p.vertices[0].bulge === 0) {
        const [a, b] = p.vertices;
        g(0, 'LINE');
        g(8, l.name);
        g(10, N(a.x));
        g(20, N(a.y));
        g(30, 0);
        g(11, N(b.x));
        g(21, N(b.y));
        g(31, 0);
        continue;
      }
      g(0, 'POLYLINE');
      g(8, l.name);
      g(66, 1);
      g(10, 0);
      g(20, 0);
      g(30, 0);
      g(70, p.closed ? 1 : 0);
      for (const v of p.vertices) {
        g(0, 'VERTEX');
        g(8, l.name);
        g(10, N(v.x));
        g(20, N(v.y));
        g(30, 0);
        if (v.bulge !== 0) g(42, fileNumber(v.bulge, 12));
      }
      g(0, 'SEQEND');
      g(8, l.name);
    }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// ---------- SVG ----------

const SVG_SIZE_UNIT: Record<ExportUnit, { unit: string; perFileUnit: number }> = {
  um: { unit: 'mm', perFileUnit: 0.001 },
  mm: { unit: 'mm', perFileUnit: 1 },
  cm: { unit: 'cm', perFileUnit: 1 },
  m: { unit: 'mm', perFileUnit: 1000 },
  in: { unit: 'in', perFileUnit: 1 },
};

function escapeXml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Chemin SVG d'un contour (y inversé : l'axe Y monte, comme en CAO). */
export function svgPathData(p: DrawPath, N: (x: number) => string): string {
  const v = p.vertices;
  if (v.length === 0) return '';
  const parts = [`M${N(v[0].x)} ${N(-v[0].y)}`];
  const m = p.closed ? v.length : v.length - 1;
  for (let i = 0; i < m; i++) {
    const a = v[i];
    const b = v[(i + 1) % v.length];
    const g = bulgeArc(a, b, a.bulge);
    if (!g) {
      if (i + 1 < v.length || !p.closed) parts.push(`L${N(b.x)} ${N(-b.y)}`);
      continue;
    }
    const large = Math.abs(g.sweep) > Math.PI ? 1 : 0;
    // Arc trigo dans le repère Y-haut = arc anti-horaire à l'écran = drapeau de balayage 0 en SVG.
    const sweep = g.sweep > 0 ? 0 : 1;
    parts.push(`A${N(g.r)} ${N(g.r)} 0 ${large} ${sweep} ${N(b.x)} ${N(-b.y)}`);
  }
  if (p.closed) parts.push('Z');
  return parts.join(' ');
}

/** SVG à la taille réelle ; un groupe par calque. */
export function toSvg(d: Drawing, unit: ExportUnit, title: string): string {
  const k = UNITS[unit].perMm;
  const size = drawingSize(d) * k;
  const dec = fileDecimals(size, 8);
  const N = (x: number) => fileNumber(x * k, dec);
  const margin = 0.03 * drawingSize(d);
  const x0 = d.bbox.xmin - margin;
  const y0 = -(d.bbox.ymax + margin);
  const w = d.bbox.xmax - d.bbox.xmin + 2 * margin;
  const h = d.bbox.ymax - d.bbox.ymin + 2 * margin;
  const su = SVG_SIZE_UNIT[unit];
  const phys = (x: number) => fileNumber(x * k * su.perFileUnit, Math.max(3, fileDecimals(size * su.perFileUnit, 6)));
  const stroke = fileNumber(0.002 * drawingSize(d) * k, dec);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${phys(w)}${su.unit}" height="${phys(h)}${su.unit}" viewBox="${N(x0)} ${N(y0)} ${N(w)} ${N(h)}">`,
    `  <title>${escapeXml(title)}</title>`,
    `  <desc>Cam Generator : came au repos (θ = 0), unité des coordonnées : ${UNITS[unit].label}, axe de rotation à l'origine.</desc>`,
  ];
  for (const l of d.layers) {
    lines.push(`  <g id="${l.name.toLowerCase()}" fill="none" stroke="${l.color}" stroke-width="${stroke}" stroke-linejoin="round">`);
    for (const c of l.circles) lines.push(`    <circle cx="${N(c.cx)}" cy="${N(-c.cy)}" r="${N(c.r)}"/>`);
    for (const pt of l.points)
      lines.push(`    <circle cx="${N(pt.x)}" cy="${N(-pt.y)}" r="${fileNumber(0.004 * drawingSize(d) * k, dec)}" fill="${l.color}" stroke="none"/>`);
    for (const p of l.paths) lines.push(`    <path d="${svgPathData(p, N)}"/>`);
    lines.push('  </g>');
  }
  lines.push('</svg>');
  return lines.join('\n') + '\n';
}

// ---------- CSV ----------

/** Points X, Y, Z du profil (fermé : le premier point est répété à la fin), unité dans les en-têtes. */
export function toPointsCsv(pts: readonly Pt[], unit: ExportUnit): string {
  const k = UNITS[unit].perMm;
  const size = pointsSize(pts) * k;
  const dec = fileDecimals(size);
  const u = UNITS[unit].csv;
  const lines = [`x_${u},y_${u},z_${u}`];
  const all = pts.length ? [...pts, pts[0]] : [];
  for (const p of all) lines.push(`${fileNumber(p.x * k, dec)},${fileNumber(p.y * k, dec)},0`);
  return lines.join('\n') + '\n';
}

/** CSV pour le script ImportSplineCSV de Fusion 360 : x,y,z en cm, sans en-tête, profil fermé. */
export function toFusionCsv(pts: readonly Pt[]): string {
  const k = UNITS.cm.perMm;
  const dec = Math.max(4, fileDecimals(pointsSize(pts) * k, 7));
  const all = pts.length ? [...pts, pts[0]] : [];
  const f = (v: number) => {
    const t = (v * k).toFixed(dec);
    return /^-0\.?0*$/.test(t) ? t.slice(1) : t;
  };
  return all.map((p) => `${f(p.x)},${f(p.y)},0`).join('\n') + '\n';
}

function pointsSize(pts: readonly Pt[]): number {
  let m = 0;
  for (const p of pts) m = Math.max(m, Math.abs(p.x), Math.abs(p.y));
  return 2 * m || 1;
}
