/**
 * Barre du haut commune aux écrans : marque, étapes (1 Loi, 2 Came, 3 Export) et onglet « Plus »
 * (Animation, Machine à dessiner).
 */

import { UNIT_ORDER, unit, unitName } from './units';
import { donateLink } from './donate';

/** Écran affiché : les 3 étapes du parcours, puis les 2 bonus. */
export type Page = 'loi' | 'came' | 'export' | 'animation' | 'machine';

/** Dernier onglet de l'éditeur visité (lien de l'étape 1). */
let lastEditorTab = 'dessin';

export function rememberEditorTab(tab: string): void {
  lastEditorTab = tab;
}

/**
 * Barre du haut. Les 3 étapes du parcours (1 Loi, 2 Came, 3 Export) sont numérotées, chacune dans un rectangle arrondi ;
 * Animation et Machine à dessiner sont à part, dans le petit menu de l'onglet « Plus » : il s'ouvre
 * au survol de la souris, ou au clic (écran tactile) et au clavier (Tab), sans script.
 */
export function topbarHtml(active: Page): string {
  const step = (n: number, page: Page, label: string, href: string) => {
    const inner = `<span class="step-num">${n}</span>${label}`;
    return page === active
      ? `<span class="step on" aria-current="page">${inner}</span>`
      : `<a class="step link" href="${href}">${inner}</a>`;
  };
  const item = (page: Page, label: string, sub: string, href: string, icon: string) => {
    const on = page === active;
    return `<a class="more-item${on ? ' on' : ''}" role="menuitem" href="${href}"${on ? ' aria-current="page"' : ''}>
        <svg viewBox="0 0 16 16" aria-hidden="true">${icon}</svg><span><strong>${label}</strong><small>${sub}</small></span></a>`;
  };
  const moreOn = active === 'animation' || active === 'machine';
  return `<header class="topbar">
    <a class="brand" href="#/"><img class="brand-logo" src="./favicon-64.png" alt="" width="28" height="28" />Cam Generator</a>
    <div class="nav-wrap">
      <nav class="steps" aria-label="Étapes">
        ${step(1, 'loi', 'Loi s(θ)', `#/editeur/${lastEditorTab}`)}
        ${step(2, 'came', 'Came', '#/came')}
        ${step(3, 'export', 'Export', '#/export')}
      </nav>
      <div class="more${moreOn ? ' on' : ''}">
        <button class="more-btn" type="button" aria-haspopup="menu">Plus<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg></button>
        <div class="more-menu" role="menu" aria-label="Plus">
          ${item('animation', 'Animation', 'La came tourne, le suiveur bouge', '#/animation', '<path class="fill" d="M5 3.5v9l7-4.5z"/>')}
          ${item('machine', 'Machine à dessiner', 'Un stylo redessine la loi sur une feuille', '#/machine', '<path d="M3 13l1-3.5 7-7 2.5 2.5-7 7zM10 4l2.5 2.5"/>')}
        </div>
      </div>
    </div>
    <span class="topbar-right">
      <label class="topbar-unit" title="Unité de toutes les longueurs : saisies, affichages et fichiers exportés">Unité
        <select data-unit-select>${UNIT_ORDER.map((u) => `<option value="${u}"${u === unit() ? ' selected' : ''}>${unitName(u)}</option>`).join('')}</select></label></span>
  </header>`;
}

export const FOOTER_HTML = `<footer class="ed-footer">Gratuit · open source (licence MIT) · sans compte · sans crédits · tous les calculs se font dans votre navigateur${
  donateLink() ? ` · ${donateLink()}` : ''
} · <a href="#/mentions-legales">Mentions légales</a></footer>`;
