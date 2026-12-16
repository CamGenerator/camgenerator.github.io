/**
 * Unité du projet (µm, mm, cm, m, pouce) : affichage des longueurs, CSV de loi, morceaux de
 * fonction saisis dans une autre unité, sauvegarde du projet. Les calculs restent en mm.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { csvLengthUnit, lawToCsv, parseLawCsv } from '../src/core/csv';
import { formatLength, formatRate, setLengthUnit } from '../src/core/format';
import { emptySketch, evaluateSketch, insertEdge, sketchFromPoints } from '../src/core/sketch';

afterEach(() => setLengthUnit(null));

describe('affichage dans l’unité du projet', () => {
  it('sans unité choisie : mm, ou µm pour une came de moins de 1 mm', () => {
    expect(formatLength(25, 50)).toBe('25,00 mm');
    expect(formatLength(0.012, 0.5)).toBe('12,0 µm');
  });

  it('cm, m, µm et pouces : valeur convertie, décimales selon la taille dans cette unité', () => {
    setLengthUnit({ perMm: 0.1, symbol: 'cm' });
    expect(formatLength(25, 50)).toBe('2,500 cm');
    setLengthUnit({ perMm: 0.001, symbol: 'm' });
    expect(formatLength(250, 500)).toBe('0,2500 m');
    setLengthUnit({ perMm: 1000, symbol: 'µm' });
    expect(formatLength(0.012, 0.5)).toBe('12,0 µm');
    setLengthUnit({ perMm: 1 / 25.4, symbol: 'in' });
    expect(formatLength(25.4, 50.8)).toBe('1,000 in');
  });

  it('vitesses : in/s en pouces, unité métrique automatique sinon', () => {
    setLengthUnit({ perMm: 1 / 25.4, symbol: 'in' });
    expect(formatRate(254, 254, '/s')).toBe('+10,0 in/s');
    setLengthUnit({ perMm: 0.1, symbol: 'cm' });
    expect(formatRate(1900, 1900, '/s²')).toBe('+1,90 m/s²');
  });
});

describe('CSV de loi dans une autre unité', () => {
  const pts = [
    { theta: 0, s: 10 },
    { theta: Math.PI, s: 25.4 },
  ];

  it('écrit s dans l’unité demandée, nommée dans l’en-tête', () => {
    const csv = lawToCsv(pts, undefined, { perMm: 0.1, name: 'cm' });
    expect(csv.split('\n')[0]).toBe('theta_deg,s_cm');
    expect(csv).toContain('180,2.54');
    expect(lawToCsv(pts).split('\n')[0]).toBe('theta_deg,s_mm');
  });

  it('reconnaît l’unité de l’en-tête (s_cm, s (mm), s [in]) ; sinon null', () => {
    expect(csvLengthUnit('theta_deg,s_cm\n0,1\n')).toBe('cm');
    expect(csvLengthUnit('θ;s (mm)\n0;1\n')).toBe('mm');
    expect(csvLengthUnit('theta, s [in]\n0,1\n')).toBe('in');
    expect(csvLengthUnit('theta_deg,s_um\n0,1\n')).toBe('um');
    expect(csvLengthUnit('0,10\n90,20\n')).toBeNull();
    // Aller-retour : en cm, relu en cm, ramené en mm.
    const csv = lawToCsv(pts, undefined, { perMm: 0.1, name: 'cm' });
    const back = parseLawCsv(csv).points.map((p) => p.s / 0.1);
    expect(back[0]).toBeCloseTo(10, 12);
    expect(back[1]).toBeCloseTo(25.4, 12);
  });
});

describe('morceau de fonction saisi dans une autre unité', () => {
  it('scale = mm par unité de l’expression : 2 (cm) donne s = 20 mm', () => {
    const r = insertEdge(emptySketch(true), 0, 20, Math.PI, 20, { kind: 'expr', expr: '2', deg: true, scale: 10 });
    expect(r).not.toBeNull();
    expect(evaluateSketch(r!.sketch, Math.PI / 2)).toBeCloseTo(20, 12);
    // Sans échelle : l'expression est en mm (anciens projets).
    const r1 = insertEdge(emptySketch(true), 0, 2, Math.PI, 2, { kind: 'expr', expr: '2', deg: true });
    expect(evaluateSketch(r1!.sketch, Math.PI / 2)).toBeCloseTo(2, 12);
  });
});

describe('unité enregistrée avec le projet', () => {
  it('« unit » est relue ; l’ancienne « exportUnit » (export seulement) est ignorée', async () => {
    const { Store } = await import('../src/ui/store');
    const st = new Store();
    const sketch = JSON.parse(JSON.stringify(sketchFromPoints([{ theta: 0, s: 1 }, { theta: 2, s: 3 }])));
    expect(st.loadProject({ format: 'cam-generator', version: 1, sketch, D0: 80, unit: 'in' })).toBe(true);
    expect(st.state.unit).toBe('in');
    expect(st.serialize().unit).toBe('in');
    expect(st.loadProject({ format: 'cam-generator', version: 1, sketch, D0: 80, exportUnit: 'cm' })).toBe(true);
    expect(st.state.unit).toBe('mm');
  });

  it('un morceau de fonction garde son échelle à la relecture', async () => {
    const { parseSketch } = await import('../src/ui/store');
    const r = insertEdge(emptySketch(true), 0, 20, Math.PI, 20, { kind: 'expr', expr: '2', deg: true, scale: 10 });
    const back = parseSketch(JSON.parse(JSON.stringify(r!.sketch)));
    expect(back).not.toBeNull();
    expect(evaluateSketch(back!, Math.PI / 2)).toBeCloseTo(20, 12);
  });
});
