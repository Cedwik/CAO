# CAO : consignes pour une IA

Fabriquer une pièce : lire `docs/ia.txt` (seul guide utile), écrire `piece.txt`, puis `node outil/cao.mjs piece.txt piece.png piece.glb`. Réponse : `OK` et les dimensions, ou l'erreur avec sa ligne. Regarder le PNG une fois, à la fin. Ne jamais lire un fichier STL, GLB ou STEP.

Modifier le site : `docs/texte.js` (retouche du texte), `docs/fabrique.js` (moteur), `docs/maillage.js` (points, arêtes, faces : l'opération `pull`, absente du moteur, est faite ici puis rendue par `load`), `peau/` (Rust : la peau fondue, compilée par `peau/compiler.sh` en `docs/peau.wasm`), `docs/peau.js` (lecture de `skin`), `docs/vue.js` (3D), `docs/app.js` (interface). Ne pas toucher `docs/vendor/`. Lancer `node tests/tests.mjs`, et changer `docs/version.json` à chaque version.
