// node tests/tests.mjs : retouches du texte, puis fabrication réelle avec le moteur
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../docs/texte.js';
import { loadSculta } from '../docs/vendor/sculta/edge.js';
import { fabriquer, exporter, points, detachees } from '../docs/fabrique.js';
import { chargerPeau } from '../docs/peau.js';
const moteur = await loadSculta(fs.readFileSync(new URL('../docs/vendor/sculta/sculta.wasm', import.meta.url)));
moteur.peau = await chargerPeau(fs.readFileSync(new URL('../docs/peau.wasm', import.meta.url)));
const f = (t) => fabriquer(moteur, t);
let n = 0;
const essai = (nom, fn) => { try { fn(); n++; } catch (e) { console.error('ÉCHEC', nom, '\n', e); process.exitCode = 1; } };
const vol = (s, n = 'a') => { const x = moteur.createSession(); const v = x.eval(s, { unit: 'mm' }).parts[n].volume; x.free(); return v; };
const pres = (a, b, tol = 0.02) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < tol, `${a} != ${b}`));

const B = '# note\na = box(20,20,10) | move(0,0,5) | color(1,0,0) # fin\nb = sphere(4)\n  | move(30,0,4)\n';
essai('lecture', () => { assert.deepEqual(T.noms(B), ['a', 'b']); assert.equal(T.source(B, 'b'), 'b = sphere(4)\n  | move(30,0,4)'); });
essai('déplacer', () => {
  let t = T.deplacer(B, 'a', [3, 0, 0]); assert.match(t, /move\(3,0,5\) \| color\(1,0,0\) # fin/); pres(f(t).pieces.a.min, [-7, -10, 0]);
  t = T.deplacer('a = box(2,2,2,at=(1,1,1))\n', 'a', [1, 0, 0]); pres(f(t).pieces.a.min, [1, 0, 0]);
  assert.equal(T.deplacer('a = box(2,2,2) | move(1,0,0)', 'a', [-1, 0, 0]), 'a = box(2,2,2)');
});
essai('mesurer garde la base au sol', () => { const p = f(T.mesurer(B, 'a', 2, 30)).pieces.a; pres(p.min, [-10, -10, 0]); pres(p.max, [10, 10, 30]); });
essai('tourner', () => {
  let t = 'a = box(20,10,4) | move(50,0,2)\n';
  t = T.tourner(t, 'a', 2, 90, [50, 0, 2]); pres(f(t).pieces.a.min, [45, -10, 0]);
  t = T.tourner(t, 'a', 2, -90, [50, 0, 2]); assert.equal(t, 'a = box(20,10,4) | move(50,0,2)\n');
  t = T.tourner('a = box(20,10,4,at=(50,0,2))\n', 'a', 2, 90, [50, 0, 2]); pres(f(t).pieces.a.min, [45, -10, 0]);
});
essai('arrondir', () => {
  let t = T.arrondir(B, 'a', 'vertical', 3); assert.match(t, /box\(20,20,10\) \| bevel\(vertical,3,segs=4\) \| move/); f(t);
  t = T.arrondir(t, 'a', 'vertical', 2); assert.equal(T.rayonArrondi(T.source(t, 'a'), 'vertical'), 2);
  assert.equal(T.arrondir(t, 'a', 'vertical', 0), B);
});
essai('percer', () => {
  let t = T.percer(B, 'a', [5, 5, 5], 'z', 2, 20); assert.match(t, /cut\(cyl\(2,20\),at=\[\(5,5,0\)\]\) \| move/);
  assert.ok(Math.abs(vol(B) - vol(t) - Math.PI * 40) < 2);
  t = T.percer(T.tourner(B, 'a', 2, 45, [0, 0, 5]), 'a', [0, 0, 5], 'x', 2, 60); f(t); assert.ok(vol(t) < 4000);
});
essai('extruder chaque face', () => {
  for (const [axe, sens] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    let t = T.extruder(B, 'a', axe, sens, 4); const p = f(t).pieces.a, min = [-10, -10, 0], max = [10, 10, 10];
    if (sens > 0) max[axe] += 4; else min[axe] -= 4; pres(p.min, min); pres(p.max, max);
    t = T.extruder(t, 'a', axe, sens, -2); assert.equal((t.match(/extrude/g) || []).length, 1); assert.ok(Math.abs(vol(t) - 4000 - 2 * (axe === 2 ? 400 : 200)) < 0.1);
    assert.equal(T.extruder(t, 'a', axe, sens, -2), B);
    f(T.arrondir(T.extruder(B, 'a', axe, sens, 4), 'a', 'vertical', 1)); f(T.percer(t, 'a', [0, 0, 5], 'z', 2, 30));
  }
  pres(f(T.extruder(T.tourner(B, 'a', 0, 90, [0, 0, 5]), 'a', 1, 1, 3)).pieces.a.max, [10, 8, 15]);
});
essai('trancher', () => {
  let t = T.trancher(B, 'a', 0, 4, -1); pres(f(t).pieces.a.max, [4, 10, 10]);
  t = T.trancher(B, 'a', 2, 3, 1); pres(f(t).pieces.a.min, [-10, -10, 3]);
  t = T.trancher(B, 'a', 1, 2, 0); assert.ok(Math.abs(vol(t) + vol(t, 'a1') - 4000) < 0.1); pres(f(t).pieces.a1.min, [-10, 2, 0]);
});
essai('évider, adoucir, enlever', () => {
  let t = T.regler(B, 'a', 'shell', 'shell(2,open_top=true)'); assert.ok(vol(t) < 2500); assert.equal(T.argument(T.source(t, 'a'), 'shell', 0), '2');
  assert.equal(T.regler(t, 'a', 'shell', ''), B); f(T.regler(B, 'a', 'subsurf', 'subsurf(levels=3)'));
});
essai('répéter', () => { pres(f(T.repeter(B, 'a', 3, [25, 0, 0])).pieces.a.max, [60, 10, 10]); pres(f(T.repeter(B, 'b', 4)).pieces.b.min, [-34, -34, 0], 0.1); });
essai('ensemble', () => {
  let t = T.ensemble(B, ['a', 'b'], 2, 0); pres(f(t).pieces.b.max, [68, 8, 16], 0.1); assert.equal(T.ensemble(t, ['a', 'b'], 0.5, 0), B);
  t = T.ensemble(B, ['a', 'b'], 0, 90); pres(f(t).pieces.b.max, [4, 34, 8], 0.1); assert.equal(T.ensemble(t, ['a', 'b'], 0, -90), B);
  assert.throws(() => T.ensemble('a = box(1,1,1)\nb = a | move(3,0,0)\n', ['a', 'b'], 2, 0), /autre pièce/);
});
essai('format de la ferme', () => {
  const w = {}, js = new TextDecoder().decode(exporter(moteur, fs.readFileSync(new URL('../docs/exemples/nain.txt', import.meta.url), 'utf8'), 'js', { nom: 'nain', hauteur: 1.2 }));
  new Function('window', js)(w); const o = w.MODELES_CAO.nain, y = o.pieces.flatMap((p) => p.p.filter((_, i) => i % 3 === 1));
  assert.ok(Math.min(...y) === 0 && Math.abs(Math.max(...y) - 1.2) < 0.002); assert.ok(o.pieces.every((p) => p.c.length === 3 && Math.max(...p.i) < p.p.length / 3));
  assert.equal(o.pieces.reduce((n, p) => n + p.i.length / 3, 0), f(fs.readFileSync(new URL('../docs/exemples/nain.txt', import.meta.url), 'utf8')).triangles);
});
essai('groupes articulés', () => {
  const N = fs.readFileSync(new URL('../docs/exemples/nain.txt', import.meta.url), 'utf8'), w = {};
  new Function('window', new TextDecoder().decode(exporter(moteur, N, 'js', { nom: 'nain', hauteur: 61.5 })))(w); const o = w.MODELES_CAO.nain;
  pres(o.groupes.bras_d, [14.5, 33, 0]); pres(o.groupes.jambe_g, [-6.5, 17, 0]); // demi-tour : la droite passe en +X
  assert.ok(o.pieces.some((p) => p.g === 'bras_d' && p.n.includes('hache'))); assert.ok(o.pieces.every((p) => !p.g || o.groupes[p.g]));
  let t = T.renommer(N, 'hache', 'cognee'); assert.match(t, /"cognee"\]/); f(t);
  t = T.supprimer(N, 'hache'); assert.ok(!/hache/.test(t)); f(t); assert.ok(!/socle_/.test(T.supprimer(T.supprimer(N, 'socle'), 'herbe')));
  const L = Object.keys(f(N).pieces), g = f(T.ensemble(N, L, 2, 0)), r = f(T.ensemble(N, L, 0, 90)), a = f(N);
  pres(g.max, a.max.map((v) => v * 2), 0.05); pres([r.max[1], r.min[1]], [a.max[0], a.min[0]], 0.05); pres(r.pieces.botte_d.max.slice(1), [a.pieces.botte_d.max[0], a.pieces.botte_d.max[2]], 0.05);
  assert.match(T.ensemble(N, L, 2, 0), /pivot=\(-29,0,66\)/); assert.match(T.ensemble(N, L, 0, 90), /pivot=\(0,-14.5,33\)/);
  t = T.fusionner(N, 'group("tete",["crane"],pivot=(0,0,40))')[0]; assert.equal((t.match(/group\("tete"/g) || []).length, 1); f(t);
});
essai('retouches courtes', () => {
  const P = f(B).pieces, F = (r) => T.fusionner(B, r, P)[0];
  assert.match(F('a | color(0,0,1)'), /move\(0,0,5\) \| color\(0,0,1\)/); assert.match(F('a color(0,0,1)'), /color\(0,0,1\)/);
  let t = F('```\na | move(5,0,0) | scale(2) | color(0,1,0)\nb | rot(0,0,90)\n```'), p = f(t).pieces; pres(p.a.min, [-15, -20, 0]); pres(p.a.max, [25, 20, 20]); pres(p.b.min, P.b.min, 0.1);
  t = F('a | bevel(vertical,2,segs=4)'); assert.match(t, /bevel\(vertical,2,segs=4\) \| move/); assert.equal((T.fusionner(t, 'a | bevel(vertical,3)', P)[0].match(/bevel/g) || []).length, 1);
  t = F('a | cut(cyl(3,40),at=[(5,5,0)])'); assert.ok(vol(t) < 3800); f(t);
  t = F('c = box(5,5,5)\nc | move(0,0,20)'); pres(f(t).pieces.c.min, [-2.5, -2.5, 17.5]);
  assert.throws(() => F('Bonjour (voici)')); assert.throws(() => f(F('a | exploser(3)')), /unknown/);
});
essai('différences', () => {
  const t = T.supprimer(T.colorer(B, 'a', [0, 0, 1]), 'b') + 'c = box(1,1,1)\n', d = T.differences(B, t);
  assert.deepEqual(d.split('\n'), ['a = box(20,20,10) | move(0,0,5) | color(0,0,1) # fin', 'c = box(1,1,1)', 'del b']);
  assert.equal(T.differences(T.fusionner(B, d)[0], t), ''); assert.equal(T.differences(B, B), '');
});
essai('guide à la carte', () => {
  const g = fs.readFileSync(new URL('../docs/ia.txt', import.meta.url), 'utf8');
  assert.deepEqual(T.guidePour(g, 'une équerre percée')[1], []); assert.deepEqual(T.guidePour(g, 'Un chevalier low-poly')[1], ['FIGURINE']);
  assert.deepEqual(T.guidePour(g, 'un nain articulé')[1], ['FIGURINE', 'MOBILE']); assert.deepEqual(T.guidePour(g, 'une boîte\nunits("m")')[1], ['LEARN I/O']);
});
essai('low-poly', () => {
  for (const e of ['fermier', 'fermiere', 'figurine', 'nain', 'operateur', 'plaque']) {
    const t = fs.readFileSync(new URL(`../docs/exemples/${e}.txt`, import.meta.url), 'utf8'), l = T.lowpoly(t), a = f(t), b = f(l);
    assert.ok(b.triangles <= a.triangles * 1.05, `${e} ${a.triangles} -> ${b.triangles}`); assert.match(l, /^flat\(\)/m); assert.equal(T.lowpoly(l), l, e); assert.deepEqual(Object.keys(a.pieces), Object.keys(b.pieces));
    pres(b.max, a.max, (a.max[2] - a.min[2]) * 0.06);
  }
  assert.equal(T.lowpoly('a = cyl(2,5,32) | add(sphere(3,at=(0,0,4))) | bevel(all,1,segs=4) | subsurf(levels=2) # cyl(1)\n'), 'flat()\na = cyl(2,5,segs=7) | add(icosphere(3,subdiv=1,at=(0,0,4))) | bevel(all,1) # cyl(1)\n');
});
essai('ligne fautive mise de côté', () => {
  const err = (t) => { try { f(t); return null; } catch (e) { return e.message; } };
  const passe = (t) => { const l = []; for (let m; (m = err(t)) && l.length < 25;) { const x = T.ecarter(t, +/^line (\d+)/.exec(m)[1], m); assert.ok(x, m); assert.equal(x[0].split('\n').length, t.split('\n').length); l.push([x[1], x[2]]); t = x[0]; } return [t, l]; };
  let [t, l] = passe('a = box(5,5,5)\nb = cyl(2,9)\n  | add()\n  | color(1,0,0)\nc = box(1,1,1)\n'); assert.deepEqual(l, [['b', false]]); assert.match(t, /color\(1,0,0\)/); assert.equal(T.noms(t).length, 3);
  [t, l] = passe('a = box(5,5,5) | add(at=(0,0,3)) | add(sphere(2))\n'); assert.deepEqual(l, [['a', false]]); assert.match(t, /add\(sphere\(2\)\)/);
  [t, l] = passe('m_g = bxo(3)\nm_d = m_g | scale(-1,1,1)\nk = box(1,1,1)\ngroup("bras",["m_g","m_d"],pivot=(0,0,1))\ngroup("corps",["m_g","k","m_d"],pivot=(0,0,1))\n'); assert.deepEqual(l.map((x) => x[0]), ['m_g', 'm_d']); assert.match(t, /"corps",\["k"\]/); assert.ok(!/"bras"/.test(t));
  [t, l] = passe('tête = box(1,1,1)\nb = box(2,2,2)\n'); assert.deepEqual(T.noms(t), ['b']);
  [t, l] = passe('a = box(1,1\nb = box(2,2,2)\n'); assert.ok(l.length);
  const N = fs.readFileSync(new URL('../docs/exemples/fermier-fourche.txt', import.meta.url), 'utf8');
  [t, l] = passe(N.replace('| add(icosphere(1.5,subdiv=0', '| add(icosfere(1.5,subdiv=0').replace(/^crane = .*$/m, 'crane = icosphere(10) | add()')); assert.ok(Object.keys(f(t).pieces).length >= 86);
});
essai('erreurs en français', () => {
  const m = (t) => { try { f(t); return ''; } catch (e) { return T.traduire(e.message); } };
  assert.match(m('a = box(5,5,5) | add()'), /« add » ne dit pas quelle forme ajouter/); assert.match(m('a = bxo(5)'), /sans doute « box »/); assert.match(m('tête = box(1,1,1)'), /accent/);
  assert.match(m('a = b | move(1,0,0)'), /« b », qui n'existe pas/); assert.match(m('a = box(5,5,5) | add(z=3)'), /pas de réglage « z »/); assert.match(m('a = box(5,5,5) | bevel()'), /manque|refuse/); assert.match(m('a = box(5,5'), /mal placé|refuse/);
});
essai('personnages reconnus', () => { const g = 'X\nFIGURINE: a'; for (const d of ['une sorcière', 'un pirate', 'le roi', 'une fée', 'un ours', 'le Père Noël']) assert.deepEqual(T.guidePour(g, d)[1], ['FIGURINE'], d); for (const d of ['une brouette', 'un tiroir', 'une équerre', 'un support de téléphone', 'un pot de fleurs']) assert.deepEqual(T.guidePour(g, d)[1], [], d); });
essai('modèle joint', () => {
  const lis = (x) => fs.readFileSync(new URL('../docs/' + x, import.meta.url), 'utf8'), [g, p] = T.guidePour(lis('ia.txt'), 'un chevalier', lis('exemples/fermier-fourche.txt'));
  assert.deepEqual(p, ['FIGURINE', 'MODELE']); assert.ok(g.includes('75 a 95 pieces')); f(g.split('87 pieces):\n')[1]);
  assert.ok(!T.guidePour(lis('ia.txt'), 'une brouette', 'X')[0].includes('STYLE'));
});
essai('couleur', () => assert.match(T.colorer(B, 'a', [0, 0.5, 1]), /color\(0,\.5,1\) # fin/));
essai('dupliquer, supprimer, renommer', () => {
  const [t, nom] = T.dupliquer(B, 'a', [25, 0, 0]); assert.equal(nom, 'a1'); pres(f(t).pieces.a1.min, [15, -10, 0]);
  assert.deepEqual(T.noms(T.supprimer(t, 'a')), ['b', 'a1']);
  assert.equal(T.renommer('r = 2\nx = box(r,r,r) | color(1,0,0)\n', 'r', 'cote'), 'cote = 2\nx = box(cote,cote,cote) | color(1,0,0)\n');
  assert.throws(() => T.renommer(B, 'a', 'tête')); assert.throws(() => T.renommer(B, 'a', 'b'));
});
essai('combiner', () => {
  const t = T.combiner('a = box(20,20,10) | move(0,0,5)\nb = cyl(4,30) | move(0,0,5)\n', 'a', 'b', 'cut');
  assert.deepEqual(Object.keys(f(t).pieces), ['a']); assert.match(t, /cut\(_b\)/);
});
essai('réponse IA', () => {
  const [t, r] = T.fusionner(B, 'Voici :\n```\na = box(5,5,5)\nc = cyl(1,2)\ndel b\n```\nVoilà.');
  assert.deepEqual(r, { ajoutees: 1, changees: 1, supprimees: 1 }); assert.deepEqual(T.noms(t), ['a', 'c']); f(t);
  assert.equal(T.fusionner(B, 'units("m")')[0].split('\n')[0], 'units("m")');
  assert.throws(() => T.fusionner(B, 'Bonjour, voici une réponse'));
});
essai('chaînes et commentaires', () => {
  const t = 'a = text3d("a | b # c",height=5,depth=1) | color(1,0,0)\n'; assert.equal(T.morceaux(T.source(t, 'a')).length, 2);
  assert.match(T.renommer(t, 'a', 'z'), /^z = text3d\("a \| b # c"/);
});
essai('refus propres', () => { assert.throws(() => f('a = bxo(1)'), /unknown/); assert.throws(() => f('x'.repeat(100001)), /trop long/); });
for (const e of fs.readdirSync(new URL('../docs/exemples/', import.meta.url))) essai('exemple ' + e, () => {
  const t = fs.readFileSync(new URL('../docs/exemples/' + e, import.meta.url), 'utf8'), r = f(t);
  assert.ok(!/OUVERT/.test(r.resume)); assert.ok(Math.abs(r.min[2]) < 1e-6);
  if (/^fermi(er|ere)\.txt$/.test(e)) assert.ok(r.triangles < 5000, `${e} : ${r.triangles} triangles`);
  for (const x of ['glb', 'stl', 'step', '3mf']) assert.ok(exporter(moteur, t, x).length > 500, x);
  if (r.unite === 'm' && !/^fermi/.test(e)) assert.ok(r.max.every((v, i) => i === 2 || (v <= 0.5 && r.min[i] >= -0.5)) && r.triangles < 5000, 'case Learn I/O');
  for (const p of Object.keys(r.pieces)) f(T.deplacer(t, p, [1, 0, 0]));
});
essai('guide : exemple valable', () => f(fs.readFileSync(new URL('../docs/ia.txt', import.meta.url), 'utf8').split('Ex:\n')[1]));
essai('déplacer des points', () => {
  let p = f('a = box(20,20,10) | color(1,0,0) | pull([(10,10,5)],(3,2,4))').pieces.a; pres(p.max, [13, 12, 9]);
  p = f('a = box(20,20,10) | pull(top,(5,0,3)) | move(1,0,0)').pieces.a; pres(p.max, [16, 10, 8]); pres(p.min, [-9, -10, -5]);
  p = f('_h = box(4,4,4)\na = _h | pull(top,(0,0,2)) | mirror(x)\nb = a | pull([(2,2,4)],(1,0,0))').pieces; pres(p.b.max, [3, 2, 4]);
  assert.match(exporter(moteur, 'a = box(2,2,2) | color(1,0,0) | pull(top,(0,0,1))', 'js').reduce((x, c) => x + String.fromCharCode(c), ''), /"c":\[1,0,0\]/);
  assert.throws(() => f('a = box(2,2,2)\nb = box(3,3,3)\n | pull(haut,(0,0,1))'), /^Error: line 3: \| pull/);
  assert.throws(() => f('a = box(2,2,2)\n\nb = box(2,2,2) | zz(1) | pull(top,(0,0,1))'), /line 3/);
  assert.match(T.traduire('line 1: | pull(): expected pull'), /pull/);
});
essai('écrire un déplacement de points', () => {
  let t = T.tirerPoints('a = box(2,2,2) | color(1,0,0)', 'a', [[1, 1, 1]], [1, 0, 0]); assert.equal(t, 'a = box(2,2,2) | pull([(1,1,1)],(1,0,0)) | color(1,0,0)');
  t = T.tirerPoints(t, 'a', [[2, 1, 1]], [0, 0, 1]); assert.equal(t, 'a = box(2,2,2) | pull([(1,1,1)],(1,0,1)) | color(1,0,0)');
  t = T.tirerPoints(t, 'a', [[2, 1, 2]], [-1, 0, -1]); assert.equal(t, 'a = box(2,2,2) | color(1,0,0)');
  t = T.tirerPoints(T.tirerPoints(t, 'a', 'top', [0, 0, 1]), 'a', 'top', [0, 0, 2]); assert.match(t, /pull\(top,\(0,0,3\)\) \| color/);
  t = T.deplacer(t, 'a', [5, 0, 0]); pres(f(t).pieces.a.max, [6, 1, 4]);
});
essai('points, arêtes, faces affichés', () => { const x = points(moteur, 'a = box(20,20,10) | cut(box(4,4,30))', 'a'); assert.equal(x.points.length, 16); assert.equal(x.aretes.length, 24); assert.equal(x.faces.length, 10);
  const y = points(moteur, 'a = box(20,20,10) | cut(box(4,4,30)) | pull([(10,10,5)],(0,0,5))', 'a'); assert.ok(y.points.length <= 20); f('a = box(20,20,10) | cut(box(4,4,30)) | pull([(10,10,5)],(4,4,0)) | cut(box(2,30,3))'); });
essai('pièces détachées', () => {
  assert.deepEqual(detachees(moteur, 'a = box(9,9,9)\nb = box(9,9,9,at=(5,0,0))\nc = box(1,1,1,at=(0,0,30))'), ['c']);
  assert.deepEqual(detachees(moteur, fs.readFileSync(new URL('../docs/exemples/fermier-fourche.txt', import.meta.url), 'utf8')), []);
});
essai('nouveau dessin reconnu', () => {
  const g = Array.from({ length: 25 }, (_, i) => `p${i} = box(1,1,1)`).join('\n');
  assert.ok(T.dessinEntier('a = box(1,1,1)', g)); assert.ok(!T.dessinEntier('', g)); assert.ok(!T.dessinEntier('a = box(1,1,1)', 'b = box(1,1,1)')); assert.ok(!T.dessinEntier(g, g));
});
const P = 'a = skin(detail=40,fur=.4)\n | limb([(0,0,10,8),(0,20,12,9)],(.6,.3,.1))\n | limb([(6,-2,8,3),(7,-4,2,2.5)],(.9,.8,.7),sym)\n | carve((0,-7,14),2,(0,0,0))';
essai('peau fondue', () => {
  const p = f(P).pieces.a; assert.ok(p.min[0] < -7 && p.max[0] > 7 && p.max[1] > 27, JSON.stringify(p)); assert.ok(!f(P).resume.includes('OUVERT'));
  pres(f('a = skin(detail=60) | limb([(0,0,0,5)],(1,0,0)) | move(10,0,0)').pieces.a.max.map((x) => Math.round(x)), [15, 5, 5]);
  assert.ok(f('units("m")\na = skin() | ball((0,0,1),(.5,.5,1),(1,0,0))').pieces.a.max[2] > 1.9);
  assert.ok(f(P + '\nb = a | cut(box(90,90,20,at=(0,0,0)))').pieces.b.min[2] > 9);
});
essai('peau : erreurs claires, le reste s\'affiche', () => {
  const t = P + '\n | limb([(0,0,0)],(1,0,0))\n | limb([(0,0,12,3)],(1,2,0))\nb = box(1,1,1)';
  let e; try { f(t); } catch (x) { e = x.message; } assert.match(e, /^line 5: \| limb\(\): expected .* #4$/); assert.match(T.traduire(e), /« limb » s'écrit/);
  const [u, n, tout] = T.ecarter(t, 5, e); assert.equal(n, 'a'); assert.equal(tout, false); assert.throws(() => f(u), /^Error: line 6/);
  for (const m of ['a = skin()', 'a = skin(detail=1e999) | limb([(0,0,0,1)])', 'a = skin() | limb([(0,0,0,alert(1))])', 'a = skin() | limb([(0,0,0,1)]) | pull(top,(0,0,1))']) assert.throws(() => f(m), /^Error: line 1/, m);
  assert.throws(() => points(moteur, P, 'a'), /not on skin/);
});
essai('modèles fondus', () => {
  const lis = (x) => fs.readFileSync(new URL('../docs/' + x, import.meta.url), 'utf8'), m = { renard: lis('exemples/renard.txt'), pecheur: lis('exemples/pecheur.txt') };
  const [g, p] = T.guidePour(lis('ia.txt'), 'un chat', m); assert.ok(p.includes('PEAU') && g.includes('MODELE ANIMAL') && !g.includes('75 a 95')); assert.ok(!T.guidePour(lis('ia.txt'), 'une brouette', m)[0].includes('skin('));
  for (const k in m) { assert.ok(!f(m[k]).resume.includes('OUVERT')); assert.deepEqual(detachees(moteur, m[k]), [], k); }
});
essai('3MF en couleurs', () => {
  const t = new TextDecoder().decode(exporter(moteur, P + '\nb = box(3,3,3,at=(0,0,30)) | color(1,0,0)', '3mf')); assert.match(t, /^PK/); assert.match(t, /displaycolor="#FF0000FF"/); assert.match(t, /displaycolor="#994D1AFF"/); assert.match(t, /<triangle [^>]*pid="1" p1="1"/);
  const j = new TextDecoder().decode(exporter(moteur, P, 'js')); assert.ok(j.includes('[0.6,0.3,0.1]'));
});
console.log(`${n} essais réussis`);
