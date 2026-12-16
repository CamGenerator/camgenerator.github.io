/** Lien de dons : caché sans adresse, affiché avec une adresse https. */
import { describe, expect, it } from 'vitest';
import { donateLink } from '../src/ui/donate';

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
