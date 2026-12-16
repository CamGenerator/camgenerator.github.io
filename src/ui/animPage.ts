/**
 * Écran « Animation » (bonus, V4) : la came tourne, le suiveur coulisse dans son guide ;
 * l'oscilloscope trace s, v, a, j pendant la rotation (trace remise à zéro à chaque tour).
 * Lecture / pause, pas à pas, angle à la main, vitesse en tr/min, ralenti, sens, axe θ ou temps.
 * L'animation (requestAnimationFrame) ne fait que lire des tableaux déjà calculés.
 */

import { TWO_PI, degToRad, radToDeg } from '../core/angles';
import { parseNumber } from '../core/csv';
import { formatLength, formatNumber, formatRate } from '../core/format';
import { sampleAt, type Shock } from '../core/kinematics';
import { evaluateSketch, sRangeOf } from '../core/sketch';
import { CamView } from './camView';
import { followerSummary } from './camText';
import { CURVES, CURVE_SUFFIX, ScopeView, formatTime, type CurveKey } from './scopeView';
import { CAM_KEYS, SLOWDOWNS, type ScopeSettings, type Store } from './store';
import { FOOTER_HTML, topbarHtml } from './topbar';

/** Au-delà de ce nombre de tours par seconde affichés, l'œil ne suit plus : on propose un ralenti. */
const MAX_VISIBLE_RPS = 2;
/** Pas du bouton « Pas à pas » et des flèches du clavier (degrés) */
const STEP_DEG = 1;

const CURVE_LABELS: Record<'s' | CurveKey, string> = {
  s: 's déplacement',
  v: 'v vitesse',
  a: 'a accélération',
  j: 'j à-coup',
};

function show(v: number): string {
  return String(Number(v.toPrecision(10))).replace('.', ',');
}

export class AnimPage {
  private cam: CamView;
  private scope: ScopeView;
  private rafId = 0;
  private cleanup: (() => void)[] = [];
  /** Angle de came courant (rad, dans [0, 2π[) */
  private theta = 0;
  private playing: boolean;
  private lastNow: number | null = null;
  /** Vrai tant qu'aucun tour n'a été lu : l'oscilloscope montre la courbe complète en clair */
  private fresh = true;
  private el: {
    root: HTMLElement;
    meta: HTMLElement;
    readouts: HTMLElement;
    play: HTMLButtonElement;
    angle: HTMLInputElement;
    angleVal: HTMLElement;
    rpm: HTMLInputElement;
    slow: HTMLSelectElement;
    slowHint: HTMLElement;
    legend: HTMLElement;
    notes: HTMLElement;
  };

  constructor(
    host: HTMLElement,
    private store: Store,
  ) {
    document.title = 'Cam Generator — Animation';
    // En arrivant sur l'écran, l'oscilloscope ne montre que le déplacement s : vitesse, accélération
    // et à-coup sont à cocher soi-même.
    const sc = store.state.scope;
    if (sc.v || sc.a || sc.j || !sc.s) store.set({ scope: { ...sc, s: true, v: false, a: false, j: false } });
    this.playing = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const root = document.createElement('div');
    root.className = 'ed anim-page';
    root.innerHTML = `
      ${topbarHtml('animation')}
      <main class="an-main">
        <section class="panel an-mech">
          <div class="panel-head"><h2>Mécanisme</h2><span class="panel-meta"><span data-ref="meta"></span> · <a href="#/came">réglages ›</a></span></div>
          <div class="canvas-wrap"><canvas data-ref="cam" aria-label="Came en rotation et suiveur dans son guide"></canvas></div>
          <div class="an-readouts" data-ref="readouts" aria-live="off"></div>
        </section>
        <section class="panel an-scope">
          <div class="panel-head"><h2>Oscilloscope</h2><div class="an-legend" data-ref="legend"></div></div>
          <div class="canvas-wrap"><canvas data-ref="scope" aria-label="Oscilloscope : s, v, a, j en fonction de l’angle"></canvas></div>
          <div class="an-controls">
            <button class="btn btn-p an-play" data-act="play" data-ref="play"></button>
            <button class="btn" data-act="step" title="Avance de ${STEP_DEG}° (flèches du clavier : ± ${STEP_DEG}°, Maj : ± 10°)">Pas à pas</button>
            <label class="an-angle">Angle
              <input type="range" min="0" max="360" step="0.5" value="0" data-ref="angle">
              <span class="mono" data-ref="angleVal">0,0°</span></label>
            <span class="field an-rpm"><input data-ref="rpm" inputmode="decimal" autocomplete="off" aria-label="Vitesse de rotation"><span class="unit">tr/min</span></span>
          </div>
          <div class="an-controls an-controls-2">
            <label>Affichage
              <select class="kind-select" data-ref="slow">
                ${SLOWDOWNS.map((k) => `<option value="${k}">${k === 1 ? 'temps réel' : `ralenti ×${k}`}</option>`).join('')}
              </select></label>
            <span class="an-slow-hint" data-ref="slowHint"></span>
            <span class="seg an-seg" role="group" aria-label="Sens de rotation">
              <button data-sigma="-1">Horaire</button><button data-sigma="1">Trigo</button>
            </span>
            <span class="seg an-seg" role="group" aria-label="Abscisse de l’oscilloscope">
              <button data-axis="theta">θ</button><button data-axis="time">temps</button>
            </span>
            <label class="check an-persist"><input type="checkbox" data-scope="persist"> Garder le tour précédent</label>
          </div>
          <div class="an-notes" data-ref="notes"></div>
        </section>
        <div class="an-foot">
          <a class="btn btn-p cp-next" href="#/export">Suivant : exporter →</a>
        </div>
      </main>
      ${FOOTER_HTML}`;
    host.appendChild(root);
    const q = <T extends HTMLElement>(ref: string) => root.querySelector<T>(`[data-ref="${ref}"]`)!;
    this.el = {
      root,
      meta: q('meta'),
      readouts: q('readouts'),
      play: q<HTMLButtonElement>('play'),
      angle: q<HTMLInputElement>('angle'),
      angleVal: q('angleVal'),
      rpm: q<HTMLInputElement>('rpm'),
      slow: q<HTMLSelectElement>('slow'),
      slowHint: q('slowHint'),
      legend: q('legend'),
      notes: q('notes'),
    };
    this.cam = new CamView(q<HTMLCanvasElement>('cam'), store, this.requestRender, {
      segmentColors: false,
      zoomable: true,
      readout: false,
      angle: () => this.theta,
    });
    this.scope = new ScopeView(q<HTMLCanvasElement>('scope'), store, this.requestRender, (t) => {
      this.pause();
      this.setTheta(t);
    });
    this.renderReadoutSlots();
    this.syncControls();
    this.renderLegend();
    this.renderNotes();
    this.bind();
    this.cleanup.push(
      store.subscribe((_st, changed) => {
        if (changed.has('sketch') || changed.has('D0') || changed.has('rpm') || CAM_KEYS.some((k) => changed.has(k))) {
          this.renderLegend();
          this.renderNotes();
        }
        if (changed.has('scope')) this.renderLegend();
        if (changed.has('thetaF') || changed.has('follower')) this.renderReadoutSlots();
        this.syncControls();
        this.requestRender();
      }),
    );
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.cleanup.forEach((f) => f());
    this.cam.dispose();
    this.scope.dispose();
    this.el.root.remove();
  }

  private requestRender = (): void => {
    if (!this.rafId) this.rafId = requestAnimationFrame(this.frame);
  };

  private frame = (now: number): void => {
    this.rafId = 0;
    if (this.playing) {
      const st = this.store.state;
      const dt = this.lastNow === null ? 0 : Math.min(0.1, (now - this.lastNow) / 1000);
      this.lastNow = now;
      const omega = (TWO_PI * st.rpm) / 60 / st.slowdown;
      let t = this.theta + omega * dt;
      if (t >= TWO_PI) {
        t -= TWO_PI * Math.floor(t / TWO_PI);
        this.fresh = false;
      }
      this.theta = t;
    } else {
      this.lastNow = null;
    }
    this.cam.draw(now);
    this.scope.draw(this.theta, this.fresh || this.store.state.scope.persist);
    this.renderReadouts();
    if (document.activeElement !== this.el.angle) this.el.angle.value = String(Math.round(radToDeg(this.theta) * 2) / 2);
    this.el.angleVal.textContent = `${formatNumber(radToDeg(this.theta), 1)}°`;
    if (this.playing) this.requestRender();
  };

  private play(): void {
    if (this.playing) return;
    this.playing = true;
    this.lastNow = null;
    this.syncControls();
    this.requestRender();
  }

  private pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.syncControls();
    this.requestRender();
  }

  private setTheta(t: number): void {
    this.theta = ((t % TWO_PI) + TWO_PI) % TWO_PI;
    this.requestRender();
  }

  /** Avance (ou recule) d'un pas, sur une graduation ronde ; passer 360° commence un nouveau tour. */
  private step(deg: number): void {
    this.pause();
    const cur = radToDeg(this.theta);
    const next = deg > 0 ? Math.floor(cur / deg + 1e-9) * deg + deg : Math.ceil(cur / -deg - 1e-9) * -deg + deg;
    if (next >= 360) this.fresh = false;
    this.setTheta(degToRad(next));
  }

  // ---------- Affichage ----------

  private syncControls(): void {
    const st = this.store.state;
    this.el.play.innerHTML = this.playing
      ? '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" fill="#fff"/><rect x="9.5" y="2" width="3.5" height="12" fill="#fff"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2 L14 8 L4 14 Z" fill="#fff"/></svg>';
    this.el.play.setAttribute('aria-label', this.playing ? 'Pause' : 'Lecture');
    this.el.play.title = this.playing ? 'Pause (espace)' : 'Lecture (espace)';
    if (document.activeElement !== this.el.rpm) {
      this.el.rpm.value = show(st.rpm);
      this.el.rpm.classList.remove('bad');
    }
    this.el.slow.value = String(st.slowdown);
    const rps = st.rpm / 60 / st.slowdown;
    this.el.slowHint.textContent = rps > MAX_VISIBLE_RPS ? `${formatNumber(rps, rps < 10 ? 1 : 0)} tours/s : trop rapide pour l’œil, choisissez un ralenti.` : '';
    const root = this.el.root;
    root.querySelectorAll<HTMLButtonElement>('[data-sigma]').forEach((b) => b.classList.toggle('on', Number(b.dataset.sigma) === st.sigma));
    root.querySelectorAll<HTMLButtonElement>('[data-axis]').forEach((b) => b.classList.toggle('on', b.dataset.axis === st.scope.axis));
    const persist = root.querySelector<HTMLInputElement>('[data-scope="persist"]');
    if (persist) persist.checked = st.scope.persist;
    this.el.meta.textContent = followerSummary(st);
  }

  /** Cases à cocher des courbes, avec l'amplitude de chacune (échelle propre à chaque courbe). */
  private renderLegend(): void {
    const st = this.store.state;
    const kin = this.store.kinematics();
    const law = this.store.lawAnalysis();
    const amp: Record<CurveKey, number> = { v: Math.abs(kin.maxV.value), a: Math.abs(kin.maxA.value), j: Math.abs(kin.maxJ.value) };
    const items = (['s', 'v', 'a', 'j'] as const).map((k) => {
      const c = CURVES[k];
      const dash = c.dash.length ? `border-top-style:${k === 'a' ? 'dotted' : 'dashed'}` : '';
      const scale =
        k === 's'
          ? law.defined
            ? `course ${formatLength(law.stroke, Math.max(law.stroke, 1e-9))}`
            : ''
          : amp[k] > 0
            ? `± ${formatRate(amp[k], amp[k], CURVE_SUFFIX[k]).replace(/^\+/, '')}`
            : '';
      return `<label class="an-curve" title="${scale ? `Échelle propre : ${scale}` : ''}">
        <input type="checkbox" data-scope="${k}" ${st.scope[k] ? 'checked' : ''} style="accent-color:${c.color}">
        <i class="lg" style="border-top-color:${c.color};${dash}"></i>${CURVE_LABELS[k]}${scale ? ` <span class="an-amp">${scale}</span>` : ''}</label>`;
    });
    this.el.legend.innerHTML = items.join('');
  }

  private renderReadoutSlots(): void {
    const flat = this.store.state.follower === 'flat';
    const slot = (key: string, label: string) =>
      `<div class="an-ro"><span class="an-ro-l">${label}</span><span class="an-ro-v mono" data-ro="${key}">—</span></div>`;
    this.el.readouts.innerHTML = [
      slot('theta', 'θ'),
      slot('t', 't (dans le tour)'),
      slot('s', 's'),
      slot('v', 'v'),
      slot('a', 'a'),
      slot('j', 'j'),
      flat ? slot('e', 'e (contact sur le plateau)') : slot('alpha', 'α'),
    ].join('');
  }

  private renderReadouts(): void {
    const st = this.store.state;
    const kin = this.store.kinematics();
    const law = this.store.lawAnalysis();
    const box = this.el.readouts;
    const set = (key: string, text: string, alert = false) => {
      const e = box.querySelector<HTMLElement>(`[data-ro="${key}"]`);
      if (!e) return;
      if (e.textContent !== text) e.textContent = text;
      e.classList.toggle('alert', alert);
    };
    const th = this.theta;
    set('theta', `${formatNumber(radToDeg(th), 1)}°`);
    set('t', formatTime((th / TWO_PI) * kin.period, kin.period));
    const s = st.sketch.nodes.length ? evaluateSketch(st.sketch, th) : NaN;
    const range = sRangeOf(st.sketch, law.samples);
    const scale = range ? Math.max(Math.abs(range.min), Math.abs(range.max), range.max - range.min, 1e-9) : 1;
    if (!Number.isFinite(s)) {
      for (const k of ['s', 'v', 'a', 'j', 'alpha', 'e']) set(k, '—');
      return;
    }
    set('s', formatLength(s, scale));
    const vals: [CurveKey, number, number][] = [
      ['v', sampleAt(kin.v, th), kin.maxV.value],
      ['a', sampleAt(kin.a, th), kin.maxA.value],
      ['j', sampleAt(kin.j, th), kin.maxJ.value],
    ];
    for (const [k, v, m] of vals) {
      set(k, Number.isFinite(v) ? formatRate(v, Math.abs(m) || 1, CURVE_SUFFIX[k]) : '∞ (choc)', !Number.isFinite(v));
    }
    const cfg = this.store.camConfig();
    if (cfg.follower === 'flat') {
      const d1 = sampleAt(law.derivs.d1, th);
      set('e', Number.isFinite(d1) ? formatLength(-cfg.sigma * d1, scale) : '—');
    } else {
      const al = sampleAt(this.store.camAnalysis().alpha, th);
      set('alpha', Number.isFinite(al) ? `${formatNumber(radToDeg(al), 1)}°` : '—', Number.isFinite(al) && Math.abs(al) > cfg.alphaMax);
    }
  }

  /** Texte sous l'oscilloscope : chocs (avec leurs valeurs à la vitesse choisie) et maxima. */
  private renderNotes(): void {
    const st = this.store.state;
    const kin = this.store.kinematics();
    const law = this.store.lawAnalysis();
    if (!law.defined) {
      this.el.notes.innerHTML = '<p class="muted">Aucune loi : <a href="#/editeur/dessin">tracez s(θ) à l’étape 1</a>.</p>';
      return;
    }
    const w = kin.omega;
    const deg = (r: number) => `${formatNumber(radToDeg(r), 1)}°`;
    const R = (k: CurveKey, v: number, m: number) => formatRate(v, Math.abs(m) || Math.abs(v) || 1, CURVE_SUFFIX[k]);
    const range = sRangeOf(st.sketch, law.samples);
    const scale = range ? Math.max(Math.abs(range.min), Math.abs(range.max), 1e-9) : 1;
    const shockText = (sh: Shock): string => {
      if (sh.kind === 'jump') {
        const fall = sh.after < sh.before;
        return `<li><strong>${deg(sh.theta)}</strong> : s ${fall ? 'chute' : 'monte'} de ${formatLength(sh.before, scale)} à ${formatLength(sh.after, scale)} d’un coup → vitesse infinie, ${
          fall ? 'le suiveur tombe et frappe la came' : 'impossible : le suiveur bute contre la marche'
        }.</li>`;
      }
      if (sh.kind === 'velocity') {
        const m = Math.max(Math.abs(sh.before), Math.abs(sh.after)) * w;
        return `<li><strong>${deg(sh.theta)}</strong> : la vitesse saute de ${R('v', w * sh.before, m)} à ${R('v', w * sh.after, m)} → accélération infinie (choc).</li>`;
      }
      const m = Math.max(Math.abs(sh.before), Math.abs(sh.after)) * w * w;
      return `<li><strong>${deg(sh.theta)}</strong> : l’accélération saute de ${R('a', w * w * sh.before, m)} à ${R('a', w * w * sh.after, m)} → à-coup infini (choc doux).</li>`;
    };
    const max = 6;
    const sh = kin.shocks;
    const intro =
      sh.length === 0
        ? '<p class="checkline">Aucun choc : s, v et a sont continues sur tout le tour.</p>'
        : `<p class="warnline">${sh.length} choc${sh.length > 1 ? 's' : ''} (triangles rouges sous le tracé) :</p>
           <ul class="an-shocks">${sh.slice(0, max).map(shockText).join('')}${sh.length > max ? `<li>… et ${sh.length - max} autres.</li>` : ''}</ul>`;
    const m = (k: CurveKey, e: { value: number; theta: number }) =>
      e.value !== 0 ? `|${k}| max ${R(k, Math.abs(e.value), e.value).replace(/^\+/, '')} à ${deg(e.theta)}` : `${k} nulle`;
    const finiteNote = sh.length ? ' (hors chocs)' : '';
    this.el.notes.innerHTML = `${intro}
      <p class="muted small">À ${show(st.rpm)} tr/min : 1 tour = ${formatTime(kin.period, kin.period)}, ω = ${formatNumber(w, w < 10 ? 3 : 1)} rad/s.
      ${m('v', kin.maxV)}, ${m('a', kin.maxA)}, ${m('j', kin.maxJ)}${finiteNote}. La trace repart à zéro à chaque tour ; cliquez ou glissez sur le tracé pour régler l’angle.</p>`;
  }

  // ---------- Événements ----------

  private bind(): void {
    const root = this.el.root;
    const listen = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, f: (e: HTMLElementEventMap[K]) => void) => {
      target.addEventListener(type, f as EventListener);
      this.cleanup.push(() => target.removeEventListener(type, f as EventListener));
    };
    listen(root, 'click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!b) return;
      const st = this.store.state;
      if (b.dataset.act === 'play') {
        if (this.playing) this.pause();
        else this.play();
      } else if (b.dataset.act === 'step') {
        this.step(STEP_DEG);
      } else if (b.dataset.sigma) {
        this.store.set({ sigma: Number(b.dataset.sigma) === 1 ? 1 : -1 });
      } else if (b.dataset.axis) {
        const axis = b.dataset.axis === 'time' ? 'time' : 'theta';
        this.store.set({ scope: { ...st.scope, axis } });
      }
    });
    listen(root, 'change', (e) => {
      const t = e.target as HTMLInputElement;
      const st = this.store.state;
      const k = t.dataset.scope as keyof ScopeSettings | undefined;
      if (k && k !== 'axis') {
        this.store.set({ scope: { ...st.scope, [k]: t.checked } });
      } else if (t === this.el.rpm) {
        const v = parseNumber(t.value);
        if (v > 0 && v <= 1e6) this.store.set({ rpm: v });
        else t.classList.add('bad');
      } else if ((t as unknown as HTMLSelectElement) === this.el.slow) {
        const v = Number(this.el.slow.value);
        if ((SLOWDOWNS as readonly number[]).includes(v)) this.store.set({ slowdown: v });
      }
    });
    listen(root, 'input', (e) => {
      if (e.target === this.el.angle) {
        this.pause();
        this.setTheta(degToRad(Number(this.el.angle.value)));
      }
    });
    listen(root, 'keydown', (e) => {
      const t = e.target as HTMLInputElement;
      if (e.key === 'Enter' && t === this.el.rpm) t.blur();
    });
    // Raccourcis : espace = lecture / pause, flèches = pas à pas (hors champs de saisie).
    listen(window, 'keydown', (e) => {
      const t = e.target;
      if ((t instanceof Element && t.closest('input, select, textarea, button, a')) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        if (this.playing) this.pause();
        else this.play();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const d = (e.shiftKey ? 10 : STEP_DEG) * (e.key === 'ArrowRight' ? 1 : -1);
        this.step(d);
      }
    });
  }
}
