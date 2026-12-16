/**
 * Oscilloscope (V4) : s, v, a, j en fonction de θ (ou du temps), tracés jusqu'à l'angle courant.
 * Chaque courbe a sa propre échelle : s sur l'axe de gauche, v, a, j symétriques autour d'une
 * ligne zéro au milieu. Les chocs sont marqués : triangle rouge sur l'axe et flèche (valeur infinie)
 * sur la courbe concernée. Cliquer ou glisser sur le tracé règle l'angle.
 */

import { TWO_PI, radToDeg } from '../core/angles';
import { decimalsForStep, formatNumber, formatRate, niceAngleStep, niceStep, ticks } from '../core/format';
import type { Shock } from '../core/kinematics';
import { sRangeOf } from '../core/sketch';
import { COLORS, FONT_MONO, FONT_SANS, HiDpiCanvas } from './canvas';
import type { Store } from './store';
import { perMm, unitSymbol } from './units';

export type CurveKey = 'v' | 'a' | 'j';

/** Couleurs et tirets des courbes (maquette 4) ; s en trait plein. */
export const CURVES = {
  s: { color: '#14866D', dash: [] as number[], width: 2.4 },
  v: { color: '#AC6600', dash: [6, 4], width: 1.8 },
  a: { color: '#3D6FD9', dash: [2, 3], width: 1.8 },
  j: { color: '#C2459F', dash: [8, 3, 2, 3], width: 1.6 },
} as const;

/** Unité affichée de chaque dérivée (mm/s, mm/s², mm/s³ convertis par formatRate). */
export const CURVE_SUFFIX: Record<CurveKey, string> = { v: '/s', a: '/s²', j: '/s³' };

const PAD = { left: 64, right: 14, top: 16, bottom: 30 };

/** Ce qui est infini à un choc, et donc quelle courbe porte la flèche. */
const SHOCK_CURVE: Record<Shock['kind'], CurveKey> = { jump: 'v', velocity: 'a', accel: 'j' };

export class ScopeView {
  private hc: HiDpiCanvas;
  private scrubbing = false;
  private cleanup: (() => void)[] = [];
  private plot = { x0: 0, x1: 1, y0: 0, y1: 1 };

  constructor(
    canvas: HTMLCanvasElement,
    private store: Store,
    requestRender: () => void,
    private onScrub: (theta: number) => void,
  ) {
    this.hc = new HiDpiCanvas(canvas, requestRender);
    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void) => {
      canvas.addEventListener(type, f as EventListener);
      this.cleanup.push(() => canvas.removeEventListener(type, f as EventListener));
    };
    on('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.scrubbing = true;
      canvas.setPointerCapture(e.pointerId);
      this.scrub(e);
    });
    on('pointermove', (e) => {
      if (this.scrubbing) this.scrub(e);
    });
    const end = () => (this.scrubbing = false);
    on('pointerup', end);
    on('pointercancel', end);
  }

  dispose(): void {
    this.cleanup.forEach((f) => f());
    this.hc.dispose();
  }

  private scrub(e: PointerEvent): void {
    const { x } = this.hc.local(e);
    const u = (x - this.plot.x0) / Math.max(1, this.plot.x1 - this.plot.x0);
    this.onScrub(Math.min(Math.max(u, 0), 0.99999) * TWO_PI);
  }

  /**
   * Dessine le tracé de 0 à `theta` (rad) ; `ghost` : courbe complète en clair derrière
   * (persistance des tours précédents, ou avant la première lecture).
   */
  draw(theta: number, ghost: boolean): void {
    const ctx = this.hc.begin();
    const W = this.hc.width;
    const H = this.hc.height;
    const st = this.store.state;
    const sc = st.scope;
    const kin = this.store.kinematics();
    const law = this.store.lawAnalysis();
    const n = kin.s.length;
    const x0 = PAD.left;
    const x1 = W - PAD.right;
    const y0 = PAD.top;
    const y1 = H - PAD.bottom;
    this.plot = { x0, x1, y0, y1 };
    if (x1 - x0 < 20 || y1 - y0 < 20) return;
    const X = (t: number) => x0 + (t / TWO_PI) * (x1 - x0);

    // Échelles : s sur sa plage, dérivées symétriques autour du milieu.
    const range = sRangeOf(st.sketch, law.samples);
    const sMin = range ? range.min : 0;
    const sMax = range ? range.max : 0;
    const span = Math.max(sMax - sMin, Math.abs(sMax), Math.abs(sMin), 1e-9) * (sMax > sMin ? 1 : 0.5);
    const sLo = sMax > sMin ? sMin - 0.08 * span : sMin - span;
    const sHi = sMax > sMin ? sMax + 0.08 * span : sMax + span;
    const Ys = (s: number) => y1 - ((s - sLo) / (sHi - sLo)) * (y1 - y0);
    const amp: Record<CurveKey, number> = {
      v: Math.abs(kin.maxV.value),
      a: Math.abs(kin.maxA.value),
      j: Math.abs(kin.maxJ.value),
    };
    const yMid = (y0 + y1) / 2;
    const Yd = (k: CurveKey) => {
      const m = amp[k] > 0 ? amp[k] * 1.1 : 1;
      return (x: number) => yMid - (x / m) * ((y1 - y0) / 2);
    };
    const derivOn = sc.v || sc.a || sc.j;

    // Grille et graduations.
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.grid;
    ctx.font = FONT_MONO;
    ctx.fillStyle = COLORS.text2;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    if (sc.axis === 'theta') {
      const step = niceAngleStep(360, 12);
      for (const d of ticks(0, 360, step)) {
        const x = X((d / 360) * TWO_PI);
        line(ctx, x, y0, x, y1);
        ctx.fillText(`${formatNumber(d, 0)}°`, x, y1 + 8);
      }
    } else {
      const T = kin.period;
      const ms = T < 1;
      const unit = ms ? 1000 : 1;
      const step = niceStep(T * unit, 8);
      const dec = decimalsForStep(step);
      for (const t of ticks(0, T * unit, step)) {
        const x = X((t / unit / T) * TWO_PI);
        line(ctx, x, y0, x, y1);
        ctx.fillText(`${formatNumber(t, dec)} ${ms ? 'ms' : 's'}`, x, y1 + 8);
      }
    }
    // Axe de gauche : s si affiché, sinon la première dérivée affichée.
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    if (sc.s || !derivOn) {
      // Graduations rondes dans l'unité du projet (s reste en mm).
      const u = perMm();
      const step = niceStep((sHi - sLo) * u, 6) / u;
      const dec = decimalsForStep(step * u);
      for (const v of ticks(sLo, sHi, step)) {
        const y = Ys(v);
        line(ctx, x0, y, x1, y);
        ctx.fillText(formatNumber(v * u, dec), x0 - 8, y);
      }
      ctx.save();
      ctx.translate(14, (y0 + y1) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = CURVES.s.color;
      ctx.fillText(`s (${unitSymbol()})`, 0, 0);
      ctx.restore();
    } else {
      const k: CurveKey = sc.v ? 'v' : sc.a ? 'a' : 'j';
      const m = amp[k] > 0 ? amp[k] * 1.1 : 1;
      const Y = Yd(k);
      for (const f of [-1, -0.5, 0, 0.5, 1]) {
        const y = Y(f * m);
        line(ctx, x0, y, x1, y);
        ctx.fillText(formatRate(f * m, amp[k] || 1, CURVE_SUFFIX[k]).replace(/ .*/, ''), x0 - 8, y);
      }
      ctx.save();
      ctx.translate(14, (y0 + y1) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = CURVES[k].color;
      ctx.fillText(`${k} (${formatRate(m, amp[k] || 1, CURVE_SUFFIX[k]).replace(/^[^ ]* /, '')})`, 0, 0);
      ctx.restore();
    }
    ctx.strokeStyle = COLORS.border;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    if (derivOn) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = COLORS.gridStrong;
      line(ctx, x0, yMid, x1, yMid);
      ctx.restore();
    }

    if (n === 0 || !range) {
      ctx.font = FONT_SANS;
      ctx.fillStyle = COLORS.text2;
      ctx.textAlign = 'center';
      ctx.fillText('Aucune loi : tracez s(θ) à l’étape 1.', (x0 + x1) / 2, (y0 + y1) / 2 - 16);
      return;
    }

    // Courbes : fantôme complet en clair, puis trace jusqu'à θ.
    const series: { key: 's' | CurveKey; data: Float64Array; Y: (x: number) => number }[] = [];
    if (sc.j) series.push({ key: 'j', data: kin.j, Y: Yd('j') });
    if (sc.a) series.push({ key: 'a', data: kin.a, Y: Yd('a') });
    if (sc.v) series.push({ key: 'v', data: kin.v, Y: Yd('v') });
    if (sc.s) series.push({ key: 's', data: kin.s, Y: Ys });
    const kEnd = Math.min(n, Math.floor((theta / TWO_PI) * n + 1e-9));
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0 - 2, x1 - x0, y1 - y0 + 4);
    ctx.clip();
    for (const sr of series) {
      const c = CURVES[sr.key];
      ctx.setLineDash(c.dash);
      ctx.lineJoin = 'round';
      if (ghost) {
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = c.color;
        ctx.lineWidth = c.width;
        polyline(ctx, sr.data, 0, n, true, X, sr.Y);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = c.color;
      ctx.lineWidth = c.width;
      polyline(ctx, sr.data, 0, kEnd, false, X, sr.Y, theta);
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Chocs : triangle sur l'axe, flèche sur la courbe qui devient infinie.
    for (const sh of kin.shocks) {
      const x = X(sh.theta);
      const passed = ghost || sh.theta <= theta + 1e-9;
      ctx.fillStyle = passed ? COLORS.red : 'rgba(215, 51, 51, 0.35)';
      ctx.beginPath();
      ctx.moveTo(x, y1 - 1);
      ctx.lineTo(x - 5, y1 + 7);
      ctx.lineTo(x + 5, y1 + 7);
      ctx.closePath();
      ctx.fill();
      const k = SHOCK_CURVE[sh.kind];
      if (!passed || !sc[k]) continue;
      const up = sh.after > sh.before;
      // Un saut de s vers le bas donne une vitesse infinie négative, etc.
      drawArrow(ctx, x, yMid, up ? y0 + 4 : y1 - 4, CURVES[k].color);
    }

    // Curseur et points courants.
    const xc = X(theta);
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.2;
    line(ctx, xc, y0, xc, y1);
    for (const sr of series) {
      const v = sampleLinear(sr.data, theta);
      if (!Number.isFinite(v)) continue;
      ctx.fillStyle = CURVES[sr.key].color;
      ctx.beginPath();
      ctx.arc(xc, sr.Y(v), sr.key === 's' ? 4.5 : 3.5, 0, TWO_PI);
      ctx.fill();
    }
    ctx.font = FONT_MONO;
    ctx.fillStyle = COLORS.text;
    ctx.textBaseline = 'top';
    const label =
      sc.axis === 'theta'
        ? `θ = ${formatNumber(radToDeg(theta), 1)}°`
        : `t = ${formatTime((theta / TWO_PI) * kin.period, kin.period)}`;
    const wLabel = ctx.measureText(label).width;
    const right = xc + 8 + wLabel < x1 - 4;
    ctx.textAlign = right ? 'left' : 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(right ? xc + 5 : xc - wLabel - 11, y0 + 3, wLabel + 6, 16);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(label, right ? xc + 8 : xc - 8, y0 + 5);
  }
}

/** Durée dans le tour, unité selon la période. */
export function formatTime(t: number, period: number): string {
  if (!Number.isFinite(t)) return '—';
  if (period < 1) return `${formatNumber(t * 1000, period < 0.01 ? 3 : period < 0.1 ? 2 : 1)} ms`;
  return `${formatNumber(t, period < 10 ? 3 : 2)} s`;
}

function line(ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number): void {
  ctx.beginPath();
  ctx.moveTo(Math.round(ax) + 0.5, Math.round(ay) + 0.5);
  ctx.lineTo(Math.round(bx) + 0.5, Math.round(by) + 0.5);
  ctx.stroke();
}

/** Valeur interpolée (NaN si un voisin est NaN), comme sampleAt mais sans boucler au-delà de 2π. */
function sampleLinear(x: Float64Array, theta: number): number {
  const n = x.length;
  const u = (((theta / TWO_PI) % 1) + 1) % 1 * n;
  const k = Math.floor(u);
  const f = u - k;
  const p = x[k % n];
  const q = x[(k + 1) % n];
  return p + (q - p) * f;
}

/** Polyligne des échantillons [k0, k1[, coupée aux NaN ; `close` relie le dernier au premier (+2π). */
function polyline(
  ctx: CanvasRenderingContext2D,
  data: Float64Array,
  k0: number,
  k1: number,
  close: boolean,
  X: (t: number) => number,
  Y: (v: number) => number,
  tailTheta?: number,
): void {
  const n = data.length;
  const h = TWO_PI / n;
  ctx.beginPath();
  let pen = false;
  const pt = (t: number, v: number) => {
    if (!Number.isFinite(v)) {
      pen = false;
      return;
    }
    const x = X(t);
    const y = Y(v);
    if (pen) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    pen = true;
  };
  for (let k = k0; k < k1; k++) pt(k * h, data[k]);
  if (close) pt(TWO_PI, data[0]);
  else if (tailTheta !== undefined && k1 < n + 1) pt(tailTheta, sampleLinear(data, tailTheta));
  ctx.stroke();
}

function drawArrow(ctx: CanvasRenderingContext2D, x: number, from: number, to: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x, from);
  ctx.lineTo(x, to);
  ctx.stroke();
  const d = to < from ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(x, to);
  ctx.lineTo(x - 5, to + 9 * d);
  ctx.lineTo(x + 5, to + 9 * d);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
