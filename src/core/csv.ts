/**
 * Import / export CSV de la loi : deux colonnes θ (°) et s (mm).
 *
 * Import tolérant : séparateur « , », « ; » ou tabulation, virgule décimale acceptée
 * avec « ; », lignes d'en-tête et lignes vides ignorées.
 * Export : en-tête « theta_deg,s_mm », point décimal, et une dernière ligne à 360°
 * égale à s(0°) (format de loi_reference.csv, pratique pour Excel).
 */

import { TWO_PI, degToRad, radToDeg } from './angles';
import { evaluateLinear, MIN_THETA_GAP, type LawPoint } from './law';
import { evaluateSketch, isPolyline, jumps, sampleSketch, type Sketch } from './sketch';

export interface CsvImportResult {
  points: LawPoint[];
  /** Avertissements (en français) : lignes ignorées, profil non fermé, doublons… */
  warnings: string[];
}

/** Nombre au format français ou anglais (« 12,5 » ou « 12.5 »). */
export function parseNumber(text: string): number {
  const t = text.trim().replace(/\s/g, '').replace(',', '.');
  if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return NaN;
  return Number(t);
}

function splitLine(line: string): string[] {
  if (line.includes(';')) return line.split(';');
  if (line.includes('\t')) return line.split('\t');
  return line.split(',');
}

/** Affichage court d'un nombre pour les messages. */
function fmt(x: number): string {
  return String(Number(x.toPrecision(10))).replace('.', ',');
}

/**
 * Unité de s annoncée par l'en-tête d'un CSV de loi (« s_cm », « s (mm) », « s [in] »…), sinon null.
 */
export function csvLengthUnit(text: string): 'um' | 'mm' | 'cm' | 'm' | 'in' | null {
  const first = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).find((l) => l.trim() !== '') ?? '';
  const m = /\bs\s*[_([]\s*(µm|um|mm|cm|m|in|pouces?)\b/i.exec(first);
  if (!m) return null;
  const u = m[1].toLowerCase();
  return u === 'µm' || u === 'um' ? 'um' : u.startsWith('pouce') ? 'in' : (u as 'mm' | 'cm' | 'm' | 'in');
}

export function parseLawCsv(text: string): CsvImportResult {
  const warnings: string[] = [];
  const raw: { thetaDeg: number; s: number; line: number }[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  let ignored = 0;
  lines.forEach((line, i) => {
    if (line.trim() === '') return;
    const cells = splitLine(line);
    const thetaDeg = parseNumber(cells[0] ?? '');
    const s = parseNumber(cells[1] ?? '');
    if (!Number.isFinite(thetaDeg) || !Number.isFinite(s)) {
      // Une ligne d'en-tête en première position est normale.
      if (raw.length > 0 || i > 0) ignored++;
      return;
    }
    raw.push({ thetaDeg, s, line: i + 1 });
  });
  if (ignored > 0) warnings.push(`${ignored} ligne(s) illisible(s) ignorée(s).`);
  return lawFromRows(raw, warnings);
}

/**
 * Lignes (θ en °, s en mm) → points de la loi : θ ramené dans [0°, 360°[, la ligne 360° sert
 * à vérifier la fermeture, deux valeurs au même θ donnent un saut. Sert au CSV et à la photo.
 */
export function lawFromRows(raw: readonly { thetaDeg: number; s: number }[], warnings: string[] = []): CsvImportResult {

  // Ramène θ dans [0, 360[ ; le point à 360° sert seulement à vérifier la fermeture.
  const kept: { thetaDeg: number; s: number }[] = [];
  const at360: number[] = [];
  let wrapped = 0;
  for (const r of raw) {
    if (Math.abs(r.thetaDeg - 360) < 1e-9) {
      at360.push(r.s);
      continue;
    }
    let t = r.thetaDeg % 360;
    if (t < 0) t += 360;
    if (t !== r.thetaDeg) wrapped++;
    kept.push({ thetaDeg: t, s: r.s });
  }
  if (wrapped > 0) warnings.push(`${wrapped} angle(s) hors de [0°, 360°[ ramené(s) modulo 360°.`);

  // Deux valeurs au même angle : saut volontaire (la première avant, la seconde après).
  const sorted = kept
    .map((k, order) => ({ ...k, order }))
    .sort((a, b) => a.thetaDeg - b.thetaDeg || a.order - b.order);
  const groups: { thetaDeg: number; values: number[] }[] = [];
  for (const k of sorted) {
    const prev = groups[groups.length - 1];
    if (prev && degToRad(k.thetaDeg - prev.thetaDeg) < MIN_THETA_GAP) prev.values.push(k.s);
    else groups.push({ thetaDeg: k.thetaDeg, values: [k.s] });
  }
  const points: LawPoint[] = [];
  for (const g of groups) {
    const theta = degToRad(g.thetaDeg);
    const first = g.values[0];
    const last = g.values[g.values.length - 1];
    if (g.values.length > 2) {
      warnings.push(`Plus de deux valeurs à θ = ${fmt(g.thetaDeg)}° : seules la première et la dernière sont gardées.`);
    }
    points.push({ theta, s: first });
    if (g.values.length > 1 && last !== first) {
      points.push({ theta, s: last });
      warnings.push(
        `Saut à θ = ${fmt(g.thetaDeg)}° : s passe de ${fmt(first)} à ${fmt(last)} mm ` +
          (last < first ? '(chute brutale : le suiveur tombe, avec un choc).' : '(montée brutale : impossible, le suiveur bute).'),
      );
    }
  }

  // Vérification de la fermeture : s(360°) doit valoir s(0°). Sinon, saut à 0°
  // (valeur avant = s(360°), valeur après = s(0°)), signalé.
  if (at360.length > 0 && points.length > 0) {
    const s0 = evaluateLinear(points, 0);
    const s360 = at360[0];
    const scale = Math.max(Math.abs(s0), Math.abs(s360), ...points.map((p) => Math.abs(p.s)));
    if (Math.abs(s360 - s0) > 1e-6 * scale) {
      warnings.push(
        `Profil non fermé : s(360°) = ${fmt(s360)} mm ≠ s(0°) = ${fmt(s0)} mm. ` +
          `Saut à 0° gardé (à supprimer si ce n'est pas voulu).`,
      );
      if (points[0].theta === 0) {
        // La valeur après le saut est la dernière valeur lue à 0°.
        const right = points.filter((p) => p.theta === 0).pop()!.s;
        points.splice(0, points.filter((p) => p.theta === 0).length, { theta: 0, s: s360 }, { theta: 0, s: right });
      } else {
        points.unshift({ theta: 0, s: s360 }, { theta: 0, s: s0 });
      }
    }
  } else if (at360.length > 0 && points.length === 0) {
    points.push({ theta: 0, s: at360[0] });
  }

  if (points.length === 0) warnings.push('Aucun point lisible dans ce fichier.');
  return { points, warnings };
}

/** Nombre pour le CSV : 12 chiffres significatifs, sans zéros inutiles. */
function csvNumber(x: number): string {
  const v = Number(x.toPrecision(12));
  return Object.is(v, -0) ? '0' : String(v);
}

/**
 * Export : une ligne par point (deux lignes au même θ pour un saut), puis la ligne 360°.
 * `s360` : valeur juste avant 360° (par défaut s(0°), profil fermé).
 */
export function lawToCsv(
  points: readonly LawPoint[],
  s360?: number,
  unit: { perMm: number; name: string } = { perMm: 1, name: 'mm' },
): string {
  // s en mm dans la loi ; écrit dans l'unité demandée, nommée dans l'en-tête (s_mm, s_cm…).
  const k = unit.perMm;
  const lines = [`theta_deg,s_${unit.name}`];
  for (const p of points) lines.push(`${csvNumber(radToDeg(p.theta))},${csvNumber(p.s * k)}`);
  if (points.length > 0) lines.push(`360,${csvNumber((s360 ?? evaluateLinear(points, 0)) * k)}`);
  return lines.join('\n') + '\n';
}

/**
 * Points à exporter pour un croquis : ses nœuds si la loi n'est faite que de lignes
 * (deux lignes au même θ pour un saut), sinon la loi échantillonnée tous les 360/n degrés
 * (les sauts ajoutés exactement). Un saut à 0° s'écrit avec la ligne 360°.
 */
export function sketchCsvPoints(sk: Sketch, n = 720): { points: LawPoint[]; s360: number | undefined; sampled: boolean } {
  const js = jumps(sk);
  const jumpAt0 = js.find((j) => j.theta === 0);
  if (isPolyline(sk)) {
    const points: LawPoint[] = [];
    for (const nd of sk.nodes) {
      if (nd.s2 !== undefined && nd.theta === 0) points.push({ theta: 0, s: nd.s2 });
      else {
        points.push({ theta: nd.theta, s: nd.s });
        if (nd.s2 !== undefined) points.push({ theta: nd.theta, s: nd.s2 });
      }
    }
    return { points, s360: jumpAt0 ? jumpAt0.from : undefined, sampled: false };
  }
  const samples = sampleSketch(sk, n);
  const pts: { theta: number; s: number; order: number }[] = [];
  for (let k = 0; k < n; k++) {
    const theta = (TWO_PI * k) / n;
    if (!Number.isFinite(samples[k]) || js.some((j) => Math.abs(j.theta - theta) < 1e-12)) continue;
    pts.push({ theta, s: samples[k], order: 1 });
  }
  for (const j of js) {
    if (j.theta !== 0) pts.push({ theta: j.theta, s: j.from, order: 0 });
    pts.push({ theta: j.theta, s: j.to, order: 2 });
  }
  pts.sort((a, b) => a.theta - b.theta || a.order - b.order);
  return {
    points: pts.map(({ theta, s }) => ({ theta, s })),
    s360: jumpAt0 ? jumpAt0.from : Number.isFinite(samples[0]) ? evaluateSketch(sk, TWO_PI - 1e-12) : undefined,
    sampled: true,
  };
}
