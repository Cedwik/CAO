// Lecture et retouche du texte d'une pièce. La souris et l'IA modifient ce même texte.
// On retouche seulement les morceaux concernés : commentaires et mise en page restent intacts.

const RANGEMENT = new Set(['color', 'mat', 'material', 'smooth', 'flat', 'group', 'pivot']); // sans effet sur la forme
const PLACEMENT = new Set(['move', 'translate', 'rot', 'rotate']);
const NOMBRE = /^-?(\d+\.?\d*|\.\d+)$/;

export const nb = (v) => { const s = String(+(+v).toFixed(4)); return s === '-0' ? '0' : s.replace(/^(-?)0\./, '$1.'); };

// Parcourt le texte hors chaînes et commentaires ; f(caractère, position, profondeur) ; true pour arrêter.
function parcourir(t, de, f) {
  let prof = 0, guil = '';
  for (let i = de; i < t.length; i++) {
    const c = t[i];
    if (guil) { if (c === '\\') i++; else if (c === guil) guil = ''; continue; }
    if (c === '"' || c === "'") { guil = c; continue; }
    if (c === '#') { while (i + 1 < t.length && t[i + 1] !== '\n') i++; continue; }
    if (c === ')' || c === ']' || c === '}') prof--;
    if (f(c, i, prof)) return i;
    if (c === '(' || c === '[' || c === '{') prof++;
  }
  return t.length;
}

// Découpe en instructions : { nom, de, a } (nom = null pour units(...), del(...), etc.)
export function lire(t) {
  const out = [];
  let i = 0;
  while (i < t.length) {
    if (/\s/.test(t[i])) { i++; continue; }
    if (t[i] === '#') { while (i < t.length && t[i] !== '\n') i++; continue; }
    const fin = parcourir(t, i, (c, k, prof) => c === '\n' && prof <= 0 && !/^(\s*(#[^\n]*)?\n)*\s*\|/.test(t.slice(k + 1)));
    let a = fin;
    while (a > i && /\s/.test(t[a - 1])) a--;
    const m = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(t.slice(i, a));
    out.push({ nom: m ? m[1] : null, de: i, a });
    i = Math.max(fin, i + 1);
  }
  return out;
}

const trouver = (t, nom) => lire(t).filter((s) => s.nom === nom).pop();
export const source = (t, nom) => { const s = trouver(t, nom); return s ? t.slice(s.de, s.a) : ''; };

// Morceaux séparés par « | » : [{ op, de, a, args:[{de,a,txt}] }]
export function morceaux(src) {
  const out = [], bords = [src.indexOf('=') + 1];
  parcourir(src, bords[0], (c, i, prof) => { if (c === '|' && prof === 0) bords.push(i + 1); return false; });
  bords.forEach((de, k) => {
    let a = k + 1 < bords.length ? bords[k + 1] - 1 : src.length;
    while (de < a && /\s/.test(src[de])) de++;
    // un commentaire en fin de morceau n'en fait pas partie
    let vrai = de;
    parcourir(src.slice(0, a), de, (c, i) => { if (!/\s/.test(c)) vrai = i + 1; return false; });
    const guil = /["']\s*\)?\s*$/.test(src.slice(de, a)) ? a : vrai;
    a = Math.max(vrai, Math.min(guil, a));
    while (a > de && /\s/.test(src[a - 1])) a--;
    const m = /^([A-Za-z_]\w*)\s*\(/.exec(src.slice(de, a));
    const args = [];
    if (m) {
      const p0 = de + m[0].length, virg = [p0];
      const f = parcourir(src, p0, (c, i, prof) => { if (c === ',' && prof === 0) virg.push(i + 1); return prof < 0; });
      if (f > p0) virg.forEach((d, j) => {
        let e = j + 1 < virg.length ? virg[j + 1] - 1 : f;
        while (d < e && /\s/.test(src[d])) d++;
        while (e > d && /\s/.test(src[e - 1])) e--;
        args.push({ de: d, a: e, txt: src.slice(d, e) });
      });
    }
    out.push({ op: m ? m[1] : null, de, a, args });
  });
  return out;
}

const couper = (s, de, a, par) => s.slice(0, de) + par + s.slice(a);
function changer(t, nom, f) {
  const s = trouver(t, nom);
  if (!s) throw new Error(`Pièce « ${nom} » introuvable dans le texte.`);
  return couper(t, s.de, s.a, f(t.slice(s.de, s.a)));
}
const sepDe = (src) => (/\n(\s*)\|/.exec(src) ? '\n' + /\n(\s*)\|/.exec(src)[1] + '| ' : ' | ');
const apres = (src, m, op) => couper(src, m.a, m.a, sepDe(src) + op);

// Indice du dernier morceau qui façonne la pièce (avant déplacements, rotations et couleur)
function finForme(ms) {
  let i = ms.length - 1;
  while (i > 0 && (RANGEMENT.has(ms[i].op) || PLACEMENT.has(ms[i].op))) {
    if (ms[i].op === 'rot' && ms[i - 1].op === 'extrude') break; // retour d'une extrusion de côté : fait partie de la forme
    i--;
  }
  return i;
}
// Où insérer une opération : avant le déplacement final si la pièce est seulement déplacée, sinon à la fin.
function endroit(ms) {
  const f = deplacementFinal(ms), k = finForme(ms), nu = ms.slice(k + 1).every((m) => RANGEMENT.has(m.op));
  if (f && f.i === k + 1) return { m: ms[k], v: f.v };
  return { m: nu ? ms[k] : ms[ms.length - 1], v: [0, 0, 0] };
}
// Le déplacement final, s'il est écrit en nombres simples
function deplacementFinal(ms) {
  let i = ms.length - 1;
  while (i > 0 && RANGEMENT.has(ms[i].op)) i--;
  const m = ms[i];
  return i > 0 && m.op === 'move' && m.args.length === 3 && m.args.every((x) => NOMBRE.test(x.txt)) ? { i, m, v: m.args.map((x) => +x.txt) } : null;
}

export function deplacer(t, nom, d) {
  if (d.every((v) => Math.abs(v) < 1e-6)) return t;
  return changer(t, nom, (src) => {
    const ms = morceaux(src), f = deplacementFinal(ms);
    if (!f) return apres(src, ms[ms.length - 1], `move(${d.map(nb).join(',')})`);
    const v = f.v.map((x, i) => x + d[i]);
    if (v.every((x) => Math.abs(x) < 1e-6)) return couper(src, ms[f.i - 1].a, f.m.a, '');
    return couper(src, f.m.de, f.m.a, `move(${v.map(nb).join(',')})`);
  });
}

// Tourne autour du centre c de la pièce ; axe 0, 1 ou 2
export function tourner(t, nom, axe, deg, c) {
  const r = [0, 0, 0]; r[axe] = deg;
  return changer(t, nom, (src) => {
    const ms = morceaux(src), f = deplacementFinal(ms);
    if (f && f.v.every((v, i) => Math.abs(v - c[i]) < 1e-3)) {
      const av = ms[f.i - 1];
      if (av.op === 'rot' && av.args.length === 3 && av.args.every((x, i) => (i === axe ? NOMBRE.test(x.txt) : +x.txt === 0))) {
        const total = (+av.args[axe].txt + deg) % 360; r[axe] = total;
        return total ? couper(src, av.de, av.a, `rot(${r.map(nb).join(',')})`) : couper(src, ms[f.i - 2].a, av.a, '');
      }
      return apres(src, av, `rot(${r.map(nb).join(',')})`);
    }
    const sep = sepDe(src);
    const ops = [`rot(${r.map(nb).join(',')})`];
    if (c.some((v) => Math.abs(v) > 1e-3)) { ops.unshift(`move(${c.map((v) => nb(-v)).join(',')})`); ops.push(`move(${c.map(nb).join(',')})`); }
    return apres(src, ms[ms.length - 1], ops.join(sep));
  });
}

export function colorer(t, nom, rgb) {
  const op = `color(${rgb.map((v) => nb(Math.round(v * 100) / 100)).join(',')})`;
  return changer(t, nom, (src) => {
    const ms = morceaux(src), m = ms.slice(1).filter((x) => x.op === 'color').pop();
    return m ? couper(src, m.de, m.a, op) : apres(src, ms[ms.length - 1], op);
  });
}

export function arrondir(t, nom, bords, r) {
  return changer(t, nom, (src) => {
    const ms = morceaux(src);
    const i = ms.findIndex((x, k) => k > 0 && x.op === 'bevel' && x.args[0] && x.args[0].txt.replace(/["']/g, '') === bords);
    const op = `bevel(${bords},${nb(r)},segs=4)`;
    if (i > 0) return r > 0 ? couper(src, ms[i].de, ms[i].a, op) : couper(src, ms[i - 1].a, ms[i].a, '');
    return r > 0 ? apres(src, ms[finForme(ms)], op) : src;
  });
}
export function rayonArrondi(src, bords) {
  const m = morceaux(src).slice(1).find((x) => x.op === 'bevel' && x.args[0] && x.args[0].txt.replace(/["']/g, '') === bords);
  return m && m.args[1] && NOMBRE.test(m.args[1].txt) ? +m.args[1].txt : 0;
}

// Trou traversant ; p = point touché, axe = x, y ou z, long = longueur du foret
export function percer(t, nom, p, axe, r, long) {
  return changer(t, nom, (src) => {
    const { m, v } = endroit(morceaux(src));
    return apres(src, m, `cut(cyl(${nb(r)},${nb(long)}${axe === 'z' ? '' : ',axis=' + axe}),at=[(${p.map((x, i) => nb(x - v[i])).join(',')})])`);
  });
}

// Tire (d > 0) ou pousse (d < 0) les faces tournées vers un axe. Le moteur ne connaît que dessus et dessous :
// pour un côté, on couche la pièce, on extrude, on la relève.
const COTES = { '0+': ['0,-90,0', '0,90,0'], '0-': ['0,90,0', '0,-90,0'], '1+': ['90,0,0', '-90,0,0'], '1-': ['-90,0,0', '90,0,0'] };
export function extruder(t, nom, axe, sens, d) {
  return changer(t, nom, (src) => {
    const ms = morceaux(src), { m } = endroit(ms), i = ms.indexOf(m), txt = (k) => (ms[k] ? src.slice(ms[k].de, ms[k].a) : '');
    const c = COTES[axe + (sens > 0 ? '+' : '-')], face = axe === 2 && sens < 0 ? 'bottom' : 'top', k = c ? i - 1 : i;
    // même face que la fois d'avant : on allonge au lieu d'empiler
    if (ms[k] && ms[k].op === 'extrude' && ms[k].args.length === 2 && ms[k].args[0].txt === face && NOMBRE.test(ms[k].args[1].txt) && (!c || (txt(i) === `rot(${c[1]})` && txt(k - 1) === `rot(${c[0]})`))) {
      const v = +ms[k].args[1].txt + d;
      if (Math.abs(v) > 1e-6) return couper(src, ms[k].args[1].de, ms[k].args[1].a, nb(v));
      return couper(src, ms[c ? k - 2 : k - 1].a, ms[i].a, '');
    }
    const op = `extrude(${face},${nb(d)})`;
    return apres(src, m, c ? [`rot(${c[0]})`, op, `rot(${c[1]})`].join(sepDe(src)) : op);
  });
}

// Déplace des points de la pièce (en coordonnées du tapis). cible : liste de points, ou un côté entier (top, left…)
export function tirerPoints(t, nom, cible, d) {
  const ecrire = (c, v) => `pull(${typeof c === 'string' ? c : `[${c.map((p) => `(${p.map(nb).join(',')})`).join(',')}]`},(${v.map(nb).join(',')}))`;
  return changer(t, nom, (src) => {
    const ms = morceaux(src); let i = ms.length - 1; while (i > 0 && RANGEMENT.has(ms[i].op)) i--;
    const m = ms[i], neuf = ecrire(cible, d);
    if (i && m.op === 'pull' && m.args.length === 2) { // mêmes points que la fois d'avant : on allonge au lieu d'empiler
      const lus = (x) => [...x.matchAll(/\(([^()]*)\)/g)].map((y) => y[1].split(',').map(Number)), d0 = lus(m.args[1].txt)[0], a = m.args[0].txt.replace(/["']/g, '');
      const avant = typeof cible === 'string' ? (a === cible ? cible : null) : /^\[/.test(a) ? lus(a) : null;
      const cle = (l) => l.map((p) => p.map((x) => x.toFixed(2)).join()).sort().join(' ');
      if (d0 && avant && (typeof cible === 'string' || cle(avant.map((p) => p.map((x, k) => x + d0[k]))) === cle(cible))) {
        const v = d0.map((x, k) => x + d[k]);
        return v.every((x) => Math.abs(x) < 1e-6) ? couper(src, ms[i - 1].a, m.a, '') : couper(src, m.de, m.a, ecrire(avant, v));
      }
    }
    return apres(src, m, neuf);
  });
}

// Coupe à la cote v de l'axe ; garder = -1 (dessous, gauche, devant), 1 (l'autre côté) ou 0 (les deux)
export function trancher(t, nom, axe, v, garder) {
  const moitie = (s, n, cote) => changer(s, n, (src) => {
    const { m, v: dep } = endroit(morceaux(src)), dir = [0, 0, 0]; dir[axe] = -cote;
    return apres(src, m, `bisect((${dir.join(',')}),${nb(-cote * (v - dep[axe]))})`);
  });
  if (garder) return moitie(t, nom, garder);
  let n; [t, n] = dupliquer(t, nom, [0, 0, 0]);
  return moitie(moitie(t, nom, -1), n, 1);
}

// Une opération présente au plus une fois (shell, subsurf) ; texte vide pour l'enlever
export function regler(t, nom, op, texteOp) {
  return changer(t, nom, (src) => {
    const ms = morceaux(src), i = ms.findIndex((m, k) => k > 0 && m.op === op);
    if (i > 0) return texteOp ? couper(src, ms[i].de, ms[i].a, texteOp) : couper(src, ms[i - 1].a, ms[i].a, '');
    return texteOp ? apres(src, endroit(ms).m, texteOp) : src;
  });
}
export const argument = (src, op, k) => { const m = morceaux(src).slice(1).find((x) => x.op === op); return m && m.args[k] ? m.args[k].txt : ''; };

// En ligne : n exemplaires espacés de d. En cercle : autour du centre du tapis.
export function repeter(t, nom, n, d) {
  return changer(t, nom, (src) => {
    const ms = morceaux(src);
    return d ? apres(src, endroit(ms).m, `array(${n},(${d.map(nb).join(',')}))`) : apres(src, ms[ms.length - 1], `radial(${n},r=0)`);
  });
}

// Agrandit (k) ou tourne autour de Z (deg) toutes les pièces d'un coup
export function ensemble(t, liste, k, deg) {
  // une pièce construite à partir d'une autre (« botte_d = botte_g | scale(-1,1,1) ») grandit déjà avec elle
  const reste = [], cite = (n) => liste.filter((x) => x !== n && new RegExp(`\\b${x}\\b(?!\\s*=)`).test(source(t, n).slice(n.length).replace(/"[^"]*"/g, '')));
  for (const n of liste) {
    const c = cite(n); if (!c.length) { reste.push(n); continue; }
    const ms = morceaux(source(t, n)), miroir = c.length === 1 && source(t, n).slice(ms[0].de, ms[0].a) === c[0] && !cite(c[0]).length && ms.slice(1).every((m) => RANGEMENT.has(m.op) || (m.op === 'scale' && (k || m.args.map((x) => x.txt).join() === '-1,1,1')));
    if (!miroir) throw new Error(`« ${n} » est construite à partir d'une autre pièce visible : l'ensemble ne peut pas être transformé d'un coup.`);
    if (deg && ms.some((m) => m.op === 'scale')) t = changer(t, n, (src) => { const m = morceaux(src).find((x) => x.op === 'scale'); return couper(src, m.de, m.a, `rot(0,0,${nb(-deg)}) | scale(-1,1,1) | rot(0,0,${nb(deg)})`); });
  }
  for (const n of reste) t = changer(t, n, (src) => {
    const ms = morceaux(src), m = ms[ms.length - 1], a = m.args.map((x) => +x.txt);
    if (k && m.op === 'scale' && a.length === 3 && a[0] === a[1] && a[1] === a[2]) { const v = nb(a[0] * k); return couper(src, ...(v === '1' ? [ms[ms.length - 2].a, m.a, ''] : [m.de, m.a, `scale(${v},${v},${v})`])); }
    if (deg && m.op === 'rot' && a.length === 3 && !a[0] && !a[1]) { const v = (a[2] + deg) % 360; return couper(src, ...(v ? [m.de, m.a, `rot(0,0,${nb(v)})`] : [ms[ms.length - 2].a, m.a, ''])); }
    return apres(src, m, k ? `scale(${nb(k)},${nb(k)},${nb(k)})` : `rot(0,0,${nb(deg)})`);
  });
  const c = Math.cos(deg * Math.PI / 180), i = Math.sin(deg * Math.PI / 180); // les articulations suivent
  return groupes(t, (g) => g.replace(/pivot\s*=\s*\(([-\d.]+),\s*([-\d.]+),\s*([-\d.]+)\)/, (_, x, y, z) => `pivot=(${(k ? [x * k, y * k, z * k] : [x * c - y * i, x * i + y * c, +z]).map(nb).join(',')})`));
}

// Dimensions modifiables, quand la forme de départ est écrite en nombres simples
const MESURES = {
  box: ['Largeur X', 'Profondeur Y', 'Hauteur Z'], cyl: ['Rayon', 'Hauteur'], cone: ['Rayon bas', 'Rayon haut', 'Hauteur'],
  sphere: ['Rayon'], torus: ['Grand rayon', 'Épaisseur'], pipe: ['Rayon ext.', 'Rayon int.', 'Hauteur'],
};
const HAUTEUR = { box: [2, 0.5], cyl: [1, 0.5], cone: [2, 0.5], sphere: [0, 1], torus: [1, 1], pipe: [2, 0.5] };
export function mesures(src) {
  const m = morceaux(src)[0];
  if (m.op === 'extrude2d' && m.args.length > 2 && m.args[1].txt === '0' && NOMBRE.test(m.args[2].txt)) return [{ nom: 'Hauteur', val: +m.args[2].txt, k: 2 }];
  const noms = MESURES[m.op];
  if (!noms || m.args.length < noms.length || !noms.every((_, k) => NOMBRE.test(m.args[k].txt))) return [];
  return noms.map((nom, k) => ({ nom, val: +m.args[k].txt, k }));
}
export function mesurer(t, nom, k, val) {
  let dz = 0;
  t = changer(t, nom, (src) => {
    const ms = morceaux(src), m = ms[0], h = HAUTEUR[m.op];
    if (h && h[0] === k && !ms.some((x) => x.op === 'rot')) dz = (val - +m.args[k].txt) * h[1]; // la base reste à la même hauteur
    return couper(src, m.args[k].de, m.args[k].a, nb(val));
  });
  return deplacer(t, nom, [0, 0, dz]);
}

export const noms = (t) => lire(t).map((s) => s.nom).filter(Boolean);
export function nomLibre(t, base) {
  const pris = new Set(noms(t)), b = base.replace(/\d+$/, '');
  let i = 1; while (pris.has(b + i)) i++;
  return b + i;
}
export const ajouter = (t, ligne) => (t.trim() ? t.replace(/\s*$/, '\n') : '') + ligne + '\n';
export function dupliquer(t, nom, d) {
  const n = nomLibre(t, nom);
  t = ajouter(t, source(t, nom).replace(/^\w+/, n));
  return [deplacer(t, n, d), n];
}
export function supprimer(t, nom) {
  for (const s of lire(t).filter((x) => x.nom === nom).reverse()) t = couper(t, s.de, t[s.a] === '\n' ? s.a + 1 : s.a, '');
  return groupes(t, (g) => g.replace(new RegExp(`,\\s*"${nom}"|"${nom}"\\s*,?\\s*`), ''), nom);
}
// Les groupes articulés, group("bras",["manche","gant"],pivot=(x,y,z)), citent les pièces entre guillemets
function groupes(t, f, nom) {
  for (const s of lire(t).reverse()) {
    const src = t.slice(s.de, s.a), m = /^group\(\s*"[^"]*"\s*,\s*\[/.exec(src); if (!m || (nom && !src.slice(m[0].length).includes(`"${nom}"`))) continue;
    const neuf = m[0] + f(src.slice(m[0].length));
    t = /\[\s*\]/.test(neuf) ? couper(t, s.de, t[s.a] === '\n' ? s.a + 1 : s.a, '') : couper(t, s.de, s.a, neuf);
  }
  return t;
}
export function renommer(t, de, a) {
  if (!/^[A-Za-z_]\w*$/.test(a)) throw new Error('Nom : lettres sans accent, chiffres et _ seulement.');
  if (noms(t).includes(a)) throw new Error(`Le nom « ${a} » est déjà pris.`);
  const pos = [], re = new RegExp(`^${de}\\b(?!\\s*=[^=])`);
  const tetes = new Set(lire(t).filter((s) => s.nom === de).map((s) => s.de));
  parcourir(t, 0, (c, i) => { if (tetes.has(i) || (!/[\w.]/.test(t[i - 1] || ' ') && re.test(t.slice(i, i + de.length + 40)))) pos.push(i); return false; });
  for (const i of pos.reverse()) t = couper(t, i, i + de.length, a);
  return groupes(t, (g) => g.replace(`"${de}"`, `"${a}"`), de);
}

// a | add(b) ou a | cut(b) ; b devient une forme cachée placée juste avant a
export function combiner(t, a, b, op) {
  let cache = '_' + b, i = 2;
  while (noms(t).includes(cache)) cache = '_' + b + i++;
  t = renommer(t, b, cache);
  const ligne = source(t, cache);
  t = supprimer(t, cache);
  const s = trouver(t, a);
  t = couper(t, s.de, s.de, ligne + '\n');
  return changer(t, a, (src) => { const ms = morceaux(src); return apres(src, ms[ms.length - 1], `${op}(${cache})`); });
}

// Retouche courte : « gilet | color(.7,.2,.1) | move(0,0,2) ». scale et rot se font autour de la pièce.
const SUR_FORME = new Set(['inset', 'smooth', 'flat']);
const vecteur = (m, d) => (m.args.length === 1 && NOMBRE.test(m.args[0].txt) && d === undefined ? Array(3).fill(+m.args[0].txt) : m.args.length === 3 && m.args.every((x) => NOMBRE.test(x.txt)) ? m.args.map((x) => +x.txt) : null);
function retoucher(t, nom, ops, bornes) {
  const src = `${nom} = 0 | ${ops}`, b = bornes[nom];
  for (const m of morceaux(src).slice(1)) {
    const op = src.slice(m.de, m.a), fin = () => { t = changer(t, nom, (x) => { const ms = morceaux(x); return apres(x, ms[ms.length - 1], op); }); };
    if (!m.op) throw new Error(`Retouche illisible : ${op.slice(0, 60)}`);
    const v = vecteur(m), n = m.args.slice(0, 3).map((x) => +x.txt), arete = m.args[0] && m.args[0].txt.replace(/["']/g, '');
    if (m.op === 'color' && n.length === 3 && n.every(Number.isFinite)) t = colorer(t, nom, n);
    else if (m.op === 'move' && v) { t = deplacer(t, nom, v); if (b) for (const k of ['min', 'max']) b[k] = b[k].map((x, i) => x + v[i]); } else if (m.op === 'scale' && v && b) {
      const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]]; // le dessous ne bouge pas
      fin(); t = deplacer(t, nom, c.map((x, i) => x * (1 - v[i])));
      for (const k of ['min', 'max']) b[k] = b[k].map((x, i) => c[i] + (x - c[i]) * v[i]);
    } else if (m.op === 'rot' && v && b) v.forEach((deg, i) => { if (deg) t = tourner(t, nom, i, deg, b.min.map((x, k) => (x + b.max[k]) / 2)); });
    else if (m.op === 'bevel' && /^\w+$/.test(arete) && morceaux(source(t, nom)).some((x, k) => k && x.op === 'bevel' && x.args[0].txt.replace(/["']/g, '') === arete)) t = arrondir(t, nom, arete, n[1]);
    else if (m.op === 'bevel' || m.op === 'shell' || m.op === 'subsurf') t = m.op === 'bevel' ? changer(t, nom, (x) => apres(x, endroit(morceaux(x)).m, op)) : regler(t, nom, m.op, op);
    else if (SUR_FORME.has(m.op)) t = changer(t, nom, (x) => apres(x, endroit(morceaux(x)).m, op));
    else fin(); // add, cut, extrude… : dans le repère du tapis
  }
  return t;
}

// Réponse d'une IA : bloc de code éventuel, lignes nouvelles ou changées, retouches courtes, « del nom » pour supprimer
export function fusionner(t, reponse, pieces = {}) {
  const blocs = [...reponse.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const r = (blocs.length ? blocs.join('\n') : reponse).replace(/\r/g, ''), bornes = structuredClone(pieces);
  const bilan = { ajoutees: 0, changees: 0, supprimees: 0 };
  const COURT = /^([A-Za-z_]\w*)\s*(?:\|\s*|\s)([a-z_]\w*\s*\([\s\S]*)$/;
  const ins = lire(r), connus = new Set(noms(t)); ins.forEach((s) => { if (s.nom) connus.add(s.nom); });
  const court = (src) => { const m = COURT.exec(src); return m && m[1] !== 'del' && connus.has(m[1]) ? m : null; };
  if (!ins.some((s) => { const src = r.slice(s.de, s.a); return s.nom || court(src) || /^(del\b|units\s*\(|group\s*\()/.test(src); })) throw new Error('Aucune ligne « nom = forme » trouvée dans la réponse.');
  const vus = new Set();
  for (const s of ins) {
    const src = r.slice(s.de, s.a), del = /^del\b[\s("']*(\w+)[\s)"']*$/.exec(src);
    if (del) { if (noms(t).includes(del[1])) { t = supprimer(t, del[1]); bilan.supprimees++; } continue; }
    if (/^units\s*\(/.test(src)) {
      const u = lire(t).find((x) => /^units\s*\(/.test(t.slice(x.de, x.a)));
      t = u ? couper(t, u.de, u.a, src) : src + '\n' + t; continue;
    }
    const g = /^group\(\s*"([^"]*)"/.exec(src);
    if (g) { // un groupe du même nom est remplacé
      const x = lire(t).find((y) => t.slice(y.de, y.a).replace(/\s/g, '').startsWith(`group("${g[1]}"`));
      t = x ? couper(t, x.de, x.a, src) : ajouter(t, src); continue;
    }
    if (!s.nom) {
      const c = court(src);
      if (c) { t = retoucher(t, c[1], c[2], bornes); bilan.changees++; } else if (!t.includes(src)) t = ajouter(t, src);
      continue;
    }
    if (!vus.has(s.nom) && trouver(t, s.nom)) { if (source(t, s.nom) !== src) { t = changer(t, s.nom, () => src); delete bornes[s.nom]; bilan.changees++; } } else { t = ajouter(t, src); bilan.ajoutees++; }
    vus.add(s.nom);
  }
  return [t, bilan];
}

// La réponse est-elle un nouveau dessin complet, à poser sur un tapis vide ? Beaucoup de lignes neuves, peu de noms repris
export function dessinEntier(t, reponse) {
  const blocs = [...reponse.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]), n = new Set(noms(blocs.length ? blocs.join('\n') : reponse)), a = new Set(noms(t));
  const repris = [...n].filter((x) => a.has(x)).length;
  return a.size > 0 && n.size >= 20 && repris < a.size && repris < n.size / 2 && !/^\s*del\b/m.test(reponse);
}

// Ce qui a changé entre deux textes, sous la forme qu'une IA comprend (lignes nouvelles ou changées, del)
export function differences(avant, apres_) {
  const ins = (t) => lire(t).map((s) => ({ nom: s.nom, src: t.slice(s.de, s.a) }));
  const A = new Set(ins(avant).map((s) => s.src)), reste = new Set(noms(apres_));
  return [...ins(apres_).filter((s) => !A.has(s.src)).map((s) => s.src), ...[...new Set(noms(avant))].filter((n) => !reste.has(n)).map((n) => 'del ' + n)].join('\n');
}

// Le guide à la carte : la base toujours, les autres parties seulement si le sujet s'y prête
const SUJETS = {
  PEAU: /skin\(/,
  FIGURINE: /figurin|personnag|bonhomme|perso\b|nain|elfe|héros|heros|fermi|robot|monstre|dragon|statu|t[êe]te|visage|casque|chapeau|barbe|chien|chat|cheval|chevalier|sorci|pirate|\broi\b|reine|prince|mage|magicien|soldat|guerri|viking|gobelin|\borc|ogre|\bf[ée]e\b|ninja|samoura|astronaut|zombie|squelette|vampire|clown|pompier|polici|docteur|m[ée]decin|enfant|fille|gar[çc]on|homme|femme|p[èe]re no[ëe]l|lutin|\bours|lapin|renard|\bloup|\blion\b|dinosaur|licorne|archer|aventuri|barbare|paysan|ouvrier|marchand|vache|animal|animaux|oiseau|poule|low.?poly|poly\b|flat\(\)/i,
  MOBILE: /mobile|articul|anim[ée]r?\b|bouge|marche(r|nt)?\b|ferme de th|group\(/i,
  'LEARN I/O': /learn|usine|convoyeur|capteur|automate|v[ée]rin|citerne|units\("m"\)/i,
};
// modele : texte du fermier (style low-poly), ou { renard, pecheur } (style fondu)
export function guidePour(guide, sujet, modele = '') {
  const peau = modele && typeof modele === 'object';
  const pris = [];
  const texte = guide.split('\n').filter((l) => {
    const k = Object.keys(SUJETS).find((x) => l.startsWith(x + ':')); if (!k) return true;
    const oui = SUJETS[k].test(sujet) || (k === 'FIGURINE' && SUJETS.MOBILE.test(sujet)) || (k === 'PEAU' && peau && SUJETS.FIGURINE.test(sujet)); if (oui) pris.push(k); return oui;
  }).join('\n');
  if (peau && !pris.includes('PEAU')) return [texte, pris];
  if (!modele || !pris.includes('FIGURINE')) return [texte, pris];
  if (peau) return [texte + `
STYLE OBLIGATOIRE: realiste, volumes fondus avec skin(). Une skin par matiere: corps ou pelage, tete, barbe ou cheveux, chaque vetement, chaque chaussure. Vise 25 a 45 ops en tout, reponse complete en UNE fois.
Methode: 1 grandes masses (bassin, ventre, epaules, cou) 2 membres, articulations un peu plus grosses 3 tete dans son bone: crane, joues, museau ou nez, menton, arcades 4 carve pour orbites, bouche, creux des oreilles 5 paint pour ventre, gorge, bout des pattes, taches 6 yeux, pupilles, reflets, truffe en pieces a part, avec les MEMES rot et move que le bone de la tete 7 socle.
Regles: avant = -y, donc museau, nez et yeux ont le y le plus petit de la tete. Rayon de chaque point = demi-epaisseur reelle du membre. Points proches de moins d'un rayon pour bien fondre. Yeux petits, enfonces dans l'orbite. Mains fermees autour de l'objet tenu. detail 64 a 90 pour le corps, 40 pour le petit. Couleurs naturelles, 5 ou plus. Ne mets que des nombres, jamais de calcul.
Reprends la methode des deux modeles, mais invente un AUTRE sujet, avec ses vraies proportions.
MODELE ANIMAL:
${(modele.renard || '').trim()}
MODELE PERSONNAGE:
${(modele.pecheur || '').trim()}`, pris];
  return [texte + `
STYLE OBLIGATOIRE: low-poly TRES DETAILLE, meme richesse que le MODELE ci-dessous. Ecris 75 a 95 pieces en UNE reponse, sans t'arreter avant la fin, zone par zone, chaque zone precedee d'un commentaire:
# DECOR (12+): socle, terre ou dalles, herbe, cailloux, fleurs, 2 objets et 1 petit animal ou accessoire du metier
# JAMBES (12+): semelles, bottes, revers, lacets ou boucles, cuisses, genoux
# CORPS (16+): torse et bassin en loft a 8 points, bandes ou bords contrastes, ceinture, boucle, poche ou sacoche, objets accroches, dos (cape, sac)
# BRAS (12+): manches en tube plie decollees du corps, bandes, revers, coudes, mains, doigts de la main qui tient l'objet
# TETE (18+): crane, oreilles, nez, joues, blancs des yeux, pupilles, reflets, sourcils, bouche, cheveux, barbe ou meches, coiffe en 4 pieces ou plus avec ornements
# OBJET (6+): arme ou outil en plusieurs matieres, tenu DANS la main
puis les group() comme dans le modele.
Regles: tete 1/4 de la hauteur. Visage degage: la coiffe reste au-dessus des sourcils; yeux, nez, bouche DEVANT le crane (y plus petit). Chaque piece touche une autre. Piece penchee: forme SANS at=, puis rot(..), puis move(..) (rot tourne autour de 0,0,0). Main fermee AUTOUR du manche: doigts au meme x,y que le manche, colles a la paume, meme couleur que la main ou le gant. 8 couleurs ou plus, detail clair sur fond sombre. add() et cut() contiennent toujours une forme. cyl segs=7, spheres = icosphere(r,subdiv=1).
Garde les proportions et la methode du modele, mais invente un AUTRE personnage: tenue, couleurs, coiffe, objets et decor adaptes a la demande.
MODELE (fermier, 87 pieces):
` + modele.trim(), [...pris, 'MODELE']];
}

// Met de côté ce qui bloque le moteur, sans décaler les lignes : l'opération fautive si on la repère, sinon la pièce entière.
// Rend [texte allégé, nom de la pièce, pièce enlevée ou non], ou null si la ligne ne correspond à rien.
export function ecarter(t, ligne, message) {
  let pos = 0; for (let n = 1; n < ligne; n++) { pos = t.indexOf('\n', pos) + 1; if (!pos) return null; }
  const fin = (t.indexOf('\n', pos) + 1 || t.length + 1) - 1, s = lire(t).find((x) => x.de <= fin && x.a > pos); if (!s) return null;
  const src = t.slice(s.de, s.a), vide = (x) => '\n'.repeat(x.split('\n').length - 1), op = (/\| ?(\w+)\(\)/.exec(message) || [])[1];
  if (s.nom && op) {
    let k = morceaux(src).map((m, i) => [m, i]).filter(([m, i]) => i && m.op === op);
    const rang = (/ #(\d+)$/.exec(message) || [])[1]; if (rang) k = k.filter(([, i]) => i === +rang); // opération de skin : son rang est connu
    if (/missing operand/.test(message)) k = k.filter(([m]) => m.args.every((x) => /^at\s*=/.test(x.txt)));
    if (k.length === 1) { const [m, i] = k[0], de = morceaux(src)[i - 1].a; return [couper(t, s.de + de, s.de + m.a, vide(src.slice(de, m.a))), s.nom, false]; }
  }
  t = couper(t, s.de, s.a, vide(src));
  if (s.nom && !trouver(t, s.nom)) for (const g of lire(t).reverse()) {
    const x = t.slice(g.de, g.a); if (!/^group\(/.test(x) || !x.includes(`"${s.nom}"`)) continue;
    const y = x.replace(new RegExp(`(\\[[^\\]]*?),\\s*"${s.nom}"|"${s.nom}"\\s*,?\\s*`), '$1'); t = couper(t, g.de, g.a, /\[\s*\]/.test(y) ? vide(x) : y);
  }
  return [t, s.nom, true];
}

// Les refus du moteur, en français
export function traduire(message) {
  const m = message.replace(/^line \d+: /, ''), op = (/^\|? ?(\w+)\(\)/.exec(m) || [])[1], x = (re) => re.exec(m);
  let r;
  if ((r = x(/unknown function '(\w+)'(?: \(did you mean '(\w+)')?/))) return `« ${r[1]} » n'existe pas dans le langage${r[2] ? `, sans doute « ${r[2]} »` : ''}`;
  if (/missing operand/.test(m)) return `« ${op} » ne dit pas quelle forme ${{ add: 'ajouter', cut: 'retirer', intersect: 'croiser' }[op] || 'utiliser'}`;
  if ((r = x(/unknown identifier '(\w+)'/))) return `il est question de « ${r[1]} », qui n'existe pas`;
  if ((r = x(/unknown keyword argument '(\w+)'/))) return `« ${op} » n'a pas de réglage « ${r[1]} »`;
  if ((r = x(/unexpected character '(.)'/))) return /[^\x00-\x7f]/.test(r[1]) ? `le caractère « ${r[1]} » est interdit : pas d'accent dans les noms` : `le caractère « ${r[1]} » n'a rien à faire là`;
  if ((r = x(/^expected (.+), got (.+)$/))) return `parenthèse, virgule ou crochet mal placé, près de ${r[2].replace(/end of (input|line|file)/, 'la fin')}`;
  if ((r = x(/missing (\w+)/))) return `il manque une valeur à « ${op || r[1]} »`;
  if (/pull\(\): not on skin/.test(m)) return 'une peau se retouche par ses membres (limb, ball), pas point par point';
  if (/^skin\(\): too detailed/.test(m)) return 'cette peau est trop détaillée : baissez « detail »';
  if (/^skin\(\): (nothing|too many|expected numbers|unavailable)/.test(m)) return 'il faut à « skin » au moins un « limb » ou un « ball », et 600 formes au plus';
  if ((r = x(/^(?:\| )?(skin|bone|limb|ball|carve|paint)\(\): expected (.+?)(?: #\d+)?$/))) return `« ${r[1]} » s'écrit ${r[2]}, avec des nombres seulement`;
  if (/unknown pipeline op '(limb|ball|carve|paint|bone)'/.test(m)) return 'limb, ball, carve, paint et bone vont seulement après « skin() »';
  if (/^\| pull\(\): expected/.test(m)) return '« pull » s\'écrit pull([(x,y,z)],(dx,dy,dz)) ou pull(top,(dx,dy,dz))';
  if (/unknown pipeline op 'pull'/.test(m)) return '« pull » doit suivre directement la pièce, pas une forme entre parenthèses';
  if (/self-intersecting/.test(m)) return 'des faces se croisent : ce changement est trop grand pour cette forme';
  if (/no flat top face/.test(m)) return 'la pièce n\'a pas de dessus plat à ouvrir';
  if (/unsupported character/.test(m)) return 'les lettres 3D n\'acceptent que A à Z, 0 à 9, espace et - . _ :';
  if (/exceeds limit/.test(m)) return 'une répétition est trop grande';
  if (/^(Calcul|Texte|Le moteur|Aucun)/.test(m)) return m;
  return `le moteur 3D refuse${op ? ` « ${op} »` : ''} (${m.replace(/; accepted:[\s\S]*/, '').slice(0, 140)})`;
}

// Style low-poly : grandes facettes partout. Agit sur chaque forme, même imbriquée (add, cut…).
export function lowpoly(t) {
  const COUPES = { cyl: 7, cone: 6, pipe: 8, torus: 8, sphere: 6, revolve: 8, tube: 6, bezier: 3 };
  const re = /\b(cyl|cone|pipe|torus|sphere|icosphere|revolve|tube|bezier|bevel)\s*\(/g, trouves = [];
  parcourir(t, 0, (c, i) => { if (!/[\w.]/.test(t[i - 1] || ' ')) { re.lastIndex = i; const m = re.exec(t); if (m && m.index === i) trouves.push([i, m[1], i + m[0].length]); } return false; });
  for (const [i, op, p0] of trouves.reverse()) {
    const f = parcourir(t, p0, (c, k, prof) => prof < 0), bords = [p0];
    parcourir(t.slice(0, f), p0, (c, k, prof) => { if (c === ',' && prof === 0) bords.push(k + 1); return false; });
    let args = bords.map((d, k) => t.slice(d, k + 1 < bords.length ? bords[k + 1] - 1 : f).trim());
    if (op === 'icosphere') { if (/^[23456]$/.test(args[1] || '')) args[1] = '1'; args = args.map((x) => x.replace(/^subdiv\s*=.*/, 'subdiv=1')); t = couper(t, p0, f, args.join(',')); continue; }
    args = args.filter((x) => !/^(segs|rings)\s*=/.test(x));
    if (op === 'sphere' && args.length && !/=/.test(args[0])) { t = couper(t, i, f, `icosphere(${[args[0], 'subdiv=1', ...args.slice(1).filter((x) => /=/.test(x))].join(',')}`); continue; }
    if (op === 'bevel') { t = couper(t, p0, f, args.slice(0, 2).join(',')); continue; }
    if (op === 'cyl' && args.length > 2 && !/=/.test(args[2])) args.splice(2, 1);
    t = couper(t, p0, f, [...args, `segs=${COUPES[op]}`].join(','));
  }
  for (const n of new Set(noms(t))) for (const op of ['subsurf', 'smooth']) if (argument(source(t, n), op, 0) || new RegExp(`\\|\\s*${op}\\(`).test(source(t, n))) t = regler(t, n, op, '');
  t = t.replace(/^[ \t]*smooth\([^\n]*\)[ \t]*\n/gm, '');
  if (/^[ \t]*flat\(\)/m.test(t)) return t;
  const u = lire(t).find((x) => /^units\s*\(/.test(t.slice(x.de, x.a)));
  return u ? couper(t, u.a, u.a, '\nflat()') : 'flat()\n' + t;
}

// Simplifie un tracé au doigt (Douglas-Peucker)
export function simplifier(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let k = 0, max = 0;
  pts.forEach((p, i) => {
    const d = L ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > max) { max = d; k = i; }
  });
  return max <= tol ? [a, b] : [...simplifier(pts.slice(0, k + 1), tol).slice(0, -1), ...simplifier(pts.slice(k), tol)];
}
