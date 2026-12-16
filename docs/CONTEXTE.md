# Contexte du projet Cam Generator

Ce fichier résume comment l'idée est née et les décisions prises avec l'auteur (décembre 2026). Il complète `CLAUDE.md`, qui reste la spécification de référence.

## Origine
- L'auteur, passionné de conception 3D, a voulu modéliser dans Fusion 360 une came circulaire à partir d'un graphe dessiné à la main : déplacement du suiveur en mm en fonction de l'angle de la came, tous les 10°.
- Le graphe papier (gardé hors du dépôt) a été relevé point par point : c'est la **loi de référence** (`exemple-came/loi_reference.csv`).
- Calcul fait à la main : r = R0 + s(θ), x = r cos θ, y = r sin θ, avec R0 = 50 mm, puis import dans Fusion 360 par le script ImportSplineCSV (unités internes de l'API Fusion = cm). Résultat : une première came (capture gardée hors du dépôt).
- Constats pendant ce travail, qui ont donné les fonctionnalités de l'outil :
  - l'angle de pression monte à environ 56° avec R0 = 50 mm (trop : il faut environ R0 = 160 mm pour rester sous 30°) → vérification automatique et bouton « R0 minimal » ;
  - la loi a une chute brutale à 45° (80 → 60 mm) qu'une spline lisse → détection des discontinuités ;
  - la fin du profil (≈ 8 mm lus) ne rejoignait pas le début (10 mm) → fermeture du profil vérifiée ;
  - Fusion 360 n'a pas de liaison came ; il faut piloter pivot et glissière dans une étude de mouvement → l'animation dans l'outil a de la valeur.
- Un outil en ligne qui fait tout ça automatiquement n'a pas été trouvé (seulement des modèles de cames fixes sur MakerWorld).

## Objectifs
- Projet personnel à mettre sur le CV (stages en product design / mécanique). Doit être en ligne, gratuit, open source, propre.
- Public visé : makers, étudiants, horlogers, mécaniciens. De la came de montre (≈ 1 mm) à la grosse came industrielle (≈ 1 m).

## Décisions prises
- **Site web plutôt que MakerLab** (le générateur paramétrique de MakerWorld n'accepte que des curseurs, pas de dessin). Une publication MakerWorld pourra venir ensuite pour la machine à dessiner.
- **L'auteur ne code pas** : Claude Code fait tout ; l'auteur teste et valide.
- **Nom** : Cam Generator.
- **Accueil** : très peu de détails. Le titre, une image d'une came en construction, 3 gros boutons (From a mathematical expression / From a sketch / From some points). Maquette validée : `maquettes/1-accueil.html`.
- **Éditeur** : les 3 entrées ouvrent le même éditeur en onglets ; la came se construit en direct à côté du graphe ; la souris sur le graphe fait tourner la came ; bouton « Inverser le sens » ; orientation du suiveur plus tard.
- **Paramètres en diamètres** : diamètre de base, diamètre de l'axe intérieur (alésage), diamètre max à ne pas dépasser.
- **Exports** : DXF, STEP (demandé par l'auteur), STL, 3MF, SVG, CSV Fusion 360.
- **Style visuel** : sobre, à affiner plus tard. Essais écartés : style « appli moderne » (faisait « appli IA à crédits »), style rétro papier, style Wikipédia. Ne pas y passer de temps avant que les fonctions marchent.
- **Monétisation** : rien au début, tout gratuit. Idées de l'auteur à rediscuter plus tard : publicité avant téléchargement, infos avancées payantes (centre de masse, inerties). Conseil retenu : si un jour payant, seulement des fonctions vraiment avancées (STEP, cames multiples synchronisées, came à rainure).

## Idées pour plus tard
- Machine à dessiner : outil qui roule sur une feuille, entraîne la came par engrenages, un stylo au bout du suiveur redessine la loi. Prévoir une came à rainure (suiveur guidé des deux côtés).
- Plusieurs cames sur un même arbre avec diagramme des phases.
- Suiveur oscillant (levier), calcul du ressort de rappel, rétro-ingénierie d'une came depuis un DXF, import d'une photo de graphe.
- Kit de pièces via Maker's Supply sur MakerWorld.
- Site traduit en plusieurs langues (souhait de l'auteur, 16/12/2026) : choix de la langue, tous les textes de l'interface dans des fichiers de traduction.

## Vocabulaire
- **Came** : pièce en rotation dont le profil commande le mouvement.
- **Suiveur** (poussoir, palpeur ; galet s'il roule ; levier/culbuteur s'il pivote) : pièce qui suit le profil.
- **Loi de déplacement s(θ)** : position du suiveur en fonction de l'angle de la came.
- **Rayon / diamètre de base** : rayon de la came quand s = 0.
- **Angle de pression α** : angle entre la force de contact et la direction du mouvement du suiveur.
