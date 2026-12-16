import { describe, expect, it } from 'vitest';
import { TWO_PI, degToRad, radToDeg } from '../src/core/angles';
import { addPoint, movePoint, pointInLargestGap, removePoint, setPoint } from '../src/core/editing';
import { MIN_THETA_GAP, type LawPoint } from '../src/core/law';

const P = (deg: number, s: number): LawPoint => ({ theta: degToRad(deg), s });
const base = [P(0, 10), P(90, 30), P(180, 10)];
const degs = (pts: LawPoint[]) => pts.map((p) => Math.round(radToDeg(p.theta) * 1000) / 1000);

describe('édition des points', () => {
  it('ajout : le point est inséré à sa place', () => {
    const r = addPoint(base, degToRad(45), 20);
    expect(r).not.toBeNull();
    expect(degs(r!.points)).toEqual([0, 45, 90, 180]);
    expect(r!.index).toBe(1);
  });

  it('ajout refusé s’il existe déjà un point au même angle (s reste une fonction)', () => {
    expect(addPoint(base, degToRad(90), 50)).toBeNull();
    expect(addPoint(base, TWO_PI, 50)).toBeNull(); // 360° = 0°
  });

  it('suppression', () => {
    expect(degs(removePoint(base, 1))).toEqual([0, 180]);
  });

  it('glissement : θ bloqué entre les voisins, l’ordre ne change jamais', () => {
    const moved = movePoint(base, 1, degToRad(250), 40);
    expect(moved[1].theta).toBeCloseTo(degToRad(180) - MIN_THETA_GAP, 12);
    expect(moved[1].s).toBe(40);
    const back = movePoint(base, 1, degToRad(-20), 40);
    expect(back[1].theta).toBeCloseTo(MIN_THETA_GAP, 12);
    const first = movePoint(base, 0, degToRad(-5), 12);
    expect(first[0].theta).toBe(0);
    const last = movePoint(base, 2, degToRad(400), 12);
    expect(last[2].theta).toBeCloseTo(TWO_PI - MIN_THETA_GAP, 12);
  });

  it('saisie au clavier : le point peut changer de place, mais pas sur un autre', () => {
    const r = setPoint(base, 1, degToRad(270), 5);
    expect(degs(r!.points)).toEqual([0, 180, 270]);
    expect(r!.index).toBe(2);
    expect(setPoint(base, 1, degToRad(180), 5)).toBeNull();
  });

  it('nouveau point au milieu du plus grand intervalle (fermeture comprise)', () => {
    const p = pointInLargestGap(base);
    expect(radToDeg(p.theta)).toBeCloseTo(270, 9);
    expect(p.s).toBeCloseTo(10, 12);
    expect(pointInLargestGap([])).toEqual({ theta: 0, s: 0 });
  });
});
