/**
 * Loi de référence des tests (docs/exemple-came/loi_reference.csv), lue sur un croquis à la main.
 * θ en degrés, s en mm. Le point à 360° (= 0°) est implicite : fermeture automatique.
 */

import { degToRad } from './angles';
import type { LawPoint } from './law';

export const REFERENCE_LAW_DEG: ReadonlyArray<readonly [number, number]> = [
  [0, 10], [5, 10], [10, 18.75], [20, 36.25], [30, 53.75], [40, 71.25], [45, 80], [50, 60],
  [60, 60], [70, 60], [80, 60], [90, 60], [100, 49.5], [110, 39.5], [120, 32], [130, 25],
  [140, 20], [150, 16], [160, 13.5], [170, 12], [180, 10.5], [190, 10.5], [200, 14], [210, 22],
  [220, 31], [230, 45], [240, 57], [250, 63.5], [260, 65.5], [270, 64], [280, 58.5], [290, 46],
  [300, 30.5], [310, 21], [320, 12], [330, 10], [340, 10], [350, 10],
];

/** R0 utilisé pour la came de référence (mm). */
export const REFERENCE_R0 = 50;

export function referenceLaw(): LawPoint[] {
  return REFERENCE_LAW_DEG.map(([t, s]) => ({ theta: degToRad(t), s }));
}
