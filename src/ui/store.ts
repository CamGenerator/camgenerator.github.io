/**
 * État de l'éditeur (une seule source de vérité) + sauvegarde automatique
 * dans le navigateur (localStorage), pour ne rien perdre en rechargeant la page.
 */

import { analyzeSketch, type LawAnalysis } from '../core/analysis';
import { degToRad } from '../core/angles';
import {
  analyzeCam,
  withRealWall,
  innerRadius,
  maxBoreDiameter,
  flatDefault,
  keyDefaults,
  wallDefault,
  BORE_KINDS,
  type BoreKind,
  type CamAnalysis,
  type CamConfig,
  type FollowerKind,
} from '../core/cam';
import { camGeometry, type CamGeometry } from '../core/camGeometry';
import { createHistory, type History } from '../core/history';
import { isExportUnit, isQuality, type ExportUnit, type Quality, type TraceMode } from '../core/exporters';
import { kinematics, lawShocks, type Kinematics } from '../core/kinematics';
import { boreClearance, boreOuterRadius, hasHole } from '../core/bore';
import { isLawKind } from '../core/laws';
import type { Sense } from '../core/profile';
import type { Pt } from '../core/arcs';
import { PAPERS, followerTravel, type PaperId, type Travel } from '../core/drawingMachine';
import {
  emptySketch,
  evaluateSketch,
  fixSketch,
  jumps,
  sRangeOf,
  sketchFromPoints,
  type Edge,
  type SNode,
  type Sketch,
} from '../core/sketch';

/** Balayage « radar » d'un arc qui vient de changer (≈ 300 ms). */
export interface Sweep {
  /** θ début et fin (rad), fin > début, fin peut dépasser 2π */
  from: number;
  to: number;
  /** Loi avant la modification (dessinée devant la tête du balayage) */
  old: Sketch;
  start: number;
  duration: number;
}

export type Tool = 'select' | 'point' | 'line' | 'arc' | 'spline' | 'dwell';

export type Selection = { kind: 'node'; index: number } | { kind: 'edge'; index: number } | null;

/** Réglages de l'oscilloscope (écran Animation). */
export interface ScopeSettings {
  /** Courbes affichées */
  s: boolean;
  v: boolean;
  a: boolean;
  j: boolean;
  /** Garde le tour précédent en clair au lieu d'effacer la trace */
  persist: boolean;
  /** Abscisse : angle de came ou temps */
  axis: 'theta' | 'time';
}

export const DEFAULT_SCOPE: ScopeSettings = { s: true, v: false, a: false, j: false, persist: false, axis: 'theta' };

/** Éléments facultatifs des exports (V5). */
export interface ExportExtras {
  pitch: boolean;
  baseCircle: boolean;
  marks: boolean;
}

/** Ralentis proposés pour l'animation (1 = temps réel). */
export const SLOWDOWNS = [1, 10, 100, 1000] as const;

export interface EditorState {
  sketch: Sketch;
  /** Diamètre de base D0 (mm) ; R0 = D0 / 2 */
  D0: number;
  sigma: Sense;
  /** Angle du suiveur θ_f (rad), 90° = au-dessus */
  thetaF: number;
  /** Type de suiveur */
  follower: FollowerKind;
  /** Diamètre du galet (mm) ; null = proposé d'après D0 */
  rollerD: number | null;
  /** Came à rainure (galet guidé des deux côtés, V6b) : profondeur, Ø du plateau, jeu (null = valeurs proposées) */
  groove: boolean;
  grooveDepth: number | null;
  grooveOuterD: number | null;
  grooveClearance: number | null;
  /** Axe : diamètre Da (mm ; cote sur plats d'un polygone), forme (« point » = pas de trou), méplat, clavette (null = valeur proposée) */
  Da: number;
  boreKind: BoreKind;
  /** Axe polygonal : nombre de côtés (3 à 12) */
  boreSides: number;
  /** Orientation des méplats, de la clavette ou du polygone (rad, sens trigo ; 0 = vers le suiveur) */
  boreAngle: number;
  flatAcross: number | null;
  keyW: number | null;
  keyT: number | null;
  /** Diamètre max à ne pas dépasser (mm, 0 = non renseigné) */
  Dmax: number;
  /** Paroi minimale (mm) ; null = 25 % de Da */
  wallMin: number | null;
  /** Épaisseur de la came (mm) */
  thickness: number;
  /** Angle de pression limite (degrés) */
  alphaMaxDeg: number;
  /** Frottement dans le guide (option) : f, longueur du guide L, porte-à-faux b */
  frictionF: number | null;
  guideL: number | null;
  overhangB: number | null;
  selection: Selection;
  tool: Tool;
  /** Accroche à la grille et aux extrémités */
  snapGrid: boolean;
  snapEnds: boolean;
  /** Continuité C1 imposée aux nouvelles jonctions */
  defaultC1: boolean;
  /** θ (rad) sous la souris sur le graphe : pilote la rotation de la came */
  hoverTheta: number | null;
  /** θ (rad) sous la souris sur la came : surbrillance seulement */
  camHoverTheta: number | null;
  /** Animation : vitesse de rotation (tr/min), ralenti de l'affichage, oscilloscope */
  rpm: number;
  slowdown: number;
  scope: ScopeSettings;
  /** Unité du projet (saisies, affichages, exports) : choisie à l'accueil, modifiable dans la barre du haut */
  unit: ExportUnit;
  /** Exports : qualité, tracé (segments ou arcs), éléments facultatifs */
  exportQuality: Quality;
  exportMode: TraceMode;
  exportExtras: ExportExtras;
  /** Machine à dessiner (V7) : Ø de la roue, dents côté roue Z1 et côté came Z2, tours visés (null = proposé), feuille */
  machineWheelD: number | null;
  machineZ1: number | null;
  machineZ2: number | null;
  machineTurns: number | null;
  machinePaper: PaperId;
  machineLandscape: boolean;
  /** Messages (import, avertissements) */
  messages: { kind: 'warn' | 'err' | 'ok'; text: string }[];
  sweep: Sweep | null;
}

export type Key = keyof EditorState;
type Listener = (state: EditorState, changed: ReadonlySet<Key>) => void;

const STORAGE_KEY = 'cam-generator.v2';
const STORAGE_KEY_V1 = 'cam-generator.v1';
/** Réglages de la came (écran « Came »), sauvegardés. */
export const CAM_KEYS = [
  'thetaF',
  'follower',
  'rollerD',
  'groove',
  'grooveDepth',
  'grooveOuterD',
  'grooveClearance',
  'Da',
  'boreKind',
  'boreSides',
  'boreAngle',
  'flatAcross',
  'keyW',
  'keyT',
  'Dmax',
  'wallMin',
  'thickness',
  'alphaMaxDeg',
  'frictionF',
  'guideL',
  'overhangB',
] as const satisfies readonly Key[];
/** Réglages de l'écran Animation, sauvegardés. */
export const ANIM_KEYS = ['rpm', 'slowdown', 'scope'] as const satisfies readonly Key[];
/** Réglages de l'écran Export, sauvegardés. */
export const EXPORT_KEYS = ['exportQuality', 'exportMode', 'exportExtras'] as const satisfies readonly Key[];
/** Réglages de l'écran Machine (V7), sauvegardés. */
export const MACHINE_KEYS = [
  'machineWheelD',
  'machineZ1',
  'machineZ2',
  'machineTurns',
  'machinePaper',
  'machineLandscape',
] as const satisfies readonly Key[];
const SAVED_KEYS: Key[] = [
  'unit',
  'sketch',
  'D0',
  'sigma',
  'snapGrid',
  'snapEnds',
  'defaultC1',
  ...CAM_KEYS,
  ...ANIM_KEYS,
  ...EXPORT_KEYS,
  ...MACHINE_KEYS,
];

/** En-tête des fichiers projet (.json). */
export const PROJECT_FORMAT = 'cam-generator';
export const PROJECT_VERSION = 1;

/** État de départ (nouvelle came). */
function defaultState(): EditorState {
  return {
    sketch: emptySketch(true),
    D0: 100,
    sigma: -1,
    thetaF: degToRad(90),
    follower: 'knife',
    rollerD: null,
    groove: false,
    grooveDepth: null,
    grooveOuterD: null,
    grooveClearance: null,
    Da: 0,
    boreKind: 'point',
    boreSides: 6,
    boreAngle: 0,
    flatAcross: null,
    keyW: null,
    keyT: null,
    Dmax: 0,
    wallMin: null,
    thickness: 10,
    alphaMaxDeg: 30,
    frictionF: null,
    guideL: null,
    overhangB: null,
    selection: null,
    tool: 'select',
    snapGrid: true,
    snapEnds: true,
    defaultC1: false,
    hoverTheta: null,
    camHoverTheta: null,
    rpm: 30,
    slowdown: 1,
    scope: { ...DEFAULT_SCOPE },
    unit: 'mm',
    exportQuality: 'standard',
    exportMode: 'segments',
    exportExtras: { pitch: true, baseCircle: false, marks: false },
    machineWheelD: null,
    machineZ1: null,
    machineZ2: null,
    machineTurns: null,
    machinePaper: 'A4',
    machineLandscape: true,
    messages: [],
    sweep: null,
  };
}

/** Nombre arrondi à 2 chiffres significatifs (valeurs proposées). */
function round2(x: number): number {
  if (!(x > 0)) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(x)) - 1);
  return Math.round(x / p) * p;
}

/** Machine à dessiner : Ø de roue proposé = moitié du Ø extérieur de la came, arrondi. */
export function defaultWheelD(outerDiameter: number): number {
  return round2(outerDiameter / 2);
}

/** Diamètre de galet proposé : D0 / 5, arrondi. */
export function defaultRollerD(D0: number): number {
  return round2(D0 / 5);
}

/** Profondeur de rainure proposée : 60 % de l'épaisseur (le fond garde 40 %). */
export function defaultGrooveDepth(thickness: number): number {
  return 0.6 * thickness;
}

/** Diamètre d'axe proposé quand on choisit une forme avec trou : D0 / 5, arrondi. */
export function defaultBoreD(D0: number): number {
  return round2(D0 / 5);
}

/** Réglages de calcul de la came, valeurs proposées comprises. */
export function camConfigOf(st: EditorState): CamConfig {
  const Da = st.Da > 0 ? st.Da : 0;
  const key = keyDefaults(Da);
  const f = st.frictionF ?? 0;
  const L = st.guideL ?? 0;
  const b = st.overhangB ?? 0;
  return {
    R0: st.D0 / 2,
    thetaF: st.thetaF,
    sigma: st.sigma,
    follower: st.follower,
    rg: (st.rollerD ?? defaultRollerD(st.D0)) / 2,
    alphaMax: degToRad(st.alphaMaxDeg),
    bore: {
      D: st.boreKind === 'point' ? 0 : Da,
      kind: st.boreKind,
      across: st.flatAcross ?? flatDefault(Da, st.boreKind),
      keyW: st.keyW ?? key.w,
      keyT: st.keyT ?? key.t,
      sides: st.boreSides,
      angle: st.boreAngle,
    },
    Dmax: st.Dmax > 0 ? st.Dmax : 0,
    wallMin: st.wallMin ?? wallDefault(st.boreKind === 'point' ? 0 : Da),
    friction: f > 0 && L > 0 && (b > 0 || st.follower === 'flat') ? { f, L, b } : null,
    groove:
      st.groove && st.follower === 'roller'
        ? {
            depth: st.grooveDepth ?? defaultGrooveDepth(st.thickness),
            outerD: st.grooveOuterD ?? 0,
            clearance: st.grooveClearance ?? 0,
          }
        : null,
  };
}

export class Store {
  state: EditorState;
  /** Annuler / rétablir du croquis (gardé quand on change d'écran) */
  history: History<Sketch>;
  private listeners: Listener[] = [];
  private lawCache: { sketch: Sketch; R0: number; result: LawAnalysis } | null = null;
  private camCache: { law: LawAnalysis; key: string; result: CamAnalysis } | null = null;
  private geoCache: { sketch: Sketch; key: string; result: CamGeometry } | null = null;
  private kinCache: { law: LawAnalysis; rpm: number; result: Kinematics } | null = null;
  private travelCache: { geo: CamGeometry; key: string; result: Travel | null } | null = null;

  constructor() {
    this.state = defaultState();
    this.load();
    this.history = createHistory(this.state.sketch);
  }

  get R0(): number {
    return this.state.D0 / 2;
  }

  /** Réglages de calcul de la came. */
  camConfig(): CamConfig {
    return camConfigOf(this.state);
  }

  /** Analyse de la loi (suiveur à pointe, R0 courant), mise en cache. */
  lawAnalysis(): LawAnalysis {
    const { sketch } = this.state;
    const R0 = this.R0;
    const c = this.lawCache;
    if (c && c.sketch === sketch && c.R0 === R0) return c.result;
    const result = analyzeSketch(sketch, R0);
    this.lawCache = { sketch, R0, result };
    return result;
  }

  /** Analyse de la came réelle (suiveur, alésage, Dmax…), mise en cache. */
  camAnalysis(): CamAnalysis {
    const law = this.lawAnalysis();
    const cfg = this.camConfig();
    const key = JSON.stringify(cfg);
    const c = this.camCache;
    if (c && c.law === law && c.key === key) return c.result;
    const range = sRangeOf(this.state.sketch, law.samples);
    const corners = law.corners.map((c) => c.theta);
    const base = analyzeCam({ samples: law.samples, d1: law.derivs.d1, d2: law.derivs.d2, corners }, cfg, range);
    // Alésage orienté (méplat, clavette, polygone) : paroi mesurée sur le vrai profil.
    const src = sketchSource(this.state.sketch);
    const result = withRealWall(base, cfg, range, (R0, coarse) => {
      const geo = !coarse && R0 === cfg.R0 ? this.camGeometry() : camGeometry(src, { ...cfg, R0 }, 360);
      return geo.valid ? boreClearance(geo.real, cfg.bore, cfg.thetaF, coarse ? 72 : 144) : null;
    });
    this.camCache = { law, key, result };
    return result;
  }

  /**
   * L'axe tient-il dans le profil si l'on applique `patch` ? Il faut rayon extérieur de l'axe
   * < rayon mini du profil (R0 + s_min). null si oui (ou si la loi est vide) ; sinon les cotes utiles :
   * rayon de l'axe, rayon mini du profil, Ø d'axe max (au sens du champ Da) et D0 min.
   */
  axisProblem(patch: Partial<EditorState>): { rAxis: number; rInner: number; maxD: number; minD0: number } | null {
    const range = sRangeOf(this.state.sketch, this.lawAnalysis().samples);
    if (!range) return null;
    const next: EditorState = { ...this.state, ...patch };
    const cfg = camConfigOf(next);
    if (!hasHole(cfg.bore)) return null;
    const rInner = innerRadius(cfg, range.min);
    const rAxis = boreOuterRadius(cfg.bore);
    if (rAxis < rInner) return null;
    const maxD = maxBoreDiameter((D) => camConfigOf({ ...next, Da: D }).bore, rInner);
    return { rAxis, rInner, maxD, minD0: 2 * (rAxis - rInner + cfg.R0) };
  }

  /** Courbe primitive et profil réel du croquis courant, mis en cache. */
  camGeometry(): CamGeometry {
    const sk = this.state.sketch;
    const cfg = this.camConfig();
    const key = JSON.stringify([cfg.R0, cfg.thetaF, cfg.sigma, cfg.follower, cfg.rg, cfg.groove ? cfg.groove.clearance : null]);
    const c = this.geoCache;
    if (c && c.sketch === sk && c.key === key) return c.result;
    const result = camGeometry(sketchSource(sk), cfg);
    this.geoCache = { sketch: sk, key, result };
    return result;
  }

  /** Came à rainure : paroi extérieure, rayon du plateau et profondeur (null sans rainure ou profil impossible). */
  grooveSolid(): { outer: Pt[]; plateR: number; depth: number } | null {
    const geo = this.camGeometry();
    const g = this.camAnalysis().groove;
    if (!g || !geo.valid || !geo.outer || geo.outer.length < 3) return null;
    return { outer: geo.outer, plateR: g.plateR, depth: g.depth };
  }

  /** Machine à dessiner : position réelle du suiveur sur un tour (720 points), mise en cache. */
  travel(): Travel | null {
    const geo = this.camGeometry();
    const cfg = this.camConfig();
    const key = JSON.stringify([cfg.R0, cfg.thetaF, cfg.sigma, cfg.follower, cfg.rg, cfg.groove ? cfg.groove.clearance : null]);
    const c = this.travelCache;
    if (c && c.geo === geo && c.key === key) return c.result;
    const result = followerTravel(sketchSource(this.state.sketch), geo, cfg);
    this.travelCache = { geo, key, result };
    return result;
  }

  /** Vitesse, accélération, à-coup et chocs à la vitesse de rotation courante, mis en cache. */
  kinematics(): Kinematics {
    const law = this.lawAnalysis();
    const rpm = this.state.rpm;
    const c = this.kinCache;
    if (c && c.law === law && c.rpm === rpm) return c.result;
    const result = kinematics(law.samples, law.derivs, lawShocks(this.state.sketch, law.stroke), rpm);
    this.kinCache = { law, rpm, result };
    return result;
  }

  set(patch: Partial<EditorState>): void {
    const changed = new Set<Key>();
    for (const k of Object.keys(patch) as Key[]) {
      if (this.state[k] !== patch[k]) changed.add(k);
    }
    if (changed.size === 0) return;
    this.state = { ...this.state, ...patch };
    if (SAVED_KEYS.some((k) => changed.has(k))) this.save();
    for (const l of this.listeners) l(this.state, changed);
  }

  subscribe(l: Listener): () => void {
    this.listeners.push(l);
    return () => {
      this.listeners = this.listeners.filter((x) => x !== l);
    };
  }

  /** Données sauvegardées dans le navigateur. */
  serialize(): Record<string, unknown> {
    const st = this.state;
    const data: Record<string, unknown> = {};
    for (const k of SAVED_KEYS) data[k] = st[k];
    return data;
  }

  /**
   * Recharge un projet sauvegardé (même format que la sauvegarde du navigateur) : tout ce qui
   * manque reprend sa valeur par défaut. Plus de bouton « Ouvrir » depuis le 16/12/2026 ; gardé et
   * testé (relecture des clés sauvegardées), prêt si l'on remet un jour l'ouverture d'un fichier.
   * Renvoie faux si les données ne sont pas un projet lisible (rien n'est changé).
   */
  loadProject(data: unknown): boolean {
    if (!data || typeof data !== 'object') return false;
    const d = data as Record<string, unknown>;
    if (d.format !== undefined && d.format !== PROJECT_FORMAT) return false;
    const sk = parseSketch(d.sketch);
    if (!sk) return false;
    const fresh = defaultState();
    fresh.sketch = sk;
    loadCommon(fresh, d);
    const patch: Partial<EditorState> = { selection: null, sweep: null, hoverTheta: null, camHoverTheta: null };
    for (const k of SAVED_KEYS) (patch as Record<string, unknown>)[k] = fresh[k];
    this.history = createHistory(sk);
    this.set(patch);
    this.save();
    return true;
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.serialize()));
    } catch {
      // Stockage indisponible (navigation privée…) : on continue sans sauvegarde.
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw) as Record<string, unknown>;
        const sk = parseSketch(data.sketch);
        if (sk) this.state.sketch = sk;
        loadCommon(this.state, data);
        return;
      }
      // Reprise d'un travail de la V1 (liste de points en degrés).
      const rawV1 = localStorage.getItem(STORAGE_KEY_V1);
      if (rawV1) {
        const data = JSON.parse(rawV1) as Record<string, unknown>;
        if (Array.isArray(data.points)) {
          const pts = data.points
            .filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
            .map(([t, s]) => ({ theta: degToRad(t), s }));
          this.state.sketch = sketchFromPoints(pts, true);
        }
        loadCommon(this.state, data);
      }
    } catch {
      // Données illisibles : on repart de zéro.
    }
  }
}

/** Relit les réglages sauvegardés dans `st` (chaque valeur est vérifiée). */
function loadCommon(st: EditorState, data: Record<string, unknown>): void {
  if (typeof data.D0 === 'number' && data.D0 > 0 && Number.isFinite(data.D0)) st.D0 = data.D0;
  if (data.sigma === 1 || data.sigma === -1) st.sigma = data.sigma;
  for (const k of ['snapGrid', 'snapEnds', 'defaultC1'] as const) {
    if (typeof data[k] === 'boolean') st[k] = data[k] as boolean;
  }
  const pos = (x: unknown): x is number => finite(x) && x > 0;
  const nonNeg = (x: unknown): x is number => finite(x) && x >= 0;
  if (finite(data.thetaF)) st.thetaF = data.thetaF;
  if (data.follower === 'knife' || data.follower === 'roller' || data.follower === 'flat') st.follower = data.follower;
  if ((BORE_KINDS as readonly unknown[]).includes(data.boreKind)) st.boreKind = data.boreKind as BoreKind;
  if (finite(data.boreSides) && data.boreSides >= 3 && data.boreSides <= 12) st.boreSides = Math.round(data.boreSides);
  if (finite(data.boreAngle)) st.boreAngle = data.boreAngle;
  if (nonNeg(data.Da)) st.Da = data.Da;
  if (nonNeg(data.Dmax)) st.Dmax = data.Dmax;
  if (pos(data.thickness)) st.thickness = data.thickness;
  if (finite(data.alphaMaxDeg) && data.alphaMaxDeg > 0 && data.alphaMaxDeg < 90) st.alphaMaxDeg = data.alphaMaxDeg;
  for (const k of ['rollerD', 'flatAcross', 'keyW', 'keyT', 'frictionF', 'guideL', 'overhangB'] as const) {
    if (pos(data[k])) st[k] = data[k];
  }
  if (nonNeg(data.wallMin)) st.wallMin = data.wallMin;
  if (typeof data.groove === 'boolean') st.groove = data.groove;
  if (pos(data.grooveDepth)) st.grooveDepth = data.grooveDepth;
  if (pos(data.grooveOuterD)) st.grooveOuterD = data.grooveOuterD;
  if (nonNeg(data.grooveClearance)) st.grooveClearance = data.grooveClearance;
  if (!(st.Da > 0) && st.boreKind !== 'point') st.boreKind = 'point';
  if (pos(data.rpm)) st.rpm = data.rpm;
  if ((SLOWDOWNS as readonly unknown[]).includes(data.slowdown)) st.slowdown = data.slowdown as number;
  const sc = data.scope as Record<string, unknown> | undefined;
  if (sc && typeof sc === 'object') {
    const next = { ...DEFAULT_SCOPE };
    for (const k of ['s', 'v', 'a', 'j', 'persist'] as const) if (typeof sc[k] === 'boolean') next[k] = sc[k] as boolean;
    if (sc.axis === 'theta' || sc.axis === 'time') next.axis = sc.axis;
    st.scope = next;
  }
  // Unité du projet (l'ancienne « unité des fichiers » exportUnit ne concernait que l'export : ignorée).
  if (isExportUnit(data.unit)) st.unit = data.unit;
  if (isQuality(data.exportQuality)) st.exportQuality = data.exportQuality;
  if (data.exportMode === 'segments' || data.exportMode === 'arcs') st.exportMode = data.exportMode;
  const ex = data.exportExtras as Record<string, unknown> | undefined;
  if (ex && typeof ex === 'object') {
    for (const k of ['pitch', 'baseCircle', 'marks'] as const) if (typeof ex[k] === 'boolean') st.exportExtras = { ...st.exportExtras, [k]: ex[k] };
  }
  if (pos(data.machineWheelD)) st.machineWheelD = data.machineWheelD;
  if (pos(data.machineTurns)) st.machineTurns = data.machineTurns;
  if (teethOk(data.machineZ1)) st.machineZ1 = data.machineZ1;
  if (teethOk(data.machineZ2)) st.machineZ2 = data.machineZ2;
  if (typeof data.machinePaper === 'string' && data.machinePaper in PAPERS) st.machinePaper = data.machinePaper as PaperId;
  if (typeof data.machineLandscape === 'boolean') st.machineLandscape = data.machineLandscape;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Nombre de dents accepté pour la machine à dessiner. */
export function teethOk(x: unknown): x is number {
  return finite(x) && Number.isInteger(x) && x >= 6 && x <= 400;
}

/** Loi d'un croquis pour le calcul du profil (partie non définie = cercle de base). */
export function sketchSource(sk: Sketch): { law: (t: number) => number; thetas: number[]; jumps: ReturnType<typeof jumps> } {
  return {
    law: (t) => {
      const v = evaluateSketch(sk, t);
      return Number.isFinite(v) ? v : 0;
    },
    thetas: sk.nodes.map((n) => n.theta),
    jumps: jumps(sk),
  };
}

/** Relit un croquis sauvegardé, en vérifiant chaque champ ; null s'il est invalide. */
export function parseSketch(x: unknown): Sketch | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as { nodes?: unknown; edges?: unknown; autoClose?: unknown };
  if (!Array.isArray(o.nodes) || !Array.isArray(o.edges) || o.nodes.length !== o.edges.length) return null;
  const nodes: SNode[] = [];
  for (const n of o.nodes as Record<string, unknown>[]) {
    if (!finite(n?.theta) || !finite(n?.s)) return null;
    nodes.push({
      theta: n.theta,
      s: n.s,
      ...(n.c1 === true ? { c1: true } : {}),
      ...(finite(n.s2) ? { s2: n.s2 } : {}),
    });
  }
  for (let i = 1; i < nodes.length; i++) if (!(nodes[i].theta > nodes[i - 1].theta)) return null;
  const edges: Edge[] = [];
  for (const e of o.edges as Record<string, unknown>[]) {
    switch (e?.kind) {
      case 'gap':
      case 'line':
      case 'dwell':
        edges.push({ kind: e.kind });
        break;
      case 'arc':
        if (!finite(e.bulge) || !finite(e.k) || !(e.k > 0)) return null;
        edges.push({ kind: 'arc', bulge: e.bulge, k: e.k });
        break;
      case 'spline': {
        const h1 = e.h1 as Record<string, unknown> | undefined;
        const h2 = e.h2 as Record<string, unknown> | undefined;
        if (!finite(h1?.dt) || !finite(h1?.ds) || !finite(h2?.dt) || !finite(h2?.ds)) return null;
        edges.push({ kind: 'spline', h1: { dt: h1.dt, ds: h1.ds }, h2: { dt: h2.dt, ds: h2.ds } });
        break;
      }
      case 'law': {
        if (!isLawKind(e.law)) return null;
        const part = finite(e.u0) && finite(e.u1) && e.u0 >= 0 && e.u1 <= 1 && e.u1 > e.u0;
        edges.push(part ? { kind: 'law', law: e.law, u0: e.u0 as number, u1: e.u1 as number } : { kind: 'law', law: e.law });
        break;
      }
      case 'smooth':
        if (e.method !== 'cubic' && e.method !== 'pchip') return null;
        edges.push({ kind: 'smooth', method: e.method, m1: 0, m2: 0 });
        break;
      case 'expr':
        if (typeof e.expr !== 'string' || e.expr.length > 2000) return null;
        edges.push({
          kind: 'expr',
          expr: e.expr,
          deg: e.deg !== false,
          ...(typeof e.scale === 'number' && e.scale > 0 && Number.isFinite(e.scale) && e.scale !== 1 ? { scale: e.scale } : {}),
        });
        break;
      default:
        return null;
    }
  }
  return fixSketch({ nodes, edges, autoClose: o.autoClose !== false });
}
