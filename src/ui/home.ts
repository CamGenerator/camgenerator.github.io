/**
 * Accueil : titre, animation en boucle (loi qui se dessine, came qui se construit puis tourne avec un galet),
 * 3 gros boutons qui ouvrent le même éditeur sur des onglets différents.
 */

import type { Store } from './store';
import { mountHomeAnim } from './homeAnim';
import { FOOTER_HTML } from './topbar';
import { UNIT_ORDER, unitName } from './units';

export function mountHome(root: HTMLElement, store: Store): void {
  const cur = store.state.unit;
  document.title = 'Cam Generator — générateur de cames en ligne, gratuit (DXF, STEP, STL)';
  root.innerHTML = `
    <div class="home">
      <main class="home-main">
        <h1 class="home-title"><img class="home-logo" src="./logo-512.png" alt="" width="84" height="84" />Cam Generator</h1>
        <div class="home-figure"></div>
        <div class="home-unit">
          <span class="home-unit-lbl">Unité du projet</span>
          <span class="seg" role="group" aria-label="Unité du projet">${UNIT_ORDER.map(
            (u) => `<button data-home-unit="${u}" class="${u === cur ? 'on' : ''}">${unitName(u)}</button>`,
          ).join('')}</span>
          <span class="home-unit-hint">pour toutes les longueurs : saisie, affichage et fichiers. Modifiable ensuite en haut de chaque écran.</span>
        </div>
        <div class="home-buttons">
          <a class="home-btn" href="#/editeur/fonction">
            <span class="home-btn-title">Écrire une formule</span>
            <span class="home-btn-sub">Tapez s(θ) au clavier</span>
          </a>
          <a class="home-btn" href="#/editeur/dessin">
            <span class="home-btn-title">Dessiner la courbe</span>
            <span class="home-btn-sub">Splines, droites et arcs à la souris</span>
          </a>
          <a class="home-btn" href="#/editeur/points">
            <span class="home-btn-title">Saisir des points</span>
            <span class="home-btn-sub">Tableau à remplir ou fichier CSV</span>
          </a>
        </div>
      </main>
      ${FOOTER_HTML}
    </div>`;
  mountHomeAnim(root.querySelector<HTMLElement>('.home-figure')!);
  root.querySelectorAll<HTMLButtonElement>('[data-home-unit]').forEach((b) =>
    b.addEventListener('click', () => store.set({ unit: b.dataset.homeUnit as Store['state']['unit'] })),
  );
}
