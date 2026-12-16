/** Bulles d'aide : chaque sujet a un titre, un texte, et un dessin bien formé (sans NaN). */
import { describe, expect, it } from 'vitest';
import { HELP_IDS, helpBtn, helpHtml } from '../src/ui/help';

describe('bulles d’aide', () => {
  it.each(HELP_IDS)('%s', (id) => {
    const html = helpHtml(id);
    expect(html).toMatch(/<div class="help-title">[^<]+<\/div><p>[^<]{20,}<\/p>/);
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
    if (id !== 'graphControls') expect(html).toMatch(/<svg viewBox="0 0 240 140"[\s\S]*<\/svg>/);
    expect(helpBtn(id)).toContain(`data-help="${id}"`);
  });
});
