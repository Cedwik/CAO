#!/usr/bin/env node
// Fabrique les fichiers 3D d'une pièce, sans navigateur : node outil/cao.mjs piece.txt [sortie.glb|stl|step|3mf|png ...]
import fs from 'node:fs';
import { loadSculta } from '../docs/vendor/sculta/edge.js';
import { fabriquer, exporter } from '../docs/fabrique.js';

const [entree, ...sorties] = process.argv.slice(2);
if (!entree) { console.error('Usage : node outil/cao.mjs piece.txt [sortie.glb|stl|step|3mf|png ...]'); process.exit(2); }
try {
  const moteur = await loadSculta(fs.readFileSync(new URL('../docs/vendor/sculta/sculta.wasm', import.meta.url)));
  const code = fs.readFileSync(entree, 'utf8');
  console.log(fabriquer(moteur, code).resume);
  for (const f of sorties) fs.writeFileSync(f, exporter(moteur, code, f.split('.').pop().toLowerCase()));
} catch (e) { console.error(e.message); process.exit(1); }
