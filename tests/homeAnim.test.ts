/** Animation de l'accueil : loi de démonstration et position du galet. */
import { describe, expect, it } from 'vitest';
import { demoLaw, rollerHeight } from '../src/ui/homeAnim';

describe("animation de l'accueil", () => {
  it('loi continue, fermée, entre 0 et 1', () => {
    expect(demoLaw(0)).toBe(0);
    expect(demoLaw(120)).toBeCloseTo(1, 12);
    expect(demoLaw(300)).toBeCloseTo(0, 12);
    expect(demoLaw(360)).toBe(demoLaw(0));
    for (let t = 0; t < 360; t += 0.5) {
      expect(demoLaw(t)).toBeGreaterThanOrEqual(-1e-12);
      expect(demoLaw(t)).toBeLessThanOrEqual(1 + 1e-12);
      expect(Math.abs(demoLaw(t + 0.5) - demoLaw(t))).toBeLessThan(0.02);
    }
  });
  it('galet posé sur un cercle de rayon R : centre à R + rg', () => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 3600; i++) pts.push([50 * Math.cos(i / 1800 * Math.PI), 50 * Math.sin(i / 1800 * Math.PI)]);
    expect(rollerHeight(pts, 10)).toBeCloseTo(60, 3);
  });
});
