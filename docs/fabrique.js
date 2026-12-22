// Du texte à la 3D. Commun au site (dans moteur.js) et à l'outil en ligne de commande.
const FORMATS = ['glb', 'stl', 'step', '3mf', 'png'];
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

export function exporter(moteur, code, format) {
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
  try { return format === 'png' ? s.exportViewPngBytes({ scene: true, size: 640, view: 'iso', labels: false }) : s.exportSceneBytes(format); } finally { s.free(); }
}
