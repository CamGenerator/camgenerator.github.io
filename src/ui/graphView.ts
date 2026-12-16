/**
 * Graphe s(θ) interactif (Canvas 2D) avec outils de type CAO.
 * - Repère θ (°) / s (mm), grille 1-2-5 adaptée au zoom, molette = zoom, glisser le fond = déplacer la vue.
 * - Outils : sélection, point, ligne, arc (3 clics), spline (Bézier), palier.
 * - Poignées : nœuds, poignées de spline, milieu d'arc ; accroche à la grille et aux extrémités (Alt : sans).
 * - Sauts (deux valeurs au même θ) : trait rouge pointillé vertical, la valeur « après » se tire verticalement.
 * - La souris pilote la came : l'abscisse θ sous la souris est envoyée à l'aperçu.
 */

import { TWO_PI, degToRad, radToDeg, wrapAngle } from '../core/angles';
import { decimalsForStep, formatLength, formatNumber, niceAngleStep, niceStep, ticks } from '../core/format';
import { MIN_THETA_GAP } from '../core/law';
import { axisFloor } from '../core/cam';
import { perMm, unitSymbol } from './units';
import {
  addPoint,
  arcMidpoint,
  bulgeThrough,
  defaultHandles,
  deleteEdge,
  edgeIndexAt,
  edgePath,
  evaluateSketch,
  insertEdge,
  isAuto,
  jumps,
  moveArcMid,
  moveHandle,
  moveNode,
  removeNode,
  setJump,
  setNodeC1,
  sRangeOf,
  splineControls,
  type Edge,
  type Sketch,
} from '../core/sketch';
import { COLORS, FONT_MONO, FONT_SANS, HiDpiCanvas, edgeColor } from './canvas';
import type { Selection, Store, Tool } from './store';

export interface GraphActions {
  /** Applique un croquis pendant un glissement (pas encore d'étape d'annulation) */
  live(sk: Sketch, selection?: Selection): void;
  /** Fin de glissement : crée une étape d'annulation si quelque chose a changé */
  endGesture(): void;
  /** Applique un croquis et crée une étape d'annulation ; `sweep` : intervalle (rad) à animer */
  commit(sk: Sketch, opts?: { selection?: Selection; sweep?: [number, number] }): void;
  select(sel: Selection): void;
  hover(theta: number | null): void;
}

interface View {
  /** θ visibles (degrés) */
  t0: number;
  t1: number;
  /** s visibles (mm) */
  s0: number;
  s1: number;
}

/** Point de tracé en cours : θ en rad, s en mm. */
interface DraftPt {
  t: number;
  s: number;
}

type Drag =
  | { kind: 'pan'; x: number; y: number; view: View; moved: boolean; click: boolean }
  | { kind: 'node'; index: number; offsetK: number }
  | { kind: 'handle'; edge: number; which: 1 | 2; offsetK: number }
  | { kind: 'arc'; edge: number; offsetK: number }
  | { kind: 'jump'; index: number };

type Hit =
  | { kind: 'jump'; index: number; k: number }
  | { kind: 'node'; index: number; k: number }
  | { kind: 'handle'; edge: number; which: 1 | 2; k: number }
  | { kind: 'arc'; edge: number; k: number }
  | { kind: 'edge'; index: number };

const HIT_RADIUS = 9;
const EDGE_HIT = 6;

export const TOOL_HINTS: Record<Tool, string> = {
  select: 'Glisser un nœud ou une poignée · clic sur un segment : le sélectionner · double-clic : ajouter un point · clic droit : supprimer',
  point: 'Clic : ajouter un point (relié par des lignes)',
  line: 'Clic : début, clic : fin (enchaîne) · Échap : terminer',
  arc: 'Clic : début, clic : fin, clic : point de passage · Échap : terminer',
  spline: 'Clic : début, clic : fin (enchaîne), puis tirer les poignées avec l’outil sélection · Échap : terminer',
  dwell: 'Clic : début, clic : fin (s constant) · Échap : terminer',
};

export class GraphView {
  private hc: HiDpiCanvas;
  private view: View = { t0: -6, t1: 366, s0: -5, s1: 100 };
  private drag: Drag | null = null;
  private mouse: { x: number; y: number; alt: boolean } | null = null;
  private hover: Hit | null = null;
  /** Tracé en cours (outils ligne, arc, spline, palier) */
  private draft: { start: DraftPt; end: DraftPt | null } | null = null;
  private lastSnap: 'node' | 'grid' | null = null;
  private cleanup: (() => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private store: Store,
    private actions: GraphActions,
    private requestRender: () => void,
    private onReadout: (text: string) => void,
  ) {
    this.hc = new HiDpiCanvas(canvas, requestRender);
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => canvas.removeEventListener(type, fn as EventListener, opts));
    };
    on('pointerdown', (e) => this.onDown(e));
    on('pointermove', (e) => this.onMove(e));
    on('pointerup', (e) => this.onUp(e));
    on('pointercancel', (e) => this.onUp(e));
    on('pointerleave', () => this.onLeave());
    on('dblclick', (e) => this.onDouble(e));
    on('contextmenu', (e) => this.onContext(e));
    on('wheel', (e) => this.onWheel(e), { passive: false });
  }

  dispose(): void {
    this.cleanup.forEach((f) => f());
    this.hc.dispose();
  }

  /** Annule le tracé en cours. Renvoie vrai s'il y en avait un. */
  cancelDraft(): boolean {
    const had = this.draft !== null;
    this.draft = null;
    this.requestRender();
    return had;
  }

  // ---------- Repère ----------

  private plot() {
    return { l: 58, r: this.hc.width - 14, t: 22, b: this.hc.height - 30 };
  }

  private toX(deg: number): number {
    const p = this.plot();
    return p.l + ((deg - this.view.t0) / (this.view.t1 - this.view.t0)) * (p.r - p.l);
  }

  private toY(s: number): number {
    const p = this.plot();
    return p.b - ((s - this.view.s0) / (this.view.s1 - this.view.s0)) * (p.b - p.t);
  }

  private fromX(x: number): number {
    const p = this.plot();
    return this.view.t0 + ((x - p.l) / (p.r - p.l)) * (this.view.t1 - this.view.t0);
  }

  private fromY(y: number): number {
    const p = this.plot();
    return this.view.s0 + ((p.b - y) / (p.b - p.t)) * (this.view.s1 - this.view.s0);
  }

  private inside(x: number, y: number): boolean {
    const p = this.plot();
    return x >= p.l && x <= p.r && y >= p.t && y <= p.b;
  }

  /** Pas des graduations principales (θ en °, s en mm) : « ronds » dans l'unité du projet. */
  private steps() {
    const p = this.plot();
    const v = this.view;
    const k = perMm();
    return {
      t: niceAngleStep(v.t1 - v.t0, Math.max(2, (p.r - p.l) / 40)),
      s: niceStep((v.s1 - v.s0) * k, Math.max(2, (p.b - p.t) / 46)) / k,
    };
  }

  /** Pas d'accroche à la grille fine (θ en °, s en mm) : « ronds » dans l'unité du projet. */
  snapSteps(): { t: number; s: number } {
    const p = this.plot();
    const v = this.view;
    const k = perMm();
    return {
      t: niceStep(v.t1 - v.t0, Math.max(2, (p.r - p.l) / 7)),
      s: niceStep((v.s1 - v.s0) * k, Math.max(2, (p.b - p.t) / 7)) / k,
    };
  }

  /** Aspect courant : mm par radian pour qu'un cercle (θ·k, s) soit rond à l'écran. */
  aspectK(): number {
    const p = this.plot();
    const pxPerRad = (p.r - p.l) / degToRad(this.view.t1 - this.view.t0);
    const pxPerMm = (p.b - p.t) / (this.view.s1 - this.view.s0);
    return pxPerRad / pxPerMm;
  }

  private lengthScale(): number {
    const r = sRangeOf(this.store.state.sketch);
    return Math.max(r ? Math.max(Math.abs(r.min), Math.abs(r.max)) : 0, this.store.R0, 1e-9);
  }

  /** Recadre la vue sur toute la loi : θ de 0 à 360°, s de min(0, s_min) à s_max. */
  fit(): void {
    const r = sRangeOf(this.store.state.sketch);
    let lo: number;
    let hi: number;
    if (!r) {
      lo = 0;
      hi = Math.max(this.store.R0, 1e-6);
    } else {
      lo = Math.min(0, r.min);
      hi = Math.max(r.max, 0);
      if (hi - lo <= 0) hi = lo + Math.max(Math.abs(lo), this.store.R0, 1e-6) * 0.5;
      // Limite de l'axe proche de la loi (moins d'un tiers de la hauteur en dessous) : on la montre.
      const floor = axisFloor(this.store.camConfig());
      if (floor !== null && floor < hi && floor > lo - (hi - lo) / 3) lo = Math.min(lo, floor);
    }
    const pad = (hi - lo) * 0.08;
    this.view = { t0: -6, t1: 366, s0: lo - pad, s1: hi + pad };
    this.requestRender();
  }

  // ---------- Accroche ----------

  /** Position (θ rad, s mm) sous la souris, avec accroche aux nœuds puis à la grille. */
  private snapped(x: number, y: number, alt: boolean, opts: { nodes?: boolean } = {}): DraftPt {
    const st = this.store.state;
    let tDeg = this.fromX(x);
    let s = this.fromY(y);
    this.lastSnap = null;
    if (!alt && st.snapEnds && opts.nodes !== false) {
      let best = HIT_RADIUS + 2;
      let found: DraftPt | null = null;
      for (const nd of st.sketch.nodes) {
        for (const k of [-1, 0, 1]) {
          const d = radToDeg(nd.theta) + 360 * k;
          const dist = Math.hypot(this.toX(d) - x, this.toY(nd.s) - y);
          if (dist < best) {
            best = dist;
            found = { t: degToRad(Math.min(360, Math.max(0, d))), s: nd.s };
          }
        }
      }
      if (found) {
        this.lastSnap = 'node';
        return found;
      }
    }
    if (!alt && st.snapGrid) {
      const g = this.snapSteps();
      tDeg = Math.round(tDeg / g.t) * g.t;
      s = Math.round(s / g.s) * g.s;
      this.lastSnap = 'grid';
    }
    tDeg = Math.min(360, Math.max(0, tDeg));
    return { t: degToRad(tDeg), s };
  }

  // ---------- Recherche sous la souris ----------

  private handlesToShow(): { edge: number; spline: boolean }[] {
    const st = this.store.state;
    const sk = st.sketch;
    const n = sk.nodes.length;
    const sel = st.selection;
    const out: { edge: number; spline: boolean }[] = [];
    const add = (i: number) => {
      const e = sk.edges[i];
      if (e && (e.kind === 'spline' || e.kind === 'arc') && !out.some((o) => o.edge === i)) {
        out.push({ edge: i, spline: e.kind === 'spline' });
      }
    };
    if (sel?.kind === 'edge') add(sel.index);
    if (sel?.kind === 'node' && n > 0) {
      add(sel.index);
      add((sel.index - 1 + n) % n);
    }
    return out;
  }

  private hitTest(x: number, y: number): Hit | null {
    const st = this.store.state;
    const sk = st.sketch;
    const near = (deg: number, s: number) => Math.hypot(this.toX(deg) - x, this.toY(s) - y) <= HIT_RADIUS;
    // Poignées d'abord (elles sont au-dessus).
    for (const h of this.handlesToShow()) {
      for (const k of [0, -1, 1]) {
        if (h.spline) {
          const c = splineControls(sk, h.edge);
          if (!c) continue;
          if (near(radToDeg(c.p1.theta) + 360 * k, c.p1.s)) return { kind: 'handle', edge: h.edge, which: 1, k };
          if (near(radToDeg(c.p2.theta) + 360 * k, c.p2.s)) return { kind: 'handle', edge: h.edge, which: 2, k };
        } else {
          const m = arcMidpoint(sk, h.edge);
          if (m && near(radToDeg(m.theta) + 360 * k, m.s)) return { kind: 'arc', edge: h.edge, k };
        }
      }
    }
    // Valeurs « après » des sauts.
    for (const j of jumps(sk)) {
      for (const k of [0, -1, 1]) if (near(radToDeg(j.theta) + 360 * k, j.to)) return { kind: 'jump', index: j.index, k };
    }
    // Nœuds (et leurs copies à ±360°).
    let best: Hit | null = null;
    let bestD = HIT_RADIUS;
    sk.nodes.forEach((nd, i) => {
      for (const k of [0, -1, 1]) {
        const d = Math.hypot(this.toX(radToDeg(nd.theta) + 360 * k) - x, this.toY(nd.s) - y);
        if (d <= bestD) {
          bestD = d;
          best = { kind: 'node', index: i, k };
        }
      }
    });
    if (best) return best;
    // Segments.
    for (let i = 0; i < sk.edges.length; i++) {
      const path = edgePath(sk, i, 48);
      for (const k of [0, -1]) {
        for (let j = 1; j < path.length; j++) {
          const ax = this.toX(radToDeg(path[j - 1].theta) + 360 * k);
          const ay = this.toY(path[j - 1].s);
          const bx = this.toX(radToDeg(path[j].theta) + 360 * k);
          const by = this.toY(path[j].s);
          if (distToSegment(x, y, ax, ay, bx, by) <= EDGE_HIT) return { kind: 'edge', index: i };
        }
      }
    }
    return null;
  }

  // ---------- Interaction ----------

  private onDown(e: PointerEvent): void {
    const { x, y } = this.hc.local(e);
    if (e.button === 2) return; // menu contextuel
    const st = this.store.state;
    const tool = st.tool;
    if (e.button === 1 || !this.inside(x, y)) {
      if (e.button === 1 && this.inside(x, y)) this.startPan(e, x, y, false);
      return;
    }
    const drawing = tool === 'line' || tool === 'arc' || tool === 'spline' || tool === 'dwell';
    const hit = drawing ? null : this.hitTest(x, y);
    if (hit?.kind === 'handle') {
      this.drag = { kind: 'handle', edge: hit.edge, which: hit.which, offsetK: hit.k };
      this.capture(e);
    } else if (hit?.kind === 'arc') {
      this.drag = { kind: 'arc', edge: hit.edge, offsetK: hit.k };
      this.capture(e);
    } else if (hit?.kind === 'jump') {
      this.drag = { kind: 'jump', index: hit.index };
      this.actions.select({ kind: 'node', index: hit.index });
      this.actions.hover(st.sketch.nodes[hit.index].theta);
      this.capture(e);
      this.canvas.style.cursor = 'ns-resize';
    } else if (hit?.kind === 'node') {
      this.drag = { kind: 'node', index: hit.index, offsetK: hit.k };
      this.actions.select({ kind: 'node', index: hit.index });
      this.actions.hover(st.sketch.nodes[hit.index].theta);
      this.capture(e);
      this.canvas.style.cursor = 'grabbing';
    } else if (hit?.kind === 'edge' && tool === 'select') {
      this.actions.select({ kind: 'edge', index: hit.index });
    } else {
      this.startPan(e, x, y, true);
    }
  }

  private capture(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
  }

  private startPan(e: PointerEvent, x: number, y: number, click: boolean): void {
    this.drag = { kind: 'pan', x, y, view: { ...this.view }, moved: false, click };
    this.capture(e);
    e.preventDefault();
  }

  private onMove(e: PointerEvent): void {
    const { x, y } = this.hc.local(e);
    this.mouse = { x, y, alt: e.altKey };
    const st = this.store.state;
    const sk = st.sketch;
    const d = this.drag;
    if (d?.kind === 'node') {
      const nd = sk.nodes[d.index];
      const p = this.snapped(x - this.xShift(d.offsetK), y, e.altKey, { nodes: false });
      const theta = e.shiftKey ? nd.theta : p.t;
      const next = moveNode(sk, d.index, theta, p.s);
      this.actions.live(next, { kind: 'node', index: d.index });
      const moved = next.nodes[d.index];
      this.actions.hover(moved.theta);
      this.onReadout(`Nœud ${d.index + 1} : θ = ${formatNumber(radToDeg(moved.theta), 2)}° · s = ${this.fmtS(moved.s)}`);
      return;
    }
    if (d?.kind === 'jump') {
      const nd = sk.nodes[d.index];
      const p = this.snapped(this.toX(radToDeg(nd.theta)), y, e.altKey, { nodes: false });
      const next = setJump(sk, d.index, p.s);
      this.actions.live(next, { kind: 'node', index: d.index });
      this.onReadout(`Saut au nœud ${d.index + 1} : s passe de ${this.fmtS(nd.s)} à ${this.fmtS(p.s)}`);
      return;
    }
    if (d?.kind === 'handle') {
      const tDeg = this.fromX(x) - 360 * d.offsetK;
      const next = moveHandle(sk, d.edge, d.which, degToRad(tDeg), this.fromY(y));
      this.actions.live(next);
      return;
    }
    if (d?.kind === 'arc') {
      const tDeg = this.fromX(x) - 360 * d.offsetK;
      this.actions.live(moveArcMid(sk, d.edge, degToRad(tDeg), this.fromY(y)));
      return;
    }
    if (d?.kind === 'pan') {
      const p = this.plot();
      const v = d.view;
      const dx = x - d.x;
      const dy = y - d.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      if (d.moved) {
        const dt = (-dx * (v.t1 - v.t0)) / (p.r - p.l);
        const ds = (dy * (v.s1 - v.s0)) / (p.b - p.t);
        this.view = { t0: v.t0 + dt, t1: v.t1 + dt, s0: v.s0 + ds, s1: v.s1 + ds };
        this.canvas.style.cursor = 'move';
      }
      this.requestRender();
      return;
    }
    // Survol.
    const tool = st.tool;
    const drawing = tool !== 'select' && tool !== 'point';
    this.hover = drawing ? null : this.hitTest(x, y);
    const h = this.hover;
    this.canvas.style.cursor =
      h?.kind === 'jump'
        ? 'ns-resize'
        : h?.kind === 'node' || h?.kind === 'handle' || h?.kind === 'arc'
          ? 'grab'
          : h?.kind === 'edge'
            ? 'pointer'
            : 'crosshair';
    if (this.inside(x, y)) {
      const p = this.snapped(x, y, e.altKey);
      const theta = drawing || tool === 'point' ? wrapAngle(p.t) : wrapAngle(degToRad(this.fromX(x)));
      this.actions.hover(theta);
      if (h?.kind === 'jump') {
        const nd = sk.nodes[h.index];
        this.onReadout(`Saut au nœud ${h.index + 1} (θ = ${formatNumber(radToDeg(nd.theta), 2)}°) : ${this.fmtS(nd.s)} → ${this.fmtS(nd.s2 ?? nd.s)} · tirer verticalement`);
      } else if (h?.kind === 'node') {
        const nd = sk.nodes[h.index];
        const after = nd.s2 !== undefined ? ` → ${this.fmtS(nd.s2)} (saut)` : '';
        this.onReadout(`Nœud ${h.index + 1} : θ = ${formatNumber(radToDeg(nd.theta), 2)}° · s = ${this.fmtS(nd.s)}${after}`);
      } else if (drawing || tool === 'point') {
        const snapTxt = this.lastSnap === 'node' ? ' · accroché à un nœud' : this.lastSnap === 'grid' ? ' · grille' : '';
        this.onReadout(`θ = ${formatNumber(radToDeg(p.t), 1)}° · s = ${this.fmtS(p.s)}${snapTxt}`);
      } else {
        const s = evaluateSketch(sk, theta);
        this.onReadout(
          `θ = ${formatNumber(radToDeg(theta), 1)}° · s = ${Number.isFinite(s) ? this.fmtS(s) : 'non défini'}`,
        );
      }
    } else {
      this.actions.hover(null);
      this.onReadout('');
    }
    this.requestRender();
  }

  private xShift(k: number): number {
    const p = this.plot();
    return (360 * k * (p.r - p.l)) / (this.view.t1 - this.view.t0);
  }

  private onUp(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    this.canvas.style.cursor = 'crosshair';
    if (!d) return;
    if (d.kind === 'node' || d.kind === 'handle' || d.kind === 'arc' || d.kind === 'jump') {
      this.actions.endGesture();
      return;
    }
    if (d.kind === 'pan' && d.click && !d.moved) {
      const { x, y } = this.hc.local(e);
      this.onClick(x, y, e.altKey);
    }
  }

  /** Clic simple sur le fond (sans glisser) : dépend de l'outil. */
  private onClick(x: number, y: number, alt: boolean): void {
    const st = this.store.state;
    const p = this.snapped(x, y, alt);
    switch (st.tool) {
      case 'select':
        this.actions.select(null);
        return;
      case 'point': {
        const r = addPoint(st.sketch, p.t >= TWO_PI ? 0 : p.t, p.s);
        if (r) this.commitAround(r.sketch, r.index, { kind: 'node', index: r.index });
        return;
      }
      default:
        this.drawClick(p);
    }
  }

  /** Valide un changement autour du nœud `index` (balayage de ses deux segments). */
  private commitAround(sk: Sketch, index: number, selection: Selection): void {
    const n = sk.nodes.length;
    const nd = sk.nodes[index];
    let from = 0;
    let to = TWO_PI;
    if (n >= 2) {
      const prev = sk.nodes[(index - 1 + n) % n];
      const next = sk.nodes[(index + 1) % n];
      from = index > 0 ? prev.theta : prev.theta - TWO_PI;
      to = index < n - 1 ? next.theta : next.theta + TWO_PI;
      if (to <= from) to = from + TWO_PI;
    }
    void nd;
    this.actions.commit(sk, { selection, sweep: [from, to] });
  }

  private drawClick(p: DraftPt): void {
    const st = this.store.state;
    const tool = st.tool;
    if (!this.draft) {
      this.draft = { start: p, end: null };
      this.requestRender();
      return;
    }
    const { start } = this.draft;
    if (Math.abs(p.t - start.t) < MIN_THETA_GAP) return;
    if (tool === 'arc' && !this.draft.end) {
      this.draft = { start, end: p };
      this.requestRender();
      return;
    }
    const end = tool === 'arc' ? this.draft.end! : p;
    const r = this.createEdge(tool, start, end, tool === 'arc' ? p : null);
    if (r) {
      this.actions.commit(r.sketch, {
        selection: { kind: 'edge', index: r.start },
        sweep: [Math.min(start.t, end.t), Math.max(start.t, end.t)],
      });
    }
    // Enchaînement : le segment suivant part de la fin de celui-ci.
    const chainS = tool === 'dwell' ? start.s : end.s;
    this.draft = { start: { t: end.t, s: chainS }, end: null };
    this.requestRender();
  }

  /** Construit le segment (dans le croquis) pour l'outil donné. */
  private createEdge(tool: Tool, start: DraftPt, end: DraftPt, through: DraftPt | null) {
    const st = this.store.state;
    const sk = st.sketch;
    const [a, b] = start.t <= end.t ? [start, end] : [end, start];
    let sa = a.s;
    let sb = b.s;
    let edge: Edge;
    switch (tool) {
      case 'dwell':
        sa = start.s;
        sb = start.s;
        edge = { kind: 'dwell' };
        break;
      case 'spline':
        edge = { kind: 'spline', ...defaultHandles(b.t - a.t) };
        break;
      case 'arc': {
        const k = this.aspectK();
        const ends = { ta: a.t, sa, tb: b.t, sb };
        const bulge = through ? bulgeThrough(ends, k, through.t, through.s) : 0.2;
        edge = { kind: 'arc', k, bulge };
        break;
      }
      default:
        edge = { kind: 'line' };
    }
    const r = insertEdge(sk, a.t, sa, b.t, sb, edge);
    if (!r) return null;
    let out = r.sketch;
    if (st.defaultC1) {
      out = setNodeC1(out, r.start, true);
      out = setNodeC1(out, r.end, true);
    }
    return { sketch: out, start: r.start };
  }

  private onLeave(): void {
    if (this.drag) return;
    this.mouse = null;
    this.hover = null;
    this.actions.hover(null);
    this.onReadout('');
    this.requestRender();
  }

  private onDouble(e: MouseEvent): void {
    const st = this.store.state;
    if (st.tool !== 'select') return;
    const { x, y } = this.hc.local(e);
    if (!this.inside(x, y)) return;
    const hit = this.hitTest(x, y);
    if (hit && hit.kind !== 'edge') return;
    const p = this.snapped(x, y, e.altKey);
    const r = addPoint(st.sketch, p.t >= TWO_PI ? 0 : p.t, p.s);
    if (r) this.commitAround(r.sketch, r.index, { kind: 'node', index: r.index });
  }

  private onContext(e: MouseEvent): void {
    e.preventDefault();
    if (this.cancelDraft()) return;
    const { x, y } = this.hc.local(e);
    const hit = this.hitTest(x, y);
    const sk = this.store.state.sketch;
    if (hit?.kind === 'node') {
      this.actions.commit(removeNode(sk, hit.index), { selection: null });
      this.hover = null;
      this.onReadout('');
    } else if (hit?.kind === 'edge') {
      this.actions.commit(deleteEdge(sk, hit.index), { selection: null });
      this.hover = null;
    }
  }

  private onWheel(e: WheelEvent): void {
    const { x, y } = this.hc.local(e);
    if (!this.inside(x, y)) return;
    e.preventDefault();
    const f = Math.exp(Math.max(-300, Math.min(300, e.deltaY)) * 0.0015);
    const zoomT = !e.ctrlKey; // Ctrl : s seulement
    const zoomS = !e.shiftKey; // Maj : θ seulement
    const tm = this.fromX(x);
    const sm = this.fromY(y);
    const v = this.view;
    let { t0, t1, s0, s1 } = v;
    if (zoomT) {
      const span = Math.min(3600, Math.max(0.01, (v.t1 - v.t0) * f));
      const k = span / (v.t1 - v.t0);
      t0 = tm - (tm - v.t0) * k;
      t1 = tm + (v.t1 - tm) * k;
    }
    if (zoomS) {
      const span = Math.min(1e7, Math.max(1e-6, (v.s1 - v.s0) * f));
      const k = span / (v.s1 - v.s0);
      s0 = sm - (sm - v.s0) * k;
      s1 = sm + (v.s1 - sm) * k;
    }
    this.view = { t0, t1, s0, s1 };
    this.requestRender();
  }

  private fmtS(s: number): string {
    return formatLength(s, this.lengthScale());
  }

  // ---------- Dessin ----------

  draw(): void {
    const ctx = this.hc.begin();
    const p = this.plot();
    if (p.r - p.l < 20 || p.b - p.t < 20) return;
    const st = this.store.state;
    const sk = st.sketch;
    const v = this.view;

    // Fond : la période [0°, 360°] en blanc, le reste en gris clair.
    ctx.fillStyle = COLORS.box;
    ctx.fillRect(p.l, p.t, p.r - p.l, p.b - p.t);
    const xa = Math.max(p.l, this.toX(0));
    const xb = Math.min(p.r, this.toX(360));
    if (xb > xa) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(xa, p.t, xb - xa, p.b - p.t);
    }

    // Grille fine (accroche), puis grille principale.
    const { t: tStep, s: sStep } = this.steps();
    if (st.snapGrid) {
      const g = this.snapSteps();
      ctx.strokeStyle = '#F5F6F7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const t of ticks(v.t0, v.t1, g.t)) {
        const x = Math.round(this.toX(t)) + 0.5;
        ctx.moveTo(x, p.t);
        ctx.lineTo(x, p.b);
      }
      for (const s of ticks(v.s0, v.s1, g.s)) {
        const y = Math.round(this.toY(s)) + 0.5;
        ctx.moveTo(p.l, y);
        ctx.lineTo(p.r, y);
      }
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.grid;
    ctx.beginPath();
    for (const t of ticks(v.t0, v.t1, tStep)) {
      const x = Math.round(this.toX(t)) + 0.5;
      ctx.moveTo(x, p.t);
      ctx.lineTo(x, p.b);
    }
    for (const s of ticks(v.s0, v.s1, sStep)) {
      const y = Math.round(this.toY(s)) + 0.5;
      ctx.moveTo(p.l, y);
      ctx.lineTo(p.r, y);
    }
    ctx.stroke();

    // Axes : s = 0, θ = 0° et θ = 360°.
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (v.s0 <= 0 && v.s1 >= 0) {
      const y = Math.round(this.toY(0)) + 0.5;
      ctx.moveTo(p.l, y);
      ctx.lineTo(p.r, y);
    }
    for (const t of [0, 360]) {
      if (t >= v.t0 && t <= v.t1) {
        const x = Math.round(this.toX(t)) + 0.5;
        ctx.moveTo(x, p.t);
        ctx.lineTo(x, p.b);
      }
    }
    ctx.stroke();

    // Limite de l'axe : si s descend jusque-là, le profil touche l'axe de la came (zone rosée en dessous).
    const floor = axisFloor(this.store.camConfig());
    if (floor !== null && floor >= v.s0) {
      const yf = floor <= v.s1 ? Math.round(this.toY(floor)) + 0.5 : p.t;
      ctx.fillStyle = 'rgba(215, 51, 51, 0.07)';
      ctx.fillRect(p.l, yf, p.r - p.l, p.b - yf);
      if (floor <= v.s1) {
        ctx.strokeStyle = COLORS.red;
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(p.l, yf);
        ctx.lineTo(p.r, yf);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = FONT_SANS;
        ctx.fillStyle = COLORS.red;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('limite de l’axe : s doit rester au-dessus', p.l + 6, yf - 3);
      }
    }

    // Zones où l'angle de pression dépasse la limite : bande jaune sur les θ concernés (répétée à chaque tour).
    const camA = this.store.camAnalysis();
    if (camA.alphaZones.length) {
      const kMin = Math.floor(v.t0 / 360) - 1;
      const kMax = Math.floor(v.t1 / 360) + 1;
      const label = `α > ${formatNumber(this.store.state.alphaMaxDeg, 0)}°`;
      ctx.font = FONT_SANS;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let k = kMin; k <= kMax; k++) {
        for (const z of camA.alphaZones) {
          const xa = Math.max(p.l, this.toX(radToDeg(z.from) + 360 * k));
          const xb = Math.min(p.r, this.toX(radToDeg(z.to) + 360 * k));
          if (xb <= xa) continue;
          ctx.fillStyle = 'rgba(255, 204, 0, 0.28)';
          ctx.fillRect(xa, p.t, Math.max(xb - xa, 2), p.b - p.t);
          if (xb - xa > ctx.measureText(label).width + 8) {
            ctx.fillStyle = '#8a6d00';
            ctx.fillText(label, (xa + xb) / 2, p.t + 4);
          }
        }
      }
    }

    // Libellés.
    const tDec = decimalsForStep(tStep);
    const sDec = decimalsForStep(sStep * perMm());
    ctx.font = FONT_MONO;
    ctx.fillStyle = COLORS.text2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of ticks(v.t0, v.t1, tStep)) ctx.fillText(`${formatNumber(t, tDec)}°`, this.toX(t), p.b + 7);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const s of ticks(v.s0, v.s1, sStep)) ctx.fillText(formatNumber(s * perMm(), sDec), p.l - 7, this.toY(s));
    ctx.font = FONT_SANS;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`s (${unitSymbol()})`, 8, 14);
    ctx.textAlign = 'right';
    ctx.fillText('θ (°)', p.r, 14);

    // Segment mis en évidence : sous la souris (graphe ou came) ou sélectionné.
    const hlTheta = st.hoverTheta ?? st.camHoverTheta;
    const hlSeg = hlTheta !== null ? edgeIndexAt(sk, hlTheta) : -1;
    const selEdge = st.selection?.kind === 'edge' ? st.selection.index : -1;

    // Courbe : copies périodiques en gris hors de [0°, 360°], en couleur dedans.
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.l, p.t, p.r - p.l, p.b - p.t);
    if (xb > xa) ctx.rect(xa, p.t, xb - xa, p.b - p.t);
    ctx.clip('evenodd');
    this.drawLaw(ctx, sk, -1, -1, true);
    ctx.restore();
    if (xb > xa) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(xa, p.t - 8, xb - xa, p.b - p.t + 16);
      ctx.clip();
      this.drawLaw(ctx, sk, hlSeg, selEdge, false);
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(p.l - 8, p.t - 8, p.r - p.l + 16, p.b - p.t + 16);
    ctx.clip();
    this.drawHandles(ctx);
    this.drawNodes(ctx);
    this.drawDraft(ctx);
    ctx.restore();

    // Curseur vertical qui suit la souris (ou la came survolée).
    if (this.mouse && this.inside(this.mouse.x, this.mouse.y) && this.drag?.kind !== 'pan') {
      const tool = st.tool;
      if (tool === 'select' || this.drag) this.drawCursor(ctx, this.fromX(this.mouse.x), true);
    } else if (st.camHoverTheta !== null) {
      this.drawCursor(ctx, radToDeg(st.camHoverTheta), false);
    }

    // État vide.
    if (sk.nodes.length === 0 && !this.draft) {
      ctx.fillStyle = COLORS.text2;
      ctx.font = '15px Arial, Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cx = (p.l + p.r) / 2;
      const cy = (p.t + p.b) / 2;
      ctx.fillText('Choisissez un outil à gauche et cliquez sur le graphe', cx, cy - 10);
      ctx.font = FONT_SANS;
      ctx.fillText('ou double-cliquez pour ajouter un point, ou importez un CSV (onglet Points imposés)', cx, cy + 12);
    }

    // Cadre.
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(p.l + 0.5, p.t + 0.5, p.r - p.l - 1, p.b - p.t - 1);
  }

  /** Trace la loi (copies périodiques visibles). `ghost` : copie grise hors période. */
  private drawLaw(ctx: CanvasRenderingContext2D, sk: Sketch, hlSeg: number, selEdge: number, ghost: boolean): void {
    const n = sk.nodes.length;
    if (n === 0) return;
    const v = this.view;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const kMin = Math.floor(v.t0 / 360) - 1;
    const kMax = Math.floor(v.t1 / 360) + 1;
    const paths = sk.edges.map((_, i) => edgePath(sk, i, 64));
    for (let k = kMin; k <= kMax; k++) {
      const off = 360 * k;
      for (let i = 0; i < n; i++) {
        const path = paths[i];
        const auto = isAuto(sk, i);
        if (path.length === 0) {
          // Partie non définie : rappel en pointillés gris sur s = 0 (cercle de base de la came).
          if (ghost) continue;
          const a = sk.nodes[i].theta;
          const b = i === n - 1 ? sk.nodes[0].theta + TWO_PI : sk.nodes[(i + 1) % n].theta;
          ctx.setLineDash([3, 5]);
          ctx.strokeStyle = '#B5BAC0';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(this.toX(radToDeg(a) + off), this.toY(0));
          ctx.lineTo(this.toX(radToDeg(b) + off), this.toY(0));
          ctx.stroke();
          continue;
        }
        ctx.beginPath();
        path.forEach((q, j) => {
          const X = this.toX(radToDeg(q.theta) + off);
          const Y = this.toY(q.s);
          if (j === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        });
        if (ghost) {
          ctx.setLineDash(auto ? [5, 5] : []);
          ctx.strokeStyle = '#C8CCD1';
          ctx.lineWidth = 1.5;
        } else {
          ctx.setLineDash(auto ? [7, 6] : []);
          ctx.strokeStyle = auto ? 'rgba(84,89,93,0.7)' : edgeColor(i);
          ctx.lineWidth = i === selEdge ? 4.5 : i === hlSeg ? 4.5 : 2.5;
        }
        ctx.stroke();
        if (!ghost && i === selEdge) {
          ctx.setLineDash([]);
          ctx.strokeStyle = 'rgba(255,255,255,0.8)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
    }
    ctx.setLineDash([]);
  }

  private drawNodes(ctx: CanvasRenderingContext2D): void {
    const st = this.store.state;
    const sk = st.sketch;
    const n = sk.nodes.length;
    if (n === 0) return;
    // Rappel du premier nœud à 360° (fermeture).
    const p0 = sk.nodes[0];
    ctx.strokeStyle = COLORS.border;
    ctx.fillStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(this.toX(radToDeg(p0.theta) + 360), this.toY(p0.s), 4, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    const sel = st.selection?.kind === 'node' ? st.selection.index : -1;
    // Sauts : trait vertical rouge pointillé et point « après » (carré rouge, à tirer verticalement).
    for (const j of jumps(sk)) {
      for (const k of [0, 1]) {
        if (k === 1 && j.index !== 0) continue;
        const x = this.toX(radToDeg(j.theta) + 360 * k);
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = COLORS.red;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, this.toY(j.from));
        ctx.lineTo(x, this.toY(j.to));
        ctx.stroke();
        ctx.setLineDash([]);
        const y = this.toY(j.to);
        const hov =
          (this.hover?.kind === 'jump' && this.hover.index === j.index) || (this.drag?.kind === 'jump' && this.drag.index === j.index);
        const r = hov ? 6 : 4.5;
        ctx.fillStyle = j.index === sel ? COLORS.red : '#FFFFFF';
        ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
        ctx.lineWidth = 2;
        ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
      }
    }
    sk.nodes.forEach((nd, i) => {
      const x = this.toX(radToDeg(nd.theta));
      const y = this.toY(nd.s);
      const hov =
        (this.hover?.kind === 'node' && this.hover.index === i) || (this.drag?.kind === 'node' && this.drag.index === i);
      const r = hov ? 6.5 : 5;
      ctx.beginPath();
      if (nd.c1) {
        // Nœud C1 : losange.
        ctx.moveTo(x, y - r - 1);
        ctx.lineTo(x + r + 1, y);
        ctx.lineTo(x, y + r + 1);
        ctx.lineTo(x - r - 1, y);
        ctx.closePath();
      } else {
        ctx.arc(x, y, r, 0, TWO_PI);
      }
      ctx.fillStyle = i === sel ? COLORS.blue : '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.blue;
      ctx.stroke();
    });
  }

  private drawHandles(ctx: CanvasRenderingContext2D): void {
    const sk = this.store.state.sketch;
    for (const h of this.handlesToShow()) {
      for (const k of [0, -1]) {
        const off = 360 * k;
        if (h.spline) {
          const c = splineControls(sk, h.edge);
          if (!c) continue;
          const n = sk.nodes.length;
          const a = sk.nodes[h.edge];
          const b = sk.nodes[(h.edge + 1) % n];
          const tb = h.edge === n - 1 ? b.theta + TWO_PI : b.theta;
          const pairs: [number, number, number, number][] = [
            [a.theta, a.s, c.p1.theta, c.p1.s],
            [tb, b.s, c.p2.theta, c.p2.s],
          ];
          pairs.forEach(([nt, ns, ht, hs], j) => {
            const nx = this.toX(radToDeg(nt) + off);
            const ny = this.toY(ns);
            const hx = this.toX(radToDeg(ht) + off);
            const hy = this.toY(hs);
            ctx.strokeStyle = COLORS.red;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(nx, ny);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            const hov =
              (this.hover?.kind === 'handle' && this.hover.edge === h.edge && this.hover.which === j + 1) ||
              (this.drag?.kind === 'handle' && this.drag.edge === h.edge && this.drag.which === j + 1);
            const r = hov ? 6 : 4.5;
            ctx.fillStyle = COLORS.red;
            ctx.fillRect(hx - r, hy - r, 2 * r, 2 * r);
          });
        } else {
          const m = arcMidpoint(sk, h.edge);
          if (!m) continue;
          const x = this.toX(radToDeg(m.theta) + off);
          const y = this.toY(m.s);
          ctx.fillStyle = COLORS.red;
          ctx.beginPath();
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x + 6, y);
          ctx.lineTo(x, y + 6);
          ctx.lineTo(x - 6, y);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  /** Aperçu du segment en cours de tracé. */
  private drawDraft(ctx: CanvasRenderingContext2D): void {
    const st = this.store.state;
    const tool = st.tool;
    if (!this.draft) {
      // Repère d'accroche sous la souris pour les outils de tracé.
      if (this.mouse && tool !== 'select' && this.inside(this.mouse.x, this.mouse.y) && !this.drag) {
        const p = this.snapped(this.mouse.x, this.mouse.y, this.mouse.alt);
        this.drawCross(ctx, p);
      }
      return;
    }
    const start = this.draft.start;
    ctx.fillStyle = COLORS.blue;
    ctx.beginPath();
    ctx.arc(this.toX(radToDeg(start.t)), this.toY(start.s), 4.5, 0, TWO_PI);
    ctx.fill();
    if (!this.mouse) return;
    const cur = this.snapped(this.mouse.x, this.mouse.y, this.mouse.alt);
    this.drawCross(ctx, cur);
    let end: DraftPt = cur;
    let through: DraftPt | null = null;
    if (tool === 'arc' && this.draft.end) {
      end = this.draft.end;
      through = cur;
    }
    if (Math.abs(end.t - start.t) < MIN_THETA_GAP) return;
    const [a, b] = start.t <= end.t ? [start, end] : [end, start];
    const pts: DraftPt[] = [];
    if (tool === 'dwell') {
      pts.push({ t: a.t, s: start.s }, { t: b.t, s: start.s });
    } else if (tool === 'spline') {
      const L = b.t - a.t;
      const { h1, h2 } = defaultHandles(L);
      for (let j = 0; j <= 40; j++) {
        const u = j / 40;
        const w = (p0: number, p1: number, p2: number, p3: number) =>
          (1 - u) ** 3 * p0 + 3 * (1 - u) ** 2 * u * p1 + 3 * (1 - u) * u * u * p2 + u ** 3 * p3;
        pts.push({ t: w(a.t, a.t + h1.dt, b.t + h2.dt, b.t), s: w(a.s, a.s + h1.ds, b.s + h2.ds, b.s) });
      }
    } else if (tool === 'arc' && through) {
      const k = this.aspectK();
      const tmp = insertEdge(
        { nodes: [], edges: [], autoClose: false },
        a.t,
        a.s,
        b.t,
        b.s,
        { kind: 'arc', k, bulge: bulgeThrough({ ta: a.t, sa: a.s, tb: b.t, sb: b.s }, k, through.t, through.s) },
      );
      if (tmp) for (const q of edgePath(tmp.sketch, tmp.start, 48)) pts.push({ t: q.theta, s: q.s });
    } else {
      pts.push(a, b);
    }
    ctx.strokeStyle = COLORS.blue;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    pts.forEach((q, j) => {
      const X = this.toX(radToDeg(q.t));
      const Y = this.toY(q.s);
      if (j === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawCross(ctx: CanvasRenderingContext2D, p: DraftPt): void {
    const x = this.toX(radToDeg(p.t));
    const y = this.toY(p.s);
    ctx.strokeStyle = this.lastSnap === 'node' ? COLORS.green : COLORS.blue;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 7, y);
    ctx.lineTo(x + 7, y);
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x, y + 7);
    ctx.stroke();
    if (this.lastSnap === 'node') {
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, TWO_PI);
      ctx.stroke();
    }
  }

  private drawCursor(ctx: CanvasRenderingContext2D, deg: number, fromMouse: boolean): void {
    const p = this.plot();
    const x = this.toX(deg);
    if (x < p.l || x > p.r) return;
    ctx.save();
    ctx.strokeStyle = COLORS.blue;
    ctx.lineWidth = 1;
    ctx.setLineDash(fromMouse ? [4, 4] : [2, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, p.t);
    ctx.lineTo(Math.round(x) + 0.5, p.b);
    ctx.stroke();
    ctx.setLineDash([]);
    const s = evaluateSketch(this.store.state.sketch, degToRad(deg));
    if (Number.isFinite(s)) {
      const y = this.toY(s);
      if (y >= p.t && y <= p.b) {
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, TWO_PI);
        ctx.fillStyle = COLORS.blue;
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy;
  const u = L2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
}
