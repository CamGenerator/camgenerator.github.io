import { describe, expect, it } from 'vitest';
import { analyzeSketch } from '../src/core/analysis';
import { formatRate } from '../src/core/format';
import { kinematics, lawShocks, rpmToOmega, sampleAt } from '../src/core/kinematics';
import { setEdge, setJump, sketchFromPoints, type Sketch } from '../src/core/sketch';

const PI = Math.PI;

/** Montée harmonique de 10 mm sur 90°, palier jusqu'à 180°, descente cycloïdale jusqu'à 360°. */
function harmonicCam(): Sketch {
  let sk = sketchFromPoints([
    { theta: 0, s: 0 },
    { theta: PI / 2, s: 10 },
    { theta: PI, s: 10 },
  ]);
  sk = setEdge(sk, 0, { kind: 'law', law: 'harmonic' });
  sk = setEdge(sk, 1, { kind: 'dwell' });
  sk = setEdge(sk, 2, { kind: 'law', law: 'cycloidal' });
  return sk;
}

describe('V4 — chocs de la loi', () => {
  it('harmonique : saut de s″ aux deux bouts (± π²h / 2β² = ± 20 mm/rad²), rien pour la cycloïdale', () => {
    const sh = lawShocks(harmonicCam(), 10);
    expect(sh.map((x) => x.kind)).toEqual(['accel', 'accel']);
    expect(sh[0].theta).toBeCloseTo(0, 12);
    expect(sh[0].before).toBeCloseTo(0, 3);
    expect(sh[0].after).toBeCloseTo(20, 3);
    expect(sh[1].theta).toBeCloseTo(PI / 2, 12);
    expect(sh[1].before).toBeCloseTo(-20, 3);
    expect(sh[1].after).toBeCloseTo(0, 3);
  });

  it('polyligne : angles vifs = sauts de vitesse ; saut de s = choc dur', () => {
    let sk = sketchFromPoints([
      { theta: 0, s: 0 },
      { theta: PI / 2, s: 10 },
      { theta: PI, s: 0 },
    ]);
    const sh = lawShocks(sk, 10);
    expect(sh.every((x) => x.kind === 'velocity')).toBe(true);
    expect(sh.length).toBe(3);
    const top = sh.find((x) => Math.abs(x.theta - PI / 2) < 1e-12)!;
    expect(top.before).toBeCloseTo(20 / PI, 9);
    expect(top.after).toBeCloseTo(-20 / PI, 9);
    sk = setJump(sk, 1, 4);
    const sh2 = lawShocks(sk, 10);
    const jump = sh2.find((x) => x.kind === 'jump')!;
    expect(jump.theta).toBeCloseTo(PI / 2, 12);
    expect(jump.before).toBe(10);
    expect(jump.after).toBe(4);
  });

  it('loi 4-5-6-7 enchaînée à des paliers : aucun choc', () => {
    let sk = sketchFromPoints([
      { theta: 0, s: 0 },
      { theta: PI / 2, s: 10 },
      { theta: PI, s: 10 },
      { theta: (3 * PI) / 2, s: 0 },
    ]);
    sk = setEdge(sk, 0, { kind: 'law', law: 'poly4567' });
    sk = setEdge(sk, 1, { kind: 'dwell' });
    sk = setEdge(sk, 2, { kind: 'law', law: 'poly4567' });
    sk = setEdge(sk, 3, { kind: 'dwell' });
    expect(lawShocks(sk, 10)).toEqual([]);
  });
});

describe('V4 — vitesse, accélération, à-coup', () => {
  it('harmonique à 60 tr/min : v max = ω·πh/2β = 20π mm/s, a max = ω²·20 mm/s²', () => {
    const sk = harmonicCam();
    const law = analyzeSketch(sk, 50);
    const k = kinematics(law.samples, law.derivs, lawShocks(sk, 10), 60);
    expect(k.omega).toBeCloseTo(2 * PI, 12);
    expect(k.period).toBeCloseTo(1, 12);
    expect(k.maxV.value).toBeCloseTo(20 * PI, 1);
    expect(k.maxV.theta).toBeCloseTo(PI / 4, 6);
    expect(Math.abs(k.maxA.value) / (4 * PI * PI * 20)).toBeCloseTo(1, 2);
    // À-coup infini (non défini) au début et à la fin de la montée harmonique, fini ailleurs.
    expect(Number.isNaN(sampleAt(k.j, 0))).toBe(true);
    expect(Number.isNaN(sampleAt(k.j, PI / 2))).toBe(true);
    expect(Number.isFinite(sampleAt(k.j, PI / 4))).toBe(true);
    // Montée harmonique : j = −ω³·(π/β)³·h/2·sin(πθ/β) ; à θ = β/2 : −ω³·40 mm/s³.
    expect(sampleAt(k.j, PI / 4) / (-Math.pow(2 * PI, 3) * 40)).toBeCloseTo(1, 3);
  });

  it('angles vifs : accélération infinie (NaN) au nœud, vitesse en marche d’escalier', () => {
    const sk = sketchFromPoints([
      { theta: 0, s: 0 },
      { theta: PI / 2, s: 10 },
      { theta: PI, s: 0 },
    ]);
    const law = analyzeSketch(sk, 50);
    const k = kinematics(law.samples, law.derivs, lawShocks(sk, 10), 30);
    const w = rpmToOmega(30);
    expect(sampleAt(k.v, PI / 4)).toBeCloseTo((w * 20) / PI, 9);
    expect(sampleAt(k.v, (3 * PI) / 4)).toBeCloseTo((-w * 20) / PI, 9);
    expect(Number.isNaN(sampleAt(k.a, PI / 2))).toBe(true);
    expect(sampleAt(k.a, PI / 4)).toBeCloseTo(0, 6);
  });

  it('change d’échelle avec la vitesse : v ∝ N, a ∝ N², j ∝ N³', () => {
    const sk = harmonicCam();
    const law = analyzeSketch(sk, 50);
    const sh = lawShocks(sk, 10);
    const k1 = kinematics(law.samples, law.derivs, sh, 30);
    const k2 = kinematics(law.samples, law.derivs, sh, 300);
    expect(k2.maxV.value / k1.maxV.value).toBeCloseTo(10, 9);
    expect(k2.maxA.value / k1.maxA.value).toBeCloseTo(100, 9);
    expect(k2.maxJ.value / k1.maxJ.value).toBeCloseTo(1000, 9);
  });

  it('sampleAt : interpolation linéaire périodique', () => {
    const x = new Float64Array([0, 1, 2, 3]);
    expect(sampleAt(x, PI / 4)).toBeCloseTo(0.5, 12);
    expect(sampleAt(x, (7 * PI) / 4)).toBeCloseTo(1.5, 12);
    expect(sampleAt(x, 2 * PI + PI / 2)).toBeCloseTo(1, 12);
  });
});

describe('V4 — affichage des grandeurs', () => {
  it('unité selon l’ordre de grandeur, signe explicite', () => {
    expect(formatRate(188.4, 200, '/s')).toBe('+188 mm/s');
    expect(formatRate(1900, 2000, '/s²')).toBe('+1,90 m/s²');
    expect(formatRate(-0.012, 0.05, '/s')).toBe('-12,0 µm/s');
    expect(formatRate(0, 10, '/s')).toBe('0,0 mm/s');
    expect(formatRate(NaN, 10, '/s')).toBe('∞');
    expect(formatRate(1.9247e9, 1.9247e9, '/s³')).toBe('+1,92·10⁶ m/s³');
    expect(formatRate(-3e8, 1.9247e9, '/s³')).toBe('-0,30·10⁶ m/s³');
  });
});

describe('V4 — loi d’un seul morceau', () => {
  it('un seul nœud avec saut (fonction sur 360° non fermée) : choc dur à 0°', async () => {
    const { setJump: sj } = await import('../src/core/sketch');
    let sk = sketchFromPoints([{ theta: 0, s: 5 }]);
    sk = setEdge(sk, 0, { kind: 'expr', expr: '10*theta/360', deg: true });
    sk = sj(sk, 0, 0);
    const sh = lawShocks(sk, 10);
    expect(sh.length).toBe(1);
    expect(sh[0].kind).toBe('jump');
    expect(sh[0].theta).toBe(0);
  });
});

describe('V4 — bruit numérique', () => {
  it('segments droits : a et j exactement nuls hors des angles vifs', () => {
    const sk = sketchFromPoints([
      { theta: 0, s: 10 },
      { theta: 0.8, s: 80 },
      { theta: 2, s: 60 },
      { theta: 4, s: 33.3 },
    ]);
    const law = analyzeSketch(sk, 50);
    const k = kinematics(law.samples, law.derivs, lawShocks(sk, 70), 30);
    expect(k.maxA.value).toBe(0);
    expect(k.maxJ.value).toBe(0);
    expect(Math.abs(k.maxV.value)).toBeGreaterThan(0);
  });
});
