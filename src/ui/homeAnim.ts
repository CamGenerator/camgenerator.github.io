/**
 * Animation de l'accueil (boucle de 8 s) : la loi s(θ) se dessine sur un graphe quadrillé pendant que
 * la came se construit, puis la came tourne et pousse un suiveur à galet ; un curseur suit la loi.
 * Dessin en SVG, sans texte à traduire hormis « s » et « θ ». Si le système demande moins
 * d'animations, on montre seulement l'image finale (came complète).
 */

const NS = 'http://www.w3.org/2000/svg';
const LOOP = 8000; // ms
const BUILD = 3500; // fin du dessin de la loi
const TURN0 = 3800; // début de la rotation
const FADE = 400; // fondu en fin de boucle

/** Loi de démonstration (s entre 0 et 1) : montée cycloïdale 0–120°, repos, descente cycloïdale 170–300°, repos. */
export function demoLaw(thetaDeg: number): number {
  const t = ((thetaDeg % 360) + 360) % 360;
  const cyc = (u: number): number => u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
  if (t < 120) return cyc(t / 120);
  if (t < 170) return 1;
  if (t < 300) return 1 - cyc((t - 170) / 130);
  return 0;
}

/**
 * Hauteur du centre d'un galet de rayon rg posé sur un profil (points x, y, centre de la came à l'origine,
 * y vers le haut), le galet coulissant sur l'axe vertical x = 0 : max de y + √(rg² − x²) sur |x| < rg.
 */
export function rollerHeight(points: ReadonlyArray<readonly [number, number]>, rg: number): number {
  let h = -Infinity;
  for (const [x, y] of points) if (Math.abs(x) < rg) h = Math.max(h, y + Math.sqrt(rg * rg - x * x));
  return h;
}

const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  return e;
};

/** Crée l'animation dans le conteneur ; elle s'arrête seule quand le conteneur quitte la page. */
export function mountHomeAnim(host: HTMLElement): void {
  const W = 960, H = 300;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'home-illustration', role: 'img', 'aria-label': 'Animation : la loi de déplacement se dessine, la came se construit puis tourne et pousse un suiveur à galet.' }) as SVGSVGElement;
  host.replaceChildren(svg);

  // Graphe quadrillé.
  const gx = 60, gy = 30, gw = 380, gh = 240;
  const X = (t: number): number => gx + (gw * t) / 360;
  const Y = (s: number): number => gy + gh - 24 - s * (gh - 60);
  svg.append(el('rect', { x: gx, y: gy, width: gw, height: gh, fill: '#fff', stroke: '#a9adb4' }));
  for (let i = 1; i < 24; i++) svg.append(el('line', { x1: X(i * 15), y1: gy, x2: X(i * 15), y2: gy + gh, stroke: i % 6 ? '#eef2f7' : '#d3deec' }));
  for (let j = 1; j < 16; j++) svg.append(el('line', { x1: gx, y1: gy + j * 15, x2: gx + gw, y2: gy + j * 15, stroke: j % 4 ? '#eef2f7' : '#d3deec' }));
  svg.append(el('path', { d: `M${gx} ${gy - 8} V${gy + gh} H${gx + gw + 10}`, fill: 'none', stroke: '#202122', 'stroke-width': 1.5 }));
  const lbl = (x: number, y: number, t: string): void => {
    const e = el('text', { x, y, 'font-size': 15, 'font-family': 'Arial, sans-serif', fill: '#202122' });
    e.textContent = t;
    svg.append(e);
  };
  lbl(gx - 18, gy + 12, 's');
  lbl(gx + gw - 4, gy + gh + 20, 'θ');
  const curve = el('path', { fill: 'none', stroke: '#c4161c', 'stroke-width': 3.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
  const cursor = el('line', { y1: gy, y2: gy + gh, stroke: '#3366cc', 'stroke-dasharray': '5 4', 'stroke-width': 1.5 });
  const dot = el('circle', { r: 6, fill: '#fff', stroke: '#3366cc', 'stroke-width': 2.5 });
  svg.append(curve, cursor, dot);

  // Flèche.
  svg.append(el('path', { d: 'M490 160 h70 M552 152 l10 8 l-10 8', fill: 'none', stroke: '#9aa0a6', 'stroke-width': 2.5 }));

  // Came (profil r = R0 + L·s) et suiveur à galet sur l'axe vertical.
  const cx = 740, cy = 205, R0 = 66, L = 46, rg = 15;
  const prof: Array<[number, number]> = [];
  for (let i = 0; i < 360; i++) {
    const r = R0 + L * demoLaw(i), a = ((90 - i) * Math.PI) / 180;
    prof.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  svg.append(el('circle', { cx, cy, r: R0, fill: 'none', stroke: '#9aa0a6', 'stroke-dasharray': '5 5' }));
  const camG = el('g', {});
  const cam = el('path', { fill: '#f6cfd1', stroke: '#c4161c', 'stroke-width': 3, 'stroke-linejoin': 'round' });
  const sweep = el('line', { x1: cx, y1: cy, stroke: '#c4161c', 'stroke-width': 1.5, opacity: 0.5 });
  camG.append(cam);
  svg.append(camG, sweep, el('circle', { cx, cy, r: 7, fill: '#fff', stroke: '#202122', 'stroke-width': 2.5 }));
  const rod = el('rect', { x: cx - 5, y: 0, width: 10, fill: '#202122' });
  const roller = el('circle', { cx, r: rg, fill: '#3a3d42', stroke: '#111', 'stroke-width': 2 });
  const pin = el('circle', { cx, r: 4, fill: '#c9ccd1' });
  // Guide : deux paliers gris de part et d'autre de la tige.
  const guide = [cx - 19, cx + 6].map((x) => el('rect', { x, y: 14, width: 13, height: 26, fill: '#c9ccd1', stroke: '#8f949c' }));
  svg.append(rod, ...guide, roller, pin);

  const draw = (time: number): void => {
    const T = time % LOOP;
    const built = Math.min(360, (T / BUILD) * 360);
    const rot = T > TURN0 ? ((T - TURN0) / (LOOP - TURN0)) * 360 : 0;
    // Loi dessinée jusqu'à « built ».
    let d = '';
    for (let t = 0; t <= built; t += 2) d += `${t ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(demoLaw(t)).toFixed(1)}`;
    curve.setAttribute('d', d);
    // Came construite jusqu'à « built » (secteur fermé vers le centre tant qu'elle n'est pas complète).
    const n = Math.max(1, Math.round(built));
    let c = '';
    for (let i = 0; i <= n && i < 360; i++) c += `${i ? 'L' : 'M'}${(cx + prof[i][0]).toFixed(1)} ${(cy - prof[i][1]).toFixed(1)}`;
    c += built >= 360 ? 'Z' : `L${cx} ${cy}Z`;
    cam.setAttribute('d', c);
    camG.setAttribute('transform', `rotate(${-rot} ${cx} ${cy})`);
    const sa = ((90 - built) * Math.PI) / 180;
    sweep.setAttribute('x2', String(cx + (R0 + L + 10) * Math.cos(sa)));
    sweep.setAttribute('y2', String(cy - (R0 + L + 10) * Math.sin(sa)));
    sweep.setAttribute('opacity', built < 360 ? '0.5' : '0');
    // Suiveur : galet posé sur la came tournée.
    const k = (rot * Math.PI) / 180, co = Math.cos(k), si = Math.sin(k);
    const turned = prof.map(([x, y]) => [x * co - y * si, x * si + y * co] as const);
    const hc = rollerHeight(turned, rg);
    const yc = cy - hc;
    roller.setAttribute('cy', String(yc));
    pin.setAttribute('cy', String(yc));
    rod.setAttribute('height', String(Math.max(0, yc)));
    // Curseur : angle courant (dessin, puis rotation).
    const th = T > TURN0 ? rot : built;
    cursor.setAttribute('x1', String(X(th)));
    cursor.setAttribute('x2', String(X(th)));
    dot.setAttribute('cx', String(X(th)));
    dot.setAttribute('cy', String(Y(demoLaw(th))));
    const fade = T > LOOP - FADE ? (LOOP - T) / FADE : T < FADE ? T / FADE : 1;
    curve.setAttribute('opacity', String(fade));
    camG.setAttribute('opacity', String(fade));
  };

  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    draw(TURN0);
    return;
  }
  const t0 = performance.now();
  const frame = (now: number): void => {
    if (!svg.isConnected) return;
    draw(now - t0);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
