/**
 * Écran « Export » (étape 3, V5) : aperçu 2D exact de ce qui sera exporté (came au repos, θ = 0),
 * réglages (unité, qualité, segments ou arcs, éléments facultatifs) et téléchargements :
 * DXF, CSV Fusion 360 (cm), CSV de points, SVG.
 * V6 : vue 3D (WebGL) de la came extrudée, exports STEP (solide exact), STL et 3MF.
 * V6b : came à rainure (paroi extérieure, plateau, fond de rainure) dans tous les exports.
 */

import { radToDeg } from '../core/angles';
import { bulgeArc } from '../core/arcs';
import { boreLabel, boreOutline, boreShape, hasHole } from '../core/bore';
import { camGeometry, type CamGeometry } from '../core/camGeometry';
import {
  QUALITIES,
  UNITS,
  buildDrawing,
  toDxf,
  toFusionCsv,
  toPointsCsv,
  toSvg,
  type Drawing,
  type DrawingStats,
  type Quality,
} from '../core/exporters';
import { formatLength, formatNumber, niceStep } from '../core/format';
import { extrudeMesh, to3mf, toStl, type Mesh } from '../core/solid';
import { toStep } from '../core/step';
import { COLORS, FONT_MONO, HiDpiCanvas } from './canvas';
import { View3D } from './view3d';
import { followerSummary } from './camText';
import { downloadText, toast } from './project';
import { CAM_KEYS, EXPORT_KEYS, defaultGrooveDepth, defaultRollerD, sketchSource, type Store } from './store';
import { parseNumber } from '../core/csv';
import { fromU, showU, toU, unit, unitSymbol } from './units';
import { FOOTER_HTML, topbarHtml } from './topbar';
import { donateLink } from './donate';

type Format = 'dxf' | 'fusion' | 'csv' | 'svg' | 'step' | 'stl' | '3mf';
const SOLID_FORMATS: readonly string[] = ['step', 'stl', '3mf'];

interface Built {
  geo: CamGeometry;
  drawing: Drawing;
  stats: DrawingStats;
}

/** Écart (mm) en µm ou en mm (en pouces si c'est l'unité du projet), 2 chiffres significatifs. */
function errorText(e: number): string {
  if (unit() === 'in') {
    const v = e / 25.4;
    return `${formatNumber(v, Math.max(0, Math.min(8, 1 - Math.floor(Math.log10(v)))))} in`;
  }
  if (e >= 1) return `${formatNumber(e, e >= 10 ? 0 : 1)} mm`;
  const um = e * 1000;
  return `${formatNumber(um, Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(um)))))} µm`;
}
const QUALITY_ORDER: Quality[] = ['draft', 'standard', 'precise'];

export class ExportPage {
  private hc: HiDpiCanvas;
  private rafId = 0;
  private cleanup: (() => void)[] = [];
  private cache: { key: string; built: Built } | null = null;
  private view3d: View3D;
  private mode: '3d' | '2d' = '3d';
  private meshCache: { built: Built; key: string; mesh: Mesh } | null = null;
  private shownMesh: Mesh | null = null;
  /** Came à rainure : paroi exportée dans les CSV (une seule courbe par fichier) */
  private csvWall: 'inner' | 'outer' = 'inner';
  private el: { root: HTMLElement; info: HTMLElement; part: HTMLElement; options: HTMLElement; stats: HTMLElement; warn: HTMLElement; cards: HTMLElement };

  constructor(
    host: HTMLElement,
    private store: Store,
  ) {
    document.title = 'Cam Generator — Export';
    const root = document.createElement('div');
    root.className = 'ed export-page';
    root.innerHTML = `
      ${topbarHtml('export')}
      <main class="ex-main">
        <section class="panel ex-preview">
          <div class="panel-head"><h2>Aperçu</h2>
            <span class="seg ex-viewseg" role="group" aria-label="Vue"><button data-view="3d" class="on">3D</button><button data-view="2d">Plan (DXF, SVG)</button></span>
            <span class="panel-meta">came au repos (θ = 0) · <a href="#/came">réglages ›</a></span></div>
          <div class="canvas-wrap">
            <canvas data-ref="canvas" aria-label="Aperçu du dessin exporté" hidden></canvas>
            <canvas data-ref="canvas3d" class="ex-3d" aria-label="Came en 3D : glisser pour tourner, molette pour zoomer"></canvas>
            <span class="ex-hint3d muted" data-ref="hint3d">glisser : tourner · molette : zoom · double-clic : vue de départ</span>
          </div>
          <div class="ex-plan-extras" data-ref="planExtras" hidden></div>
          <div class="ex-info mono" data-ref="info"></div>
        </section>
        <section class="ex-side">
          <div class="ex-col">
            <h2 class="ex-title">Exporter</h2>
            <div class="ex-options ex-part" data-ref="part"></div>
            <div class="ex-options" data-ref="options"></div>
            <div class="ex-stats" data-ref="stats"></div>
            <div class="ex-bonus">${donateLink()}<span class="ex-bonus-lbl">Plus :</span>
              <a href="#/animation">Voir la came tourner ›</a>
              <a href="#/machine">Machine à dessiner ›</a></div>
          </div>
          <div class="ex-col">
            <div data-ref="warn"></div>
            <div class="ex-cards" data-ref="cards"></div>
          </div>
        </section>
      </main>
      ${FOOTER_HTML}`;
    host.appendChild(root);
    const q = <T extends HTMLElement>(ref: string) => root.querySelector<T>(`[data-ref="${ref}"]`)!;
    this.el = { root, info: q('info'), part: q('part'), options: q('options'), stats: q('stats'), warn: q('warn'), cards: q('cards') };
    this.hc = new HiDpiCanvas(q<HTMLCanvasElement>('canvas'), this.requestRender);
    this.view3d = new View3D(q<HTMLCanvasElement>('canvas3d'));
    if (!this.view3d.ok) this.setMode('2d');
    this.renderPart();
    this.syncPart();
    this.renderOptions();
    this.renderCards();
    this.renderTexts();
    this.bind();
    this.cleanup.push(
      store.subscribe((_st, changed) => {
        if (
          changed.has('sketch') ||
          changed.has('D0') ||
          changed.has('sigma') ||
          CAM_KEYS.some((k) => changed.has(k)) ||
          EXPORT_KEYS.some((k) => changed.has(k))
        ) {
          this.syncPart();
          this.renderOptions();
          this.renderTexts();
          this.requestRender();
        }
      }),
    );
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.cleanup.forEach((f) => f());
    this.hc.dispose();
    this.view3d.dispose();
    this.el.root.remove();
  }

  private requestRender = (): void => {
    if (!this.rafId)
      this.rafId = requestAnimationFrame(() => {
        this.rafId = 0;
        this.draw();
      });
  };

  /** Géométrie et dessin à la qualité choisie (mis en cache). */
  private built(): Built {
    const st = this.store.state;
    const cfg = this.store.camConfig();
    const q = QUALITIES[st.exportQuality];
    const key = JSON.stringify([cfg, st.exportQuality, st.exportMode, st.exportExtras]);
    if (this.cache && this.cache.key === key && this.cacheSketch === st.sketch) return this.cache.built;
    const geo = camGeometry(sketchSource(st.sketch), cfg, q.n);
    const rMax = Math.max(...geo.real.map((p) => Math.hypot(p.x, p.y)), cfg.R0, 1e-9);
    const { drawing, stats } = buildDrawing({
      real: geo.real,
      pitch: cfg.follower === 'roller' && st.exportExtras.pitch ? geo.pitch : null,
      R0: cfg.R0,
      baseCircle: st.exportExtras.baseCircle,
      bore: cfg.bore,
      psi0: cfg.thetaF,
      marks: st.exportExtras.marks,
      mode: st.exportMode,
      tol: q.tolRel * rMax,
      groove: this.groove(geo),
    });
    const built = { geo, drawing, stats };
    this.cache = { key, built };
    this.cacheSketch = st.sketch;
    return built;
  }
  private cacheSketch: unknown = null;

  /** Came à rainure : paroi extérieure (à la qualité choisie), rayon du plateau et profondeur ; null sinon. */
  private groove(geo: CamGeometry): { outer: CamGeometry['real']; plateR: number; depth: number } | null {
    const g = this.store.camAnalysis().groove;
    if (!g || !geo.valid || !geo.outer || geo.outer.length < 3) return null;
    return { outer: geo.outer, plateR: g.plateR, depth: g.depth };
  }

  /** Maillage de la came extrudée (vue 3D, STL, 3MF), à la qualité choisie. */
  private mesh(): Mesh | null {
    const b = this.built();
    if (!this.solidOk(b)) return null;
    const st = this.store.state;
    const cfg = this.store.camConfig();
    const g = this.groove(b.geo);
    const key = JSON.stringify([cfg.bore, cfg.thetaF, st.thickness, st.exportQuality, g ? [g.plateR, g.depth] : null]);
    if (this.meshCache && this.meshCache.built === b && this.meshCache.key === key) return this.meshCache.mesh;
    const nArc = Math.max(96, QUALITIES[st.exportQuality].n / 2);
    const hole = hasHole(cfg.bore) ? boreOutline(cfg.bore, cfg.thetaF, nArc) : null;
    const mesh = extrudeMesh(b.geo.real, hole, st.thickness, g ? { ...g, nCircle: Math.max(180, QUALITIES[st.exportQuality].n) } : null);
    this.meshCache = { built: b, key, mesh };
    return mesh;
  }

  /** Solide exportable : profil valable, alésage qui ne traverse pas le profil ; rainure moins profonde que la came et dans le plateau. */
  private solidOk(b: Built): boolean {
    const c = this.store.camAnalysis();
    const t = this.store.state.thickness;
    if (!b.geo.valid || c.wall?.breaks || !(t > 0)) return false;
    if (c.groove && (c.groove.depth >= t || c.groove.ring <= 0 || !this.groove(b.geo))) return false;
    return true;
  }

  private setMode(mode: '3d' | '2d'): void {
    this.mode = mode;
    const root = this.el.root;
    root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === mode));
    root.querySelector<HTMLElement>('[data-ref="canvas"]')!.hidden = mode !== '2d';
    root.querySelector<HTMLElement>('[data-ref="canvas3d"]')!.hidden = mode !== '3d';
    root.querySelector<HTMLElement>('[data-ref="hint3d"]')!.hidden = mode !== '3d';
    root.querySelector<HTMLElement>('[data-ref="planExtras"]')!.hidden = mode !== '2d';
    // Le plan était caché (taille nulle) : le remesurer avant de le dessiner.
    if (mode === '2d') this.hc.resize();
    this.renderTexts();
    this.requestRender();
  }

  // ---------- Affichage ----------

  /** Bloc « Pièce 3D » : épaisseur et type de came (ouverte ou à rainure), aussi réglables sur l'écran Came. */
  private renderPart(): void {
    const num = (key: string, label: string) => `
      <div class="ex-opt"${key === 'grooveDepth' ? ' data-partgroove' : ''}><span class="field-lbl">${label}</span>
        <span class="field ex-num"><input data-part="${key}" inputmode="decimal" autocomplete="off" aria-label="${label}"><span class="unit">${unitSymbol()}</span></span></div>`;
    this.el.part.innerHTML = `
      <div class="ex-part-head">Pièce 3D (STEP, STL, 3MF)</div>
      ${num('thickness', 'Épaisseur')}
      <div class="ex-opt"><span class="field-lbl">Type de came</span>
        <span class="seg" role="group" aria-label="Type de came"><button data-gv="0">Ouverte (ressort)</button><button data-gv="1">À rainure</button></span></div>
      ${num('grooveDepth', 'Profondeur de la rainure')}
      <p class="hint ex-part-note" data-ref="partnote"></p>`;
  }

  /** Valeurs du store dans le bloc « Pièce 3D » (sans toucher au champ en cours de saisie). */
  private syncPart(): void {
    const st = this.store.state;
    const box = this.el.part;
    const grooved = st.groove && st.follower === 'roller';
    const set = (key: string, value: string, placeholder = '') => {
      const inp = box.querySelector<HTMLInputElement>(`[data-part="${key}"]`);
      if (!inp) return;
      inp.placeholder = placeholder;
      if (document.activeElement !== inp) {
        inp.value = value;
        inp.classList.remove('bad');
      }
    };
    set('thickness', showU(st.thickness));
    const autoDepth = defaultGrooveDepth(st.thickness);
    set('grooveDepth', st.grooveDepth === null ? '' : showU(st.grooveDepth), `auto : ${showU(Number(autoDepth.toPrecision(4)))}`);
    box.querySelectorAll<HTMLButtonElement>('[data-gv]').forEach((b) => b.classList.toggle('on', (b.dataset.gv === '1') === grooved));
    box.querySelectorAll<HTMLElement>('[data-partgroove]').forEach((e) => (e.hidden = !grooved));
    const note = box.querySelector<HTMLElement>('[data-ref="partnote"]');
    if (note)
      note.innerHTML = grooved
        ? 'Rainure pour un galet (le suiveur est passé en galet). Ø du galet, jeu et Ø du plateau : <a href="#/came">écran Came ›</a>'
        : 'Suiveur, axe et autres dimensions : <a href="#/came">écran Came ›</a>';
  }

  /** Valide une saisie du bloc « Pièce 3D » (à la sortie du champ ou avec Entrée). */
  private commitPart(input: HTMLInputElement): void {
    const text = input.value.trim();
    const v = text === '' ? NaN : fromU(parseNumber(text));
    input.classList.remove('bad');
    if (input.dataset.part === 'thickness') {
      if (v > 0) this.store.set({ thickness: v });
      else input.classList.add('bad');
    } else if (input.dataset.part === 'grooveDepth') {
      if (text === '') this.store.set({ grooveDepth: null });
      else if (v > 0) this.store.set({ grooveDepth: v });
      else input.classList.add('bad');
    }
    this.syncPart();
  }

  private renderOptions(): void {
    const st = this.store.state;
    const seg = (name: string, items: [string, string][], current: string) =>
      `<span class="seg" role="group" aria-label="${name}">${items
        .map(([v, label]) => `<button data-opt="${name}" data-v="${v}" class="${v === current ? 'on' : ''}">${label}</button>`)
        .join('')}</span>`;
    const roller = st.follower === 'roller';
    // Éléments facultatifs du plan : sous l'aperçu (vue Plan seulement), on voit tout de suite leur effet.
    this.el.root.querySelector<HTMLElement>('[data-ref="planExtras"]')!.innerHTML = `
      <span class="ex-plan-lbl">Ajouter au plan :</span>
      ${roller ? `<label class="check"><input type="checkbox" data-extra="pitch" ${st.exportExtras.pitch ? 'checked' : ''}> Courbe primitive (centre du galet)</label>` : ''}
      <label class="check"><input type="checkbox" data-extra="baseCircle" ${st.exportExtras.baseCircle ? 'checked' : ''}> Cercle de base</label>
      <label class="check"><input type="checkbox" data-extra="marks" ${st.exportExtras.marks ? 'checked' : ''}> Repères (axe et 0°)</label>`;
    this.el.options.innerHTML = `
      <div class="ex-opt"><span class="field-lbl">Unité des fichiers</span>
        <span class="ex-unit"><strong>${UNITS[unit()].label}</strong> (unité du projet, à changer en haut de l’écran) · STEP et STL en mm, CSV Fusion 360 en cm</span></div>
      <div class="ex-opt"><span class="field-lbl">Qualité</span>
        ${seg('quality', QUALITY_ORDER.map((q) => [q, `${QUALITIES[q].label} · ${QUALITIES[q].n}`]), st.exportQuality)}</div>
      <div class="ex-opt"><span class="field-lbl">Tracé du profil (DXF, SVG)</span>
        ${seg('mode', [['segments', 'Segments'], ['arcs', 'Arcs tangents']], st.exportMode)}</div>
      ${
        this.store.camConfig().groove
          ? `<div class="ex-opt"><span class="field-lbl">Paroi des CSV (une courbe par fichier)</span>
        ${seg('csvWall', [['inner', 'Intérieure (profil)'], ['outer', 'Extérieure (rainure)']], this.csvWall)}</div>`
          : ''
      }`;
  }

  private renderCards(): void {
    const card = (fmt: string, tag: string, title: string, desc: string, primary = false, soon = '') => `
      <div class="ex-card${primary ? ' primary' : ''}${soon ? ' soon' : ''}">
        <span class="ex-tag mono">${tag}</span>
        <div class="ex-card-text"><strong>${title}</strong><span data-desc="${fmt}">${desc}</span></div>
        <button class="btn${primary ? ' btn-p' : ''}" ${soon ? `disabled title="Prochaine version (${soon})"` : `data-dl="${fmt}"`}>${soon ? soon : 'Télécharger'}</button>
      </div>`;
    this.el.cards.innerHTML = [
      card('dxf', 'DXF', 'DXF', '', true),
      card('step', 'STEP', 'STEP', 'Solide 3D exact : profil en B-splines, alésage aux cotes exactes, en mm. Pour SolidWorks, Fusion 360, CATIA, FreeCAD.'),
      card('stl', 'STL', 'STL', 'Maillage de la pièce extrudée, en mm (le STL n’a pas d’unité), prêt à imprimer en 3D.'),
      card('3mf', '3MF', '3MF', ''),
      card('fusion', 'CSV', 'CSV Fusion 360', 'Points X, Y, Z en cm pour le script ImportSplineCSV.'),
      card('csv', 'CSV', 'CSV de points', ''),
      card('svg', 'SVG', 'SVG', 'Profil vectoriel à la taille réelle, pour un rapport, une présentation ou la découpe.'),
    ].join('');
  }

  private renderTexts(): void {
    const st = this.store.state;
    const cfg = this.store.camConfig();
    const b = this.built();
    const u = UNITS[unit()];
    const desc = (fmt: Format, text: string) => {
      const e = this.el.cards.querySelector<HTMLElement>(`[data-desc="${fmt}"]`);
      if (e) e.textContent = text;
    };
    const grooved = !!cfg.groove;
    const wallName = this.csvWall === 'outer' && grooved ? 'de la paroi extérieure de la rainure' : 'du profil';
    desc(
      'dxf',
      `${grooved ? 'Profil, paroi extérieure de la rainure, plateau' : 'Profil'} + alésage, en ${u.label}${st.exportMode === 'arcs' ? ', arcs tangents' : ''}. Pour la découpe laser, la CNC et les logiciels de CAO (DXF R12, lu partout).`,
    );
    desc('csv', `Points X, Y, Z ${wallName} en ${u.label}, unité dans le nom des colonnes (tableur, autres logiciels).`);
    desc('fusion', `Points X, Y, Z ${wallName} en cm pour le script ImportSplineCSV.`);
    desc(
      'step',
      grooved
        ? 'Solide 3D exact : plateau, rainure à fond plat (parois en B-splines), alésage aux cotes exactes, en mm. Pour SolidWorks, Fusion 360, CATIA, FreeCAD.'
        : 'Solide 3D exact : profil en B-splines, alésage aux cotes exactes, en mm. Pour SolidWorks, Fusion 360, CATIA, FreeCAD.',
    );
    desc('3mf', `Maillage avec son unité (${u.label}), pour Bambu Studio, PrusaSlicer, Cura. Épaisseur ${formatLength(st.thickness, Math.max(cfg.R0, 1e-9))}.`);
    // Infos sous l'aperçu.
    const size = Math.max(b.drawing.bbox.xmax - b.drawing.bbox.xmin, b.drawing.bbox.ymax - b.drawing.bbox.ymin, 1e-9);
    const L = (v: number) => formatLength(v, size);
    const bore = hasHole(cfg.bore)
      ? cfg.bore.kind === 'polygon'
        ? `${boreLabel(cfg.bore)} ${L(cfg.bore.D)} sur plats`
        : `${boreLabel(cfg.bore)} Ø${L(cfg.bore.D).replace(` ${unitSymbol()}`, '')}`
      : boreLabel(cfg.bore);
    const ga = cfg.groove ? this.store.camAnalysis().groove : null;
    const grooveInfo = ga ? ` · plateau Ø${L(2 * ga.plateR).replace(` ${unitSymbol()}`, '')} · rainure ${L(ga.width)} × ${L(ga.depth)}` : '';
    this.el.info.textContent = `R0 ${L(cfg.R0)} · épaisseur ${L(st.thickness)}${grooveInfo} · ${bore} · ${followerSummary(st)}`;
    // Statistiques.
    const s = b.stats;
    const w = b.drawing.bbox.xmax - b.drawing.bbox.xmin;
    const h = b.drawing.bbox.ymax - b.drawing.bbox.ymin;
    const err = s.error > 0 ? `écart ${st.exportMode === 'arcs' ? '≤' : '≈'} ${errorText(s.error)}` : '';
    this.el.stats.innerHTML = `Profil : ${s.points} points${
      st.exportMode === 'arcs' ? ` → ${s.pieces} morceaux dont ${s.arcs} arcs` : ''
    }${err ? ` · ${err}` : ''} · encombrement ${L(w)} × ${L(h)} × ${L(st.thickness)}${this.mode === '3d' && this.mesh() ? ` · 3D : ${this.mesh()!.triangles.length / 3} triangles` : ''}`;
    // Avertissements.
    const warns: string[] = [];
    if (!b.geo.valid) warns.push('<div class="errline">Profil impossible (R0 + s ≤ 0) : corrigez D0 à l’étape Came. Rien à exporter.</div>');
    else {
      if (st.sketch.nodes.length === 0) warns.push('<div class="warnline">Aucune loi : le profil exporté est le cercle de base.</div>');
      if (b.geo.lost.length)
        warns.push('<div class="warnline">Profil rogné : le suiveur ne suit pas la loi partout (voir l’étape Came). Le fichier contient la came réellement usinable.</div>');
      const law = this.store.lawAnalysis();
      if (law.jumps.length || law.corners.length)
        warns.push(
          `<div class="warnline">La loi a ${law.jumps.length ? 'des sauts' : ''}${law.jumps.length && law.corners.length ? ' et ' : ''}${
            law.corners.length ? 'des angles vifs' : ''
          } : gardés dans le DXF et le SVG, mais arrondis par la spline de Fusion (CSV).</div>`,
        );
    }
    if (b.geo.valid && this.store.camAnalysis().wall?.breaks)
      warns.push('<div class="errline">L’axe dépasse le profil (rayon de l’axe ≥ R0 + s min) : pas de pièce 3D possible (STEP, STL, 3MF). Réduisez l’axe ou agrandissez D0 (écran Came).</div>');
    if (b.geo.valid && ga) {
      if (ga.depth >= st.thickness)
        warns.push('<div class="errline">La rainure est aussi profonde que la came : pas de pièce 3D (STEP, STL, 3MF). Réduisez la profondeur à l’étape Came.</div>');
      if (ga.ring <= 0)
        warns.push('<div class="errline">La rainure sort du plateau : pas de pièce 3D (STEP, STL, 3MF). Agrandissez le Ø du plateau à l’étape Came.</div>');
      if (b.geo.lostOuter?.length)
        warns.push('<div class="warnline">Paroi extérieure de la rainure rognée (creux trop serrés pour le galet) : voir l’étape Came.</div>');
    }
    this.el.warn.innerHTML = warns.join('');
    const solid = this.solidOk(b);
    this.el.cards
      .querySelectorAll<HTMLButtonElement>('[data-dl]')
      .forEach((btn) => (btn.disabled = !b.geo.valid || (SOLID_FORMATS.includes(btn.dataset.dl!) && !solid)));
    this.markPrimary(solid);
  }

  /** Bouton rouge = le fichier de la vue regardée : STEP en 3D (si la pièce 3D existe), DXF en plan. */
  private markPrimary(solid: boolean): void {
    const main = this.mode === '3d' && solid ? 'step' : 'dxf';
    this.el.cards.querySelectorAll<HTMLButtonElement>('[data-dl]').forEach((btn) => {
      const on = btn.dataset.dl === main;
      btn.classList.toggle('btn-p', on);
      btn.closest('.ex-card')?.classList.toggle('primary', on);
    });
  }

  private draw(): void {
    if (this.mode === '3d') {
      const m = this.mesh();
      if (m !== this.shownMesh) {
        this.view3d.setMesh(m);
        this.shownMesh = m;
      } else this.view3d.requestRender();
      return;
    }
    const ctx = this.hc.begin();
    const W = this.hc.width;
    const H = this.hc.height;
    const b = this.built();
    const d = b.drawing;
    const pad = 24;
    const bw = Math.max(d.bbox.xmax - d.bbox.xmin, 1e-12);
    const bh = Math.max(d.bbox.ymax - d.bbox.ymin, 1e-12);
    const scale = Math.min((W - 2 * pad) / bw, (H - 2 * pad - 20) / bh);
    if (!(scale > 0)) return;
    const cx = W / 2 - ((d.bbox.xmin + d.bbox.xmax) / 2) * scale;
    const cy = (H - 20) / 2 + ((d.bbox.ymin + d.bbox.ymax) / 2) * scale;
    const X = (x: number) => cx + x * scale;
    const Y = (y: number) => cy - y * scale;
    // Axes fins.
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(Y(0)) + 0.5);
    ctx.lineTo(W, Math.round(Y(0)) + 0.5);
    ctx.moveTo(Math.round(X(0)) + 0.5, 0);
    ctx.lineTo(Math.round(X(0)) + 0.5, H - 20);
    ctx.stroke();
    if (!b.geo.valid) return;
    const arcs = this.store.state.exportMode === 'arcs';
    for (const l of d.layers) {
      const color = l.name === 'PROFIL' ? COLORS.blue : l.color;
      ctx.strokeStyle = color;
      ctx.lineWidth = l.name === 'PROFIL' ? 1.8 : 1.2;
      ctx.setLineDash(l.name === 'CERCLE_BASE' || l.name === 'PRIMITIVE' ? [6, 4] : []);
      for (const c of l.circles) {
        ctx.beginPath();
        ctx.arc(X(c.cx), Y(c.cy), c.r * scale, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const pt of l.points) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(X(pt.x), Y(pt.y), 3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const p of l.paths) {
        const v = p.vertices;
        if (!v.length) continue;
        ctx.beginPath();
        ctx.moveTo(X(v[0].x), Y(v[0].y));
        const m = p.closed ? v.length : v.length - 1;
        for (let i = 0; i < m; i++) {
          const a = v[i];
          const nb = v[(i + 1) % v.length];
          const g = bulgeArc(a, nb, a.bulge);
          // Repère écran : y vers le bas, donc angles et sens inversés.
          if (g) ctx.arc(X(g.cx), Y(g.cy), g.r * scale, -g.a0, -(g.a0 + g.sweep), g.sweep > 0);
          else ctx.lineTo(X(nb.x), Y(nb.y));
        }
        if (p.closed) ctx.closePath();
        if (l.name === 'PROFIL') {
          ctx.fillStyle = 'rgba(51, 102, 204, 0.07)';
          ctx.fill('evenodd');
        }
        ctx.stroke();
        // Jonctions des arcs : petits points, seulement s'ils sont assez espacés à l'écran pour se voir.
        let per = 0;
        for (let i = 0; i < v.length; i++) per += Math.hypot(v[(i + 1) % v.length].x - v[i].x, v[(i + 1) % v.length].y - v[i].y);
        if (arcs && l.name === 'PROFIL' && (per * scale) / v.length > 12) {
          ctx.fillStyle = COLORS.blue;
          for (const pt of v) ctx.fillRect(X(pt.x) - 1.5, Y(pt.y) - 1.5, 3, 3);
        }
      }
    }
    ctx.setLineDash([]);
    // Barre d'échelle 1-2-5.
    // Barre d'échelle ronde dans l'unité du projet.
    const k = UNITS[unit()].perMm;
    const bar = niceStep((90 / scale) * k, 1) / k;
    const px = bar * scale;
    const by = H - 10;
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(12, by - 4);
    ctx.lineTo(12, by);
    ctx.lineTo(12 + px, by);
    ctx.lineTo(12 + px, by - 4);
    ctx.stroke();
    ctx.font = FONT_MONO;
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(formatLength(bar, Math.max(bw, bh)), 18 + px, by + 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.text2;
    ctx.fillText(`repère 0° : ${formatNumber(radToDeg(this.store.camConfig().thetaF), 0)}°`, W - 10, by + 2);
  }

  // ---------- Événements ----------

  private download(fmt: Format): void {
    const st = this.store.state;
    const b = this.built();
    if (!b.geo.valid) return;
    const un = unit();
    const u = UNITS[un];
    const d0Text = formatLength(st.D0, Math.max(st.D0 / 2, 1e-9));
    // Nom : D0 dans l'unité du projet (ex. came_D0-6cm) ; STEP et STL sont toujours en mm.
    const name = `came_D0-${String(Number(toU(st.D0).toPrecision(6))).replace('.', ',')}${u.csv}`;
    const mmTag = un === 'mm' ? '' : '_en-mm';
    if (fmt === 'dxf') {
      downloadText(`${name}.dxf`, toDxf(b.drawing, un), 'application/dxf');
    } else if (fmt === 'svg') {
      const title = `Came ${followerSummary(st)}, D0 = ${d0Text}`;
      downloadText(`${name}.svg`, toSvg(b.drawing, un, title), 'image/svg+xml');
    } else if (fmt === 'csv' || fmt === 'fusion') {
      const outerWall = this.csvWall === 'outer' ? this.groove(b.geo) : null;
      const pts = outerWall ? outerWall.outer : b.geo.real;
      const suffix = this.store.camConfig().groove ? (outerWall ? '_paroi-ext' : '_paroi-int') : '';
      if (fmt === 'csv') downloadText(`${name}${suffix}_points.csv`, toPointsCsv(pts, un), 'text/csv;charset=utf-8');
      else downloadText(`${name}${suffix}_fusion_cm.csv`, toFusionCsv(pts), 'text/csv;charset=utf-8');
    } else if (fmt === 'step') {
      const cfg = this.store.camConfig();
      const rMax = Math.max(...b.geo.real.map((p) => Math.hypot(p.x, p.y)), 1e-9);
      const tol = QUALITIES[st.exportQuality].tolRel * rMax;
      const g = this.groove(b.geo);
      const { text, stats } = toStep(b.geo.real, boreShape(cfg.bore, cfg.thetaF), st.thickness, tol, { name: 'Came', date: new Date() }, g);
      downloadText(`${name}${mmTag}.step`, text, 'application/step');
      toast(
        `STEP enregistré : ${stats.faces} faces, ${stats.splines} B-spline${stats.splines > 1 ? 's' : ''} (${stats.controlPoints} points de contrôle), écart ≤ ${errorText(Math.max(stats.error, 1e-12))}.`,
      );
      return;
    } else {
      const m = this.mesh();
      if (!m) return;
      const title = `Came ${followerSummary(st)}, D0 = ${d0Text}`;
      if (fmt === 'stl') downloadText(`${name}${mmTag}.stl`, toStl(m, title), 'model/stl');
      else downloadText(`${name}.3mf`, to3mf(m, un, title), 'model/3mf');
    }
    toast('Fichier enregistré dans vos téléchargements.');
  }

  private bind(): void {
    const root = this.el.root;
    const listen = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void) => {
      root.addEventListener(type, f);
      this.cleanup.push(() => root.removeEventListener(type, f));
    };
    listen('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!btn) return;
      if (btn.dataset.dl) this.download(btn.dataset.dl as Format);
      else if (btn.dataset.view) this.setMode(btn.dataset.view === '2d' ? '2d' : '3d');
      else if (btn.dataset.opt === 'quality') this.store.set({ exportQuality: btn.dataset.v as Quality });
      else if (btn.dataset.opt === 'mode') this.store.set({ exportMode: btn.dataset.v === 'arcs' ? 'arcs' : 'segments' });
      else if (btn.dataset.opt === 'csvWall') {
        this.csvWall = btn.dataset.v === 'outer' ? 'outer' : 'inner';
        this.renderOptions();
        this.renderTexts();
      }
      else if (btn.dataset.gv) {
        const st = this.store.state;
        const groove = btn.dataset.gv === '1';
        // Came à rainure : seulement avec un galet (Ø proposé s'il est vide).
        this.store.set(
          groove
            ? { groove, follower: 'roller', ...(st.rollerD === null ? { rollerD: defaultRollerD(st.D0) } : {}) }
            : { groove },
        );
      }
    });
    listen('keydown', (e) => {
      const t = e.target as HTMLInputElement;
      if (e.key === 'Enter' && t.dataset.part) t.blur();
    });
    listen('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.part) return this.commitPart(t);
      const k = t.dataset.extra as 'pitch' | 'baseCircle' | 'marks' | undefined;
      if (k) this.store.set({ exportExtras: { ...this.store.state.exportExtras, [k]: t.checked } });
    });
  }
}
