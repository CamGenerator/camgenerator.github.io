/** Lien de dons : caché sans adresse, affiché avec une adresse https. */
import { describe, expect, it } from 'vitest';
import { DONATE_QUIET_MS, donateLink, shouldAskDonate } from '../src/ui/donate';

describe('lien de dons', () => {
  it('rien sans adresse (ou adresse non https)', () => {
    expect(donateLink('')).toBe('');
    expect(donateLink('   ')).toBe('');
    expect(donateLink('http://exemple.org')).toBe('');
    expect(donateLink('javascript:alert(1)')).toBe('');
  });
  it('un lien qui s’ouvre dans un nouvel onglet avec une adresse https', () => {
    const html = donateLink('https://exemple.org/page?a=1&b=2');
    expect(html).toContain('href="https://exemple.org/page?a=1&amp;b=2"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('Soutenir le projet');
  });
});

describe('carte « Soutenir le projet » après un téléchargement', () => {
  const now = 1_800_000_000_000;
  const url = 'https://exemple.org/dons';
  it('montrée à la première occasion', () => {
    expect(shouldAskDonate(now, false, null, url)).toBe(true);
  });
  it('une seule fois par visite', () => {
    expect(shouldAskDonate(now, true, null, url)).toBe(false);
  });
  it('pas pendant 180 jours après un clic sur « Soutenir », puis de nouveau', () => {
    expect(shouldAskDonate(now, false, now - 10 * 24 * 3600 * 1000, url)).toBe(false);
    expect(shouldAskDonate(now, false, now - DONATE_QUIET_MS, url)).toBe(true);
  });
  it('jamais sans adresse de dons', () => {
    expect(shouldAskDonate(now, false, null, '')).toBe(false);
  });
});
