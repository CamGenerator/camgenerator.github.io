/**
 * Géométrie de la came réelle (V3) : courbe primitive et profil usiné, pour les trois suiveurs.
 *
 * Le profil réel est « ce que le suiveur laisse » quand il balaie la came :
 * - pointe : la courbe primitive elle-même ;
 * - galet : la came est ce qui reste à distance ≥ r_g de toutes les positions du centre du galet
 *   (érosion de la courbe primitive par un disque) ;
 * - plat : intersection des demi-plans sous la face, à la distance h = R0 + s.
 * Les deux derniers se calculent en polaire : pour chaque direction φ, le rayon R(φ) est le premier
 * point où le rayon issu de l'axe touche la zone balayée. Les parties où le suiveur ne touche plus
 * la came (galet trop gros, rebroussement du plat, creux trop étroit) sont rognées : ce sont les
 * zones « perdues », où la loi n'est pas suivie exactement.
 *
 * Came à rainure (V6b) : le galet roule entre deux parois. Paroi intérieure = érosion ci-dessus ;
 * paroi extérieure = dilatation de la courbe primitive par le même disque (dernier point du rayon
 * dans la zone balayée, la zone dilatée restant étoilée autour de l'axe). Avec un jeu j, les deux
 * parois sont à r_g + j/2 de la courbe primitive (milieu de la rainure).
 */

import { TWO_PI, wrapAngle } from './angles';
import { inZones, maskZones, wallOffset, type CamConfig, type Groove, type Zone } from './cam';
import { profilePolyline, type ProfileVertex, type Sense } from './profile';

export interface LawSource {
  /** s(θ), fini partout (une partie non définie compte comme 0 : cercle de base) */
  law: (theta: number) => number;
  /** θ à ajouter aux échantillons (nœuds, angles vifs) */
  thetas?: readonly number[];
  /** Sauts (marches radiales) */
  jumps?: readonly { theta: number; from: number; to: number }[];
}

export interface CamGeometry {
  /** Courbe primitive (pointe, centre du galet ; plat : r = R0 + s), sommets dans l'ordre de θ */
  pitch: ProfileVertex[];
  /** Profil réel (came usinée), fermé, sommets dans l'ordre de θ */
  real: ProfileVertex[];
  /** Zones où le suiveur ne touche pas la came (la loi n'y est pas suivie) */
  lost: Zone[];
  /** Faux si le profil passe par l'axe (R0 + s ≤ 0) : rien de dessinable */
  valid: boolean;
  /** Came à rainure : paroi extérieure de la rainure (ordre de θ) et zones où le galet ne la touche plus */
  outer?: ProfileVertex[];
  lostOuter?: Zone[];
}

type Geo = Pick<CamConfig, 'R0' | 'thetaF' | 'sigma' | 'follower' | 'rg'> & { groove?: Groove | null };


/** Directions triées dans [0, 2π[ : n régulières + celles demandées, sans doublon. */
function directions(nUniform: number, extra: number[]): Float64Array {
  const all: number[] = [];
  for (let k = 0; k < nUniform; k++) all.push((TWO_PI * k) / nUniform);
  for (const a of extra) if (Number.isFinite(a)) all.push(wrapAngle(a));
  all.sort((a, b) => a - b);
  const out: number[] = [];
  for (const a of all) if (out.length === 0 || a - out[out.length - 1] > 1e-12) out.push(a);
  return Float64Array.from(out);
}

/** Premier indice i tel que dirs[i] ≥ a. */
function lowerBound(dirs: Float64Array, a: number): number {
  let lo = 0;
  let hi = dirs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dirs[mid] < a) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Appelle f(k) pour chaque direction dans [c − w, c + w] (avec passage par 0). */
function forWindow(dirs: Float64Array, c: number, w: number, f: (k: number) => void): void {
  const N = dirs.length;
  if (w >= Math.PI) {
    for (let k = 0; k < N; k++) f(k);
    return;
  }
  const a = wrapAngle(c - w);
  const b = a + 2 * w;
  let k = lowerBound(dirs, a);
  let offset = 0;
  for (let count = 0; count < N; count++) {
    if (k >= N) {
      k = 0;
      offset = TWO_PI;
    }
    if (dirs[k] + offset > b) break;
    f(k);
    k++;
  }
}

/** Range les sommets dans l'ordre de θ croissant, en commençant au plus petit θ. */
function orderByTheta(verts: ProfileVertex[], sigma: Sense): ProfileVertex[] {
  // Les directions croissent avec ψ = θ_f − σ·θ : θ croît avec φ si σ = −1.
  const v = sigma === 1 ? verts.slice().reverse() : verts.slice();
  let start = 0;
  for (let i = 1; i < v.length; i++) if (v[i].theta < v[start].theta) start = i;
  return v.slice(start).concat(v.slice(0, start));
}

/** Zones de θ à partir de drapeaux posés sur des θ quelconques (ramenés sur n échantillons réguliers). */
function flagsToZones(thetas: number[], n: number): Zone[] {
  if (thetas.length === 0) return [];
  const mask = new Array<boolean>(n).fill(false);
  for (const t of thetas) mask[Math.round((wrapAngle(t) / TWO_PI) * n) % n] = true;
  return maskZones(mask);
}

/** Entrée du rayon t·u (t ≥ 0) dans la « gélule » segment [A, B] ⊕ disque r. Renvoie [t gélule, t disques]. */
function rayCapsule(
  ux: number,
  uy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
): [number, number] {
  let best = Infinity;
  const r2 = r * r;
  const disc = (px: number, py: number) => {
    const tp = ux * px + uy * py;
    if (tp <= 0) return;
    // Distance au rayon par produit vectoriel (pas de |p|² − t² : perte de chiffres).
    const cr = ux * py - uy * px;
    const d2 = cr * cr;
    if (d2 > r2) return;
    const t = tp - Math.sqrt(r2 - d2);
    if (t >= 0 && t < best) best = t;
  };
  disc(ax, ay);
  disc(bx, by);
  const discBest = best;
  let dx = bx - ax;
  let dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len > 0) {
    dx /= len;
    dy /= len;
    const mx = -dy;
    const my = dx;
    const um = ux * mx + uy * my;
    if (Math.abs(um) > 1e-15) {
      const am = ax * mx + ay * my;
      for (const sg of [1, -1]) {
        const t = (am + sg * r) / um;
        if (t < 0 || t >= best) continue;
        const along = (t * ux - ax) * dx + (t * uy - ay) * dy;
        if (along >= 0 && along <= len) best = t;
      }
    }
  }
  return [best, discBest];
}

/** Sortie du rayon t·u (t ≥ 0) de la « gélule » segment [A, B] ⊕ disque r. Renvoie [t gélule, t disques] (−∞ : pas d'intersection). */
function rayCapsuleFar(
  ux: number,
  uy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
): [number, number] {
  let best = -Infinity;
  const r2 = r * r;
  const disc = (px: number, py: number) => {
    const tp = ux * px + uy * py;
    // Distance au rayon par produit vectoriel (pas de |p|² − t² : perte de chiffres).
    const cr = ux * py - uy * px;
    const d2 = cr * cr;
    if (d2 > r2) return;
    const t = tp + Math.sqrt(r2 - d2);
    if (t >= 0 && t > best) best = t;
  };
  disc(ax, ay);
  disc(bx, by);
  const discBest = best;
  let dx = bx - ax;
  let dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len > 0) {
    dx /= len;
    dy /= len;
    const mx = -dy;
    const my = dx;
    const um = ux * mx + uy * my;
    if (Math.abs(um) > 1e-15) {
      const am = ax * mx + ay * my;
      for (const sg of [1, -1]) {
        const t = (am + sg * r) / um;
        if (t < 0 || t <= best) continue;
        const along = (t * ux - ax) * dx + (t * uy - ay) * dy;
        if (along >= 0 && along <= len) best = t;
      }
    }
  }
  return [best, discBest];
}

/**
 * Galet : érosion (dir = −1, profil réel) ou dilatation (dir = +1, paroi extérieure d'une rainure)
 * de la courbe primitive par le disque de rayon rg.
 */
function offsetRoller(
  pitch: ProfileVertex[],
  rg: number,
  sigma: Sense,
  nUniform: number,
  dir: -1 | 1 = -1,
): { real: ProfileVertex[]; lost: number[] } | null {
  const M = pitch.length;
  let scale = 0;
  for (const p of pitch) scale = Math.max(scale, Math.hypot(p.x, p.y));
  // Segments de la primitive (le dernier referme la courbe).
  const ta = new Float64Array(M);
  const tb = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const a = pitch[i];
    const b = pitch[(i + 1) % M];
    ta[i] = a.theta;
    tb[i] = i === M - 1 ? b.theta + TWO_PI : Math.max(a.theta, b.theta);
    if (dir > 0) continue;
    // L'axe doit rester hors de la zone balayée par le galet.
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const u = l2 > 0 ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / l2)) : 0;
    if (Math.hypot(a.x + u * dx, a.y + u * dy) <= rg) return null;
  }
  // Points de contact attendus Q_i = P_i ∓ r_g·n_i (n_i normale extérieure).
  const qx = new Float64Array(M).fill(NaN);
  const qy = new Float64Array(M).fill(NaN);
  const extra: number[] = [];
  for (let i = 0; i < M; i++) {
    const p = pitch[i];
    const prev = pitch[(i - 1 + M) % M];
    const next = pitch[(i + 1) % M];
    // Sommets d'une marche (saut) : pas de normale définie.
    if (prev.theta === p.theta || next.theta === p.theta) continue;
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const L = Math.hypot(tx, ty);
    if (L === 0) continue;
    let nx = ty / L;
    let ny = -tx / L;
    if (nx * p.x + ny * p.y < 0) {
      nx = -nx;
      ny = -ny;
    }
    qx[i] = p.x + dir * rg * nx;
    qy[i] = p.y + dir * rg * ny;
    extra.push(Math.atan2(qy[i], qx[i]));
  }
  const dirs = directions(2 * nUniform, extra);
  const N = dirs.length;
  const ux = new Float64Array(N);
  const uy = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    ux[k] = Math.cos(dirs[k]);
    uy[k] = Math.sin(dirs[k]);
  }
  const far = dir > 0;
  const best = new Float64Array(N).fill(far ? -Infinity : Infinity);
  const bestDisc = new Float64Array(N).fill(far ? -Infinity : Infinity);
  const seg = new Int32Array(N).fill(-1);
  for (let j = 0; j < M; j++) {
    const a = pitch[j];
    const b = pitch[(j + 1) % M];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const reach = Math.hypot(b.x - a.x, b.y - a.y) / 2 + rg;
    const dm = Math.hypot(mx, my);
    const w = dm <= reach ? Math.PI : Math.asin(reach / dm) + 1e-9;
    forWindow(dirs, Math.atan2(my, mx), w, (k) => {
      if (far) {
        const [t, td] = rayCapsuleFar(ux[k], uy[k], a.x, a.y, b.x, b.y, rg);
        if (t > best[k]) {
          best[k] = t;
          seg[k] = j;
        }
        if (td > bestDisc[k]) bestDisc[k] = td;
      } else {
        const [t, td] = rayCapsule(ux[k], uy[k], a.x, a.y, b.x, b.y, rg);
        if (t < best[k]) {
          best[k] = t;
          seg[k] = j;
        }
        if (td < bestDisc[k]) bestDisc[k] = td;
      }
    });
  }
  const real: ProfileVertex[] = [];
  for (let k = 0; k < N; k++) {
    const j = seg[k];
    if (j < 0 || !Number.isFinite(best[k])) continue;
    const x = best[k] * ux[k];
    const y = best[k] * uy[k];
    const a = pitch[j];
    const b = pitch[(j + 1) % M];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0;
    real.push({ theta: wrapAngle(ta[j] + u * (tb[j] - ta[j])), x, y });
  }
  // Contact perdu : un autre disque du galet coupe la paroi avant le point de contact attendu
  // (au-delà, pour la paroi extérieure).
  const lost: number[] = [];
  const tol = 1e-9 * scale + 1e-7 * rg;
  for (let i = 0; i < M; i++) {
    if (!Number.isFinite(qx[i])) continue;
    const k = lowerBound(dirs, wrapAngle(Math.atan2(qy[i], qx[i])) - 1e-12) % N;
    const q = Math.hypot(qx[i], qy[i]);
    if (far ? bestDisc[k] > q + tol : bestDisc[k] < q - tol) lost.push(pitch[i].theta);
  }
  return { real: orderByTheta(real, sigma), lost };
}

/**
 * Lancer de rayons depuis l'axe sur la zone balayée par un disque de rayon r qui suit le contour
 * fermé poly (union des « gélules » segment ⊕ disque) : pour chaque angle, distance de la sortie la
 * plus lointaine (far, dilatation) ou de l'entrée la plus proche (sinon, érosion). Infinity / −Infinity
 * si le rayon ne touche rien. Sert à la machine à dessiner (V7) : position réelle du suiveur.
 */
export function rayReach(
  poly: readonly { x: number; y: number }[],
  r: number,
  angles: ArrayLike<number>,
  far: boolean,
): Float64Array {
  const N = angles.length;
  const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => wrapAngle(angles[a]) - wrapAngle(angles[b]));
  const dirs = Float64Array.from(order, (i) => wrapAngle(angles[i]));
  const ux = Float64Array.from(dirs, Math.cos);
  const uy = Float64Array.from(dirs, Math.sin);
  const best = new Float64Array(N).fill(far ? -Infinity : Infinity);
  const M = poly.length;
  for (let j = 0; j < M; j++) {
    const a = poly[j];
    const b = poly[(j + 1) % M];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const reach = Math.hypot(b.x - a.x, b.y - a.y) / 2 + r;
    const dm = Math.hypot(mx, my);
    const w = dm <= reach ? Math.PI : Math.asin(reach / dm) + 1e-9;
    forWindow(dirs, Math.atan2(my, mx), w, (k) => {
      if (far) {
        const t = rayCapsuleFar(ux[k], uy[k], a.x, a.y, b.x, b.y, r)[0];
        if (t > best[k]) best[k] = t;
      } else {
        const t = rayCapsule(ux[k], uy[k], a.x, a.y, b.x, b.y, r)[0];
        if (t < best[k]) best[k] = t;
      }
    });
  }
  const out = new Float64Array(N);
  for (let k = 0; k < N; k++) out[order[k]] = best[k];
  return out;
}

/** Plat : intersection des demi-plans x·u(ψ) ≤ h(ψ). */
function envelopeFlat(
  lines: { psi: number; h: number; theta: number }[],
  contacts: { x: number; y: number; theta: number }[],
  sigma: Sense,
  nUniform: number,
): { real: ProfileVertex[]; lost: number[] } {
  let hMin = Infinity;
  let hMax = 0;
  for (const l of lines) {
    hMin = Math.min(hMin, l.h);
    hMax = Math.max(hMax, l.h);
  }
  const sorted = lines.slice().sort((a, b) => wrapAngle(a.psi) - wrapAngle(b.psi));
  const psis = Float64Array.from(sorted.map((l) => wrapAngle(l.psi)));
  const lc = Float64Array.from(sorted.map((l) => Math.cos(l.psi)));
  const ls = Float64Array.from(sorted.map((l) => Math.sin(l.psi)));
  const lh = Float64Array.from(sorted.map((l) => l.h));
  // Une droite trop inclinée sur la direction ne peut pas être la plus proche :
  // |φ − ψ| < acos(h_min / h_max) + 2 × (plus grand écart entre deux ψ voisins).
  let gap = psis.length > 0 ? TWO_PI - psis[psis.length - 1] + psis[0] : TWO_PI;
  for (let i = 1; i < psis.length; i++) gap = Math.max(gap, psis[i] - psis[i - 1]);
  const w = Math.min(Math.PI / 2, Math.acos(Math.max(0, Math.min(1, hMin / hMax))) + 2 * gap);
  const dirs = directions(2 * nUniform, contacts.map((c) => Math.atan2(c.y, c.x)));
  const N = dirs.length;
  const R = new Float64Array(N).fill(Infinity);
  const arg = new Int32Array(N).fill(-1);
  for (let k = 0; k < N; k++) {
    const phi = dirs[k];
    const ux = Math.cos(phi);
    const uy = Math.sin(phi);
    let best = Infinity;
    let bi = -1;
    forWindow(psis, phi, w, (i) => {
      const c = ux * lc[i] + uy * ls[i];
      if (c <= 1e-12) return;
      const r = lh[i] / c;
      if (r < best) {
        best = r;
        bi = i;
      }
    });
    R[k] = best;
    arg[k] = bi;
  }
  const lost: number[] = [];
  const tol = 1e-7 * hMax;
  const isContact = new Uint8Array(N);
  for (const c of contacts) {
    const k = lowerBound(dirs, wrapAngle(Math.atan2(c.y, c.x)) - 1e-12) % N;
    isContact[k] = 1;
    if (R[k] < Math.hypot(c.x, c.y) - tol) lost.push(c.theta);
  }
  // Là où la face touche, les points de contact suffisent (exacts) ; ailleurs (parties rognées),
  // les directions régulières donnent les coins de l'intersection des demi-plans.
  const lostZones = flagsToZones(lost, nUniform);
  const pad = (2 * TWO_PI) / nUniform;
  const real: ProfileVertex[] = [];
  for (let k = 0; k < N; k++) {
    if (arg[k] < 0) continue;
    const theta = sorted[arg[k]].theta;
    if (!isContact[k] && !inZones(theta, lostZones, pad)) continue;
    real.push({ theta, x: R[k] * Math.cos(dirs[k]), y: R[k] * Math.sin(dirs[k]) });
  }
  return { real: orderByTheta(real, sigma), lost };
}

/**
 * Courbe primitive et profil réel de la came, came au repos.
 * n : nombre d'échantillons réguliers de la loi (720 = pas de 0,5°).
 */
export function camGeometry(src: LawSource, cfg: Geo, n = 720): CamGeometry {
  const jumps = src.jumps ?? [];
  const extra = (src.thetas ?? []).map((t) => ({ theta: t, s: 0 }));
  const rg = cfg.follower === 'roller' ? Math.max(0, cfg.rg) : 0;
  const rw = wallOffset(cfg);
  const groove = cfg.follower === 'roller' && cfg.groove && rw > 0 ? cfg.groove : null;
  const Rp = cfg.R0 + rg;
  const pitch = profilePolyline(extra, { R0: Rp, thetaF: cfg.thetaF, sigma: cfg.sigma }, n, src.law, jumps);

  // Rayon signé de la primitive : doit rester > 0 (> r_g + j/2 pour un galet).
  let rMin = Infinity;
  for (const v of pitch) {
    const psi = cfg.thetaF - cfg.sigma * v.theta;
    rMin = Math.min(rMin, v.x * Math.cos(psi) + v.y * Math.sin(psi));
  }
  if (!(rMin > rw)) return { pitch, real: [], lost: [], valid: false };

  if (cfg.follower === 'knife' || (cfg.follower === 'roller' && rw === 0)) {
    return { pitch, real: pitch, lost: [], valid: true };
  }

  if (cfg.follower === 'roller') {
    const e = offsetRoller(pitch, rw, cfg.sigma, n, -1);
    if (!e) return { pitch, real: [], lost: [], valid: false };
    const res: CamGeometry = { pitch, real: e.real, lost: flagsToZones(e.lost, n), valid: true };
    if (groove) {
      const o = offsetRoller(pitch, rw, cfg.sigma, n, 1)!;
      res.outer = o.real;
      res.lostOuter = flagsToZones(o.lost, n);
    }
    return res;
  }

  // Plat : une droite par θ échantillonné (deux pour un saut), contact décalé de −σ·s'.
  const thetas: number[] = [];
  for (let k = 0; k < n; k++) thetas.push((TWO_PI * k) / n);
  for (const t of src.thetas ?? []) thetas.push(wrapAngle(t));
  for (const j of jumps) thetas.push(j.theta);
  thetas.sort((a, b) => a - b);
  const delta = 1e-5;
  const slopeL = (t: number) => (src.law(t - delta) - src.law(t - 3 * delta)) / (2 * delta);
  const slopeR = (t: number) => (src.law(t + 3 * delta) - src.law(t + delta)) / (2 * delta);
  const lines: { psi: number; h: number; theta: number }[] = [];
  const contacts: { x: number; y: number; theta: number }[] = [];
  let last = -Infinity;
  for (const t of thetas) {
    if (t - last < 1e-12) continue;
    last = t;
    const psi = cfg.thetaF - cfg.sigma * t;
    const c = Math.cos(psi);
    const s = Math.sin(psi);
    const jump = jumps.find((j) => Math.abs(j.theta - t) < 1e-12);
    const sides: [number, number][] = jump
      ? [
          [cfg.R0 + jump.from, slopeL(t)],
          [cfg.R0 + jump.to, slopeR(t)],
        ]
      : [
          [cfg.R0 + src.law(t), slopeL(t)],
          [cfg.R0 + src.law(t), slopeR(t)],
        ];
    sides.forEach(([h, sl], idx) => {
      if (idx === 0 || jump) lines.push({ psi, h, theta: t });
      // Q = h·u − σ·s'·u⊥, avec u⊥ = (−sin ψ, cos ψ).
      const e = -cfg.sigma * sl;
      const q = { x: h * c - e * s, y: h * s + e * c, theta: t };
      const prev = contacts[contacts.length - 1];
      if (idx === 0 || !prev || Math.hypot(q.x - prev.x, q.y - prev.y) > 1e-9 * h) contacts.push(q);
    });
  }
  const f = envelopeFlat(lines, contacts, cfg.sigma, n);
  return { pitch, real: f.real, lost: flagsToZones(f.lost, n), valid: true };
}
