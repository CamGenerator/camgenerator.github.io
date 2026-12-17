/**
 * Écran « Came » (étape 2, V3) : réglages à gauche (suiveur, diamètres, sens, position,
 * alésage, encombrement, limites), profil réel au centre (zoom, angle de came au curseur),
 * vérifications à droite (angle de pression, R0 minimal, courbure, paroi, Dmax, coincement).
 * V5b : formes d'axe (point, rond, méplat, double méplat, clavette, polygone), matière,
 * propriétés de masse (masse, centre de masse, balourd, inerties), G marqué sur la came.
 */

import { degToRad, radToDeg } from '../core/angles';
import { POLYGON_NAMES, polygonSides } from '../core/bore';
import { flatDefault, keyDefaults, maxBoreDiameter, wallDefault, type BoreKind, type FollowerKind } from '../core/cam';
import { toast } from './project';
import { fromU, perMm, showU, toU, uDecimals, unitSymbol } from './units';
import { parseNumber } from '../core/csv';
import { formatLength, formatNumber, lengthDecimals } from '../core/format';
import { isComplete } from '../core/sketch';
import { helpBtn, type HelpId } from './help';
import { CamView } from './camView';
import { d0For, lackText, r0Reason, zonesText } from './camText';
import { CAM_KEYS, camConfigOf, defaultBoreD, defaultGrooveDepth, defaultRollerD, type EditorState, type Store } from './store';
import { FOOTER_HTML, topbarHtml } from './topbar';

type FieldKey =
  | 'D0'
  | 'rollerD'
  | 'grooveDepth'
  | 'grooveOuterD'
  | 'grooveClearance'
  | 'thickness'
  | 'thetaF'
  | 'Da'
  | 'boreSides'
  | 'boreAngle'
  | 'flatAcross'
  | 'keyW'
  | 'keyT'
  | 'wallMin'
  | 'Dmax'
  | 'alphaMaxDeg'
  | 'frictionF'
  | 'guideL'
  | 'overhangB';

const FOLLOWERS: { id: FollowerKind; label: string }[] = [
  { id: 'knife', label: 'Pointe' },
  { id: 'roller', label: 'Galet' },
  { id: 'flat', label: 'Plat' },
];

const POSITIONS: { deg: number; label: string }[] = [
  { deg: 90, label: 'Dessus' },
  { deg: 0, label: 'Droite' },
  { deg: 270, label: 'Dessous' },
  { deg: 180, label: 'Gauche' },
];

/** Formes d'axe : icône (SVG 20×20, repère 0° en haut), nom, explication. */
const BORE_CHOICES: { id: BoreKind; label: string; title: string; icon: string }[] = [
  {
    id: 'point',
    label: 'Point',
    title: 'Pas de trou : seul le centre de rotation est marqué',
    icon: '<circle cx="10" cy="10" r="2.2" fill="currentColor" stroke="none"/><path d="M10 2.5v4M10 13.5v4M2.5 10h4M13.5 10h4"/>',
  },
  { id: 'round', label: 'Rond', title: 'Alésage lisse', icon: '<circle cx="10" cy="10" r="7"/>' },
  { id: 'flat', label: 'Méplat', title: 'Arbre « en D » : un plat', icon: '<path d="M5.1 5H14.9A7 7 0 1 1 5.1 5Z"/>' },
  {
    id: 'dflat',
    label: '2 méplats',
    title: 'Arbre « DD » : deux plats parallèles',
    icon: '<path d="M5.1 5H14.9A7 7 0 0 1 14.9 15H5.1A7 7 0 0 1 5.1 5Z"/>',
  },
  { id: 'key', label: 'Clavette', title: 'Rainure de clavette (DIN 6885)', icon: '<path d="M12 3.3A7 7 0 1 1 8 3.3V1.5H12Z"/>' },
  {
    id: 'polygon',
    label: 'Polygone',
    title: 'Axe polygonal régulier (carré, hexagone…)',
    icon: '<path d="M6.25 3.5H13.75L17.5 10L13.75 16.5H6.25L2.5 10Z"/>',
  },
];

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Champs qui changent la taille de l'axe ou du profil : l'axe doit rester dans le profil. */
/**
 * Bloc « Plus de réglages » (encombrement, matière, limites, frottement) : replié par défaut.
 * Son état est gardé quand l'écran se reconstruit (changement d'unité, retour sur l'écran).
 */
let moreOpen = false;

const AXIS_FIELDS: readonly FieldKey[] = ['D0', 'Da', 'flatAcross', 'keyW', 'keyT', 'boreSides', 'grooveClearance'];

/** Champs de longueur : saisis et affichés dans l'unité du projet, gardés en mm. */
const LENGTH_FIELDS: readonly FieldKey[] = [
  'D0',
  'thickness',
  'rollerD',
  'grooveDepth',
  'grooveClearance',
  'grooveOuterD',
  'Da',
  'flatAcross',
  'keyW',
  'keyT',
  'wallMin',
  'Dmax',
  'guideL',
  'overhangB',
];

/** Bulle d'aide « ? » affichée à côté de certains champs. */
const FIELD_HELP: Partial<Record<FieldKey, HelpId>> = {
  D0: 'D0',
  thickness: 'thickness',
  thetaF: 'position',
  Da: 'bore',
  flatAcross: 'flatAcross',
  keyW: 'key',
  wallMin: 'wall',
  Dmax: 'Dmax',
  alphaMaxDeg: 'alpha',
};

/** Champ numérique avec unité (« mm » = une longueur, affichée dans l'unité du projet). */
function field(key: FieldKey, label: string, unit: string, note = ''): string {
  const u = unit === 'mm' ? unitSymbol() : unit;
  const h = FIELD_HELP[key];
  return `<label class="cp-field"><span class="field-lbl">${label}${h ? helpBtn(h) : ''}</span>
    <span class="field"><input data-c="${key}" inputmode="decimal" autocomplete="off"><span class="unit">${u}</span></span>
    ${note ? `<span class="field-note" data-note="${key}">${note}</span>` : `<span class="field-note" data-note="${key}"></span>`}</label>`;
}

/** Nombre pour un champ (virgule décimale, sans zéros inutiles). */
function show(v: number): string {
  return String(Number(v.toPrecision(10))).replace('.', ',');
}

export class CamPage {
  private view: CamView;
  private rafId = 0;
  /** Angle de came choisi au curseur (rad) */
  private angle = 0;
  private cleanup: (() => void)[] = [];
  private el: { root: HTMLElement; params: HTMLElement; checks: HTMLElement; legend: HTMLElement; angle: HTMLInputElement; angleVal: HTMLElement };

  constructor(
    host: HTMLElement,
    private store: Store,
  ) {
    document.title = 'Cam Generator — Came';
    const root = document.createElement('div');
    root.className = 'ed cam-page';
    root.innerHTML = `
      ${topbarHtml('came')}
      <main class="cp-main">
        <section class="panel cp-params"><div class="panel-body" data-ref="params"></div></section>
        <section class="panel cp-view">
          <div class="panel-head"><h2>Profil de la came</h2><span class="legend" data-ref="legend"></span></div>
          <div class="canvas-wrap"><canvas data-ref="cam" aria-label="Profil de la came"></canvas></div>
          <div class="statusbar">
            <label class="angle-ctl">Angle de came θ
              <input type="range" min="0" max="360" step="0.5" value="0" data-ref="angle">
              <span class="mono" data-ref="angleVal">0,0°</span></label>
            <span class="muted">molette : zoom · glisser : déplacer · double-clic : recadrer</span>
            <button class="btn btn-small" data-act="fit">Recadrer</button>
          </div>
        </section>
        <section class="panel cp-checks"><div class="panel-body" data-ref="checks"></div></section>
      </main>
      ${FOOTER_HTML}`;
    host.appendChild(root);
    const q = <T extends HTMLElement>(ref: string) => root.querySelector<T>(`[data-ref="${ref}"]`)!;
    this.el = {
      root,
      params: q('params'),
      checks: q('checks'),
      legend: q('legend'),
      angle: q<HTMLInputElement>('angle'),
      angleVal: q('angleVal'),
    };
    this.view = new CamView(q<HTMLCanvasElement>('cam'), store, this.requestRender, {
      segmentColors: false,
      zoomable: true,
      angle: () => this.angle,
    });
    this.renderParams();
    this.syncParams();
    this.renderChecks();
    this.bind();
    this.cleanup.push(
      store.subscribe((_st, changed) => {
        this.requestRender();
        if (changed.has('sketch') || changed.has('D0') || changed.has('sigma') || CAM_KEYS.some((k) => changed.has(k))) {
          this.syncParams();
          this.renderChecks();
        }
      }),
    );
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.cleanup.forEach((f) => f());
    this.view.dispose();
    this.el.root.remove();
  }

  private requestRender = (): void => {
    if (!this.rafId) this.rafId = requestAnimationFrame(this.frame);
  };

  private frame = (now: number): void => {
    this.rafId = 0;
    if (this.view.draw(now)) this.requestRender();
  };

  // ---------- Réglages ----------

  private renderParams(): void {
    const st = this.store.state;
    // Ouvert d'office si l'un de ses réglages n'est plus à sa valeur de départ.
    const custom =
      st.Dmax > 0 || st.wallMin !== null || st.alphaMaxDeg !== 30 ||
      st.frictionF !== null || st.guideL !== null || st.overhangB !== null;
    const open = moreOpen || custom;
    this.el.params.innerHTML = `
      <h3 class="section">Type de came${helpBtn('camType')}</h3>
      <div class="seg" role="group" aria-label="Type de came">
        <button data-gv="0">Ouverte (ressort)</button><button data-gv="1">À rainure</button>
      </div>
      <p class="hint" data-gvhint="0">Le suiveur est plaqué contre le profil par un ressort.</p>
      <p class="hint" data-gvhint="1">Le galet roule dans une rainure creusée dans un plateau rond : il est guidé des deux côtés, sans ressort. Seulement avec un galet.</p>
      <div class="cp-groove" data-groove>
        <div class="cp-grid">
          ${field('grooveDepth', 'Profondeur p', 'mm')}
          ${field('grooveClearance', 'Jeu j', 'mm')}
        </div>
        ${field('grooveOuterD', 'Diamètre du plateau', 'mm')}
        <p class="hint">Parois à r_g + j/2 de la courbe primitive, qui est le milieu de la rainure.</p>
      </div>

      <h3 class="section">Suiveur${helpBtn('follower')}</h3>
      <div class="seg" role="group" aria-label="Type de suiveur">
        ${FOLLOWERS.map((f) => `<button data-follower="${f.id}">${f.label}</button>`).join('')}
      </div>
      <div data-show="roller">${field('rollerD', 'Diamètre du galet', 'mm')}</div>
      <p class="hint" data-show="knife">Pointe : le profil réel est la courbe tracée par la pointe.</p>
      <p class="hint" data-show="roller">Galet : son centre suit la courbe primitive (pointillés) ; le profil réel est décalé de r_g vers l’intérieur.</p>
      <p class="hint" data-show="flat">Plat : plateau perpendiculaire à l’axe du suiveur ; angle de pression nul, mais le contact se décale sur le plateau.</p>

      <h3 class="section">Dimensions</h3>
      <div class="cp-grid">
        ${field('D0', 'Diamètre de base D0', 'mm')}
        ${field('thickness', 'Épaisseur (pièce 3D)', 'mm')}
      </div>

      <h3 class="section">Rotation</h3>
      <span class="field-lbl">Sens de rotation${helpBtn('sense')}</span>
      <div class="seg" role="group" aria-label="Sens de rotation">
        <button data-sigma="-1">Horaire</button><button data-sigma="1">Trigo</button>
      </div>
      <span class="field-lbl">Position du suiveur${helpBtn('position')}</span>
      <div class="seg" role="group" aria-label="Position du suiveur">
        ${POSITIONS.map((p) => `<button data-tf="${p.deg}">${p.label}</button>`).join('')}
      </div>
      ${field('thetaF', 'Angle libre θ_f (0° = à droite, 90° = au-dessus)', '°')}

      <h3 class="section">Axe de la came${helpBtn('bore')}</h3>
      <div class="bore-kinds" role="group" aria-label="Forme de l’axe">
        ${BORE_CHOICES.map((b) => `<button data-bk="${b.id}" title="${b.title}"><svg viewBox="0 0 20 20" aria-hidden="true">${b.icon}</svg><span>${b.label}</span></button>`).join('')}
      </div>
      <p class="hint" data-bore="point">Pas de trou : seul le centre de rotation est marqué (un point dans le DXF, à pointer ou percer).</p>
      <div class="cp-grid" data-bore="round flat dflat key polygon">
        ${field('Da', 'Diamètre Da', 'mm')}
        <div data-bore="flat dflat">${field('flatAcross', 'Cote sur plat', 'mm')}</div>
        <div data-bore="polygon">${field('boreSides', 'Nombre de côtés', '')}</div>
      </div>
      <div class="cp-grid" data-bore="key">
        ${field('keyW', 'Largeur de clavette b', 'mm')}
        ${field('keyT', 'Profondeur t2 (moyeu)', 'mm')}
      </div>
      <div class="cp-grid" data-bore="flat dflat key polygon">
        ${field('boreAngle', 'Orientation de l’axe', '°')}
      </div>
      <details class="cp-more" data-ref="more"${open ? ' open' : ''}>
      <summary class="cp-more-btn"><span class="cp-more-title">Plus de réglages</span>
        <span class="cp-more-sub">encombrement, angle limite, frottement</span></summary>
      <h3 class="section">Encombrement</h3>
      <div class="cp-grid">
        ${field('wallMin', 'Paroi minimale', 'mm')}
        ${field('Dmax', 'Diamètre max Dmax', 'mm')}
      </div>

      <h3 class="section">Limites</h3>
      ${field('alphaMaxDeg', 'Angle de pression limite α max', '°', '30° conseillé pour un suiveur en translation.')}
      <details class="cp-details" data-ref="friction">
        <summary>Frottement dans le guide (option)${helpBtn('friction')}</summary>
        <div class="cp-grid">
          ${field('frictionF', 'Coefficient f', '')}
          ${field('guideL', 'Longueur du guide L', 'mm')}
        </div>
        ${field('overhangB', 'Porte-à-faux b (guide → contact)', 'mm')}
        <p class="hint">Coincement si tan α ≥ L / (2·f·b) ; plat : si le décalage du contact |e| ≥ L / (2·f). Modèle simplifié.</p>
      </details>
      </details>`;
    const more = this.el.params.querySelector<HTMLDetailsElement>('[data-ref="more"]')!;
    more.addEventListener('toggle', () => (moreOpen = more.open));
  }

  /** Met les valeurs du store dans les champs (sans toucher au champ en cours de saisie). */
  private syncParams(): void {
    const st = this.store.state;
    const cfg = this.store.camConfig();
    const box = this.el.params;
    const set = (key: FieldKey, value: string, placeholder = '') => {
      const inp = box.querySelector<HTMLInputElement>(`[data-c="${key}"]`);
      if (!inp) return;
      inp.placeholder = placeholder;
      if (document.activeElement !== inp) {
        inp.value = value;
        inp.classList.remove('bad');
      }
    };
    const note = (key: FieldKey, text: string) => {
      const n = box.querySelector<HTMLElement>(`[data-note="${key}"]`);
      if (n) n.textContent = text;
    };
    // Un message « axe trop grand » laissé par commitField s'efface à la mise à jour suivante.
    box.querySelectorAll<HTMLElement>('.field-note.err-note').forEach((n) => {
      n.classList.remove('err-note');
      n.textContent = '';
    });
    const L = (v: number) => formatLength(v, Math.max(cfg.R0, 1e-9));
    const auto = (v: number) => `auto : ${show(Number(toU(v).toFixed(uDecimals(Math.max(v, 1e-9)))))}`;
    set('D0', showU(st.D0));
    note('D0', `R0 = ${L(cfg.R0)}`);
    set('thickness', showU(st.thickness));
    set('rollerD', st.rollerD === null ? '' : showU(st.rollerD), auto(defaultRollerD(st.D0)));
    note('rollerD', `r_g = ${L(cfg.rg)}`);
    const grooved = st.groove && st.follower === 'roller';
    box.querySelectorAll<HTMLButtonElement>('[data-gv]').forEach((b) => b.classList.toggle('on', (b.dataset.gv === '1') === grooved));
    box.querySelectorAll<HTMLElement>('[data-gvhint]').forEach((e) => (e.hidden = (e.dataset.gvhint === '1') !== grooved));
    box.querySelectorAll<HTMLElement>('[data-groove]').forEach((e) => (e.hidden = !grooved));
    const ga = st.sketch.nodes.length > 0 ? this.store.camAnalysis().groove : null;
    const depth = cfg.groove ? cfg.groove.depth : defaultGrooveDepth(st.thickness);
    set('grooveDepth', st.grooveDepth === null ? '' : showU(st.grooveDepth), auto(defaultGrooveDepth(st.thickness)));
    note('grooveDepth', depth >= st.thickness ? 'Doit rester inférieure à l’épaisseur.' : `fond : ${L(st.thickness - depth)} sous la rainure`);
    set('grooveClearance', st.grooveClearance === null ? '' : showU(st.grooveClearance), 'auto : 0');
    note('grooveClearance', `largeur de rainure = Ø galet + j = ${L(2 * cfg.rg + (cfg.groove ? cfg.groove.clearance : 0))}`);
    set('grooveOuterD', st.grooveOuterD === null ? '' : showU(st.grooveOuterD), ga ? auto(2 * ga.outerWall + 2 * ga.width) : 'auto');
    note('grooveOuterD', ga ? `paroi entre la rainure et le bord : ${L(ga.ring)}` : '');
    const tfDeg = ((radToDeg(st.thetaF) % 360) + 360) % 360;
    set('thetaF', show(Math.round(tfDeg * 1e6) / 1e6));
    const kind = st.boreKind;
    set('Da', st.Da > 0 ? showU(st.Da) : '', 'à saisir');
    const Da = kind === 'point' ? 0 : st.Da;
    const label = (key: FieldKey, text: string) => {
      const l = box.querySelector(`[data-c="${key}"]`)?.closest('.cp-field')?.querySelector('.field-lbl');
      if (l) l.textContent = text;
    };
    label('Da', kind === 'polygon' ? 'Cote sur plats (Ø inscrit)' : 'Diamètre Da');
    label('flatAcross', kind === 'dflat' ? 'Distance entre les plats' : 'Cote sur plat');
    const n = polygonSides({ sides: st.boreSides });
    // L'axe doit rester dans le profil : rayon extérieur < R0 + s_min (Ø max au sens du champ Da).
    const an = st.sketch.nodes.length > 0 ? this.store.camAnalysis() : null;
    const maxD =
      an && Number.isFinite(an.rInner) && kind !== 'point'
        ? maxBoreDiameter((D) => camConfigOf({ ...st, Da: D }).bore, an.rInner)
        : null;
    note(
      'Da',
      [
        kind === 'polygon' && Da > 0 ? `Ø sur angles : ${L(Da / Math.cos(Math.PI / n))}` : '',
        maxD !== null ? `max : ${L(maxD)} (rayon de l’axe < R0 + s min = ${L(an!.rInner)})` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
    set('boreSides', String(st.boreSides));
    note('boreSides', POLYGON_NAMES[n] ? `axe ${POLYGON_NAMES[n]}` : '3 à 12');
    const baDeg = Math.round((((radToDeg(st.boreAngle) % 360) + 360) % 360) * 1e6) / 1e6;
    set('boreAngle', show(baDeg));
    note('boreAngle', '0° = vers le suiveur, sens trigo.');
    set('flatAcross', st.flatAcross === null ? '' : showU(st.flatAcross), Da > 0 ? auto(flatDefault(Da, kind)) : '');
    const key = keyDefaults(Da);
    set('keyW', st.keyW === null ? '' : showU(st.keyW), Da > 0 ? auto(key.w) : '');
    set('keyT', st.keyT === null ? '' : showU(st.keyT), Da > 0 ? auto(key.t) : '');
    note('keyT', Da > 0 && st.keyW === null && st.keyT === null ? 'Proposé d’après DIN 6885.' : '');
    set('wallMin', st.wallMin === null ? '' : showU(st.wallMin), Da > 0 ? auto(wallDefault(Da)) : '—');
    set('Dmax', st.Dmax > 0 ? showU(st.Dmax) : '', 'facultatif');
    set('alphaMaxDeg', show(st.alphaMaxDeg));
    set('frictionF', st.frictionF === null ? '' : show(st.frictionF), 'ex. 0,15');
    set('guideL', st.guideL === null ? '' : showU(st.guideL));
    set('overhangB', st.overhangB === null ? '' : showU(st.overhangB));
    box.querySelectorAll<HTMLButtonElement>('[data-bk]').forEach((b) => b.classList.toggle('on', b.dataset.bk === kind));
    box.querySelectorAll<HTMLButtonElement>('[data-follower]').forEach((b) => b.classList.toggle('on', b.dataset.follower === st.follower));
    box.querySelectorAll<HTMLButtonElement>('[data-sigma]').forEach((b) => b.classList.toggle('on', Number(b.dataset.sigma) === st.sigma));
    box.querySelectorAll<HTMLButtonElement>('[data-tf]').forEach((b) => b.classList.toggle('on', Math.abs(Number(b.dataset.tf) - tfDeg) < 1e-9));
    box.querySelectorAll<HTMLElement>('[data-show]').forEach((e) => (e.hidden = e.dataset.show !== st.follower));
    box.querySelectorAll<HTMLElement>('[data-bore]').forEach((e) => (e.hidden = !e.dataset.bore!.split(' ').includes(kind)));
    const fr = box.querySelector<HTMLDetailsElement>('[data-ref="friction"]');
    if (fr && cfg.friction && !fr.open) fr.open = true;
    // Légende.
    const items = [
      '<span><i class="lg lg-profile"></i>Profil réel</span>',
      st.follower === 'roller' ? `<span><i class="lg lg-pitch"></i>${cfg.groove ? 'Milieu de la rainure' : 'Courbe primitive'}</span>` : '',
      cfg.groove ? '<span><i class="lg lg-groove"></i>Fond de rainure</span>' : '',
      '<span><i class="lg lg-base"></i>Cercle de base</span>',
      st.follower !== 'flat' ? `<span><i class="lg lg-alpha"></i>α &gt; ${formatNumber(st.alphaMaxDeg, 0)}°</span>` : '',
      '<span><i class="lg lg-lost"></i>Contact perdu</span>',
      cfg.Dmax > 0 ? '<span><i class="lg lg-dmax"></i>Dmax</span>' : '',
    ];
    this.el.legend.innerHTML = items.join('');
  }

  private commitField(key: FieldKey, input: HTMLInputElement): void {
    const text = input.value.trim();
    const raw = text === '' ? NaN : parseNumber(text);
    const v = LENGTH_FIELDS.includes(key) ? fromU(raw) : raw;
    const bad = () => input.classList.add('bad');
    input.classList.remove('bad');
    const patch: Partial<EditorState> = {};
    switch (key) {
      case 'D0':
      case 'thickness':
        if (v > 0) patch[key] = v;
        else return bad();
        break;
      case 'thetaF':
        if (Number.isFinite(v)) patch.thetaF = degToRad(((v % 360) + 360) % 360);
        else return bad();
        break;
      case 'Da':
        // Vide ou 0 : plus de trou, l'axe devient un point.
        if (text === '' || v === 0) Object.assign(patch, { Da: 0, boreKind: 'point' });
        else if (v > 0) patch.Da = v;
        else return bad();
        break;
      case 'Dmax':
        if (text === '') patch[key] = 0;
        else if (v >= 0) patch[key] = v;
        else return bad();
        break;
      case 'boreAngle':
        if (text === '') patch.boreAngle = 0;
        else if (Number.isFinite(v)) patch.boreAngle = degToRad(((v % 360) + 360) % 360);
        else return bad();
        break;
      case 'boreSides':
        if (Number.isInteger(v) && v >= 3 && v <= 12) patch.boreSides = v;
        else return bad();
        break;
      case 'alphaMaxDeg':
        if (v > 0 && v < 90) patch.alphaMaxDeg = v;
        else return bad();
        break;
      case 'wallMin':
        if (text === '') patch.wallMin = null;
        else if (v >= 0) patch.wallMin = v;
        else return bad();
        break;
      case 'grooveClearance':
        if (text === '') patch.grooveClearance = null;
        else if (v >= 0) patch.grooveClearance = v;
        else return bad();
        break;
      default:
        if (text === '') patch[key] = null;
        else if (v > 0) patch[key] = v;
        else return bad();
    }
    // L'axe doit rester plus petit que le profil : valeur refusée, avec la cote à respecter.
    if (AXIS_FIELDS.includes(key)) {
      const pb = this.store.axisProblem(patch);
      if (pb) {
        const L = (v: number) => formatLength(v, Math.max(this.store.R0, 1e-9));
        const text =
          key === 'D0'
            ? `Trop petit : le profil toucherait l’axe (rayon ${L(pb.rAxis)}). Il faut D0 > ${L(pb.minD0)}, ou un axe plus petit.`
            : key === 'grooveClearance'
              ? `Jeu trop grand : la paroi intérieure toucherait l’axe (rayon ${L(pb.rAxis)} ≥ ${L(pb.rInner)}).`
              : `Trop grand : rayon de l’axe ${L(pb.rAxis)} ≥ rayon mini du profil R0 + s min = ${L(pb.rInner)}. Ø max : ${L(pb.maxD)}.`;
        const n = this.el.params.querySelector<HTMLElement>(`[data-note="${key}"]`);
        if (n) {
          n.textContent = text;
          n.classList.add('err-note');
        }
        return bad();
      }
    }
    this.store.set(patch);
    this.syncParams();
  }

  private bind(): void {
    const root = this.el.root;
    const listen = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void) => {
      root.addEventListener(type, f);
      this.cleanup.push(() => root.removeEventListener(type, f));
    };
    listen('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!b) return;
      const st = this.store.state;
      if (b.dataset.follower) {
        const follower = b.dataset.follower as FollowerKind;
        // La rainure n'existe qu'avec un galet : la quitter revient à une came ouverte.
        this.store.set({
          follower,
          ...(follower === 'roller' && st.rollerD === null ? { rollerD: defaultRollerD(st.D0) } : {}),
          ...(follower !== 'roller' ? { groove: false } : {}),
        });
      } else if (b.dataset.gv) {
        const groove = b.dataset.gv === '1';
        // Came à rainure : on passe au galet (Ø proposé s'il est vide).
        this.store.set(
          groove
            ? { groove, follower: 'roller', ...(st.rollerD === null ? { rollerD: defaultRollerD(st.D0) } : {}) }
            : { groove },
        );
      } else if (b.dataset.bk) {
        const boreKind = b.dataset.bk as BoreKind;
        // Une forme avec trou sans diamètre : on propose D0 / 5.
        const patch: Partial<EditorState> = boreKind !== 'point' && !(st.Da > 0) ? { boreKind, Da: defaultBoreD(st.D0) } : { boreKind };
        const pb = this.store.axisProblem(patch);
        if (pb && !this.store.axisProblem({})) {
          const L = (v: number) => formatLength(v, Math.max(this.store.R0, 1e-9));
          toast(`Cette forme d’axe dépasserait le profil (rayon ${L(pb.rAxis)} ≥ R0 + s min = ${L(pb.rInner)}) : réduisez d’abord Da.`, 'err');
          return;
        }
        this.store.set(patch);
      } else if (b.dataset.sigma) {
        this.store.set({ sigma: Number(b.dataset.sigma) === 1 ? 1 : -1 });
      } else if (b.dataset.tf) {
        this.store.set({ thetaF: degToRad(Number(b.dataset.tf)) });
        this.view.resetView();
      } else if (b.dataset.act === 'fit') {
        this.view.resetView();
      } else if (b.dataset.act === 'applyR0') {
        const D0 = d0For(this.store.camAnalysis().r0.min);
        if (D0 > 0) this.store.set({ D0 });
      } else if (b.dataset.act === 'applyMax') {
        const c = this.store.camAnalysis().conflict;
        if (c && c.r0Allowed > 0) {
          // Arrondi au-dessous, à la précision d'affichage dans l'unité du projet.
          const u = perMm();
          const f = Math.pow(10, lengthDecimals(c.r0Allowed * u));
          this.store.set({ D0: (2 * Math.floor(c.r0Allowed * u * f + 1e-9)) / f / u });
        }
      }
    });
    listen('change', (e) => {
      const t = e.target as HTMLInputElement;
      const key = t.dataset.c;
      if (!key) return;
      this.commitField(key as FieldKey, t);
    });
    listen('keydown', (e) => {
      const t = e.target as HTMLInputElement;
      if (e.key === 'Enter' && t.dataset.c) t.blur();
    });
    listen('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t === this.el.angle) {
        const deg = Number(t.value);
        this.angle = degToRad(deg);
        this.el.angleVal.textContent = `${formatNumber(deg, 1)}°`;
        this.requestRender();
      }
    });
  }

  // ---------- Vérifications ----------

  private renderChecks(): void {
    const st = this.store.state;
    const sk = st.sketch;
    const box = this.el.checks;
    const next = `<a class="btn btn-p cp-next" href="#/export">Suivant : exporter →</a>
      <a class="cp-bonus" href="#/animation">Plus : voir la came tourner ›</a>`;
    if (sk.nodes.length === 0) {
      box.innerHTML = `<h3 class="section">Vérifications</h3>
        <p class="muted">Aucune loi pour l’instant : la came est son cercle de base.</p>
        <p><a href="#/editeur/dessin">← Tracer la loi s(θ) (étape 1)</a></p>${next}`;
      return;
    }
    const cfg = this.store.camConfig();
    const law = this.store.lawAnalysis();
    const c = this.store.camAnalysis();
    const geo = this.store.camGeometry();
    const scale = Math.max(cfg.R0 + c.sMax, Math.abs(c.sMin), cfg.Dmax / 2, 1e-9);
    const L = (v: number) => formatLength(v, scale);
    const deg = (r: number) => `${formatNumber(radToDeg(r), 1)}°`;
    const parts: string[] = ['<h3 class="section">Vérifications</h3>'];
    parts.push(`<div class="kv"><span>Course${helpBtn('stroke')}</span><span class="v">${L(c.stroke)}</span></div>`);
    parts.push(`<div class="kv"><span>Diamètre de base D0</span><span class="v">${L(2 * cfg.R0)}</span></div>`);
    if (c.groove)
      parts.push(
        `<div class="kv"><span>Ø du plateau${c.groove.plateAuto ? ' (proposé)' : ''}</span><span class="v">${L(c.outerDiameter)}</span></div>`,
      );
    else
      parts.push(
        `<div class="kv"><span>Diamètre extérieur 2·(R0 + s max)</span><span class="v">${L(c.outerDiameter)}</span></div>`,
      );
    if (cfg.follower === 'roller')
      parts.push(`<div class="kv"><span>Galet</span><span class="v">Ø ${L(2 * cfg.rg)}</span></div>`);
    if (c.groove)
      parts.push(
        `<div class="kv"><span>Rainure (largeur × profondeur)</span><span class="v">${L(c.groove.width)} × ${L(c.groove.depth)}</span></div>`,
      );

    // Angle de pression.
    const limit = formatNumber(radToDeg(cfg.alphaMax), 0);
    if (cfg.follower === 'flat') {
      const p = c.plate!;
      parts.push(`<div class="ok-box"><div class="kv"><span><strong>Angle de pression</strong></span><span class="v">0°</span></div>
        <div class="small">Plateau perpendiculaire à l’axe. Le contact se décale de e = ${L(p.eMin)} à ${L(p.eMax)} :
        plateau centré d’au moins ${L(2 * Math.max(-p.eMin, p.eMax))}, ${L(p.width)} avec 10 % de marge.</div></div>`);
    } else if (law.defined) {
      const bad = c.maxAlpha > cfg.alphaMax + 1e-12;
      parts.push(`<div class="${bad ? 'alert-box' : 'ok-box'}">
        <div class="kv"><span><strong>Angle de pression max</strong>${helpBtn('alpha')}</span><span class="v">${deg(c.maxAlpha)}</span></div>
        <div class="small">${
          bad
            ? `Limite conseillée : ${limit}°. Zones : ${zonesText(c.alphaZones)}. Le suiveur risque de se coincer.`
            : `à θ = ${deg(c.maxAlphaTheta)} · sous la limite de ${limit}°.`
        }${cfg.follower === 'roller' ? ' (calculé au centre du galet)' : ''}</div></div>`);
    }

    // R0 minimal.
    const r0 = c.r0;
    const D0min = d0For(r0.min);
    const already = Math.abs(D0min - st.D0) < 1e-9 * Math.max(1, st.D0);
    parts.push(`<div class="kv"><span>R0 minimal</span><span class="v">${L(r0.min)}</span></div>
      <div class="small muted">${r0Reason(r0.governing, cfg.follower, !!c.groove)}${
        r0.max !== null ? ` · R0 max permis par ${c.groove && !c.groove.plateAuto ? 'le plateau' : 'Dmax'} : ${L(r0.max)}` : ''
      }</div>`);
    if (c.conflict) {
      const k = c.conflict;
      const sharpCorners = law.corners.some((x) => x.after < x.before);
      const sol: string[] = [];
      if (k.strokeAllowed !== null) sol.push(`Réduire la course à ${L(k.strokeAllowed)} (au lieu de ${L(c.stroke)}).`);
      else sol.push('Même une course nulle ne passe pas : agrandir Dmax ou réduire l’alésage.');
      sol.push('Étaler la montée et la descente sur plus de degrés : la pente s′ baisse, donc α aussi.');
      if (cfg.follower === 'knife') sol.push('Passer à un suiveur à galet : α est pris au centre du galet, R0 baisse de r_g.');
      if (k.flatR0 !== null)
        sol.push(
          `Passer à un suiveur plat (α = 0) : R0 minimal ${L(k.flatR0)}${k.flatR0 <= k.r0Allowed ? ', compatible avec Dmax' : ', encore trop grand'}${sharpCorners ? ' (mais un plateau ne suit pas les angles vifs de la loi)' : ''}.`,
        );
      if (k.alphaAtAllowed !== null)
        sol.push(`Accepter un α plus grand : avec R0 = ${L(k.r0Allowed)}, α max = ${deg(k.alphaAtAllowed)}.`);
      const byPlate = !!c.groove && !c.groove.plateAuto;
      const limitText = !c.groove
        ? 'Dmax impose R0 ≤ Dmax/2 − s max'
        : byPlate
          ? 'le plateau impose R0 ≤ Ø plateau/2 − s max − r_g − r_w (la rainure doit y tenir)'
          : 'Dmax impose R0 ≤ Dmax/2 − s max − r_g − 3·r_w (rainure et couronne du plateau)';
      parts.push(`<div class="alert-box"><strong>Conflit avec ${byPlate ? 'le plateau' : 'Dmax'}</strong>
        <div class="small">Il faut R0 ≥ ${L(k.r0Needed)} (${r0Reason(r0.governing, cfg.follower, !!c.groove)}), mais ${limitText}
        = ${L(k.r0Allowed)}. Solutions :</div>
        <ul class="small cp-sol">${sol.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
        ${k.r0Allowed > 0 ? `<button class="btn btn-small" data-act="applyMax">Prendre le plus grand R0 permis (${L(k.r0Allowed)})</button>` : ''}
      </div>`);
    } else {
      parts.push(
        `<button class="btn btn-p cp-apply" data-act="applyR0" ${already ? 'disabled' : ''}>Appliquer R0 minimal (D0 = ${L(D0min)})</button>`,
      );
    }

    // Courbure.
    const lines: string[] = [];
    if (c.rhoConvex) parts.push(`<div class="kv"><span>Rayon de courbure mini (bosses)</span><span class="v">${L(c.rhoConvex.value)}</span></div>`);
    if (c.rhoConcave)
      parts.push(
        `<div class="kv"><span>Rayon mini des creux</span><span class="v">${L(c.rhoConcave.value)}</span></div>
        <div class="small muted">Une fraise de rayon plus grand ne passe pas dans les creux.</div>`,
      );

    // Paroi, Dmax, coincement.
    if (c.wall) {
      if (c.wall.breaks)
        lines.push(
          cfg.bore.kind !== 'round'
            ? `<div class="errline">L’axe dépasse le profil de ${L(-c.wall.value)}. Réduisez l’axe, tournez-le (orientation) ou augmentez D0.</div>`
            : `<div class="errline">L’axe dépasse le profil : rayon de l’axe ${L(c.rInner - c.wall.value)} ≥ rayon mini du profil R0 + s min = ${L(c.rInner)}. Réduisez l’axe ou augmentez D0 (D0 > ${L(2 * (cfg.R0 - c.wall.value))}).</div>`,
        );
      else if (!c.wall.ok)
        lines.push(
          `<div class="warnline">Paroi autour de l’alésage : ${L(c.wall.value)} &lt; ${L(c.wall.min)} demandés (il manque ${lackText(c.wall.min - c.wall.value)}).</div>`,
        );
      else lines.push(`<div class="checkline">Paroi autour de l’alésage : ${L(c.wall.value)} ≥ ${L(c.wall.min)}</div>`);
    }
    if (c.dmax) {
      if (c.dmax.exceeded && c.groove)
        lines.push(`<div class="warnline">Le plateau dépasse Dmax de ${L(c.dmax.excess)} au rayon (en rouge).</div>`);
      else if (c.dmax.exceeded)
        lines.push(`<div class="warnline">Dépasse Dmax de ${L(c.dmax.excess)} (zone en rouge) : θ = ${zonesText(c.dmax.zones)}.</div>`);
      else lines.push(`<div class="checkline">Tient dans Dmax = ${L(cfg.Dmax)}</div>`);
    }
    if (c.groove) {
      const g = c.groove;
      if (g.depth >= st.thickness)
        lines.push(`<div class="errline">Rainure aussi profonde que la came (${L(g.depth)} ≥ ${L(st.thickness)}) : le centre se détacherait. Réduisez la profondeur p.</div>`);
      else lines.push(`<div class="checkline">Fond de la rainure : ${L(st.thickness - g.depth)} d’épaisseur</div>`);
      if (g.ring <= 0)
        lines.push(`<div class="errline">La rainure sort du plateau : Ø du plateau d’au moins ${L(2 * g.outerWall)} (paroi comprise : ${L(2 * g.outerWall + 2 * g.width)}).</div>`);
      else lines.push(`<div class="checkline">Paroi entre la rainure et le bord du plateau : ${L(g.ring)}</div>`);
      const lostOut = geo.lostOuter ?? [];
      if (lostOut.length)
        lines.push(
          `<div class="warnline">Paroi extérieure rognée à θ = ${zonesText(lostOut)} : un creux de la courbe primitive est plus serré que le galet, qui ne touche plus cette paroi (jeu local). Augmentez D0 ou prenez un galet plus petit.</div>`,
        );
      else lines.push('<div class="checkline">Galet guidé des deux côtés partout : pas de ressort de rappel</div>');
    }
    if (c.jam) {
      const lim = c.jam.kind === 'alpha' ? `α limite ${deg(c.jam.limit)}` : `décalage limite ${L(c.jam.limit)}`;
      if (c.jam.zones.length) lines.push(`<div class="warnline">Risque de coincement (${lim}) : θ = ${zonesText(c.jam.zones)}.</div>`);
      else lines.push(`<div class="checkline">Pas de coincement dans le guide (${lim})</div>`);
    }

    // Profil.
    if (law.corners.length) {
      const sharp = law.corners.filter((k) => k.after < k.before).length;
      const where = law.corners.length <= 6 ? ` à θ = ${law.corners.map((k) => deg(k.theta)).join(', ')}` : ` (${law.corners.length})`;
      const extra =
        cfg.follower !== 'knife' && sharp
          ? ` : ${sharp} arête${sharp > 1 ? 's' : ''} saillante${sharp > 1 ? 's' : ''}, que le ${cfg.follower === 'flat' ? 'plateau' : 'galet'} ne peut pas suivre exactement (aucun R0 ne corrige cela)`
          : ' : la vitesse du suiveur change d’un coup (choc)';
      lines.push(`<div class="warnline">Angles vifs${where}${extra}. Lissez la loi (spline, lois standards ou points imposés lissés).</div>`);
    }
    if (law.jumps.length) lines.push(`<div class="warnline">${law.jumps.length} saut${law.jumps.length > 1 ? 's' : ''} dans la loi : voir l’étape 1.</div>`);
    if (isComplete(sk) && law.jumps.length === 0) lines.push('<div class="checkline">Profil fermé</div>');
    else if (!isComplete(sk)) lines.push('<div class="warnline">Loi incomplète : la partie non définie reste le cercle de base.</div>');
    if (!geo.valid || c.centerCrossing) lines.push('<div class="errline">Le profil passe par l’axe (R0 + s ≤ 0) : augmentez D0.</div>');
    else if (geo.lost.length) {
      const why =
        cfg.follower === 'flat'
          ? 'rebroussement (R0 + s + s″ ≤ 0) : le plateau ne touche plus la came'
          : 'le galet est plus gros que la courbure de la came (ou un creux est trop étroit) : il ne touche plus le fond';
      lines.push(`<div class="warnline">Profil rogné à θ = ${zonesText(geo.lost)} : ${why}. La loi n’y est pas suivie (pointillés orange).</div>`);
    } else lines.push('<div class="checkline">Pas d’auto-intersection : le suiveur suit la loi partout</div>');
    parts.push(`<div class="cp-lines">${lines.join('')}</div>`);
    parts.push(`<p class="small muted">Calcul tous les 0,5° (720 points).</p>`);
    parts.push(next);
    box.innerHTML = parts.join('');
  }
}

