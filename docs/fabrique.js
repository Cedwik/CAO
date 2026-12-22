// Du texte à la 3D. Commun au site (dans moteur.js) et à l'outil en ligne de commande.
const FORMATS = ['glb', 'stl', 'step', '3mf', 'png', 'js'];
export const TAILLE_MAX = 100000;

function session(moteur, code) {
  if (typeof code !== 'string' || code.length > TAILLE_MAX) throw new Error('Texte trop long.');
  const s = moteur.createSession();
  try { return [s, s.eval(code, { unit: 'mm' })]; } catch (e) { s.free(); throw e; }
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

// Format de La ferme de Théo : une liste de { c: couleur, p: points, i: triangles } par couleur, en mètres, Y vers le haut
function versFerme(glb, { nom = 'piece', hauteur = 0 } = {}) {
  const v = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), lj = v.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + lj))), bin = 28 + lj;
  const lire = (k, n, f, t) => { const a = j.accessors[k], b = j.bufferViews[a.bufferView], d = bin + (b.byteOffset || 0) + (a.byteOffset || 0), pas = b.byteStride || n * t, r = []; for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) r.push(f(d + i * pas + c * t)); return r; };
  const parCouleur = new Map(), bas = [1e9, 1e9, 1e9], haut = [-1e9, -1e9, -1e9];
  const visiter = (k, dep) => {
    const n = j.nodes[k], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0], [x, y, z, w] = n.rotation || [0, 0, 0, 1];
    const M = (p) => { const q = p.map((a, i) => a * s[i]), u = [2 * (y * q[2] - z * q[1]), 2 * (z * q[0] - x * q[2]), 2 * (x * q[1] - y * q[0])]; return dep([q[0] + w * u[0] + y * u[2] - z * u[1] + t[0], q[1] + w * u[1] + z * u[0] - x * u[2] + t[1], q[2] + w * u[2] + x * u[1] - y * u[0] + t[2]]); };
    if (n.mesh !== undefined) for (const pr of j.meshes[n.mesh].primitives) {
      const m = pr.material === undefined ? null : j.materials[pr.material].pbrMetallicRoughness;
      const c = (m && m.baseColorFactor || [0.6, 0.6, 0.6]).slice(0, 3).map((a) => +(a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055).toFixed(3)); // le jeu attend des couleurs d'écran
      const cle = c.join(); if (!parCouleur.has(cle)) parCouleur.set(cle, { c, p: [], i: [] });
      const o = parCouleur.get(cle), b = o.p.length / 3, p = lire(pr.attributes.POSITION, 3, (a) => v.getFloat32(a, true), 4);
      for (let i = 0; i < p.length; i += 3) { const q = M(p.slice(i, i + 3)); q.forEach((a, l) => { bas[l] = Math.min(bas[l], a); haut[l] = Math.max(haut[l], a); }); o.p.push(...q); }
      const court = j.accessors[pr.indices].componentType === 5123;
      for (const i of lire(pr.indices, 1, (a) => (court ? v.getUint16(a, true) : v.getUint32(a, true)), court ? 2 : 4)) o.i.push(b + i);
    }
    (n.children || []).forEach((e) => visiter(e, M));
  };
  j.scenes[j.scene || 0].nodes.forEach((k) => visiter(k, (p) => p));
  const e = hauteur > 0 ? hauteur / (haut[1] - bas[1]) : 1, r = (a) => +(a * e).toFixed(3);
  const pieces = [...parCouleur.values()].map((o) => ({ c: o.c, p: o.p.map((a, i) => (i % 3 === 1 ? r(a - bas[1]) : r(a))), i: o.i }));
  const objet = { pieces, emprise: [r(bas[0]), r(haut[0]), r(bas[2]), r(haut[2])] };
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
