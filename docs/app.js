import * as T from './texte.js';
import { creerVue } from './vue.js';
import { viser, COTES_PULL } from './maillage.js';
import { SERVEURS, modeles, dessiner } from './locale.js';

const $ = (id) => document.getElementById(id), MAX = 100000;
const faire = (balise, props = {}, ...enfants) => { const e = Object.assign(document.createElement(balise), props); e.append(...enfants); return e; };
const stock = { lire(k, d) { try { return JSON.parse(localStorage.getItem('cao.' + k)) ?? d; } catch { return d; } }, ecrire(k, v) { try { localStorage.setItem('cao.' + k, JSON.stringify(v)); return true; } catch { return false; } } };

// --- Moteur : une demande à la fois, arrêtée au bout de 20 s ---
let ouvrier = null, numero = 0;
function lancer(code, format, options) {
  if (!ouvrier) ouvrier = new Worker('moteur.js', { type: 'module' });
  const id = ++numero, o = ouvrier;
  return new Promise((ok, non) => {
    const arret = (m) => { clearTimeout(delai); o.terminate(); if (ouvrier === o) ouvrier = null; non(new Error(m)); };
    const delai = setTimeout(() => arret('Calcul arrêté après 20 secondes : la pièce est trop lourde.'), 20000);
    o.onmessage = ({ data }) => { if (data.id !== id) return; clearTimeout(delai); data.erreur ? non(new Error(data.erreur)) : ok(data.ok); };
    o.onerror = () => arret("Le moteur 3D n'a pas pu démarrer dans ce navigateur.");
    o.postMessage({ id, code, format, options });
  });
}
let file = Promise.resolve();
const enFile = (f) => { const p = file.then(f); file = p.catch(() => {}); return p; };

// --- État : le texte est la seule source ---
let texte = '', resultat = { unite: 'mm', pieces: {} }, erreur = '', ecarts = [], sain = '', avant = [], suite = [];
const vue = creerVue($('vue'), { choisi: () => { montrerPiece(); enFile(() => chargerPoints()); if (vue.choisi()) ouvrirOnglet('piece'); }, deplace: (n, d) => agir((t) => T.deplacer(t, n, d), { choisir: n }), perce, trace, extrude,
  tourne: (n, axe, deg) => agir((t) => T.tourner(t, n, axe, deg, centre(n)), { choisir: n }), points: tirer, pris: montrerSelection, plusieurs: () => $('plusieurs').checked,
  mesure: (d, deg) => { $('consigne').firstElementChild.textContent = d ? d.map((v, i) => `${'XYZ'[i]} ${v > 0 ? '+' : ''}${(+v.toFixed(3)).toLocaleString('fr-BE')}`).join('  ') : `${deg}°`; },
  longueur: (d) => { $('long').value = d; $('consigne').firstElementChild.textContent = `${d > 0 ? 'Tirer' : 'Enfoncer'} de ${Math.abs(d).toLocaleString('fr-BE', { maximumFractionDigits: 3 })} ${resultat.unite}`; },
  incline: () => direErreur('Cette face est inclinée : seules les faces droites peuvent être extrudées.') });

function direErreur(m) {
  const l = /^line (\d+): /.exec(m), f = l || /^(operation|SCULTA)/.test(m) ? T.traduire(m) : m;
  $('etat').className = 'erreur'; $('etat').textContent = l ? `Ligne ${l[1]} : ${f}.` : f;
}
function direEcarts() {
  const e = ecarts[0], n = ecarts.length - 1;
  $('etat').className = 'erreur';
  $('etat').textContent = `${e.nom ? `La pièce « ${e.nom} »` : `La ligne ${e.ligne}`} ${e.entiere ? 'est mise de côté' : 'est affichée sans ce détail'} : ${T.traduire(e.message)}.`
    + (n ? ` ${n} autre${n > 1 ? 's' : ''} problème${n > 1 ? 's' : ''}.` : '') + " Pour la faire corriger : onglet IA, « Copier pour l'IA ».";
}
// Essaie le texte ; ce qui bloque est mis de côté, le reste s'affiche
async function essayer(t) {
  const liste = []; let u = t;
  for (;;) {
    try { return { r: await lancer(u), u, liste }; } catch (e) {
      const l = /^line (\d+): /.exec(e.message), x = l && liste.length < 25 ? T.ecarter(u, +l[1], e.message) : null;
      if (!x) throw e;
      liste.push({ nom: x[1], entiere: x[2], ligne: +l[1], message: e.message }); u = x[0];
    }
  }
}
function direEtat() {
  const { min, max, unite, resume = '' } = resultat, n = Object.keys(resultat.pieces).length;
  $('etat').className = '';
  if (!n) { $('etat').textContent = 'Tapis vide : posez une forme ou demandez à une IA.'; return; }
  const fr = (v) => (+v.toFixed(unite === 'm' ? 3 : 2)).toLocaleString('fr-BE');
  let s = `${n} pièce${n > 1 ? 's' : ''} · ${max.map((v, i) => fr(v - min[i])).join(' × ')} ${unite}`;
  if (/OUVERT/.test(resume)) s += ' · volume ouvert, impression 3D risquée';
  if (unite === 'm' && [0, 1].some((i) => min[i] < -0.501 || max[i] > 0.501)) s += ' · dépasse la case de 1 × 1 m';
  if (min[2] < -1e-3) s += ' · passe sous le sol';
  $('etat').textContent = s;
}
async function prendre(t, x, recadrer) {
  const r = x && x.r;
  texte = t; if ($('texte').value !== t && document.activeElement !== $('texte')) $('texte').value = t; // ne pas écraser une frappe en cours
  stock.ecrire('courant', t);
  if (r) {
    resultat = r; ecarts = x.liste; sain = x.u; erreur = ecarts.slice(0, 5).map((e) => `${e.nom || 'ligne ' + e.ligne}: ${e.message.replace(/^line \d+: /, '').replace(/; accepted:[\s\S]*/, '').slice(0, 160)}`).join(' ; ');
    await vue.montrer(r, recadrer); reglerPas(); await chargerPoints(); if (ecarts.length) direEcarts(); else direEtat();
  }
  montrerPiece(); poids(); boutons(); $('tout').hidden = $('lowpoly').hidden = !Object.keys(resultat.pieces).length;
}
const noter = () => { if (avant[avant.length - 1] !== texte) avant.push(texte); if (avant.length > 200) avant.shift(); suite = []; };
const boutons = () => { $('annuler').disabled = !avant.length; $('retablir').disabled = !suite.length; };

// Geste de la souris : retenu seulement si le moteur accepte la pièce
const agir = (f, { recadrer = false, choisir } = {}) => (reprendreFrappe(), enFile(async () => {
  try {
    const t = f(texte); if (t === texte) return true;
    const x = await essayer(t); if (x.liste.length > ecarts.length) throw new Error(x.liste[x.liste.length - 1].message);
    noter(); await prendre(t, x, recadrer);
    if (choisir) { const autre = vue.choisi() !== choisir; vue.choisir(choisir); montrerPiece(); if (autre) await chargerPoints(); }
    return true;
  } catch (e) { direErreur(e.message); if (resultat.min) { await vue.montrer(resultat); await chargerPoints(); } return false; }
}));
// Texte écrit ou collé : gardé même s'il contient une erreur, pour pouvoir la corriger
const poserTexte = (t, recadrer) => enFile(async () => {
  if (t.length > MAX) { direErreur('Texte trop long.'); return false; }
  if (t !== texte) noter();
  try { await prendre(t, await essayer(t), recadrer); return !ecarts.length; } catch (e) { await prendre(t); erreur = e.message; direErreur(e.message); return false; }
});
const remonter = (de, vers) => enFile(async () => {
  if (!de.length) return;
  vers.push(texte); const t = de.pop();
  try { await prendre(t, await essayer(t)); } catch (e) { await prendre(t); erreur = e.message; direErreur(e.message); }
});
$('annuler').onclick = () => remonter(avant, suite);
$('retablir').onclick = () => remonter(suite, avant);
$('cadrer').onclick = () => vue.cadrer();
$('vues').onchange = () => { vue.cadrer($('vues').value); $('vues').value = ''; };
addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? remonter(suite, avant) : remonter(avant, suite); }
  if (e.key === 'Escape') finMode();
  const outil = !e.ctrlKey && !e.metaKey && !e.altKey && { 1: 'point', 2: 'arete', 3: 'face', g: 'deplacer', r: 'tourner' }[e.key.toLowerCase()]; if (outil) entrerMode(outil);
  if (e.key === 'Delete' && vue.choisi()) $('supprimer').click();
});

// --- Onglets, avec glissement du doigt ---
const onglets = [...document.querySelectorAll('[role=tab]')];
function ouvrirOnglet(nom) {
  if (!onglets.some((o) => o.dataset.o === nom)) nom = 'dessiner';
  for (const o of onglets) { const oui = o.dataset.o === nom; o.setAttribute('aria-selected', oui); o.tabIndex = oui ? 0 : -1; $('p-' + o.dataset.o).hidden = !oui; }
  if (vue && !$('consigne').hidden && nom !== 'piece' && nom !== 'dessiner') finMode();
  document.querySelector('.contenu').scrollTop = 0; stock.ecrire('onglet', nom);
}
const voisin = (d) => { const i = onglets.findIndex((o) => o.getAttribute('aria-selected') === 'true') + d; if (onglets[i]) { ouvrirOnglet(onglets[i].dataset.o); return onglets[i]; } };
onglets.forEach((o) => { o.onclick = () => ouvrirOnglet(o.dataset.o); o.onkeydown = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) voisin(d)?.focus(); }; });
let glisse = null;
$('panneau').addEventListener('touchstart', (e) => { glisse = e.touches.length === 1 && !e.target.closest('textarea,input') ? e.touches[0] : null; }, { passive: true });
$('panneau').addEventListener('touchend', (e) => {
  if (!glisse) return; const f = e.changedTouches[0], dx = f.clientX - glisse.clientX, dy = f.clientY - glisse.clientY; glisse = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) voisin(dx < 0 ? 1 : -1);
}, { passive: true });

// --- Dessiner ---
const usine = () => resultat.unite === 'm';
const FORMES = [ // nom affiché, nom dans le texte, texte en mm, texte en m, dessin
  ['Boîte', 'boite', 'box(20,20,20) | move(0,0,10)', 'box(.3,.3,.3) | move(0,0,.15)', '<path d="M17 5l12 6v13l-12 6-12-6V11z"/><path d="M5 11l12 6 12-6M17 17v13" fill="none"/>'],
  ['Cylindre', 'cylindre', 'cyl(10,20) | move(0,0,10)', 'cyl(.15,.3) | move(0,0,.15)', '<path d="M6 9v16c0 6 22 6 22 0V9"/><ellipse cx="17" cy="9" rx="11" ry="4"/>'],
  ['Cône', 'cone', 'cone(10,3,20) | move(0,0,10)', 'cone(.15,.05,.3) | move(0,0,.15)', '<path d="M13 7 6 26c0 5 22 5 22 0L21 7"/><ellipse cx="17" cy="7" rx="4" ry="2"/>'],
  ['Sphère', 'sphere', 'sphere(10) | move(0,0,10)', 'sphere(.15) | move(0,0,.15)', '<circle cx="17" cy="17" r="12"/><path d="M5 17c0 5 24 5 24 0" fill="none"/>'],
  ['Anneau', 'anneau', 'torus(10,3) | move(0,0,3)', 'torus(.15,.04) | move(0,0,.04)', '<path fill-rule="evenodd" d="M17 8c18 0 18 18 0 18S-1 8 17 8zm0 6c-7 0-7 5 0 5s7-5 0-5z"/>'],
  ['Tube', 'tube', 'pipe(10,7,20) | move(0,0,10)', 'pipe(.15,.12,.3) | move(0,0,.15)', '<path d="M6 9v16c0 6 22 6 22 0V9"/><path fill-rule="evenodd" d="M6 9c0-6 22-6 22 0S6 15 6 9zm5 0c0 3 12 3 12 0s-12-3-12 0z"/>'],
  ['Lettres', 'lettres', 'text3d("CAO",height=12,depth=4)', 'text3d("CAO",height=.15,depth=.05)', '<path d="M8 28 15 6h4l7 22h-5l-1-5h-6l-1 5zm7-9h4l-2-7z"/>'],
];
for (const [titre, nom, mm, m, dessin] of FORMES) {
  const b = faire('button'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 34 34'); svg.innerHTML = dessin; b.append(svg, titre);
  b.onclick = () => {
    const n = T.nomLibre(texte, nom); let ligne = usine() ? m : mm;
    if (nom === 'lettres') { const s = prompt('Lettres et chiffres sans accent :', 'CAO'); if (!s) return; ligne = ligne.replace('CAO', s.toUpperCase().replace(/[^A-Z0-9 ._:-]/g, '').slice(0, 40) || 'CAO'); }
    const decale = resultat.max && Object.keys(resultat.pieces).length ? [Math.ceil((resultat.max[0] + (usine() ? 0.2 : 14)) / pas()) * pas(), 0, 0] : [0, 0, 0];
    agir((t) => T.deplacer(T.ajouter(t, `${n} = ${ligne} | color(.8,.8,.8)`), n, decale), { recadrer: true, choisir: n });
  };
  $('formes').append(b);
}
let pasUnite = '';
const pas = () => +$('pas').value;
function reglerPas() {
  if (pasUnite === resultat.unite) return; pasUnite = resultat.unite;
  $('pas').replaceChildren(...(usine() ? [[0.01, '1 cm'], [0.05, '5 cm'], [0.1, '10 cm']] : [[0.1, '0,1 ' + pasUnite], [1, '1 ' + pasUnite], [5, '5 ' + pasUnite], [10, '10 ' + pasUnite]]).map(([v, s]) => new Option(s, v)));
  $('pas').value = usine() ? 0.01 : 1; vue.pas(pas()); $('diam').value = usine() ? 0.02 : 4;
  $('long').value = usine() ? 0.05 : 5; $('paroi').value = usine() ? 0.01 : 2;
}
$('pas').onchange = () => vue.pas(pas());

const AIDE_FACE = 'Tirez une face, ou touchez-la pour la longueur choisie.';
const CONSIGNES = { deplacer: 'Choisissez une pièce, puis tirez une flèche.', tourner: 'Choisissez une pièce, puis tournez un anneau.', point: 'Touchez un point, puis tirez une flèche.', arete: 'Touchez une arête, puis tirez une flèche.', face: 'Touchez une face, puis tirez une flèche.', extruder: AIDE_FACE, percer: "Touchez l'endroit à percer.", tracer: 'Dessinez un contour fermé sur le tapis.' };
let mode = 'choisir';
const surPoints = () => ['point', 'arete', 'face'].includes(mode);
function entrerMode(m) {
  mode = m; vue.mode(m); $('consigne').hidden = m === 'choisir'; $('consigne').firstElementChild.textContent = CONSIGNES[m] || '';
  document.querySelectorAll('[data-m]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === m)); enFile(() => chargerPoints());
}
const finMode = () => entrerMode('choisir');
$('finMode').onclick = finMode;
document.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => entrerMode(b.dataset.m); });

// --- Points, arêtes, faces ---
let places = null;
async function chargerPoints() {
  const n = vue.choisi(), p = places || vue.etatPoints()?.choix.map((i) => vue.etatPoints().topo.v[i]); places = null;
  if (!surPoints() || !n) return;
  try { const t = await lancer(sain, 'points', n); if (vue.choisi() === n && surPoints()) vue.montrerTopo(t, p); } catch (e) { direErreur(T.traduire(e.message) + '.'); }
}
function tirer(n, topo, choix, d) {
  if (choix.length > 300) { direErreur('Trop de points à la fois : 300 au maximum.'); vue.montrerTopo(topo, choix.map((i) => topo.v[i])); return; }
  const cote = Object.keys(COTES_PULL).find((c) => { const s = [...viser(topo, c)].filter((i) => topo.points.includes(i)); return s.length === choix.length && choix.every((i) => s.includes(i)); }), pts = choix.map((i) => topo.v[i]);
  agir((t) => { places = pts.map((p) => p.map((x, k) => x + d[k])); return T.tirerPoints(t, n, cote || pts, d); }, { choisir: n }).then((ok) => { if (surPoints()) $('consigne').firstElementChild.textContent = CONSIGNES[mode]; if (!ok) places = null; });
}
function montrerSelection(e) {
  $('selection').hidden = !surPoints() || !vue.choisi(); if ($('selection').hidden) return;
  $('selTitre').textContent = e ? `${e.nombre} point${e.nombre > 1 ? 's' : ''} pris` : { point: 'Touchez un point', arete: 'Touchez une arête', face: 'Touchez une face' }[mode];
  $('selPos').replaceChildren(...(e ? e.centre.map((a, k) => champ('XYZ'[k], a, (v) => { const d = [0, 0, 0]; d[k] = v - a; if (Math.abs(d[k]) > 1e-6) tirer(vue.choisi(), e.topo, e.choix, d); })) : []));
}
function extrude(n, axe, sens, tire) {
  $('consigne').firstElementChild.textContent = AIDE_FACE;
  const d = tire ?? $('long').valueAsNumber; if (!Number.isFinite(d) || !d) { direErreur('Indiquez une longueur différente de 0.'); return; }
  agir((t) => T.extruder(t, n, axe, sens, d), { choisir: n });
}
function perce(n, p, axe, long) {
  const d = +$('diam').value; if (!(d > 0)) { direErreur('Indiquez un diamètre plus grand que 0.'); return; }
  agir((t) => T.percer(t, n, p, axe, d / 2, long), { choisir: n });
}
function trace(brut) {
  const xs = brut.map((p) => p[0]), ys = brut.map((p) => p[1]), L = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // le contour revient au départ : on le coupe en deux au point le plus loin, puis on simplifie chaque moitié
  const [x0, y0] = brut[0], loin = brut.reduce((k, p, i) => (Math.hypot(p[0] - x0, p[1] - y0) > Math.hypot(brut[k][0] - x0, brut[k][1] - y0) ? i : k), 0);
  const tol = L * 0.012, prec = pas() / 2;
  let pts = [...T.simplifier(brut.slice(0, loin + 1), tol).slice(0, -1), ...T.simplifier([...brut.slice(loin), brut[0]], tol).slice(0, -1)].map((p) => p.map((v) => +(Math.round(v / prec) * prec).toFixed(4)));
  pts = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return p[0] !== q[0] || p[1] !== q[1]; });
  if (pts.length < 3) { direErreur('Contour trop petit : tracez plus grand.'); return; }
  const n = T.nomLibre(texte, 'trace'); finMode();
  agir((t) => T.ajouter(t, `${n} = extrude2d([${pts.map((p) => `(${p.map(T.nb).join(',')})`).join(',')}],0,${usine() ? '.1' : '5'}) | color(.8,.8,.8)`), { choisir: n })
    .then((ok) => { if (!ok) direErreur('Ce contour se croise : recommencez sans repasser sur le trait.'); else ouvrirOnglet('piece'); });
}

// --- Pièce ---
const champ = (titre, val, f, props = {}) => {
  const i = faire('input', { type: 'number', inputMode: 'decimal', step: 'any', value: +(+val).toFixed(3), ...props });
  i.onchange = () => { const v = i.valueAsNumber; if (Number.isFinite(v) && Math.abs(v) < 1e6) f(v); else i.value = +(+val).toFixed(3); };
  return faire('label', {}, titre, i);
};
const couleurDe = (src) => { const m = [...src.matchAll(/color\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/g)].pop(); return m ? '#' + m.slice(1, 4).map((v) => Math.round(Math.min(1, +v) * 255).toString(16).padStart(2, '0')).join('') : '#cccccc'; };
function montrerPiece() {
  const liste = Object.keys(resultat.pieces), c = vue.choisi();
  $('pieces').replaceChildren(...liste.map((n) => {
    const i = faire('i'); i.style.background = couleurDe(T.source(texte, n));
    const b = faire('button', {}, i, n); b.setAttribute('aria-pressed', n === c);
    b.onclick = () => { vue.choisir(n === c ? null : n); montrerPiece(); enFile(() => chargerPoints()); };
    return faire('li', {}, b);
  }));
  const src = c ? T.source(texte, c) : '', p = c && resultat.pieces[c];
  $('rien').hidden = !!src; $('reglages').hidden = !src; if (!src) return;
  $('nom').value = c; montrerSelection(vue.etatPoints());
  const dims = T.mesures(src);
  $('dims').previousElementSibling.hidden = !dims.length;
  $('dims').replaceChildren(...dims.map((d) => champ(d.nom, d.val, (v) => (v > 0 ? agir((t) => T.mesurer(t, c, d.k, v), { choisir: c }) : direErreur('Une dimension doit être plus grande que 0.')), { min: 0 })));
  const actuel = [(p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, p.min[2]];
  $('pos').replaceChildren(...actuel.map((a, k) => champ('XYZ'[k], a, (v) => { const d = [0, 0, 0]; d[k] = v - a; agir((t) => T.deplacer(t, c, d), { choisir: c }); })));
  $('bords').replaceChildren(...[['Verticaux', 'vertical'], ['Dessus', 'top_rim'], ['Tous', 'all']].map(([s, k]) => champ(s, T.rayonArrondi(src, k), (v) => agir((t) => T.arrondir(t, c, k, Math.max(0, v)), { choisir: c }), { min: 0 })));
  $('couleur').value = couleurDe(src);
  { const p = /=\s*skin\s*\(/.test(src); $('couleur').hidden = p; $('aidePeau').hidden = !p; }
  if (coupePour !== c + $('coupeAxe').value) { coupePour = c + $('coupeAxe').value; const k = +$('coupeAxe').value; $('coupeCote').value = +((p.min[k] + p.max[k]) / 2).toFixed(3); }
  $('adoucir').value = /[123]/.exec(T.argument(src, 'subsurf', 0))?.[0] ?? 0; $('remplir').hidden = !T.argument(src, 'shell', 0);
  pasRepetition();
  const autres = liste.filter((n) => n !== c);
  $('autre').replaceChildren(...autres.map((n) => new Option(n, n)));
  for (const id of ['autre', 'souder', 'creuser']) $(id).disabled = !autres.length;
}
let coupePour = '';
function pasRepetition() {
  const k = $('repSens').value, n = vue.choisi(), rond = k === 'c'; $('repPasL').hidden = rond; $('repAide').hidden = !rond;
  if (!rond && n) { const p = resultat.pieces[n]; $('repPas').value = +(Math.ceil((p.max[k] - p.min[k]) * 1.2 / pas()) * pas()).toFixed(3); }
}
const c = () => vue.choisi();
const centre = (n) => { const p = resultat.pieces[n]; return p.min.map((v, i) => (v + p.max[i]) / 2); };
$('nom').onchange = () => { const de = c(), a = $('nom').value.trim(); if (a === de) return; agir((t) => T.renommer(t, de, a), { choisir: a }).then((ok) => { if (!ok) $('nom').value = de; }); };
$('poser').onclick = () => { const n = c(); agir((t) => T.deplacer(t, n, [0, 0, -resultat.pieces[n].min[2]]), { choisir: n }); };
document.querySelectorAll('[data-axe]').forEach((b) => { b.onclick = () => { const n = c(), a = $('angle').valueAsNumber; if (Number.isFinite(a) && a % 360) agir((t) => T.tourner(t, n, +b.dataset.axe, a % 360, centre(n)), { choisir: n }); }; });
$('couleur').onchange = () => { const n = c(), h = $('couleur').value; agir((t) => T.colorer(t, n, [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)), { choisir: n }); };
$('souder').onclick = () => { const n = c(), b = $('autre').value; agir((t) => T.combiner(t, n, b, 'add'), { choisir: n }); };
$('creuser').onclick = () => { const n = c(), b = $('autre').value; agir((t) => T.combiner(t, n, b, 'cut'), { choisir: n }); };
$('coupeAxe').onchange = montrerPiece; $('repSens').onchange = pasRepetition;
$('couper').onclick = () => {
  const n = c(), k = +$('coupeAxe').value, v = $('coupeCote').valueAsNumber, p = resultat.pieces[n];
  if (!(v > p.min[k] && v < p.max[k])) { direErreur(`La cote doit être entre ${+p.min[k].toFixed(3)} et ${+p.max[k].toFixed(3)}.`); return; }
  agir((t) => T.trancher(t, n, k, v, +$('coupeGarder').value), { choisir: n });
};
$('evider').onclick = () => { const n = c(), e = $('paroi').valueAsNumber; if (!(e > 0)) { direErreur('La paroi doit être plus épaisse que 0.'); return; } agir((t) => T.regler(t, n, 'shell', `shell(${T.nb(e)},open_top=${$('ouvert').checked})`), { choisir: n }); };
$('remplir').onclick = () => { const n = c(); agir((t) => T.regler(t, n, 'shell', ''), { choisir: n }); };
$('adoucir').onchange = () => { const n = c(), v = +$('adoucir').value; agir((t) => T.regler(t, n, 'subsurf', v ? `subsurf(levels=${v})` : ''), { choisir: n }).then(montrerPiece); };
$('repeter').onclick = () => {
  const n = c(), nombre = $('repN').valueAsNumber, k = $('repSens').value, e = $('repPas').valueAsNumber;
  if (!(Number.isInteger(nombre) && nombre >= 2 && nombre <= 100)) { direErreur('Le nombre doit être entre 2 et 100.'); return; }
  if (k !== 'c' && !e) { direErreur('Indiquez un écart différent de 0.'); return; }
  const m = centre(n); if (k === 'c' && Math.hypot(m[0], m[1]) < pas()) { direErreur("La pièce est au centre du tapis : éloignez-la d'abord."); return; }
  const d = [0, 0, 0]; if (k !== 'c') d[k] = e;
  agir((t) => T.repeter(t, n, nombre, k === 'c' ? null : d), { recadrer: true, choisir: n });
};
const tout = (k, deg) => { const n = c(); agir((t) => T.ensemble(t, Object.keys(resultat.pieces), k, deg), { recadrer: true, choisir: n }); };
$('agrandir').onclick = () => { const v = $('toutTaille').valueAsNumber; if (!(v >= 1 && v <= 10000)) { direErreur('La taille doit être entre 1 et 10 000 %.'); return; } if (v !== 100) tout(v / 100, 0); };
$('tournerTout').onclick = () => { const v = $('toutAngle').valueAsNumber; if (Number.isFinite(v) && v % 360) tout(0, v % 360); };
$('lowpoly').onclick = () => agir(T.lowpoly);
$('dupliquer').onclick = () => { const n = c(), p = resultat.pieces[n], copie = T.nomLibre(texte, n), dx = Math.ceil((p.max[0] - p.min[0]) * 1.2 / pas()) * pas(); agir((t) => T.dupliquer(t, n, [dx, 0, 0])[0], { choisir: copie }); };
$('supprimer').onclick = () => { const n = c(); agir((t) => T.supprimer(t, n)); };

// --- Texte ---
let attente = 0;
const reprendreFrappe = () => { if (attente) { clearTimeout(attente); attente = 0; poserTexte($('texte').value); } };
$('texte').oninput = () => { clearTimeout(attente); attente = setTimeout(reprendreFrappe, 450); };

// --- IA ---
const modelesPerso = {};
for (const f of ['fermier-fourche', 'renard', 'pecheur']) fetch(`exemples/${f}.txt`).then((r) => (r.ok ? r.text() : '')).then((g) => { modelesPerso[f] = g; poids(); }).catch(() => {});
{ const s = stock.lire('style2', 'peau'); $('style').value = ['peau', 'lowpoly', 'simple'].includes(s) ? s : 'peau'; }
$('style').onchange = () => { stock.ecrire('style2', $('style').value); poids(); };
const faireGuide = () => T.guidePour(guide, demande() + ($('vider').checked ? '' : '\n' + texte), { peau: { renard: modelesPerso.renard, pecheur: modelesPerso.pecheur }, lowpoly: modelesPerso['fermier-fourche'] }[$('style').value]);
let guide = '', connu = null; // connu : le texte que l'IA de la conversation en cours a déjà lu
fetch('ia.txt').then((r) => (r.ok ? r.text() : '')).then((g) => { guide = g.trim(); poids(); }).catch(() => {});
const demande = () => $('demande').value.trim() || (erreur && !$('vider').checked ? 'corrige' : 'propose une piece');
const signaler = () => (erreur ? ['ERREUR A CORRIGER: ' + erreur.replace(/; accepted:[\s\S]*/, '').slice(0, 600)] : []);
function messageIA() {
  const l = []; let joint = [];
  const neuve = $('nouvelle').checked || connu === null;
  if (neuve && guide) { const [g, pris] = faireGuide(); l.push(g); joint = pris; }
  const change = neuve ? '' : T.differences(connu, texte);
  if (texte.trim() && $('vider').checked) l.push('NOUVEAU DESSIN: le tapis est vide.' + (usine() ? ' 1re ligne: units("m")' : ''));
  else if (texte.trim() && (neuve || change.length > texte.length)) l.push('PIECE ACTUELLE:\n' + texte.trim());
  else if (change) l.push("J'AI CHANGE:\n" + change);
  l.push(...($('vider').checked ? [] : signaler()), 'DEMANDE: ' + demande());
  return [l.join('\n\n'), neuve, joint];
}
const poids = () => {
  const [m, neuve, joint] = messageIA(), n = Math.max(10, Math.round(m.length / 25) * 10).toLocaleString('fr-BE');
  $('poids').textContent = `Message d'environ ${n} tokens` + (neuve ? `, guide compris${joint.length ? ' avec : ' + joint.map((x) => ({ FIGURINE: 'figurines', MOBILE: 'parties mobiles', MODELE: 'le fermier comme modèle', PEAU: 'la peau et ses modèles' }[x] || 'Learn I/O')).join(', ') : ''}.` : ", à coller dans la même conversation.");
};
$('demande').oninput = $('nouvelle').onchange = poids;
$('vider').onchange = () => { if ($('vider').checked) $('nouvelle').checked = true; poids(); };
$('copier').onclick = async () => {
  const [m] = messageIA(), b = $('copier'), titre = "Copier pour l'IA";
  try { await navigator.clipboard.writeText(m); } catch {
    const z = faire('textarea', { value: m }); document.body.append(z); z.select(); const ok = document.execCommand('copy'); z.remove();
    if (!ok) { direErreur('La copie a été refusée par le navigateur.'); return; }
  }
  b.textContent = 'Copié'; setTimeout(() => { b.textContent = titre; }, 1500);
  connu = texte; $('nouvelle').checked = false; poids();
};
const accord = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const direBilan = (r) => { $('etat').textContent += ` · ${accord(r.ajoutees, 'ajoutée')}, ${accord(r.changees, 'changée')}, ${accord(r.supprimees, 'supprimée')}`; };
$('appliquer').onclick = async () => {
  let t, r; reprendreFrappe();
  await file;
  try {
    let vide = $('vider').checked;
    [t, r] = T.fusionner(texte, $('reponse').value, resultat.pieces);
    if (!vide && T.dessinEntier(texte, $('reponse').value)) vide = confirm("Cette réponse contient un dessin entier. Enlever l'ancien avant de la poser ?\n\nOK : le nouveau remplace l'ancien.\nAnnuler : les deux sont mélangés.");
    if (vide) [t, r] = T.fusionner('', $('reponse').value, {});
  } catch (e) { direErreur(e.message); return; }
  const avantReponse = texte, ok = await poserTexte(t, true);
  if (connu === avantReponse) connu = texte; // l'IA connaît ses propres changements
  $('reponse').value = ''; $('demande').value = ''; $('vider').checked = false;
  if (ok) { direBilan(r); await verifier(false); }
  poids();
};

// --- Pièces détachées : celles qui ne touchent rien ---
const verifier = (dire) => enFile(async () => {
  $('perdues').hidden = true; const n = Object.keys(resultat.pieces).length; if (n < 2 || n > 400) { if (dire) { $('etat').className = ''; $('etat').textContent = 'Il faut au moins deux pièces à comparer.'; } return; }
  try {
    const l = await lancer(sain, 'detachees');
    if (!l.length) { if (dire) { $('etat').className = ''; $('etat').textContent = 'Toutes les pièces se touchent.'; } return; }
    $('perdues').hidden = false; $('perduesTitre').textContent = l.length > 1 ? `${l.length} pièces ne touchent rien` : '1 pièce ne touche rien';
    $('perduesListe').replaceChildren(...l.slice(0, 12).map((x) => { const b = faire('button', {}, x); b.onclick = () => { vue.choisir(x); ouvrirOnglet('piece'); montrerPiece(); }; return faire('li', {}, b); }));
    $('perduesDire').onclick = () => { $('demande').value = `Ces pièces flottent sans toucher le reste : ${l.slice(0, 40).join(', ')}. Replace-les, rien d'autre.`; $('perdues').hidden = true; poids(); $('demande').focus(); };
    if (!dire) $('etat').textContent += ` · ${$('perduesTitre').textContent}, voir l'onglet IA`;
  } catch (e) { if (dire) direErreur(e.message); }
});
$('verifier').onclick = () => verifier(true);

// --- IA locale ---
let arret = null, jeton = '', serveur = 'lmstudio';
$('serveur').value = Object.hasOwn(SERVEURS, stock.lire('serveur', '')) ? stock.lire('serveur', '') : 'lmstudio';
$('serveur').onchange = () => { arret?.abort(); jeton = ''; $('relie').hidden = true; stock.ecrire('serveur', $('serveur').value); direLocal(`Collez le jeton de ${SERVEURS[$('serveur').value].nom}, puis reliez.`); };
const direLocal = (m) => { $('etatLocal').textContent = m; };
$('relier').onclick = async () => {
  $('relier').disabled = true; const s = $('serveur').value; direLocal(`Connexion à ${SERVEURS[s].nom}…`);
  try {
    const j = $('jeton').value.trim(), l = await modeles(s, j); jeton = j; serveur = s; $('jeton').value = '';
    $('modele').replaceChildren(...l.map((n) => new Option(n, n))); $('relie').hidden = false; direLocal('Relié. Écrivez votre demande plus haut.');
  } catch (e) { jeton = ''; $('relie').hidden = true; direLocal(e.message); }
  $('relier').disabled = false;
};
$('arreter').onclick = () => arret?.abort();
$('demander').onclick = async () => {
  reprendreFrappe(); await file;
  if (!$('demande').value.trim() && !erreur) { direLocal('Écrivez d\'abord votre demande, en haut de cet onglet.'); $('demande').focus(); return; }
  arret = new AbortController(); $('demander').hidden = true; $('arreter').hidden = false;
  const vide = $('vider').checked, depart = texte, debut = Date.now(), reponses = [];
  let brouillon = vide ? '' : texte, pieces = vide ? {} : resultat.pieces;
  try {
    const r = await dessiner({
      serveur, jeton, modele: $('modele').value, reflexion: $('reflexion').value, signal: arret.signal,
      guide: faireGuide()[0],
      message: [...(texte.trim() && !vide ? ['PIECE ACTUELLE:\n' + texte.trim()] : []), ...(vide ? [] : signaler()), 'DEMANDE: ' + demande()].join('\n\n'),
      avance: (n, recu, pense) => direLocal(`${n > 1 ? `Correction, essai ${n} sur 3 : ` : ''}${pense ? "l'IA réfléchit" : "l'IA écrit"}, ${recu} tokens, ${Math.round((Date.now() - debut) / 1000)} s`),
      essayer: async (reponse) => {
        const [t, bilan] = T.fusionner(brouillon, reponse, pieces); brouillon = t; reponses.push(reponse);
        const x = await enFile(() => lancer(t)); pieces = x.pieces; return { bilan };
      },
    });
    await file;
    // si vous avez dessiné entre-temps, votre travail est gardé et la réponse s'y ajoute
    const final = texte === depart ? brouillon : reponses.reduce((t, x) => T.fusionner(t, x, resultat.pieces)[0], texte);
    if (await poserTexte(final, true)) { $('demande').value = ''; $('vider').checked = false; verifier(false); direLocal(`Terminé en ${Math.round((Date.now() - debut) / 1000)} s${r.essais > 1 ? `, après ${r.essais} essais` : ''}.`); }
    poids();
  } catch (e) {
    direLocal(e.name === 'AbortError' ? 'Arrêté. Votre pièce n\'a pas changé.' : e.message);
    if (e.name !== 'AbortError' && reponses.length && texte === depart && brouillon !== depart) { await poserTexte(brouillon, true); direLocal(ecarts.length ? 'Terminé, mais il reste une erreur : redemandez-lui de corriger.' : 'Terminé.'); }
  }
  arret = null; $('demander').hidden = false; $('arreter').hidden = true;
};

// --- Fichiers ---
$('neufMm').onclick = () => { vue.choisir(null); poserTexte('', true); };
$('neufM').onclick = () => { vue.choisir(null); poserTexte('units("m")\n', true); };
for (const [f, titre] of [['renard', 'Renard assis, peau fondue, 59 mm'], ['pecheur', 'Pêcheur barbu, peau fondue, 96 mm'], ['fermier-fourche', 'Fermier low-poly à la fourche, 81 mm'], ['fermier', 'Fermier, 2,40 m'], ['fermiere', 'Fermière, 2,40 m'], ['nain', 'Nain aventurier low-poly, 61 mm'], ['figurine', 'Petit robot, 61 mm'], ['plaque', 'Plaque percée, 80 × 40 mm'], ['operateur', 'Opérateur Learn I/O, 1,75 m'], ['capteur', 'Cellule sur pied Learn I/O']]) {
  const b = faire('button', {}, titre);
  b.onclick = async () => { try { const r = await fetch(`exemples/${f}.txt`); if (!r.ok) throw 0; vue.choisir(null); poserTexte(await r.text(), true); } catch { direErreur("L'exemple n'a pas pu être chargé."); } };
  $('exemples').append(faire('li', {}, b));
}
const gardees = () => { const g = stock.lire('pieces', {}); return g && typeof g === 'object' && !Array.isArray(g) ? g : {}; };
// Une pièce gardée : { t: texte, i: image } ; les anciennes sont de simples textes
const texteDe = (x) => String(typeof x === 'string' ? x : x?.t ?? ''), IMAGE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]{1,80000}$/;
const imageDe = (x) => (x && typeof x.i === 'string' && IMAGE.test(x.i) ? x.i : '');
const mettre = (g, n, v) => Object.defineProperty(g, n, { value: v, enumerable: true, configurable: true, writable: true });
function montrerGardees() {
  const g = gardees(), l = Object.keys(g).sort((a, b) => a.localeCompare(b, 'fr'));
  $('gardees').replaceChildren(...l.map((n) => {
    const img = imageDe(g[n]), b = faire('button', {}, img ? faire('img', { src: img, alt: '' }) : faire('span', { className: 'sansImage' }, 'Sans image'), faire('span', {}, n)), x = faire('button', { className: 'danger' }, 'Supprimer');
    b.onclick = async () => {
      $('nomFichier').value = n; vue.choisir(null); const ok = await poserTexte(texteDe(g[n]), true);
      if (ok && !img) { const h = gardees(); if (texteDe(h[n]) === texte) { mettre(h, n, { t: texte, i: vue.photo() }); if (stock.ecrire('pieces', h)) montrerGardees(); } }
    };
    x.onclick = () => { if (!confirm(`Supprimer « ${n} » de ce navigateur ?`)) return; const h = gardees(); delete h[n]; stock.ecrire('pieces', h); montrerGardees(); };
    return faire('li', {}, b, x);
  }));
  $('sauver').disabled = !l.length; $('vide').hidden = !!l.length;
}
$('garder').onclick = () => {
  const n = $('nomFichier').value.trim(); if (!n) { direErreur('Donnez un nom à la pièce avant de la garder.'); $('nomFichier').focus(); return; }
  if (!texte.trim()) { direErreur('Rien à garder : le tapis est vide.'); return; }
  const g = gardees(); if (Object.hasOwn(g, n) && texteDe(g[n]) !== texte && !confirm(`Remplacer « ${n} » ?`)) return;
  mettre(g, n, { t: texte, i: vue.photo() });
  if (!stock.ecrire('pieces', g)) { direErreur('La place réservée par le navigateur est pleine.'); return; }
  montrerGardees(); $('etat').className = ''; $('etat').textContent = `« ${n} » est dans votre collection.`;
};
const telecharger = (octets, nom) => { const a = faire('a', { href: URL.createObjectURL(new Blob([octets])), download: nom }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$('sauver').onclick = () => telecharger(JSON.stringify({ cao: 1, pieces: gardees() }), 'collection-cao.json');
$('rendre').onchange = async () => {
  const f = $('rendre').files[0]; $('rendre').value = ''; if (!f) return;
  if (f.size > 10e6) { direErreur('Fichier trop lourd : 10 Mo au maximum.'); return; }
  let lu; try { lu = JSON.parse(await f.text()); } catch { lu = null; }
  if (lu?.cao !== 1 || !lu.pieces || typeof lu.pieces !== 'object' || Array.isArray(lu.pieces)) { direErreur("Ce fichier n'est pas une collection CAO."); return; }
  const g = gardees(); let n = 0;
  for (const [k, v] of Object.entries(lu.pieces)) {
    const t = texteDe(v); let nom = k.trim().slice(0, 60); if (!nom || !t.trim() || t.length > MAX) continue;
    if (Object.hasOwn(g, nom)) { if (texteDe(g[nom]) === t) continue; const base = nom.slice(0, 54); let i = 2; while (Object.hasOwn(g, `${base} (${i})`)) i++; nom = `${base} (${i})`; }
    mettre(g, nom, { t, i: imageDe(v) }); n++;
  }
  if (!stock.ecrire('pieces', g)) { direErreur('La place réservée par le navigateur est pleine : rien n\'a été ajouté.'); return; }
  montrerGardees(); $('etat').className = ''; $('etat').textContent = n ? `${accord(n, 'pièce')} ajoutée${n > 1 ? 's' : ''} à votre collection.` : 'Tout était déjà dans votre collection.';
};
document.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => enFile(async () => {
  const f = b.dataset.f; if (!texte.trim()) { direErreur('Rien à télécharger : le tapis est vide.'); return; }
  let options;
  if (f === 'js') {
    const defaut = usine() ? +(resultat.max[2] - resultat.min[2]).toFixed(2) : 1.2, r = prompt('Hauteur dans le jeu, en mètres :', String(defaut).replace('.', ',')); if (r === null) return;
    const hauteur = +r.replace(',', '.'); if (!(hauteur > 0 && hauteur <= 100)) { direErreur('La hauteur doit être entre 0 et 100 mètres.'); return; }
    options = { hauteur, nom: $('nomFichier').value.trim() || 'piece' };
  }
  try {
    const octets = f === 'txt' ? texte : await lancer(sain, f, options);
    const a = faire('a', { href: URL.createObjectURL(new Blob([octets])), download: ($('nomFichier').value.trim().replace(/[^\p{L}\p{N} ._-]/gu, '') || 'piece') + '.' + f });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); if (!ecarts.length) direEtat();
  } catch (e) { direErreur(e.message); }
}); });
$('ouvrir').onchange = async () => { const f = $('ouvrir').files[0]; $('ouvrir').value = ''; if (!f) return; if (f.size > MAX) { direErreur('Fichier trop lourd : 100 Ko au maximum.'); return; } vue.choisir(null); poserTexte(await f.text(), true); };

// --- Version : pastille discrète, masquée sur téléphone quand tout est à jour ---
let version = null;
async function controlerVersion() {
  try {
    const v = await (await fetch('version.json', { cache: 'no-store' })).json();
    if (typeof v.version !== 'string' || !Date.parse(v.maj)) return;
    version ??= v; const neuf = v.version !== version.version || v.maj !== version.maj, q = new Date(version.maj);
    const d = q.toLocaleDateString('fr-BE', { day: '2-digit', month: '2-digit' }) + ' ' + q.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
    $('pastille').className = neuf ? 'neuf' : ''; $('pastille').hidden = !neuf && innerWidth <= 860;
    $('pastille').lastElementChild.textContent = `v${version.version} · ${d} · ${neuf ? 'nouvelle version installée · recharger' : 'à jour'}`;
    $('pastille').onclick = neuf ? () => location.reload() : null;
  } catch { /* hors ligne */ }
}
controlerVersion(); setInterval(controlerVersion, 180000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) controlerVersion(); });

// --- Départ : lien #t=... (une IA peut en donner un), sinon la dernière pièce, sinon le robot ---
function depuisLien() {
  if (!location.hash.startsWith('#t=')) return null;
  try { const t = decodeURIComponent(location.hash.slice(3)); history.replaceState(null, '', location.pathname); return t.slice(0, MAX + 1); } catch { return null; }
}
addEventListener('hashchange', () => { const t = depuisLien(); if (t !== null) poserTexte(t, true); });
reglerPas(); montrerGardees(); ouvrirOnglet(stock.lire('onglet', 'dessiner')); boutons();
const garde = stock.lire('courant', null), lien = depuisLien();
if (typeof garde === 'string') texte = garde;
if (lien !== null) await poserTexte(lien, true);
else if (typeof garde === 'string') await poserTexte(garde, true);
else await poserTexte(await fetch('exemples/figurine.txt').then((r) => (r.ok ? r.text() : '')).catch(() => ''), true);
if (lien === null) { avant = []; boutons(); }
