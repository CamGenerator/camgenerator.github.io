/**
 * Bulles d'aide « ? » (dans l'esprit des infobulles de Fusion 360) : un titre, une phrase simple
 * et un petit dessin d'exemple. Elles s'ouvrent au survol (après un court délai), au focus clavier
 * ou au toucher, et se ferment en quittant le « ? » ou avec Échap.
 *
 * Les textes sont des phrases entières, regroupées ici, pour pouvoir plus tard les passer
 * dans des fichiers de traduction.
 */

export type HelpId =
  | 'camType'
  | 'follower'
  | 'D0'
  | 'thickness'
  | 'sense'
  | 'position'
  | 'bore'
  | 'flatAcross'
  | 'key'
  | 'wall'
  | 'Dmax'
  | 'alpha'
  | 'friction'
  | 'stroke'
  | 'graphControls';

interface Help {
  title: string;
  text: string;
  /** Dessin d'exemple (SVG, 240 × 140) ; absent pour une aide sans illustration */
  svg?: string;
}

// ---------- Petits outils de dessin ----------

type P = [number, number];
const f = (v: number) => v.toFixed(1);

/** Contour d'une came à un bossage : r = r0 + h·((1 − cos θ)/2)², θ compté depuis la droite (y vers le haut). */
function camPts(cx: number, cy: number, r0: number, h: number, n = 72): P[] {
  const pts: P[] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    const r = r0 + h * ((1 - Math.cos(t)) / 2) ** 2;
    pts.push([cx + r * Math.cos(t), cy - r * Math.sin(t)]);
  }
  return pts;
}
const poly = (pts: P[], cls: string, extra = '') => `<path class="${cls}" d="M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}Z"${extra}/>`;
const cam = (cx: number, cy: number, r0: number, h: number) => poly(camPts(cx, cy, r0, h), 'hs-cam');

/** Pointes de flèche en (x2, y2), dans la direction (x1, y1) → (x2, y2). */
function head(x1: number, y1: number, x2: number, y2: number, cls = 'hs-head'): string {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const l = 6;
  const p = (d: number): string => `${f(x2 - l * Math.cos(a + d))} ${f(y2 - l * Math.sin(a + d))}`;
  return `<path class="${cls}" d="M${p(0.45)}L${f(x2)} ${f(y2)}L${p(-0.45)}"/>`;
}
/** Cote : trait avec une flèche à chaque bout. */
const dim = (x1: number, y1: number, x2: number, y2: number) =>
  `<line class="hs-dim" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>${head(x1, y1, x2, y2)}${head(x2, y2, x1, y1)}`;
/** Flèche simple. */
const arrow = (x1: number, y1: number, x2: number, y2: number, cls = 'hs-dim') =>
  `<line class="${cls}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>${head(x1, y1, x2, y2, cls === 'hs-warn' ? 'hs-head hs-warn-head' : 'hs-head')}`;
const txt = (x: number, y: number, s: string, anchor = 'middle', cls = 'hs-txt') =>
  `<text class="${cls}" x="${f(x)}" y="${f(y)}" text-anchor="${anchor}">${s}</text>`;
const dot = (x: number, y: number) => `<circle class="hs-dot" cx="${f(x)}" cy="${f(y)}" r="2.6"/>`;
const svg = (body: string) => `<svg viewBox="0 0 240 140" aria-hidden="true">${body}</svg>`;

/** Suiveur vertical dont la pointe est en (x, yTip) ; type pointe, galet ou plat. */
function follower(x: number, yTip: number, kind: 'knife' | 'roller' | 'flat', top = 18): string {
  if (kind === 'knife')
    return `<path class="hs-part" d="M${x - 4} ${top}L${x + 4} ${top}L${x + 4} ${yTip - 12}L${x} ${yTip}L${x - 4} ${yTip - 12}Z"/>`;
  if (kind === 'roller')
    return `<rect class="hs-part" x="${x - 4}" y="${top}" width="8" height="${yTip - 10 - top}"/><circle class="hs-part" cx="${x}" cy="${yTip - 10}" r="10"/>${dot(x, yTip - 10)}`;
  return `<rect class="hs-part" x="${x - 4}" y="${top}" width="8" height="${yTip - 6 - top}"/><rect class="hs-part" x="${x - 22}" y="${yTip - 6}" width="44" height="6"/>`;
}
/** Guide du suiveur : deux blocs de part et d'autre de la tige. */
const guide = (x: number, y1: number, y2: number) =>
  `<rect class="hs-guide" x="${x - 18}" y="${y1}" width="12" height="${y2 - y1}"/><rect class="hs-guide" x="${x + 6}" y="${y1}" width="12" height="${y2 - y1}"/>`;

// ---------- Dessins ----------

function drawFollowers(): string {
  const one = (x: number, kind: 'knife' | 'roller' | 'flat', label: string) =>
    `<path class="hs-cam" d="M${x - 34} 136Q${x} 76 ${x + 34} 136Z"/>${guide(x, 34, 50)}${follower(x, 106, kind, 26)}${txt(x, 16, label)}`;
  return svg(one(42, 'knife', 'Pointe') + one(120, 'roller', 'Galet') + one(198, 'flat', 'Plat'));
}

function drawCamType(): string {
  // Ouverte : came + suiveur poussé par un ressort.
  const spring = (() => {
    const pts: string[] = [];
    for (let i = 0; i <= 8; i++) pts.push(`${i % 2 ? 58 : 72} ${8 + i * 3.5}`);
    return `<polyline class="hs-line" points="65 6 ${pts.join(' ')} 65 39"/>`;
  })();
  const open = `${cam(65, 98, 20, 18)}${guide(65, 44, 56)}${follower(65, 74, 'roller', 40)}${spring}${dot(65, 98)}`;
  // À rainure : plateau rond, rainure en forme de came, galet dedans.
  const groove = camPts(178, 82, 22, 18);
  const grooved = `<circle class="hs-cam" cx="178" cy="82" r="48"/>
    <path class="hs-groove" d="M${groove.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}Z"/>
    <circle class="hs-part" cx="178" cy="${f(82 - 22 - 18 / 4)}" r="6"/>${dot(178, 82)}`;
  return svg(open + grooved + txt(65, 136, 'Ouverte (ressort)') + txt(178, 136, 'À rainure'));
}

function drawD0(): string {
  return svg(
    `${cam(100, 74, 38, 40)}<circle class="hs-base" cx="100" cy="74" r="38"/>${dim(62, 74, 138, 74)}${dot(100, 74)}
    ${txt(100, 68, 'D0', 'middle', 'hs-txt hs-strong')}${txt(196, 22, 'cercle de base', 'middle', 'hs-txt hs-muted')}
    <line class="hs-lead" x1="180" y1="26" x2="124" y2="45"/>`,
  );
}

/** Enveloppe convexe (chaîne monotone), dans l'ordre du contour. */
function hull(pts: P[]): P[] {
  const p = [...pts].sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const cross = (o: P, u: P, v: P) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const half = (list: P[]) => {
    const h: P[] = [];
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** Pièce pleine vue en perspective : face avant, flanc ombré, trou de l'axe, cote de l'épaisseur. */
function drawThickness(): string {
  const cx = 96;
  const cy = 70;
  // Came de moteur : cercle de base + nez arrondi, reliés par des flancs droits (enveloppe des deux cercles).
  const nose: P = [cx - 26, cy - 26];
  const ring = (c: P, r: number): P[] => Array.from({ length: 64 }, (_, i) => [c[0] + r * Math.cos((i * Math.PI) / 32), c[1] + r * Math.sin((i * Math.PI) / 32)] as P);
  const front = hull([...ring([cx, cy], 30), ...ring(nose, 10)]);
  const sh: P = [26, -15];
  const back = front.map((p) => [p[0] + sh[0], p[1] + sh[1]] as P);
  // Arêtes de silhouette : points de tangence perpendiculaires à la profondeur.
  const nx = -sh[1];
  const ny = sh[0];
  const proj = (p: P) => p[0] * nx + p[1] * ny;
  let iMax = 0;
  let iMin = 0;
  front.forEach((p, i) => {
    if (proj(p) > proj(front[iMax])) iMax = i;
    if (proj(p) < proj(front[iMin])) iMin = i;
  });
  const edge = (i: number) => `<line class="hs-line" x1="${f(front[i][0])}" y1="${f(front[i][1])}" x2="${f(back[i][0])}" y2="${f(back[i][1])}"/>`;
  // Trou de l'axe : on voit sa paroi intérieure à travers l'ouverture.
  const rh = 7;
  const hole = `<clipPath id="hs-clip-thick"><circle cx="${cx}" cy="${cy}" r="${rh}"/></clipPath>
    <circle class="hs-side" cx="${cx}" cy="${cy}" r="${rh}"/>
    <circle class="hs-hole-back" cx="${cx + sh[0]}" cy="${cy + sh[1]}" r="${rh}" clip-path="url(#hs-clip-thick)"/>
    <circle class="hs-hole-edge" cx="${cx}" cy="${cy}" r="${rh}"/>`;
  // Cote le long de l'arête du bas, décalée vers l'extérieur, avec lignes d'attache.
  const nl = Math.hypot(nx, ny);
  const out: P = [nx / nl, ny / nl];
  const p0 = front[iMax];
  const p1 = back[iMax];
  const off = (p: P, d: number): P => [p[0] + d * out[0], p[1] + d * out[1]];
  const d0 = off(p0, 16);
  const d1 = off(p1, 16);
  const ext = (p: P) => { const q = off(p, 20); const r = off(p, 3); return `<line class="hs-ext" x1="${f(r[0])}" y1="${f(r[1])}" x2="${f(q[0])}" y2="${f(q[1])}"/>`; };
  return svg(
    `${poly(hull([...front, ...back]), 'hs-side')}${edge(iMax)}${edge(iMin)}${poly(front, 'hs-cam')}${hole}
    ${ext(p0)}${ext(p1)}${dim(d0[0], d0[1], d1[0], d1[1])}${txt(d0[0] + 12, d0[1] + 14, 'épaisseur', 'start', 'hs-txt hs-strong')}`,
  );
}

function drawSense(): string {
  const turn = (cx: number, cw: boolean, label: string) => {
    const r = 36;
    const a0 = cw ? 110 : 70;
    const a1 = cw ? 400 : -220;
    const pts: string[] = [];
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
      pts.push(`${f(cx + r * Math.cos(a))} ${f(72 - r * Math.sin(a))}`);
    }
    const last = pts[n].split(' ').map(Number);
    const prev = pts[n - 2].split(' ').map(Number);
    return `${cam(cx, 72, 16, 16)}${dot(cx, 72)}<polyline class="hs-dim" points="${pts.join(' ')}"/>${head(prev[0], prev[1], last[0], last[1])}${txt(cx, 132, label)}`;
  };
  return svg(turn(62, true, 'Horaire') + turn(178, false, 'Trigo'));
}

function drawPosition(): string {
  const O: P = [70, 108];
  const t = (60 * Math.PI) / 180;
  const u: P = [Math.cos(t), -Math.sin(t)];
  const at = (d: number): P => [O[0] + d * u[0], O[1] + d * u[1]];
  const arcEnd = at(30);
  return svg(
    `${cam(O[0], O[1], 26, 26)}<line class="hs-axis" x1="${O[0]}" y1="${O[1]}" x2="230" y2="${O[1]}"/>
    <line class="hs-axis" x1="${O[0]}" y1="${O[1]}" x2="${f(at(140)[0])}" y2="${f(at(140)[1])}"/>
    <g transform="rotate(-60 ${O[0]} ${O[1]}) translate(${O[0]} ${O[1]}) rotate(90)">
      <path class="hs-part" d="M-4 -110L4 -110L4 -42L0 -32L-4 -42Z"/></g>
    <path class="hs-dim" d="M${O[0] + 30} ${O[1]}A30 30 0 0 0 ${f(arcEnd[0])} ${f(arcEnd[1])}"/>${dot(O[0], O[1])}
    ${txt(O[0] + 36, O[1] - 12, 'θ_f', 'start', 'hs-txt hs-strong')}${txt(228, O[1] - 6, '0°', 'end', 'hs-txt hs-muted')}
    ${txt(at(118)[0] + 12, at(118)[1], 'suiveur', 'start', 'hs-txt hs-muted')}`,
  );
}

function drawBore(): string {
  return svg(
    `${cam(100, 72, 38, 40)}<circle class="hs-hole" cx="100" cy="72" r="16"/>${dim(84, 72, 116, 72)}
    ${txt(100, 66, 'Da', 'middle', 'hs-txt hs-strong')}${txt(196, 22, 'trou de l’axe', 'middle', 'hs-txt hs-muted')}
    <line class="hs-lead" x1="182" y1="26" x2="112" y2="62"/>`,
  );
}

function drawFlat(): string {
  const cx = 110;
  const cy = 66;
  const r = 40;
  const k = 26;
  const h = Math.sqrt(r * r - k * k);
  return svg(
    `<path class="hs-shaft" d="M${cx + k} ${f(cy - h)}A${r} ${r} 0 1 0 ${cx + k} ${f(cy + h)}Z"/>
    <line class="hs-ext" x1="${cx - r}" y1="${cy}" x2="${cx - r}" y2="${cy + 62}"/><line class="hs-ext" x1="${cx + k}" y1="${f(cy + h)}" x2="${cx + k}" y2="${cy + 62}"/>
    ${dim(cx - r, cy + 56, cx + k, cy + 56)}${txt(cx - 7, cy + 51, 'cote sur plat', 'middle', 'hs-txt hs-strong')}
    ${txt(cx + k + 10, cy - 30, 'plat', 'start', 'hs-txt hs-muted')}`,
  );
}

function drawKey(): string {
  const cx = 110;
  const cy = 84;
  const r = 34;
  const b = 8;
  const top = cy - Math.sqrt(r * r - b * b);
  const t2 = cy - r - 11;
  return svg(
    `<rect class="hs-cam" x="40" y="22" width="150" height="112" rx="30"/>
    <path class="hs-hole" d="M${cx - b} ${f(top)}L${cx - b} ${t2}L${cx + b} ${t2}L${cx + b} ${f(top)}A${r} ${r} 0 1 1 ${cx - b} ${f(top)}Z"/>
    ${dim(cx - b, t2 - 6, cx + b, t2 - 6)}${txt(cx, t2 - 11, 'b', 'middle', 'hs-txt hs-strong')}
    <line class="hs-ext" x1="${cx + b}" y1="${t2}" x2="${cx + 44}" y2="${t2}"/><line class="hs-ext" x1="${cx}" y1="${cy - r}" x2="${cx + 44}" y2="${cy - r}"/>
    ${dim(cx + 40, cy - r, cx + 40, t2)}${txt(cx + 46, cy - r - 2, 't2', 'start', 'hs-txt hs-strong')}
    ${txt(cx, cy + 4, 'axe', 'middle', 'hs-txt hs-muted')}${txt(222, 128, 'moyeu de la came', 'end', 'hs-txt hs-muted')}`,
  );
}

function drawWall(): string {
  const cx = 84;
  const cy = 72;
  return svg(
    `${cam(cx, cy, 40, 50)}<circle class="hs-hole" cx="${cx}" cy="${cy}" r="24"/>${dot(cx, cy)}
    <line class="hs-warn" x1="${cx + 24}" y1="${cy}" x2="${cx + 40}" y2="${cy}"/>
    ${dim(cx + 24, cy + 18, cx + 40, cy + 18)}<line class="hs-ext" x1="${cx + 40}" y1="${cy}" x2="${cx + 40}" y2="${cy + 22}"/>
    <line class="hs-ext" x1="${cx + 24}" y1="${cy}" x2="${cx + 24}" y2="${cy + 22}"/>
    ${txt(cx + 48, cy + 22, 'paroi', 'start', 'hs-txt hs-strong')}${txt(cx + 48, cy + 36, 'la plus mince', 'start', 'hs-txt hs-muted')}`,
  );
}

function drawDmax(): string {
  const cx = 104;
  const cy = 72;
  return svg(
    `<circle class="hs-limit" cx="${cx}" cy="${cy}" r="62"/>${cam(cx, cy, 26, 30)}${dot(cx, cy)}${dim(cx - 62, cy, cx + 62, cy)}
    ${txt(cx + 30, cy - 6, 'Dmax', 'middle', 'hs-txt hs-strong')}${txt(232, 22, 'place disponible', 'end', 'hs-txt hs-muted')}`,
  );
}

function drawAlpha(): string {
  const C: P = [115, 91.25];
  const n: P = [-0.385, -0.923];
  const N = (d: number): P => [C[0] + d * n[0], C[1] + d * n[1]];
  const a1 = N(34);
  return svg(
    `<path class="hs-cam" d="M30 125Q110 95 210 50L210 140L30 140Z"/>
    <line class="hs-axis" x1="${C[0]}" y1="${C[1]}" x2="${C[0]}" y2="6"/>
    ${follower(C[0], C[1], 'knife', 14)}
    ${arrow(C[0], C[1], N(78)[0], N(78)[1], 'hs-warn')}
    <path class="hs-dim" d="M${C[0]} ${C[1] - 34}A34 34 0 0 0 ${f(a1[0])} ${f(a1[1])}"/>
    ${txt(103, 50, 'α', 'middle', 'hs-txt hs-strong')}${txt(N(80)[0] - 4, N(80)[1] + 2, 'poussée', 'end', 'hs-txt hs-muted')}
    ${txt(C[0] + 12, 22, 'direction du suiveur', 'start', 'hs-txt hs-muted')}`,
  );
}

function drawFriction(): string {
  const x = 120;
  return svg(
    `<path class="hs-cam" d="M40 134Q120 104 200 136L200 140L40 140Z"/>${guide(x, 18, 58)}${follower(x, 119, 'knife', 6)}
    <line class="hs-ext" x1="${x - 18}" y1="18" x2="${x - 50}" y2="18"/><line class="hs-ext" x1="${x - 18}" y1="58" x2="${x - 50}" y2="58"/>
    <line class="hs-ext" x1="${x - 4}" y1="119" x2="${x - 50}" y2="119"/>
    ${dim(x - 44, 18, x - 44, 58)}${txt(x - 50, 42, 'L', 'end', 'hs-txt hs-strong')}
    ${dim(x - 44, 58, x - 44, 119)}${txt(x - 50, 92, 'b', 'end', 'hs-txt hs-strong')}
    ${arrow(x, 119, x + 26, 72, 'hs-warn')}${txt(x + 30, 70, 'poussée', 'start', 'hs-txt hs-muted')}
    ${txt(x + 24, 30, 'guide', 'start', 'hs-txt hs-muted')}`,
  );
}

function drawStroke(): string {
  return svg(
    `<line class="hs-line" x1="28" y1="118" x2="226" y2="118"/><line class="hs-line" x1="28" y1="118" x2="28" y2="10"/>
    ${txt(226, 132, 'θ', 'end', 'hs-txt hs-muted')}${txt(22, 14, 's', 'end', 'hs-txt hs-muted')}
    <path class="hs-curve" d="M28 106C70 106 80 32 122 32L160 32C190 32 196 106 222 106"/>
    <line class="hs-ext" x1="122" y1="32" x2="232" y2="32"/><line class="hs-ext" x1="222" y1="106" x2="232" y2="106"/>
    ${dim(228, 106, 228, 32)}${txt(222, 72, 'course', 'end', 'hs-txt hs-strong')}`,
  );
}

const HELP: Record<HelpId, Help> = {
  camType: {
    title: 'Type de came',
    text: 'Came ouverte : un ressort plaque le suiveur contre le bord de la came. Came à rainure : le galet roule dans une rainure creusée dans un plateau, il est guidé dans les deux sens et n’a pas besoin de ressort.',
    svg: drawCamType(),
  },
  follower: {
    title: 'Suiveur',
    text: 'La pièce qui touche la came et qui monte et descend. Pointe : simple mais s’use vite. Galet : une roulette, le plus courant. Plat : un plateau, très robuste.',
    svg: drawFollowers(),
  },
  D0: {
    title: 'Diamètre de base D0',
    text: 'Le diamètre du plus petit cercle de la came, quand le suiveur est tout en bas (s = 0). Une came plus grande pousse le suiveur plus en douceur.',
    svg: drawD0(),
  },
  thickness: {
    title: 'Épaisseur',
    text: 'L’épaisseur de la pièce, utilisée seulement pour les fichiers 3D (STL, STEP).',
    svg: drawThickness(),
  },
  sense: {
    title: 'Sens de rotation',
    text: 'Le sens dans lequel tourne la came, vu de face. Il change la forme du profil : une came tracée pour tourner dans un sens ne marche pas dans l’autre.',
    svg: drawSense(),
  },
  position: {
    title: 'Position du suiveur',
    text: 'L’endroit, autour de la came, où se trouve le suiveur. L’angle θ_f se mesure depuis la droite (0°), en tournant vers le haut (90°).',
    svg: drawPosition(),
  },
  bore: {
    title: 'Axe de la came',
    text: 'Le trou au centre de la came, où passe l’arbre qui la fait tourner. Sa forme (rond, méplat, clavette…) empêche la came de glisser autour de l’arbre. L’orientation tourne le méplat, la clavette ou le polygone : placez-les face à une partie épaisse du profil.',
    svg: drawBore(),
  },
  flatAcross: {
    title: 'Cote sur plat',
    text: 'La distance entre le plat et le côté opposé de l’arbre. Le plat empêche la came de tourner sur l’arbre.',
    svg: drawFlat(),
  },
  key: {
    title: 'Clavette',
    text: 'Une petite pièce rectangulaire bloque la came sur l’arbre. b est la largeur de la rainure de clavette, t2 sa profondeur dans la came.',
    svg: drawKey(),
  },
  wall: {
    title: 'Paroi minimale',
    text: 'L’épaisseur de matière la plus petite autorisée entre le trou de l’axe et le bord de la came. Trop mince, la came risque de casser.',
    svg: drawWall(),
  },
  Dmax: {
    title: 'Diamètre max Dmax',
    text: 'La taille maximale de la came, si elle doit rentrer dans une place limitée. Laissez vide s’il n’y a pas de limite.',
    svg: drawDmax(),
  },
  alpha: {
    title: 'Angle de pression',
    text: 'L’angle entre la direction où la came pousse et la direction où le suiveur peut avancer. Plus il est grand, plus le suiveur force dans son guide et risque de se coincer. 30° au plus est conseillé.',
    svg: drawAlpha(),
  },
  friction: {
    title: 'Frottement dans le guide',
    text: 'Pour vérifier que le suiveur ne se coince pas dans son guide. f est le coefficient de frottement, L la longueur du guide, b la distance entre le bas du guide et le point de contact.',
    svg: drawFriction(),
  },
  stroke: {
    title: 'Course',
    text: 'La distance totale parcourue par le suiveur, entre sa position la plus basse et la plus haute.',
    svg: drawStroke(),
  },
  graphControls: {
    title: 'Se déplacer dans le graphe',
    text: 'Molette : zoom (Maj : seulement θ, Ctrl : seulement s). Glisser le fond : déplacer la vue. Maintenir Alt en dessinant : sans accroche. « Recadrer » montre toute la loi.',
  },
};

/** Tous les sujets d'aide (pour les tests). */
export const HELP_IDS = Object.keys(HELP) as HelpId[];

/** Contenu d'une bulle : titre, texte et dessin éventuel. */
export function helpHtml(id: HelpId): string {
  const h = HELP[id];
  return `<div class="help-title">${h.title}</div><p>${h.text}</p>${h.svg ? `<div class="help-fig">${h.svg}</div>` : ''}`;
}

/** Bouton « ? » d'aide pour un sujet. */
export function helpBtn(id: HelpId): string {
  return `<button type="button" class="help-q" data-help="${id}" aria-label="Aide : ${HELP[id].title}">?</button>`;
}

let pop: HTMLElement | null = null;
let current: HTMLElement | null = null;
let timer = 0;

function hide(): void {
  clearTimeout(timer);
  current = null;
  if (pop) pop.hidden = true;
}

function show(btn: HTMLElement): void {
  const id = btn.dataset.help as HelpId;
  // Aide qui change selon le contexte (outil choisi) : titre et lignes portés par le bouton.
  const dyn = btn.dataset.helpTitle && btn.dataset.helpLines;
  if (!dyn && !HELP[id]) return;
  if (!pop) {
    pop = document.createElement('div');
    pop.className = 'help-pop';
    pop.setAttribute('role', 'tooltip');
    document.body.appendChild(pop);
  }
  current = btn;
  pop.innerHTML = dyn
    ? `<div class="help-title">${btn.dataset.helpTitle}</div>${btn.dataset.helpLines!.split('|').map((l) => `<p>${l}</p>`).join('')}`
    : helpHtml(id);
  pop.hidden = false;
  // À droite du « ? » s'il y a la place, sinon à gauche ; toujours dans la fenêtre.
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth;
  const ht = pop.offsetHeight;
  let x = r.right + 10;
  if (x + w > innerWidth - 8) x = r.left - 10 - w;
  if (x < 8) x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
  let y = r.top - 12;
  if (y + ht > innerHeight - 8) y = innerHeight - 8 - ht;
  pop.style.left = `${Math.round(x)}px`;
  pop.style.top = `${Math.round(Math.max(8, y))}px`;
}

/** Branche les bulles d'aide sur toute la page (une seule fois, au démarrage). */
export function installHelp(): void {
  const target = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-help]') : null);
  document.addEventListener('mouseover', (e) => {
    const b = target(e);
    if (!b || b === current) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => show(b), 250);
  });
  document.addEventListener('mouseout', (e) => {
    const b = target(e);
    if (b && !b.contains(e.relatedTarget as Node | null)) hide();
  });
  document.addEventListener('focusin', (e) => {
    const b = target(e);
    if (b) show(b);
  });
  document.addEventListener('focusout', (e) => {
    if (target(e)) hide();
  });
  document.addEventListener('click', (e) => {
    const b = target(e);
    if (b) {
      // Le « ? » est souvent dans un <label> : pas de clic transmis au champ.
      e.preventDefault();
      if (current === b && pop && !pop.hidden) hide();
      else show(b);
    } else hide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  window.addEventListener('hashchange', hide);
}
