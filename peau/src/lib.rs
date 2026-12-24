//! Fabrique une peau continue à partir de membres, de boules et de touches de peinture.
//! Entrée : une suite de nombres (voir `lire`). Sortie : un fichier GLB fermé, avec une couleur par point.
//! Aucune dépendance, aucun accès au réseau ni aux fichiers.

type V = [f32; 3];
const MAX_ELEMENTS: usize = 600;
const MAX_CASES: usize = 6_000_000;

fn sub(a: V, b: V) -> V { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn add(a: V, b: V) -> V { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
fn mul(a: V, k: f32) -> V { [a[0] * k, a[1] * k, a[2] * k] }
fn dot(a: V, b: V) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn len(a: V) -> f32 { dot(a, a).sqrt() }
fn cross(a: V, b: V) -> V { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }

/// Rotation X, puis Y, puis Z, en degrés : le même ordre que rot() dans CAO.
#[derive(Clone, Copy)]
struct Rot([V; 3]);
impl Rot {
    fn new(d: V) -> Rot {
        let r = |a: f32| (a.to_radians().sin(), a.to_radians().cos());
        let ((sx, cx), (sy, cy), (sz, cz)) = (r(d[0]), r(d[1]), r(d[2]));
        Rot([
            [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
            [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
            [-sy, cy * sx, cy * cx],
        ])
    }
    fn aller(&self, p: V) -> V { [dot(self.0[0], p), dot(self.0[1], p), dot(self.0[2], p)] }
    fn retour(&self, p: V) -> V {
        let m = &self.0;
        [m[0][0] * p[0] + m[1][0] * p[1] + m[2][0] * p[2], m[0][1] * p[0] + m[1][1] * p[1] + m[2][1] * p[2], m[0][2] * p[0] + m[1][2] * p[1] + m[2][2] * p[2]]
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Role { Ajoute, Creuse, Peint }
enum Forme { Chaine(Vec<[f32; 4]>), Boule { c: V, r: V, rot: Rot } }
struct Element { role: Role, forme: Forme, fondu: f32, doux: f32, poil: f32, couleur: V, os: V, rot: Rot, sym: bool, centre: V, rayon: f32 }

/// Distance à un tronçon rond dont le rayon varie d'un bout à l'autre.
fn troncon(p: V, a: V, b: V, r1: f32, r2: f32) -> f32 {
    let ba = sub(b, a);
    let l2 = dot(ba, ba);
    let rr = r1 - r2;
    let a2 = l2 - rr * rr;
    let pa = sub(p, a);
    if a2 <= 1e-9 { return (len(pa) - r1).min(len(sub(p, b)) - r2); }
    let il2 = 1.0 / l2;
    let y = dot(pa, ba);
    let z = y - l2;
    let q = sub(mul(pa, l2), mul(ba, y));
    let x2 = dot(q, q);
    let (y2, z2) = (y * y * l2, z * z * l2);
    let k = rr.signum() * rr * rr * x2;
    if z.signum() * a2 * z2 > k { return (x2 + z2).sqrt() * il2 - r2; }
    if y.signum() * a2 * y2 < k { return (x2 + y2).sqrt() * il2 - r1; }
    ((x2 * a2 * il2).sqrt() + y * rr) * il2 - r1
}

impl Element {
    fn local(&self, q: V) -> f32 {
        match &self.forme {
            Forme::Chaine(l) => {
                if l.len() == 1 { return len(sub(q, [l[0][0], l[0][1], l[0][2]])) - l[0][3]; }
                l.windows(2).map(|w| troncon(q, [w[0][0], w[0][1], w[0][2]], [w[1][0], w[1][1], w[1][2]], w[0][3], w[1][3])).fold(f32::MAX, f32::min)
            }
            Forme::Boule { c, r, rot } => {
                let u = rot.retour(sub(q, *c));
                let k0 = len([u[0] / r[0], u[1] / r[1], u[2] / r[2]]);
                let k1 = len([u[0] / (r[0] * r[0]), u[1] / (r[1] * r[1]), u[2] / (r[2] * r[2])]);
                if k1 < 1e-9 { -r[0].min(r[1]).min(r[2]) } else { k0 * (k0 - 1.0) / k1 }
            }
        }
    }
    fn distance(&self, p: V) -> f32 {
        let q = self.rot.retour(sub(p, self.os));
        let d = self.local(q);
        if self.sym { d.min(self.local([-q[0], q[1], q[2]])) } else { d }
    }
    /// Boule qui contient l'élément, pour ne pas calculer ce qui est loin.
    fn cerner(&mut self) {
        let mut pts: Vec<(V, f32)> = match &self.forme { Forme::Chaine(l) => l.iter().map(|p| ([p[0], p[1], p[2]], p[3])).collect(), Forme::Boule { c, r, .. } => vec![(*c, r[0].max(r[1]).max(r[2]))] };
        if self.sym { for i in 0..pts.len() { let (p, r) = pts[i]; pts.push(([-p[0], p[1], p[2]], r)); } }
        let m = mul(pts.iter().fold([0.0; 3], |s, p| add(s, p.0)), 1.0 / pts.len() as f32);
        self.rayon = pts.iter().map(|(p, r)| len(sub(*p, m)) + r).fold(0.0, f32::max);
        self.centre = add(self.rot.aller(m), self.os);
    }
}

fn union(a: f32, b: f32, k: f32) -> f32 {
    if k <= 1e-6 { return a.min(b); }
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.min(b) - h * h * k * 0.25
}

fn hasard(x: i32, y: i32, z: i32) -> f32 {
    let mut h = (x as u32).wrapping_mul(0x8da6b343) ^ (y as u32).wrapping_mul(0xd8163841) ^ (z as u32).wrapping_mul(0xcb1ab31f);
    h = (h ^ (h >> 13)).wrapping_mul(0x5bd1e995);
    h ^= h >> 15;
    (h & 0xffff) as f32 / 32767.5 - 1.0
}
fn bruit(p: V) -> f32 {
    let i = [p[0].floor(), p[1].floor(), p[2].floor()];
    let f = [p[0] - i[0], p[1] - i[1], p[2] - i[2]];
    let u = f.map(|t| t * t * (3.0 - 2.0 * t));
    let (x, y, z) = (i[0] as i32, i[1] as i32, i[2] as i32);
    let mut s = 0.0;
    for c in 0..8 {
        let (a, b, d) = (c & 1, c >> 1 & 1, c >> 2 & 1);
        let w = |k: i32, t: f32| if k == 1 { t } else { 1.0 - t };
        s += hasard(x + a, y + b, z + d) * w(a, u[0]) * w(b, u[1]) * w(d, u[2]);
    }
    s
}

struct Peau { elements: Vec<Element>, poil: f32, detail: f32 }

impl Peau {
    fn champ(&self, p: V, proches: &[usize]) -> f32 {
        let mut d = f32::MAX;
        let (mut pp, mut pt) = (0.0f32, 1e-12f32);
        for &i in proches {
            let e = &self.elements[i];
            match e.role {
                Role::Ajoute => {
                    let x = e.distance(p);
                    d = if d == f32::MAX { x } else { union(d, x, e.fondu) };
                    if self.poil > 0.0 { let w = (-(x.max(-e.doux)) / e.doux).exp(); pp += w * e.poil; pt += w; }
                }
                Role::Creuse => { if d != f32::MAX { d = -union(-d, e.distance(p), e.fondu); } }
                Role::Peint => {}
            }
        }
        if self.poil > 0.0 && d.abs() < self.poil * 3.0 {
            let f = 0.42 / self.poil;
            // mèches : bruit étiré vers le bas, plus creusé que bombé
            let q = [p[0] * f + p[2] * f * 0.12, p[1] * f, p[2] * f * 0.3];
            let m = bruit(q) * 0.7 + bruit([q[0] * 2.1 + 7.0, q[1] * 2.1, q[2] * 2.1]) * 0.3;
            d -= m * self.poil * (pp / pt).min(3.0);
        }
        d
    }
    fn pente(&self, p: V, h: f32, l: &[usize]) -> V {
        let g = |a: V, b: V| self.champ(add(p, a), l) - self.champ(add(p, b), l);
        mul([g([h, 0., 0.], [-h, 0., 0.]), g([0., h, 0.], [0., -h, 0.]), g([0., 0., h], [0., 0., -h])], 0.5 / h)
    }
    /// Couleur : mélange des membres proches, puis touches de peinture dans l'ordre du texte.
    fn couleur(&self, p: V) -> V {
        let (mut c, mut t) = ([0.0; 3], 0.0f32);
        let l: Vec<(usize, f32)> = self.elements.iter().enumerate().filter(|(_, e)| e.role == Role::Ajoute).map(|(i, e)| (i, e.distance(p))).collect();
        let m = l.iter().map(|x| x.1).fold(f32::MAX, f32::min);
        for (i, d) in l { let e = &self.elements[i]; let w = (-(d - m) / e.doux).exp(); c = add(c, mul(e.couleur, w)); t += w; }
        c = mul(c, 1.0 / t.max(1e-9));
        for e in self.elements.iter().filter(|e| e.role != Role::Ajoute) {
            let marge = if e.role == Role::Creuse { e.doux } else { 0.0 };
            let x = (0.5 - (e.distance(p) - marge) / (2.0 * e.doux)).clamp(0.0, 1.0);
            let a = x * x * (3.0 - 2.0 * x);
            c = add(mul(c, 1.0 - a), mul(e.couleur, a));
        }
        if self.poil > 0.0 { let f = 0.7 / self.poil; let k = 1.0 + 0.13 * bruit([p[0] * f, p[1] * f, p[2] * f * 0.3]); c = mul(c, k); }
        c.map(|x| x.clamp(0.0, 1.0))
    }

    fn mailler(&self) -> Result<(Vec<V>, Vec<[u32; 3]>), i32> {
        let marge = |e: &Element| e.rayon + e.fondu * 0.3 + self.poil * 2.0;
        let (mut bas, mut haut) = ([f32::MAX; 3], [f32::MIN; 3]);
        for e in self.elements.iter().filter(|e| e.role == Role::Ajoute) { for k in 0..3 { bas[k] = bas[k].min(e.centre[k] - marge(e)); haut[k] = haut[k].max(e.centre[k] + marge(e)); } }
        let t = sub(haut, bas);
        let h = t[0].max(t[1]).max(t[2]) / self.detail;
        if !(h > 0.0) || !h.is_finite() { return Err(3); }
        let n = [0, 1, 2].map(|k| ((t[k] / h) as usize + 4).next_multiple_of(B) + 1);
        if n[0] * n[1] * n[2] > MAX_CASES { return Err(4); }
        let o = [0, 1, 2].map(|k| (bas[k] + haut[k]) * 0.5 - (n[k] - 1) as f32 * h * 0.5);
        let pos = |i: usize, j: usize, k: usize| [o[0] + i as f32 * h, o[1] + j as f32 * h, o[2] + k as f32 * h];
        let id = |i: usize, j: usize, k: usize| i + n[0] * (j + n[1] * k);
        const B: usize = 4;
        let mut g = vec![h * 9.0; n[0] * n[1] * n[2]];
        let kmax = self.elements.iter().map(|e| e.fondu).fold(0.0, f32::max);
        let demi = h * B as f32 * 0.5 * 1.7321;
        let mut vus = vec![false; g.len()];
        for bk in (0..n[2] - 1).step_by(B) { for bj in (0..n[1] - 1).step_by(B) { for bi in (0..n[0] - 1).step_by(B) {
            let c = add(pos(bi, bj, bk), [h * B as f32 * 0.5; 3]);
            let l = self.proches(c, demi + kmax + self.poil * 2.0);
            if !l.iter().any(|&i| self.elements[i].role == Role::Ajoute) { continue; }
            let dc = self.champ(c, &l);
            let loin = dc.abs() > demi * 2.2 + kmax * 0.3 + self.poil * 2.0;
            for k in bk..=bk + B { for j in bj..=bj + B { for i in bi..=bi + B {
                let q = id(i, j, k);
                if vus[q] { continue; }
                g[q] = if loin { dc } else { self.champ(pos(i, j, k), &l) };
                vus[q] = !loin;
            } } }
        } } }
        // le bord de la grille reste dehors : la peau est toujours fermée
        for k in 0..n[2] { for j in 0..n[1] { for i in 0..n[0] { if i == 0 || j == 0 || k == 0 || i == n[0] - 1 || j == n[1] - 1 || k == n[2] - 1 { let q = id(i, j, k); g[q] = g[q].max(h * 0.01); } } } }
        let boucles = boucles();
        // Deux cases voisines qui se touchent deux fois par la même face donneraient une couture double :
        // on y referme un coin minuscule, jusqu'à ce qu'il n'en reste plus.
        let masque = |g: &[f32], i: usize, j: usize, k: usize| (0..8).fold(0usize, |m, c| m | ((g[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2 & 1))] < 0.0) as usize) << c);
        for tour in 0..200 {
            let mut change = false;
            for k in 0..n[2] - 1 { for j in 0..n[1] - 1 { for i in 0..n[0] - 1 {
                let m = masque(&g, i, j, k);
                if m == 0 || m == 255 { continue; }
                for (f, u) in [(1usize, [0, 0, 1]), (3, [0, 1, 0]), (5, [1, 0, 0])] {
                    if i + u[0] >= n[0] - 1 || j + u[1] >= n[1] - 1 || k + u[2] >= n[2] - 1 || !double(&boucles, m, FACES[f]) { continue; }
                    if !double(&boucles, masque(&g, i + u[0], j + u[1], k + u[2]), FACES[f - 1]) { continue; }
                    let c = FACES[f].into_iter().filter(|c| m >> c & 1 == 1).map(|c| id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2 & 1))).max_by(|a, b| g[*a].total_cmp(&g[*b])).unwrap();
                    g[c] = h * 0.02;
                    change = true;
                    break;
                }
            } } }
            if !change { break; }
            if tour == 199 { return Err(3); }
        }
        let mut v: Vec<V> = Vec::new();
        let mut depart = vec![u32::MAX; g.len()];
        for k in 0..n[2] - 1 { for j in 0..n[1] - 1 { for i in 0..n[0] - 1 {
            let m = (0..8).fold(0usize, |m, c| m | ((g[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2 & 1))] < 0.0) as usize) << c);
            if m == 0 || m == 255 { continue; }
            depart[id(i, j, k)] = v.len() as u32;
            let (nb, table) = &boucles[m];
            let l = self.proches(add(pos(i, j, k), [h * 0.5; 3]), h * 2.0 + kmax + self.poil * 2.0);
            for b in 0..*nb {
                let (mut s, mut q) = ([0.0; 3], 0.0);
                for (e, (a, c)) in ARETES.iter().enumerate() {
                    if table[e] != b { continue; }
                    let c0 = |c: usize| (i + (c & 1), j + (c >> 1 & 1), k + (c >> 2 & 1));
                    let (p0, p1) = (c0(*a), c0(*c));
                    let (g0, g1) = (g[id(p0.0, p0.1, p0.2)], g[id(p1.0, p1.1, p1.2)]);
                    let t = (g0 / (g0 - g1)).clamp(0.02, 0.98);
                    let (x, y) = (pos(p0.0, p0.1, p0.2), pos(p1.0, p1.1, p1.2));
                    s = add(s, add(mul(x, 1.0 - t), mul(y, t)));
                    q += 1.0;
                }
                let mut p = mul(s, 1.0 / q);
                if *nb == 1 { // recale le point sur la vraie surface, sans sortir de sa case
                    let c = add(pos(i, j, k), [h * 0.5; 3]);
                    for _ in 0..2 {
                        let d = self.champ(p, &l);
                        let r = self.pente(p, h * 0.25, &l);
                        let r2 = dot(r, r).max(0.25);
                        p = sub(p, mul(r, d / r2));
                        for x in 0..3 { p[x] = p[x].clamp(c[x] - h * 0.49, c[x] + h * 0.49); }
                    }
                }
                v.push(p);
            }
        } } }
        let mut f: Vec<[u32; 3]> = Vec::new();
        for k in 1..n[2] - 1 { for j in 1..n[1] - 1 { for i in 1..n[0] - 1 {
            for axe in 0..3 {
                let u = [(axe == 0) as usize, (axe == 1) as usize, (axe == 2) as usize];
                let (a, b) = (g[id(i, j, k)] < 0.0, g[id(i + u[0], j + u[1], k + u[2])] < 0.0);
                if a == b { continue; }
                let (x, y) = ((axe + 1) % 3, (axe + 2) % 3);
                let mut q = [0u32; 4];
                for (w, (dx, dy)) in [(1, 1), (0, 1), (0, 0), (1, 0)].into_iter().enumerate() {
                    let mut c = [i, j, k];
                    c[x] -= dx;
                    c[y] -= dy;
                    let ce = id(c[0], c[1], c[2]);
                    let m = (0..8).fold(0usize, |m, s| m | ((g[id(c[0] + (s & 1), c[1] + (s >> 1 & 1), c[2] + (s >> 2 & 1))] < 0.0) as usize) << s);
                    let coin = (dx << x) | (dy << y);
                    let e = ARETES.iter().position(|&(s, t)| s == coin && t == coin | 1 << axe).unwrap();
                    q[w] = depart[ce] + boucles[m].1[e] as u32;
                }
                if !a { q.swap(1, 3); }
                let p = q.map(|s| v[s as usize]);
                // on plie le carré du côté le plus lisse
                let pli = |s: usize| dot(normale(p[s], p[(s + 1) % 4], p[(s + 2) % 4]), normale(p[s], p[(s + 2) % 4], p[(s + 3) % 4]));
                if pli(0) >= pli(1) { f.push([q[0], q[1], q[2]]); f.push([q[0], q[2], q[3]]); } else { f.push([q[1], q[2], q[3]]); f.push([q[1], q[3], q[0]]); }
            }
        } } }
        if f.is_empty() { return Err(3); }
        Ok((v, f))
    }
    fn proches(&self, c: V, portee: f32) -> Vec<usize> { (0..self.elements.len()).filter(|&i| { let e = &self.elements[i]; e.role != Role::Peint && len(sub(e.centre, c)) < e.rayon + portee * 1.1 }).collect() }
}

fn normale(a: V, b: V, c: V) -> V { let n = cross(sub(b, a), sub(c, a)); mul(n, 1.0 / len(n).max(1e-12)) }

const ARETES: [(usize, usize); 12] = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)];
const FACES: [[usize; 4]; 6] = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]];

/// Pour chaque case de la grille : combien de nappes la traversent, et à laquelle appartient chaque arête coupée.
fn boucles() -> Vec<(u8, [u8; 12])> {
    let arete = |a: usize, b: usize| ARETES.iter().position(|&(x, y)| (x, y) == (a.min(b), a.max(b))).unwrap();
    (0..256usize).map(|m| {
        let mut chef: [usize; 12] = core::array::from_fn(|i| i);
        fn tete(c: &[usize; 12], mut i: usize) -> usize { while c[i] != i { i = c[i]; } i }
        let dedans = |c: usize| m >> c & 1 == 1;
        for f in FACES {
            let e: Vec<usize> = (0..4).filter(|&i| dedans(f[i]) != dedans(f[(i + 1) % 4])).map(|i| arete(f[i], f[(i + 1) % 4])).collect();
            let mut lier = |a: usize, b: usize| { let (x, y) = (tete(&chef, a), tete(&chef, b)); chef[x] = y; };
            if e.len() == 2 { lier(e[0], e[1]); }
            if e.len() == 4 { for i in 0..4 { if dedans(f[i]) { lier(arete(f[i], f[(i + 1) % 4]), arete(f[i], f[(i + 3) % 4])); } } }
        }
        let (mut nb, mut t, mut noms) = (0u8, [255u8; 12], [255u8; 12]);
        for (i, &(a, b)) in ARETES.iter().enumerate() {
            if dedans(a) == dedans(b) { continue; }
            let r = tete(&chef, i);
            if noms[r] == 255 { noms[r] = nb; nb += 1; }
            t[i] = noms[r];
        }
        (nb, t)
    }).collect()
}

/// La face est-elle coupée deux fois par la même nappe de cette case ?
fn double(t: &[(u8, [u8; 12])], m: usize, f: [usize; 4]) -> bool {
    let d = |c: usize| m >> c & 1;
    if d(f[0]) != d(f[2]) || d(f[1]) != d(f[3]) || d(f[0]) == d(f[1]) { return false; }
    let a = |a: usize, b: usize| t[m].1[ARETES.iter().position(|&(x, y)| (x, y) == (a.min(b), a.max(b))).unwrap()];
    a(f[0], f[1]) == a(f[2], f[3]) && a(f[1], f[2]) == a(f[3], f[0])
}

/// Entrée : [détail, pelage, puis pour chaque élément : genre, nombre de valeurs, fondu, douceur, pelage, r, v, b,
/// symétrie, os (3), rotation (3), valeurs…]. Genres : 0 membre, 1 boule, 2 creux, 3 peinture, 4 boule peinte, 5 boule creusée.
fn lire(e: &[f32]) -> Result<Peau, i32> {
    if e.len() < 2 || e.iter().any(|x| !x.is_finite() || x.abs() > 1e6) { return Err(1); }
    let mut p = Peau { elements: Vec::new(), detail: e[0].clamp(12.0, 160.0), poil: e[1].max(0.0) };
    let mut i = 2;
    while i < e.len() {
        if i + 15 > e.len() || p.elements.len() >= MAX_ELEMENTS { return Err(2); }
        let t = &e[i..i + 15];
        let n = t[1] as usize;
        if i + 15 + n > e.len() { return Err(1); }
        let d = &e[i + 15..i + 15 + n];
        i += 15 + n;
        let genre = t[0] as u8;
        let forme = match genre {
            0 | 2 | 3 if n >= 4 && n % 4 == 0 => Forme::Chaine(d.chunks(4).map(|c| [c[0], c[1], c[2], c[3].max(1e-4)]).collect()),
            1 | 4 | 5 if n == 9 => Forme::Boule { c: [d[0], d[1], d[2]], r: [d[3].max(1e-4), d[4].max(1e-4), d[5].max(1e-4)], rot: Rot::new([d[6], d[7], d[8]]) },
            _ => return Err(1),
        };
        let role = match genre { 0 | 1 => Role::Ajoute, 2 | 5 => Role::Creuse, _ => Role::Peint };
        let mut x = Element { role, forme, fondu: t[2].max(0.0), doux: t[3].max(1e-4), poil: t[4].max(0.0), couleur: [t[5], t[6], t[7]], sym: t[8] > 0.0, os: [t[9], t[10], t[11]], rot: Rot::new([t[12], t[13], t[14]]), centre: [0.0; 3], rayon: 0.0 };
        x.cerner();
        p.elements.push(x);
    }
    if !p.elements.iter().any(|e| e.role == Role::Ajoute) { return Err(3); }
    Ok(p)
}

/// Fichier GLB : un maillage indexé, positions et couleurs (en lumière linéaire, comme le veut le format).
fn glb(v: &[V], c: &[V], f: &[[u32; 3]], echelle: f32) -> Vec<u8> {
    let (mut bas, mut haut) = ([f32::MAX; 3], [f32::MIN; 3]);
    let mut bin: Vec<u8> = Vec::with_capacity(v.len() * 24 + f.len() * 12);
    for p in v { let q = [p[0] * echelle, p[2] * echelle, -p[1] * echelle]; for k in 0..3 { bas[k] = bas[k].min(q[k]); haut[k] = haut[k].max(q[k]); bin.extend(q[k].to_le_bytes()); } }
    for x in c { for k in x { let l = if *k <= 0.04045 { k / 12.92 } else { ((k + 0.055) / 1.055).powf(2.4) }; bin.extend(l.to_le_bytes()); } }
    for t in f { for i in t { bin.extend(i.to_le_bytes()); } }
    let (n, m) = (v.len() * 12, f.len() * 12);
    let mut j = format!("{{\"asset\":{{\"version\":\"2.0\"}},\"scene\":0,\"scenes\":[{{\"nodes\":[0]}}],\"nodes\":[{{\"mesh\":0}}],\"materials\":[{{\"pbrMetallicRoughness\":{{\"metallicFactor\":0,\"roughnessFactor\":0.85}}}}],\"meshes\":[{{\"primitives\":[{{\"attributes\":{{\"POSITION\":0,\"COLOR_0\":1}},\"indices\":2,\"material\":0}}]}}],\"accessors\":[{{\"bufferView\":0,\"componentType\":5126,\"count\":{},\"type\":\"VEC3\",\"min\":[{},{},{}],\"max\":[{},{},{}]}},{{\"bufferView\":1,\"componentType\":5126,\"count\":{},\"type\":\"VEC3\"}},{{\"bufferView\":2,\"componentType\":5125,\"count\":{},\"type\":\"SCALAR\"}}],\"bufferViews\":[{{\"buffer\":0,\"byteLength\":{n}}},{{\"buffer\":0,\"byteOffset\":{n},\"byteLength\":{n}}},{{\"buffer\":0,\"byteOffset\":{},\"byteLength\":{m}}}],\"buffers\":[{{\"byteLength\":{}}}]}}", v.len(), bas[0], bas[1], bas[2], haut[0], haut[1], haut[2], v.len(), f.len() * 3, n * 2, bin.len());
    while j.len() % 4 != 0 { j.push(' '); }
    let mut o = Vec::with_capacity(28 + j.len() + bin.len());
    o.extend(b"glTF");
    for x in [2u32, (28 + j.len() + bin.len()) as u32, j.len() as u32, 0x4E4F534A] { o.extend(x.to_le_bytes()); }
    o.extend(j.as_bytes());
    for x in [bin.len() as u32, 0x004E4942] { o.extend(x.to_le_bytes()); }
    o.extend(bin);
    o
}

pub fn fabriquer(e: &[f32], echelle: f32) -> Result<Vec<u8>, i32> {
    let p = lire(e)?;
    let (v, f) = p.mailler()?;
    let c: Vec<V> = v.iter().map(|q| p.couleur(*q)).collect();
    Ok(glb(&v, &c, &f, echelle))
}

// --- Pont avec la page web : elle réserve, remplit, appelle, lit, puis rend la mémoire ---
#[no_mangle]
pub extern "C" fn reserver(n: usize) -> *mut f32 { let mut v = vec![0f32; n]; let p = v.as_mut_ptr(); core::mem::forget(v); p }
/// Rend l'adresse de deux nombres (adresse, taille) ; taille négative = code d'erreur.
/// # Safety
/// `p` vient de `reserver(n)` et n'est utilisé qu'une fois.
#[no_mangle]
pub unsafe extern "C" fn fondre(p: *mut f32, n: usize, echelle: f32) -> *mut i32 {
    let e = Vec::from_raw_parts(p, n, n);
    let r = match fabriquer(&e, echelle) { Ok(b) => { let mut b = b.into_boxed_slice(); let r = [b.as_mut_ptr() as i32, b.len() as i32]; core::mem::forget(b); r } Err(k) => [0, -k] };
    Box::into_raw(Box::new(r)) as *mut i32
}
/// # Safety
/// `r` vient de `fondre` et n'est utilisé qu'une fois.
#[no_mangle]
pub unsafe extern "C" fn rendre(r: *mut i32) {
    let r = Box::from_raw(r as *mut [i32; 2]);
    if r[1] > 0 { drop(Vec::from_raw_parts(r[0] as usize as *mut u8, r[1] as usize, r[1] as usize)); }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn el(genre: f32, d: &[f32]) -> Vec<f32> { let mut v = vec![genre, d.len() as f32, 2.0, 1.0, 1.0, 0.5, 0.5, 0.5, 0.0, 0., 0., 0., 0., 0., 0.]; v.extend(d); v }
    fn ferme(e: &[f32]) -> (usize, f32) {
        let (v, f) = lire(e).unwrap().mailler().unwrap();
        let mut bords = std::collections::HashMap::new();
        for t in &f { for i in 0..3 { *bords.entry((t[i], t[(i + 1) % 3])).or_insert(0) += 1; } }
        for (&(a, b), &n) in &bords { assert_eq!(n, 1, "arête en double"); assert_eq!(bords.get(&(b, a)), Some(&1), "trou"); }
        (f.len(), f.iter().map(|t| { let p = t.map(|i| v[i as usize]); dot(p[0], cross(p[1], p[2])) / 6.0 }).sum())
    }
    #[test]
    fn sphere_fermee_et_juste() { let mut e = vec![40.0, 0.0]; e.extend(el(0.0, &[0., 0., 0., 10.])); let (_, vol) = ferme(&e); assert!((vol / 4188.8 - 1.0).abs() < 0.02, "{vol}"); }
    #[test]
    fn formes_melees_fermees() {
        for g in 0..60 {
            let mut e = vec![24.0 + g as f32, if g % 2 == 0 { 0.8 } else { 0.0 }];
            for i in 0..7 { let r = |k: i32| hasard(g, i, k) * 12.0; let mut x = el(0.0, &[r(0), r(1), r(2), 2.0 + r(3).abs() * 0.2, r(4), r(5), r(6), 1.0 + r(7).abs() * 0.2]); x[8] = (i % 2) as f32; x[13] = r(8) * 8.0; e.extend(x); }
            e.extend(el(1.0, &[0., 0., 0., 8., 4., 3., 20., 30., 40.])); e.extend(el(2.0, &[2., 2., 2., 3.]));
            ferme(&e);
        }
    }
    #[test]
    fn entrees_refusees() { assert!(fabriquer(&[], 1.0).is_err()); assert!(fabriquer(&[40.0, 0.0], 1.0).is_err()); assert!(fabriquer(&[40.0, 0.0, 0.0, 900.0], 1.0).is_err()); assert!(fabriquer(&[f32::NAN, 0.0], 1.0).is_err()); }
}
