# Cam Generator — générateur de cames circulaires en ligne

Projet personnel. Appli web 100 % front-end : l'utilisateur dessine une loi de déplacement s(θ) avec des outils de type CAO, l'outil calcule la came, l'anime et l'exporte.

## Qui fait quoi
- **L'auteur ne code pas.** Claude Code écrit tout le code, installe les dépendances, lance les tests, corrige les erreurs et fait les commits. l'auteur teste dans le navigateur, valide et donne son avis.
- L'auteur est à l'aise en mécanique, CAO et maths. Lui parler en français, réponses courtes, action d'abord. Maths en LaTeX ou notation propre.
- Avant de coder, lire tout le dossier `docs/` (contexte, maquettes, exemple de came).

## Règles de travail
- Travailler en autonomie : enchaîner les sous-tâches d'une version sans demander à chaque fois. En cas de blocage, le signaler en une ligne et continuer sur ce qui est possible.
- Avancer **une version (V1, V2, …) à la fois**. À la fin de chaque version : tests verts, site lancé et vérifié, commit, puis un résumé de 5 lignes max pour l'auteur avec **comment tester** (quoi cliquer, quoi doit s'afficher). Attendre son feu vert avant la version suivante.
- Ne jamais demander à l'auteur d'écrire ou de modifier du code. S'il faut une action de sa part (installer un logiciel, créer un compte GitHub ou Vercel), donner les étapes clic par clic.
- Commit git à chaque étape qui marche. Messages en français.
- Code en TypeScript strict, commentaires en français, interface entièrement en français (les 3 boutons de l'accueil aussi, depuis le 16/12/2026). **À terme, le site sera traduit en plusieurs langues** (souhait de l'auteur) : écrire les textes de l'interface de façon simple et complète (phrases entières, pas de morceaux collés), pour pouvoir les sortir un jour dans des fichiers de traduction.
- Toute la logique mathématique dans `src/core/` (fonctions pures, sans DOM), couverte par des tests Vitest, dont le cas de test de référence en bas de ce fichier.
- Unités internes : **mm** et **radians**. Affichage en degrés.
- Garder ce fichier à jour : si une décision change, la noter ici.
- **Le site et son code seront publics : jamais le nom de l'auteur ni aucune donnée personnelle, nulle part dans le dépôt** (interface, exemples, code, commentaires, tests, documents, messages et auteur des commits). Anonymisé le 16/12/2026 : historique git repris à zéro, identité git du dépôt « Cam Generator », fichiers personnels (croquis, capture Fusion 360, tableur, message de départ) déplacés hors du dépôt, dans `../fichiers-perso/`.

## Fichiers de contexte (dossier `docs/`)
- `docs/CONTEXTE.md` : historique de l'idée, décisions prises et pourquoi.
- `docs/maquettes/*.html` et `docs/maquettes/captures/*.png` : maquettes validées des 5 écrans (accueil, éditeur de loi, came, animation + oscilloscope, export). L'accueil est validé tel quel ; le style des autres écrans est indicatif.
- `docs/maquettes/source-canvas/` : sources des maquettes (format canevas, pour info).
- Croquis de départ (structure du site, graphe de la loi de référence), capture Fusion 360 de la première came et tableur Excel : hors du dépôt, dans `../fichiers-perso/` (privé).
- `docs/exemple-came/` : loi de référence (`loi_reference.csv`), CSV de points pour Fusion 360.

## Style visuel : « Atelier CAO » (16/12/2026, remplace le style sobre ci-dessous)
- Assorti au logo, comme un logiciel de conception : fond d'application gris clair #E9EAEC, panneaux blancs à cadre gris #A9ADB4 et barre de titre grise, barre du haut claire en relief, boutons légèrement bombés (dégradé blanc → #E6E7EA), coins de 3 px, titres en Arial gras.
- **Rouge du logo #C4161C** : étape active, action principale (`.btn-p`, « Suivant »), onglet ouvert (trait en haut), liseré des boutons de l'accueil, carte recommandée de l'Export. **Bleu** : liens et sélection ; interrupteurs choisis = bouton enfoncé bleu clair #D6E4F7.
- Tout est dans le bloc « Style Atelier CAO » à la fin de `src/style.css` (variables `--app`, `--accent`, `--frame`…), qui surcharge l'ancien style.

### Ancien style (base, toujours en place sous la surcharge)
- Fond blanc #FFFFFF, encadrés gris clair #F8F9FA, texte #202122, texte secondaire #54595D, bordures #A2A9B1, liens bleus #3366CC sans soulignement (soulignés au survol), alertes rouges #D73333.
- Polices système, aucune police web : titres en Georgia / Times (serif), texte en Arial / Helvetica, valeurs en Menlo / Consolas.
- Titres de section soulignés d'un filet fin ; coins carrés ; pas de dégradé, d'ombre ni d'animation décorative.
- Outil en deux volets, comme un simulateur de cours : saisie à gauche, aperçu interactif à droite.
- Mention visible : gratuit, open source, sans compte, sans crédits, calculs dans le navigateur.

## Échelles et unités (de l'horlogerie à l'industrie)
L'outil doit marcher aussi bien pour une came de montre (≈ 1 mm, tolérances de quelques µm) que pour une came d'arbre à cames de moteur (≈ 40 mm) ou une grosse came industrielle (≈ 1 m).
- **Unité du projet** (µm, mm, cm, m, pouce) : **choisie au début, sur l'accueil**, modifiable dans la barre du haut de chaque écran ; elle sert à toutes les saisies, tous les affichages et tous les exports (plus de choix d'unité sur l'écran Export). Stockage interne en mm, nombres à virgule flottante 64 bits ; la conversion ne se fait qu'à la saisie, à l'affichage et à l'export.
- **Aucune constante absolue dans les calculs** : toutes les tolérances (fermeture du profil, rebroussement, accroche, précision des exports) sont relatives à la taille de la came (par exemple ε = 10⁻⁶ × rayon max).
- **Échantillonnage adaptatif** : plus de points là où la courbure est forte, avec une erreur de corde maximale relative à la taille (réglée par le niveau de qualité).
- **Grille et zoom adaptatifs** : graduations 1-2-5 × 10ⁿ choisies selon le zoom ; zoom de la vue de came de ×0,01 à ×1000.
- **Affichage** : nombre de décimales adapté à l'échelle (ex. 0,012 mm affiché « 12 µm ») ; masses et inerties avec unité automatique (mg, g, kg ; g·mm², kg·m²).
- **Exports** : DXF avec l'unité déclarée dans l'en-tête (`$INSUNITS`) ; STL sans unité, donc toujours en mm (dit sur sa carte) ; 3MF avec l'unité déclarée (`unit`) ; STEP en mm (unité déclarée) ; CSV avec l'unité dans le nom des colonnes.
- **Suiveur à galet** : r_g peut être plus petit que 0,1 mm (horlogerie) ; l'alerte ρ < r_g reste relative.

Cas de test d'échelle :
- **Came « cœur » de chronographe** (remise à zéro) : R0 = 1 mm, montée linéaire de 1,5 mm sur 180° puis descente linéaire symétrique. Doit s'afficher, se vérifier et s'exporter sans perte de précision.
- **Came de moteur** : R0 = 18 mm, levée 10 mm sur 120° (loi polynomiale 3-4-5), repos sur le reste.
- **Grosse came** : R0 = 400 mm, course 200 mm.

## Stack
- Vite + TypeScript
- Éditeur 2D : Canvas 2D natif (graphe et aperçu de came). Paper.js écarté en V2 : la géométrie des segments est dans `src/core/sketch.ts` (pur, testé), le dessin reste simple.
- 3D : WebGL écrit à la main (`src/ui/view3d.ts`) ; maillage, STL, 3MF et STEP écrits à la main (`src/core/solid.ts`, `src/core/step.ts`), aucune bibliothèque (voir « Décisions V6 »)
- Export DXF : écrit à la main (`src/core/exporters.ts`, DXF R12), aucune bibliothèque (voir « Décisions V5 »)
- Tests : Vitest
- Déploiement : Vercel ou GitHub Pages

## Modèle mathématique (référence)

Notations : θ ∈ [0, 2π[ angle de came, s(θ) déplacement du suiveur (mm), R0 rayon de base, ω vitesse de rotation (rad/s), r_g rayon du galet.

1. **Loi** : s(θ) doit être une **fonction** (une seule valeur par θ) et **périodique** : s(0) = s(2π). L'éditeur l'impose.
2. **Profil (courbe primitive, centre du galet ou pointe)**, suiveur placé à l'angle θ_f (par défaut 90°, en haut), sens σ = +1 (trigo) ou −1 (horaire) :
   - point de came d'angle polaire ψ = θ_f − σ·θ
   - r(θ) = R0 + s(θ)
   - x = r·cos ψ, y = r·sin ψ
3. **Suiveur à galet** : profil réel = courbe primitive décalée de r_g vers l'intérieur, le long de la normale unitaire n : P_réel = P − r_g·n (calculé en V3 comme une érosion par le disque du galet, voir « Décisions V3 »).
4. **Dérivées** (différences finies centrées, périodiques) : s'(θ), s''(θ), s'''(θ).
5. **Angle de pression** (suiveur radial) : tan α = s'(θ) / (R0 + s(θ)). Alerte si |α| > α_max (30° par défaut).
6. **R0 minimal** : plus petit R0 tel que max|α| ≤ α_max (recherche par dichotomie).
7. **Rayon de courbure** ρ de la courbe primitive : alerte si ρ < r_g sur une partie convexe (profil qui se recoupe).
8. **Cinématique** : v = ω·s'(θ), a = ω²·s''(θ), j = ω³·s'''(θ).

Échantillonnage : 720 points (pas de 0,5°) pour les calculs et les exports.

## Structure du site (d'après le croquis de l'auteur)
- **Accueil minimaliste** : le titre « Cam Generator », une image d'exemple d'une came en construction (graphe tracé en partie à gauche, came qui prend forme à droite, le reste en cercle de base pointillé) et 3 gros boutons : **Écrire une formule** (Tapez s(θ) au clavier), **Dessiner la courbe** (Splines, droites et arcs à la souris), **Saisir des points** (Tableau à remplir ou fichier CSV). Rien d'autre. (Boutons en anglais sur la maquette, passés en français le 16/12/2026 à la demande de l'auteur.)
- Ces 3 entrées ouvrent **le même éditeur**, en onglets. Dans tous les modes, l'écran montre côte à côte :
  - la saisie (champ d'expression, outils de dessin ou tableau de points) ;
  - le graphe s(θ) ;
  - l'aperçu de la came avec son suiveur, mis à jour en direct.
- Réglages toujours accessibles :
  - bouton **« Inverser le sens »** : change le sens de rotation de la came (σ = ±1) ; le profil est recalculé et l'aperçu se met à jour aussitôt ;
  - **orientation du suiveur** (fait en V3, écran « Came ») : au-dessus, en dessous, à gauche, à droite ou angle libre θ_f (90° par défaut).
- **La came se construit en direct** (fonctionnalité clé) :
  - à chaque segment, point ou morceau de fonction ajouté, l'aperçu de la came se met à jour aussitôt (calcul et dessin dans le même `requestAnimationFrame`, objectif < 16 ms ; pendant un glissement de poignée, mise à jour à chaque image) ;
  - la partie de θ pas encore définie est dessinée comme le cercle de base R0 en pointillés gris ; la partie définie est en trait plein ;
  - le nouvel arc apparaît avec un balayage rapide (≈ 300 ms, de θ début à θ fin, comme un radar) ;
  - chaque segment a la même couleur sur le graphe et sur la came ; survoler l'un met l'autre en évidence ;
  - **la souris pilote la came** : déplacer la souris sur le graphe à l'abscisse θ fait tourner la came à l'angle θ ; le suiveur se place à s(θ), un curseur vertical suit la souris sur le graphe et le point de contact est marqué sur la came. Quand la souris quitte le graphe, la came revient doucement à 0° (ou reste où elle est, option) ;
  - quand les 360° sont couverts et que le profil se ferme, la came se remplit (hachures) et le message « Came complète » apparaît.
- Panneau **Infos** en direct : angle de pression, largeur de suiveur plat nécessaire, alerte de frottement.
- Après la conception : exports, niveaux de qualité, propriétés de masse.

## Fonctionnalités par étape

### V1 — Graphique et saisie par points
- Repère θ (0 à 360°) / s (mm), grille, zoom, déplacement de la vue.
- Ajout, déplacement et suppression de points ; interpolation linéaire.
- Fermeture automatique : le dernier point est lié au premier.
- Import / export CSV (θ en °, s en mm).

### V2 — Outils de type CAO
- Outils : **ligne**, **arc de cercle**, **spline** (Bézier cubique ou Catmull-Rom), **palier** (s constant).
- Poignées de contrôle déplaçables, accroche (snap) à la grille et aux extrémités.
- Contrainte : aucun segment ne doit revenir en arrière en θ (s doit rester une fonction). Bloquer ou corriger le déplacement des poignées.
- Option continuité C0 / C1 entre segments.
- Annuler / rétablir.

### V2b — Autres modes de saisie (combinables par intervalles de θ)
- **Fonction** : l'utilisateur tape une expression de θ (en degrés ou en radians, au choix), par exemple `20*(1-cos(theta))`, lue avec math.js. Fonctions définies par morceaux possibles, chaque morceau sur son intervalle de θ. Vérifier que la fonction est définie et finie sur tout l'intervalle, et que le profil se ferme.
- **Lois standards** (bibliothèque) : uniforme, harmonique (cosinus), cycloïdale, polynomiale 3-4-5, polynomiale 4-5-6-7, palier. Paramètres : θ début, θ fin, s début, s fin. Ces lois permettent d'enchaîner les morceaux sans à-coups.
- **Points imposés** : tableau θ / s (saisie ou CSV). Interpolation au choix :
  - linéaire ;
  - spline cubique périodique (lisse, C2) ;
  - PCHIP (monotone, sans dépassement entre les points).
  La courbe passe exactement par les points imposés. Afficher les points sur le graphe et autoriser des discontinuités volontaires (deux valeurs au même θ = chute brutale, avec un avertissement).
- ~~Bonus — import d'un graphe photographié~~ : **retiré en V5b à la demande de l'auteur** (ne pas le redévelopper).
- Tous les modes produisent la même chose : une fonction s(θ) échantillonnée, que le reste de l'appli utilise.

### V3 — Calcul de la came et aperçu 2D
- Paramètres : type de suiveur (pointe / galet + r_g), sens de rotation, θ_f, épaisseur.
- **Diamètres** (saisis en diamètres dans l'interface, convertis en rayons pour les calculs) :
  - **diamètre de base D0** (R0 = D0 / 2) ;
  - **diamètre de l'axe intérieur Da** (alésage), avec option méplat ou clavette ;
  - **diamètre max Dmax** (encombrement à ne pas dépasser, facultatif).
- Dessinés sur l'aperçu : cercle de base (pointillés), alésage, et cercle Dmax en rouge fin s'il est renseigné.
- Contrôles :
  - diamètre extérieur réel = 2 · (R0 + s_max) (+ r_g pour un galet, côté profil réel) ; alerte si > Dmax, avec la zone qui dépasse en rouge ;
  - paroi minimale entre alésage et profil : (D0 − Da) / 2 ≥ paroi_min (réglable, valeur par défaut relative à la taille) ;
  - **conflit Dmax / angle de pression** : si R0_min (pour α ≤ α_max) + s_max > Dmax / 2, le dire clairement et proposer des solutions : réduire la course, étaler la montée sur plus de degrés, passer à un suiveur à galet ou oscillant, ou accepter un α plus grand.
- Bouton « R0 minimal » : respecte aussi Dmax et la paroi minimale.
- Aperçu 2D du profil, avec la courbe primitive en pointillés.
- Panneau de vérification : course max, max|α| avec les zones fautives en rouge, ρ min, bouton « R0 minimal ».
- **Suiveur plat** : le point de contact se décale de e(θ) = s'(θ) (en mm, avec θ en rad) par rapport à l'axe du suiveur. Largeur minimale du plateau = max s' − min s' + marge. Profil = enveloppe des droites du plateau ; alerte si R0 + s + s'' ≤ 0 (rebroussement).
- **Seuil de frottement** : angle de pression limite réglable (30° par défaut pour un suiveur en translation, 45° pour un suiveur oscillant). Option : coefficient de frottement f, guide de longueur L et porte-à-faux b ; alerte de coincement si tan α ≥ L / (2·f·b) (modèle simplifié, à valider).

### V4 — Animation + « oscilloscope »
- **Vue gauche** : la came tourne autour de son axe ; le suiveur (pointe ou galet) coulisse dans un guide vertical, toujours au contact du profil (position = R0 + s(θ)).
- **Vue droite (oscilloscope)** : tracé en temps réel de s en fonction de θ (ou du temps), avec un curseur vertical synchronisé à l'angle courant. La trace se dessine au fur et à mesure, comme un oscilloscope, et repart à zéro à chaque tour (option : persistance des tours précédents).
- Courbes superposables avec cases à cocher et une couleur par courbe : s, v, a, j.
- Commandes : lecture / pause, vitesse en tr/min, sens, curseur pour régler l'angle à la main, pas-à-pas.
- Affichage numérique en direct : θ, s, v, a, α.
- Mise en évidence des chocs : pics de a ou de j aux discontinuités de la loi.
- Animation en `requestAnimationFrame` (Canvas 2D), 60 i/s, indépendante du calcul.

### V5 — Exports
- DXF : profil de came (polyligne ou spline) + alésage, en mm.
- CSV X, Y, Z : en mm, et en cm pour le script ImportSplineCSV de Fusion 360.
- SVG.
- **Niveaux de qualité** : nombre de points (brouillon 360 / standard 720 / précis 3600) et, pour le DXF, polyligne ou spline.

### V5b — Propriétés de masse
- Entrées : épaisseur t, matériau (PLA, acier, aluminium… ou masse volumique ρ libre), alésage déduit.
- **Formes d'axe** (demandées par l'auteur) : point (pas de trou), rond, méplat, double méplat, clavette, polygone régulier (3 à 12 côtés).
- Sorties : aire A, masse m = ρ·t·A, centre de masse (x_G, y_G) et balourd m·e par rapport à l'axe, moment d'inertie I_z autour de l'axe de rotation.
- Calcul exact sur le polygone du profil (formules de Green / shoelace), alésage soustrait.
- Monétisation (publicité ou version payante) : à décider plus tard ; tout est gratuit dans les premières versions.

### V6 — 3D et STL
- Extrusion du profil (épaisseur) avec alésage, vue 3D orbitale (WebGL écrit à la main, Three.js écarté).
- Export STL et 3MF.
- **Export STEP** (demandé par l'auteur) : solide extrudé exact, profil en B-spline, avec alésage ; écrit à la main (opencascade.js écarté : plusieurs dizaines de Mo). Vérifier l'ouverture dans Fusion 360 et FreeCAD.
- Option came à rainure : le galet est guidé des deux côtés. **Faite en V6b** (voir « Décisions V6b »).

### V7 (bonus) — Machine à dessiner
- Simulation : roue qui roule sur une feuille, came entraînée par engrenages (rapport réglable), stylo au bout du suiveur. Aperçu du dessin obtenu. **Faite en V7** (voir « Décisions V7 »).

## Cas de test de référence
Loi lue sur le croquis de l'auteur (θ en °, s en mm) :
0:10, 5:10, 10:18.75, 20:36.25, 30:53.75, 40:71.25, 45:80, 50:60, 60–90:60, 100:49.5, 110:39.5, 120:32, 130:25, 140:20, 150:16, 160:13.5, 170:12, 180:10.5, 190:10.5, 200:14, 210:22, 220:31, 230:45, 240:57, 250:63.5, 260:65.5, 270:64, 280:58.5, 290:46, 300:30.5, 310:21, 320:12, 330–360:10.
Attendu avec R0 = 50 mm, suiveur à pointe : max|α| ≈ 56° ; R0 minimal pour α ≤ 30° ≈ 160 mm.

Précision (décembre 2026) : ces valeurs viennent du tableur de l'auteur, qui calcule s' par différences centrées **sur les points saisis** (55,56° à 10°, R0 min = 154,9 mm). Avec l'échantillonnage de l'appli (720 points, pas 0,5°), la descente 45° → 50° (−20 mm en 5°) donne **max|α| = 63,96° à 49,5°** et **R0 min = 334,95 mm**. L'appli affiche les deux ; les tests (`tests/reference.test.ts`) vérifient les deux.

## État d'avancement
- **V1 faite** : accueil (maquette), éditeur à onglets (seul « Points imposés » actif), graphe s(θ) interactif, tableau θ/s, import/export CSV (glisser-déposer accepté), came en direct (survol, balayage radar, hachures), inverser le sens, infos α max et R0 min (bouton « Appliquer »), sauvegarde automatique dans le navigateur (localStorage).
- **V2 faite** : onglet « Dessin » avec barre d'outils (Sélection V, Point P, Ligne L, Arc A, Spline S, Palier D), poignées (carrés rouges des splines, losange du milieu d'arc), accroche grille / extrémités (Alt : sans), C1 par nœud, annuler / rétablir (boutons, Ctrl+Z, Ctrl+Y), panneau « Segment sélectionné », liste des segments, couleur par segment partagée graphe / came, partie non définie en pointillés sur le cercle de base.
- **V2b faite** : onglets **Fonction** (expressions math.js par morceaux, degrés ou radians, vérification en direct, exemples), **Lois standards** (uniforme, harmonique, cycloïdale, 3-4-5, 4-5-6-7, palier ; θ/s début/fin ; s′ max et s″ max affichés ; exemple came de moteur), **Points imposés** (interpolation linéaire, spline cubique C2 périodique ou PCHIP ; sauts). (L'onglet Photo, bonus, a été retiré en V5b.) Tous les modes se combinent par intervalles de θ dans le même croquis. Sauts (chutes brutales) dessinés en rouge et signalés.
- **V3 faite** : écran **Came** (`#/came`, étape 2 de la barre du haut) en 3 colonnes comme la maquette : réglages (suiveur pointe / galet / plat, Ø galet, D0, épaisseur, sens, position du suiveur + θ_f libre, alésage Da lisse / méplat / clavette DIN 6885, paroi min, Dmax, α max, frottement f / L / b), profil réel (zoom molette ×0,01–×1000, glisser, double-clic pour recadrer, curseur d'angle, courbe primitive en pointillés pour le galet, zones α > limite en rouge, contact perdu en orange, cercle Dmax rouge fin, alésage), vérifications (course, D0, Ø extérieur, α max et zones, R0 minimal + contrainte qui l'impose + bouton, conflit Dmax avec solutions chiffrées, ρ mini bosses / creux, paroi, Dmax, coincement, angles vifs, rebroussement / galet trop gros). L'éditeur partage le même état (loi, réglages, annuler) : son aperçu montre le vrai suiveur, l'alésage et Dmax, et ses Infos utilisent les mêmes calculs.
- **V4 faite** : écran **Animation** (`#/animation`, aujourd'hui en bonus) comme la maquette : à gauche le mécanisme (came qui tourne, suiveur dans son guide, zoom) et les valeurs en direct θ, t, s, v, a, j, α (ou e pour un plat) ; à droite l'oscilloscope s, v, a, j (cases à cocher, une couleur et un trait par courbe, échelle propre à chaque courbe, amplitude dans la légende), trace remise à zéro à chaque tour ou tour précédent gardé en clair, abscisse θ ou temps, clic / glisser sur le tracé pour régler l'angle. Commandes : lecture / pause (espace), pas à pas 1° (flèches, Maj = 10°), curseur d'angle, tr/min, ralenti ×10 / ×100 / ×1000 (conseillé au-delà de 2 tours/s), sens. Chocs : triangles rouges sous le tracé, flèche « valeur infinie » sur la courbe concernée, liste chiffrée à la vitesse choisie, maxima |v|, |a|, |j|.
- **V5 faite** : écran **Export** (`#/export`, étape 4) comme la maquette : aperçu 2D exact du fichier (came au repos θ = 0, comme à l'écran) avec R0, épaisseur, alésage, suiveur ; réglages unité (µm, mm, cm, m, pouce), qualité (Brouillon 360 / Standard 720 / Précis 3600), tracé Segments ou Arcs tangents, éléments facultatifs (courbe primitive du galet, cercle de base, repères) ; écart estimé et encombrement ; téléchargements **DXF**, **CSV Fusion 360** (cm), **CSV de points** (unité dans les colonnes), **SVG** (taille réelle) ; STEP / STL / 3MF affichés grisés (V6). (Boutons Ouvrir / Enregistrer .json et lien de partage : faits en V5, retirés le 16/12/2026 à la demande de l'auteur.)
- **V5b faite** : écran Came, section **Axe de la came** avec 6 formes à icônes (point sans trou, rond, méplat, 2 méplats, clavette, polygone 3 à 12 côtés) ; section **Matière** (13 matières usuelles ou masse volumique libre) ; panneau **Masse et inertie** à droite : aire, volume, masse, centre de masse G (marqué ⊕ sur la came, il tourne avec elle), excentricité, balourd m·e, I_z autour de l'axe, I_G, et à la vitesse de l'animation la force de balourd m·e·ω² et l'énergie cinétique. Exports : polygone et double méplat aux cotes exactes, axe « point » = entité POINT (calque AXE). **Onglet Photo retiré** (demande de l'auteur). *Matière et Masse et inertie retirées le 16/12/2026 (voir plus bas).*
- **V6 faite** : écran Export, aperçu **3D** par défaut (came extrudée éclairée, alésage, arêtes, axe de rotation en rouge ; glisser pour tourner, molette pour zoomer, double-clic pour revenir) et bouton **Plan (DXF, SVG)** pour l'aperçu 2D de la V5 ; téléchargements **STEP** (solide exact en mm : profil en B-splines, alésage exact), **STL** (binaire, mm) et **3MF** (unité choisie) ; ces trois cartes sont grisées si l'alésage traverse le profil. Pas encore vérifié dans Fusion 360 ni FreeCAD (aucun des deux sur ce PC) : à faire par l'auteur.
- **V6b faite** : écran Came, case **« Came à rainure »** sous le galet (profondeur p, jeu j, Ø du plateau ; valeurs proposées si vides) ; la came devient un plateau rond avec une rainure à fond plat où roule le galet (dessin : plateau hachuré, fond de rainure gris, milieu de la rainure en pointillés), sur les écrans Came, Animation et dans l'aperçu de l'éditeur. Vérifications : largeur × profondeur, fond restant, paroi jusqu'au bord du plateau, paroi extérieure rognée dans les creux trop serrés, R0 minimal (courbure des creux aussi), Dmax appliqué au plateau, masse avec la rainure retirée. Exports : DXF / SVG (calques RAINURE et PLATEAU), STEP (plateau, rainure, noyau), STL, 3MF, CSV au choix paroi intérieure ou extérieure.
- **V7 faite** : écran **Machine** (`#/machine`, étape 5 de la barre du haut, lien depuis l'Export) : réglages roue (Ø D), dents Z1 côté roue et Z2 côté came, tours de came visés sur la feuille (tout est proposé si vide), feuille A5 / A4 / A3 / Lettre US en paysage ou portrait ; simulation vue de dessus (feuille, dessin du stylo, loi attendue en pointillés, machine : châssis, roues qui tournent, renvoi d'angle, came qui tourne, suiveur, stylo), lecture / pause (espace), recommencer, curseur d'avance, vitesse ; à droite échelles (L par tour, rapport, mm par degré, 1:1 en hauteur), tours sur la feuille, hauteur du tracé, écart à la loi (zones en orange), ressort ou rainure, angle de pression ; téléchargement du dessin en **SVG à la taille de la feuille**.
- **Toutes les versions prévues sont faites.** Prochaine étape au choix de l'auteur : **mise en ligne** (Vercel / GitHub Pages) ou une idée de « pour plus tard » (`docs/CONTEXTE.md`). Le STEP reste à ouvrir dans Fusion 360 par l'auteur.
- **Unité du projet faite (16/12/2026, demande de l'auteur)** : choix sur l'accueil (µm, mm, cm, m, pouce) et liste « Unité » dans la barre du haut ; toutes les saisies et tous les affichages (éditeur, graphe, tableau, lois, fonctions, CSV de loi, Came, Animation, oscilloscope, Machine, Export) dans cette unité ; Export sans choix d'unité (DXF, SVG, CSV de points, 3MF dans l'unité du projet ; STEP et STL en mm, CSV Fusion en cm). Voir « Décisions — unité du projet ».
- **Corrections du 16/12/2026 (demande de l'auteur)** : nom retiré de l'outil ; **exemple public** (`src/core/examples.ts`, bouton « Charger l'exemple » des onglets Dessin et Points) : levée 20 mm, montée / descente cycloïdales en points tous les 10°, spline C2, D0 = 60 mm, α max = 26,1° < 30° ; les exemples Fonction chargent aussi un D0 qui respecte 30° (cœur 50, morceaux 30, escargot 20). Écran Came : section **Type de came** (Ouverte / À rainure, toujours visible ; « À rainure » passe au galet, quitter le galet revient à une came ouverte) et section **Dimensions** (D0, épaisseur). Écran Export : bloc **Pièce 3D** (épaisseur, type de came, profondeur de rainure). **Axe plus petit que le profil** : rayon extérieur de l'axe < R0 + s_min (− j/2 avec une rainure à jeu) ; Da, cotes d'axe, D0 et jeu refusés au-delà (message avec la cote à respecter, Ø max affiché sous Da) ; si la loi descend trop, erreur dans l'éditeur et l'écran Came, 3D bloquée ; ligne rouge « limite de l'axe » sur le graphe s(θ) (s = rayon de l'axe − R0). Fonctions `innerRadius`, `axisFloor`, `maxBoreDiameter` (`cam.ts`), `Store.axisProblem`.
- **Finitions avant mise en ligne (16/12/2026, demande de l'auteur)** : (1) **tolérance de paroi** relative à la taille (`wallTolerance` dans `cam.ts` : 10⁻⁵ × (moyeu + paroi + course)), la même pour l'alerte et pour R0 minimal ; l'exemple avec un alésage Ø40 n'affiche plus « Paroi 10,00 mm < 10,00 mm » (spline à −35 nm), et une vraie alerte dit ce qui manque (« il manque 0,5 mm », `lackText`) ; (2) plus de promesse « suiveur oscillant : prochaine version » dans les solutions de conflit ; (3) **téléphone** : bandeau « À ouvrir sur un ordinateur » (`src/ui/mobileNotice.ts`, écran tactile < 760 px, hors de #app, fermé par « Continuer quand même », retenu par la clé `cam-generator.mobile-ok`) et barre du haut sur deux lignes sous 760 px (la page ne déborde plus). Mise en ligne pas faite (l'auteur la garde pour plus tard).
- **Tout visible sans défiler (16/12/2026, demande de l'auteur)** : sur ordinateur (fenêtre ≥ 1151 px de large et ≥ 560 px de haut), chaque écran tient dans la fenêtre (`.ed` en `100dvh`) : la page ne défile plus ; seules les colonnes de réglages défilent si besoin, graphe, came et aperçus prennent la hauteur restante. Accueil compacté (dessin plus petit sur un écran bas) ; le pied de page « Gratuit · open source… » est sur l'accueil, masqué sur les écrans de travail. Export : réglages et boutons de téléchargement en deux colonnes, cartes plus compactes. Fenêtre plus étroite ou plus basse : la page défile comme avant. Vérifié de 1280 × 600 à 1920 × 950.
- **Parcours en 3 étapes + bonus (16/12/2026, demande de l'auteur : 5 étapes reliées « faisaient peur », on croyait devoir aller jusqu'à Machine)** : barre du haut = **1 Loi s(θ) · 2 Came · 3 Export**, trois rectangles arrondis côte à côte sans trait entre eux (celui de l'écran ouvert plein, en bleu ; survol en bleu clair), puis à part, après un trait vertical, l'onglet « **Plus** » : petit menu (Animation, Machine à dessiner, avec une ligne d'explication chacun) ouvert au survol de la souris, au clic ou au clavier, en CSS seul (`:hover` / `:focus-within`) ; « Plus » est en bleu sur ces deux écrans. `topbarHtml(page)` avec `Page = 'loi' | 'came' | 'export' | 'animation' | 'machine'` ; la note « V7 · machine » est retirée. Came : « Suivant : exporter » + lien « Plus : voir la came tourner » ; Export : ligne « Plus : » (animation, machine) ; Animation garde « Suivant : exporter ».
- **Bug corrigé (16/12/2026)** : un vide de longueur (presque) nulle entre deux s différents (ex. « Vide 170° → 170° ») n'était pas traité comme un saut : pente « infinie », plateau de suiveur plat conseillé de 429 mm et came minuscule à l'écran. Les dérivées sont maintenant non définies au bord d'un vide de moins de 3 pas d'échantillonnage (`narrowGapBorders` dans `analysis.ts`), comme à un saut.
- **Ouvrir / Enregistrer / lien de partage retirés (16/12/2026, demande de l'auteur)** : plus de boutons « Ouvrir » et « Enregistrer » (.json) dans la barre du haut, plus de « Copier le lien de partage » sur l'écran Export, plus d'ouverture d'un lien `?projet=`. Le travail reste gardé automatiquement dans le navigateur (localStorage) ; une loi se garde à part avec Exporter / Importer CSV (onglet Points imposés). `Store.serialize` sert à la sauvegarde du navigateur ; `Store.loadProject` est gardé et testé, sans bouton.
- **Écran Came : « Plus de réglages » (16/12/2026, demande de l'auteur)** : Encombrement (paroi minimale, Dmax) et Limites (α max, frottement) sont rangés dans un bouton repliable « Plus de réglages », fermé par défaut ; ouvert d'office si l'un de ces réglages n'est plus à sa valeur de départ ; son état est gardé quand l'écran se reconstruit (variable `moreOpen` de `camPage.ts`).
- **Matière et masse retirées (16/12/2026, demande de l'auteur : « on s'en fout »)** : plus de choix de matière, plus de panneau « Masse et inertie », plus de repère ⊕ du centre de masse sur la came ni dans la légende. Champs `material` / `densityCustom` retirés de l'état (ignorés dans une ancienne sauvegarde). `src/core/mass.ts` est gardé et testé : il n'est plus appelé par l'interface (à rebrancher si un jour on veut la masse, par exemple en option payante).
- **Écran Loi : bouton « Suivant : régler la came → »** (16/12/2026, demande de l'auteur) en bas du panneau Came, même style que l'écran Came (`.cp-next`), avec le lien « Plus : voir la came tourner ›'.
- **Bulles d'aide « ? » (16/12/2026, demande de l'auteur)** : `src/ui/help.ts`, dans l'esprit des infobulles de Fusion 360 (titre, phrase simple, dessin d'exemple SVG 240 × 140 dessiné en code). 15 sujets : type de came, suiveur, D0, épaisseur, sens, position θ_f, axe, cote sur plat, clavette, paroi, Dmax, angle de pression, frottement, course, déplacement dans le graphe. Ouverture au survol (250 ms), au focus ou au toucher ; Échap ferme. `installHelp()` une fois dans main.ts ; `helpBtn(id)` place un « ? ». L'auteur voulait des photos prises avec Cowork : impossible depuis Claude Code, et des photos du web poseraient un problème de droits ; dessins vectoriels à la place.
- **Écran Loi allégé (16/12/2026, demande de l'auteur)** : Infos = course, angle de pression max et seulement les problèmes (sinon « La loi est complète, sans problème ») ; rayon max, R0 minimal + Appliquer et note « 720 points » retirés (ils restent sur l'écran Came). Case « La came revient à 0° » retirée : la came revient toujours à 0° (champ `returnToZero` supprimé). Aide de navigation du graphe rangée dans un « ? ».
- **Exemples du site sans aucun problème (16/12/2026, demande de l'auteur)** : tous les exemples sont dans `src/core/examples.ts` (`ALL_EXAMPLES` : démo, came de moteur, 3 exemples Fonction) et `tests/siteExamples.test.ts` vérifie, pour chacun et pour chaque loi standard (montée 120°, repos, descente, repos, D0 100), avec les 3 suiveurs : loi complète, ni saut ni angle vif, α ≤ 30°, R0 minimal ≤ D0/2, pas de conflit, profil sans rebroussement ni zone rognée. Tout nouvel exemple doit y être ajouté. L'exemple « came en escargot » (chute brutale) est remplacé par « montée et descente harmoniques ». Bug corrigé : de faux « angles vifs » apparaissaient sur les expressions (pente calculée par différences finies) ; `corners()` a maintenant un plancher de tolérance relatif à la taille de la loi (1e-6 × `sketchScale`). Schéma « ? » Épaisseur : pièce pleine en perspective (came de moteur, flanc ombré, trou) avec la cote de l'épaisseur.
- **Graphe de la loi : bandes jaunes « α > 30° » (16/12/2026, demande de l'auteur)** : les zones où l'angle de pression dépasse la limite (`camAnalysis().alphaZones`) sont des bandes verticales jaunes sur toute la hauteur du graphe (répétées à chaque tour), avec le libellé si la bande est assez large ; la courbe garde sa couleur (l'auteur ne voulait pas de courbe rouge). Sur la came, ces zones restent en rouge. Infos de l'écran Loi : plus de « sans problème » quand α dépasse.
- **Aide de l'outil dans un « ? » (16/12/2026, demande de l'auteur)** : la ligne « Glisser un nœud… » sous le graphe est rangée dans « Utiliser l'outil ? » de la barre du bas ; le contenu suit l'outil choisi (attributs `data-help-title` / `data-help-lines`, lignes séparées par « | », lus par `help.ts`).
- **Oscilloscope (16/12/2026, demande de l'auteur)** : en arrivant sur l'écran Animation, seul s est coché ; vitesse, accélération et à-coup sont décochés à chaque arrivée (le reste des réglages est gardé).
- **Licence et dons (16/12/2026, choix de l'auteur)** : code **open source sous licence MIT** (`LICENSE`, titulaire « Cam Generator », sans nom de personne ; `package.json` `license: MIT`) ; pied de page « open source (licence MIT) ». **Dons** : lien « ♥ Soutenir le projet » dans `src/ui/donate.ts` (`DONATE_URL` = https://ko-fi.com/camgenerator, page Ko-fi reliée à Stripe, depuis le 16/12/2026 ; vide = lien caché ; seulement une adresse https) ; affiché dans le pied de page de l'accueil et dans la ligne « Plus : » de l'écran Export. Il suffira d'y mettre l'adresse de la page de dons (Ko-fi, Liberapay… avec un pseudo : PayPal montre le vrai nom). Mentions légales : à ajouter à la mise en ligne (hébergeur).
- **Carte « Soutenir le projet » après un téléchargement (16/12/2026, demande de l'auteur)** : `askDonateAfterDownload()` (`donate.ts`), appelée par `downloadText` (tous les téléchargements). Petite carte en bas à gauche (loin des boutons de téléchargement), 1 s après, glisse depuis le bord, cœur qui bat 2 fois ; ne bloque rien ; fermée par la croix ou seule après 15 s (pas pendant le survol). Règles (`shouldAskDonate`, testée) : une fois par visite (`sessionStorage` `cam-generator.donate-shown`), plus rien pendant 180 jours après un clic sur « Soutenir » (`localStorage` `cam-generator.donate-clicked`), jamais sans adresse de dons ; pas d'animation si le système demande moins d'animations.
- **Logo (16/12/2026, choix de l'auteur)** : vraie pièce 3D rendue comme dans un logiciel de CAO (ombré + arêtes noires, ombre au sol) : came rouge d'arbre à cames (enveloppe du cercle de base R 17 et du nez r 5,5 à 41 du centre, épaisseur 13) extrudée avec chanfreins et trou d'axe, suiveur à plateau noir avec sa tige ; vue rx = 0,30, ry = 0,58 ; **version A (choisie)** : derrière la came, panneau 3D de papier quadrillé vu de trois quarts avec la loi de mouvement de cette came en rouge (axes s et θ 0–360°), sur `logo-512.png` (accueil, 84 px), `apple-touch-icon.png` et `logo-carre-1024.png` ; l'icône d'onglet et le logo de la barre du haut gardent la came seule (graphique illisible en petit). Fichiers dans `public/` : `favicon-32.png`, `favicon-64.png` (onglet, et logo de la barre du haut à 28 px), `apple-touch-icon.png` (180, fond blanc), `logo-512.png` (accueil, à côté du titre), `logo-carre-1024.png` (fond blanc, photo de profil Ko-fi). Source : `docs/logo/rendu-logo.html` + `serveur-rendu.cjs` (three.js r128 par CDN, seulement pour fabriquer les images, pas dans le site). Prochaine étape : style du site.
- **Style « Atelier CAO » (16/12/2026, choix de l'auteur parmi 3 propositions)** : voir « Style visuel ». Écrans vérifiés : accueil, Loi, Came, Export, Machine.
- **Animation de l'accueil (16/12/2026, choix de l'auteur parmi 3 pistes ; vidéo déconseillée : lourde, floue, à refaire à chaque changement, non traduisible)** : `src/ui/homeAnim.ts` remplace l'ancien dessin (`accueil-came.svg`, supprimé). Boucle SVG de 8 s : la loi de démonstration (`demoLaw` : montée cycloïdale 0–120°, repos, descente 170–300°) se dessine sur un graphe quadrillé pendant que la came se construit (secteur balayé), puis la came tourne un tour et pousse un **suiveur à galet** (hauteur exacte du galet posé sur le profil tourné, `rollerHeight`) dans son guide ; curseur bleu sur la loi ; fondu en fin de boucle. Image fixe si le système demande moins d'animations ; s'arrête quand on quitte l'accueil. Testé (`tests/homeAnim.test.ts`).
- **Bug corrigé (16/12/2026) : aperçu « Plan (DXF, SVG) » vide** sur l'Export. Le canvas du plan, caché au départ (vue 3D par défaut), gardait sa taille de 1 × 1 px : `HiDpiCanvas` ne surveillait que le parent, qui ne change pas de taille au changement de vue. Il surveille maintenant aussi le canvas, et `setMode('2d')` le remesure.
- **Export : cases du plan sous l'aperçu (16/12/2026, demande de l'auteur)** : « Ajouter au plan : » Courbe primitive (galet), Cercle de base, Repères (axe et 0°) sont dans une barre sous l'aperçu (`data-ref="planExtras"`), visible seulement en vue Plan ; retirées du bloc d'options.
- **Export : bouton rouge selon la vue (17/12/2026, demande de l'auteur)** : le seul bouton « Télécharger » rouge (`btn-p`, carte `primary`) suit la vue de l'aperçu : STEP en vue 3D (DXF si la pièce 3D est impossible), DXF en vue Plan (`markPrimary`, appelé à la fin de `renderTexts`).
- **Orientation de l'axe (17/12/2026, demande de l'auteur)** : champ « Orientation de l'axe » (°, 0° = vers le suiveur, sens trigo) pour méplat, 2 méplats, clavette, polygone (`boreAngle` en rad dans l'état et `CAM_KEYS`, `Bore.angle`, appliqué dans `boreShape` : dessin, exports, 3D suivent). **Paroi réelle** : pour ces formes, la paroi est mesurée sur le vrai profil (`boreClearance` : plus petite distance entre l'alésage orienté et le profil réel, négative s'il sort) ; `withRealWall` (`cam.ts`, appelé par `Store.camAnalysis`) garde la plus grande valeur entre ce calcul et le pire cas radial, et cherche par dichotomie le R0 minimal de paroi (géométrie à 360 points). Tourner une clavette vers une bosse épaissit la paroi et baisse D0 minimal. Le refus d'un axe trop grand (`axisProblem`, Ø max sous Da, ligne « limite de l'axe ») reste au pire cas radial. **Correction** : le rayon extérieur d'une clavette compte les coins du fond de rainure, √((R + t2)² + (b/2)²), et plus seulement R + t2.
- **Mise en ligne préparée (17/12/2026, choix de l'auteur : GitHub Pages)** : `.github/workflows/deploy.yml` (à chaque envoi sur `main` : `npm ci`, tests, build, publication de `dist` sur GitHub Pages) ; chemins d'images relatifs (`./logo-512.png`…) pour marcher à la racine comme dans un sous-dossier. Le compte GitHub de l'auteur doit avoir un nom d'utilisateur neutre (ex. `camgenerator`) : c'est lui qui apparaît dans l'adresse. **Mentions légales** : page `#/mentions-legales` (`src/ui/legal.ts`), lien dans le pied de page de l'accueil ; éditeur particulier non professionnel anonyme (LCEN art. 6-III-2), hébergeur GitHub, Inc., pas de cookie ni de mesure d'audience, travail gardé dans le navigateur, licence MIT, calculs sans garantie. À changer si l'hébergeur change.
- Code : `src/core/` (calculs purs, testés), `src/ui/` (DOM + Canvas + WebGL), `tests/` (Vitest, 275 tests).

### Décisions V2 (modèle de croquis, `src/core/sketch.ts`)
- La loi est une liste de **nœuds** triés par θ ; le segment i va du nœud i au nœud i+1, le dernier segment (« fermeture ») va du dernier nœud au premier + 360°. Types : `line`, `arc`, `spline`, `dwell` (palier), `gap` (non défini, s = NaN).
- **Fermeture automatique** (option, cochée par défaut) : un segment de fermeture vide se comporte comme une ligne pointillée (comportement V1).
- **Arc** : arc de cercle dans l'espace normalisé (k·θ, s), k en mm/rad figé à la création d'après le zoom (l'arc paraît rond à l'écran à ce moment). Flèche bornée pour que l'arc reste une fonction (pas de tangente verticale, marge 1°).
- **Spline** : Bézier cubique, poignées relatives à leur nœud. Elle reste une fonction de θ si a = dt₁ ≥ 0, c = −dt₂ ≥ 0 et L − a − c ≥ −√(ac) ; chaque poignée est donc bornée (au plus 4L/3) et le glissement est bloqué à la limite.
- **C1** : marqueur par nœud (losange sur le graphe). La poignée de spline voisine pivote autour du nœud en gardant sa longueur ; impossible entre deux segments sans spline (signalé).
- **Annuler / rétablir** : instantanés immuables du croquis (200 étapes), une étape par geste (un glissement complet = une étape). Les réglages (D0, sens) n'en font pas partie.
- Sauvegarde locale sous `cam-generator.v2` ; un travail V1 (`cam-generator.v1`) est repris automatiquement en polyligne.
- Export CSV : les nœuds si la loi n'est faite que de lignes, sinon la loi échantillonnée tous les 0,5°.
- Commandes : `npm run dev` (site sur http://localhost:5173), `npm test`, `npm run build`. **Pour l'auteur : double-clic sur `Lancer le site.bat`** (ouvre le site dans son navigateur ; si le site tourne déjà sur le port 5173, il l'ouvre simplement). Vite 8 refuse un second serveur de développement pour le même projet (verrou `vite:command-lock`).

### Décisions V2b
- **Un seul modèle** : chaque mode ajoute des segments typés au croquis de la V2. Nouveaux types : `law` (loi standard ; `u0`, `u1` = partie de la loi gardée après une découpe, pour qu'ajouter un point ne la déforme pas), `smooth` (interpolation `cubic` ou `pchip`, pentes aux nœuds recalculées à chaque correction), `expr` (morceau de fonction). Uniforme = `line`, palier = `dwell`.
- **Fonctions** : math.js, version « nombres », seulement les fonctions utiles (bundle ≈ 315 ko au lieu de 500). Variable `theta` (ou θ, t, x). En **degrés**, θ est en degrés et sin/cos/tan (et leurs inverses) aussi, comme une calculatrice en mode DEG. Vérification : définie et finie tous les 0,1° sur l'intervalle. Un morceau **impose** ses valeurs à ses deux nœuds ; déplacer un nœud change l'intervalle.
- **Lois standards** : s = sa + (sb − sa)·f(u), vitesse nulle aux deux bouts ; les extrémités sont souples (elles suivent les valeurs des nœuds).
- **Interpolation** : cubique d'Hermite sur chaque intervalle. Spline C2 : système tridiagonal (périodique par Sherman–Morrison si la boucle fait 360° sans saut, sinon extrémités naturelles). PCHIP : Fritsch–Carlson (comme Matlab / SciPy). Les pentes sont calculées sur chaque chaîne de segments lissés consécutifs de même méthode.
- **Sauts** : un nœud peut avoir deux valeurs, `s` (juste avant θ) et `s2` (juste après). Créés par : deux lignes au même θ dans un CSV (la première avant, la dernière après), un θ tapé déjà présent dans le tableau, le champ « s juste après » d'un nœud, une ligne 360° ≠ s(0°) dans un CSV (saut à 0°, « profil non fermé »), ou une valeur demandée différente de celle imposée par une fonction ou un palier voisin. Dérivées et angle de pression ignorés à ± 2 échantillons d'un saut ; le profil de came a une marche radiale exacte. Chute = choc (avertissement), montée = impossible (le suiveur bute).
- Le panneau de saisie défile dans sa colonne (il n'allonge plus la page).

### Décisions V3 (`src/core/cam.ts`, `src/core/camGeometry.ts`)
- **Convention : R0 = D0 / 2 est le rayon de base de la came réelle usinée** (convention Norton), pour les 3 suiveurs. Rayon extérieur réel = R0 + s_max, rayon mini = R0 + s_min, quel que soit le suiveur (le « + r_g » de la spec n'existe donc pas).
- **Pointe** : r = R0 + s ; profil réel = courbe primitive.
- **Galet** : centre du galet sur r = R0 + r_g + s ; tan α = s′ / (R0 + r_g + s). Profil réel = **érosion** de la courbe primitive par le disque r_g (pas un simple décalage le long de la normale, qui se recoupe) : pour chaque direction, distance minimale à l'union des « capsules » (corde de la primitive ⊕ disque). Contact perdu si le disque ne touche plus le profil (rayon de courbure de la primitive < r_g sur une bosse, ou creux trop étroit). Ø galet par défaut = D0 / 5.
- **Plat** (plateau ⊥ à l'axe du suiveur) : h = R0 + s, α = 0, contact décalé de e = −σ·s′ sur le plateau, ρ = R0 + s + s″ ; profil = enveloppe des droites (intersection des demi-plans, R(φ) = min h / cos(φ − ψ)). Rebroussement si R0 + s + s″ ≤ 0. Largeur de plateau conseillée = 2·max|e| × 1,1 (plateau centré).
- **Courbure** : ρ polaire = (r² + r′²)^{3/2} / (r² + 2r′² − r·r″) ; galet : ρ réel = ρ primitive − r_g.
- **Angles vifs** (nœud où la pente change d'un coup, `corners()` dans `sketch.ts`) : exclus des calculs de courbure (s″ n'y a pas de sens) et signalés à part ; une arête saillante ne peut pas être suivie exactement par un galet ou un plat, aucun R0 ne le corrige.
- **R0 minimal** = max de : angle de pression (dichotomie, pointe / galet ; 0 pour un plat), paroi (rayon extérieur de l'alésage + paroi min − s_min), courbure (galet : dichotomie jusqu'à ρ ≥ r_g ; plat : −min(s + s″)), R0 + s > 0. La contrainte qui l'impose est affichée. **R0 max** = Dmax / 2 − s_max. **Conflit** si min > max ; solutions chiffrées : course réduite (dichotomie sur un facteur d'échelle de la loi), α obtenu avec le R0 max, R0 min en suiveur plat, étaler la montée, galet, oscillant (version future).
- **Alésage** : Da, forme lisse / méplat (cote sur plat 0,9·Da par défaut) / clavette (largeur b et profondeur t2 côté moyeu d'après **DIN 6885** pour 6 < Da ≤ 130 ; hors table b = Da/3, t2 = Da/6 en dessous, b = 0,25·Da, t2 = 0,057·Da au-dessus). Méplat et clavette orientés vers le repère 0° (direction ψ = θ_f à θ = 0), plus l'orientation choisie (17/12/2026). Paroi min par défaut = 0,25·Da.
- **Coincement** (modèle simplifié) : pointe / galet si tan|α| ≥ L / (2·f·b) ; plat si |e| ≥ L / (2·f). Actif seulement si f, L (et b sauf plat) sont renseignés.
- Échantillonnage 720 points ; géométrie du galet et du plat en quelques ms (aperçu en direct pendant les glissements).
- Valeurs vides = automatiques (Ø galet, cote sur plat, clavette, paroi min) ; stockées `null`. Nouveaux réglages sauvegardés sous la même clé `cam-generator.v2` (`CAM_KEYS` dans `src/ui/store.ts`).
- Routage : `#/` accueil, `#/editeur/<onglet>`, `#/came`, `#/animation`, `#/export` (V5) ; un seul `Store` partagé (`src/main.ts`), l'historique annuler / rétablir est dans le store.

### Décisions V4 (`src/core/kinematics.ts`, `src/ui/animPage.ts`, `src/ui/scopeView.ts`)
- ω = 2π·N/60 ; v = ω·s′, a = ω²·s″, j = ω³·s‴ (mm/s, mm/s², mm/s³), à partir des dérivées sur 720 points ; valeurs au niveau du bruit des différences finies (< 10⁻¹⁰ × taille / hᵏ) mises à 0. θ augmente toujours avec le temps ; le sens σ ne change que le dessin de la came.
- **Chocs** (`lawShocks`) : saut de s (`jump`, vitesse infinie ; chute = le suiveur frappe la came, montée = impossible), angle vif = saut de s′ (`velocity`, accélération infinie), saut de s″ à un nœud (`accel`, à-coup infini ; s″ de chaque côté par différences finies extrapolées, seuil 10⁻³ × course en mm/rad²). Autour d'un choc, la grandeur infinie vaut NaN (affichée « ∞ (choc) »), et ce qui en dépend aussi. Une loi harmonique accolée à un palier donne deux sauts de s″ ; cycloïdale, 3-4-5 et 4-5-6-7 aucun.
- Affichage : unité selon le maximum sur un tour (µm, mm, m ; notation scientifique au-delà de 10⁵ m/s…), signe explicite (`formatRate`). Oscilloscope : s sur sa plage (axe de gauche), v, a, j symétriques autour d'une ligne zéro au milieu, chacune à sa propre échelle. Couleurs : s #14866D plein, v #AC6600 tirets, a #3D6FD9 pointillés, j #C2459F tiret-point.
- L'animation démarre seule (sauf si le système demande moins d'animations) ; pas de saut d'image au retour d'onglet (dt ≤ 0,1 s). Réglages sauvegardés (`ANIM_KEYS` : `rpm`, `slowdown`, `scope`) ; l'angle et la lecture ne le sont pas.

### Décisions V5 (`src/core/arcs.ts`, `src/core/exporters.ts`, `src/ui/exportPage.ts`, `src/ui/project.ts`)
- **DXF écrit à la main, format R12 (AC1009)**, le plus largement relu (Fusion 360, FreeCAD, LibreCAD, Inkscape, découpe laser). L'installation d'une bibliothèque DXF a été refusée par le garde-fou des permissions : pas de dépendance ajoutée. Contenu : en-tête (`$INSUNITS` : µm 13, mm 4, cm 5, m 6, pouce 1 ; `$EXTMIN/$EXTMAX`), calques, `POLYLINE` fermées avec bombés (code 42 = tan(angle/4), arcs exacts), `CIRCLE`, `LINE` ; fins de ligne CRLF, nombres sans exposant (≈ 9 chiffres significatifs).
- **« Spline » du DXF remplacée par « Arcs tangents »** : la SPLINE n'existe pas en R12. Le profil est approché par des **biarcs** (arcs de cercle tangents entre eux, continuité G1) : ajustement récursif, chaque point du profil à moins de la tolérance (qualité × rayon max : 10⁻⁴, 2·10⁻⁵, 2·10⁻⁶) ; coupure aux angles vifs (virage > 8° et > 2,5 × celui des voisins), qui restent vifs. Les vraies splines passent par le CSV Fusion 360 (ImportSplineCSV). Si l'auteur veut un DXF avec SPLINE, il faudra accepter une bibliothèque (ex. `@tarikjabiri/dxf`).
- Calques : `PROFIL` (noir), `ALESAGE` (rouge ; cercle exact, ou arc + segments pour méplat / clavette aux cotes exactes), et en option `PRIMITIVE` (galet), `CERCLE_BASE`, `REPERES` (croix d'axe + trait vers le repère 0°). Profil parcouru dans le sens trigo.
- **Ce qui est exporté = ce qui est affiché** : came à θ = 0, suiveur à θ_f, repère 0° (méplat, clavette) vers le suiveur. Coordonnées centrées sur l'axe de rotation, y vers le haut (le SVG inverse y et met des drapeaux de balayage en conséquence ; vérifié dans le navigateur avec `getPointAtLength`).
- Qualité = nombre de points de `camGeometry` (360 / 720 / 3600, plus les nœuds ; le galet ajoute des points là où l'érosion en a besoin). **Échantillonnage adaptatif pas encore fait** : l'écart affiché est l'écart de corde estimé (L² / 8ρ, segments) ou la tolérance des arcs.
- **CSV** : points X, Y, Z fermés (premier point répété), en-tête `x_mm,y_mm,z_mm` (unité choisie), virgule séparatrice, point décimal. **Fusion 360** : cm, sans en-tête, `x,y,z` avec z = 0, au moins 4 décimales, comme `docs/exemple-came/came_fusion_cm.csv`.
- **SVG** : taille physique (`width`/`height` en mm, cm ou in ; µm et m convertis en mm), un groupe par calque, trait ≈ 0,2 % de la taille.
- **Projet** (plus de fichier ni de lien depuis le 16/12/2026) : la sauvegarde du navigateur garde les clés `SAVED_KEYS` (dont `unit`, l'unité du projet, et `EXPORT_KEYS` : `exportQuality`, `exportMode`, `exportExtras` ; l'ancienne `exportUnit` est ignorée). `loadProject` relit ce format (`{format: 'cam-generator', version: 1, …}` accepté) : ce qui manque reprend sa valeur par défaut.

### Décisions V5b (`src/core/bore.ts`, `src/core/mass.ts`)
- **Formes d'axe** (`BoreKind`) : `point` (pas de trou ; défaut pour une nouvelle came ; un ancien « lisse » sans diamètre devient « point »), `round`, `flat` (cote sur plat mesurée du plat au côté opposé, 0,9·D par défaut), `dflat` (distance entre les deux plats, 0,8·D par défaut), `key` (DIN 6885), `polygon` (`boreSides` 3 à 12, 6 par défaut ; **Da = cote sur plats = Ø du cercle inscrit**, Ø sur angles = Da / cos(π/n) affiché). Plats, clavette et un côté du polygone tournés vers le repère 0°. Choisir une forme à trou sans diamètre propose Da = D0 / 5 ; vider Da revient à « point ». Contours exacts (segments + arcs) dans `boreShape`, utilisés pour le dessin, les exports et la masse ; paroi mini calculée avec le rayon extérieur (sommets du polygone, fond de clavette).
- **Masse** : intégrales de Green A, S_x, S_y, J = ∬(x² + y²) dA, exactes sur segments et arcs (segment circulaire : aire r²(2φ − sin 2φ)/2, centre à 4r sin³φ / 3(2φ − sin 2φ), moment polaire r⁴φ/2 − r⁴ sin 2φ (2 + cos 2φ)/12). Came = profil réel (polygone de `camGeometry`, 720 points, écart relatif ≈ 10⁻⁵) − alésage exact. m = ρ·t·A, G = S / A dans le repère de la came au repos (axe de rotation à l'origine, y vers le haut), balourd m·e, I_z = ρ·t·J, I_G = I_z − m·e². Pièce pleine (remplissage 100 % pour l'impression 3D).
- **Matières** (kg/m³) : PLA 1240, PETG 1270, ABS 1050, PA6 1140, POM 1410, MDF 750, aluminium 2700, acier 7850, inox 7930, fonte 7200, laiton 8500, bronze 8800, titane 4430 ; ou « Autre » (ρ libre). PLA par défaut. Clés sauvegardées : `boreSides`, `material`, `densityCustom` (dans `CAM_KEYS`).
- **Unités automatiques** (`formatAuto`) : la plus grande unité où la valeur vaut au moins 1, 3 chiffres significatifs, notation scientifique hors de [10⁻³, 10⁶[ : masse mg / g / kg / t, aire mm² / cm² / m², volume mm³ / cm³ / dm³ / m³, inertie g·mm² / kg·mm² / kg·cm² / kg·m², balourd g·mm / kg·mm / kg·m, force mN / N / kN, énergie µJ … MJ.
- À la vitesse de l'écran Animation (`rpm`) : force de balourd m·e·ω² et énergie cinétique ½·I_z·ω².
- **Onglet Photo supprimé** (`photoView.ts`, `digitize.ts` et leurs tests) à la demande de l'auteur ; il reste dans l'historique git (V2b) si besoin.

### Décisions V6 (`src/core/solid.ts`, `src/core/step.ts`, `src/ui/view3d.ts`)
- **Aucune bibliothèque** : Three.js et opencascade.js écartés (poids, et l'installation de dépendances a été refusée en V5). Vue 3D en WebGL brut, fichiers 3D écrits à la main ; le site passe de 392 à 417 ko.
- **Ce qui est exporté** : la came au repos (θ = 0), comme l'aperçu 2D et le DXF ; base sur z = 0, dessus sur z = épaisseur, axe de rotation = axe z. Profil réel de `camGeometry` à la qualité choisie (360 / 720 / 3600 points).
- **Maillage** (vue 3D, STL, 3MF) : dessus et dessous triangulés par « couture polaire » entre le contour extérieur et l'alésage (ou en éventail depuis l'axe sans trou, le profil étant étoilé autour de l'axe) ; parois en quadrilatères. Contrôle dans les tests : étanche (chaque arête orientée une fois dans chaque sens), aucun triangle retourné, volume = aire × t à 10⁻⁹ près, pour les 3 suiveurs et les 6 formes d'axe. Alésage maillé avec `boreOutline` (au moins 96 points sur un cercle).
- **STL** binaire, toujours en mm (le format n'a pas d'unité). **3MF** = archive ZIP « stockée » (sans compression, CRC-32) avec `[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model` ; unité déclarée = unité d'export choisie (micron, millimeter, centimeter, meter, inch). Vérifié : Windows ouvre l'archive.
- **STEP AP214** (`AUTOMOTIVE_DESIGN`), mm, B-rep exact (`MANIFOLD_SOLID_BREP`) :
  - profil coupé aux angles vifs (`sharpVertices`, comme les arcs tangents) et en 4 morceaux s'il est lisse partout ; chaque morceau = **B-spline cubique** qui interpole un point sur k du profil, tangentes imposées aux bouts (tangentes de Bessel aux coupures lisses, tangente d'extrémité aux angles vifs), k le plus grand qui garde tous les points à moins de la tolérance de la qualité (10⁻⁴ / 2·10⁻⁵ / 2·10⁻⁶ × rayon max) ; une marche radiale (saut de la loi) = segment droit ;
  - faces latérales : `SURFACE_OF_LINEAR_EXTRUSION` (B-splines), `PLANE` (segments), `CYLINDRICAL_SURFACE` (arcs de l'alésage ; un cercle complet = 2 demi-cercles) ; dessus et dessous plans ;
  - contrôles des tests : références valides, chaque arête dans 2 faces en sens opposés, boucles fermées, Euler–Poincaré, sommets sur leurs courbes, écart ≤ tolérance. Ordre de grandeur : came de référence en qualité Standard = 15 B-splines, 439 points de contrôle, écart 0,8 µm, 99 ko.
- **Garde-fou** : STEP, STL et 3MF grisés (avec un message) si l'alésage traverse le profil, si le profil n'est pas valable ou si l'épaisseur est nulle.
- **Came à rainure** : faite en V6b (voir ci-dessous).

### Décisions V6b — came à rainure (`src/core/cam.ts`, `src/core/camGeometry.ts`)
- **Seulement avec un galet** (case cochée et suiveur « Galet ») ; sinon la came reste ouverte (suiveur rappelé par un ressort). Clés sauvegardées : `groove`, `grooveDepth`, `grooveOuterD`, `grooveClearance` (dans `CAM_KEYS`).
- **Parois** à r_w = r_g + j/2 de la courbe primitive, qui est le **milieu de la rainure** (largeur 2·r_w = Ø galet + jeu j, 0 par défaut). Paroi intérieure = profil réel (érosion, comme en V3) ; paroi extérieure = **dilatation** de la primitive par le même disque, calculée direction par direction (dernier point du rayon dans la zone balayée ; la zone dilatée d'une région étoilée reste étoilée). Avec un jeu, la paroi intérieure est à R0 + s − j/2 (R0 reste le rayon de base du milieu de rainure moins r_g).
- **Plateau** rond : Ø choisi, ou proposé = 2·(R0 + r_g + s_max + r_w) + 2·(2·r_w) (couronne d'une largeur de rainure autour de la paroi extérieure). **Profondeur** p proposée = 0,6 × épaisseur (fond restant 40 %) ; erreur si p ≥ épaisseur.
- **Contrôles** : creux de la primitive plus serrés que r_w → la paroi extérieure se recoupe (zones « paroi extérieure rognée », le galet n'y touche plus cette paroi) ; le R0 minimal de courbure tient compte des bosses **et** des creux. R0 max : plateau choisi → la paroi extérieure doit y tenir (R0 ≤ Ø/2 − s_max − r_g − r_w) ; plateau proposé → Dmax/2 − s_max − r_g − 3·r_w. Encombrement et Dmax = Ø du plateau.
- **Masse** : (plateau − alésage) × t − (paroi extérieure − profil) × p, intégrales de Green exactes.
- **3D** : 4 niveaux (dessous z = 0, fond de rainure z = t − p, dessus de la couronne et du noyau z = t) ; STEP : parois en B-splines (`SURFACE_OF_LINEAR_EXTRUSION`), plateau et alésage en cylindres, 4 faces planes. Le module STEP décrit maintenant le solide comme une liste de parois (z0 → z1, matière à gauche) et de faces planes bordées par le haut ou le bas de ces parois.
- **Exports 2D** : calques `RAINURE` (paroi extérieure, même tracé segments / arcs tangents que le profil) et `PLATEAU` (cercle). Les CSV ne contiennent qu'une courbe : choix « Paroi des CSV » intérieure / extérieure sur l'écran Export (non sauvegardé), suffixe `_paroi-int` / `_paroi-ext` dans le nom du fichier.

### Décisions V7 — machine à dessiner (`src/core/drawingMachine.ts`, `src/ui/machinePage.ts`, `src/ui/machineView.ts`)
- **Modèle** : vue de dessus, came à plat, suiveur perpendiculaire à l'avance et parallèle à la feuille, renvoi d'angle (engrenages coniques) entre l'axe des roues et celui de la came. Un tour de roue = Z1/Z2 tour de came ; avance par tour de came **L = π·D·Z2/Z1** ; le stylo trace x = x0 + L·θ/2π, y = y0 + s_réel(θ) (1:1 en hauteur). La came tourne dans le sens σ choisi ; le schéma de la machine est indicatif, seules la came et la feuille sont à l'échelle exacte.
- **s_réel = position effective du suiveur, lue sur le profil réel usiné** (pas sur la loi), 720 points par tour (`followerTravel`) : pointe = rayon du profil le long de l'axe du suiveur ; galet = centre du disque appuyé sur le profil (sortie la plus lointaine de la zone balayée, `rayReach` dans `camGeometry.ts`) ; plat = fonction d'appui max(q·u). Sans rainure, un ressort plaque le suiveur (position basse). **Came à rainure** : le galet n'est poussé que par la paroi qui le touche et reste où il est entre les deux (jeu mécanique, régime établi au 2e tour) : le jeu j apparaît (± j/2), et dans un creux trop serré la paroi extérieure ne le ramène pas au fond. Écart à la loi signalé au-delà de 10⁻⁴ × rayon max ; pas d'écart compté à ± 1 échantillon d'un saut (deux positions).
- **Valeurs proposées** : Ø roue = moitié du Ø extérieur de la came (plateau compris), 2 chiffres significatifs ; Z1, Z2 entre 12 et 60, rapport le plus proche de celui qui fait tenir N tours (2 par défaut) sur la longueur utile, le moins de dents à égalité ; si une seule denture est saisie, l'autre est calculée. **Feuille** : marges 5 % du petit côté, départ à la marge de gauche, tracé centré en hauteur ; erreur si la hauteur du tracé dépasse la hauteur utile.
- Clés sauvegardées `MACHINE_KEYS` : `machineWheelD`, `machineZ1`, `machineZ2`, `machineTurns` (null = proposé), `machinePaper`, `machineLandscape`. La vitesse d'animation (1 tour de came en 8 / 4 / 2 / 1 s) n'est pas sauvegardée.
- Précision : dans les lancers de rayons (érosion, dilatation, V7), la distance au rayon est calculée par produit vectoriel (et non |p|² − t², qui perdait ≈ 10⁻⁶ mm par compensation).

### Décisions — unité du projet (`src/ui/units.ts`, `setLengthUnit` dans `src/core/format.ts`)
- Clé `unit` sauvegardée (navigateur, projet, lien), `mm` par défaut ; l'ancienne `exportUnit` (export seulement) est ignorée à l'ouverture.
- Calculs et stockage en mm. `units.ts` : `toU` / `fromU` (mm ↔ unité), `showU` (valeur d'un champ, 10 chiffres significatifs), `lenShort`, `unitSymbol` (`in` pour le pouce). `setLengthUnit` fait afficher `formatLength` dans l'unité du projet (null = ancien comportement µm / mm, utilisé par les tests) ; `formatRate` donne des in/s en pouces, garde µm / mm / m sinon.
- **Changer d'unité reconstruit l'écran courant** (`main.ts`, après les autres abonnés) : chaque écran lit l'unité à sa création.
- Graphe, oscilloscope, barres d'échelle : pas « ronds » 1-2-5 dans l'unité du projet ; « R0 minimal » arrondi dans cette unité.
- **Morceaux « Fonction »** : l'expression donne s dans l'unité du projet au moment de la saisie ; le morceau garde `scale` (mm par unité, absent = mm), affiché « s en cm » dans la liste. Changer d'unité ne change pas la came. Les exemples restent en mm.
- **CSV de loi** : export `theta_deg,s_<unité>` ; à l'import, l'unité de l'en-tête (`s_cm`, `s (mm)`, `s [in]`…) est reconnue (`csvLengthUnit`), sinon c'est l'unité du projet.
- Fichiers : nom `came_D0-6cm.dxf` (D0 dans l'unité) ; STEP et STL toujours en mm (suffixe `_en-mm` si l'unité n'est pas le mm).
