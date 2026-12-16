/**
 * Outils d'angles. Unité interne : radians. Les degrés ne servent qu'à l'affichage
 * et aux fichiers CSV.
 */

export const TWO_PI = 2 * Math.PI;

/** Degrés → radians. */
export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Radians → degrés. */
export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Ramène un angle (rad) dans [0, 2π[. */
export function wrapAngle(theta: number): number {
  const t = theta % TWO_PI;
  const w = t < 0 ? t + TWO_PI : t;
  // Évite de renvoyer exactement 2π à cause des arrondis.
  return w >= TWO_PI ? 0 : w;
}
