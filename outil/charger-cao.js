// Charge dans un jeu three.js un modèle exporté par CAO (bouton JS). Licence MIT, à copier librement.
// const nain = creerCao(THREE, "nain"); scene.add(nain.g);
// nain.groupes.bras_d.rotation.x = 0.5;      bouge une partie articulée
// nain.peindre("tunique", 0x8e44ad);         repeint tout ce qui avait la couleur de cette pièce
// creerCao(THREE, "nain", { socle: false });  enlève le groupe « socle_ » et pose les pieds au sol
window.creerCao = function (THREE, nom, { socle = true } = {}) {
  const m = window.MODELES_CAO[nom], g = new THREE.Group(), groupes = {}, matieres = {};
  if (!m.formes) m.formes = m.pieces.map((pc) => {          // calculé une seule fois par modèle
    const a = (m.groupes || {})[pc.g] || [0, 0, 0], f = new THREE.BufferGeometry();
    f.setAttribute("position", new THREE.Float32BufferAttribute(pc.p.map((v, i) => v - a[i % 3]), 3));
    f.setIndex(pc.i); f.computeVertexNormals(); return f;
  });
  for (const k in m.groupes || {}) { groupes[k] = new THREE.Group(); groupes[k].position.fromArray(m.groupes[k]); g.add(groupes[k]); }
  m.pieces.forEach((pc, n) => {
    const c = pc.c.join(), o = new THREE.Mesh(m.formes[n], matieres[c] = matieres[c] || new THREE.MeshLambertMaterial({ color: new THREE.Color(...pc.c) }));
    o.name = pc.n.join(" "); o.castShadow = true; (groupes[pc.g] || g).add(o);
  });
  if (!socle && groupes.socle_) {
    g.remove(groupes.socle_); delete groupes.socle_;
    let bas = Infinity; for (const pc of m.pieces) if (pc.g !== "socle_") for (let i = 1; i < pc.p.length; i += 3) bas = Math.min(bas, pc.p[i]);
    for (const o of g.children) o.position.y -= bas;
  }
  const peindre = (piece, couleur) => { const pc = m.pieces.find((x) => x.n.includes(piece)); if (pc) matieres[pc.c.join()].color.set(couleur); };
  return { g, groupes, peindre };
};
