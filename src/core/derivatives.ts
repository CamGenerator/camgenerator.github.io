/**
 * Dérivées de s(θ) par différences finies centrées, périodiques,
 * sur des échantillons régulièrement espacés (pas h = 2π/n). Unités : mm/rad, mm/rad², mm/rad³.
 */

import { TWO_PI } from './angles';

export interface Derivatives {
  /** s'(θ) en mm/rad */
  d1: Float64Array;
  /** s''(θ) en mm/rad² */
  d2: Float64Array;
  /** s'''(θ) en mm/rad³ */
  d3: Float64Array;
}

export function derivatives(s: Float64Array): Derivatives {
  const n = s.length;
  const d1 = new Float64Array(n);
  const d2 = new Float64Array(n);
  const d3 = new Float64Array(n);
  if (n < 5) return { d1, d2, d3 };
  const h = TWO_PI / n;
  const at = (k: number): number => s[((k % n) + n) % n];
  for (let i = 0; i < n; i++) {
    const m2 = at(i - 2);
    const m1 = at(i - 1);
    const p1 = at(i + 1);
    const p2 = at(i + 2);
    d1[i] = (p1 - m1) / (2 * h);
    d2[i] = (p1 - 2 * s[i] + m1) / (h * h);
    d3[i] = (p2 - 2 * p1 + 2 * m1 - m2) / (2 * h * h * h);
  }
  return { d1, d2, d3 };
}
