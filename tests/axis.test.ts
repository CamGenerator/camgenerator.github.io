/**
 * L'axe de la came doit rester plus petit que le profil : rayon extérieur de l'axe < R0 + s_min.
 * Rayon mini du profil, limite de l'axe dans le repère de la loi, Ø d'axe max.
 */

import { describe, expect, it } from 'vitest';
import { boreOuterRadius } from '../src/core/bore';
import { axisFloor, innerRadius, keyDefaults, maxBoreDiameter, type Bore } from '../src/core/cam';

const round = (D: number): Bore => ({ D, kind: 'round', across: 0, keyW: 0, keyT: 0 });

describe('axe plus petit que le profil', () => {
  it('rayon mini du profil = R0 + s min (pointe, galet), moins j/2 avec une rainure à jeu', () => {
    expect(innerRadius({ R0: 30, follower: 'knife', rg: 0 }, -5)).toBe(25);
    expect(innerRadius({ R0: 30, follower: 'roller', rg: 4 }, -5)).toBe(25);
    const groove = { depth: 3, outerD: 0, clearance: 0.4 };
    expect(innerRadius({ R0: 30, follower: 'roller', rg: 4, groove }, 0)).toBeCloseTo(29.8, 12);
  });

  it('limite de l’axe dans le repère de la loi : rayon de l’axe − R0 ; null sans trou', () => {
    expect(axisFloor({ R0: 30, follower: 'knife', rg: 0, bore: round(20) })).toBe(-20);
    expect(axisFloor({ R0: 30, follower: 'knife', rg: 0, bore: { ...round(20), kind: 'point' } })).toBeNull();
    // Le profil touche l'axe exactement quand s_min atteint la limite.
    const cfg = { R0: 30, follower: 'knife' as const, rg: 0, bore: round(20) };
    expect(innerRadius(cfg, axisFloor(cfg)!)).toBe(boreOuterRadius(cfg.bore));
  });

  it('Ø max : rond = 2·r_min ; polygone = 2·r_min·cos(π/n) ; clavette DIN : rayon extérieur juste sous r_min', () => {
    expect(maxBoreDiameter(round, 25)).toBeCloseTo(50, 9);
    const hexa = (D: number): Bore => ({ D, kind: 'polygon', across: 0, keyW: 0, keyT: 0, sides: 6 });
    expect(maxBoreDiameter(hexa, 25)).toBeCloseTo(50 * Math.cos(Math.PI / 6), 9);
    const key = (D: number): Bore => ({ D, kind: 'key', across: 0, keyW: keyDefaults(D).w, keyT: keyDefaults(D).t });
    const D = maxBoreDiameter(key, 25);
    expect(boreOuterRadius(key(D))).toBeLessThan(25);
    expect(boreOuterRadius(key(D * (1 + 1e-6)))).toBeGreaterThanOrEqual(25 - 1e-9);
    expect(maxBoreDiameter(round, 0)).toBe(0);
  });
});
