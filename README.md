# Mots en croix

Jeu de lettres en français contre l'ordinateur, gratuit et sans publicité.

**Jouer : https://marc-dvci.github.io/mots-en-croix/**

On pose des mots sur un plateau de 15 × 15 cases avec 7 lettres tirées du sac, comme dans des mots croisés, et on marque plus de points que l'ordinateur. Le jeu suit les règles du jeu classique en français :

- 102 lettres, dont 2 jokers, avec les valeurs et les quantités françaises (Z, Y, X, W et K valent 10 ; J et Q valent 8) ;
- cases lettre ×2, lettre ×3, mot ×2 et mot ×3 ;
- le premier mot passe par l'étoile du centre ; 50 points de bonus pour les 7 lettres posées d'un coup ;
- vous commencez et pouvez passer ou changer des lettres pour laisser l’ordinateur jouer en premier ;
- changement de lettres tant qu'il en reste au moins 7 dans le sac ;
- fin de partie quand le sac est vide et qu'un joueur a posé toutes ses lettres, ou quand les deux joueurs ont terminé. Quand le sac est vide, passer une fois permet ensuite de choisir « Terminer ».

L'ordinateur a cinq niveaux, de « Très facile » à « Champion ». Le bouton « Une idée ? » propose un mot, « Vérifier un mot » dit si un mot est accepté, et la partie est enregistrée dans le navigateur : on peut fermer la page et la reprendre plus tard. Le jeu marche à la souris, au clavier et au doigt, sur ordinateur, tablette et téléphone.

## Les mots

Le jeu accepte 407 128 mots de 2 à 15 lettres, pluriels et conjugaisons compris, issus de la [liste communautaire Thecoolsim/ODS9](https://github.com/Thecoolsim/ODS9/tree/cdb84ccf6952d8a2e240e6144895b1bca3c92380). Les accents ne comptent pas. Si un mot est refusé, vous pouvez le jouer quand même.

Les 81 mots de deux lettres et les 639 mots de trois lettres sont vérifiés séparément. Le lexique Grammalecte 7.7 fournit les fréquences et les lemmes qui servent à choisir les mots courants et à filtrer les propositions de l’ordinateur.

## Pour les développeurs

Le site est statique (HTML, CSS, JavaScript sans dépendance) : il suffit de servir le dossier, par exemple avec `python -m http.server`.

- `js/rules.js` : lettres, plateau, vérification et calcul des points
- `js/dawg.js`, `js/movegen.js` : dictionnaire compact et recherche de tous les coups possibles
- `js/ai.js` : les cinq niveaux de l'ordinateur
- `js/app.js` : la page

Tests du moteur : `node tests/engine.test.js` (règles, dictionnaire, parties simulées où chaque coup trouvé est revérifié).

Pour reconstruire les trois dictionnaires, télécharger le [lexique Grammalecte 7.7](https://grammalecte.net/download.php?prj=fr) et [words.js](https://raw.githubusercontent.com/Thecoolsim/ODS9/cdb84ccf6952d8a2e240e6144895b1bca3c92380/words.js). Le script vérifie la version du fichier et décompresse les mots sans exécuter le JavaScript.

```
python tools/extract_words.py lexique-grammalecte-fr-v7.7.txt _build words.js
python tools/build_dawg.py _build/mots.txt data/mots.bin
python tools/build_dawg.py _build/mots_ordi.txt data/mots-ordi.bin
python tools/build_dawg.py _build/mots_courants.txt data/mots-courants.bin
```

## Licences

Le code est sous licence MIT (fichier `LICENSE`). Le dépôt Thecoolsim/ODS9 fournit le fichier de mots et publie une [licence MIT](data/ODS9-LICENSE.txt) © 2026 Simon Adjatan. [Grammalecte](https://grammalecte.net/) est sous licence [MPL 2.0](https://www.mozilla.org/MPL/2.0/). Les lettres des tuiles utilisent la police Fira Sans, sous licence [SIL Open Font License 1.1](fonts/FiraSans-OFL.txt).
