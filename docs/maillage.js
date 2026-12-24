// Points, arêtes et faces : lecture du maillage du moteur et déplacement de sommets.
// Dans le texte : pièce | pull([(x,y,z),…],(dx,dy,dz)) ou pull(top,(dx,dy,dz)). Le moteur ne connaît pas « pull » :
// on fabrique la forme avant cette opération, on déplace ses points ici, puis on lui rend le maillage avec load().
import { lire, morceaux } from './texte.js';
import { lirePeau, OPS_PEAU } from './peau.js';

export const COTES_PULL = { left: [0, -1], right: [0, 1], front: [1, -1], back: [1, 1], bottom: [2, -1], top: [2, 1] };
const sous = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], sca = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unite = (a) => { const l = Math.hypot(...a); return l > 1e-12 ? a.map((x) => x / l) : [0, 0, 0]; };
const taille = (v) => { let m = 0; for (let k = 0; k < 3; k++) { let a = Infinity, b = -Infinity; for (const p of v) { a = Math.min(a, p[k]); b = Math.max(b, p[k]); } m = Math.max(m, b - a); } return m || 1; };

export function lireObj(octets) {
  const v = [], f = [];
  for (const l of new TextDecoder().decode(octets).split('\n')) {
    if (l.startsWith('v ')) v.push(l.slice(2).trim().split(/\s+/).map(Number));
    else if (l.startsWith('f ')) f.push(l.slice(2).trim().split(/\s+/).map((x) => parseInt(x, 10) - 1));
  }
  return { v, f };
}
const ecrireObj = ({ v, f }) => new TextEncoder().encode(v.map((p) => 'v ' + p.map((x) => +x.toFixed(6)).join(' ')).join('\n') + '\n' + f.map((x) => 'f ' + x.map((i) => i + 1).join(' ')).join('\n') + '\n');

// Normale d'un polygone, même un peu gauche (méthode de Newell)
export function normale(v, f) {
  const n = [0, 0, 0];
  f.forEach((i, k) => { const a = v[i], b = v[f[(k + 1) % f.length]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); });
  return unite(n);
}
const estPlan = (v, f, eps) => { const n = normale(v, f), d = sca(n, v[f[0]]); return f.every((i) => Math.abs(sca(n, v[i]) - d) < eps); };

// Coupe un polygone devenu gauche en triangles ; les points déplacés sont détachés d'abord, le reste de la face reste plat
function trianguler(v, face, bouges, eps) {
  const out = [], f = [...face], avant = normale(v, face);
  const oreille = (k) => {
    const n = f.length, a = v[f[(k + n - 1) % n]], b = v[f[k]], c = v[f[(k + 1) % n]], h = croix(sous(b, a), sous(c, b));
    if (sca(h, avant) <= 1e-12) return false;
    return !f.some((i, q) => { if (q === k || q === (k + 1) % n || q === (k + n - 1) % n) return false; const p = v[i]; return [[a, b], [b, c], [c, a]].every(([x, y]) => sca(croix(sous(y, x), sous(p, x)), avant) > 1e-12); });
  };
  const detacher = (k) => { const n = f.length; out.push([f[(k + n - 1) % n], f[k], f[(k + 1) % n]]); f.splice(k, 1); };
  while (f.length > 3 && !estPlan(v, f, eps)) {
    const seul = (i) => { const n = f.length, b = bouges.has(f[i]); return bouges.has(f[(i + n - 1) % n]) !== b && bouges.has(f[(i + 1) % n]) !== b; };
    let k = f.findIndex((_, i) => seul(i) && oreille(i)); if (k < 0) k = f.findIndex((_, i) => oreille(i)); if (k < 0) k = 0;
    detacher(k);
  }
  out.push(f); return out;
}

// Points visés : ceux d'un côté entier, ou les sommets les plus proches des coordonnées données
export function viser(m, cible) {
  const eps = taille(m.v) * 1e-4, pris = new Set();
  if (typeof cible === 'string') {
    const [axe, sens] = COTES_PULL[cible], bord = m.v.reduce((x, p) => Math.max(x, p[axe] * sens), -Infinity);
    m.v.forEach((p, i) => { if (bord - p[axe] * sens < eps) pris.add(i); }); return pris;
  }
  for (const c of cible) {
    let d = Infinity; for (const p of m.v) d = Math.min(d, Math.hypot(...sous(p, c)));
    m.v.forEach((p, i) => { if (Math.hypot(...sous(p, c)) <= d + eps) pris.add(i); });
  }
  return pris;
}
export function deplacerPoints(m, cible, d) {
  const pris = viser(m, cible), eps = taille(m.v) * 1e-5, part = m.v.map((_, i) => (pris.has(i) ? 1 : 0));
  // les points posés le long d'une arête droite suivent ses deux bouts : l'arête reste droite
  for (const [i, a, b, t] of topologie(m).suiveurs) if (!pris.has(i)) { part[i] = (1 - t) * part[a] + t * part[b]; if (part[i]) pris.add(i); }
  const v = m.v.map((p, i) => (part[i] ? p.map((x, k) => x + d[k] * part[i]) : p));
  return { v, f: m.f.flatMap((f) => (f.length > 3 && f.some((i) => pris.has(i)) && !estPlan(v, f, eps) ? trianguler(v, f, pris, eps) : [f])) };
}

const N = '\\s*(-?(?:\\d+\\.?\\d*|\\.\\d+))\\s*', TROIS = new RegExp(`^\\(${N},${N},${N}\\)$`), LISTE = new RegExp(`\\(${N},${N},${N}\\)`, 'g');
export function lirePull(m) {
  const [a, b] = m.args.map((x) => x.txt), nom = (a || '').replace(/["']/g, ''), d = TROIS.exec(b || '');
  const cible = Object.hasOwn(COTES_PULL, nom) ? nom : [...(a || '').matchAll(LISTE)].map((x) => x.slice(1).map(Number));
  if (m.args.length !== 2 || !d || !cible.length || cible.length > 5000 || (typeof cible !== 'string' && /[^\s,[\]]/.test(a.replace(LISTE, '')))) throw new Error('| pull(): expected pull([(x,y,z)],(dx,dy,dz)) or pull(top|bottom|left|right|front|back,(dx,dy,dz))');
  return { cible, d: d.slice(1).map(Number) };
}

// Remplace chaque « … | pull(…) » par un maillage prêt : rend le texte pour le moteur et les fichiers à lui joindre
const RESTE = /^(units|unit|flat|smooth|def)\b/, GARDE = new Set(['color', 'mat', 'material', 'smooth', 'flat']);
const METRES = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254 };
// Remplace chaque « nom = skin(…) | limb(…) … » par la peau calculée en Rust ; les autres opérations restent au moteur
function resoudrePeaux(moteur, code, fichiers, palettes) {
  const m = METRES[(/^\s*units?\(\s*["']?(\w+)/m.exec(code) || [, 'mm'])[1]] || 0.001;
  for (const s of lire(code).filter((x) => x.nom).reverse()) {
    const src = code.slice(s.de, s.a), ms = morceaux(src); if (ms[0].op !== 'skin') continue;
    ms.forEach((x, i) => { x.rang = i; }); const prises = ms.filter((x, i) => !i || OPS_PEAU.has(x.op)), ligne = (p) => code.slice(0, s.de + p).split('\n').length;
    if (ms.some((x) => x.op === 'pull')) throw new Error(`line ${ligne(0)}: | pull(): not on skin`);
    let lu, glb; try { lu = lirePeau(prises); if (!moteur.peau) throw new Error('skin(): unavailable'); glb = moteur.peau(lu.nombres, m); } catch (e) { throw new Error(`line ${ligne(e.morceau ? e.morceau.de : ms[0].de)}: ${e.message}`); }
    const nom = `skin_${fichiers.length}.glb`; fichiers.push([nom, glb]); palettes[s.nom] = lu.palette;
    const vide = '\n'.repeat(src.split('\n').length - 1), reste = ms.filter((x) => !prises.includes(x)).map((x) => ' | ' + src.slice(x.de, x.a).replace(/\s*\n\s*/g, ' ')).join('');
    code = code.slice(0, s.de) + `${s.nom} = load("${nom}")${reste}${vide}` + code.slice(s.a);
  }
  return code;
}
export function resoudre(moteur, code) {
  const fichiers = [], palettes = {}; if (/\bskin\s*\(/.test(code)) code = resoudrePeaux(moteur, code, fichiers, palettes);
  for (let tour = 0; tour < 500 && /\|\s*pull\s*\(/.test(code); tour++) {
    const ins = lire(code), s = ins.find((x) => x.nom && morceaux(code.slice(x.de, x.a)).some((m, i) => i && m.op === 'pull')); if (!s) break;
    const src = code.slice(s.de, s.a), ms = morceaux(src), k = ms.findIndex((m, i) => i && m.op === 'pull');
    let fin = k; while (ms[fin + 1] && ms[fin + 1].op === 'pull') fin++;
    const ligne = (p) => code.slice(0, s.de + p).split('\n').length, vide = (x) => '\n'.repeat(x.split('\n').length - 1);
    // seules les lignes utiles à cette pièce sont recalculées, à leur place, pour garder les numéros de ligne
    const avant = ins.filter((x) => x.de < s.de), utiles = new Set(), besoin = [src.slice(ms[0].de, ms[k - 1].a)];
    while (besoin.length) { const t = besoin.pop().replace(/"[^"]*"|'[^']*'/g, ''); for (const x of avant) if (!utiles.has(x) && (x.nom ? new RegExp(`\\b${x.nom}\\b`).test(t) : RESTE.test(code.slice(x.de, x.a)))) { utiles.add(x); besoin.push(code.slice(x.de, x.a)); } }
    let mini = '', p = 0; for (const x of avant) { mini += vide(code.slice(p, x.de)) + (utiles.has(x) ? code.slice(x.de, x.a) : vide(code.slice(x.de, x.a))); p = x.a; }
    mini += vide(code.slice(p, s.de)) + 'pull_ = ' + src.slice(ms[0].de, ms[k - 1].a);
    const ses = moteur.createSession(); let m;
    try { for (const [n, o] of fichiers) ses.insertAsset(n, o); ses.eval(mini, { unit: 'mm' }); m = lireObj(ses.exportBytes('obj', { part: 'pull_' })); } finally { ses.free(); }
    for (let i = k; i <= fin; i++) { try { const { cible, d } = lirePull(ms[i]); m = deplacerPoints(m, cible, d); } catch (e) { throw new Error(`line ${ligne(ms[i].de)}: ${e.message}`); } }
    const nom = `pull_${fichiers.length}.obj`; fichiers.push([nom, ecrireObj(m)]);
    const couleurs = ms.slice(1, k).filter((x) => GARDE.has(x.op)).map((x) => ' | ' + src.slice(x.de, x.a)).join('');
    code = code.slice(0, s.de) + `${s.nom} = load("${nom}")${vide(src.slice(0, ms[fin].a))}${couleurs}` + code.slice(s.de + ms[fin].a);
  }
  return [code, fichiers, palettes];
}

// Pour l'écran : sommets, arêtes visibles et grandes faces (les facettes d'un même plan sont réunies)
export function topologie({ v, f }) {
  const n = f.map((x) => normale(v, x)), bords = new Map(), eps = taille(v) * 1e-4;
  f.forEach((x, i) => x.forEach((a, k) => { const b = x[(k + 1) % x.length], c = a < b ? a + '_' + b : b + '_' + a; if (!bords.has(c)) bords.set(c, { a, b, f: [] }); bords.get(c).f.push(i); }));
  const plan = (i, j) => sca(n[i], n[j]) > 0.99995 && Math.abs(sca(n[i], sous(v[f[j][0]], v[f[i][0]]))) < eps;
  const voisins = f.map(() => []), aretes = [];
  for (const { a, b, f: g } of bords.values()) { if (g.length === 2 && plan(g[0], g[1])) { voisins[g[0]].push(g[1]); voisins[g[1]].push(g[0]); } else aretes.push([a, b]); }
  // Le moteur sème des points au milieu des arêtes droites : on ne montre que les vrais bouts
  const liens = new Map(); for (const [a, b] of aretes) { for (const [x, y] of [[a, b], [b, a]]) { if (!liens.has(x)) liens.set(x, []); liens.get(x).push(y); } }
  const droit = (i) => { const l = liens.get(i); return l.length === 2 && sca(unite(sous(v[l[0]], v[i])), unite(sous(v[l[1]], v[i]))) < -0.999999; };
  const bouts = [...liens.keys()].filter((i) => !droit(i)), longues = [], suiveurs = [];
  for (const a of bouts) for (const debut of liens.get(a)) {
    const rang = []; let avant = a, i = debut; while (droit(i)) { rang.push(i); const l = liens.get(i), suite = l[0] === avant ? l[1] : l[0]; avant = i; i = suite; }
    if (a > i || (a === i && !rang.length)) continue; longues.push([a, i]); const L = Math.hypot(...sous(v[i], v[a])) || 1; for (const q of rang) suiveurs.push([q, a, i, Math.hypot(...sous(v[q], v[a])) / L]);
  }
  const vrai = new Set(bouts);
  const face = new Array(f.length).fill(-1), faces = [];
  f.forEach((_, i) => { if (face[i] >= 0) return; const k = faces.length, pile = [i], pts = new Set(), membres = []; face[i] = k; while (pile.length) { const j = pile.pop(); membres.push(j); f[j].forEach((q) => pts.add(q)); for (const w of voisins[j]) if (face[w] < 0) { face[w] = k; pile.push(w); } } faces.push({ pts: [...pts].filter((q) => vrai.has(q)), membres, n: n[i] }); });
  return { v, f, aretes: longues, faces, points: bouts, suiveurs };
}
