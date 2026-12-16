/**
 * Suiveur plat : la largeur de plateau conseillée vient de la pente s′ ; un saut ou un vide de
 * longueur nulle entre deux s différents ne doit pas donner une pente « infinie ».
 */

import { describe, expect, it } from 'vitest';
import { analyzeSketch } from '../src/core/analysis';
import { degToRad } from '../src/core/angles';
import { analyzeCam, type CamConfig } from '../src/core/cam';
import { DWELL, GAP, type Sketch } from '../src/core/sketch';

const flat: CamConfig = {
  R0: 15,
  thetaF: degToRad(90),
  sigma: -1,
  follower: 'flat',
  rg: 0,
  alphaMax: degToRad(30),
  bore: { D: 0, kind: 'round', across: 0, keyW: 0, keyT: 0 },
  Dmax: 0,
  wallMin: 0,
  friction: null,
};

function plateOf(sk: Sketch) {
  const law = analyzeSketch(sk, flat.R0);
  const c = analyzeCam({ samples: law.samples, d1: law.derivs.d1, d2: law.derivs.d2, corners: law.corners.map((x) => x.theta) }, flat);
  return { law, plate: c.plate! };
}

describe('suiveur plat : largeur du plateau', () => {
  it.each([0, 0.02])('vide de %s° à 170° (4,2 → 0,8 mm) : pas de plateau géant', (gapDeg) => {
    // Palier 5,3 ; saut à 90° vers 4,2 ; palier ; vide (presque) nul à 170° ; palier 0,8 ; fermeture auto.
    const sk: Sketch = {
      nodes: [
        { theta: 0, s: 5.3 },
        { theta: degToRad(90), s: 5.3, s2: 4.2 },
        { theta: degToRad(170), s: 4.2 },
        { theta: degToRad(170 + gapDeg), s: 0.8 },
        { theta: degToRad(290), s: 0.8 },
      ],
      edges: [DWELL, DWELL, GAP, DWELL, GAP],
      autoClose: true,
    };
    const { plate } = plateOf(sk);
    // Seule vraie pente : la fermeture 0,8 → 5,3 mm sur 70°, soit 3,7 mm/rad.
    const slope = 4.5 / degToRad(70);
    expect(plate.width).toBeGreaterThan(2 * slope);
    expect(plate.width).toBeLessThan(2 * slope * 1.2);
  });

  it('loi continue : largeur = 2 × max|s′| + 10 %', () => {
    const sk: Sketch = {
      nodes: [
        { theta: 0, s: 0 },
        { theta: degToRad(180), s: 10 },
      ],
      edges: [{ kind: 'line' }, { kind: 'line' }],
      autoClose: false,
    };
    const { plate } = plateOf(sk);
    expect(plate.width).toBeCloseTo(2 * (10 / Math.PI) * 1.1, 2);
  });
});
