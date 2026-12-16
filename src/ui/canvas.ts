/**
 * Petit utilitaire Canvas 2D : taille en pixels CSS, netteté sur écrans haute densité.
 */

export class HiDpiCanvas {
  readonly ctx: CanvasRenderingContext2D;
  width = 0;
  height = 0;
  private observer: ResizeObserver;

  constructor(
    readonly canvas: HTMLCanvasElement,
    onResize: () => void,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponible');
    this.ctx = ctx;
    this.observer = new ResizeObserver(() => {
      this.resize();
      onResize();
    });
    this.observer.observe(canvas.parentElement ?? canvas);
    // Le canvas lui-même aussi : un canvas caché (taille 0) puis affiché doit être remesuré.
    if (canvas.parentElement) this.observer.observe(canvas);
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    const w = Math.round(this.width * dpr);
    const h = Math.round(this.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** Prépare un dessin : efface et règle l'échelle (unités = pixels CSS). */
  begin(): CanvasRenderingContext2D {
    const dpr = window.devicePixelRatio || 1;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    return ctx;
  }

  /** Position de la souris en pixels CSS dans le canvas. */
  local(e: MouseEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  dispose(): void {
    this.observer.disconnect();
  }
}

export const COLORS = {
  text: '#202122',
  text2: '#54595D',
  border: '#A2A9B1',
  grid: '#EDEDED',
  gridStrong: '#D5D8DB',
  blue: '#3366CC',
  blueLight: '#EAF3FF',
  red: '#D73333',
  green: '#14866D',
  box: '#F8F9FA',
} as const;

/** Couleurs des segments : la même sur le graphe et sur la came (alternées pour distinguer les voisins). */
const EDGE_PALETTE = ['#3366CC', '#C9690C', '#14866D', '#8E44AD', '#B8325E', '#2C7A8C'] as const;

export function edgeColor(i: number): string {
  return EDGE_PALETTE[((i % EDGE_PALETTE.length) + EDGE_PALETTE.length) % EDGE_PALETTE.length];
}

export const FONT_MONO = '12px Menlo, Consolas, "Courier New", monospace';
export const FONT_SANS = '13px Arial, Helvetica, sans-serif';
