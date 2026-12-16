/**
 * Exemple public de l'éditeur : il doit « marcher » tel quel (α ≤ 30°, pas d'angle vif, pas de saut,
 * profil fermé), avec le D0 qu'il propose.
 */

import { describe, expect, it } from 'vitest';
import { analyzeSketch } from '../src/core/analysis';
import { radToDeg } from '../src/core/angles';
import { DEMO_D0, DEMO_LIFT, demoPoints } from '../src/core/examples';
import { setInterpolation, sketchFromPoints } from '../src/core/sketch';

describe('exemple public (points + spline C2)', () => {
  const sk = setInterpolation(sketchFromPoints(demoPoints(), true), 'cubic');
  const a = analyzeSketch(sk, DEMO_D0 / 2);

  it('36 points, tous définis, levée 20 mm', () => {
    expect(demoPoints()).toHaveLength(36);
    expect(a.complete).toBe(true);
    expect(a.stroke).toBeGreaterThan(DEMO_LIFT - 0.5);
    expect(a.stroke).toBeLessThan(DEMO_LIFT + 0.5);
  });

  it('angle de pression max sous 30° avec D0 proposé', () => {
    const deg = radToDeg(a.maxAlpha);
    expect(deg).toBeLessThan(30);
    expect(deg).toBeGreaterThan(15);
    expect(2 * a.r0Min).toBeLessThan(DEMO_D0);
  });

  it('ni angle vif ni saut', () => {
    expect(a.corners).toEqual([]);
    expect(sk.nodes.every((n) => n.s2 === undefined)).toBe(true);
  });
});
