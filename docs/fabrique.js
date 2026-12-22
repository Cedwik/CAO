// Du texte à la 3D. Commun au site (dans moteur.js) et à l'outil en ligne de commande.
import { resoudre, lireObj, topologie } from './maillage.js';
const FORMATS = ['glb', 'stl', 'step', '3mf', 'png', 'js'];
export const TAILLE_MAX = 100000;

function session(moteur, code) {
  if (typeof code !== 'string' || code.length > TAILLE_MAX) throw new Error('Texte trop long.');
  const [texte, fichiers] = resoudre(moteur, code), s = moteur.createSession();
  try { for (const [n, o] of fichiers) s.insertAsset(n, o); return [s, s.eval(texte, { unit: 'mm' })]; } catch (e) { s.free(); throw e; }
}
const uniteDe = (obs) => (/ unit=(\w+)/.exec(obs.text.split('\n')[0]) || [, 'm'])[1];
const nb = (v) => String(+v.toFixed(3));

export function fabriquer(moteur, code) {
  const [s, obs] = session(moteur, code);
  try {
    const noms = Object.keys(obs.parts), unite = uniteDe(obs);
    if (!noms.length) return { unite, pieces: {}, resume: 'OK 0 piece', glb: null };
    const min = [0, 1, 2].map((i) => Math.min(...noms.map((n) => obs.parts[n].bbox_min[i])));
    const max = [0, 1, 2].map((i) => Math.max(...noms.map((n) => obs.parts[n].bbox_max[i])));
    const ouvertes = noms.filter((n) => !obs.parts[n].watertight);
    const pieces = {};
    let triangles = 0;
    for (const n of noms) { const p = obs.parts[n]; pieces[n] = { min: p.bbox_min, max: p.bbox_max }; triangles += p.tris; }
    const resume = `OK ${noms.length} piece${noms.length > 1 ? 's' : ''} ${max.map((v, i) => nb(v - min[i])).join('x')} ${unite} z0=${nb(min[2])} ${triangles} triangles`
      + (ouvertes.length ? ` OUVERT:${ouvertes.join(',')}` : '');
    return { unite, pieces, min, max, triangles, resume, glb: s.exportSceneBytes('glb') };
  } finally { s.free(); }
}

// Sommets, arêtes et faces d'une pièce, pour la retoucher à la souris
export function points(moteur, code, nom) {
  const [s] = session(moteur, code);
  try { return topologie(lireObj(s.exportBytes('obj', { part: nom }))); } finally { s.free(); }
}

// Pièces qui ne touchent rien : tout ce qui n'est pas relié au plus grand ensemble
export function detachees(moteur, code) {
  const [s, obs] = session(moteur, code);
  try {
    const noms = Object.keys(obs.parts), chef = Object.fromEntries(noms.map((n) => [n, n]));
    const tete = (n) => { while (chef[n] !== n) n = chef[n]; return n; };
    const proche = Math.max(...[0, 1, 2].flatMap((i) => [Math.max(...noms.map((n) => obs.parts[n].bbox_max[i])) - Math.min(...noms.map((n) => obs.parts[n].bbox_min[i]))]), 0) * 0.012; // un écart invisible ne compte pas
    for (const c of s.lint().contacts) if (chef[c.a] && chef[c.b] && (c.kind === 'Intersecting' || c.kind === 'FlushContact' || c.min_distance <= proche)) chef[tete(c.a)] = tete(c.b);
    const lots = Map.groupBy ? [...Map.groupBy(noms, tete).values()] : Object.values(noms.reduce((o, n) => { (o[tete(n)] ||= []).push(n); return o; }, {}));
    return lots.sort((a, b) => b.length - a.length).slice(1).flat();
  } finally { s.free(); }
}

// Format de La ferme de Théo, en mètres, Y vers le haut, visage vers -Z comme le fermier.
// pieces : { n: noms, c: couleur, p: points, i: triangles, g: groupe } ; groupes : point d'articulation de chaque partie mobile.
// Se charge avec outil/charger-cao.js. Les pièces de même couleur et de même groupe sont réunies, pour la fluidité.
function versFerme(glb, { nom = 'piece', hauteur = 0 } = {}) {
  const v = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), lj = v.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + lj))), bin = 28 + lj;
  const lire = (k, n, f, t) => { const a = j.accessors[k], b = j.bufferViews[a.bufferView], d = bin + (b.byteOffset || 0) + (a.byteOffset || 0), pas = b.byteStride || n * t, r = []; for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) r.push(f(d + i * pas + c * t)); return r; };
  const lots = new Map(), articulations = {}, bas = [1e9, 1e9, 1e9], haut = [-1e9, -1e9, -1e9];
  const visiter = (k, dep, groupe) => {
    const n = j.nodes[k], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0], [x, y, z, w] = n.rotation || [0, 0, 0, 1];
    const M = (p) => { const q = p.map((a, i) => a * s[i]), u = [2 * (y * q[2] - z * q[1]), 2 * (z * q[0] - x * q[2]), 2 * (x * q[1] - y * q[0])]; return dep([q[0] + w * u[0] + y * u[2] - z * u[1] + t[0], q[1] + w * u[1] + z * u[0] - x * u[2] + t[1], q[2] + w * u[2] + x * u[1] - y * u[0] + t[2]]); };
    if (n.mesh === undefined && n.name) { groupe = n.name; articulations[groupe] = M([0, 0, 0]); }
    if (n.mesh !== undefined) for (const pr of j.meshes[n.mesh].primitives) {
      const m = pr.material === undefined ? null : j.materials[pr.material].pbrMetallicRoughness;
      const c = (m && m.baseColorFactor || [0.6, 0.6, 0.6]).slice(0, 3).map((a) => +(a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055).toFixed(3)); // le jeu attend des couleurs d'écran
      const cle = c.join() + '|' + (groupe || ''); if (!lots.has(cle)) lots.set(cle, { n: [], c, g: groupe, p: [], i: [] });
      const o = lots.get(cle), b = o.p.length / 3, p = lire(pr.attributes.POSITION, 3, (a) => v.getFloat32(a, true), 4);
      if (!o.n.includes(n.name)) o.n.push(n.name);
      for (let i = 0; i < p.length; i += 3) { const q = M(p.slice(i, i + 3)); q.forEach((a, l) => { bas[l] = Math.min(bas[l], a); haut[l] = Math.max(haut[l], a); }); o.p.push(...q); }
      const court = j.accessors[pr.indices].componentType === 5123;
      for (const i of lire(pr.indices, 1, (a) => (court ? v.getUint16(a, true) : v.getUint32(a, true)), court ? 2 : 4)) o.i.push(b + i);
    }
    (n.children || []).forEach((e) => visiter(e, M, groupe));
  };
  j.scenes[j.scene || 0].nodes.forEach((k) => visiter(k, (p) => p));
  const e = hauteur > 0 ? hauteur / (haut[1] - bas[1]) : 1, r = (a) => +(a * e).toFixed(3) || 0;
  const placer = (a, i) => (i % 3 === 1 ? r(a - bas[1]) : r(-a)); // demi-tour : visage vers -Z
  const pieces = [...lots.values()].map((o) => ({ ...o, p: o.p.map(placer) }));
  const groupes = Object.fromEntries(Object.entries(articulations).map(([k, p]) => [k, p.map(placer)]));
  const objet = { pieces, groupes, emprise: [r(-haut[0]), r(-bas[0]), r(-haut[2]), r(-bas[2])] };
  return new TextEncoder().encode(`// Fabriqué avec CAO pour La ferme de Théo\nwindow.MODELES_CAO = window.MODELES_CAO || {};\nwindow.MODELES_CAO[${JSON.stringify(nom)}] = ${JSON.stringify(objet)};\n`);
}

export function exporter(moteur, code, format, options) {
  if (!FORMATS.includes(format)) throw new Error('Format inconnu : ' + format);
  if (format === 'stl') { // l'imprimante veut un seul volume : on soude toutes les pièces
    const [s, obs] = session(moteur, code);
    const noms = Object.keys(obs.parts); s.free();
    if (noms.length > 1) {
      const [u] = session(moteur, code + `\nimpression_ = union([${noms.join(',')}])`);
      try { return u.exportBytes('stl', { part: 'impression_' }); } finally { u.free(); }
    }
  }
  const [s] = session(moteur, code);
  if (format === 'js') try { return versFerme(s.exportSceneBytes('glb'), options); } finally { s.free(); }
  try { return format === 'png' ? s.exportViewPngBytes({ scene: true, size: 640, view: 'iso', labels: false }) : s.exportSceneBytes(format); } finally { s.free(); }
}
