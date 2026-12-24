#!/usr/bin/env node
// js = format de La ferme de Théo ; --hauteur = hauteur en mètres dans le jeu
// Fabrique les fichiers 3D d'une pièce, sans navigateur : node outil/cao.mjs piece.txt [sortie.glb|stl|step|3mf|png|js ...] [--hauteur 1.2]
import fs from 'node:fs';
import path from 'node:path';
import { loadSculta } from '../docs/vendor/sculta/edge.js';
import { chargerPeau } from '../docs/peau.js';
import { fabriquer, exporter } from '../docs/fabrique.js';

const args = process.argv.slice(2), h = args.indexOf('--hauteur'), hauteur = h < 0 ? 0 : +args.splice(h, 2)[1];
const [entree, ...sorties] = args;
if (!entree) { console.error('Usage : node outil/cao.mjs piece.txt [sortie.glb|stl|step|3mf|png|js ...] [--hauteur 1.2]'); process.exit(2); }
try {
  const moteur = await loadSculta(fs.readFileSync(new URL('../docs/vendor/sculta/sculta.wasm', import.meta.url)));
  moteur.peau = await chargerPeau(fs.readFileSync(new URL('../docs/peau.wasm', import.meta.url)));
  const code = fs.readFileSync(entree, 'utf8');
  console.log(fabriquer(moteur, code).resume);
  for (const f of sorties) fs.writeFileSync(f, exporter(moteur, code, f.split('.').pop().toLowerCase(), { hauteur, nom: path.basename(f, '.js') }));
} catch (e) { console.error(e.message); process.exit(1); }
