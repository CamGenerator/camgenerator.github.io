/**
 * Vue 3D (V6) en WebGL, sans bibliothèque : la came extrudée, éclairée, avec ses arêtes et l'axe
 * de rotation. Glisser : tourner autour ; molette : zoom ; double-clic : vue de départ.
 * Le rendu ne se fait qu'à la demande (pas de boucle permanente).
 */

import type { Pt } from '../core/arcs';
import type { Mesh } from '../core/solid';

type Mat4 = Float32Array;

function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

function lookAt(eye: number[], target: number[], up: number[]): Mat4 {
  const z = norm([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = norm(cross(up, z));
  const y = cross(z, x);
  const m = new Float32Array(16);
  m.set([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  return m;
}

function mul(a: Mat4, b: Mat4): Mat4 {
  const m = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
    m[i * 4 + j] = s;
  }
  return m;
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: number[]) => {
  const L = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / L, a[1] / L, a[2] / L];
};

const VS = `
attribute vec3 aPos;
attribute vec3 aNor;
uniform mat4 uMvp;
uniform mat4 uView;
varying vec3 vN;
void main() {
  vN = (uView * vec4(aNor, 0.0)).xyz;
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;

const FS = `
precision mediump float;
varying vec3 vN;
uniform vec3 uColor;
uniform float uLit;
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 l1 = normalize(vec3(0.35, 0.55, 0.75));
  vec3 l2 = normalize(vec3(-0.6, -0.2, 0.4));
  float d = 0.38 + 0.52 * max(dot(n, l1), 0.0) + 0.18 * max(dot(n, l2), 0.0);
  float s = pow(max(dot(n, normalize(l1 + vec3(0.0, 0.0, 1.0))), 0.0), 40.0) * 0.18;
  vec3 c = mix(uColor, uColor * d + vec3(s), uLit);
  gl_FragColor = vec4(c, 1.0);
}`;

interface Buffers {
  tri: WebGLBuffer;
  triNor: WebGLBuffer;
  triCount: number;
  line: WebGLBuffer;
  lineCount: number;
}

export class View3D {
  private gl: WebGLRenderingContext | null;
  private prog: WebGLProgram | null = null;
  private buf: Buffers | null = null;
  private observer: ResizeObserver;
  private rafId = 0;
  private yaw = -0.9;
  private pitch = 0.62;
  private zoom = 1;
  private radius = 1;
  private height = 1;
  private drag: { x: number; y: number } | null = null;
  private cleanup: (() => void)[] = [];
  /** Vrai si WebGL est disponible */
  readonly ok: boolean;

  constructor(private canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: false });
    this.ok = !!this.gl;
    if (this.gl) this.prog = this.program(this.gl);
    this.observer = new ResizeObserver(() => this.requestRender());
    this.observer.observe(canvas.parentElement ?? canvas);
    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      canvas.addEventListener(type, f, o);
      this.cleanup.push(() => canvas.removeEventListener(type, f));
    };
    on('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    on('pointermove', (e) => {
      if (!this.drag) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.008;
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch + (e.clientY - this.drag.y) * 0.008));
      this.drag = { x: e.clientX, y: e.clientY };
      this.requestRender();
    });
    on('pointerup', () => (this.drag = null));
    on('pointercancel', () => (this.drag = null));
    on(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = Math.max(0.05, Math.min(20, this.zoom * Math.pow(1.0015, e.deltaY)));
        this.requestRender();
      },
      { passive: false },
    );
    on('dblclick', () => this.resetView());
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.observer.disconnect();
    this.cleanup.forEach((f) => f());
    const gl = this.gl;
    if (gl && this.buf) [this.buf.tri, this.buf.triNor, this.buf.line].forEach((b) => gl.deleteBuffer(b));
  }

  resetView(): void {
    this.yaw = -0.9;
    this.pitch = 0.62;
    this.zoom = 1;
    this.requestRender();
  }

  requestRender = (): void => {
    if (!this.rafId)
      this.rafId = requestAnimationFrame(() => {
        this.rafId = 0;
        this.draw();
      });
  };

  /** Nouveau maillage : faces (normales lissées sur les parois, sauf aux angles vifs), arêtes et axe. */
  setMesh(m: Mesh | null): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.buf) [this.buf.tri, this.buf.triNor, this.buf.line].forEach((b) => gl.deleteBuffer(b));
    this.buf = null;
    if (!m) {
      this.requestRender();
      return;
    }
    const t = m.thickness;
    const pos: number[] = [];
    const nor: number[] = [];
    const lines: number[] = [];
    let r = 0;
    for (const p of m.outer) r = Math.max(r, Math.hypot(p.x, p.y));
    this.radius = r;
    this.height = t;
    // Parois : contour extérieur (normale vers l'extérieur) et alésage (vers l'axe).
    const wall = (loop: Pt[], outward: number, z0: number, z1: number) => {
      const n = loop.length;
      const segN: number[][] = [];
      for (let i = 0; i < n; i++) {
        const a = loop[i];
        const b = loop[(i + 1) % n];
        const d = norm([b.x - a.x, b.y - a.y, 0]);
        segN.push([d[1] * outward, -d[0] * outward, 0]);
      }
      // Normale en un sommet : moyenne des deux côtés si l'angle est doux (< 25°), sinon celle du côté.
      const vn = (i: number, side: number) => {
        const s0 = segN[(i - 1 + n) % n];
        const s1 = segN[i % n];
        if (dot(s0, s1) > Math.cos((25 * Math.PI) / 180)) return norm([s0[0] + s1[0], s0[1] + s1[1], 0]);
        return side === 0 ? s1 : s0;
      };
      for (let i = 0; i < n; i++) {
        const a = loop[i];
        const b = loop[(i + 1) % n];
        const na = vn(i, 0);
        const nb = vn(i + 1, 1);
        const quad = [
          [a, z0, na],
          [b, z0, nb],
          [b, z1, nb],
          [a, z0, na],
          [b, z1, nb],
          [a, z1, na],
        ] as const;
        const order = outward > 0 ? [0, 1, 2, 3, 4, 5] : [0, 2, 1, 3, 5, 4];
        for (const k of order) {
          const [p, z, nn] = quad[k];
          pos.push(p.x, p.y, z);
          nor.push(...nn);
        }
        // Arêtes : bords haut et bas, et verticales aux angles vifs.
        lines.push(a.x, a.y, z0, b.x, b.y, z0, a.x, a.y, z1, b.x, b.y, z1);
        if (dot(segN[(i - 1 + n) % n], segN[i]) < Math.cos((25 * Math.PI) / 180)) lines.push(a.x, a.y, z0, a.x, a.y, z1);
      }
    };
    for (const wl of m.walls) wall(wl.loop, wl.side, wl.z0, wl.z1);
    // Dessus et dessous : triangles du maillage dont les trois sommets sont à la même hauteur.
    const P = m.positions;
    const T = m.triangles;
    for (let k = 0; k < T.length; k += 3) {
      const z0 = P[3 * T[k] + 2];
      if (z0 !== P[3 * T[k + 1] + 2] || z0 !== P[3 * T[k + 2] + 2]) continue;
      for (let j = 0; j < 3; j++) {
        const v = T[k + j];
        pos.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]);
        nor.push(0, 0, z0 > 0 ? 1 : -1);
      }
    }
    // Axe de rotation (traverse la came).
    const ext = 0.6 * Math.max(t, 0.25 * r);
    lines.push(0, 0, -ext, 0, 0, t + ext);
    const mk = (data: number[]) => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      return b;
    };
    this.buf = { tri: mk(pos), triNor: mk(nor), triCount: pos.length / 3, line: mk(lines), lineCount: lines.length / 3 };
    this.requestRender();
  }

  private program(gl: WebGLRenderingContext): WebGLProgram | null {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
  }

  private draw(): void {
    const gl = this.gl;
    const prog = this.prog;
    if (!gl || !prog) return;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const b = this.buf;
    if (!b) return;
    const size = Math.max(this.radius, this.height, 1e-12);
    const fov = (30 * Math.PI) / 180;
    // Cadrage : le champ horizontal est plus étroit si la vue est plus haute que large.
    const dist = (1.12 * size * this.zoom) / (Math.tan(fov / 2) * Math.min(1, w / h)) + this.height;
    const target = [0, 0, this.height / 2];
    const eye = [
      target[0] + dist * Math.cos(this.pitch) * Math.cos(this.yaw),
      target[1] + dist * Math.cos(this.pitch) * Math.sin(this.yaw),
      target[2] + dist * Math.sin(this.pitch),
    ];
    const up = Math.abs(Math.cos(this.pitch)) < 1e-3 ? [0, 1, 0] : [0, 0, 1];
    const view = lookAt(eye, target, up);
    const proj = perspective(fov, w / h, dist * 0.01, dist * 10);
    const mvp = mul(proj, view);
    gl.useProgram(prog);
    gl.enable(gl.DEPTH_TEST);
    const uMvp = gl.getUniformLocation(prog, 'uMvp');
    const uView = gl.getUniformLocation(prog, 'uView');
    const uColor = gl.getUniformLocation(prog, 'uColor');
    const uLit = gl.getUniformLocation(prog, 'uLit');
    gl.uniformMatrix4fv(uMvp, false, mvp);
    gl.uniformMatrix4fv(uView, false, view);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    const aNor = gl.getAttribLocation(prog, 'aNor');
    // Faces, un peu reculées pour que les arêtes passent devant.
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.tri);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.triNor);
    gl.enableVertexAttribArray(aNor);
    gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 0, 0);
    gl.uniform3f(uColor, 0.62, 0.72, 0.9);
    gl.uniform1f(uLit, 1);
    gl.drawArrays(gl.TRIANGLES, 0, b.triCount);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    // Arêtes et axe.
    gl.disableVertexAttribArray(aNor);
    gl.vertexAttrib3f(aNor, 0, 0, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.line);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.uniform3f(uColor, 0.13, 0.13, 0.14);
    gl.uniform1f(uLit, 0);
    gl.drawArrays(gl.LINES, 0, b.lineCount - 2);
    gl.uniform3f(uColor, 0.84, 0.2, 0.2);
    gl.drawArrays(gl.LINES, b.lineCount - 2, 2);
  }
}
