import { describe, expect, it } from 'vitest';
import { TWO_PI, degToRad, radToDeg, wrapAngle } from '../src/core/angles';
import { derivatives } from '../src/core/derivatives';
import { evaluateLinear, sampleLaw, segmentIndexAt, sortPoints, strokeOf } from '../src/core/law';

const P = (deg: number, s: number) => ({ theta: degToRad(deg), s });

describe('angles', () => {
  it('conversions et ramené dans [0, 2π[', () => {
    expect(radToDeg(degToRad(123.4))).toBeCloseTo(123.4, 12);
    expect(wrapAngle(-Math.PI / 2)).toBeCloseTo(1.5 * Math.PI, 12);
    expect(wrapAngle(TWO_PI)).toBe(0);
    expect(wrapAngle(5 * Math.PI)).toBeCloseTo(Math.PI, 12);
  });
});

describe('loi par points, interpolation linéaire périodique', () => {
  const pts = sortPoints([P(90, 20), P(0, 0), P(180, 10)]);

  it('trie les points', () => {
    expect(pts.map((p) => Math.round(radToDeg(p.theta)))).toEqual([0, 90, 180]);
  });

  it('passe exactement par les points', () => {
    for (const p of pts) expect(evaluateLinear(pts, p.theta)).toBe(p.s);
  });

  it('interpole linéairement entre deux points', () => {
    expect(evaluateLinear(pts, degToRad(45))).toBeCloseTo(10, 12);
    expect(evaluateLinear(pts, degToRad(135))).toBeCloseTo(15, 12);
  });

  it('fermeture automatique : le dernier point est relié au premier', () => {
    // De 180° (10 mm) à 360° (0 mm) : 5 mm à 270°.
    expect(evaluateLinear(pts, degToRad(270))).toBeCloseTo(5, 12);
    expect(segmentIndexAt(pts, degToRad(270))).toBe(2);
  });

  it('fermeture qui traverse 0° quand le premier point n’est pas à 0°', () => {
    const q = [P(30, 10), P(300, 40)];
    // De 300° (40) à 390° (10) : à 0° on est aux 2/3 → 20 mm ; à 15° → 15 mm.
    expect(evaluateLinear(q, 0)).toBeCloseTo(20, 12);
    expect(evaluateLinear(q, degToRad(15))).toBeCloseTo(15, 12);
    expect(evaluateLinear(q, degToRad(330))).toBeCloseTo(30, 12);
  });

  it('cas limites : aucun point → 0, un point → constante', () => {
    expect(evaluateLinear([], 1)).toBe(0);
    expect(evaluateLinear([P(10, 7)], 3)).toBe(7);
  });

  it('échantillonnage 720 points (pas 0,5°) et course', () => {
    const s = sampleLaw(pts);
    expect(s.length).toBe(720);
    expect(s[180]).toBeCloseTo(20, 12); // 90°
    expect(strokeOf(pts)).toBe(20);
  });
});

describe('dérivées centrées périodiques', () => {
  it('s = A sin θ : s′ = A cos θ, s″ = −A sin θ, s‴ = −A cos θ', () => {
    const n = 720;
    const A = 3;
    const s = new Float64Array(n);
    for (let k = 0; k < n; k++) s[k] = A * Math.sin((TWO_PI * k) / n);
    const { d1, d2, d3 } = derivatives(s);
    for (const k of [0, 100, 360, 719]) {
      const t = (TWO_PI * k) / n;
      expect(d1[k]).toBeCloseTo(A * Math.cos(t), 4);
      expect(d2[k]).toBeCloseTo(-A * Math.sin(t), 4);
      expect(d3[k]).toBeCloseTo(-A * Math.cos(t), 3);
    }
  });
});
