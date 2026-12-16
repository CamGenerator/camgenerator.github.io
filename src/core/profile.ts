/**
 * Profil de la came (courbe primitive = trajectoire de la pointe du suiveur).
 *
 * Suiveur placé à l'angle θ_f (90° = au-dessus), sens σ = +1 (trigo) ou −1 (horaire) :
 *   ψ = θ_f − σ·θ,  r = R0 + s(θ),  x = r cos ψ,  y = r sin ψ.
 * Quand la came a tourné de θ, on la fait pivoter de σ·θ : le point de paramètre θ
 * se retrouve alors sous le suiveur (ψ = θ_f).
 */

import { TWO_PI, wrapAngle } from './angles';
import { evaluateLinear, type LawPoint } from './law';

export type Sense = 1 | -1;

export interface CamSettings {
  /** Rayon de base R0 (mm) */
  R0: number;
  /** Angle du suiveur θ_f (rad), 90° par défaut */
  thetaF: number;
  /** Sens de rotation : +1 trigo, −1 horaire */
  sigma: Sense;
}

export interface ProfileVertex {
  /** Paramètre θ de la loi (rad) */
  theta: number;
  x: number;
  y: number;
}

/** Angle polaire ψ du point de came de paramètre θ (came au repos). */
export function polarAngle(theta: number, settings: CamSettings): number {
  return settings.thetaF - settings.sigma * theta;
}

/** Point du profil pour (θ, s), came au repos. */
export function profilePoint(theta: number, s: number, settings: CamSettings): { x: number; y: number } {
  const r = settings.R0 + s;
  const psi = polarAngle(theta, settings);
  return { x: r * Math.cos(psi), y: r * Math.sin(psi) };
}

/** Rotation (rad, sens trigo) à appliquer au dessin de la came quand elle a tourné de θ. */
export function camRotation(theta: number, settings: CamSettings): number {
  return settings.sigma * theta;
}

/**
 * Polyligne fermée du profil : n échantillons réguliers + les θ des points saisis
 * (les angles vifs de la loi linéaire tombent ainsi exactement sur un sommet).
 * Le premier sommet n'est pas répété à la fin.
 */
export function profilePolyline(
  points: readonly LawPoint[],
  settings: CamSettings,
  n = 720,
  law: (theta: number) => number = (t) => evaluateLinear(points, t),
  jumps: readonly { theta: number; from: number; to: number }[] = [],
): ProfileVertex[] {
  const thetas: number[] = [];
  for (let k = 0; k < n; k++) thetas.push((TWO_PI * k) / n);
  for (const p of points) thetas.push(p.theta);
  for (const j of jumps) thetas.push(j.theta);
  thetas.sort((a, b) => a - b);
  const out: ProfileVertex[] = [];
  let last = -Infinity;
  for (const t of thetas) {
    if (t - last < 1e-12) continue;
    last = t;
    const jump = jumps.find((j) => Math.abs(j.theta - t) < 1e-12);
    if (jump) {
      // Saut : marche radiale, de la valeur avant à la valeur après.
      const a = profilePoint(t, jump.from, settings);
      out.push({ theta: t, x: a.x, y: a.y });
    }
    const { x, y } = profilePoint(t, jump ? jump.to : law(t), settings);
    out.push({ theta: t, x, y });
  }
  return out;
}

/**
 * Inverse : paramètre θ de la loi correspondant à la direction (x, y) dans le repère
 * de l'écran, la came ayant tourné de `rotation` (rad). Sert au survol de la came.
 */
export function thetaAtDirection(x: number, y: number, settings: CamSettings, rotation: number): number {
  const psi = Math.atan2(y, x) - rotation;
  return wrapAngle((settings.thetaF - psi) / settings.sigma);
}
