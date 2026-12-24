// Du texte à la 3D. Commun au site (dans moteur.js) et à l'outil en ligne de commande.
import { resoudre, lireObj, topologie } from './maillage.js';
const FORMATS = ['glb', 'stl', 'step', '3mf', 'png', 'js'];
export const TAILLE_MAX = 100000;

function session(moteur, code) {
  if (typeof code !== 'string' || code.length > TAILLE_MAX) throw new Error('Texte trop long.');
  const [texte, fichiers, palettes] = resoudre(moteur, code), s = moteur.createSession();
  try { for (const [n, o] of fichiers) s.insertAsset(n, o); return [s, s.eval(texte, { unit: 'mm' }), palettes]; } catch (e) { s.free(); throw e; }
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
  try { if (new RegExp(`^\\s*${nom}\\s*=\\s*skin\\(`, 'm').test(code)) throw new Error('| pull(): not on skin'); return topologie(lireObj(s.exportBytes('obj', { part: nom }))); } finally { s.free(); }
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

// Lit la scène du moteur : pièces en mètres, Y vers le haut. Une peau (couleur par point) est découpée selon les couleurs du texte.
const ecran = (a) => +(a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055).toFixed(3);
function lireScene(glb, palettes = {}) {
  const v = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), lj = v.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + lj))), bin = 28 + lj, pieces = [], articulations = {};
  const TYPES = { 5126: [4, (a) => v.getFloat32(a, true)], 5125: [4, (a) => v.getUint32(a, true)], 5123: [2, (a) => v.getUint16(a, true) ], 5121: [1, (a) => v.getUint8(a)] };
  const lire = (k) => { const a = j.accessors[k], b = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], [t, f] = TYPES[a.componentType], d = bin + (b.byteOffset || 0) + (a.byteOffset || 0), pas = b.byteStride || n * t, e = a.normalized ? 1 / (t === 1 ? 255 : 65535) : 1, r = []; for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) r.push(f(d + i * pas + c * t) * e); return [r, n]; };
  const visiter = (k, dep, groupe) => {
    const n = j.nodes[k], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0], [x, y, z, w] = n.rotation || [0, 0, 0, 1];
    const M = (p) => { const q = p.map((a, i) => a * s[i]), u = [2 * (y * q[2] - z * q[1]), 2 * (z * q[0] - x * q[2]), 2 * (x * q[1] - y * q[0])]; return dep([q[0] + w * u[0] + y * u[2] - z * u[1] + t[0], q[1] + w * u[1] + z * u[0] - x * u[2] + t[1], q[2] + w * u[2] + x * u[1] - y * u[0] + t[2]]); };
    if (n.mesh === undefined && n.name) { groupe = n.name; articulations[groupe] = M([0, 0, 0]); }
    if (n.mesh !== undefined) for (const pr of j.meshes[n.mesh].primitives) {
      const m = pr.material === undefined ? null : j.materials[pr.material].pbrMetallicRoughness, base = (m && m.baseColorFactor || (pr.attributes.COLOR_0 === undefined ? [0.6, 0.6, 0.6] : [1, 1, 1])).slice(0, 3);
      const [loc] = lire(pr.attributes.POSITION), [i] = lire(pr.indices), p = []; for (let q = 0; q < loc.length; q += 3) p.push(...M(loc.slice(q, q + 3)));
      let couleurs = [base.map(ecran)], choix = null;
      if (pr.attributes.COLOR_0 !== undefined) {
        const [c, nc] = lire(pr.attributes.COLOR_0), teinte = (q) => [0, 1, 2].map((e) => ecran((c[i[q] * nc + e] + c[i[q + 1] * nc + e] + c[i[q + 2] * nc + e]) / 3 * base[e]));
        couleurs = palettes[n.name] || [teinte(0)]; choix = [];
        for (let q = 0; q < i.length; q += 3) { const a = teinte(q); let mieux = 0, d = Infinity; couleurs.forEach((b, e) => { const x = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; if (x < d) { d = x; mieux = e; } }); choix.push(mieux); }
      }
      pieces.push({ nom: n.name, groupe, p, i, couleurs, choix });
    }
    (n.children || []).forEach((e) => visiter(e, M, groupe));
  };
  j.scenes[j.scene || 0].nodes.forEach((k) => visiter(k, (p) => p));
  return { pieces, articulations };
}

// Archive ZIP sans compression, pour le 3MF
function zip(fichiers) {
  const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = (o) => { let c = ~0; for (const b of o) c = T[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; }, E = new TextEncoder(), corps = [], table = []; let pos = 0;
  const bloc = (l) => { const o = new Uint8Array(l.reduce((s, [, n]) => s + n, 0)), v = new DataView(o.buffer); let p = 0; for (const [x, n] of l) { n === 2 ? v.setUint16(p, x, true) : v.setUint32(p, x, true); p += n; } return o; };
  for (const [nom, t] of fichiers) {
    const n = E.encode(nom), o = E.encode(t), c = [[20, 2], [0, 2], [0, 2], [0, 2], [33, 2], [crc(o), 4], [o.length, 4], [o.length, 4], [n.length, 2], [0, 2]];
    table.push(bloc([[0x02014b50, 4], [20, 2], ...c, [0, 2], [0, 2], [0, 2], [0, 4], [pos, 4]]), n);
    const tete = bloc([[0x04034b50, 4], ...c]); corps.push(tete, n, o); pos += tete.length + n.length + o.length;
  }
  const long = table.reduce((s, x) => s + x.length, 0), tout = [...corps, ...table, bloc([[0x06054b50, 4], [0, 2], [0, 2], [fichiers.length, 2], [fichiers.length, 2], [long, 4], [pos, 4], [0, 2]])];
  const r = new Uint8Array(tout.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of tout) { r.set(x, p); p += x.length; } return r;
}

// 3MF pour l'impression : un seul objet, une pièce par élément, et la couleur de chacune (ou de chaque triangle pour une peau)
function vers3mf({ pieces }) {
  const teintes = [], teinte = (c) => { let k = teintes.findIndex((t) => t.every((x, i) => Math.abs(x - c[i]) < 0.03)); if (k < 0) k = teintes.push(c) - 1; return k; };
  const hexa = (c) => '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase() + 'FF', xml = (t) => String(t).replace(/[<>&"']/g, '_');
  const objets = pieces.map((q, n) => {
    const vus = new Map(), pts = [], ren = [], tri = [], k = q.couleurs.map(teinte); // les points doublés par l'éclairage sont réunis
    for (let i = 0; i < q.p.length; i += 3) { const p = [q.p[i], -q.p[i + 2], q.p[i + 1]].map((x) => (x * 1000).toFixed(4)), cle = p.join(); if (!vus.has(cle)) vus.set(cle, pts.push(`<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}"/>`) - 1); ren.push(vus.get(cle)); }
    for (let i = 0; i < q.i.length; i += 3) { const [a, b, c] = [ren[q.i[i]], ren[q.i[i + 1]], ren[q.i[i + 2]]]; if (a !== b && b !== c && a !== c) tri.push(`<triangle v1="${a}" v2="${b}" v3="${c}"${q.choix ? ` pid="1" p1="${k[q.choix[i / 3]]}"` : ''}/>`); }
    return `<object id="${n + 2}" name="${xml(q.nom)}" type="model" pid="1" pindex="${k[0]}"><mesh><vertices>${pts.join('')}</vertices><triangles>${tri.join('')}</triangles></mesh></object>`;
  });
  const fin = objets.length + 2, X = '<?xml version="1.0" encoding="UTF-8"?>';
  return zip([['[Content_Types].xml', X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'],
    ['_rels/.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'],
    ['3D/3dmodel.model', X + `<model unit="millimeter" xml:lang="fr" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${teintes.map((c, i) => `<base name="couleur ${i + 1}" displaycolor="${hexa(c)}"/>`).join('')}</basematerials>${objets.join('')}<object id="${fin}" name="CAO" type="model"><components>${objets.map((_, n) => `<component objectid="${n + 2}"/>`).join('')}</components></object></resources><build><item objectid="${fin}"/></build></model>`]]);
}

// Format de La ferme de Théo, en mètres, Y vers le haut, visage vers -Z comme le fermier.
// pieces : { n: noms, c: couleur, p: points, i: triangles, g: groupe } ; groupes : point d'articulation de chaque partie mobile.
// Se charge avec outil/charger-cao.js. Les pièces de même couleur et de même groupe sont réunies, pour la fluidité.
function versFerme({ pieces: lues, articulations }, { nom = 'piece', hauteur = 0 } = {}) {
  const lots = new Map(), bas = [1e9, 1e9, 1e9], haut = [-1e9, -1e9, -1e9];
  for (const q of lues) {
    for (let i = 0; i < q.p.length; i++) { bas[i % 3] = Math.min(bas[i % 3], q.p[i]); haut[i % 3] = Math.max(haut[i % 3], q.p[i]); }
    q.couleurs.forEach((c, k) => {
      const cle = c.join() + '|' + (q.groupe || ''); if (!lots.has(cle)) lots.set(cle, { n: [], c, g: q.groupe, p: [], i: [] });
      const o = lots.get(cle), ren = new Map(); if (!o.n.includes(q.nom)) o.n.push(q.nom);
      const un = (i) => { if (!ren.has(i)) ren.set(i, o.p.push(q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]) / 3 - 1); return ren.get(i); };
      for (let i = 0; i < q.i.length; i += 3) if (!q.choix || q.choix[i / 3] === k) o.i.push(un(q.i[i]), un(q.i[i + 1]), un(q.i[i + 2]));
      if (!o.i.length) lots.delete(cle);
    });
  }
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
  const [s, , palettes] = session(moteur, code);
  if (format === 'js' || format === '3mf') try { const scene = lireScene(s.exportSceneBytes('glb'), palettes); return format === 'js' ? versFerme(scene, options) : vers3mf(scene); } finally { s.free(); }
  try { return format === 'png' ? s.exportViewPngBytes({ scene: true, size: 640, view: 'iso', labels: false }) : s.exportSceneBytes(format); } finally { s.free(); }
}
