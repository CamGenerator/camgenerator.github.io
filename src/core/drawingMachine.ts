/**
 * Machine à dessiner (V7) : une roue roule sur la feuille et fait tourner la came par engrenages ;
 * un stylo au bout du suiveur redessine la loi.
 *
 * Modèle (vue de dessus, came à plat, renvoi d'angle entre l'axe des roues et l'axe de la came) :
 * - la roue de diamètre D avance de π·D par tour ; un tour de roue fait tourner la came de Z1/Z2 tour
 *   (Z1 dents côté roue, Z2 côté came) : la machine avance de L = π·D·Z2/Z1 par tour de came ;
 * - le suiveur coulisse perpendiculairement à l'avance : le stylo trace x = x0 + L·θ/2π,
 *   y = y0 + s_réel(θ). Échelle 1:1 en hauteur, L/360° par degré en largeur ;
 * - s_réel est la position effective du suiveur, lue sur le profil réel usiné et non sur la loi :
 *   pointe = rayon du profil le long de l'axe du suiveur ; galet = centre du disque appuyé sur le
 *   profil (sortie de la zone balayée par le galet) ; plat = fonction d'appui max(q·u). Sans rainure,
 *   un ressort plaque le suiveur sur la came. Came à rainure : le galet n'est poussé que par la paroi
 *   qui le touche (il reste où il est entre les deux, comme un jeu mécanique) : on voit le jeu j et les
 *   creux trop serrés où la paroi extérieure ne le ramène pas au fond. Là où le suiveur ne peut pas
 *   suivre la loi (galet trop gros, arête, rebroussement, saut), le dessin s'en écarte.
 */

import { TWO_PI } from './angles';
import type { Pt } from './arcs';
import { maskZones, type CamConfig, type Groove, type Zone } from './cam';
import { rayReach, type CamGeometry, type LawSource } from './camGeometry';
import { fileDecimals, fileNumber } from './exporters';

export type TravelConfig = Pick<CamConfig, 'R0' | 'thetaF' | 'sigma' | 'follower' | 'rg'> & { groove?: Groove | null };

export interface Travel {
  /** Déplacement réel du suiveur aux angles θ_k = 2πk/n (mm) */
  s: Float64Array;
  /** Loi demandée aux mêmes angles (mm ; partie non définie = 0, cercle de base) */
  law: Float64Array;
  /** Plus grand écart |s − loi| et l'angle où il est atteint */
  maxDev: number;
  maxDevTheta: number;
  /** Zones de θ où l'écart dépasse la tolérance */
  zones: Zone[];
  /** Tolérance (relative à la taille de la came) */
  tol: number;
  sMin: number;
  sMax: number;
}

/** Position réelle du suiveur pour n angles réguliers ; null si le profil n'est pas valable. */
export function followerTravel(src: LawSource, geo: CamGeometry, cfg: TravelConfig, n = 720): Travel | null {
  if (!geo.valid || geo.real.length < 3) return null;
  const { R0, thetaF, sigma, follower, rg } = cfg;
  let scale = 0;
  for (const p of geo.real) scale = Math.max(scale, Math.hypot(p.x, p.y));
  if (!(scale > 0)) return null;
  const thetas = Float64Array.from({ length: n }, (_, k) => (TWO_PI * k) / n);
  // Direction de l'axe du suiveur dans le repère de la came : ψ = θ_f − σ·θ.
  const psi = Float64Array.from(thetas, (t) => thetaF - sigma * t);
  const law = Float64Array.from(thetas, (t) => {
    const v = src.law(t);
    return Number.isFinite(v) ? v : 0;
  });
  const s = new Float64Array(n);
  if (follower === 'flat') {
    for (let k = 0; k < n; k++) {
      const ux = Math.cos(psi[k]);
      const uy = Math.sin(psi[k]);
      let h = -Infinity;
      for (const q of geo.real) h = Math.max(h, q.x * ux + q.y * uy);
      s[k] = h - R0;
    }
  } else if (follower === 'roller') {
    const lo = rayReach(geo.real, rg, psi, true);
    const hi = cfg.groove && geo.outer && geo.outer.length >= 3 ? rayReach(geo.outer, rg, psi, false) : null;
    if (!hi) for (let k = 0; k < n; k++) s[k] = lo[k] - R0 - rg;
    else {
      // Rainure : position bornée par les deux parois, gardée tant qu'aucune ne pousse (régime établi au 2e tour).
      let d = R0 + rg + law[0];
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < n; k++) {
          d = Math.max(lo[k], Math.min(d, hi[k]));
          s[k] = d - R0 - rg;
        }
      }
    }
  } else {
    // Pointe : rayon infime pour attraper les sommets touchés exactement par le rayon.
    const eps = 1e-9 * scale;
    const d = rayReach(geo.real, eps, psi, true);
    for (let k = 0; k < n; k++) s[k] = d[k] - eps - R0;
  }
  const tol = 1e-4 * scale;
  // Au saut lui-même, le suiveur a deux positions (avant, après) : pas d'écart compté à ± 1 échantillon.
  const atJump = new Array<boolean>(n).fill(false);
  for (const j of src.jumps ?? []) {
    const f = ((((j.theta % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI) * n;
    for (let d = -1; d <= 1; d++) atJump[(((Math.round(f) + d) % n) + n) % n] = true;
  }
  let maxDev = 0;
  let maxDevTheta = 0;
  let sMin = Infinity;
  let sMax = -Infinity;
  const mask = new Array<boolean>(n);
  for (let k = 0; k < n; k++) {
    if (!Number.isFinite(s[k])) s[k] = law[k];
    const dev = atJump[k] ? 0 : Math.abs(s[k] - law[k]);
    mask[k] = dev > tol;
    if (dev > maxDev) {
      maxDev = dev;
      maxDevTheta = thetas[k];
    }
    sMin = Math.min(sMin, s[k]);
    sMax = Math.max(sMax, s[k]);
  }
  return { s, law, maxDev, maxDevTheta, zones: maskZones(mask), tol, sMin, sMax };
}

// ---------- Roue et engrenages ----------

/** Avance de la machine par tour de came (mm) : L = π·D·Z2/Z1. */
export function advancePerTurn(wheelD: number, z1: number, z2: number): number {
  return (Math.PI * wheelD * z2) / z1;
}

/**
 * Engrenages proposés pour une avance visée par tour de came : Z1, Z2 entiers entre zMin et zMax,
 * rapport Z2/Z1 le plus proche de L / (π·D) (en écart relatif), le plus petit nombre de dents à égalité.
 */
export function proposeGears(wheelD: number, targetL: number, zMin = 12, zMax = 60): { z1: number; z2: number; L: number } {
  const ratio = targetL / (Math.PI * wheelD);
  let best = { z1: zMin, z2: zMin, err: Infinity };
  for (let z1 = zMin; z1 <= zMax; z1++) {
    const z2 = Math.max(zMin, Math.min(zMax, Math.round(ratio * z1)));
    const err = Math.abs(Math.log(z2 / z1 / ratio));
    if (err < best.err - 1e-12) best = { z1, z2, err };
  }
  return { z1: best.z1, z2: best.z2, L: advancePerTurn(wheelD, best.z1, best.z2) };
}

// ---------- Feuille ----------

export type PaperId = 'A5' | 'A4' | 'A3' | 'letter';
export const PAPERS: Record<PaperId, { label: string; long: number; short: number }> = {
  A5: { label: 'A5', long: 210, short: 148 },
  A4: { label: 'A4', long: 297, short: 210 },
  A3: { label: 'A3', long: 420, short: 297 },
  letter: { label: 'Lettre US', long: 279.4, short: 215.9 },
};
export const PAPER_IDS = Object.keys(PAPERS) as PaperId[];

/** Dimensions de la feuille (mm) : w dans le sens de l'avance. */
export function paperSize(id: PaperId, landscape: boolean): { w: number; h: number } {
  const p = PAPERS[id];
  return landscape ? { w: p.long, h: p.short } : { w: p.short, h: p.long };
}

export interface SheetPlan {
  w: number;
  h: number;
  /** Marge (5 % du petit côté) */
  margin: number;
  /** Le stylo part de x0 et s'arrête à x1 */
  x0: number;
  x1: number;
  /** Ordonnée du stylo pour s = 0 (tracé centré en hauteur) */
  y0: number;
  /** Tours de came tracés */
  turns: number;
  /** Hauteur du tracé et hauteur utile */
  height: number;
  room: number;
  fits: boolean;
}

/** Place le dessin sur la feuille : départ à la marge de gauche, tracé centré en hauteur. */
export function planSheet(w: number, h: number, L: number, sMin: number, sMax: number): SheetPlan {
  const margin = 0.05 * Math.min(w, h);
  const x0 = margin;
  const x1 = w - margin;
  const height = sMax - sMin;
  const room = h - 2 * margin;
  return { w, h, margin, x0, x1, y0: h / 2 - (sMin + sMax) / 2, turns: L > 0 ? (x1 - x0) / L : 0, height, room, fits: height <= room * (1 + 1e-12) };
}

/**
 * Tracé du stylo sur la longueur demandée (mm) : un point par échantillon de s (n par tour de came),
 * le dernier interpolé pour finir exactement à x0 + length. Coordonnées de la feuille, y vers le haut.
 */
export function penTrace(s: ArrayLike<number>, L: number, x0: number, y0: number, length: number): Pt[] {
  const n = s.length;
  const pts: Pt[] = [];
  if (n === 0 || !(L > 0) || !(length >= 0)) return pts;
  const dx = L / n;
  const count = Math.floor(length / dx + 1e-9);
  for (let i = 0; i <= count; i++) pts.push({ x: x0 + i * dx, y: y0 + s[i % n] });
  const rest = length - count * dx;
  if (rest > 1e-9 * L) {
    const u = rest / dx;
    const a = s[count % n];
    const b = s[(count + 1) % n];
    pts.push({ x: x0 + length, y: y0 + a + u * (b - a) });
  }
  return pts;
}

/** Dessin attendu en SVG, à la taille de la feuille (à imprimer à 100 %). */
export function traceSvg(trace: readonly Pt[], w: number, h: number, title: string): string {
  const dec = fileDecimals(Math.max(w, h), 7);
  const f = (x: number) => fileNumber(x, dec);
  const pts = trace.map((p) => `${f(p.x)},${f(h - p.y)}`).join(' ');
  const esc = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}mm" height="${f(h)}mm" viewBox="0 0 ${f(w)} ${f(h)}">`,
    `  <title>${esc}</title>`,
    `  <polyline fill="none" stroke="#202122" stroke-width="0.4" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/>`,
    '</svg>',
    '',
  ].join('\n');
}
