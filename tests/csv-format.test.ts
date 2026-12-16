import { describe, expect, it } from 'vitest';
import { degToRad } from '../src/core/angles';
import { lawToCsv, parseLawCsv, parseNumber } from '../src/core/csv';
import { decimalsForStep, formatLength, formatNumber, niceAngleStep, niceStep, ticks } from '../src/core/format';

describe('CSV', () => {
  it('lit les nombres français et anglais', () => {
    expect(parseNumber('12,5')).toBe(12.5);
    expect(parseNumber(' -3.25 ')).toBe(-3.25);
    expect(parseNumber('1e-3')).toBe(0.001);
    expect(parseNumber('abc')).toBeNaN();
    expect(parseNumber('')).toBeNaN();
  });

  it('séparateur « ; » avec virgule décimale, en-tête ignoré', () => {
    const r = parseLawCsv('θ;s\n0;10\n90;12,5\n180;3\n');
    expect(r.warnings).toEqual([]);
    expect(r.points.map((p) => p.s)).toEqual([10, 12.5, 3]);
  });

  it('tabulation, lignes dans le désordre', () => {
    const r = parseLawCsv('180\t3\n0\t10\n');
    expect(r.points.map((p) => p.s)).toEqual([10, 3]);
  });

  it('signale un profil non fermé (s(360°) ≠ s(0°)) et garde un saut à 0°', () => {
    const r = parseLawCsv('theta,s\n0,10\n180,20\n360,8\n');
    expect(r.points.map((p) => p.s)).toEqual([8, 10, 20]);
    expect(r.points[0].theta).toBe(0);
    expect(r.points[1].theta).toBe(0);
    expect(r.warnings.join(' ')).toMatch(/non fermé/);
  });

  it('deux valeurs au même angle : saut (avant puis après), avertissement « chute brutale »', () => {
    const r = parseLawCsv('0,10\n45,80\n45,60\n90,60\n');
    expect(r.points.map((p) => p.s)).toEqual([10, 80, 60, 60]);
    expect(r.warnings.join(' ')).toMatch(/Saut à θ = 45°.*chute brutale/);
  });

  it('trois valeurs au même angle : la première et la dernière sont gardées', () => {
    const r = parseLawCsv('0,10\n45,80\n45,70\n45,60\n90,60\n');
    expect(r.points.map((p) => p.s)).toEqual([10, 80, 60, 60]);
    expect(r.warnings.join(' ')).toMatch(/Plus de deux valeurs/);
  });

  it('montée brutale signalée comme impossible', () => {
    const r = parseLawCsv('0,10\n90,10\n90,30\n180,10\n');
    expect(r.warnings.join(' ')).toMatch(/montée brutale/);
  });

  it('aller-retour d’un saut : export puis import identiques', () => {
    const pts = [
      { theta: 0, s: 10 },
      { theta: degToRad(90), s: 40 },
      { theta: degToRad(90), s: 15 },
      { theta: degToRad(200), s: 10 },
    ];
    const back = parseLawCsv(lawToCsv(pts));
    expect(back.points.map((p) => p.s)).toEqual([10, 40, 15, 10]);
  });

  it('lignes illisibles comptées', () => {
    const r = parseLawCsv('theta,s\n0,10\nxx,yy\n90,5\n');
    expect(r.warnings.join(' ')).toMatch(/1 ligne/);
  });

  it('aller-retour export → import sans perte, y compris à l’échelle du µm', () => {
    const pts = [
      { theta: 0, s: 0.0123456789 },
      { theta: degToRad(33.3333), s: 1.5 },
      { theta: degToRad(271.5), s: 0.000987654321 },
    ];
    const csv = lawToCsv(pts);
    expect(csv.split('\n')[0]).toBe('theta_deg,s_mm');
    expect(csv).toMatch(/\n360,0\.0123456789\n$/);
    const back = parseLawCsv(csv);
    expect(back.warnings).toEqual([]);
    back.points.forEach((p, i) => {
      expect(p.theta).toBeCloseTo(pts[i].theta, 12);
      expect(Math.abs(p.s - pts[i].s) / pts[i].s).toBeLessThan(1e-11);
    });
  });
});

describe('graduations et affichage', () => {
  it('pas 1-2-5 × 10ⁿ', () => {
    expect(niceStep(100, 10)).toBe(10);
    expect(niceStep(73, 8)).toBe(10);
    expect(niceStep(0.0031, 6)).toBeCloseTo(0.001, 15);
    expect(niceStep(0.0031, 3)).toBeCloseTo(0.002, 15);
    expect(niceStep(0.0031, 10)).toBeCloseTo(0.0005, 15);
    expect(niceStep(1600, 8)).toBe(200);
  });

  it('pas d’angle : 30° pour 360°, 1-2-5 en zoom fort', () => {
    expect(niceAngleStep(360, 12)).toBe(30);
    expect(niceAngleStep(720, 12)).toBe(90);
    expect(niceAngleStep(10, 12)).toBe(1);
  });

  it('graduations', () => {
    expect(ticks(-5, 31, 10)).toEqual([0, 10, 20, 30]);
    expect(decimalsForStep(0.05)).toBe(2);
    expect(decimalsForStep(20)).toBe(0);
  });

  it('virgule décimale et unité adaptée à l’échelle', () => {
    expect(formatNumber(55.563, 1)).toBe('55,6');
    expect(formatNumber(-0.001, 1)).toBe('0,0');
    expect(formatLength(130, 130)).toBe('130,0 mm');
    expect(formatLength(1.5, 2.5)).toBe('1,500 mm');
    expect(formatLength(0.012, 0.5)).toBe('12,0 µm');
  });
});
