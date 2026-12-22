// La vue 3D : tapis de découpe, pièces, sélection, glisser, percer, tracer, points, arêtes et faces.
// Repère du texte : X à droite, Y vers le fond, Z vers le haut. three.js met Y en haut : (x, y, z) devient (x, z, -y).
import * as THREE from './vendor/three/three.module.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';
import { TransformControls } from './vendor/three/addons/controls/TransformControls.js';

const PAR_METRE = { m: 1, cm: 100, mm: 1000, um: 1e6, in: 39.3700787, ft: 3.2808399 };
const JAUNE = 0xffd23f;

export function creerVue(boite, rappels) {
  const rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  rendu.setPixelRatio(Math.min(devicePixelRatio, 2));
  boite.prepend(rendu.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 0.1, 5000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9db3a6, 2.1));
  const soleil = new THREE.DirectionalLight(0xffffff, 2.2); soleil.position.set(-0.6, 1.4, 1); scene.add(soleil);
  const ctl = new OrbitControls(cam, rendu.domElement);
  ctl.maxPolarAngle = Math.PI * 0.96;
  const racine = new THREE.Group(); scene.add(racine);
  let pieces = new Map(), bornes = {}, unite = 'mm', choisi = null, mode = 'choisir', pas = 1, tapis = null, cadre = null, demande = 0, trait = null, bloc = null;

  const dessiner = () => { if (!demande) demande = requestAnimationFrame(() => { demande = 0; rendu.render(scene, cam); }); };
  ctl.addEventListener('change', dessiner);
  new ResizeObserver(() => {
    const { clientWidth: l, clientHeight: h } = boite; if (!l || !h) return;
    rendu.setSize(l, h); cam.aspect = l / h; cam.updateProjectionMatrix(); dessiner();
  }).observe(boite);

  // Tapis de découpe gradué ; en mètres : des cases d'usine de 1 x 1
  function faireTapis(cote) {
    if (tapis && tapis.userData.cle === unite + cote) return;
    if (tapis) { scene.remove(tapis); tapis.material.map.dispose(); tapis.material.dispose(); tapis.geometry.dispose(); }
    const N = 2048, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = N;
    const usine = unite === 'm', marge = N * 0.04, u = (N - 2 * marge) / cote, px = (v) => marge + (v + cote / 2) * u;
    g.fillStyle = '#1d5b4c'; g.fillRect(0, 0, N, N);
    const gros = usine ? 1 : cote / 10, petit = gros / (usine ? 10 : 5);
    const lignes = (p, coul, ep) => { g.strokeStyle = coul; g.lineWidth = ep; g.beginPath(); for (let v = -cote / 2; v <= cote / 2 + p / 9; v += p) { g.moveTo(px(v), marge); g.lineTo(px(v), N - marge); g.moveTo(marge, px(v)); g.lineTo(N - marge, px(v)); } g.stroke(); };
    lignes(petit, 'rgba(214,232,176,.22)', 2); lignes(gros, 'rgba(214,232,176,.75)', 4);
    g.fillStyle = 'rgba(226,240,190,.95)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${marge * 0.5}px system-ui,sans-serif`;
    if (usine) {
      g.lineWidth = 9; g.strokeStyle = '#ffd23f'; g.strokeRect(px(-0.5), px(-0.5), u, u);
      const y = px(0.42), a = px(-0.2), b = px(0.2); g.fillStyle = '#ffd23f'; g.fillRect(a, y - 7, b - a - 20, 14);
      g.beginPath(); g.moveTo(b, y); g.lineTo(b - 40, y - 26); g.lineTo(b - 40, y + 26); g.fill();
    } else for (let v = -cote / 2; v <= cote / 2 + 1e-6; v += gros) { const s = String(+v.toFixed(3)); g.fillText(s, px(v), N - marge / 2); g.fillText(s, marge / 2, N - px(v)); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const L = cote * N / (N - 2 * marge);
    tapis = new THREE.Mesh(new THREE.PlaneGeometry(L, L), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
    tapis.rotation.x = -Math.PI / 2; tapis.position.y = -cote * 0.0004; tapis.userData.cle = unite + cote; scene.add(tapis);
  }

  const VUES = { trois: [0.55, 0.62, 1], dessus: [0, 1, 0.0001], devant: [0, 0, 1], derriere: [0, 0, -1], droite: [1, 0, 0], gauche: [-1, 0, 0] };
  function cadrer(sens = 'trois') {
    const b = new THREE.Box3().setFromObject(racine);
    const petit = unite === 'm' ? 1 : 60;
    if (b.isEmpty()) b.set(new THREE.Vector3(-petit / 2, 0, -petit / 2), new THREE.Vector3(petit / 2, petit / 2, petit / 2));
    const s = b.getBoundingSphere(new THREE.Sphere()), r = Math.max(s.radius, petit / 6);
    const d = r / Math.sin(Math.atan(Math.tan(cam.fov * Math.PI / 360) * Math.min(1, cam.aspect))) * 1.08;
    cam.near = d / 100; cam.far = d * 40; cam.updateProjectionMatrix();
    ctl.target.copy(s.center); cam.position.copy(s.center).add(new THREE.Vector3(...VUES[sens]).normalize().multiplyScalar(d));
    ctl.minDistance = r / 20; ctl.maxDistance = d * 8; ctl.update(); dessiner();
  }

  function encadrer() {
    if (cadre) { scene.remove(cadre); cadre.geometry.dispose(); cadre.material.dispose(); cadre = null; }
    const o = pieces.get(choisi);
    if (o && !['point', 'arete', 'face'].includes(mode)) { cadre = new THREE.BoxHelper(o, JAUNE); cadre.material.depthTest = false; cadre.renderOrder = 9; scene.add(cadre); }
    dessiner();
  }

  async function montrer(r, recadrer) {
    const nouvelles = new Map(); let g = null;
    if (r.glb) {
      g = (await new GLTFLoader().parseAsync(r.glb.buffer, '')).scene;
      g.traverse((o) => { if (o.name && r.pieces[o.name]) nouvelles.set(o.name, o); if (o.isMesh && !o.material.name) o.material.metalness = 0; }); // sans couleur : mat, pas métal
    }
    racine.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    racine.clear(); if (g) racine.add(g);
    racine.scale.setScalar(PAR_METRE[r.unite] || 1);
    const change = unite !== r.unite;
    finFleches(); topo = null; apercu = null;
    pieces = nouvelles; bornes = r.pieces; unite = r.unite;
    const etendue = r.min ? 2 * Math.max(...[0, 1].flatMap((i) => [-r.min[i], r.max[i]])) : 0;
    faireTapis(unite === 'm' ? Math.max(3, Math.ceil(etendue / 2 - 0.5) * 2 + 1) : [100, 200, 400, 1000, 2000].find((v) => v >= etendue * 1.1) || Math.ceil(etendue / 1000) * 2000);
    scene.updateMatrixWorld(true);
    if (!pieces.has(choisi)) choisi = null;
    encadrer(); placerFleches(); if (recadrer || change) cadrer();
  }

  // --- Doigt et souris ---
  const rayon = new THREE.Raycaster(), v2 = new THREE.Vector2();
  const viser = (e) => { const b = rendu.domElement.getBoundingClientRect(); v2.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); rayon.setFromCamera(v2, cam); };
  function toucher(e) {
    viser(e);
    const h = rayon.intersectObject(racine, true)[0]; if (!h) return null;
    let o = h.object; while (o && pieces.get(o.name) !== o) o = o.parent;
    return o ? { nom: o.name, point: h.point, normale: h.face.normal.clone().transformDirection(h.object.matrixWorld) } : null;
  }
  const auSol = (e, h) => { viser(e); return rayon.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), new THREE.Vector3()); };
  const caler = (v) => Math.round(v / pas) * pas;
  let geste = null; const doigts = new Set();

  // --- Flèches et anneaux : déplacer ou tourner une pièce, déplacer des points ---
  const POINTS = { point: 1, arete: 1, face: 1 }, v3 = (p) => new THREE.Vector3(p[0], p[2], -p[1]), texte = (v) => [v.x, -v.z, v.y];
  const main = new THREE.Object3D(); scene.add(main);
  const fl = new TransformControls(cam, rendu.domElement), aide = fl.getHelper(); scene.add(aide);
  fl.setSize(0.85); fl.setColors(0xe5484d, 0x3b82f6, 0x3fae6a, JAUNE); fl.showE = fl.showXYZE = false; fl.setRotationSnap(Math.PI / 12); fl.enabled = false;
  let topo = null, choix = new Set(), traits = null, apercu = null;
  function finFleches() { fl.detach(); fl.enabled = false; dessiner(); }
  function placerFleches() {
    const pts = POINTS[mode] && topo ? [...choix].map((i) => topo.v[i]) : [], p = bornes[choisi]; montrerPoints();
    if (!(pts.length || (p && (mode === 'deplacer' || mode === 'tourner')))) { finFleches(); return; }
    main.position.copy(v3(pts.length ? milieu(pts) : p.min.map((v, i) => (v + p.max[i]) / 2))); main.quaternion.identity(); main.updateMatrixWorld();
    fl.setMode(mode === 'tourner' ? 'rotate' : 'translate'); fl.setSize(mode === 'tourner' ? 1.2 : 0.85); fl.attach(main); fl.enabled = true; dessiner();
  }
  const milieu = (pts) => [0, 1, 2].map((k) => { const l = pts.map((p) => p[k]); return (Math.min(...l) + Math.max(...l)) / 2; });
  // Prépare l'aperçu : les sommets affichés qui suivent les points choisis, ou la pièce entière
  function commencer() {
    const o = pieces.get(choisi); apercu = null; if (!o) return;
    apercu = { base: main.position.clone(), d: [0, 0, 0], deg: 0, o, monde: o.matrixWorld.clone(), parent: o.parent.matrixWorld.clone().invert(), local: o.matrix.clone(), auto: o.matrixAutoUpdate, axe: 'XZY'.indexOf(fl.axis), sommets: [] };
    if (!POINTS[mode]) return;
    const b = bornes[choisi], pas3 = Math.max(...b.max.map((v, i) => v - b.min[i])) * 2e-4 || 1e-6, cle = (v) => [v.x, v.y, v.z].map((x) => Math.round(x / pas3)).join(), voulus = new Set();
    for (const i of [...choix, ...topo.suiveurs.filter(([, a, c]) => choix.has(a) && choix.has(c)).map((x) => x[0])]) { const q = v3(topo.v[i]); for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) voulus.add([q.x, q.y, q.z].map((x, k) => Math.round(x / pas3) + [dx, dy, dz][k]).join()); }
    o.traverse((m) => { if (!m.isMesh) return; const a = m.geometry.attributes.position, inv = m.matrixWorld.clone().invert(); for (let i = 0; i < a.count; i++) { const w = new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); if (voulus.has(cle(w))) apercu.sommets.push([a, i, w, inv]); } });
  }
  function suivre() {
    if (!apercu) return; const a = apercu;
    if (mode === 'tourner') { a.deg = Math.round(fl.rotationAngle * 180 / Math.PI) * (a.axe === 1 ? -1 : 1); const c = a.base; a.o.matrixAutoUpdate = false; a.o.matrix.copy(a.parent).multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z)).multiply(new THREE.Matrix4().makeRotationFromQuaternion(main.quaternion)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)).multiply(a.monde); } else {
      a.d = texte(main.position.clone().sub(a.base)).map(caler); const d = v3(a.d); main.position.copy(a.base).add(d);
      if (POINTS[mode]) { for (const [att, i, w, inv] of a.sommets) { const q = w.clone().add(d).applyMatrix4(inv); att.setXYZ(i, q.x, q.y, q.z); att.needsUpdate = true; } montrerPoints(a.d); } else { a.o.matrixAutoUpdate = false; a.o.matrix.copy(a.parent).multiply(new THREE.Matrix4().makeTranslation(d.x, d.y, d.z)).multiply(a.monde); }
    }
    scene.updateMatrixWorld(true); if (cadre && !POINTS[mode]) cadre.update(); rappels.mesure(mode === 'tourner' ? null : a.d, a.deg); dessiner();
  }
  function finir() {
    const a = apercu; apercu = null; if (!a) return;
    if (mode === 'tourner') { if (a.deg % 360) rappels.tourne(choisi, a.axe, a.deg % 360); else placerFleches(); } else if (a.d.some(Boolean)) { if (POINTS[mode]) rappels.points(choisi, topo, [...choix], a.d); else rappels.deplace(choisi, a.d); } else placerFleches();
  }
  function annulerFleches() {
    if (!apercu) return; const a = apercu; apercu = null; fl.dragging = false; fl.axis = null;
    a.o.matrix.copy(a.local); a.o.matrixAutoUpdate = a.auto; for (const [att, i, w, inv] of a.sommets) { const q = w.clone().applyMatrix4(inv); att.setXYZ(i, q.x, q.y, q.z); att.needsUpdate = true; }
    scene.updateMatrixWorld(true); placerFleches();
  }
  fl.addEventListener('mouseDown', commencer); fl.addEventListener('objectChange', suivre); fl.addEventListener('mouseUp', finir); fl.addEventListener('change', dessiner);

  // Points et arêtes de la pièce choisie, par-dessus le dessin ; en jaune, ceux qui sont pris
  function montrerPoints(d = [0, 0, 0]) {
    if (traits) { scene.remove(traits); traits.traverse((o) => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } }); traits = null; }
    if (!topo || !POINTS[mode]) return;
    const pos = (i) => { const p = topo.v[i]; return v3(choix.has(i) ? p.map((x, k) => x + d[k]) : p); }, pris = (l) => l.every((i) => choix.has(i));
    const dessus = (o, n) => { o.material.depthTest = false; o.material.transparent = true; o.renderOrder = n; traits.add(o); }, geo = (l) => new THREE.BufferGeometry().setFromPoints(l); traits = new THREE.Group();
    const pleines = choix.size > 2 ? topo.faces.filter((f) => pris(f.pts)) : [], tri = [];
    for (const f of pleines) for (const k of f.membres) { const c = topo.f[k], n = v3(f.n), u = v3(topo.v[c[1]]).sub(v3(topo.v[c[0]])).normalize(), w = n.clone().cross(u); for (const t of THREE.ShapeUtils.triangulateShape(c.map((i) => { const q = v3(topo.v[i]); return new THREE.Vector2(q.dot(u), q.dot(w)); }), [])) tri.push(...t.map((i) => v3(topo.v[c[i]].map((x, k) => x + d[k])))); }
    if (tri.length) dessus(new THREE.Mesh(geo(tri), new THREE.MeshBasicMaterial({ color: JAUNE, opacity: 0.5, side: THREE.DoubleSide })), 6);
    dessus(new THREE.LineSegments(geo(topo.aretes.filter((a) => !pris(a)).flat().map(pos)), new THREE.LineBasicMaterial({ color: 0x10211b, opacity: 0.75 })), 7);
    const vives = topo.aretes.filter(pris).flat().map(pos); if (vives.length) dessus(new THREE.LineSegments(geo(vives), new THREE.LineBasicMaterial({ color: JAUNE })), 8);
    if (mode === 'point') {
      dessus(new THREE.Points(geo(topo.points.filter((i) => !choix.has(i)).map(pos)), new THREE.PointsMaterial({ color: 0x10211b, size: 7, sizeAttenuation: false })), 9);
      if (choix.size) dessus(new THREE.Points(geo([...choix].map(pos)), new THREE.PointsMaterial({ color: JAUNE, size: 11, sizeAttenuation: false })), 10);
    }
    scene.add(traits); dessiner();
  }
  // Ce que le doigt désigne : le point ou l'arête le plus proche à l'écran, l'avant d'abord ; ou la face touchée
  function designer(e) {
    if (!topo) return null;
    const b = el.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, portee = e.pointerType === 'touch' ? 26 : 14;
    if (mode === 'face') {
      const t = toucher(e); if (!t || t.nom !== choisi) return null;
      const p = texte(t.point), n = texte(t.normale), T = Math.max(...bornes[choisi].max.map((v, i) => v - bornes[choisi].min[i])) * 2e-3;
      const l = topo.faces.map((f) => { const q = topo.v[f.pts[0]]; return { f, plan: Math.abs(f.n.reduce((s, v, i) => s + v * (p[i] - q[i]), 0)), dir: f.n.reduce((s, v, i) => s + v * n[i], 0), loin: Math.min(...f.pts.map((i) => Math.hypot(...topo.v[i].map((v, k) => v - p[k])))) }; }).filter((z) => z.dir > 0.98 && z.plan < T).sort((a, c) => a.loin - c.loin);
      return l.length ? l[0].f.pts : null;
    }
    const ecran = new Map(), proj = (i) => { if (!ecran.has(i)) { const w = v3(topo.v[i]), z = w.distanceTo(cam.position), q = w.project(cam); ecran.set(i, [(q.x + 1) / 2 * b.width, (1 - q.y) / 2 * b.height, z]); } return ecran.get(i); };
    let meilleur = null, note = Infinity; const etendue = Math.max(...bornes[choisi].max.map((v, i) => v - bornes[choisi].min[i])) || 1;
    const voir = (pts, ecart, z) => { if (ecart > portee) return; const s = ecart / portee + z / etendue * 1.5; if (s < note) { note = s; meilleur = pts; } };
    if (mode === 'point') for (const i of topo.points) { const p = proj(i); voir([i], Math.hypot(p[0] - x, p[1] - y), p[2]); } else for (const [i, j] of topo.aretes) {
      const p = proj(i), q = proj(j), dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
      voir([i, j], Math.hypot(p[0] + t * dx - x, p[1] + t * dy - y), p[2] + t * (q[2] - p[2]));
    }
    return meilleur;
  }
  function prendre(pts, plusieurs) {
    if (!plusieurs) choix = new Set(pts || []); else if (pts) { const tous = pts.every((i) => choix.has(i)); for (const i of pts) tous ? choix.delete(i) : choix.add(i); }
    placerFleches(); rappels.pris(etatPoints());
  }
  const etatPoints = () => (topo && choix.size && POINTS[mode] ? { nombre: choix.size, centre: milieu([...choix].map((i) => topo.v[i])), topo, choix: [...choix] } : null);
  // Nouvelle forme calculée : reprendre les mêmes points, à leur nouvelle place
  function montrerTopo(t, places) {
    topo = t; choix = new Set();
    if (t && places) for (const p of places) { let k = -1, d = Infinity; t.v.forEach((q, i) => { const e = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (e < d) { d = e; k = i; } }); if (k >= 0) choix.add(k); }
    placerFleches(); rappels.pris(etatPoints());
  }

  // Extruder : le doigt glisse le long de la droite qui sort de la face
  const direction = (g) => { const d = [0, 0, 0]; d[g.axe] = g.sens; return new THREE.Vector3(d[0], d[2], -d[1]); };
  function tirer(e, g) {
    viser(e); const D = direction(g), R = rayon.ray.direction, w = g.t.point.clone().sub(rayon.ray.origin), b = D.dot(R);
    return 1 - b * b < 0.01 ? g.d : caler((b * R.dot(w) - D.dot(w)) / (1 - b * b));
  }
  function finBloc() { if (bloc) { scene.remove(bloc); bloc.geometry.dispose(); bloc.material.dispose(); bloc = null; } }
  function montrerBloc(g) {
    finBloc(); if (!g.d) { dessiner(); return; }
    const p = bornes[g.t.nom], a = [...p.min], b = [...p.max], f = g.point[g.axe];
    a[g.axe] = Math.min(f, f + g.sens * g.d); b[g.axe] = Math.max(f, f + g.sens * g.d);
    bloc = new THREE.Mesh(new THREE.BoxGeometry(b[0] - a[0], b[2] - a[2], b[1] - a[1]), new THREE.MeshBasicMaterial({ color: g.d > 0 ? JAUNE : 0xff5a3c, transparent: true, opacity: 0.45, depthTest: false }));
    bloc.position.set((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, -(a[1] + b[1]) / 2); bloc.renderOrder = 8; scene.add(bloc); dessiner();
  }
  function finTrait() { if (trait) { scene.remove(trait); trait.geometry.dispose(); trait.material.dispose(); trait = null; } }
  function annulerGeste() {
    if (geste && geste.obj) geste.obj.position.copy(geste.base);
    finTrait(); finBloc(); geste = null; ctl.enabled = true; encadrer();
  }
  const el = rendu.domElement;
  el.addEventListener('pointerdown', (e) => {
    doigts.add(e.pointerId);
    if (doigts.size > 1) { annulerFleches(); annulerGeste(); return; }
    if (e.button) return;
    if (fl.enabled) { fl.pointerHover(fl._getPointer(e)); if (fl.axis) { geste = null; ctl.enabled = false; return; } }
    const t = toucher(e);
    geste = { x: e.clientX, y: e.clientY, t, id: e.pointerId };
    if (mode === 'tracer') { const p = auSol(e, 0); if (p) { geste.pts = [[p.x, -p.z]]; ctl.enabled = false; } } else if (mode === 'extruder' && t) {
      const n = [t.normale.x, -t.normale.z, t.normale.y], axe = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));
      if (Math.abs(n[axe]) < 0.95) { geste = null; rappels.incline(); return; }
      Object.assign(geste, { axe, sens: Math.sign(n[axe]), d: 0, face: true, point: [t.point.x, -t.point.z, t.point.y] }); ctl.enabled = false;
    } else if (mode === 'choisir' && t && t.nom === choisi) {
      geste.obj = pieces.get(choisi); geste.base = geste.obj.position.clone(); geste.h = t.point.y; geste.depart = t.point.clone(); geste.d = [0, 0]; ctl.enabled = false;
    }
    if (!ctl.enabled) el.setPointerCapture(e.pointerId);
  }, true);
  el.addEventListener('pointermove', (e) => {
    if (!geste || geste.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - geste.x, e.clientY - geste.y) > 6) geste.bouge = true;
    if (!geste.bouge) return;
    if (geste.face) { geste.d = tirer(e, geste); montrerBloc(geste); rappels.longueur(geste.d); return; }
    if (geste.pts) {
      const p = auSol(e, 0); if (!p) return;
      geste.pts.push([p.x, -p.z]); finTrait();
      trait = new THREE.Line(new THREE.BufferGeometry().setFromPoints(geste.pts.map(([x, y]) => new THREE.Vector3(x, 0, -y))), new THREE.LineBasicMaterial({ color: JAUNE, depthTest: false }));
      trait.renderOrder = 9; scene.add(trait); dessiner();
    } else if (geste.obj) {
      const p = auSol(e, geste.h); if (!p) return;
      geste.d = [caler(p.x - geste.depart.x), caler(geste.depart.z - p.z)];
      const k = racine.scale.x; geste.obj.position.set(geste.base.x + geste.d[0] / k, geste.base.y, geste.base.z - geste.d[1] / k);
      scene.updateMatrixWorld(true); if (cadre) cadre.update(); dessiner();
    }
  });
  const fin = (e) => {
    doigts.delete(e.pointerId); if (!geste) { if (e.type === 'pointercancel') annulerFleches(); ctl.enabled = true; }
    const g = geste; if (!g || g.id !== e.pointerId) return;
    if (e.type === 'pointercancel') { annulerGeste(); return; }
    geste = null; ctl.enabled = true;
    if (g.pts) { finTrait(); dessiner(); if (g.bouge) rappels.trace(g.pts); return; }
    if (g.face) { finBloc(); dessiner(); if (!g.bouge || g.d) rappels.extrude(g.t.nom, g.axe, g.sens, g.bouge ? g.d : null); return; }
    if (g.bouge) { if (g.obj && (g.d[0] || g.d[1])) rappels.deplace(choisi, [...g.d, 0]); return; }
    if (mode === 'percer') {
      if (!g.t) return;
      const n = [g.t.normale.x, -g.t.normale.z, g.t.normale.y].map(Math.abs), axe = n.indexOf(Math.max(...n)), b = bornes[g.t.nom];
      const p = [g.t.point.x, -g.t.point.z, g.t.point.y].map((v, i) => (i === axe ? (b.min[i] + b.max[i]) / 2 : caler(v)));
      rappels.perce(g.t.nom, p, 'xyz'[axe], Math.ceil((b.max[axe] - b.min[axe]) * 1.2 / pas) * pas + pas); return;
    }
    if (POINTS[mode]) {
      const pts = designer(e), plusieurs = e.shiftKey || e.ctrlKey || e.metaKey || rappels.plusieurs();
      if (pts || !g.t || g.t.nom === choisi) { prendre(pts, plusieurs); return; }
      choisir(g.t.nom); rappels.choisi(choisi); return;
    }
    choisir(g.t ? g.t.nom : null); rappels.choisi(choisi);
  };
  el.addEventListener('pointerup', fin); el.addEventListener('pointercancel', fin);

  function choisir(nom) { const n = pieces.has(nom) ? nom : null; if (n !== choisi) { topo = null; choix = new Set(); } choisi = n; encadrer(); placerFleches(); }
  // Petite image pour la collection, sans tapis ni repères
  function photo(cote = 200) {
    const p = cam.position.clone(), c = ctl.target.clone(), caches = [tapis, cadre, traits, aide].filter((o) => o && o.visible); caches.forEach((o) => { o.visible = false; });
    cadrer(); rendu.render(scene, cam);
    const f = document.createElement('canvas'), s = rendu.domElement, m = Math.min(s.width, s.height); f.width = f.height = cote;
    f.getContext('2d').drawImage(s, (s.width - m) / 2, (s.height - m) / 2, m, m, 0, 0, cote, cote);
    caches.forEach((o) => { o.visible = true; }); cam.position.copy(p); ctl.target.copy(c); ctl.update(); rendu.render(scene, cam);
    return f.toDataURL('image/webp', 0.8);
  }
  faireTapis(200); cadrer();
  return { montrer, cadrer, choisir, photo, montrerTopo, etatPoints, mode: (m) => { if (!POINTS[m]) { topo = null; choix = new Set(); } mode = m; el.style.cursor = ['choisir', 'deplacer', 'tourner'].includes(m) ? '' : 'crosshair'; encadrer(); placerFleches(); rappels.pris(etatPoints()); }, pas: (p) => { pas = p; }, choisi: () => choisi };
}
