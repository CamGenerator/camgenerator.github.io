# Cam Generator

Générateur de cames circulaires dans le navigateur : on dessine la loi de déplacement s(θ) du suiveur, la came se construit en direct, on vérifie l'angle de pression, on la regarde tourner et on l'exporte (DXF, SVG, CSV, STEP, STL, 3MF).

Gratuit, sans compte : tous les calculs se font dans le navigateur, rien n'est envoyé à un serveur.

## Contenu
- `src/core/` : les calculs (fonctions pures, testées).
- `src/ui/` : l'interface (DOM, Canvas 2D, WebGL).
- `tests/` : les tests (Vitest).
- `CLAUDE.md` : le cahier des charges et les décisions techniques.
- `docs/CONTEXTE.md` : l'historique de l'idée et les décisions prises.
- `docs/maquettes/` : les maquettes des écrans.
- `docs/exemple-came/` : la loi de référence des tests et un exemple de points pour Fusion 360.

## Lancer le site sur son ordinateur
1. Installer **Node.js** (version LTS, sur nodejs.org).
2. Sous Windows : double-cliquer sur **`Lancer le site.bat`**. Une fenêtre noire s'ouvre et le site s'affiche dans le navigateur (http://localhost:5173). Laisser la fenêtre ouverte pendant l'utilisation ; la fermer arrête le site.
3. Sinon, dans un terminal : `npm install`, puis `npm run dev`.

Autres commandes : `npm test` (tests), `npm run build` (version à mettre en ligne, dans `dist/`).

## Garder son travail
Le travail est gardé automatiquement dans le navigateur (chaque navigateur garde le sien ; il est perdu si on efface les données du navigateur). Pour garder une loi à part : **Exporter CSV** dans l'onglet « Points imposés », puis **Importer CSV** pour la reprendre.

## Licence
Code sous licence **MIT** (fichier `LICENSE`) : chacun peut l'utiliser, le modifier et le redistribuer, à condition de garder la mention de la licence.
