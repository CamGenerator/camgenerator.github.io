/**
 * Cas de test de référence (CLAUDE.md) : loi lue sur un croquis à la main, R0 = 50 mm, suiveur à pointe.
 * Attendu : max|α| ≈ 56° et R0 minimal (α ≤ 30°) ≈ 160 mm, valeurs du tableur Excel,
 * c'est-à-dire avec les pentes calculées aux points saisis.
 * À 720 échantillons, la descente 45°→50° (80 → 60 mm en 5°) donne un α plus grand : on le vérifie aussi.
 */

import { describe, expect, it } from 'vitest';
import csvText from '../docs/exemple-came/loi_reference.csv?raw';
import { analyzeLaw } from '../src/core/analysis';
import { degToRad, radToDeg } from '../src/core/angles';
import { parseLawCsv } from '../src/core/csv';
import { evaluateLinear } from '../src/core/law';
import { REFERENCE_R0, referenceLaw } from '../src/core/reference';

const TAN30 = Math.tan(degToRad(30));

describe('cas de référence : came du croquis, R0 = 50 mm', () => {
  const { points, warnings } = parseLawCsv(csvText);

  it('le fichier loi_reference.csv se lit sans avertissement et donne la même loi', () => {
    expect(warnings).toEqual([]);
    const ref = referenceLaw();
    expect(points.length).toBe(ref.length);
    points.forEach((p, i) => {
      expect(p.theta).toBeCloseTo(ref[i].theta, 12);
      expect(p.s).toBe(ref[i].s);
    });
  });

  it('le profil se ferme : s(0°) = s(360°) = 10 mm', () => {
    expect(evaluateLinear(points, 0)).toBe(10);
    expect(evaluateLinear(points, 2 * Math.PI - 1e-12)).toBeCloseTo(10, 9);
  });

  const a = analyzeLaw(points, REFERENCE_R0);

  it('course 70 mm, rayon max 130 mm', () => {
    expect(a.stroke).toBe(70);
    expect(a.rMax).toBe(130);
  });

  it('aux points saisis (méthode du tableur) : max|α| ≈ 56° (55,56° à θ = 10°)', () => {
    expect(radToDeg(a.atPoints!.maxAlpha)).toBeCloseTo(55.563, 2);
    expect(Math.abs(radToDeg(a.atPoints!.maxAlpha) - 56)).toBeLessThan(1);
    expect(radToDeg(a.atPoints!.maxAlphaTheta)).toBeCloseTo(10, 9);
  });

  it('aux points saisis : R0 minimal pour α ≤ 30° ≈ 160 mm (154,9 mm)', () => {
    // Contrainte la plus forte à 10° : s' = 8,75 mm / 5° et s = 18,75 mm.
    const slope = 8.75 / degToRad(5);
    expect(a.atPoints!.r0Min).toBeCloseTo(slope / TAN30 - 18.75, 6);
    expect(a.atPoints!.r0Min).toBeGreaterThan(150);
    expect(a.atPoints!.r0Min).toBeLessThan(165);
  });

  it('à 720 échantillons (pas 0,5°) : max|α| ≈ 64° à θ = 49,5°, dans la descente 45°→50°', () => {
    // Pente de la descente : −20 mm sur 5° ; à 49,5°, s = 62 mm.
    const slope = 20 / degToRad(5);
    const expected = radToDeg(Math.atan(slope / (REFERENCE_R0 + 62)));
    expect(radToDeg(a.maxAlpha)).toBeCloseTo(expected, 6);
    expect(radToDeg(a.maxAlpha)).toBeCloseTo(63.96, 1);
    expect(radToDeg(a.maxAlphaTheta)).toBeCloseTo(49.5, 9);
  });

  it('à 720 échantillons : R0 minimal ≈ 335 mm (imposé par la descente raide)', () => {
    const slope = 20 / degToRad(5);
    expect(a.r0Min).toBeCloseTo(slope / TAN30 - 62, 5);
  });

  it('avec R0 = R0 minimal, max|α| vaut bien 30°', () => {
    const b = analyzeLaw(points, a.r0Min);
    expect(radToDeg(b.maxAlpha)).toBeCloseTo(30, 5);
  });
});
