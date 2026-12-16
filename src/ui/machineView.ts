/**
 * Vue de dessus de la machine à dessiner (V7), en Canvas 2D : la feuille, le dessin du stylo (écarts à
 * la loi en orange), la loi attendue en pointillés, et la machine à l'échelle (châssis, roues, renvoi
 * d'angle vers la came, came qui tourne, suiveur, stylo). La vue cadre la feuille et la machine sur
 * toute sa course ; le dessin de la machine est schématique, seules la came et la feuille sont exactes.
 */

import { TWO_PI } from '../core/angles';
import type { Pt } from '../core/arcs';
import type { FollowerKind } from '../core/cam';
import { formatLength } from '../core/format';
import type { Sense } from '../core/profile';
import { COLORS, FONT_SANS, HiDpiCanvas } from './canvas';
import { perMm } from './units';

const ORANGE = '#B45309';
const TABLE = '#E9ECEF';
const GROOVE_FLOOR = '#E3E6EA';
const PAD_PX = 18;

export interface MachineScene {
  /** Feuille (mm, w dans le sens de l'avance) et marge */
  w: number;
  h: number;
  margin: number;
  /** Tracé complet du stylo et loi attendue (mêmes abscisses), écart hors tolérance par point */
  trace: Pt[];
  law: Pt[];
  dev: Uint8Array;
  /** Départ du stylo, ordonnée du stylo pour s = 0, avance par tour de came, longueur tracée */
  x0: number;
  y0: number;
  L: number;
  length: number;
  /** Position réelle du suiveur sur un tour (n échantillons réguliers) */
  s: Float64Array;
  sMin: number;
  sMax: number;
  wheelD: number;
  cam: {
    real: Pt[];
    outer: Pt[] | null;
    plateR: number | null;
    bore: Pt[] | null;
    R0: number;
    /** Rayon extérieur de la came (plateau compris) */
    rOut: number;
    follower: FollowerKind;
    rg: number;
    thetaF: number;
    sigma: Sense;
    /** Demi-largeur du plateau d'un suiveur plat */
    flatHalf: number;
  };
}

/** Position du suiveur à l'avance p (mm depuis le départ), interpolée entre les échantillons. */
export function sAt(sc: MachineScene, p: number): number {
  const n = sc.s.length;
  const f = (p / sc.L) * n;
  const i = Math.floor(f);
  const u = f - i;
  const a = sc.s[((i % n) + n) % n];
  const b = sc.s[(((i + 1) % n) + n) % n];
  return a + u * (b - a);
}

/** Cotes du schéma (mm), relatives à la taille de la came et de la roue. */
function layout(sc: MachineScene) {
  const c = sc.cam;
  const rOut = c.rOut;
  const pad = 0.15 * rOut;
  const Dw = sc.wheelD;
  const wt = 0.3 * Dw;
  const off = c.follower === 'roller' ? c.rg : 0;
  // Tige assez longue pour que le stylo passe au-dessus de la came et des roues.
  const ell = Math.max(0, rOut - (c.R0 + off + sc.sMin)) + pad + wt + 0.25 * rOut;
  const yc = sc.y0 - (c.R0 + off) - ell;
  return { rOut, pad, Dw, wt, off, yc };
}

export class MachineView {
  private hc: HiDpiCanvas;
  private hatch: CanvasPattern | null = null;
  private fitFor: MachineScene | null = null;
  private box = { x0: 0, y0: 0, x1: 1, y1: 1 };

  constructor(canvas: HTMLCanvasElement, onResize: () => void) {
    this.hc = new HiDpiCanvas(canvas, onResize);
  }

  dispose(): void {
    this.hc.dispose();
  }

  /** Message à la place de la simulation (came impossible). */
  drawEmpty(message: string): void {
    const ctx = this.hc.begin();
    ctx.fillStyle = TABLE;
    ctx.fillRect(0, 0, this.hc.width, this.hc.height);
    ctx.fillStyle = COLORS.text2;
    ctx.font = FONT_SANS;
    ctx.textAlign = 'center';
    ctx.fillText(message, this.hc.width / 2, this.hc.height / 2);
  }

  /** Dessine la scène, la machine étant avancée de p (mm depuis le départ du stylo). */
  draw(sc: MachineScene, p: number): void {
    const ctx = this.hc.begin();
    const W = this.hc.width;
    const H = this.hc.height;
    ctx.fillStyle = TABLE;
    ctx.fillRect(0, 0, W, H);
    if (this.fitFor !== sc) this.fit(sc);
    const b = this.box;
    const k = Math.min((W - 2 * PAD_PX) / (b.x1 - b.x0), (H - 2 * PAD_PX) / (b.y1 - b.y0));
    const ox = (W - k * (b.x1 - b.x0)) / 2 - k * b.x0;
    const oy = (H + k * (b.y1 - b.y0)) / 2 + k * b.y0;
    const X = (x: number) => ox + k * x;
    const Y = (y: number) => oy - k * y;
    const px = 1 / k; // 1 pixel en mm

    // Feuille et marges.
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(X(0), Y(sc.h), k * sc.w, k * sc.h);
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(X(0), Y(sc.h), k * sc.w, k * sc.h);
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = COLORS.gridStrong;
    ctx.strokeRect(X(sc.margin), Y(sc.h - sc.margin), k * (sc.w - 2 * sc.margin), k * (sc.h - 2 * sc.margin));

    // Loi attendue (pointillés) sur toute la longueur.
    ctx.strokeStyle = COLORS.border;
    ctx.setLineDash([4, 4]);
    this.polyline(ctx, sc.law, sc.law.length, X, Y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Dessin du stylo jusqu'à la position courante ; écarts en orange dessous.
    const s = sAt(sc, p);
    const penX = sc.x0 + p;
    const penY = sc.y0 + s;
    const dx = sc.L / sc.s.length;
    const count = Math.min(sc.trace.length, Math.floor(p / dx + 1e-9) + 1);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = ORANGE;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i + 1 < count; i++) {
      if (!sc.dev[i] && !sc.dev[i + 1]) continue;
      ctx.moveTo(X(sc.trace[i].x), Y(sc.trace[i].y));
      ctx.lineTo(X(sc.trace[i + 1].x), Y(sc.trace[i + 1].y));
    }
    ctx.stroke();
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.6;
    this.polyline(ctx, sc.trace, count, X, Y);
    if (count > 0) ctx.lineTo(X(penX), Y(penY));
    ctx.stroke();
    ctx.lineCap = 'butt';

    // Machine.
    const m = layout(sc);
    const cx = penX;
    const cy = m.yc;
    const axleX = cx - m.rOut - m.pad - m.Dw / 2;
    const yWheel = m.rOut + m.pad + m.wt / 2;
    ctx.fillStyle = 'rgba(248,249,250,0.92)';
    ctx.strokeStyle = COLORS.text2;
    ctx.lineWidth = 1.2;
    const chX0 = axleX - m.Dw / 2 - m.pad;
    const chX1 = cx + m.rOut + m.pad;
    ctx.fillRect(X(chX0), Y(cy + m.rOut + m.pad), k * (chX1 - chX0), k * 2 * (m.rOut + m.pad));
    ctx.strokeRect(X(chX0), Y(cy + m.rOut + m.pad), k * (chX1 - chX0), k * 2 * (m.rOut + m.pad));
    // Essieu, renvoi d'angle (sous la came) et roues.
    ctx.strokeStyle = COLORS.text2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X(axleX), Y(cy - yWheel));
    ctx.lineTo(X(axleX), Y(cy + yWheel));
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(X(axleX), Y(cy));
    ctx.lineTo(X(cx), Y(cy));
    ctx.stroke();
    ctx.setLineDash([]);
    const gear = Math.max(0.12 * m.Dw, 5 * px);
    ctx.fillStyle = COLORS.text2;
    ctx.fillRect(X(axleX - gear / 2), Y(cy + gear / 2), k * gear, k * gear);
    const phi = p / (m.Dw / 2);
    for (const side of [-1, 1]) {
      const yw = cy + side * yWheel;
      ctx.fillStyle = '#54595D';
      ctx.fillRect(X(axleX - m.Dw / 2), Y(yw + m.wt / 2), k * m.Dw, k * m.wt);
      // Crans de la bande de roulement (moitié haute de la roue, vue de dessus).
      ctx.strokeStyle = '#A2A9B1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let j = 0; j < 12; j++) {
        const beta = (j * Math.PI) / 6 - phi;
        if (Math.sin(beta) <= 0) continue;
        const x = axleX + (m.Dw / 2) * Math.cos(beta);
        ctx.moveTo(X(x), Y(yw - m.wt / 2));
        ctx.lineTo(X(x), Y(yw + m.wt / 2));
      }
      ctx.stroke();
    }

    // Came (repère de la came tourné : le point sous le suiveur est en haut).
    const c = sc.cam;
    const a = Math.PI / 2 - c.thetaF + c.sigma * TWO_PI * (p / sc.L);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const CX = (q: Pt) => X(cx + ca * q.x - sa * q.y);
    const CY = (q: Pt) => Y(cy + sa * q.x + ca * q.y);
    const hatch = this.hatchPattern(ctx) ?? COLORS.blueLight;
    if (c.plateR !== null && c.outer) {
      ctx.fillStyle = hatch;
      ctx.strokeStyle = COLORS.text;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(X(cx), Y(cy), k * c.plateR, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = GROOVE_FLOOR;
      ctx.strokeStyle = COLORS.blue;
      this.loop(ctx, c.outer, CX, CY);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = hatch;
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.2;
    this.loop(ctx, c.real, CX, CY);
    ctx.fill();
    ctx.stroke();
    if (c.bore && c.bore.length >= 3) {
      ctx.fillStyle = 'rgba(248,249,250,0.95)';
      ctx.strokeStyle = COLORS.red;
      this.loop(ctx, c.bore, CX, CY);
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(cx) - 5, Y(cy));
    ctx.lineTo(X(cx) + 5, Y(cy));
    ctx.moveTo(X(cx), Y(cy) - 5);
    ctx.lineTo(X(cx), Y(cy) + 5);
    ctx.stroke();

    // Guide du suiveur (fixé au bord du châssis), tige, tête du suiveur, stylo.
    const rw = Math.max(0.035 * m.rOut, 1.5 * px);
    const contact = cy + c.R0 + m.off + s;
    const guideY = cy + m.rOut + m.pad;
    const g = 0.1 * m.rOut;
    ctx.fillStyle = COLORS.border;
    ctx.fillRect(X(cx - 2.4 * rw), Y(guideY + g), k * 4.8 * rw, k * 2 * g);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = COLORS.text2;
    ctx.lineWidth = 1;
    ctx.fillRect(X(cx - rw), Y(penY), k * 2 * rw, k * (penY - contact));
    ctx.strokeRect(X(cx - rw), Y(penY), k * 2 * rw, k * (penY - contact));
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.4;
    if (c.follower === 'roller') {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(X(cx), Y(contact), k * c.rg, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    } else if (c.follower === 'flat') {
      const tb = Math.max(0.05 * m.rOut, 2 * px);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(X(cx - c.flatHalf), Y(contact + tb), k * 2 * c.flatHalf, k * tb);
      ctx.strokeRect(X(cx - c.flatHalf), Y(contact + tb), k * 2 * c.flatHalf, k * tb);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(X(cx), Y(contact));
      ctx.lineTo(X(cx - 1.6 * rw), Y(contact + 4 * rw));
      ctx.lineTo(X(cx + 1.6 * rw), Y(contact + 4 * rw));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    const penR = Math.max(3.2 * rw * k, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(X(penX), Y(penY), penR, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.beginPath();
    ctx.arc(X(penX), Y(penY), 2.5, 0, 2 * Math.PI);
    ctx.fill();

    // Légendes : sens d'avance, échelle.
    ctx.font = FONT_SANS;
    ctx.fillStyle = COLORS.text2;
    ctx.textAlign = 'left';
    ctx.fillText('Vue de dessus · avance →', 10, 18);
    // Barre d'échelle 1-2-5, ronde dans l'unité du projet.
    const u = perMm();
    const target = (110 / k) * u;
    const p10 = Math.pow(10, Math.floor(Math.log10(target)));
    const nice = ([5, 2, 1].map((f) => f * p10).find((v) => v <= target) ?? p10) / u;
    const bx = 12;
    const by = H - 14;
    ctx.strokeStyle = COLORS.text2;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(bx, by - 4);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + nice * k, by);
    ctx.lineTo(bx + nice * k, by - 4);
    ctx.stroke();
    ctx.fillText(formatLength(nice, nice), bx + nice * k + 6, by + 1);
  }

  /** Cadrage : la feuille, le dessin et la machine au départ comme à l'arrivée. */
  private fit(sc: MachineScene): void {
    const m = layout(sc);
    const back = m.rOut + 2 * m.pad + m.Dw;
    const yLow = m.yc - (m.rOut + m.pad + m.wt);
    this.box = {
      x0: Math.min(0, sc.x0 - back),
      x1: Math.max(sc.w, sc.x0 + sc.length + m.rOut + m.pad),
      y0: Math.min(0, yLow),
      y1: Math.max(sc.h, sc.y0 + sc.sMax + 0.1 * m.rOut),
    };
    this.fitFor = sc;
  }

  private polyline(ctx: CanvasRenderingContext2D, pts: readonly Pt[], count: number, X: (x: number) => number, Y: (y: number) => number): void {
    ctx.beginPath();
    for (let i = 0; i < count && i < pts.length; i++) {
      if (i === 0) ctx.moveTo(X(pts[i].x), Y(pts[i].y));
      else ctx.lineTo(X(pts[i].x), Y(pts[i].y));
    }
  }

  private loop(ctx: CanvasRenderingContext2D, pts: readonly Pt[], X: (q: Pt) => number, Y: (q: Pt) => number): void {
    ctx.beginPath();
    pts.forEach((q, i) => (i === 0 ? ctx.moveTo(X(q), Y(q)) : ctx.lineTo(X(q), Y(q))));
    ctx.closePath();
  }

  private hatchPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    if (this.hatch) return this.hatch;
    const c = document.createElement('canvas');
    c.width = 9;
    c.height = 9;
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#F2F6FC';
    g.fillRect(0, 0, 9, 9);
    g.strokeStyle = 'rgba(51,102,204,0.35)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, 9);
    g.lineTo(9, 0);
    g.stroke();
    this.hatch = ctx.createPattern(c, 'repeat');
    return this.hatch;
  }
}
