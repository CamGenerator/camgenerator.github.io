/**
 * Aperçu de la came (Canvas 2D), dans l'éditeur et sur l'écran « Came » :
 * profil réel (pointe, galet ou plat), courbe primitive du galet en pointillés, cercle de base,
 * alésage (méplat, clavette), cercle Dmax, suiveur dans son guide à l'angle θ_f, point de contact.
 * - Éditeur : couleur par segment (la même que sur le graphe), la came suit la souris sur le graphe
 *   et revient doucement à 0° (option) ; un nouvel arc apparaît avec un balayage « radar ».
 * - Écran Came : profil bleu, zones d'alerte (α trop grand, contact perdu, Dmax dépassé),
 *   angle imposé par un curseur, zoom à la molette et déplacement à la souris.
 */

import { TWO_PI, radToDeg, wrapAngle } from '../core/angles';
import { boreOuterRadius, boreOutline, groovePlate, inZones, type Zone } from '../core/cam';
import { hasHole } from '../core/bore';
import { camGeometry, type CamGeometry } from '../core/camGeometry';
import { formatLength, formatNumber, niceStep } from '../core/format';
import { camRotation, thetaAtDirection, type ProfileVertex } from '../core/profile';
import { edgeIndexAt, evaluateSketch, isAuto, isComplete, sRangeOf } from '../core/sketch';
import { COLORS, FONT_MONO, FONT_SANS, HiDpiCanvas, edgeColor } from './canvas';
import type { Store } from './store';
import { perMm } from './units';

const RETURN_MS = 450;
const ORANGE = '#B45309';

function easeOutCubic(u: number): number {
  return 1 - Math.pow(1 - u, 3);
}

type Proj = (x: number, y: number) => number;

/** Fond de la rainure (came à rainure, V6b) : gris clair, plus bas que le dessus hachuré. */
const GROOVE_FLOOR = '#E3E6EA';

export interface CamViewOptions {
  /** Couleur par segment (éditeur) ; sinon profil bleu et zones d'alerte (écran Came) */
  segmentColors: boolean;
  /** Molette : zoom ; glisser : déplacer ; double-clic : recadrer */
  zoomable: boolean;
  /** Angle de came imposé (rad) ; sinon la came suit la souris sur le graphe */
  angle?: () => number;
  /** θ de la loi sous la souris sur la came (surbrillance) */
  onCamHover?: (theta: number | null) => void;
  /** Affiche θ, s et α en haut à gauche (vrai par défaut) */
  readout?: boolean;
}

export class CamView {
  private hc: HiDpiCanvas;
  /** Angle de came affiché (rad) */
  private angle = 0;
  private returning: { from: number; to: number; start: number } | null = null;
  private wasHovering = false;
  private hatch: CanvasPattern | null = null;
  /** Géométrie du dernier dessin (pour le survol et le zoom) */
  private geom = { cx: 0, cy: 0, scale: 1, rMax: 1, rot: 0 };
  /** Zoom et déplacement de la vue (écran Came) */
  private view = { zoom: 1, panX: 0, panY: 0 };
  private drag: { x: number; y: number } | null = null;
  private cleanup: (() => void)[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    private store: Store,
    private requestRender: () => void,
    private opts: CamViewOptions,
  ) {
    this.hc = new HiDpiCanvas(canvas, requestRender);
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      f: (e: HTMLElementEventMap[K]) => void,
      o?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, f as EventListener, o);
      this.cleanup.push(() => canvas.removeEventListener(type, f as EventListener));
    };
    on('pointermove', (e) => this.onMove(e));
    on('pointerleave', () => this.opts.onCamHover?.(null));
    if (opts.zoomable) {
      on('wheel', (e) => this.onWheel(e), { passive: false });
      on('pointerdown', (e) => {
        if (e.button !== 0) return;
        const p = this.hc.local(e);
        this.drag = { x: p.x, y: p.y };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
      });
      const end = () => {
        this.drag = null;
        canvas.style.cursor = '';
      };
      on('pointerup', end);
      on('pointercancel', end);
      on('dblclick', () => this.resetView());
    }
  }

  dispose(): void {
    this.cleanup.forEach((f) => f());
    this.hc.dispose();
  }

  /** Revient au cadrage automatique. */
  resetView(): void {
    this.view = { zoom: 1, panX: 0, panY: 0 };
    this.requestRender();
  }

  private settings() {
    const st = this.store.state;
    return { R0: this.store.R0, thetaF: st.thetaF, sigma: st.sigma };
  }

  private onMove(e: PointerEvent): void {
    const { x, y } = this.hc.local(e);
    if (this.drag) {
      this.view.panX += x - this.drag.x;
      this.view.panY += y - this.drag.y;
      this.drag = { x, y };
      this.requestRender();
      return;
    }
    if (!this.opts.onCamHover) return;
    const g = this.geom;
    const mx = (x - g.cx) / g.scale;
    const my = (g.cy - y) / g.scale;
    if (this.store.state.sketch.nodes.length >= 1 && Math.hypot(mx, my) <= g.rMax * 1.15) {
      this.opts.onCamHover(thetaAtDirection(mx, my, this.settings(), g.rot));
    } else {
      this.opts.onCamHover(null);
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const { x, y } = this.hc.local(e);
    const zoom = Math.max(0.01, Math.min(1000, this.view.zoom * Math.exp(-e.deltaY * 0.0015)));
    const f = zoom / this.view.zoom;
    // Le point sous la souris reste en place.
    this.view.panX += (x - this.geom.cx) * (1 - f);
    this.view.panY += (y - this.geom.cy) * (1 - f);
    this.view.zoom = zoom;
    this.requestRender();
  }

  /** Met à jour l'angle affiché. Renvoie vrai si une animation est en cours. */
  private updateAngle(now: number): boolean {
    if (this.opts.angle) {
      this.angle = this.opts.angle();
      return false;
    }
    const st = this.store.state;
    if (st.hoverTheta !== null) {
      this.angle = st.hoverTheta;
      this.returning = null;
      this.wasHovering = true;
      return false;
    }
    if (this.wasHovering) {
      this.wasHovering = false;
      // La came revient toujours à 0° quand la souris quitte le graphe.
      if (this.angle !== 0) {
        this.returning = { from: this.angle, to: this.angle > Math.PI ? TWO_PI : 0, start: now };
      }
    }
    if (this.returning) {
      const u = Math.min(1, (now - this.returning.start) / RETURN_MS);
      const { from, to } = this.returning;
      this.angle = from + (to - from) * easeOutCubic(u);
      if (u >= 1) {
        this.angle = wrapAngle(to);
        this.returning = null;
        return false;
      }
      return true;
    }
    return false;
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

  /**
   * Cadrage : la came (disque de rayon rView) et le suiveur (de l'axe jusqu'à aTop, plus tige et
   * guide en pixels) tiennent dans le canvas. Renvoie l'échelle (px/mm) et la position de l'axe.
   */
  private fit(W: number, H: number, rView: number, aTop: number, halfWidth: number, thetaF: number) {
    const ux = Math.cos(thetaF);
    const uy = Math.sin(thetaF);
    const P = 66;
    const TOP = 48;
    const BOTTOM = 30;
    const SIDE = 16;
    const availW = Math.max(40, W - 2 * SIDE);
    const availH = Math.max(40, H - TOP - BOTTOM);
    const ext = (sc: number) => {
      const rv = rView * sc;
      const F = aTop * sc + P;
      const hw = Math.max(16, halfWidth * sc);
      const hx = Math.abs(uy) * hw;
      const hy = Math.abs(ux) * hw;
      return {
        xMin: Math.min(-rv, ux * F - hx),
        xMax: Math.max(rv, ux * F + hx),
        yMin: Math.min(-rv, uy * F - hy),
        yMax: Math.max(rv, uy * F + hy),
      };
    };
    const fits = (sc: number) => {
      const e = ext(sc);
      return e.xMax - e.xMin <= availW && e.yMax - e.yMin <= availH;
    };
    let lo = 0;
    let hi = Math.max(availW, availH) / Math.max(rView, 1e-300);
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    const scale = Math.max(1e-12, lo);
    const e = ext(scale);
    const cx = SIDE + (availW - (e.xMax - e.xMin)) / 2 - e.xMin;
    const cy = TOP + (availH - (e.yMax - e.yMin)) / 2 + e.yMax;
    return { scale, cx, cy };
  }

  /** Dessine. Renvoie vrai s'il faut redessiner à l'image suivante (animation). */
  draw(now: number): boolean {
    let animating = this.updateAngle(now);
    const ctx = this.hc.begin();
    const W = this.hc.width;
    const H = this.hc.height;
    const st = this.store.state;
    const sk = st.sketch;
    const n = sk.nodes.length;
    const cfg = this.store.camConfig();
    const settings = this.settings();
    const R0 = cfg.R0;
    const follower = cfg.follower;
    const rg = follower === 'roller' ? cfg.rg : 0;
    const complete = isComplete(sk);
    const colored = this.opts.segmentColors;

    // Loi affichée : pendant un balayage, l'ancienne loi devant la tête, la nouvelle derrière.
    let law = (t: number) => evaluateSketch(sk, t);
    let sweepHead: number | null = null;
    const sw = this.opts.angle ? null : st.sweep;
    let geo: CamGeometry;
    if (sw && now - sw.start < sw.duration) {
      animating = true;
      const u = Math.max(0, (now - sw.start) / sw.duration);
      const head = sw.from + (sw.to - sw.from) * u;
      sweepHead = head;
      const total = sw.to - sw.from;
      law = (t: number) => {
        const d = wrapAngle(t - sw.from);
        if (d <= total && d > head - sw.from) return evaluateSketch(sw.old, t);
        return evaluateSketch(sk, t);
      };
      const mixed = law;
      geo = camGeometry(
        {
          law: (t) => {
            const v = mixed(t);
            return Number.isFinite(v) ? v : 0;
          },
          thetas: [...sk.nodes, ...sw.old.nodes].map((p) => p.theta),
        },
        cfg,
      );
    } else {
      geo = this.store.camGeometry();
    }
    const sOr0 = (t: number) => {
      const v = law(t);
      return Number.isFinite(v) ? v : 0;
    };

    // Mise à l'échelle : came, alésage, Dmax et suiveur.
    const range = sRangeOf(sk);
    const sMax = range ? range.max : 0;
    const rCam = Math.max(R0, R0 + sMax, 1e-12);
    // Came à rainure : plateau rond autour de la paroi extérieure.
    const gp = groovePlate(cfg, sMax);
    const plateR = gp ? gp.plateR : 0;
    const rView = Math.max(rCam, cfg.Dmax / 2, boreOuterRadius(cfg.bore), plateR);
    const analysis = n > 0 ? this.store.camAnalysis() : null;
    const plateW = follower === 'flat' ? Math.max(analysis?.plate?.width ?? 0, 0.4 * Math.max(R0, 1e-12)) : 0;
    const aTop = Math.max(rCam + (follower === 'roller' ? 2 * rg : 0), plateR);
    const halfWidth = follower === 'roller' ? rg : plateW / 2;
    const fit = this.fit(W, H, rView, aTop, halfWidth, cfg.thetaF);
    const scale = fit.scale * this.view.zoom;
    const cx = fit.cx + this.view.panX;
    const cy = fit.cy + this.view.panY;
    const rot = camRotation(this.angle, settings);
    this.geom = { cx, cy, scale, rMax: rView, rot };
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    // Points liés à la came, qui tourne.
    const X: Proj = (x, y) => cx + (x * cosR - y * sinR) * scale;
    const Y: Proj = (x, y) => cy - (x * sinR + y * cosR) * scale;

    // Axes fixes.
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const axLen = rView * scale * 1.12;
    ctx.moveTo(cx - axLen, cy);
    ctx.lineTo(cx + axLen, cy);
    ctx.moveTo(cx, cy + axLen);
    ctx.lineTo(cx, cy - axLen);
    ctx.stroke();

    const real = geo.real;
    const showReal = geo.valid && real.length > 2 && (n > 0 || sweepHead !== null);

    const outerWall = gp && geo.valid && geo.outer && geo.outer.length > 2 ? geo.outer : null;
    const plateCircle = () => {
      ctx.beginPath();
      ctx.arc(cx, cy, plateR * scale, 0, TWO_PI);
    };
    // Remplissage hachuré quand la came est complète (à rainure : plateau, fond de rainure gris, noyau).
    if (showReal && complete && sweepHead === null) {
      if (outerWall) {
        plateCircle();
        ctx.fillStyle = this.hatchPattern(ctx) ?? COLORS.blueLight;
        ctx.fill();
        this.pathOf(ctx, outerWall, X, Y);
        ctx.fillStyle = GROOVE_FLOOR;
        ctx.fill();
      }
      this.pathOf(ctx, real, X, Y);
      ctx.fillStyle = this.hatchPattern(ctx) ?? COLORS.blueLight;
      ctx.fill();
      // Partie qui dépasse Dmax : teintée de rouge.
      if (cfg.Dmax > 0 && analysis?.dmax?.exceeded) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.arc(cx, cy, (cfg.Dmax / 2) * scale, 0, TWO_PI, true);
        ctx.clip('evenodd');
        if (outerWall) plateCircle();
        else this.pathOf(ctx, real, X, Y);
        ctx.fillStyle = 'rgba(215,51,51,0.32)';
        ctx.fill();
        ctx.restore();
      }
    }
    // Bord du plateau et paroi extérieure de la rainure.
    if (outerWall && (n > 0 || sweepHead !== null)) {
      plateCircle();
      ctx.strokeStyle = COLORS.text;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.strokeStyle = colored ? COLORS.text2 : COLORS.blue;
      ctx.lineWidth = colored ? 1.6 : 2.2;
      this.pathOf(ctx, outerWall, X, Y);
      ctx.stroke();
      const lostOut = geo.lostOuter ?? [];
      if (!colored && lostOut.length) this.strokeRuns(ctx, outerWall, X, Y, (t) => inZones(t, lostOut, 1e-9), ORANGE, 4.5, [7, 4]);
    }

    // Cercle de base R0 (pointillés gris).
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0, R0) * scale, 0, TWO_PI);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cercle Dmax (rouge fin).
    if (cfg.Dmax > 0) {
      const rd = (cfg.Dmax / 2) * scale;
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rd, 0, TWO_PI);
      ctx.stroke();
      ctx.fillStyle = COLORS.red;
      ctx.font = FONT_MONO;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText('Dmax', cx + Math.SQRT1_2 * rd + 4, cy + Math.SQRT1_2 * rd + 14);
    }

    // Courbe primitive du galet (pointillés).
    if (follower === 'roller' && geo.pitch.length > 2 && (n > 0 || sweepHead !== null)) {
      ctx.strokeStyle = 'rgba(51,102,204,0.6)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      this.pathOf(ctx, geo.pitch, X, Y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (showReal) {
      const defined = (t: number) => Number.isFinite(law(t));
      const edgeOf = (t: number) => (n > 0 ? edgeIndexAt(sk, t) : -1);
      // Partie non définie : cercle de base en pointillés gris.
      this.strokeRuns(ctx, real, X, Y, (t) => !defined(t), '#B5BAC0', 1.8, [3, 5]);
      if (colored) {
        // Fermeture automatique : tirets gris ; segments : même couleur que sur le graphe.
        this.strokeRuns(ctx, real, X, Y, (t) => defined(t) && n > 0 && isAuto(sk, edgeOf(t)), COLORS.text2, 2, [6, 5]);
        for (let i = 0; i < n; i++) {
          if (isAuto(sk, i)) continue;
          this.strokeRuns(ctx, real, X, Y, (t) => defined(t) && edgeOf(t) === i, edgeColor(i), 2.4, []);
        }
        const hlTheta = st.hoverTheta ?? st.camHoverTheta;
        const hl = hlTheta !== null ? edgeOf(hlTheta) : st.selection?.kind === 'edge' ? st.selection.index : -1;
        if (hl >= 0) {
          this.strokeRuns(ctx, real, X, Y, (t) => defined(t) && edgeOf(t) === hl, isAuto(sk, hl) ? COLORS.text2 : edgeColor(hl), 5, []);
        }
      } else {
        this.strokeRuns(ctx, real, X, Y, (t) => defined(t), COLORS.blue, 2.2, []);
        if (analysis && sweepHead === null) {
          const alphaZ: Zone[] = analysis.alphaZones;
          if (alphaZ.length) this.strokeRuns(ctx, real, X, Y, (t) => defined(t) && inZones(t, alphaZ), COLORS.red, 4.5, []);
          if (geo.lost.length) this.strokeRuns(ctx, real, X, Y, (t) => inZones(t, geo.lost, 1e-9), ORANGE, 4.5, [7, 4]);
        }
      }
      // Balayage radar.
      if (sweepHead !== null) {
        const psi = settings.thetaF - settings.sigma * sweepHead;
        const hx = Math.cos(psi) * rCam * 1.08;
        const hy = Math.sin(psi) * rCam * 1.08;
        ctx.strokeStyle = 'rgba(51,102,204,0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(X(hx, hy), Y(hx, hy));
        ctx.stroke();
      }
      // Repère du 0° de la loi, qui tourne avec la came.
      const s0 = sOr0(0);
      const p0x = Math.cos(settings.thetaF) * (R0 + s0);
      const p0y = Math.sin(settings.thetaF) * (R0 + s0);
      ctx.strokeStyle = COLORS.border;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(X(p0x, p0y), Y(p0x, p0y));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = COLORS.text2;
      ctx.font = FONT_MONO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lr = Math.max(R0 + s0, 0) * 0.6 + boreOuterRadius(cfg.bore) * 0.4;
      const lx = Math.cos(settings.thetaF) * lr;
      const ly = Math.sin(settings.thetaF) * lr;
      ctx.fillText('0°', X(lx, ly) + 10, Y(lx, ly));
    } else if (!geo.valid && n > 0) {
      // Profil impossible : la courbe primitive passe par l'axe.
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      this.pathOf(ctx, geo.pitch, X, Y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Alésage (méplat, clavette, côté du polygone tournés vers le repère 0°).
    if (hasHole(cfg.bore)) {
      const outline = boreOutline(cfg.bore, cfg.thetaF);
      ctx.beginPath();
      outline.forEach((p, i) => (i === 0 ? ctx.moveTo(X(p.x, p.y), Y(p.x, p.y)) : ctx.lineTo(X(p.x, p.y), Y(p.x, p.y))));
      ctx.closePath();
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = COLORS.text;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Axe de rotation.
    ctx.strokeStyle = COLORS.text;
    if (hasHole(cfg.bore)) {
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy);
      ctx.lineTo(cx + 5, cy);
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx, cy + 5);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    }

    // Suiveur dans son guide, le long de l'axe θ_f.
    const sRaw = n > 0 ? evaluateSketch(sk, this.angle) : NaN;
    const sNow = Number.isFinite(sRaw) ? sRaw : 0;
    const dlt = 1e-4;
    let slope = (sOr0(this.angle + dlt) - sOr0(this.angle - dlt)) / (2 * dlt);
    if (!Number.isFinite(slope) || Math.abs(slope) > 100 * Math.max(rView, 1e-12)) slope = 0;
    this.drawFollower(ctx, cx, cy, scale, cfg.thetaF, cfg.sigma, follower, R0, rg, sNow, slope, aTop, plateW);

    // Textes : angle courant, état, échelle, sens.
    const scaleMm = Math.max(rView, 1e-9);
    ctx.font = FONT_MONO;
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const readout = this.opts.readout !== false;
    if (readout) {
      ctx.fillText(`θ = ${formatNumber(radToDeg(wrapAngle(this.angle)), 1)}°`, 10, 10);
      ctx.fillStyle = COLORS.text2;
      ctx.fillText(Number.isFinite(sRaw) ? `s = ${formatLength(sNow, scaleMm)}` : 's non défini', 10, 26);
    }
    if (readout && !colored && analysis && Number.isFinite(sRaw) && follower !== 'flat') {
      const len = analysis.alpha.length;
      const a = analysis.alpha[Math.round((wrapAngle(this.angle) / TWO_PI) * len) % len];
      if (Number.isFinite(a)) {
        ctx.fillStyle = Math.abs(a) > cfg.alphaMax ? COLORS.red : COLORS.text2;
        ctx.fillText(`α = ${formatNumber(radToDeg(a), 1)}°`, 10, 42);
      }
    }
    ctx.textAlign = 'right';
    if (!geo.valid && n > 0) {
      ctx.font = 'bold 13px Arial, Helvetica, sans-serif';
      ctx.fillStyle = COLORS.red;
      ctx.fillText('Profil impossible : R0 + s ≤ 0', W - 10, 10);
    } else if (complete) {
      ctx.font = 'bold 13px Arial, Helvetica, sans-serif';
      ctx.fillStyle = COLORS.green;
      ctx.fillText('✓ Came complète', W - 10, 10);
    } else {
      ctx.font = FONT_SANS;
      ctx.fillStyle = COLORS.text2;
      ctx.fillText(n === 0 ? 'Aucun segment' : 'Came incomplète', W - 10, 10);
    }

    // Barre d'échelle 1-2-5 (ronde dans l'unité du projet).
    const barMm = niceStep((90 / scale) * perMm(), 1) / perMm();
    const barPx = barMm * scale;
    const by = H - 14;
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(12, by - 4);
    ctx.lineTo(12, by);
    ctx.lineTo(12 + barPx, by);
    ctx.lineTo(12 + barPx, by - 4);
    ctx.stroke();
    ctx.font = FONT_MONO;
    ctx.fillStyle = COLORS.text2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(formatLength(barMm, scaleMm), 18 + barPx, by + 2);

    // Sens de rotation.
    const sx = W - 64;
    const sy = H - 18;
    const cw = st.sigma === -1;
    ctx.strokeStyle = COLORS.text2;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx, sy, 9, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    const endA = cw ? Math.PI * 1.9 : Math.PI * 1.1;
    const ex = sx + 9 * Math.cos(endA);
    const ey = sy + 9 * Math.sin(endA);
    const dir = cw ? 1 : -1;
    ctx.fillStyle = COLORS.text2;
    ctx.beginPath();
    ctx.moveTo(ex + 4 * dir, ey + 1);
    ctx.lineTo(ex - 3 * dir, ey - 4);
    ctx.lineTo(ex - 2 * dir, ey + 5);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cw ? 'horaire' : 'trigo', sx + 14, sy);

    if (n === 0 && sweepHead === null) {
      ctx.fillStyle = COLORS.text2;
      ctx.font = FONT_SANS;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('Tracez la loi : la came se construit ici.', W / 2, H - 48);
    }

    return animating;
  }

  /**
   * Suiveur (pointe, galet ou plat), sa tige et son guide, dessinés dans un repère où l'axe
   * du suiveur pointe vers le haut, puis tournés vers θ_f. Point de contact en bleu.
   */
  private drawFollower(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
    thetaF: number,
    sigma: 1 | -1,
    kind: 'knife' | 'roller' | 'flat',
    R0: number,
    rg: number,
    s: number,
    slope: number,
    aTop: number,
    plateW: number,
  ): void {
    const aGuide = aTop * scale + 16;
    const rodTop = aGuide + 22 + 16;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 2 - thetaF);
    // Guide.
    ctx.fillStyle = '#C8CCD1';
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.fillRect(-15, -(aGuide + 22), 30, 22);
    ctx.strokeRect(-15 + 0.5, -(aGuide + 22) + 0.5, 29, 21);
    ctx.fillStyle = COLORS.red;
    let contact = { x: 0, y: 0 };
    if (kind === 'knife') {
      const tip = (R0 + s) * scale;
      ctx.beginPath();
      ctx.moveTo(0, -tip);
      ctx.lineTo(-5, -tip - 10);
      ctx.lineTo(-4, -tip - 10);
      ctx.lineTo(-4, -rodTop);
      ctx.lineTo(4, -rodTop);
      ctx.lineTo(4, -tip - 10);
      ctx.lineTo(5, -tip - 10);
      ctx.closePath();
      ctx.fill();
      contact = { x: 0, y: -tip };
    } else if (kind === 'roller') {
      const r = R0 + rg + s;
      const c = r * scale;
      const rad = Math.max(2.5, rg * scale);
      ctx.fillRect(-4, -rodTop, 8, Math.max(0, rodTop - c));
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -c, rad, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLORS.red;
      ctx.beginPath();
      ctx.arc(0, -c, Math.min(3, rad * 0.35), 0, TWO_PI);
      ctx.fill();
      // Contact : Q = P − r_g·n, la normale n est inclinée de l'angle de pression.
      const L = Math.hypot(r, slope) || 1;
      contact = { x: (rg * sigma * slope * scale) / L, y: -(r - (rg * r) / L) * scale };
    } else {
      const face = (R0 + s) * scale;
      const w = Math.max(12, plateW * scale);
      ctx.fillRect(-4, -rodTop, 8, Math.max(0, rodTop - face - 6));
      ctx.fillRect(-w / 2, -face - 6, w, 6);
      // Contact décalé de e = −σ·s' le long de la face.
      contact = { x: sigma * slope * scale, y: -face };
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = COLORS.blue;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(contact.x, contact.y, 4.5, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // Étiquette du guide (texte droit).
    const ux = Math.cos(thetaF);
    const uy = Math.sin(thetaF);
    const gx = cx + ux * (aGuide + 11);
    const gy = cy - uy * (aGuide + 11);
    ctx.fillStyle = COLORS.text2;
    ctx.font = FONT_MONO;
    ctx.textBaseline = 'middle';
    if (Math.abs(ux) < 0.5) {
      ctx.textAlign = 'left';
      ctx.fillText('guide', gx + 22, gy);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText('guide', gx, gy - 22);
    }
  }

  /** Chemin fermé d'une polyligne de la came (tournée). */
  private pathOf(ctx: CanvasRenderingContext2D, poly: ProfileVertex[], X: Proj, Y: Proj): void {
    ctx.beginPath();
    poly.forEach((v, i) => (i === 0 ? ctx.moveTo(X(v.x, v.y), Y(v.x, v.y)) : ctx.lineTo(X(v.x, v.y), Y(v.x, v.y))));
    ctx.closePath();
  }

  /** Trace les tronçons de la polyligne (fermée) dont le milieu (en θ) vérifie `keep`. */
  private strokeRuns(
    ctx: CanvasRenderingContext2D,
    poly: ProfileVertex[],
    X: Proj,
    Y: Proj,
    keep: (theta: number) => boolean,
    color: string,
    width: number,
    dash: number[],
  ): void {
    const m = poly.length;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    let open = false;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const a = poly[i].theta;
      // Écart le plus court entre les deux θ (la polyligne peut passer par 0°).
      let d = poly[j].theta - a;
      d -= TWO_PI * Math.round(d / TWO_PI);
      if (keep(wrapAngle(a + d / 2))) {
        if (!open) ctx.moveTo(X(poly[i].x, poly[i].y), Y(poly[i].x, poly[i].y));
        ctx.lineTo(X(poly[j].x, poly[j].y), Y(poly[j].x, poly[j].y));
        open = true;
      } else {
        open = false;
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
