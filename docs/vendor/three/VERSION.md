# three.js copié dans CAO (même copie que Learn I/O)

- Version : **0.187.0** (licence MIT, voir LICENSE), paquet npm `three@0.187.0`.
- Intégrité du paquet vérifiée contre le registre npm : sha512-Qiu7R+Cmh8CstZsY1uJOSWnVlfo7ZtNLV7mF8Jltk3LB3AtDu9cRZlcnRKkAk8Y4z6KKw35z7Y7Urd7jWY8etA==
- Fichiers repris tels quels : `build/three.core.js`, `build/three.module.js`, et dans `examples/jsm/` : `loaders/GLTFLoader.js`, `controls/OrbitControls.js`, `controls/TransformControls.js`, `utils/BufferGeometryUtils.js`, `utils/SkeletonUtils.js`.
- Seule modification : dans les cinq fichiers `addons/`, la ligne `} from 'three';` devient `} from '../../three.module.js';`, pour que le site charge tout depuis ses propres fichiers (la règle CSP interdit internet).
- Pour mettre à jour : refaire ces étapes avec la nouvelle version, et vérifier l'empreinte sha512 donnée par `npm view three@<version> dist.integrity`.

Empreintes sha256 des fichiers copiés :

```
613e370f76638fdef83926642bf256dc9615684922de1ce1f63a8583e5d78578  three.core.js
104f56145899722094556490d787aae0617cc2fc3382f31df02d724ea1aee341  three.module.js
ab8eee754d1c92e54353ef104827d63eb716ca5ebe33797702091b48fa847c39  addons/controls/OrbitControls.js
10f6d3e4c108dff62110f61a76749f9a1826c9781df9c3eb4ca0b5d9d2f5c4a8  addons/controls/TransformControls.js
eedeafc3e90a360570045e72005333a2abde65f96bc332be1b05a19d0241460d  addons/loaders/GLTFLoader.js
dba1b5dccc418f494eae6f1e731ec82734b2eaf3321b1db04c4321b16c1ea549  addons/utils/BufferGeometryUtils.js
28017bf37d0ecb0c4be6048db759ff14df729a562464830b064d4cc239c5af17  addons/utils/SkeletonUtils.js
```
