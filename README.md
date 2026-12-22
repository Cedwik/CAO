# CAO

Dessin 3D à deux : vous à la souris ou au doigt, une IA par texte. Les deux modifient le même texte court.

- **Vous** : poser des formes, tracer un contour, glisser, extruder une face, percer, couper, évider, adoucir, répéter, souder, creuser, colorer, agrandir l'ensemble.
- **L'IA** : lit un guide d'environ 800 tokens (`docs/ia.txt`), puis ne renvoie que les lignes changées.
- **Exports** : STL et 3MF (impression 3D), GLB (Learn I/O, jeux), STEP (autres logiciels de CAO), JS (La ferme de Théo), PNG.

Tout se passe dans le navigateur : aucun compte, aucun serveur, aucune donnée envoyée.

## Mettre le site en ligne

Dans le dépôt : **Settings**, **Pages**, **Deploy from a branch**, branche `main`, dossier `/docs`, **Save**.

## Pour une IA qui travaille sur un ordinateur

`node outil/cao.mjs piece.txt piece.glb piece.png` fabrique les fichiers et répond en une ligne. Voir `AGENTS.md`. Pour la ferme : `node outil/cao.mjs piece.txt nain.js --hauteur 1.2`.

Une IA peut aussi donner un lien qui ouvre directement sa pièce : `https://cedwik.github.io/CAO/#t=` suivi du texte encodé pour une adresse.

## Animer et recolorer dans un jeu

Un personnage se découpe avec `group("bras_d",[...],pivot=(x,y,z))` (voir `docs/exemples/nain.txt`). Le GLB garde ces articulations. Le bouton JS aussi : `outil/charger-cao.js` (licence MIT) les rend utilisables dans three.js, et repeint une pièce par son nom.

## Essais

`node tests/tests.mjs`

## Licence

GPL-3.0-or-later, comme le moteur [Sculta](https://github.com/wrong-nebula/sculta). three.js est sous licence MIT. Les pièces que vous dessinez sont à vous.
