// La peau : membres, boules et peinture fondus en une seule surface colorée. Le calcul est en Rust (dossier peau/).
// Dans le texte : chien = skin(detail=64,fur=.4) | bone((x,y,z),(rx,ry,rz)) | limb([(x,y,z,r),…],(r,v,b)) | ball(…) | carve(…) | paint(…)
export const OPS_PEAU = new Set(['bone', 'limb', 'ball', 'carve', 'paint']);
const ATTENDU = {
  skin: 'skin(detail=64,fur=0)', bone: 'bone((x,y,z),(rx,ry,rz))', limb: 'limb([(x,y,z,r),(x,y,z,r)],(r,g,b))',
  ball: 'ball((x,y,z),(rx,ry,rz),(r,g,b))', carve: 'carve([(x,y,z,r)],(r,g,b))', paint: 'paint([(x,y,z,r)],(r,g,b))',
};
const ERREURS = { 1: 'expected numbers', 2: 'too many shapes', 3: 'nothing to join', 4: 'too detailed' };

// Lit des nombres et des listes, rien d'autre : aucun calcul, aucun nom
function valeur(t) {
  let i = 0; const blanc = () => { while (/\s/.test(t[i] || '')) i++; };
  const un = (prof) => {
    blanc(); if (prof > 3) throw new Error();
    if (t[i] === '(' || t[i] === '[') {
      const fin = t[i++] === '(' ? ')' : ']', l = [];
      for (;;) { blanc(); if (t[i] === fin) { i++; return l; } l.push(un(prof + 1)); blanc(); if (t[i] === ',') i++; else if (t[i] !== fin) throw new Error(); }
    }
    const m = /^[-+]?(\d+\.?\d*|\.\d+)(e-?\d+)?/i.exec(t.slice(i, i + 40)); if (!m) throw new Error(); i += m[0].length; return Number(m[0]);
  };
  const v = un(0); blanc(); if (i < t.length) throw new Error(); return v;
}
const estPoint = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

// Traduit la suite d'opérations en nombres pour le Rust ; rend aussi les couleurs employées
export function lirePeau(ms) {
  const [tete, ...ops] = ms, reglages = {}, palette = [];
  const refuser = (m) => { const e = new Error(`${m === tete ? '' : '| '}${m.op}(): expected ${ATTENDU[m.op]}${m.rang ? ` #${m.rang}` : ''}`); e.morceau = m; throw e; };
  const trier = (m) => { // valeurs dans l'ordre, options nommées, mot sym
    const v = [], o = {};
    for (const { txt } of m.args) {
      const k = /^([a-z]+)\s*=\s*([\s\S]+)$/.exec(txt);
      try { if (txt === 'sym') o.sym = 1; else if (k) { o[k[1]] = valeur(k[2]); if (k[1] !== 'rot' && !(Number.isFinite(o[k[1]]) && o[k[1]] >= 0)) throw new Error(); } else v.push(valeur(txt)); } catch { refuser(m); }
    }
    return [v, o];
  };
  const [v0, o0] = trier(tete); if (v0.length) refuser(tete); Object.assign(reglages, o0);
  const n = [Math.min(160, reglages.detail || 64), reglages.fur || 0]; let os = [0, 0, 0], rot = [0, 0, 0], derniere = [0.6, 0.6, 0.6];
  for (const m of ops) {
    const [v, o] = trier(m);
    if (m.op === 'bone') { if (!estPoint(v[0], 3) || (v[1] !== undefined && !estPoint(v[1], 3)) || v.length > 2) refuser(m); os = v[0]; rot = v[1] || [0, 0, 0]; continue; }
    let boule = m.op === 'ball', d, c;
    if (!boule && m.op !== 'limb' && estPoint(v[0], 3)) boule = true; // carve et paint acceptent aussi une boule
    if (boule) {
      const r = typeof v[1] === 'number' ? [v[1], v[1], v[1]] : v[1], a = o.rot || [0, 0, 0]; c = v[2];
      if (!estPoint(v[0], 3) || !estPoint(r, 3) || !estPoint(a, 3) || r.some((x) => x <= 0) || v.length > 3) refuser(m); d = [...v[0], ...r, ...a];
    } else {
      const l = estPoint(v[0], 4) ? [v[0]] : v[0]; c = v[1];
      if (!Array.isArray(l) || !l.length || l.length > 60 || !l.every((p) => estPoint(p, 4) && p[3] > 0) || v.length > 2) refuser(m); d = l.flat();
    }
    if (c === undefined) c = derniere; else if (!estPoint(c, 3) || c.some((x) => x < 0 || x > 1)) refuser(m);
    if (m.op !== 'carve') derniere = c; if (!palette.some((p) => p.join() === c.join())) palette.push(c);
    const petit = boule ? Math.min(...d.slice(3, 6)) : Math.min(...d.filter((_, i) => i % 4 === 3));
    const genre = { limb: 0, ball: 1, carve: boule ? 5 : 2, paint: boule ? 4 : 3 }[m.op], creux = m.op === 'carve';
    n.push(genre, d.length, o.blend ?? petit * (creux ? 0.3 : 0.9), o.soft ?? petit * (m.op === 'limb' || boule && genre === 1 ? 0.3 : 0.25), o.fur ?? 1, ...c, o.sym ? 1 : 0, ...os, ...rot, ...d);
  }
  return { nombres: new Float32Array(n), palette };
}

// Charge le module Rust ; source : adresse du fichier, ou ses octets
export async function chargerPeau(source) {
  const m = source instanceof URL ? await WebAssembly.compileStreaming(fetch(source)).catch(async () => WebAssembly.compile(await (await fetch(source)).arrayBuffer())) : await WebAssembly.compile(source);
  const { exports: x } = await WebAssembly.instantiate(m, {}), garde = new Map();
  return (nombres, echelle) => {
    const cle = echelle + ':' + nombres.join(); if (garde.has(cle)) return garde.get(cle);
    const p = x.reserver(nombres.length); new Float32Array(x.memory.buffer, p, nombres.length).set(nombres);
    const r = x.fondre(p, nombres.length, echelle), [a, n] = new Int32Array(x.memory.buffer, r, 2);
    const octets = n > 0 ? new Uint8Array(x.memory.buffer, a, n).slice() : null; x.rendre(r);
    if (!octets) throw new Error(`skin(): ${ERREURS[-n] || ERREURS[1]}`);
    garde.set(cle, octets); if (garde.size > 6) garde.delete(garde.keys().next().value); // une retouche ailleurs ne recalcule pas la peau
    return octets;
  };
}
