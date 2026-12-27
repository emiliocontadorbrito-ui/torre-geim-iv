// La vuelta alrededor de la torre: una imagen por angulo y luz, y la geometria para saber que planta y que vivienda se ve en cada una.
import { ESTADOS, url, imagen } from './medios.js?v=29f28f25';

const limita = (x, a, b) => Math.min(b, Math.max(a, x));
const vuelta = (x, n) => ((x % n) + n) % n;
const rad = Math.PI / 180;

/** Proyeccion de cada paso (la misma cuenta que torre/camaras.py, con la camara a nivel). */
export class Geometria {
  constructor(d) {
    this.d = d;
    this.n = d.pasos;
    this.c = Math.cos(d.giro * rad); this.s = Math.sin(d.giro * rad);
  }

  xy([u, v]) { return [u * this.c - v * this.s + this.d.centro[0], u * this.s + v * this.c + this.d.centro[1]]; }

  /** Punto (u, v, z) del edificio a la imagen del paso i: x, y de 0 a 1. */
  punto(i, uv, z) {
    const [cx, cy, cz, rumbo, focal] = this.d.camaras[i], [x, y] = this.xy(uv), [dx, dy] = this.d.lente;
    const r = rumbo * rad, a = x - cx, b = y - cy, k = focal / 36, f = a * Math.sin(r) + b * Math.cos(r);
    return [.5 + k * (a * Math.cos(r) - b * Math.sin(r)) / f - dx, .5 - (k * (z - cz) / f - dy) * 16 / 9];
  }

  /** Donde esta la camara, en ejes del edificio. */
  ojo(i) {
    const [cx, cy] = this.d.camaras[i], a = cx - this.d.centro[0], b = cy - this.d.centro[1];
    return [a * this.c + b * this.s, -a * this.s + b * this.c];
  }

  /** Las esquinas de las fachadas que se ven, de izquierda a derecha. */
  caras(i, [U, V]) {
    const [u, v] = this.ojo(i), a = Math.sign(u) * U, b = Math.sign(v) * V;
    const q = Math.abs(u) <= U ? [[-a, b], [a, b]] : Math.abs(v) <= V ? [[a, b], [a, -b]] : [[-a, b], [a, b], [a, -b]];
    return this.punto(i, q[0], 10)[0] < this.punto(i, q[q.length - 1], 10)[0] ? q : q.reverse();
  }

  franja(i, q, [z0, z1]) { return [...q.map((p) => this.punto(i, p, z1)), ...[...q].reverse().map((p) => this.punto(i, p, z0))]; }

  planta(i, n) {
    const p = this.d.plantas[n];
    return p && this.franja(i, this.caras(i, this.d.fachada[n === 1 ? 'muro' : 'banda']), p.banda);
  }

  contornos(n) { return this.d.contornos[n === 1 ? 'baja' : n === 8 ? 'alta' : n === 9 ? 'atico' : 'tipo'] ?? {}; }

  /** Los trozos de fachada de una vivienda que se ven desde el paso i (terraza incluida). */
  vivienda(i, n, letra) {
    const k = this.contornos(n)[letra], p = this.d.plantas[n];
    if (!k || !p) return [];
    const [U, V] = this.d.fachada.muro, [ou, ov] = this.ojo(i), cerca = (x, y) => Math.abs(Math.abs(x) - y) < .3, sal = [];
    for (const pol of [k.casa, ...(k.fuera ?? [])]) {
      for (let j = 0; j < pol.length; j++) {
        const a = pol[j], b = pol[(j + 1) % pol.length];
        const enU = cerca(a[0], U) && cerca(b[0], U) && Math.sign(a[0]) === Math.sign(b[0]), enV = cerca(a[1], V) && cerca(b[1], V) && Math.sign(a[1]) === Math.sign(b[1]);
        if (!(enU && ou * a[0] > U * U) && !(enV && ov * a[1] > V * V)) continue;
        const [bu, bv] = this.d.fachada.banda, saca = ([u, v]) => [cerca(u, U) ? Math.sign(u) * bu : u, cerca(v, V) ? Math.sign(v) * bv : v];
        sal.push(this.franja(i, [saca(a), saca(b)], p.piso));
      }
    }
    return sal;
  }

  /** El paso desde el que mejor se ve una vivienda: el que mas fachada suya ensena. */
  mejor(n, letra) {
    let m = 0, a0 = -1;
    for (let i = 0; i < this.n; i++) {
      const a = this.vivienda(i, n, letra).reduce((s, p) => s + area(p), 0) * (i % (this.n / 4) === 0 ? 1.08 : 1);   // a igualdad, la esquina, que es la vista cuidada
      if (a > a0) { a0 = a; m = i; }
    }
    return m;
  }

  /** Que fachadas se ven, de palabra. */
  rumbo(i) {
    const r = vuelta(this.d.camaras[i][3] + 180, 360);   // desde donde se mira
    return ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round(r / 45) % 8];
  }
}

const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
export const dentro = (p, x, y) => {
  let r = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r;
  return r;
};

/** Las imagenes de la vuelta, sobre un lienzo que tapa la portada cuando el paso no es el 0. */
export class Giro {
  constructor(lienzo, geo, { alCambiar = () => {}, alCargar = () => {} } = {}) {
    Object.assign(this, { lienzo, geo, alCambiar, alCargar, n: geo.n, paso: 0, visto: null, t: 1, anima: 0, fotos: ESTADOS.map(() => new Map()), pide: ESTADOS.map(() => new Set()) });
    this.x = lienzo.getContext('2d', { alpha: false });
    this.hay = url(this.nombre(1, 1)) !== null;
  }

  nombre(i, e) { return i === 0 ? `torre_${ESTADOS[e]}.jpg` : `giro_${String(i).padStart(2, '0')}_${ESTADOS[e]}.webp`; }
  get i() { return vuelta(Math.round(this.paso), this.n); }

  async traer(i, e) {
    const f = this.fotos[e];
    if (f.has(i) || this.pide[e].has(i)) return;
    this.pide[e].add(i);
    const im = await imagen(this.nombre(i, e));
    if (im) { try { await im.decode(); } catch { /* se pinta igual */ } f.set(i, im); }
    this.pide[e].delete(i);
    if (im) { this.alCargar(f.size / this.n); this.pintar(); }
  }

  /** Trae la vuelta entera de una luz, de grueso a fino: enseguida se puede girar, a saltos, y se va afinando. */
  async llenar(e) {
    if (!this.hay || this.llenando === e) return;
    this.llenando = e;
    const orden = [], puesto = new Set();
    for (const k of [6, 3, 2, 1]) for (let i = 0; i < this.n; i += k) if (!puesto.has(i)) { puesto.add(i); orden.push(i); }
    const cerca = (i) => Math.min(vuelta(i - this.i, this.n), vuelta(this.i - i, this.n));
    const trabaja = async () => {
      while (orden.length && this.llenando === e) {
        const tanda = orden.slice(0, 6), i = tanda.reduce((a, b) => (cerca(b) < cerca(a) ? b : a));
        orden.splice(orden.indexOf(i), 1);
        await this.traer(i, e);
      }
    };
    await Promise.all([trabaja(), trabaja(), trabaja(), trabaja()]);
  }

  /** La imagen mas cercana al paso pedido que ya este aqui. */
  foto(e) {
    const f = this.fotos[e];
    for (let d = 0; d <= this.n / 2; d++) for (const i of [vuelta(this.i + d, this.n), vuelta(this.i - d, this.n)]) if (f.has(i)) return [f.get(i), i, d];
    return null;
  }

  luz(t) {
    this.t = t;
    if (this.i !== 0 || this.usado) { const e = Math.round(t); this.llenar(e); if (this.i) [Math.floor(t), Math.ceil(t)].forEach((k) => this.traer(this.i, k)); }
    this.pintar();
  }

  pintar() {
    const activo = this.i !== 0;
    this.lienzo.classList.toggle('puesto', activo);
    if (!activo) { this.visto = 0; return; }
    const a = Math.floor(this.t), b = Math.min(2, a + 1), k = this.t - a, A = this.foto(a) ?? this.foto(b) ?? this.foto(Math.round(this.t)), B = k > .001 ? this.foto(b) : null;
    if (!A) return;
    const { lienzo: c, x } = this;
    const w = A[0].naturalWidth, h = A[0].naturalHeight, W = Math.round(w * 1.34);
    if (c.width !== W || c.height !== h) { c.width = W; c.height = h; }
    const pinta = (f, alfa) => {                     // y a la derecha, su reflejo: es lo que queda debajo de la ficha
      x.globalAlpha = alfa; x.drawImage(f, 0, 0, w, h);
      x.save(); x.translate(2 * w - 1, 0); x.scale(-1, 1); x.drawImage(f, 0, 0, w, h); x.restore();
    };
    pinta(A[0], 1);
    if (B && B[1] === A[1]) pinta(B[0], k);
    this.visto = A[1];
  }

  poner(paso) {
    const antes = this.i;
    this.paso = paso;
    if (this.i === antes && this.visto === this.i) return;
    this.usado = true;
    this.llenar(Math.round(this.t));
    this.pintar();
    if (this.i !== antes) this.alCambiar(this.i);
  }

  parar() { cancelAnimationFrame(this.anima); this.fin?.(false); this.fin = null; }

  /** Gira hasta el paso i por el lado corto. */
  ir(i, ms = 1400) {
    this.parar();
    const de = this.paso, d = vuelta(i - de + this.n / 2, this.n) - this.n / 2;
    if (!this.hay || Math.abs(d) < .01) { this.poner(vuelta(i, this.n)); return Promise.resolve(true); }
    this.usado = true;
    this.traer(vuelta(i, this.n), Math.round(this.t));
    const dura = ms ? limita(ms * Math.abs(d) / (this.n / 4), 350, 2200) : 0, t0 = performance.now();
    return new Promise((fin) => {
      this.fin = fin;
      const da = (ahora) => {
        const k = dura ? limita((ahora - t0) / dura, 0, 1) : 1, s = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        this.poner(de + d * s);
        if (k < 1) this.anima = requestAnimationFrame(da); else { this.poner(vuelta(i, this.n)); this.fin = null; fin(true); }
      };
      this.anima = requestAnimationFrame(da);
    });
  }

  /** Suelta el arrastre: sigue un poco con la velocidad que llevaba (pasos por segundo) y se para en un paso entero. */
  soltar(vel) {
    const meta = Math.round(this.paso + limita(vel * .22, -this.n / 5, this.n / 5)), de = this.paso, t0 = performance.now(), dura = limita(Math.abs(meta - de) * 90, 160, 900);
    this.parar();
    const da = (ahora) => {
      const k = limita((ahora - t0) / dura, 0, 1);
      this.poner(de + (meta - de) * (1 - (1 - k) ** 3));
      if (k < 1) this.anima = requestAnimationFrame(da); else this.poner(vuelta(meta, this.n));
    };
    this.anima = requestAnimationFrame(da);
  }
}
