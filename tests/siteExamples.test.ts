/**
 * Tout ce que le site propose de lui-même (exemples, lois standards) doit passer tous les contrôles,
 * avec chaque suiveur : angle de pression ≤ 30°, loi complète, ni saut ni angle vif, profil possible
 * (pas de rebroussement, rien de rogné), D0 proposé au-dessus du minimum.
 */
import { describe, expect, it } from 'vitest';
import { radToDeg, degToRad } from '../src/core/angles';
import { ALL_EXAMPLES, type SiteExample } from '../src/core/examples';
import { LAW_KINDS } from '../src/core/laws';
import { emptySketch, insertEdge, type Edge } from '../src/core/sketch';
import { Store } from '../src/ui/store';

const FOLLOWERS = ['knife', 'roller', 'flat'] as const;

/** Came complète avec une loi standard : montée 10 mm sur 120°, repos, descente sur 120°, repos. */
function standardLaw(law: (typeof LAW_KINDS)[number]): SiteExample {
  return {
    id: law,
    label: law,
    D0: 100, // D0 de départ du site
    sketch: () => {
      let sk = emptySketch(true);
      const steps: [number, number, number, number, Edge][] = [
        [0, 0, 120, 10, { kind: 'law', law }],
        [120, 10, 180, 10, { kind: 'dwell' }],
        [180, 10, 300, 0, { kind: 'law', law }],
        [300, 0, 360, 0, { kind: 'dwell' }],
      ];
      for (const [a, sa, b, sb, e] of steps) sk = insertEdge(sk, degToRad(a), sa, degToRad(b), sb, e)!.sketch;
      return sk;
    },
  };
}

const cases = [...ALL_EXAMPLES, ...LAW_KINDS.map(standardLaw)].flatMap((ex) => FOLLOWERS.map((f) => [ex.id, f, ex] as const));

describe('exemples et lois standards du site : aucun problème', () => {
  it.each(cases)('%s, suiveur %s', (_id, follower, ex) => {
    const st = new Store();
    st.set({ sketch: ex.sketch(), D0: ex.D0, follower });
    const law = st.lawAnalysis();
    const cam = st.camAnalysis();
    const geo = st.camGeometry();
    expect(law.complete).toBe(true);
    expect(law.jumps).toEqual([]);
    expect(law.corners).toEqual([]);
    expect(radToDeg(cam.maxAlpha)).toBeLessThanOrEqual(30);
    expect(cam.alphaZones).toEqual([]);
    expect(cam.r0.min).toBeLessThanOrEqual(ex.D0 / 2);
    expect(cam.conflict).toBeNull();
    expect(geo.valid).toBe(true);
    expect(geo.lost).toEqual([]);
    expect(cam.cuspZones).toEqual([]);
  });
});
