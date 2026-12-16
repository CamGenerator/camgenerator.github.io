/**
 * Écran « Machine » (V7, bonus) : machine à dessiner. Une roue roule sur la feuille et fait tourner la
 * came par un renvoi d'angle (Z1 dents côté roue, Z2 côté came) ; le stylo au bout du suiveur trace la
 * position réelle du suiveur. Réglages à gauche, simulation au centre, dessin obtenu à droite.
 * Les calculs sont dans `src/core/drawingMachine.ts` ; l'animation ne fait que lire le tracé calculé.
 */

import { radToDeg } from '../core/angles';
import { boreOutline } from '../core/bore';
import { parseNumber } from '../core/csv';
import { fromU, lenShort, showU, toU, unitSymbol } from './units';
import {
  PAPERS,
  PAPER_IDS,
  advancePerTurn,
  paperSize,
  penTrace,
  planSheet,
  proposeGears,
  traceSvg,
  type SheetPlan,
  type Travel,
} from '../core/drawingMachine';
import { formatLength, formatNumber } from '../core/format';
import { followerSummary, zonesText } from './camText';
import { MachineView, sAt, type MachineScene } from './machineView';
import { downloadText } from './project';
import { CAM_KEYS, MACHINE_KEYS, defaultWheelD, teethOk, type EditorState, type Store } from './store';
import { FOOTER_HTML, topbarHtml } from './topbar';

type Field = 'machineWheelD' | 'machineZ1' | 'machineZ2' | 'machineTurns';
const FIELDS: Field[] = ['machineWheelD', 'machineZ1', 'machineZ2', 'machineTurns'];
/** Tours de came visés sur la feuille si rien n'est saisi */
const DEFAULT_TURNS = 2;
/** Durée d'un tour de came à l'écran (s) */
const PERIODS = [8, 4, 2, 1] as const;

function show(v: number): string {
  return String(Number(v.toPrecision(10))).replace('.', ',');
}

function field(key: Field, label: string, unit: string): string {
  return `<label class="cp-field"><span class="field-lbl">${label}</span>
    <span class="field"><input data-m="${key}" inputmode="decimal" autocomplete="off"><span class="unit">${unit}</span></span>
    <span class="field-note" data-note="${key}"></span></label>`;
}

interface Setup {
  travel: Travel;
  wheelD: number;
  z1: number;
  z2: number;
  gearsAuto: boolean;
  turnsTarget: number;
  L: number;
  plan: SheetPlan;
  scene: MachineScene;
}

export class MachinePage {
  private view: MachineView;
  private cur: Setup | null = null;
  private rafId = 0;
  private cleanup: (() => void)[] = [];
  /** Avance de la machine depuis le départ (mm) */
  private p = 0;
  private playing: boolean;
  private lastNow: number | null = null;
  private period: number = 4;
  private el: {
    root: HTMLElement;
    params: HTMLElement;
    checks: HTMLElement;
    play: HTMLButtonElement;
    progress: HTMLInputElement;
    readout: HTMLElement;
    speed: HTMLSelectElement;
    meta: HTMLElement;
  };

  constructor(
    host: HTMLElement,
    private store: Store,
  ) {
    document.title = 'Cam Generator — Machine à dessiner';
    this.playing = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const root = document.createElement('div');
    root.className = 'ed machine-page';
    root.innerHTML = `
      ${topbarHtml('machine')}
      <main class="cp-main mc-main">
        <section class="panel cp-params">
          <div class="panel-body" data-ref="params">
            <h3 class="section">Roue et engrenages</h3>
            ${field('machineWheelD', 'Diamètre de la roue D', unitSymbol())}
            <div class="cp-grid">
              ${field('machineZ1', 'Dents côté roue Z1', 'dents')}
              ${field('machineZ2', 'Dents côté came Z2', 'dents')}
            </div>
            ${field('machineTurns', 'Tours de came sur la feuille', 'tours')}
            <p class="hint">Champs vides : valeurs proposées. Un tour de roue fait tourner la came de Z1/Z2 tour ; la machine avance de L = π·D·Z2/Z1 par tour de came.</p>
            <h3 class="section">Feuille</h3>
            <div class="seg" role="group" aria-label="Format de la feuille">
              ${PAPER_IDS.map((id) => `<button data-paper="${id}">${PAPERS[id].label}</button>`).join('')}
            </div>
            <div class="seg mc-seg2" role="group" aria-label="Orientation de la feuille">
              <button data-land="1">Paysage</button><button data-land="0">Portrait</button>
            </div>
            <p class="hint" data-ref="paperNote"></p>
            <h3 class="section">Came et suiveur</h3>
            <p class="mc-cam" data-ref="camInfo"></p>
            <p class="hint">Vue de dessus : la came tourne à plat et le suiveur pousse le stylo perpendiculairement à l’avance. Un renvoi d’angle (engrenages coniques) relie l’axe des roues à celui de la came. Le stylo trace la position réelle du suiveur, lue sur le profil usiné : là où le suiveur ne peut pas suivre la loi, le dessin s’en écarte (en orange).</p>
          </div>
        </section>
        <section class="panel mc-sim">
          <div class="panel-head"><h2>Simulation</h2><span class="panel-meta" data-ref="meta"></span></div>
          <div class="canvas-wrap"><canvas data-ref="view" aria-label="Machine à dessiner vue de dessus : la feuille, le dessin et la machine"></canvas></div>
          <div class="an-controls">
            <button class="btn btn-p an-play" data-act="play" data-ref="play"></button>
            <button class="btn" data-act="restart" title="Remet la machine au départ (feuille blanche)">Recommencer</button>
            <label class="an-angle">Avance
              <input type="range" min="0" max="1000" step="1" value="0" data-ref="progress"></label>
            <label class="mc-speed">Vitesse
              <select class="kind-select" data-ref="speed">
                ${PERIODS.map((t) => `<option value="${t}">1 tour de came en ${t} s</option>`).join('')}
              </select></label>
          </div>
          <div class="an-controls an-controls-2"><span class="mono mc-read" data-ref="readout"></span></div>
        </section>
        <section class="panel cp-checks">
          <div class="panel-body" data-ref="checks"></div>
        </section>
      </main>
      ${FOOTER_HTML}`;
    host.appendChild(root);
    const q = <T extends HTMLElement>(ref: string) => root.querySelector<T>(`[data-ref="${ref}"]`)!;
    this.el = {
      root,
      params: q('params'),
      checks: q('checks'),
      play: q<HTMLButtonElement>('play'),
      progress: q<HTMLInputElement>('progress'),
      readout: q('readout'),
      speed: q<HTMLSelectElement>('speed'),
      meta: q('meta'),
    };
    this.el.speed.value = String(this.period);
    this.view = new MachineView(q<HTMLCanvasElement>('view'), this.requestRender);
    this.bind();
    this.refresh();
    this.cleanup.push(
      store.subscribe((_st, changed) => {
        if (
          changed.has('sketch') ||
          changed.has('D0') ||
          changed.has('sigma') ||
          CAM_KEYS.some((k) => changed.has(k)) ||
          MACHINE_KEYS.some((k) => changed.has(k))
        )
          this.refresh();
      }),
    );
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.cleanup.forEach((f) => f());
    this.view.dispose();
    this.el.root.remove();
  }

  // ---------- Calcul ----------

  /** Roue, engrenages, feuille et tracé (valeurs proposées pour ce qui est vide) ; null si la came n'est pas valable. */
  private compute(): Setup | null {
    const store = this.store;
    const st = store.state;
    const travel = store.travel();
    if (!travel) return null;
    const c = store.camAnalysis();
    const cfg = store.camConfig();
    const geo = store.camGeometry();
    const wheelD = st.machineWheelD ?? defaultWheelD(c.outerDiameter);
    if (!(wheelD > 0)) return null;
    const paper = paperSize(st.machinePaper, st.machineLandscape);
    const turnsTarget = st.machineTurns ?? DEFAULT_TURNS;
    const usable = paper.w - 2 * 0.05 * Math.min(paper.w, paper.h);
    const ratio = usable / turnsTarget / (Math.PI * wheelD); // Z2/Z1 visé
    const clampZ = (z: number) => Math.max(6, Math.min(400, z));
    let z1: number;
    let z2: number;
    if (st.machineZ1 !== null && st.machineZ2 !== null) {
      z1 = st.machineZ1;
      z2 = st.machineZ2;
    } else if (st.machineZ1 !== null) {
      z1 = st.machineZ1;
      z2 = clampZ(Math.round(ratio * z1));
    } else if (st.machineZ2 !== null) {
      z2 = st.machineZ2;
      z1 = clampZ(Math.round(z2 / ratio));
    } else {
      const g = proposeGears(wheelD, usable / turnsTarget);
      z1 = g.z1;
      z2 = g.z2;
    }
    const L = advancePerTurn(wheelD, z1, z2);
    const plan = planSheet(paper.w, paper.h, L, travel.sMin, travel.sMax);
    const length = plan.x1 - plan.x0;
    const trace = penTrace(travel.s, L, plan.x0, plan.y0, length);
    const law = penTrace(travel.law, L, plan.x0, plan.y0, length);
    const dev = Uint8Array.from(trace, (pt, i) => (Math.abs(pt.y - law[i].y) > travel.tol ? 1 : 0));
    const groove = store.grooveSolid();
    let rOut = groove ? groove.plateR : 0;
    for (const pt of geo.real) rOut = Math.max(rOut, Math.hypot(pt.x, pt.y));
    let maxE = 0;
    for (const v of store.lawAnalysis().derivs.d1) if (Number.isFinite(v)) maxE = Math.max(maxE, Math.abs(v));
    const bore = boreOutline(cfg.bore, cfg.thetaF);
    const scene: MachineScene = {
      w: paper.w,
      h: paper.h,
      margin: plan.margin,
      trace,
      law,
      dev,
      x0: plan.x0,
      y0: plan.y0,
      L,
      length,
      s: travel.s,
      sMin: travel.sMin,
      sMax: travel.sMax,
      wheelD,
      cam: {
        real: geo.real,
        outer: groove ? groove.outer : null,
        plateR: groove ? groove.plateR : null,
        bore: bore.length >= 3 ? bore : null,
        R0: cfg.R0,
        rOut,
        follower: cfg.follower,
        rg: cfg.rg,
        thetaF: cfg.thetaF,
        sigma: cfg.sigma,
        flatHalf: Math.max(1.1 * maxE, 0.25 * rOut),
      },
    };
    return { travel, wheelD, z1, z2, gearsAuto: st.machineZ1 === null || st.machineZ2 === null, turnsTarget, L, plan, scene };
  }

  private refresh(): void {
    this.cur = this.compute();
    if (this.cur) this.p = Math.min(this.p, this.cur.scene.length);
    this.syncParams();
    this.renderChecks();
    this.syncControls();
    this.requestRender();
  }

  // ---------- Animation ----------

  private requestRender = (): void => {
    if (!this.rafId) this.rafId = requestAnimationFrame(this.frame);
  };

  private frame = (now: number): void => {
    this.rafId = 0;
    const cur = this.cur;
    if (!cur) {
      this.view.drawEmpty('Came impossible : voir l’étape 2 (Came).');
      this.el.readout.textContent = '';
      return;
    }
    const sc = cur.scene;
    if (this.playing) {
      const dt = this.lastNow === null ? 0 : Math.min(0.1, (now - this.lastNow) / 1000);
      this.lastNow = now;
      this.p += (sc.L / this.period) * dt;
      if (this.p >= sc.length) {
        this.p = sc.length;
        this.playing = false;
        this.syncControls();
      }
    } else this.lastNow = null;
    this.view.draw(sc, this.p);
    const s = sAt(sc, this.p);
    const turn = this.p / sc.L;
    const theta = (turn - Math.floor(turn)) * 360;
    const Lfmt = (v: number) => formatLength(v, Math.max(sc.w, sc.h));
    this.el.readout.textContent = `θ ${formatNumber(theta, 1)}° · tour ${Math.min(Math.floor(turn) + 1, Math.ceil(sc.length / sc.L - 1e-9))} · avance ${Lfmt(this.p)} · s ${formatLength(s, Math.max(cur.travel.sMax - cur.travel.sMin, 1e-9))}`;
    if (document.activeElement !== this.el.progress) this.el.progress.value = String(Math.round((1000 * this.p) / sc.length));
    if (this.playing) this.requestRender();
  };

  private play(): void {
    const cur = this.cur;
    if (!cur || this.playing) return;
    if (this.p >= cur.scene.length - 1e-9) this.p = 0;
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

  private bind(): void {
    const root = this.el.root;
    root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') return this.playing ? this.pause() : this.play();
      if (act === 'restart') {
        this.p = 0;
        this.play();
        this.requestRender();
        return;
      }
      if (act === 'svg') return this.downloadSvg();
      const paper = t.closest<HTMLElement>('[data-paper]')?.dataset.paper;
      if (paper && paper in PAPERS) return this.store.set({ machinePaper: paper as EditorState['machinePaper'] });
      const land = t.closest<HTMLElement>('[data-land]')?.dataset.land;
      if (land) this.store.set({ machineLandscape: land === '1' });
    });
    root.addEventListener('change', (e) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement && t.dataset.m) this.commit(t.dataset.m as Field, t);
      if (t === this.el.speed) this.period = Number(this.el.speed.value) || 4;
    });
    this.el.progress.addEventListener('input', () => {
      if (!this.cur) return;
      this.pause();
      this.p = (Number(this.el.progress.value) / 1000) * this.cur.scene.length;
      this.requestRender();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      if (this.playing) this.pause();
      else this.play();
    };
    document.addEventListener('keydown', onKey);
    this.cleanup.push(() => document.removeEventListener('keydown', onKey));
  }

  private commit(key: Field, input: HTMLInputElement): void {
    const text = input.value.trim();
    input.classList.remove('bad');
    if (text === '') {
      this.store.set({ [key]: null } as Partial<EditorState>);
      return;
    }
    // Le Ø de roue est saisi dans l'unité du projet (gardé en mm).
    const v = key === 'machineWheelD' ? fromU(parseNumber(text)) : parseNumber(text);
    const ok = key === 'machineZ1' || key === 'machineZ2' ? teethOk(v) : v > 0;
    if (!ok) {
      input.classList.add('bad');
      return;
    }
    this.store.set({ [key]: v } as Partial<EditorState>);
  }

  private downloadSvg(): void {
    const cur = this.cur;
    if (!cur) return;
    const st = this.store.state;
    const sc = cur.scene;
    const d0 = String(Number(st.D0.toFixed(3)));
    const paper = `${PAPERS[st.machinePaper].label.replace(/\s+/g, '-')}${st.machineLandscape ? '' : '-portrait'}`;
    const title = `Dessin de la machine : came D0 ${lenShort(st.D0)}, roue ${lenShort(cur.wheelD)}, Z1 ${cur.z1} / Z2 ${cur.z2}`;
    downloadText(`dessin_D0-${d0}_${paper}.svg`, traceSvg(sc.trace, sc.w, sc.h, title), 'image/svg+xml');
  }

  // ---------- Affichage ----------

  private syncControls(): void {
    this.el.play.innerHTML = this.playing
      ? '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" fill="#fff"/><rect x="9.5" y="2" width="3.5" height="12" fill="#fff"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2 L14 8 L4 14 Z" fill="#fff"/></svg>';
    this.el.play.setAttribute('aria-label', this.playing ? 'Pause' : 'Lecture');
    this.el.play.title = this.playing ? 'Pause (espace)' : 'Lecture (espace)';
    const disabled = !this.cur;
    this.el.play.disabled = disabled;
    this.el.progress.disabled = disabled;
  }

  private syncParams(): void {
    const st = this.store.state;
    const cur = this.cur;
    const box = this.el.params;
    const fmt = (v: number) => formatNumber(v, v >= 100 ? 1 : v >= 10 ? 2 : 3).replace(/,?0+$/, '');
    const auto: Record<Field, string> = {
      machineWheelD: cur ? `auto : ${fmt(toU(cur.wheelD))}` : 'auto',
      machineZ1: cur ? `auto : ${cur.z1}` : 'auto',
      machineZ2: cur ? `auto : ${cur.z2}` : 'auto',
      machineTurns: `auto : ${DEFAULT_TURNS}`,
    };
    for (const key of FIELDS) {
      const input = box.querySelector<HTMLInputElement>(`[data-m="${key}"]`);
      if (!input) continue;
      if (document.activeElement !== input) {
        const v = st[key];
        input.value = v === null ? '' : key === 'machineWheelD' ? showU(v) : show(v);
        input.classList.remove('bad');
      }
      input.placeholder = auto[key];
    }
    const note = (key: Field, text: string) => {
      const n = box.querySelector<HTMLElement>(`[data-note="${key}"]`);
      if (n) n.textContent = text;
    };
    if (cur) {
      const L = (v: number) => formatLength(v, Math.max(cur.plan.w, cur.plan.h));
      note('machineWheelD', `un tour de roue = π·D = ${L(Math.PI * cur.wheelD)}`);
      note('machineZ1', cur.gearsAuto ? 'proposé' : '');
      note('machineZ2', cur.gearsAuto ? 'proposé' : '');
      note('machineTurns', `tracé : ${formatNumber(cur.plan.turns, 2)} tours (dents entières)`);
    } else for (const k of FIELDS) note(k, '');
    box.querySelectorAll<HTMLButtonElement>('[data-paper]').forEach((b) => b.classList.toggle('on', b.dataset.paper === st.machinePaper));
    box.querySelectorAll<HTMLButtonElement>('[data-land]').forEach((b) => b.classList.toggle('on', (b.dataset.land === '1') === st.machineLandscape));
    const { w, h } = paperSize(st.machinePaper, st.machineLandscape);
    const pn = box.querySelector<HTMLElement>('[data-ref="paperNote"]');
    const P = (v: number) => String(Number(toU(v).toPrecision(4))).replace('.', ',');
    if (pn) pn.textContent = `${P(w)} × ${P(h)} ${unitSymbol()}, marges ${P(0.05 * Math.min(w, h))} ${unitSymbol()} ; le dessin part de la marge de gauche, centré en hauteur.`;
    const ci = box.querySelector<HTMLElement>('[data-ref="camInfo"]');
    if (ci) ci.innerHTML = `Came D0 ${formatLength(st.D0, st.D0)}, ${followerSummary(st)} · <a href="#/came">réglages ›</a>`;
    this.el.meta.textContent = cur ? `${PAPERS[st.machinePaper].label} ${st.machineLandscape ? 'paysage' : 'portrait'} · Z1 ${cur.z1} / Z2 ${cur.z2}` : '';
  }

  private renderChecks(): void {
    const cur = this.cur;
    const box = this.el.checks;
    if (!cur) {
      box.innerHTML = `<h3 class="section">Vérifications</h3><div class="cp-lines"><div class="errline">La came n’est pas valable (profil impossible) : voir l’étape 2, Came.</div></div>`;
      return;
    }
    const st = this.store.state;
    const cfg = this.store.camConfig();
    const c = this.store.camAnalysis();
    const t = cur.travel;
    const plan = cur.plan;
    const L = (v: number) => formatLength(v, Math.max(plan.w, plan.h));
    const Ls = (v: number) => formatLength(v, Math.max(t.sMax - t.sMin, Math.abs(v), 1e-9));
    const deg = (rad: number) => `${formatNumber(radToDeg(rad), 1)}°`;
    const kv = (k: string, v: string) => `<div class="kv"><span>${k}</span><span class="v">${v}</span></div>`;
    const parts: string[] = ['<h3 class="section">Dessin obtenu</h3>'];
    parts.push(kv('Avance par tour de came L', L(cur.L)));
    parts.push(kv('Rapport Z1 / Z2', `${cur.z1} / ${cur.z2} = ${formatNumber(cur.z1 / cur.z2, 3)} tour de came par tour de roue`));
    parts.push(kv('En largeur', `${formatLength(cur.L / 360, cur.L / 360)} par degré de came`));
    parts.push(kv('En hauteur', '1:1 (le stylo suit le suiveur)'));
    parts.push(kv('Longueur tracée', `${L(cur.scene.length)} · ${formatNumber(plan.turns, 2)} tours`));
    parts.push(kv('Hauteur du tracé', Ls(plan.height)));
    const lines: string[] = [];
    if (plan.turns < 1)
      lines.push(
        `<div class="warnline">Moins d’un tour de came sur la feuille (${formatNumber(plan.turns, 2)}) : le dessin ne montre qu’une partie de la loi. Augmentez Z1, réduisez Z2 ou la roue, ou prenez une feuille plus longue.</div>`,
      );
    else lines.push(`<div class="checkline">${formatNumber(plan.turns, 2)} tours de came sur la feuille</div>`);
    if (!plan.fits)
      lines.push(
        `<div class="errline">Le tracé (${Ls(plan.height)} de haut) dépasse la hauteur utile de la feuille (${L(plan.room)}) : feuille plus grande ou en portrait, ou course plus petite.</div>`,
      );
    else lines.push(`<div class="checkline">Le tracé tient dans la hauteur de la feuille (${Ls(plan.height)} ≤ ${L(plan.room)})</div>`);
    if (t.zones.length) {
      const play = cfg.groove && cfg.groove.clearance > 0 ? ` Le jeu j = ${Ls(cfg.groove.clearance)} laisse le galet flotter de ± j/2 entre les parois.` : '';
      lines.push(
        `<div class="warnline">Le dessin s’écarte de la loi de ${Ls(t.maxDev)} au plus (à θ = ${deg(t.maxDevTheta)}), en orange : θ = ${zonesText(t.zones)}. Le suiveur ne peut pas y suivre la loi (galet trop gros, arête, rebroussement, saut ; dans une rainure, paroi qui ne le tient plus).${play}</div>`,
      );
    } else lines.push(`<div class="checkline">Le dessin reproduit la loi partout (écart ≤ ${Ls(Math.max(t.maxDev, 0))})</div>`);
    if (cfg.groove) lines.push('<div class="checkline">Came à rainure : le stylo est tenu dans les deux sens, sans ressort</div>');
    else
      lines.push(
        `<div class="warnline">Sans rainure, un ressort (ou un élastique) doit plaquer le suiveur sur la came.${cfg.follower === 'roller' ? ' La case « Came à rainure » de l’étape Came évite le ressort.' : ' Avec un galet, la came à rainure évite le ressort.'}</div>`,
      );
    if (cfg.follower !== 'flat' && c.maxAlpha > cfg.alphaMax)
      lines.push(
        `<div class="warnline">Angle de pression max ${deg(c.maxAlpha)} au-dessus de la limite de ${deg(cfg.alphaMax)} : la came force sur le suiveur, la machine peut patiner (voir l’étape Came).</div>`,
      );
    parts.push(`<h3 class="section">Vérifications</h3><div class="cp-lines">${lines.join('')}</div>`);
    parts.push('<button class="btn btn-p mc-dl" data-act="svg">Télécharger le dessin (SVG, taille réelle)</button>');
    parts.push(
      `<p class="small muted">Feuille ${PAPERS[st.machinePaper].label} ${st.machineLandscape ? 'paysage' : 'portrait'} à la taille réelle : imprimée à 100 %, on peut la comparer au vrai dessin de la machine.</p>`,
    );
    box.innerHTML = parts.join('');
  }
}
