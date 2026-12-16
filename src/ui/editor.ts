/**
 * Éditeur : onglets de saisie à gauche, graphe s(θ) (avec sa barre d'outils) au centre,
 * came en direct à droite. V2 : outils de dessin, segments typés, annuler / rétablir.
 * V2b : onglets Fonction (math.js), Lois standards, Points imposés (interpolation, sauts).
 * (L'onglet Photo, bonus de la V2b, a été retiré en V5b.)
 */

import type { LawAnalysis } from '../core/analysis';
import { TWO_PI, degToRad, radToDeg } from '../core/angles';
import { csvLengthUnit, lawToCsv, parseLawCsv, parseNumber, sketchCsvPoints } from '../core/csv';
import { UNITS } from '../core/exporters';
import { checkExpr, compileExpr } from '../core/expr';
import { pointInLargestGap } from '../core/editing';
import { formatLength, formatNumber } from '../core/format';
import { canRedo, canUndo, pushState, redo, undo, type History } from '../core/history';
import { LAW_KINDS, LAW_LABELS, LAW_NOTES, lawCoefficients, type LawKind } from '../core/laws';
import { DEMO_EXAMPLE, DEMO_LIFT, FN_EXAMPLES, LAW_EXAMPLE } from '../core/examples';
import {
  addPoint,
  c1Issues,
  deleteEdge,
  edgeEnds,
  effectiveKind,
  emptySketch,
  isAuto,
  isComplete,
  insertEdge,
  interpolationOf,
  jumpTo,
  largestGap,
  removeNode,
  rightValue,
  sRangeOf,
  setAutoClose,
  setEdge,
  setEdgeKind,
  setInterpolation,
  setJump,
  setNode,
  setNodeC1,
  sketchFromPoints,
  type Edge,
  type EdgeKind,
  type Sketch,
  type SmoothMethod,
} from '../core/sketch';
import { CamView } from './camView';
import { edgeColor } from './canvas';
import { GraphView, TOOL_HINTS } from './graphView';
import { CAM_KEYS, type EditorState, type Selection, type Store, type Tool } from './store';
import { followerSummary, lackText, zonesText } from './camText';
import { helpBtn } from './help';
import { FOOTER_HTML, rememberEditorTab, topbarHtml } from './topbar';
import { toast } from './project';
import { fromU, lenShort, perMm, showU, toU, uDecimals, unit, unitOfScale, unitSymbol } from './units';

export type TabId = 'fonction' | 'dessin' | 'points' | 'lois';

const TABS: { id: TabId; label: string; soon?: string }[] = [
  { id: 'dessin', label: 'Dessin' },
  { id: 'fonction', label: 'Fonction' },
  { id: 'points', label: 'Points imposés' },
  { id: 'lois', label: 'Lois standards' },
];

export function isTab(x: string | undefined): x is TabId {
  return TABS.some((t) => t.id === x);
}

/** Outils : raccourci clavier, nom, icône (SVG 20×20). */
const TOOLS: { id: Tool; key: string; label: string; icon: string }[] = [
  {
    id: 'select',
    key: 'V',
    label: 'Sélection',
    icon: '<path d="M5 3 L5 16 L8.5 12.5 L11 18 L13 17 L10.5 11.5 L15 11.5 Z" fill="currentColor"/>',
  },
  {
    id: 'point',
    key: 'P',
    label: 'Point',
    icon: '<circle cx="10" cy="10" r="3.5" fill="currentColor"/><path d="M10 2v4M10 14v4M2 10h4M14 10h4" stroke="currentColor" stroke-width="1.5"/>',
  },
  {
    id: 'line',
    key: 'L',
    label: 'Ligne',
    icon: '<path d="M3 16 L17 4" stroke="currentColor" stroke-width="2"/><circle cx="3" cy="16" r="2" fill="currentColor"/><circle cx="17" cy="4" r="2" fill="currentColor"/>',
  },
  {
    id: 'arc',
    key: 'A',
    label: 'Arc',
    icon: '<path d="M3 16 A 8.5 8.5 0 0 1 17 16" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="3" cy="16" r="2" fill="currentColor"/><circle cx="17" cy="16" r="2" fill="currentColor"/>',
  },
  {
    id: 'spline',
    key: 'S',
    label: 'Spline',
    icon: '<path d="M3 16 C 9 16, 11 4, 17 4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 16 H8 M17 4 H12" stroke="#D73333" stroke-width="1.2"/><rect x="7" y="14.5" width="3" height="3" fill="#D73333"/><rect x="10" y="2.5" width="3" height="3" fill="#D73333"/>',
  },
  {
    id: 'dwell',
    key: 'D',
    label: 'Palier',
    icon: '<path d="M2 15 L6 8 H14 L18 15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/><path d="M6 8 H14" stroke="currentColor" stroke-width="2.5"/>',
  },
];

const KIND_LABELS: Record<EdgeKind, string> = {
  line: 'Ligne',
  arc: 'Arc de cercle',
  spline: 'Spline (Bézier)',
  dwell: 'Palier (s constant)',
  law: 'Loi standard',
  smooth: 'Interpolation lissée',
  expr: 'Fonction s(θ)',
  gap: 'Vide (non défini)',
};

const KIND_SHORT: Record<EdgeKind, string> = {
  line: 'ligne',
  arc: 'arc',
  spline: 'spline',
  dwell: 'palier',
  law: 'loi',
  smooth: 'lissé',
  expr: 'fonction',
  gap: 'vide',
};

const LAW_SHORT: Record<LawKind, string> = {
  harmonic: 'harmonique',
  cycloidal: 'cycloïdale',
  poly345: '3-4-5',
  poly4567: '4-5-6-7',
};

const SMOOTH_LABELS: Record<SmoothMethod, string> = {
  cubic: 'Spline cubique C2',
  pchip: 'PCHIP',
};

/** Choix du menu « Type » : les lois et les interpolations ont un choix chacune. */
function edgeChoice(edge: Edge): string {
  if (edge.kind === 'law') return `law:${edge.law}`;
  if (edge.kind === 'smooth') return `smooth:${edge.method}`;
  return edge.kind;
}

/** Nom complet d'un segment. */
function edgeLabel(edge: Edge): string {
  if (edge.kind === 'law') return LAW_LABELS[edge.law] + (edge.u0 !== undefined ? ' (partie)' : '');
  if (edge.kind === 'smooth') return SMOOTH_LABELS[edge.method];
  if (edge.kind === 'expr') return 'Fonction';
  return KIND_LABELS[edge.kind].replace(/ \(.*\)/, '');
}

/** Nom court (colonne « puis » du tableau). */
function edgeShort(edge: Edge): string {
  if (edge.kind === 'law') return LAW_SHORT[edge.law];
  if (edge.kind === 'smooth') return edge.method === 'cubic' ? 'spline C2' : 'PCHIP';
  return KIND_SHORT[edge.kind];
}

type LawChoice = LawKind | 'uniform' | 'dwell';

const LAW_CHOICES: { id: LawChoice; label: string }[] = [
  { id: 'uniform', label: 'Uniforme (vitesse constante)' },
  ...LAW_KINDS.map((k) => ({ id: k as LawChoice, label: LAW_LABELS[k] })),
  { id: 'dwell', label: 'Palier (s constant)' },
];

const SWEEP_MS = 300;
const SWEEP_FULL_MS = 700;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export class Editor {
  private graph: GraphView;
  private cam: CamView;
  private rafId = 0;
  private tab: TabId = 'dessin';
  /** Annuler / rétablir : gardé dans le store (il survit au passage par l'écran Came). */
  private get history(): History<Sketch> {
    return this.store.history;
  }
  private set history(h: History<Sketch>) {
    this.store.history = h;
  }
  /** Vrai pendant un glissement (le croquis affiché n'est pas encore dans l'historique) */
  private gesture = false;
  /** Formulaire de l'onglet Fonction (texte tel que tapé) */
  private fnForm = { expr: '20*(1-cos(theta))', deg: true, from: '0', to: '360' };
  /** Formulaire de l'onglet Lois standards */
  private lawForm: { law: LawChoice; ta: string; tb: string; sa: string; sb: string } = {
    law: 'poly345',
    ta: '0',
    tb: '120',
    sa: '0',
    sb: '10',
  };
  private cleanup: (() => void)[] = [];
  private el: {
    root: HTMLElement;
    tabs: HTMLElement;
    input: HTMLElement;
    readout: HTMLElement;
    toolHint: HTMLElement;
    toolbar: HTMLElement;
    undo: HTMLButtonElement;
    redo: HTMLButtonElement;
    snapGrid: HTMLInputElement;
    snapEnds: HTMLInputElement;
    infos: HTMLElement;
    d0: HTMLInputElement;
    r0Note: HTMLElement;
    sense: HTMLElement;
    camMeta: HTMLElement;
  };

  constructor(
    host: HTMLElement,
    private store: Store,
  ) {
    document.title = 'Cam Generator — Éditeur';
    const root = document.createElement('div');
    root.className = 'ed';
    root.innerHTML = `
      ${topbarHtml('loi')}
      <div class="tabs" role="tablist"></div>
      <main class="ed-main">
        <section class="panel input-panel"><div class="panel-body" data-ref="input"></div></section>
        <section class="panel graph-panel">
          <div class="panel-head">
            <h2>Loi de déplacement s(θ)</h2>
            <span class="head-tools">
              <button class="btn btn-small" data-act="undo" data-ref="undo" title="Annuler (Ctrl+Z)">↶ Annuler</button>
              <button class="btn btn-small" data-act="redo" data-ref="redo" title="Rétablir (Ctrl+Y)">↷ Rétablir</button>
            </span>
          </div>
          <div class="graph-body">
            <div class="toolbar" role="toolbar" aria-label="Outils de dessin" data-ref="toolbar">
              ${TOOLS.map(
                (t) => `<button class="tool" data-tool="${t.id}" title="${t.label} (${t.key})" aria-label="${t.label}">
                  <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${t.icon}</svg><span>${t.label}</span></button>`,
              ).join('')}
            </div>
            <div class="canvas-wrap"><canvas data-ref="graph" aria-label="Graphe de la loi s(θ)"></canvas></div>
          </div>
          <div class="statusbar">
            <span class="readout" data-ref="readout">&nbsp;</span>
          </div>
          <div class="statusbar statusbar-2">
            <span>Accroche :</span>
            <label class="inline-check"><input type="checkbox" data-ref="snapGrid"> grille</label>
            <label class="inline-check"><input type="checkbox" data-ref="snapEnds"> extrémités</label>
            <span class="muted">Utiliser l’outil<button type="button" class="help-q" data-help="tool" data-ref="toolHint" aria-label="Aide : utiliser l’outil">?</button></span>
            <span class="muted">Se déplacer${helpBtn('graphControls')}</span>
            <button class="btn btn-small" data-act="fit">Recadrer</button>
          </div>
        </section>
        <section class="panel cam-panel">
          <div class="panel-head"><h2>Came</h2><span class="panel-meta"><span data-ref="camMeta"></span> · <a href="#/came">réglages ›</a></span></div>
          <div class="cam-settings">
            <div>
              <label class="field-lbl" for="d0">Diamètre de base D0${helpBtn('D0')}</label>
              <div class="field"><input id="d0" data-ref="d0" inputmode="decimal" autocomplete="off"><span class="unit">${unitSymbol()}</span></div>
              <div class="field-note" data-ref="r0note"></div>
            </div>
            <div>
              <span class="field-lbl">Sens de rotation</span>
              <div class="sense-row"><span class="sense-val" data-ref="sense"></span>
                <button class="btn btn-small" data-act="flip">Inverser le sens</button></div>
            </div>
          </div>
          <div class="canvas-wrap"><canvas data-ref="cam" aria-label="Aperçu de la came"></canvas></div>
          <div class="infos" data-ref="infos"></div>
          <div class="ed-next">
            <a class="btn btn-p cp-next" href="#/came">Suivant : régler la came →</a>
            <a class="cp-bonus" href="#/animation">Plus : voir la came tourner ›</a>
          </div>
        </section>
      </main>
      ${FOOTER_HTML}`;
    host.appendChild(root);

    const q = <T extends HTMLElement>(ref: string) => root.querySelector<T>(`[data-ref="${ref}"]`)!;
    this.el = {
      root,
      tabs: root.querySelector('.tabs')!,
      input: q('input'),
      readout: q('readout'),
      toolHint: q('toolHint'),
      toolbar: q('toolbar'),
      undo: q<HTMLButtonElement>('undo'),
      redo: q<HTMLButtonElement>('redo'),
      snapGrid: q<HTMLInputElement>('snapGrid'),
      snapEnds: q<HTMLInputElement>('snapEnds'),
      infos: q('infos'),
      d0: q<HTMLInputElement>('d0'),
      r0Note: q('r0note'),
      sense: q('sense'),
      camMeta: q('camMeta'),
    };

    this.graph = new GraphView(
      q<HTMLCanvasElement>('graph'),
      this.store,
      {
        live: (sk, selection) => {
          this.gesture = true;
          this.store.set(selection === undefined ? { sketch: sk } : { sketch: sk, selection });
        },
        endGesture: () => this.endGesture(),
        commit: (sk, opts) => this.commit(sk, opts),
        select: (sel) => this.store.set({ selection: sel }),
        hover: (t) => this.store.set({ hoverTheta: t }),
      },
      this.requestRender,
      (text) => {
        this.el.readout.textContent = text || ' ';
      },
    );
    this.cam = new CamView(q<HTMLCanvasElement>('cam'), this.store, this.requestRender, {
      segmentColors: true,
      zoomable: false,
      onCamHover: (t) => this.store.set({ camHoverTheta: t }),
    });

    this.bindStatic();
    this.cleanup.push(this.store.subscribe((st, changed) => this.onChange(st, changed)));
    this.renderTabs();
    this.renderInput();
    this.renderTools();
    this.renderSettings();
    this.renderInfos();
    this.renderUndo();
    this.graph.fit();
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.cleanup.forEach((f) => f());
    this.graph.dispose();
    this.cam.dispose();
    this.el.root.remove();
  }

  setTab(tab: TabId): void {
    if (tab === this.tab && this.el.input.childElementCount > 0) return;
    this.tab = tab;
    rememberEditorTab(tab);
    this.el.root.querySelector('.steps a[href^="#/editeur"]')?.setAttribute('href', `#/editeur/${tab}`);
    this.renderTabs();
    this.renderInput();
  }

  // ---------- Historique ----------

  /** Valide un nouveau croquis : étape d'annulation + balayage de la came. */
  private commit(sk: Sketch, opts: { selection?: Selection; sweep?: [number, number]; full?: boolean } = {}): void {
    const old = this.store.state.sketch;
    this.gesture = false;
    if (sk === old && opts.selection === undefined) return;
    this.history = pushState(this.history, sk);
    const patch: Partial<EditorState> = { sketch: sk };
    if (opts.selection !== undefined) patch.selection = opts.selection;
    if (opts.sweep || opts.full) {
      const [from, to] = opts.sweep ?? [0, TWO_PI];
      const full = opts.full || to - from >= TWO_PI - 1e-9;
      patch.sweep = { from, to, old, start: performance.now(), duration: full ? SWEEP_FULL_MS : SWEEP_MS };
    }
    this.store.set(patch);
    this.renderUndo();
  }

  private endGesture(): void {
    if (!this.gesture) return;
    this.gesture = false;
    const sk = this.store.state.sketch;
    if (sk !== this.history.present) {
      this.history = pushState(this.history, sk);
      this.renderUndo();
    }
  }

  private undoRedo(dir: -1 | 1): void {
    if (this.gesture) return;
    const h = dir < 0 ? undo(this.history) : redo(this.history);
    if (h === this.history) return;
    this.history = h;
    this.graph.cancelDraft();
    this.store.set({ sketch: h.present, selection: this.validSelection(this.store.state.selection, h.present) });
    this.renderUndo();
  }

  private validSelection(sel: Selection, sk: Sketch): Selection {
    if (!sel) return null;
    return sel.index < sk.nodes.length ? sel : null;
  }

  // ---------- Rendu ----------

  private requestRender = (): void => {
    if (!this.rafId) this.rafId = requestAnimationFrame(this.frame);
  };

  private frame = (now: number): void => {
    this.rafId = 0;
    this.graph.draw();
    if (this.cam.draw(now)) this.requestRender();
  };

  private onChange(_st: EditorState, changed: ReadonlySet<keyof EditorState>): void {
    this.requestRender();
    if (changed.has('sketch') || changed.has('selection')) this.renderDynamic();
    const camChanged = CAM_KEYS.some((k) => changed.has(k));
    if (changed.has('sketch') || changed.has('D0') || changed.has('sigma') || camChanged) this.renderInfos();
    if (changed.has('D0') || changed.has('sigma') || camChanged) this.renderSettings();
    if (changed.has('tool') || changed.has('snapGrid') || changed.has('snapEnds')) this.renderTools();
    if (changed.has('defaultC1') || changed.has('sketch')) this.renderOptions();
    if (changed.has('messages')) this.renderMessages();
  }

  private analysis(): LawAnalysis {
    return this.store.lawAnalysis();
  }


  private renderTabs(): void {
    this.el.tabs.innerHTML = TABS.map(
      (t) =>
        `<button class="tab${t.id === this.tab ? ' on' : ''}" role="tab" aria-selected="${t.id === this.tab}" data-tab="${t.id}">${t.label}${
          t.soon ? `<span class="soon">${t.soon}</span>` : ''
        }</button>`,
    ).join('');
  }

  private renderTools(): void {
    const st = this.store.state;
    this.el.toolbar.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => {
      const on = b.dataset.tool === st.tool;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    // Aide de l'outil choisi, dans le « ? » de la barre du bas (une ligne par geste).
    const tool = TOOLS.find((t) => t.id === st.tool);
    this.el.toolHint.dataset.helpTitle = `Outil ${tool ? tool.label : ''}`;
    this.el.toolHint.dataset.helpLines = TOOL_HINTS[st.tool]
      .split(' · ')
      .map((l) => l.charAt(0).toUpperCase() + l.slice(1) + '.')
      .join('|');
    this.el.snapGrid.checked = st.snapGrid;
    this.el.snapEnds.checked = st.snapEnds;
    const hint = this.el.input.querySelector<HTMLElement>('[data-ref="toolhelp"]');
    if (hint) hint.innerHTML = this.toolHelp();
  }

  private renderUndo(): void {
    this.el.undo.disabled = !canUndo(this.history);
    this.el.redo.disabled = !canRedo(this.history);
  }

  private toolHelp(): string {
    const t = TOOLS.find((x) => x.id === this.store.state.tool)!;
    return `<strong>${t.label}</strong> (touche ${t.key}) : ${escapeHtml(TOOL_HINTS[t.id])}.`;
  }

  private optionsHtml(): string {
    return `
      <label class="check"><input type="checkbox" data-opt="autoClose"> Fermeture automatique (ligne pointillée du dernier nœud vers le premier)</label>
      <label class="check"><input type="checkbox" data-opt="defaultC1"> Nouvelles jonctions tangentes (C1)</label>`;
  }

  private renderOptions(): void {
    const st = this.store.state;
    const a = this.el.input.querySelector<HTMLInputElement>('[data-opt="autoClose"]');
    const c = this.el.input.querySelector<HTMLInputElement>('[data-opt="defaultC1"]');
    if (a) a.checked = st.sketch.autoClose;
    if (c) c.checked = st.defaultC1;
  }

  private renderInput(): void {
    const box = this.el.input;
    if (this.tab === 'dessin') {
      box.innerHTML = `
        <h3 class="section">Dessin</h3>
        <p class="hint tool-help" data-ref="toolhelp">${this.toolHelp()}</p>
        <div class="selbox" data-ref="selbox"></div>
        <h3 class="section">Options</h3>
        ${this.optionsHtml()}
        <h3 class="section" style="margin-top:12px">Segments</h3>
        <div class="seglist" data-ref="seglist"></div>
        <div class="btn-row">
          <button class="btn" data-act="example">Charger l’exemple</button>
          <button class="btn" data-act="clear">Tout effacer</button>
        </div>
        <div class="msgs" data-ref="msgs"></div>`;
    } else if (this.tab === 'points') {
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <h3 class="section" style="border:0;margin:0;padding:0">Points imposés</h3>
          <button class="btn btn-small" data-act="add">+ Ajouter</button>
        </div>
        <label class="field-lbl">Interpolation entre les points
          <select class="kind-select" data-ref="interp">
            <option value="linear">Linéaire</option>
            <option value="cubic">Spline cubique périodique (lisse, C2)</option>
            <option value="pchip">PCHIP (monotone, sans dépassement)</option>
          </select></label>
        <div class="pts-wrap"><table class="pts">
          <thead><tr><th class="idx">#</th><th>θ (°)</th><th>s (${unitSymbol()})</th><th class="kind">puis</th><th class="del"></th></tr></thead>
          <tbody data-ref="tbody"></tbody>
        </table></div>
        <p class="hint">La courbe passe exactement par les points. <strong>Saut</strong> (chute brutale) : tapez un θ déjà présent, ou remplissez « s après » d’un nœud dans l’onglet <button class="linkbtn" data-tab="dessin">Dessin</button>.</p>
        ${this.optionsHtml()}
        <div class="btn-row">
          <button class="btn" data-act="import">Importer CSV</button>
          <button class="btn" data-act="export">Exporter CSV</button>
        </div>
        <div class="btn-row">
          <button class="btn" data-act="example">Charger l’exemple</button>
          <button class="btn" data-act="clear">Tout effacer</button>
        </div>
        <p class="hint">CSV : deux colonnes θ (°) et s (${unitSymbol()}, ou l’unité annoncée par l’en-tête : s_mm, s_cm…), séparées par « , », « ; » ou une tabulation. Deux lignes au même θ = saut. Vous pouvez aussi glisser un fichier ici.</p>
        <div class="msgs" data-ref="msgs"></div>
        <input type="file" accept=".csv,.txt,text/csv,text/plain" data-ref="file" hidden>`;
    } else if (this.tab === 'fonction') {
      this.prefillFn();
      const f = this.fnForm;
      box.innerHTML = `
        <h3 class="section">Fonction s(θ)</h3>
        <div class="unit-row"><span class="field-lbl" style="margin:0">θ dans l’expression en</span>
          <label class="inline-check"><input type="radio" name="fnunit" value="deg"${f.deg ? ' checked' : ''}> degrés</label>
          <label class="inline-check"><input type="radio" name="fnunit" value="rad"${f.deg ? '' : ' checked'}> radians</label></div>
        <label class="field-lbl">s(θ) =
          <div class="field"><input class="mono" data-fn="expr" value="${escapeHtml(f.expr)}" spellcheck="false" autocomplete="off"><span class="unit">${unitSymbol()}</span></div></label>
        <div class="sel-fields">
          <label class="field-lbl">de θ (°)<div class="field"><input data-fn="from" value="${escapeHtml(f.from)}" inputmode="decimal"></div></label>
          <label class="field-lbl">à θ (°)<div class="field"><input data-fn="to" value="${escapeHtml(f.to)}" inputmode="decimal"></div></label>
        </div>
        <div class="fn-check small" data-ref="fncheck"></div>
        <div class="btn-row"><button class="btn btn-p" data-act="fnadd">Ajouter sur le graphe</button></div>
        <p class="hint">Variable : <span class="mono">theta</span> (ou θ, t, x). Fonctions : sin, cos, tan, sqrt, exp, log, abs, min, max, ^.
          Condition : <span class="mono">theta &lt; 90 ? 10 : 20</span>. Constantes : pi, e.
          En degrés, sin, cos et tan prennent des degrés (comme une calculatrice en mode DEG).
          Un morceau remplace ce qui était tracé sur son intervalle ; les morceaux s’enchaînent par intervalles de θ.</p>
        <h3 class="section">Morceaux</h3>
        <div data-ref="fnlist"></div>
        <h3 class="section">Exemples</h3>
        <div class="examples">${FN_EXAMPLES.map((ex, k) => `<button class="linkbtn" data-fnex="${k}">${escapeHtml(ex.label)}</button>`).join('')}</div>
        <div class="msgs" data-ref="msgs"></div>`;
      this.renderFnCheck();
    } else if (this.tab === 'lois') {
      this.prefillLaw();
      const f = this.lawForm;
      box.innerHTML = `
        <h3 class="section">Loi standard</h3>
        <label class="field-lbl">Loi
          <select class="kind-select" data-law="law">${LAW_CHOICES.map(
            (c) => `<option value="${c.id}"${c.id === f.law ? ' selected' : ''}>${c.label}</option>`,
          ).join('')}</select></label>
        <div class="sel-fields">
          <label class="field-lbl">θ début (°)<div class="field"><input data-law="ta" value="${escapeHtml(f.ta)}" inputmode="decimal"></div></label>
          <label class="field-lbl">θ fin (°)<div class="field"><input data-law="tb" value="${escapeHtml(f.tb)}" inputmode="decimal"></div></label>
          <label class="field-lbl">s début (${unitSymbol()})<div class="field"><input data-law="sa" value="${escapeHtml(f.sa)}" inputmode="decimal"></div></label>
          <label class="field-lbl">s fin (${unitSymbol()})<div class="field"><input data-law="sb" value="${escapeHtml(f.sb)}" inputmode="decimal"${f.law === 'dwell' ? ' disabled' : ''}></div></label>
        </div>
        <div class="hint" data-ref="lawnote"></div>
        <div class="btn-row">
          <button class="btn btn-p" data-act="lawadd">Ajouter sur le graphe</button>
          <button class="btn btn-small" data-act="lawfill" title="Reprendre θ et s du segment sélectionné (ou du plus grand vide)">Reprendre la sélection</button>
        </div>
        <p class="hint">Les lois partent et arrivent à vitesse nulle : elles s’enchaînent sans choc avec des paliers.
          Elles se combinent avec le dessin, les fonctions et les points, par intervalles de θ.</p>
        <h3 class="section">Exemple</h3>
        <button class="linkbtn" data-act="lawex">Came de moteur : levée ${lenShort(10)} sur 120° (3-4-5), repos, retour, D0 = ${lenShort(36)}</button>
        <div class="msgs" data-ref="msgs"></div>`;
      this.renderLawNote();
    }
    this.renderOptions();
    this.renderDynamic(true);
    this.renderMessages();
  }

  // ---------- Onglet Fonction ----------

  /** Intervalle proposé : le plus grand vide (ou tout le tour). */
  private prefillFn(): void {
    const g = largestGap(this.store.state.sketch);
    if (!g) return;
    this.fnForm.from = formatNumber(radToDeg(g.ta), 2);
    this.fnForm.to = formatNumber(radToDeg(g.tb), 2);
  }

  /** Lit et vérifie le formulaire Fonction. */
  private readFn(): { ok: true; ta: number; tb: number; expr: string; deg: boolean } | { ok: false; error: string } {
    const f = this.fnForm;
    const c = compileExpr(f.expr, f.deg);
    if (!c.ok) return c;
    const a = parseNumber(f.from);
    const b = parseNumber(f.to);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { ok: false, error: 'Intervalle illisible : tapez θ début et θ fin en degrés.' };
    if (a < 0 || b > 360 || b - a < 0.01)
      return { ok: false, error: 'Il faut 0° ≤ θ début < θ fin ≤ 360° (un intervalle qui passe par 0° se fait en deux morceaux).' };
    const ta = degToRad(a);
    const tb = degToRad(b);
    const chk = checkExpr(f.expr, f.deg, ta, tb);
    if (!chk.ok) return chk;
    return { ok: true, ta, tb, expr: f.expr.trim(), deg: f.deg };
  }

  private renderFnCheck(): void {
    const box = this.el.input.querySelector<HTMLElement>('[data-ref="fncheck"]');
    if (!box) return;
    const r = this.readFn();
    if (!r.ok) {
      box.innerHTML = `<span class="warn-text">${escapeHtml(r.error)}</span>`;
      return;
    }
    const c = compileExpr(r.expr, r.deg);
    if (!c.ok) return;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k <= 400; k++) {
      const v = c.fn(r.ta + ((r.tb - r.ta) * k) / 400);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    // Valeurs de l'expression dans l'unité du projet, ramenées en mm pour l'affichage.
    const mm = (v: number) => formatLength(fromU(v), fromU(Math.max(Math.abs(lo), Math.abs(hi), 1e-9)));
    box.innerHTML = `<span class="ok-text">✓ Définie et finie sur [${formatNumber(radToDeg(r.ta), 1)}°, ${formatNumber(radToDeg(r.tb), 1)}°]</span> ·
      s(début) = ${mm(c.fn(r.ta))}, s(fin) = ${mm(c.fn(r.tb))}, de ${mm(lo)} à ${mm(hi)}.`;
  }

  private renderFnList(list: HTMLElement): void {
    const sk = this.store.state.sketch;
    const rows = sk.edges
      .map((edge, i) => {
        if (edge.kind !== 'expr') return '';
        const e = edgeEnds(sk, i);
        return `<div class="fnrow">
          <div class="fnrow-head"><span class="swatch" style="background:${edgeColor(i)}"></span>
            <span>${formatNumber(radToDeg(e.ta), 1)}° → ${formatNumber(radToDeg(e.tb), 1)}° · θ en ${edge.deg ? 'degrés' : 'radians'} · s en ${unitSymbol(unitOfScale(edge.scale))}</span>
            <button class="linkbtn" data-seledge="${i}">voir</button>
            <button class="linkbtn danger" data-deledge="${i}">supprimer</button></div>
          <div class="field"><input class="mono" data-exprfor="${i}" value="${escapeHtml(edge.expr)}" spellcheck="false" aria-label="Expression du morceau ${i + 1}"></div>
        </div>`;
      })
      .join('');
    list.innerHTML = rows || '<p class="muted small">Aucun morceau de fonction pour l’instant.</p>';
  }

  private addFn(): void {
    const r = this.readFn();
    if (!r.ok) {
      this.store.set({ messages: [{ kind: 'err', text: r.error }] });
      return;
    }
    const c = compileExpr(r.expr, r.deg);
    if (!c.ok) return;
    const sk = this.store.state.sketch;
    // L'expression donne s dans l'unité du projet : le morceau garde son échelle (mm par unité).
    const scale = 1 / perMm();
    const res = insertEdge(sk, r.ta, fromU(c.fn(r.ta)), r.tb, fromU(c.fn(r.tb)), {
      kind: 'expr',
      expr: r.expr,
      deg: r.deg,
      ...(scale !== 1 ? { scale } : {}),
    });
    if (!res) return;
    this.store.set({ messages: [] });
    this.commit(res.sketch, { selection: { kind: 'edge', index: res.start }, sweep: [r.ta, r.tb] });
    // Intervalle suivant : le plus grand vide restant.
    this.prefillFn();
    this.renderInput();
  }

  private loadFnExample(k: number): void {
    const ex = FN_EXAMPLES[k];
    if (!ex) return;
    const sk = ex.sketch();
    this.fnForm.deg = true;
    this.loadSketch(sk, [{ kind: 'ok', text: `Exemple chargé : ${ex.label} (s en mm), D0 = ${lenShort(ex.D0)}.` }], { D0: ex.D0 });
    this.renderInput();
  }

  // ---------- Onglet Lois standards ----------

  /** Pré-remplit avec le segment sélectionné, sinon le plus grand vide. */
  private prefillLaw(): void {
    const st = this.store.state;
    const sk = st.sketch;
    const f = this.lawForm;
    const S = (v: number) => (Number.isFinite(v) ? String(Number(toU(v).toFixed(this.sDecimals()))).replace('.', ',') : '');
    const T = (t: number) => formatNumber(radToDeg(t), 2);
    if (st.selection?.kind === 'edge' && st.selection.index < sk.nodes.length && effectiveKind(sk, st.selection.index) !== 'gap') {
      const i = st.selection.index;
      const e = edgeEnds(sk, i);
      const edge = sk.edges[i];
      const tb = Math.min(e.tb, TWO_PI);
      Object.assign(f, { ta: T(e.ta), tb: T(tb), sa: S(e.sa), sb: S(e.sb) });
      if (edge.kind === 'law') f.law = edge.law;
      else if (edge.kind === 'dwell') f.law = 'dwell';
      else if (edge.kind === 'line') f.law = 'uniform';
      return;
    }
    const g = largestGap(sk);
    if (!g) return;
    let sa = Number.isFinite(g.sa) ? g.sa : g.sb;
    let sb = Number.isFinite(g.sb) ? g.sb : g.sa;
    if (!Number.isFinite(sa)) {
      sa = 0;
      sb = 10;
    }
    Object.assign(f, { ta: T(g.ta), tb: T(g.tb), sa: S(sa), sb: S(f.law === 'dwell' ? sa : sb) });
  }

  private readLaw(): { ok: true; ta: number; tb: number; sa: number; sb: number; edge: Edge } | { ok: false; error: string } {
    const f = this.lawForm;
    const [a, b, saU, sbU] = [f.ta, f.tb, f.sa, f.sb].map(parseNumber);
    // s saisis dans l'unité du projet, gardés en mm.
    const sa = fromU(saU);
    const sb = f.law === 'dwell' ? sa : fromU(sbU);
    if (![a, b, sa, sb].every(Number.isFinite)) return { ok: false, error: 'Valeur illisible : remplissez θ début, θ fin, s début et s fin.' };
    if (a < 0 || b > 360 || b - a < 0.01)
      return { ok: false, error: 'Il faut 0° ≤ θ début < θ fin ≤ 360° (un intervalle qui passe par 0° se fait en deux morceaux).' };
    const edge: Edge = f.law === 'uniform' ? { kind: 'line' } : f.law === 'dwell' ? { kind: 'dwell' } : { kind: 'law', law: f.law };
    return { ok: true, ta: degToRad(a), tb: degToRad(b), sa, sb, edge };
  }

  private renderLawNote(): void {
    const box = this.el.input.querySelector<HTMLElement>('[data-ref="lawnote"]');
    if (!box) return;
    const f = this.lawForm;
    const note = LAW_NOTES[f.law];
    const r = this.readLaw();
    let calc = '';
    if (r.ok && f.law !== 'dwell') {
      const h = Math.abs(r.sb - r.sa);
      const beta = r.tb - r.ta;
      const scale = Math.max(h, 1e-9);
      if (f.law === 'uniform') {
        calc = `Ici : s′ = ${formatNumber(toU(h) / beta, 3)} ${unitSymbol()}/rad (constante), s″ infinie aux deux bouts.`;
      } else {
        const c = lawCoefficients(f.law);
        calc = `Ici (course ${formatLength(h, scale)} sur ${formatNumber(radToDeg(beta), 1)}°) :
          s′ max = ${formatNumber(c.cv, 3)}·h/β = ${formatNumber((c.cv * toU(h)) / beta, 3)} ${unitSymbol()}/rad,
          s″ max = ${formatNumber(c.ca, 3)}·h/β² = ${formatNumber((c.ca * toU(h)) / (beta * beta), 3)} ${unitSymbol()}/rad².`;
      }
    }
    box.innerHTML = `<p style="margin:6px 0">${escapeHtml(note)}</p>${calc ? `<p class="small muted" style="margin:0 0 6px">${calc}</p>` : ''}${
      r.ok ? '' : `<p class="small warn-text" style="margin:0 0 6px">${escapeHtml(r.error)}</p>`
    }`;
  }

  private addLaw(): void {
    const r = this.readLaw();
    if (!r.ok) {
      this.store.set({ messages: [{ kind: 'err', text: r.error }] });
      return;
    }
    const res = insertEdge(this.store.state.sketch, r.ta, r.sa, r.tb, r.sb, r.edge);
    if (!res) return;
    this.store.set({ messages: [] });
    this.commit(res.sketch, { selection: null, sweep: [r.ta, r.tb] });
    // Suite : le plus grand vide restant, en partant de la valeur atteinte.
    this.prefillLaw();
    this.renderInput();
  }

  private loadLawExample(): void {
    const ex = LAW_EXAMPLE;
    this.loadSketch(ex.sketch(), [{ kind: 'ok', text: `Came de moteur chargée : levée ${lenShort(10)} sur 120° (3-4-5), D0 = ${lenShort(ex.D0)}.` }], { D0: ex.D0 });
    this.lawForm.law = 'poly345';
    this.renderInput();
  }

  /** Parties qui suivent le croquis et la sélection (sauf si l'utilisateur est en train d'y écrire). */
  private renderDynamic(force = false): void {
    const active = document.activeElement;
    const typing = (el: Element | null) => !force && !!el && !!active && el.contains(active) && active.tagName === 'INPUT';
    const tb = this.tbody();
    if (tb && !typing(tb)) this.renderTable(tb);
    else if (tb) this.renderTableSelection(tb);
    const sel = this.el.input.querySelector<HTMLElement>('[data-ref="selbox"]');
    if (sel && !typing(sel)) this.renderSelBox(sel);
    const list = this.el.input.querySelector<HTMLElement>('[data-ref="seglist"]');
    if (list) this.renderSegList(list);
    const fnlist = this.el.input.querySelector<HTMLElement>('[data-ref="fnlist"]');
    if (fnlist && !typing(fnlist)) this.renderFnList(fnlist);
    const interp = this.el.input.querySelector<HTMLSelectElement>('[data-ref="interp"]');
    if (interp) interp.value = interpolationOf(this.store.state.sketch);
  }

  private tbody(): HTMLTableSectionElement | null {
    return this.el.input.querySelector<HTMLTableSectionElement>('[data-ref="tbody"]');
  }

  private fmtT(t: number): string {
    return String(Number(radToDeg(t).toFixed(3))).replace('.', ',');
  }

  private sDecimals(): number {
    const sk = this.store.state.sketch;
    return Math.max(2, uDecimals(Math.max(...sk.nodes.map((p) => Math.abs(p.s)), this.store.R0)));
  }

  /** s (mm) dans l'unité du projet, pour un champ ou un texte. */
  private fmtS(s: number): string {
    return String(Number(toU(s).toFixed(this.sDecimals()))).replace('.', ',');
  }

  private kindTag(sk: Sketch, i: number): string {
    const auto = isAuto(sk, i);
    const kind = sk.edges[i].kind;
    const color = kind === 'gap' ? '#A2A9B1' : edgeColor(i);
    const label = auto ? 'fermeture' : edgeShort(sk.edges[i]);
    return `<span class="ktag${kind === 'gap' ? ' gap' : ''}"><span class="swatch" style="background:${color}"></span>${label}</span>`;
  }

  private renderTable(tb: HTMLTableSectionElement): void {
    const st = this.store.state;
    const sk = st.sketch;
    const pts = sk.nodes;
    if (pts.length === 0) {
      tb.innerHTML = `<tr><td colspan="5" class="empty-pts">Aucun point. Double-cliquez sur le graphe, importez un CSV ou chargez l’exemple.</td></tr>`;
      return;
    }
    const selNode = st.selection?.kind === 'node' ? st.selection.index : -1;
    const n = pts.length;
    const last = sk.edges[n - 1];
    const closing =
      n >= 1 && (isAuto(sk, n - 1) || last.kind !== 'gap')
        ? `360° → relié au point 1 (${this.fmtS(pts[0].s)} ${unitSymbol()}${pts[0].s2 !== undefined ? ', puis saut' : ''})`
        : 'Non défini jusqu’à 360° (fermeture automatique désactivée)';
    tb.innerHTML =
      pts
        .map(
          (p, i) => `<tr data-i="${i}"${i === selNode ? ' class="sel"' : ''}>
            <td class="idx">${i + 1}</td>
            <td><input data-i="${i}" data-k="t" value="${this.fmtT(p.theta)}" aria-label="θ du point ${i + 1} en degrés"></td>
            <td><input data-i="${i}" data-k="s" value="${this.fmtS(p.s)}" aria-label="s du point ${i + 1} en ${unitSymbol()}"></td>
            <td class="kind">${p.s2 !== undefined ? '<span class="ktag jump">saut ↓</span>' : this.kindTag(sk, i)}</td>
            <td class="del"><button data-delnode="${i}" title="Supprimer ce point" aria-label="Supprimer le point ${i + 1}">×</button></td>
          </tr>${
            p.s2 !== undefined
              ? `<tr data-i="${i}" class="jumprow${i === selNode ? ' sel' : ''}">
            <td class="idx">↓</td>
            <td class="muted">${this.fmtT(p.theta)}</td>
            <td><input data-i="${i}" data-k="s2" value="${this.fmtS(p.s2)}" aria-label="s juste après le saut du point ${i + 1} en ${unitSymbol()}"></td>
            <td class="kind">${this.kindTag(sk, i)}</td>
            <td class="del"><button data-deljump="${i}" title="Supprimer le saut" aria-label="Supprimer le saut du point ${i + 1}">×</button></td>
          </tr>`
              : ''
          }`,
        )
        .join('') + `<tr class="closing"><td colspan="5">${closing}</td></tr>`;
    if (selNode >= 0) tb.querySelector(`tr[data-i="${selNode}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  private renderTableSelection(tb: HTMLTableSectionElement): void {
    const sel = this.store.state.selection;
    const idx = sel?.kind === 'node' ? sel.index : -1;
    tb.querySelectorAll<HTMLTableRowElement>('tr[data-i]').forEach((tr) => tr.classList.toggle('sel', Number(tr.dataset.i) === idx));
  }

  private renderSelBox(box: HTMLElement): void {
    const st = this.store.state;
    const sk = st.sketch;
    const sel = st.selection;
    const n = sk.nodes.length;
    const deg = (t: number) => `${formatNumber(radToDeg(t), 2)}°`;
    const mm = (s: number) => `${formatNumber(toU(s), this.sDecimals())} ${unitSymbol()}`;
    const issues = new Set(c1Issues(sk));
    const c1Box = (node: number, label: string) => {
      const nd = sk.nodes[node];
      const warn = issues.has(node)
        ? '<div class="small warn-text">Impossible ici : il faut une spline d’un côté de ce nœud.</div>'
        : '';
      return `<label class="check"><input type="checkbox" data-c1="${node}"${nd.c1 ? ' checked' : ''}> ${label}</label>${warn}`;
    };
    if (!sel || sel.index >= n) {
      box.innerHTML = `<p class="muted small sel-empty">Aucune sélection. Avec l’outil <strong>Sélection</strong>, cliquez sur un segment ou un nœud du graphe.</p>`;
      return;
    }
    if (sel.kind === 'node') {
      const i = sel.index;
      const nd = sk.nodes[i];
      box.innerHTML = `
        <div class="selhead">Nœud ${i + 1}</div>
        <div class="sel-fields">
          <label class="field-lbl">θ (°)<div class="field"><input data-i="${i}" data-k="t" value="${this.fmtT(nd.theta)}" inputmode="decimal"></div></label>
          <label class="field-lbl">s (${unitSymbol()})<div class="field"><input data-i="${i}" data-k="s" value="${this.fmtS(nd.s)}" inputmode="decimal"></div></label>
        </div>
        ${
          n >= 2
            ? `<label class="field-lbl">s juste après (saut, ${unitSymbol()})<div class="field"><input data-i="${i}" data-k="s2" value="${
                nd.s2 !== undefined ? this.fmtS(nd.s2) : ''
              }" placeholder="pas de saut" inputmode="decimal"></div></label>
        <p class="hint" style="margin-top:2px">${
          nd.s2 !== undefined
            ? 'Saut : le carré rouge sur le graphe se tire verticalement. Videz le champ pour supprimer le saut.'
            : 'Pour une chute brutale à ce θ, tapez la valeur juste après.'
        }</p>`
            : ''
        }
        ${nd.s2 === undefined ? c1Box(i, 'Jonction tangente (C1)') : ''}
        <div class="btn-row"><button class="btn btn-small" data-delnode="${i}">Supprimer le nœud</button></div>`;
      return;
    }
    const i = sel.index;
    const e = edgeEnds(sk, i);
    const edge = sk.edges[i];
    const auto = isAuto(sk, i);
    const kind = edge.kind;
    const choice = edgeChoice(edge);
    const opt = (v: string, label: string) => `<option value="${v}"${v === choice ? ' selected' : ''}>${label}</option>`;
    const options = [
      `<optgroup label="Dessin">${['line', 'arc', 'spline', 'dwell'].map((k) => opt(k, KIND_LABELS[k as EdgeKind])).join('')}</optgroup>`,
      `<optgroup label="Lois standards">${LAW_KINDS.map((k) => opt(`law:${k}`, LAW_LABELS[k])).join('')}</optgroup>`,
      `<optgroup label="Interpolation">${opt('smooth:cubic', 'Spline cubique C2')}${opt('smooth:pchip', 'PCHIP (sans dépassement)')}</optgroup>`,
      kind === 'expr' ? opt('expr', 'Fonction s(θ)') : '',
      opt('gap', auto ? 'Fermeture automatique (ligne)' : KIND_LABELS.gap),
    ].join('');
    const help: Record<EdgeKind, string> = {
      line: '',
      arc: 'Tirez le losange rouge sur le graphe pour changer la flèche de l’arc.',
      spline: 'Tirez les carrés rouges (poignées) sur le graphe. Elles sont bloquées pour que s reste une fonction de θ.',
      dwell: 'Les deux extrémités restent à la même hauteur.',
      law: edge.kind === 'law' ? escapeHtml(LAW_NOTES[edge.law]) : '',
      smooth:
        'Passe exactement par les nœuds ; les pentes sont calculées sur toute la chaîne de segments lissés (spline C2 : la plus lisse ; PCHIP : jamais au-delà des points).',
      expr: '',
      gap: auto ? 'Ligne ajoutée automatiquement pour fermer le profil.' : 'Partie non définie : la came y reste sur le cercle de base (pointillés).',
    };
    const exprBox =
      edge.kind === 'expr'
        ? `<label class="field-lbl">s(θ) =<div class="field"><input class="mono" data-exprfor="${i}" value="${escapeHtml(edge.expr)}" spellcheck="false"></div></label>
      <p class="hint" style="margin-top:2px">θ en ${edge.deg ? 'degrés' : 'radians'}. Les valeurs aux deux bouts sont imposées par la fonction ; déplacer un nœud change l’intervalle.</p>`
        : '';
    const j = (i + 1) % n;
    const color = kind === 'gap' ? '#A2A9B1' : edgeColor(i);
    box.innerHTML = `
      <div class="selhead"><span class="swatch" style="background:${color}"></span>Segment ${i + 1}</div>
      <label class="field-lbl">Type
        <select class="kind-select" data-edgekind="${i}">${options}</select></label>
      <div class="kv"><span>Début</span><span class="v">${deg(e.ta)} · ${mm(e.sa)}</span></div>
      <div class="kv"><span>Fin</span><span class="v">${deg(e.tb)} · ${mm(e.sb)}</span></div>
      ${exprBox}
      ${help[kind] ? `<p class="hint">${help[kind]}</p>` : ''}
      ${n >= 2 ? c1Box(i, `Tangent au segment précédent (C1, nœud ${i + 1})`) : ''}
      ${n >= 2 && j !== i ? c1Box(j, `Tangent au segment suivant (C1, nœud ${j + 1})`) : ''}
      ${kind !== 'gap' ? `<div class="btn-row"><button class="btn btn-small" data-deledge="${i}">Supprimer le segment</button></div>` : ''}`;
  }

  private renderSegList(list: HTMLElement): void {
    const st = this.store.state;
    const sk = st.sketch;
    if (sk.nodes.length === 0) {
      list.innerHTML = '<p class="muted small">Aucun segment pour l’instant.</p>';
      return;
    }
    const selEdge = st.selection?.kind === 'edge' ? st.selection.index : -1;
    list.innerHTML = sk.edges
      .map((edge, i) => {
        const e = edgeEnds(sk, i);
        const auto = isAuto(sk, i);
        const label = auto ? 'Fermeture auto' : edgeLabel(edge);
        const color = edge.kind === 'gap' ? '#A2A9B1' : edgeColor(i);
        return `<button class="segrow${i === selEdge ? ' on' : ''}${edge.kind === 'gap' && !auto ? ' gap' : ''}" data-seledge="${i}">
          <span class="swatch" style="background:${color}"></span><span class="seg-name">${i + 1}. ${label}</span>
          <span class="seg-range">${formatNumber(radToDeg(e.ta), 1)}° → ${formatNumber(radToDeg(e.tb), 1)}°</span></button>`;
      })
      .join('');
  }

  private renderMessages(): void {
    const box = this.el.input.querySelector<HTMLElement>('[data-ref="msgs"]');
    if (!box) return;
    box.innerHTML = this.store.state.messages.map((m) => `<div class="msg ${m.kind}">${escapeHtml(m.text)}</div>`).join('');
  }

  private renderSettings(): void {
    const st = this.store.state;
    const R0 = this.store.R0;
    if (document.activeElement !== this.el.d0) {
      this.el.d0.value = showU(st.D0);
    }
    this.el.r0Note.textContent = `R0 = ${formatLength(R0, R0)}`;
    this.el.sense.textContent = st.sigma === -1 ? 'horaire' : 'trigo';
    this.el.camMeta.textContent = followerSummary(st);
  }

  private renderInfos(): void {
    const st = this.store.state;
    const sk = st.sketch;
    const R0 = this.store.R0;
    if (sk.nodes.length === 0) {
      this.el.infos.innerHTML = `<h3 class="section">Infos</h3>
        <p class="muted small">Rien de tracé : la came est encore son cercle de base (R0 = ${formatLength(R0, R0)}).</p>`;
      return;
    }
    const a = this.analysis();
    const c = this.store.camAnalysis();
    const cfg = this.store.camConfig();
    const geo = this.store.camGeometry();
    const range = sRangeOf(sk, a.samples);
    const scale = Math.max(a.rMax, range ? Math.abs(range.min) : 0, 1e-9);
    const L = (v: number) => formatLength(v, scale);
    const deg = (r: number) => `${formatNumber(radToDeg(r), 1)}°`;
    const limit = radToDeg(cfg.alphaMax);
    let alphaBox: string;
    if (cfg.follower === 'flat') {
      alphaBox = `<div class="ok-box"><div class="kv"><span><strong>Angle de pression</strong></span><span class="v">0°</span></div>
        <div class="small">Plateau perpendiculaire à l’axe. Largeur conseillée : ${L(c.plate?.width ?? 0)}.</div></div>`;
    } else if (c.maxAlpha > cfg.alphaMax + 1e-12) {
      alphaBox = `<div class="alert-box">
          <div class="kv"><span><strong>Angle de pression max</strong>${helpBtn('alpha')}</span><span class="v">${deg(c.maxAlpha)}</span></div>
          <div class="small">à θ = ${deg(c.maxAlphaTheta)}. Limite conseillée : ${formatNumber(limit, 0)}°. Au-delà, le suiveur risque de se coincer dans son guide.</div>
        </div>`;
    } else {
      alphaBox = `<div class="ok-box"><div class="kv"><span><strong>Angle de pression max</strong>${helpBtn('alpha')}</span><span class="v">${deg(c.maxAlpha)}</span></div>
          <div class="small">à θ = ${deg(c.maxAlphaTheta)} · sous la limite de ${formatNumber(limit, 0)}°.</div></div>`;
    }
    let undefinedDeg = 0;
    for (const v of a.samples) if (!Number.isFinite(v)) undefinedDeg += 360 / a.samples.length;
    const issues = c1Issues(sk);
    const lines: string[] = [];
    for (const j of a.jumps) {
      const where = j.theta === 0 ? 'Profil non fermé : s(360°) ≠ s(0°), saut à 0°' : `Saut à θ = ${deg(j.theta)}`;
      const what =
        j.to < j.from
          ? 'chute brutale : le suiveur tombe et frappe la came (choc).'
          : 'montée brutale : impossible, le suiveur bute contre la marche.';
      lines.push(`<div class="warnline">${where} : s passe de ${L(j.from)} à ${L(j.to)}, ${what}</div>`);
    }
    if (!a.complete)
      lines.push(
        `<div class="warnline">Loi non définie sur ${formatNumber(undefinedDeg, 1)}° : tracez les segments manquants ou cochez « Fermeture automatique ».</div>`,
      );
    if (issues.length)
      lines.push(
        `<div class="warnline">C1 impossible au${issues.length > 1 ? 'x' : ''} nœud${issues.length > 1 ? 's' : ''} ${issues
          .map((k) => k + 1)
          .join(', ')} : il faut une spline d’un côté.</div>`,
      );
    // Came réelle : détails sur l'écran « Came ».
    const more = ' <a href="#/came">Voir l’étape Came</a>.';
    if (!geo.valid) lines.push(`<div class="warnline">Profil impossible : R0 + s ≤ 0 (le profil passe par l’axe).${more}</div>`);
    else if (geo.lost.length)
      lines.push(
        `<div class="warnline">${cfg.follower === 'flat' ? 'Rebroussement' : 'Galet trop gros'} : le suiveur ne suit pas la loi à θ = ${zonesText(geo.lost)}.${more}</div>`,
      );
    if (c.dmax?.exceeded) lines.push(`<div class="warnline">Dépasse Dmax de ${L(c.dmax.excess)}.${more}</div>`);
    if (c.wall?.breaks)
      lines.push(
        `<div class="errline">L’axe dépasse le profil : s descend sous la limite de l’axe (ligne rouge du graphe). Rayon de l’axe ${L(c.rInner - c.wall.value)} ≥ R0 + s min = ${L(c.rInner)}.${more}</div>`,
      );
    else if (c.wall && !c.wall.ok)
      lines.push(
        `<div class="warnline">Paroi trop mince autour de l’alésage : ${L(c.wall.value)} &lt; ${L(c.wall.min)} (il manque ${lackText(c.wall.min - c.wall.value)}).${more}</div>`,
      );
    const conflict = c.conflict
      ? `<div class="warnline">Conflit : il faudrait R0 ≥ ${L(c.r0.min)} mais Dmax impose R0 ≤ ${L(c.conflict.r0Allowed)}.${more}</div>`
      : '';
    // Écran Loi : l'essentiel (course, angle de pression) et seulement les problèmes ; le détail est sur l'écran Came.
    const problems = conflict + lines.join('');
    const alphaBad = a.defined && cfg.follower !== 'flat' && c.maxAlpha > cfg.alphaMax + 1e-12;
    this.el.infos.innerHTML = `<h3 class="section">Infos</h3>
      <div class="kv"><span>Course${helpBtn('stroke')}</span><span class="v">${L(a.stroke)}</span></div>
      ${a.defined ? alphaBox : ''}
      ${problems || (alphaBad ? '' : '<div class="checkline">La loi est complète, sans problème</div>')}`;
  }

  // ---------- Actions ----------

  /** Intervalle (rad) des deux segments autour du nœud i, pour le balayage. */
  private around(sk: Sketch, i: number): [number, number] {
    const n = sk.nodes.length;
    if (n < 2) return [0, TWO_PI];
    const from = i > 0 ? sk.nodes[i - 1].theta : sk.nodes[n - 1].theta - TWO_PI;
    let to = i < n - 1 ? sk.nodes[i + 1].theta : sk.nodes[0].theta + TWO_PI;
    if (to <= from) to = from + TWO_PI;
    return [from, to];
  }

  private removeNode(i: number): void {
    const sk = this.store.state.sketch;
    if (i < 0 || i >= sk.nodes.length) return;
    this.commit(removeNode(sk, i), { selection: null, sweep: this.around(sk, i) });
  }

  private deleteEdge(i: number): void {
    const sk = this.store.state.sketch;
    if (i < 0 || i >= sk.nodes.length) return;
    const e = edgeEnds(sk, i);
    this.commit(deleteEdge(sk, i), { selection: null, sweep: [e.ta, e.tb] });
  }

  private loadSketch(sk: Sketch, messages: EditorState['messages'], extra: Partial<EditorState> = {}): void {
    // Une case encore active ne doit pas bloquer la mise à jour du panneau.
    const active = document.activeElement as HTMLElement | null;
    if (active && this.el.input.contains(active) && active.tagName === 'INPUT') active.blur();
    this.graph.cancelDraft();
    this.store.set({ ...extra, messages });
    this.commit(sk, { selection: null, full: true });
    this.renderDynamic(true);
    this.graph.fit();
  }

  private async importFile(file: File): Promise<void> {
    const text = await file.text();
    const r = parseLawCsv(text);
    if (r.points.length === 0) {
      this.store.set({ messages: [{ kind: 'err', text: `« ${file.name} » : aucun point lisible.` }] });
      return;
    }
    // s dans l'unité annoncée par l'en-tête (s_cm…), sinon dans l'unité du projet.
    const fileUnit = csvLengthUnit(text) ?? unit();
    const k = UNITS[fileUnit].perMm;
    const points = r.points.map((p) => ({ theta: p.theta, s: p.s / k }));
    this.loadSketch(sketchFromPoints(points, true), [
      { kind: 'ok', text: `${r.points.length} points importés depuis « ${file.name} » (s en ${unitSymbol(fileUnit)}).` },
      ...r.warnings.map((w) => ({ kind: 'warn' as const, text: w })),
    ]);
  }

  private exportCsv(): void {
    const sk = this.store.state.sketch;
    if (sk.nodes.length === 0) {
      this.store.set({ messages: [{ kind: 'warn', text: 'Rien à exporter : aucun point.' }] });
      return;
    }
    const messages: EditorState['messages'] = [];
    // Lignes seules : les nœuds ; sinon la loi échantillonnée tous les 0,5° (sauts compris).
    const r = sketchCsvPoints(sk);
    if (r.sampled) {
      messages.push({ kind: 'ok', text: `Loi échantillonnée tous les 0,5° (${r.points.length} points).` });
      if (!isComplete(sk)) messages.push({ kind: 'warn', text: 'La loi n’est pas définie sur 360° : seule la partie définie est exportée.' });
    }
    const blob = new Blob([lawToCsv(r.points, r.s360, { perMm: perMm(), name: UNITS[unit()].csv })], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loi_s_theta_${UNITS[unit()].csv}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.store.set({ messages });
  }

  private commitCell(input: HTMLInputElement): void {
    const i = Number(input.dataset.i);
    const k = input.dataset.k;
    const sk = this.store.state.sketch;
    const p = sk.nodes[i];
    if (!p) return;
    if (k === 's2') {
      // Valeur juste après un saut ; vide = pas de saut.
      const v2 = input.value.trim() === '' ? undefined : fromU(parseNumber(input.value));
      if (v2 !== undefined && !Number.isFinite(v2)) {
        input.classList.add('bad');
        this.store.set({ messages: [{ kind: 'err', text: `Valeur illisible : « ${input.value} ».` }] });
        return;
      }
      input.classList.remove('bad');
      this.store.set({ messages: [] });
      this.commit(setJump(sk, i, v2), { selection: { kind: 'node', index: i }, sweep: this.around(sk, i) });
      this.renderDynamic(true);
      return;
    }
    const v = parseNumber(input.value);
    if (!Number.isFinite(v)) {
      input.classList.add('bad');
      this.store.set({ messages: [{ kind: 'err', text: `Valeur illisible : « ${input.value} ».` }] });
      return;
    }
    input.classList.remove('bad');
    if (k === 't' && (v < 0 || v >= 360)) {
      input.classList.add('bad');
      this.store.set({ messages: [{ kind: 'err', text: 'θ doit être dans [0°, 360°[ (360° est le même point que 0°).' }] });
      return;
    }
    const theta = k === 't' ? degToRad(v) : p.theta;
    const s = k === 's' ? fromU(v) : p.s;
    const r = setNode(sk, i, theta, s);
    if (!r) {
      // θ déjà pris par un autre point : les deux forment un saut (avant = l'existant, après = celui-ci).
      const j = jumpTo(sk, i, theta, s);
      if (!j) return;
      const nd = j.sketch.nodes[j.index];
      this.store.set({
        messages: [
          {
            kind: 'warn',
            text: `Saut créé à θ = ${formatNumber(v, 2)}° : s passe de ${this.fmtS(nd.s)} à ${this.fmtS(rightValue(nd))} ${unitSymbol()}${
              rightValue(nd) < nd.s ? ' (chute brutale, avec un choc)' : ' (montée brutale : impossible, le suiveur bute)'
            }.`,
          },
        ],
      });
      this.commit(j.sketch, { selection: { kind: 'node', index: j.index }, sweep: [0, TWO_PI] });
      this.renderDynamic(true);
      return;
    }
    const sameOrder = r.index === i;
    const focusedKey = (document.activeElement as HTMLInputElement | null)?.dataset?.k;
    const inTable = this.tbody()?.contains(document.activeElement) ?? false;
    this.store.set({ messages: [] });
    this.commit(r.sketch, {
      selection: { kind: 'node', index: r.index },
      sweep: sameOrder ? this.around(r.sketch, r.index) : [0, TWO_PI],
    });
    if (!sameOrder) {
      // Le point a changé de rang : on reconstruit pour que les indices restent justes.
      this.renderDynamic(true);
      if (inTable && focusedKey) {
        this.tbody()?.querySelector<HTMLInputElement>(`input[data-i="${r.index}"][data-k="${focusedKey}"]`)?.focus();
      }
    }
  }

  /** Nouvelle expression pour un morceau de fonction existant. */
  private commitExpr(input: HTMLInputElement): void {
    const i = Number(input.dataset.exprfor);
    const sk = this.store.state.sketch;
    const edge = sk.edges[i];
    if (!edge || edge.kind !== 'expr') return;
    const expr = input.value.trim();
    if (expr === edge.expr) return;
    const e = edgeEnds(sk, i);
    const chk = checkExpr(expr, edge.deg, e.ta, e.tb);
    if (!chk.ok) {
      input.classList.add('bad');
      this.store.set({ messages: [{ kind: 'err', text: chk.error }] });
      return;
    }
    input.classList.remove('bad');
    this.store.set({ messages: [] });
    this.commit(setEdge(sk, i, { ...edge, expr }), { selection: { kind: 'edge', index: i }, sweep: [e.ta, e.tb] });
  }

  private setTool(tool: Tool): void {
    this.graph.cancelDraft();
    this.store.set({ tool });
  }

  private bindStatic(): void {
    const root = this.el.root;
    const listen = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
    ) => {
      target.addEventListener(type, fn as EventListener);
      this.cleanup.push(() => target.removeEventListener(type, fn as EventListener));
    };

    listen(root, 'click', (e) => {
      const t = e.target as HTMLElement;
      const tabBtn = t.closest<HTMLElement>('[data-tab]');
      if (tabBtn) {
        location.hash = `#/editeur/${tabBtn.dataset.tab}`;
        return;
      }
      const toolBtn = t.closest<HTMLElement>('[data-tool]');
      if (toolBtn) {
        this.setTool(toolBtn.dataset.tool as Tool);
        return;
      }
      const delNode = t.closest<HTMLElement>('[data-delnode]');
      if (delNode) {
        this.removeNode(Number(delNode.dataset.delnode));
        return;
      }
      const delJump = t.closest<HTMLElement>('[data-deljump]');
      if (delJump) {
        const i = Number(delJump.dataset.deljump);
        this.commit(setJump(this.store.state.sketch, i, undefined), { sweep: this.around(this.store.state.sketch, i) });
        this.renderDynamic(true);
        return;
      }
      const fnEx = t.closest<HTMLElement>('[data-fnex]');
      if (fnEx) {
        this.loadFnExample(Number(fnEx.dataset.fnex));
        return;
      }
      const delEdge = t.closest<HTMLElement>('[data-deledge]');
      if (delEdge) {
        this.deleteEdge(Number(delEdge.dataset.deledge));
        return;
      }
      const segRow = t.closest<HTMLElement>('[data-seledge]');
      if (segRow) {
        this.store.set({ selection: { kind: 'edge', index: Number(segRow.dataset.seledge) } });
        return;
      }
      const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
      const st = this.store.state;
      switch (act) {
        case 'fit':
          this.graph.fit();
          break;
        case 'undo':
          this.undoRedo(-1);
          break;
        case 'redo':
          this.undoRedo(1);
          break;
        case 'flip':
          this.store.set({ sigma: st.sigma === 1 ? -1 : 1 });
          break;
        case 'add': {
          const p = pointInLargestGap(st.sketch.nodes);
          const r = addPoint(st.sketch, p.theta, p.s);
          if (r) this.commit(r.sketch, { selection: { kind: 'node', index: r.index }, sweep: this.around(r.sketch, r.index) });
          break;
        }
        case 'import':
          this.el.input.querySelector<HTMLInputElement>('[data-ref="file"]')?.click();
          break;
        case 'export':
          this.exportCsv();
          break;
        case 'fnadd':
          this.addFn();
          break;
        case 'lawadd':
          this.addLaw();
          break;
        case 'lawfill':
          this.prefillLaw();
          this.renderInput();
          break;
        case 'lawex':
          this.loadLawExample();
          break;
        case 'example':
          this.loadSketch(
            DEMO_EXAMPLE.sketch(),
            [
              {
                kind: 'ok',
                text: `Exemple chargé : levée ${lenShort(DEMO_LIFT)} (montée et descente cycloïdales, points tous les 10°, spline C2), D0 = ${lenShort(DEMO_EXAMPLE.D0)} : angle de pression sous 30°.`,
              },
            ],
            { D0: DEMO_EXAMPLE.D0 },
          );
          break;
        case 'clear':
          if (st.sketch.nodes.length > 0 && window.confirm('Tout effacer ? (Annuler / Ctrl+Z permet de revenir en arrière)')) {
            this.loadSketch(emptySketch(st.sketch.autoClose), []);
          }
          break;
      }
    });

    listen(root, 'change', (e) => {
      const t = e.target as HTMLInputElement;
      const st = this.store.state;
      if (t.dataset.ref === 'file' && t.files?.[0]) {
        void this.importFile(t.files[0]);
        t.value = '';
      } else if (t.dataset.k) {
        this.commitCell(t);
      } else if (t.dataset.ref === 'interp') {
        const m = (t as unknown as HTMLSelectElement).value as 'linear' | SmoothMethod;
        this.commit(setInterpolation(st.sketch, m), { full: true });
      } else if (t.dataset.exprfor !== undefined) {
        this.commitExpr(t);
      } else if (t.dataset.law === 'law') {
        this.lawForm.law = (t as unknown as HTMLSelectElement).value as LawChoice;
        if (this.lawForm.law === 'dwell') this.lawForm.sb = this.lawForm.sa;
        this.renderInput();
      } else if (t.name === 'fnunit') {
        this.fnForm.deg = t.value === 'deg';
        this.renderFnCheck();
      } else if (t.dataset.edgekind !== undefined) {
        const i = Number(t.dataset.edgekind);
        const v = (t as unknown as HTMLSelectElement).value;
        const sk = st.sketch;
        if (v === edgeChoice(sk.edges[i]) && !isAuto(sk, i)) return;
        if (v === 'expr') return;
        const e2 = edgeEnds(sk, i);
        let next: Sketch;
        if (v === 'gap') next = deleteEdge(sk, i);
        else if (v.startsWith('law:')) next = setEdge(sk, i, { kind: 'law', law: v.slice(4) as LawKind });
        else if (v.startsWith('smooth:')) next = setEdge(sk, i, { kind: 'smooth', method: v.slice(7) as SmoothMethod, m1: 0, m2: 0 });
        else next = setEdgeKind(sk, i, v as EdgeKind, this.graph.aspectK());
        this.commit(next, { selection: next.nodes.length === sk.nodes.length ? { kind: 'edge', index: i } : null, sweep: [e2.ta, e2.tb] });
      } else if (t.dataset.c1 !== undefined) {
        const node = Number(t.dataset.c1);
        this.commit(setNodeC1(st.sketch, node, t.checked), { sweep: this.around(st.sketch, node) });
      } else if (t.dataset.opt === 'autoClose') {
        this.commit(setAutoClose(st.sketch, t.checked), { full: true });
      } else if (t.dataset.opt === 'defaultC1') {
        this.store.set({ defaultC1: t.checked });
      } else if (t === this.el.snapGrid) {
        this.store.set({ snapGrid: t.checked });
      } else if (t === this.el.snapEnds) {
        this.store.set({ snapEnds: t.checked });
      } else if (t === this.el.d0) {
        const v = fromU(parseNumber(t.value));
        // L'axe doit rester plus petit que le profil : D0 refusé sinon.
        const pb = Number.isFinite(v) && v > 0 ? this.store.axisProblem({ D0: v }) : null;
        if (pb) {
          const L = (x: number) => formatLength(x, Math.max(this.store.R0, 1e-9));
          toast(`D0 trop petit : le profil toucherait l’axe (rayon ${L(pb.rAxis)}). Il faut D0 > ${L(pb.minD0)}, ou un axe plus petit (écran Came).`, 'err');
          this.renderSettings();
        } else if (Number.isFinite(v) && v > 0) this.store.set({ D0: v });
        else this.renderSettings();
      }
    });

    listen(root, 'input', (e) => {
      const t = e.target as HTMLInputElement;
      const fk = t.dataset.fn as 'expr' | 'from' | 'to' | undefined;
      if (fk) {
        this.fnForm[fk] = t.value;
        this.renderFnCheck();
      }
      const lk = t.dataset.law as 'ta' | 'tb' | 'sa' | 'sb' | 'law' | undefined;
      if (lk && lk !== 'law') {
        this.lawForm[lk] = t.value;
        if (lk === 'sa' && this.lawForm.law === 'dwell') {
          this.lawForm.sb = t.value;
          const sb = this.el.input.querySelector<HTMLInputElement>('[data-law="sb"]');
          if (sb) sb.value = t.value;
        }
        this.renderLawNote();
      }
    });

    listen(root, 'keydown', (e) => {
      const t = e.target as HTMLInputElement;
      if (e.key === 'Enter' && t.dataset.fn) this.addFn();
      if (e.key === 'Enter' && t.dataset.law && t.tagName === 'INPUT') this.addLaw();
      if (e.key === 'Enter' && (t.dataset.k || t.dataset.exprfor !== undefined || t === this.el.d0)) t.blur();
      if (e.key === 'Escape' && t.dataset.k) this.renderDynamic(true);
    });

    listen(root, 'focusin', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.k && this.tbody()?.contains(t)) this.store.set({ selection: { kind: 'node', index: Number(t.dataset.i) } });
    });

    listen(root, 'focusout', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.k) {
        // Après validation, on resynchronise (tri, arrondis).
        setTimeout(() => {
          const a = document.activeElement;
          if (!(a && a.tagName === 'INPUT' && this.el.input.contains(a))) this.renderDynamic(true);
        }, 0);
      }
    });

    // Glisser-déposer d'un CSV sur le panneau de saisie.
    const panel = root.querySelector<HTMLElement>('.input-panel')!;
    listen(panel, 'dragover', (e) => {
      e.preventDefault();
      panel.classList.add('drop-on');
    });
    listen(panel, 'dragleave', () => panel.classList.remove('drop-on'));
    listen(panel, 'drop', (e) => {
      e.preventDefault();
      panel.classList.remove('drop-on');
      const f = e.dataTransfer?.files?.[0];
      if (f) void this.importFile(f);
    });

    // Clavier : outils, annuler / rétablir, Suppr, Échap.
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && key === 'z') {
        e.preventDefault();
        this.undoRedo(e.shiftKey ? 1 : -1);
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        this.undoRedo(1);
        return;
      }
      if (mod || e.altKey) return;
      const st = this.store.state;
      const tool = TOOLS.find((x) => x.key.toLowerCase() === key);
      if (tool) {
        this.setTool(tool.id);
        return;
      }
      const sel = st.selection;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
        e.preventDefault();
        if (sel.kind === 'node') this.removeNode(sel.index);
        else this.deleteEdge(sel.index);
      } else if (e.key === 'Escape') {
        if (this.graph.cancelDraft()) return;
        if (st.selection) this.store.set({ selection: null });
        else if (st.tool !== 'select') this.setTool('select');
      }
    };
    window.addEventListener('keydown', onKey);
    this.cleanup.push(() => window.removeEventListener('keydown', onKey));
  }
}
