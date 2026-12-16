/**
 * Expressions mathématiques s(θ) tapées par l'utilisateur, lues avec math.js (version « nombres »).
 *
 * Variable : theta (ou θ, t, x). Unité de θ au choix :
 *   - radians : θ en rad, sin/cos/tan en radians (comme math.js) ;
 *   - degrés  : θ en degrés, et sin/cos/tan/asin/acos/atan en degrés (mode DEG d'une calculatrice).
 * Constantes : pi, e. Conditions possibles : `theta < 90 ? 10 : 20`.
 */

import {
  create,
  compileDependencies,
  parseDependencies,
  addDependencies,
  subtractDependencies,
  multiplyDependencies,
  divideDependencies,
  powDependencies,
  modDependencies,
  unaryMinusDependencies,
  unaryPlusDependencies,
  sinDependencies,
  cosDependencies,
  tanDependencies,
  asinDependencies,
  acosDependencies,
  atanDependencies,
  atan2Dependencies,
  sinhDependencies,
  coshDependencies,
  tanhDependencies,
  sqrtDependencies,
  cbrtDependencies,
  expDependencies,
  logDependencies,
  log10Dependencies,
  log2Dependencies,
  absDependencies,
  signDependencies,
  minDependencies,
  maxDependencies,
  hypotDependencies,
  floorDependencies,
  ceilDependencies,
  roundDependencies,
  fixDependencies,
  smallerDependencies,
  largerDependencies,
  smallerEqDependencies,
  largerEqDependencies,
  equalDependencies,
  unequalDependencies,
  andDependencies,
  orDependencies,
  notDependencies,
  xorDependencies,
  piDependencies,
  eDependencies,
  tauDependencies,
} from 'mathjs/number';
import { radToDeg } from './angles';

// Seulement les fonctions utiles : le paquet complet pèse ~400 ko.
const math = create({
  compileDependencies,
  parseDependencies,
  addDependencies,
  subtractDependencies,
  multiplyDependencies,
  divideDependencies,
  powDependencies,
  modDependencies,
  unaryMinusDependencies,
  unaryPlusDependencies,
  sinDependencies,
  cosDependencies,
  tanDependencies,
  asinDependencies,
  acosDependencies,
  atanDependencies,
  atan2Dependencies,
  sinhDependencies,
  coshDependencies,
  tanhDependencies,
  sqrtDependencies,
  cbrtDependencies,
  expDependencies,
  logDependencies,
  log10Dependencies,
  log2Dependencies,
  absDependencies,
  signDependencies,
  minDependencies,
  maxDependencies,
  hypotDependencies,
  floorDependencies,
  ceilDependencies,
  roundDependencies,
  fixDependencies,
  smallerDependencies,
  largerDependencies,
  smallerEqDependencies,
  largerEqDependencies,
  equalDependencies,
  unequalDependencies,
  andDependencies,
  orDependencies,
  notDependencies,
  xorDependencies,
  piDependencies,
  eDependencies,
  tauDependencies,
});

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

/** Fonctions trigonométriques en degrés (prioritaires sur celles de math.js en mode degrés). */
const DEG_FUNCS: Record<string, (...a: number[]) => number> = {
  sin: (x) => Math.sin(x * D2R),
  cos: (x) => Math.cos(x * D2R),
  tan: (x) => Math.tan(x * D2R),
  asin: (x) => Math.asin(x) * R2D,
  acos: (x) => Math.acos(x) * R2D,
  atan: (x) => Math.atan(x) * R2D,
  atan2: (y, x) => Math.atan2(y, x) * R2D,
};

export type CompiledExpr = { ok: true; fn: (thetaRad: number) => number } | { ok: false; error: string };

const cache = new Map<string, CompiledExpr>();

/** Traduit les messages de math.js les plus courants. */
function frenchError(msg: string): string {
  let m = /Undefined symbol (\S+)/.exec(msg);
  if (m) return `Nom inconnu : « ${m[1]} » (la variable s'écrit theta, θ, t ou x).`;
  m = /Undefined function (\S+)/.exec(msg);
  if (m) return `Fonction inconnue : « ${m[1]} ».`;
  if (/Parenthesis \) expected/.test(msg)) return 'Parenthèse fermante manquante.';
  if (/Unexpected end of expression/.test(msg)) return 'Expression incomplète.';
  if (/Value expected/.test(msg)) return 'Valeur attendue (opérateur en trop ?).';
  if (/Unexpected operator/.test(msg)) return 'Opérateur inattendu.';
  if (/matrix/i.test(msg)) return 'Les tableaux et matrices ne sont pas acceptés.';
  return `Expression illisible (${msg}).`;
}

/** Compile l'expression (mise en cache). `deg` : θ et la trigonométrie en degrés. */
export function compileExpr(text: string, deg: boolean): CompiledExpr {
  const key = `${deg ? 'd' : 'r'}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let out: CompiledExpr;
  const src = text.trim();
  if (src === '') {
    out = { ok: false, error: 'Expression vide.' };
  } else {
    try {
      const code = math.compile(src);
      const scope = new Map<string, unknown>(deg ? Object.entries(DEG_FUNCS) : []);
      const fn = (thetaRad: number): number => {
        const v = deg ? radToDeg(thetaRad) : thetaRad;
        scope.set('theta', v);
        scope.set('θ', v);
        scope.set('t', v);
        scope.set('x', v);
        try {
          const r = code.evaluate(scope);
          return typeof r === 'number' ? r : typeof r === 'boolean' ? Number(r) : NaN;
        } catch {
          return NaN;
        }
      };
      // Une première évaluation révèle les noms inconnus.
      try {
        scope.set('theta', 0);
        scope.set('θ', 0);
        scope.set('t', 0);
        scope.set('x', 0);
        const r = code.evaluate(scope);
        if (typeof r !== 'number' && typeof r !== 'boolean') throw new Error('Le résultat n’est pas un nombre.');
        out = { ok: true, fn };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        out = { ok: false, error: msg.startsWith('Le résultat') ? msg : frenchError(msg) };
      }
    } catch (e) {
      out = { ok: false, error: frenchError(e instanceof Error ? e.message : String(e)) };
    }
  }
  if (cache.size > 500) cache.clear();
  cache.set(key, out);
  return out;
}

/** Valeur de l'expression en θ (rad) ; NaN si l'expression est invalide ou non définie. */
export function exprAt(text: string, deg: boolean, thetaRad: number): number {
  const c = compileExpr(text, deg);
  if (!c.ok) return NaN;
  const v = c.fn(thetaRad);
  return Number.isFinite(v) ? v : NaN;
}

/**
 * Vérifie que l'expression est lisible, définie et finie sur [ta, tb] (rad),
 * en l'évaluant tous les 0,1° au moins (et aux deux bornes).
 */
export function checkExpr(text: string, deg: boolean, ta: number, tb: number): { ok: true } | { ok: false; error: string } {
  const c = compileExpr(text, deg);
  if (!c.ok) return c;
  const n = Math.max(10, Math.ceil(radToDeg(tb - ta) * 10));
  for (let k = 0; k <= n; k++) {
    const t = ta + ((tb - ta) * k) / n;
    if (!Number.isFinite(c.fn(t))) {
      const d = radToDeg(t);
      return { ok: false, error: `s n’est pas définie (ou infinie) à θ = ${String(Number(d.toFixed(2))).replace('.', ',')}°.` };
    }
  }
  return { ok: true };
}
