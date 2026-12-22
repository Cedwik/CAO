// La vue 3D : tapis de découpe, pièces, sélection, glisser, percer, tracer.
// Repère du texte : X à droite, Y vers le fond, Z vers le haut. three.js met Y en haut : (x, y, z) devient (x, z, -y).
import * as THREE from './vendor/three/three.module.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';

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

  function cadrer() {
    const b = new THREE.Box3().setFromObject(racine);
    const petit = unite === 'm' ? 1 : 60;
    if (b.isEmpty()) b.set(new THREE.Vector3(-petit / 2, 0, -petit / 2), new THREE.Vector3(petit / 2, petit / 2, petit / 2));
    const s = b.getBoundingSphere(new THREE.Sphere()), r = Math.max(s.radius, petit / 6);
    const d = r / Math.sin(Math.atan(Math.tan(cam.fov * Math.PI / 360) * Math.min(1, cam.aspect))) * 1.08;
    cam.near = d / 100; cam.far = d * 40; cam.updateProjectionMatrix();
    ctl.target.copy(s.center); cam.position.copy(s.center).add(new THREE.Vector3(0.55, 0.62, 1).normalize().multiplyScalar(d));
    ctl.minDistance = r / 20; ctl.maxDistance = d * 8; ctl.update(); dessiner();
  }

  function encadrer() {
    if (cadre) { scene.remove(cadre); cadre.geometry.dispose(); cadre.material.dispose(); cadre = null; }
    const o = pieces.get(choisi);
    if (o) { cadre = new THREE.BoxHelper(o, JAUNE); cadre.material.depthTest = false; cadre.renderOrder = 9; scene.add(cadre); }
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
    pieces = nouvelles; bornes = r.pieces; unite = r.unite;
    const etendue = r.min ? 2 * Math.max(...[0, 1].flatMap((i) => [-r.min[i], r.max[i]])) : 0;
    faireTapis(unite === 'm' ? Math.max(3, Math.ceil(etendue / 2 - 0.5) * 2 + 1) : [100, 200, 400, 1000, 2000].find((v) => v >= etendue * 1.1) || Math.ceil(etendue / 1000) * 2000);
    scene.updateMatrixWorld(true);
    if (!pieces.has(choisi)) choisi = null;
    encadrer(); if (recadrer || change) cadrer();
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
    if (doigts.size > 1) { annulerGeste(); return; }
    if (e.button) return;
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
    doigts.delete(e.pointerId);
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
    choisir(g.t ? g.t.nom : null); rappels.choisi(choisi);
  };
  el.addEventListener('pointerup', fin); el.addEventListener('pointercancel', fin);

  function choisir(nom) { choisi = pieces.has(nom) ? nom : null; encadrer(); }
  faireTapis(200); cadrer();
  return { montrer, cadrer, choisir, mode: (m) => { mode = m; el.style.cursor = m === 'choisir' ? '' : 'crosshair'; }, pas: (p) => { pas = p; }, choisi: () => choisi };
}
