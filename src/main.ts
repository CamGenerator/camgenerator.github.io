/**
 * Point d'entrée : routage par ancre (#/ accueil, #/editeur/<onglet> éditeur, #/came écran Came,
 * #/animation écran Animation, #/export écran Export, #/machine machine à dessiner).
 * Un seul état (store) pour tous les écrans : la loi, les réglages et l'historique
 * d'annulation sont gardés quand on passe d'un écran à l'autre.
 */

import './style.css';
import { AnimPage } from './ui/animPage';
import { ExportPage } from './ui/exportPage';
import { MachinePage } from './ui/machinePage';
import { CamPage } from './ui/camPage';
import { Editor, isTab, type TabId } from './ui/editor';
import { mountHome } from './ui/home';
import { mountLegal } from './ui/legal';
import { mountMobileNotice } from './ui/mobileNotice';
import { installHelp } from './ui/help';
import { Store } from './ui/store';
import { setUnit } from './ui/units';
import { isExportUnit } from './core/exporters';

const app = document.getElementById('app')!;
mountMobileNotice(app);
installHelp();
const store = new Store();
setUnit(store.state.unit);
let editor: Editor | null = null;
let camPage: CamPage | null = null;
let animPage: AnimPage | null = null;
let exportPage: ExportPage | null = null;
let machinePage: MachinePage | null = null;
let lastTab: TabId = 'dessin';

function clear(): void {
  editor?.dispose();
  editor = null;
  camPage?.dispose();
  camPage = null;
  animPage?.dispose();
  animPage = null;
  exportPage?.dispose();
  exportPage = null;
  machinePage?.dispose();
  machinePage = null;
  app.innerHTML = '';
}

function route(): void {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'editeur') {
    const tab: TabId = isTab(parts[1]) ? parts[1] : lastTab;
    lastTab = tab;
    if (!editor) {
      clear();
      store.set({ hoverTheta: null, camHoverTheta: null });
      editor = new Editor(app, store);
    }
    editor.setTab(tab);
    return;
  }
  if (parts[0] === 'came') {
    if (!camPage) {
      clear();
      camPage = new CamPage(app, store);
    }
    window.scrollTo(0, 0);
    return;
  }
  if (parts[0] === 'export') {
    if (!exportPage) {
      clear();
      exportPage = new ExportPage(app, store);
    }
    window.scrollTo(0, 0);
    return;
  }
  if (parts[0] === 'machine') {
    if (!machinePage) {
      clear();
      machinePage = new MachinePage(app, store);
    }
    window.scrollTo(0, 0);
    return;
  }
  if (parts[0] === 'animation') {
    if (!animPage) {
      clear();
      animPage = new AnimPage(app, store);
    }
    window.scrollTo(0, 0);
    return;
  }
  if (parts[0] === 'mentions-legales') {
    clear();
    mountLegal(app);
    return;
  }
  clear();
  mountHome(app, store);
}

// Unité du projet : chaque écran la lit à sa création, on reconstruit donc l'écran courant.
store.subscribe((st, changed) => {
  if (!changed.has('unit')) return;
  setUnit(st.unit);
  // Après les autres abonnés de ce changement (l'écran actuel ne doit pas être détruit pendant qu'on le prévient).
  queueMicrotask(() => {
    const y = window.scrollY;
    clear();
    route();
    window.scrollTo(0, y);
  });
});
// Choix de l'unité dans la barre du haut (tous les écrans).
document.addEventListener('change', (e) => {
  const t = e.target as HTMLSelectElement;
  if (t.dataset.unitSelect !== undefined && isExportUnit(t.value)) store.set({ unit: t.value });
});

window.addEventListener('hashchange', route);
route();
