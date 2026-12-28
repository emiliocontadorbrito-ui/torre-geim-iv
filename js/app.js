// Recorrido de la maqueta: torre -> ficha -> balcon -> estancias, con una sola luz para todo.
import { ESTADOS, abrirIndice, leerJSON, leerMedioJSON, url, hay, hayAlguno, imagen, miniatura } from './medios.js?v=0d555e25';
import { Visor360 } from './visor360.js?v=0d555e25';
import { Paseo, palanca } from './paseo.js?v=0d555e25';
import { Geometria, Giro, dentro as dentroDe } from './giro.js?v=0d555e25';
import { GiroMovil } from './movil.js?v=0d555e25';
import { Giro3D } from './maqueta.js?v=0d555e25';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const crea = (etiqueta, attrs = {}, ...hijos) => {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : v !== null && v !== false && e.setAttribute(k, v);
  e.append(...hijos.filter((h) => h !== null && h !== undefined));
  return e;
};
const icono = (d) => { const c = document.createElement('span'); c.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return c.firstChild; };
const limita = (x, a, b) => Math.min(b, Math.max(a, x));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const cuadro = () => Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), espera(120)]);
const mq = matchMedia('(prefers-reduced-motion: reduce)');
const reducido = () => mq.matches;
const estrecho = () => innerWidth <= 760;
const m2 = (n) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const cuerpo = document.body;
const S = { vista: 'torre', planta: null, vivienda: null, estancia: null };      // vivienda: la letra, o null si solo se ha elegido la planta
let turno = 0;                 // cada navegacion nueva anula la que este a medias
let D, plantas = [], poligonos = new Map(), portada = new Map(), interiores = {}, planos = null, visor = null, saltarVuelo = null, geo = null, giro = null;

// ================================================================ luz
const luz = { t: 1, meta: 1, anima: 0 };
const POMO = [[250, 240, 214], [242, 172, 98], [206, 216, 246]];
const CIELO = [[158, 188, 210], [118, 84, 100], [12, 17, 34]];     // hasta que se lea el de la imagen
const grupos = new Set();       // cada juego de tres imagenes que sigue a la luz

function mezcla3(c, t) {
  const i = Math.min(1, Math.floor(t)), f = t - i;
  return c[i].map((v, k) => Math.round(v + (c[i + 1][k] - v) * f));
}

function aplicarLuz() {
  const t = luz.t, r = document.documentElement.style;
  r.setProperty('--es-dia', limita(1 - t, 0, 1).toFixed(3));
  r.setProperty('--es-noche', limita(t - 1, 0, 1).toFixed(3));
  $('#cielo').style.background = `rgb(${mezcla3(CIELO, t)})`;
  const m = $('#luz-mando');
  m.style.setProperty('--t', t.toFixed(4));
  m.style.setProperty('--pomo', `rgb(${mezcla3(POMO, t)})`);
  for (const g of grupos) g.luz(t);
  giro?.luz(t);
  visor?.ponerLuz(t);
}

function rotularLuz() {
  const i = Math.round(luz.meta); if (giro) giro.destino = i; if (visor) visor.destino = i; const nombre = $(`[data-luz="${i}"]`).textContent;
  $$('[data-luz]').forEach((e) => e.classList.toggle('viva', +e.dataset.luz === i));
  const m = $('#luz-mando');
  m.setAttribute('aria-valuenow', i); m.setAttribute('aria-valuetext', nombre);
  if (S.vista === 'ficha') ponerMiniaturas();
}

function irALuz(i, ms = 1500) {
  i = limita(i, 0, 2);
  cancelAnimationFrame(luz.anima);
  luz.meta = i;
  rotularLuz();
  if (S.vista === 'vuelo' && ESTADOS[i] !== D.video_estado) saltarVuelo?.();
  const de = luz.t, t0 = performance.now(), dura = reducido() ? 250 : ms * limita(Math.abs(i - de), .3, 1.4);
  const paso = (ahora) => {
    const k = limita((ahora - t0) / dura, 0, 1), s = k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
    luz.t = de + (i - de) * s;
    aplicarLuz();
    if (k < 1) luz.anima = requestAnimationFrame(paso);
  };
  luz.anima = requestAnimationFrame(paso);
}

function mandoLuz() {
  const m = $('#luz-mando');
  let agarrado = false;
  const leer = (e) => { const r = m.getBoundingClientRect(); return limita((e.clientX - r.left) / r.width, 0, 1) * 2; };
  m.addEventListener('pointerdown', (e) => {
    try { m.setPointerCapture(e.pointerId); } catch { /* ya suelto */ }
    agarrado = { x: e.clientX, movido: false };
  });
  m.addEventListener('pointermove', (e) => {
    if (!agarrado) return;
    if (!agarrado.movido && Math.abs(e.clientX - agarrado.x) < 4) return;
    if (!agarrado.movido) { agarrado.movido = true; cancelAnimationFrame(luz.anima); }
    luz.t = leer(e);
    if (Math.round(luz.t) !== luz.meta) { luz.meta = Math.round(luz.t); rotularLuz(); if (S.vista === 'vuelo') saltarVuelo?.(); }
    aplicarLuz();
  });
  const suelta = (e) => { if (!agarrado) return; const v = agarrado.movido ? luz.t : leer(e); agarrado = false; irALuz(Math.round(v), 900); };
  m.addEventListener('pointerup', suelta);
  m.addEventListener('pointercancel', () => { if (agarrado) { agarrado = false; irALuz(Math.round(luz.t), 900); } });
  m.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (d) irALuz(luz.meta + d); else if (e.key === 'Home') irALuz(0); else if (e.key === 'End') irALuz(2); else return;
    e.preventDefault();
  });
  $$('[data-luz]').forEach((b) => b.addEventListener('click', () => irALuz(+b.dataset.luz)));
}

// ================================================================ juegos de tres imagenes
class Grupo {
  constructor(capa) {
    this.capa = capa;
    this.lienzo = $('.lienzo', capa);
    this.caja = $('.estados', capa);
    this.prefijo = null;
    grupos.add(this);
  }

  /** Carga primero el estado actual y despues los otros dos. Devuelve si hay algo que ensenar. */
  async cargar(prefijo, alLlegar = () => {}, sola = false) {
    if (this.prefijo === prefijo) return this.lista;
    this.prefijo = prefijo;
    this.caja.replaceChildren();
    this.capas = [null, null, null];
    this.razon = 16 / 9;
    const trae = async (i) => {
      const im = await imagen(`${prefijo}_${ESTADOS[i]}.webp`) ?? await imagen(`${prefijo}_${ESTADOS[i]}.jpg`);
      if (!im || this.prefijo !== prefijo) return false;
      im.alt = '';
      const espejo = crea('div', { class: 'espejo' }, im.cloneNode());   // estira el borde derecho por debajo de la ficha
      const d = crea('div', {}, im, espejo);
      this.capas[i] = d;
      this.razon = im.naturalWidth / im.naturalHeight;
      this.caja.replaceChildren(...this.capas.filter(Boolean));
      this.luz(luz.t);
      alLlegar(i, im);
      return true;
    };
    const orden = [0, 1, 2].sort((a, b) => Math.abs(a - luz.meta) - Math.abs(b - luz.meta));
    this.lista = (async () => { let ok = await trae(orden[0]); if (ok && sola) return ok; const resto = orden.slice(1).map(trae); if (!ok) ok = (await Promise.all(resto)).some(Boolean); return ok; })();
    return this.lista;
  }

  luz(t) {
    if (!this.capas) return;
    const base = this.capas.findIndex(Boolean);
    this.capas.forEach((c, i) => { if (c) c.style.opacity = i === base ? 1 : limita(t - (i - 1), 0, 1).toFixed(4); });
  }

  /** Coloca el lienzo: el punto p de la imagen (0 a 1) en el punto q de la pantalla, cubriendola siempre. */
  encuadrar({ p, q, escala = 1, techo = 0, suelo = 0, sobra = 0 }, ms = 0, curva = 'cubic-bezier(.45,.05,.15,1)') {
    const W = innerWidth, H = innerHeight, r = this.razon || 16 / 9;
    const w0 = Math.max(W, H * r), h0 = w0 / r;
    const e = Math.max(W, (H - techo - suelo) * r) * escala / w0;
    const w = w0 * e, h = h0 * e;
    const x = limita(q[0] * W - p[0] * w, W - w - sobra, 0), y = limita(q[1] * H - p[1] * h, H - suelo - h, techo);
    const s = this.lienzo.style;
    s.width = `${w0}px`; s.height = `${h0}px`;
    s.transition = ms ? `transform ${ms}ms ${curva}` : 'none';
    s.transform = `translate(${x}px, ${y}px) scale(${e})`;
    this.hasta = performance.now() + ms;
    if (!ms) void this.lienzo.offsetWidth;
  }
}

/** La torre: el encuadre lo lleva el guion (no CSS), porque la grafica pinta con el. Encima del encuadre va la lente: cerca, lejos, arriba y abajo. */
class Fachada extends Grupo {
  /** Donde queda la foto para ese encuadre. */
  meta(o) {
    const W = innerWidth, H = innerHeight, r = this.razon || 16 / 9, { p, q, escala = 1, techo = 0, suelo = 0, sobra = 0 } = o;
    const w0 = Math.max(W, H * r), w = Math.max(W, (H - techo - suelo) * r) * escala, h = w / r;
    const m = { x: limita(q[0] * W - p[0] * w, W - w - sobra, 0), y: limita(q[1] * H - p[1] * h, H - suelo - h, techo), w, px: p[0], py: p[1] };
    this.w0 = w0;
    Object.assign(this.lienzo.style, { width: `${w0}px`, height: `${w0 / r}px`, transition: 'none' }); Object.assign($('#bandas').style, { width: `${w0}px`, height: `${w0 / r}px` });
    return m;
  }

  encuadrar(o, ms = 0) {
    if (this.viaje && !ms) { this.viaje.m = this.meta(this.viaje.o); return; }      // cambia el tamano de la pantalla a medio camino: se sigue, hacia el sitio nuevo
    this.viaje?.fin(false); this.viaje = null;
    this.o = o;
    const m = this.meta(o); this.hasta = performance.now() + ms;
    cancelAnimationFrame(this.anima);
    const de = this.m;
    if (!ms || !de) { this.m = m; return this.colocar(); }
    const t0 = performance.now(), paso = (t) => {
      const k = limita((t - t0) / ms, 0, 1), s = k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      this.m = Object.fromEntries(Object.keys(m).map((c) => [c, de[c] + (m[c] - de[c]) * s]));
      this.colocar();
      if (k < 1) this.anima = requestAnimationFrame(paso);
    };
    this.anima = requestAnimationFrame(paso);
  }

  /** De un encuadre a otro en un solo movimiento: encuadre, lente y giro con el mismo reloj. a: { i, k }, el paso y la altura a los que se va.
   *  El reloj no corre mas de dos cuadros de golpe: si el aparato se atasca un momento, se retrasa, pero no salta. */
  async viajar(o, ms, a = null) {
    cancelAnimationFrame(this.anima); cancelAnimationFrame(lente.anima); this.viaje?.fin(false); giro?.parar();
    let fin; const listo = new Promise((f) => { fin = f; }), v = this.viaje = { o, m: this.meta(o), fin }, de = { ...(this.m ?? v.m) }, z0 = lente.zoom, y0 = lente.y, x0 = lente.x;
    this.o = o; this.hasta = Infinity; lente.meta = [1, 0, 0]; lente.avisa(); cuerpo.classList.add('viajando');
    const g = v.giro = giro?.hay && a ? giro.camino(a.i, a.k) : null, dura = limita(ms + (g?.largo ?? 0) * 620, ms, 2900);
    v.dura = dura;
    if (g?.largo) await Promise.race([g.preparar(), espera(420)]);
    if (this.viaje !== v) return false;
    let t = 0, antes = performance.now();
    const paso = (ahora) => {
      if (this.viaje !== v) return;
      t += limita(ahora - antes, 0, 34); antes = ahora;
      const k = limita(t / dura, 0, 1), s = k * k * k * (k * (6 * k - 15) + 10);
      this.m = Object.fromEntries(Object.keys(v.m).map((q) => [q, de[q] + (v.m[q] - de[q]) * s]));
      lente.zoom = z0 + (1 - z0) * s; lente.y = y0 * (1 - s); lente.x = x0 * (1 - s);
      if (v.giro) v.giro.en(k);
      this.colocar();
      if (k < 1) { this.anima = requestAnimationFrame(paso); return; }
      this.viaje = null; this.hasta = performance.now(); cuerpo.classList.remove('viajando');
      if (v.giro) giro.descansa(); else if (giro?.hay) giro.afinar();
      fin(true);
    };
    this.anima = requestAnimationFrame(paso);
    return listo;
  }

  colocar() {
    if (!this.m) return;
    const W = innerWidth, H = innerHeight, r = this.razon || 16 / 9, { m } = this, z = lente.zoom, w = m.w * z, h = w / r;
    let x = m.x + m.px * m.w * (1 - z) + lente.x, y = m.y + m.py * m.w / r * (1 - z) + lente.y;
    if (z < 1) { const g = (AMPLIO() - 1) / 2; x = limita(x, W - w * (1 + g), w * g); }      // de lejos, sin ensenar el borde de la foto
    const t = `translate(${x}px, ${y}px) scale(${w / this.w0})`;
    this.lienzo.style.transform = t; $('#bandas').style.transform = t;
    if (giro) { const a = AMPLIO(), g = (a - 1) / 2; giro.W = W; giro.H = H; giro.marco = { x: x - w * g, y: y - h * g, w: w * a, h: h * a }; giro.pedir(); }
  }
}
const AMPLIO = () => geo?.amplio ?? 1;

/** Cerca, lejos, arriba y abajo sobre la torre. */
const lente = {
  zoom: 1, y: 0, x: 0, meta: [1, 0, 0], anima: 0, min: () => (innerWidth < innerHeight ? .8 : .74), get max() { return innerWidth < innerHeight ? 2.4 : 2.8; },
  /** Cuanto se puede ir de lado: hasta ver el canto de la torre, no mas. */
  lado(z = lente.meta[0]) { if (!torre.m || z <= 1) return 0; const xs = [...portada.values()].flat().map((p) => p[0]), an = xs.length ? Math.max(...xs) - Math.min(...xs) : .3; return Math.max(0, an * torre.m.w * z / 2 - innerWidth / 2 + 36); },
  /** Mientras se acerca no se pinta nada encima de la torre. */
  anda() { cuerpo.classList.add('acercando'); clearTimeout(this.quieta); this.quieta = setTimeout(() => cuerpo.classList.remove('acercando'), 220); },
  tope: (z = lente.meta[0]) => Math.max(0, z - 1) * (torre.m?.w ?? 0) / 16 * 9 * .34,
  /** De cerca, quieta: asi se ve la foto grande y no la de girar. */
  para(z) { if (z > 1.05 && z > this.zoom && giro?.sola) { giro.soltar(0); $('#sola').setAttribute('aria-pressed', 'false'); cuerpo.classList.add('ha-girado'); } },
  poner(z, y, x = limita(this.x, -this.lado(z), this.lado(z))) { this.para(z); this.anda(); this.zoom = z; this.y = y; this.x = x; this.meta = [z, y, x]; torre.colocar(); this.avisa(); },
  avisa() { cuerpo.classList.toggle('de-cerca', this.meta[0] > 1.25); $('#acerca').disabled = this.meta[0] >= this.max - .01; $('#aleja').disabled = this.meta[0] <= this.min() + .01; if (giro) rotularGiro(); },
  ir(z, y, ms = 520, x) { this.para(z);
    z = limita(z, this.min(), this.max); const T = this.tope(z); y = limita(y ?? this.meta[1] * (this.meta[0] > 1 ? Math.max(0, z - 1) / (this.meta[0] - 1) : 0), -T, T); const X = this.lado(z); x = limita(x ?? this.meta[2] * (this.meta[0] > 1 ? Math.max(0, z - 1) / (this.meta[0] - 1) : 0), -X, X);
    cancelAnimationFrame(this.anima); this.meta = [z, y, x]; this.avisa(); giro?.usar();
    const a = this.zoom, b = this.y, d = this.x, t0 = performance.now(), paso = (t) => {
      const k = ms ? limita((t - t0) / ms, 0, 1) : 1, s = 1 - (1 - k) ** 3;
      this.zoom = a * (z / a) ** s; this.y = b + (y - b) * s; this.x = d + (x - d) * s; this.anda(); torre.colocar();
      if (k < 1) this.anima = requestAnimationFrame(paso); else if (S.vista === 'torre') marcar(null);
    };
    this.anima = requestAnimationFrame(paso);
  },
  /** Subir o bajar: si se esta cerca, primero se recorre la torre; al llegar al borde, sube o baja la camara. */
  vertical(sentido) {
    const T = this.tope();
    if (T > 20 && sentido * this.meta[1] < T - 8) this.ir(this.meta[0], this.meta[1] + sentido * Math.max(innerHeight * .3, T * .5));
    else giro.ir(giro.i, 1000, limita(giro.k + sentido, 0, geo.alturas - 1));
  },
};

const torre = new Fachada($('#torre'));
const balcon = new Grupo($('#balcon'));
const ver = (capa, si, ya = false) => { capa.classList.toggle('ya', ya); if (ya) void capa.offsetWidth; capa.classList.toggle('visible', si); };

// ================================================================ encuadres
const centroTorre = () => {
  const pts = [...portada.values()].flat();
  if (!pts.length) return [D.encuadre?.torre_x ?? .5, .5];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
let mirando = false;
/** Lo que valga f mirando desde el paso i y la altura k, sin moverse de donde se esta. */
const desde = (a, f) => { if (!a || !geo || !giro?.hay) return f(); const g = [geo.cam, geo.ejes]; geo.pon(a.i, a.k); mirando = !(a.i === 0 && a.k === giro.base); try { return f(); } finally { [geo.cam, geo.ejes] = g; mirando = false; } };
const centroPlanta = (n) => {
  const pol = mirando ? geo.planta(n) ?? portada.get(n) : portada.has(n) && giro?.inicio ? portada.get(n) : poligonos.get(n);
  if (pol) return [pol.reduce((s, p) => s + p[0], 0) / pol.length, pol.reduce((s, p) => s + p[1], 0) / pol.length];
  const c = centroTorre(), i = plantas.indexOf(n);
  return [c[0], .75 - .5 * (i + .5) / Math.max(1, plantas.length)];
};
// En vertical se deja cielo arriba (para el titular) y suelo abajo: asi la torre cabe entera de ancho
const techo = () => (innerWidth < innerHeight ? Math.round(innerHeight * .23) : 0);
const encuadres = {
  torre: () => ({ p: centroTorre(), q: innerWidth < innerHeight ? [.455, .5] : [D.encuadre?.torre_x ?? .66, .5], techo: techo(), suelo: techo() * .4 }),
  ficha: (n) => {
    const c = centroPlanta(n), t = centroTorre(), movil = estrecho();
    const p = [t[0], c[1] * .62 + t[1] * .38];
    if (movil) return { p: [t[0], c[1]], q: [.5, .185], techo: innerHeight * .09, suelo: innerHeight * .62, escala: 2.4 };   // la ficha tapa el resto
    const libre = (innerWidth - $('#ficha').offsetWidth - parseFloat(getComputedStyle($('#ficha')).right || 0)) / innerWidth;
    return { p, q: [libre / 2 + .02, .47], escala: 1.14, sobra: innerWidth * (1 - libre) * .92 };
  },
  completa: () => ({ p: centroTorre(), q: innerWidth < innerHeight ? [.5, .5] : [D.encuadre?.torre_x ?? .66, .5] }),
  dentro: (n, escala = 5.5, letra = S.vivienda) => {
    const f = letra && geo ? geo.vivienda(n, letra) : [];
    const x = f.map((p) => (p[0][0] + p[1][0]) / 2), k = f.reduce((m, p, i) => (Math.abs(p[0][0] - p[1][0]) > Math.abs(f[m][0][0] - f[m][1][0]) ? i : m), 0);      // el trozo de fachada mas ancho
    return { p: f.length ? [x[k], f[k].reduce((s, p) => s + p[1], 0) / 4] : centroPlanta(n), q: [.5, .5], escala };
  },
  balcon: (escala = 1) => ({ p: [D.encuadre?.balcon_x ?? .5, .5], q: [.5, .5], escala }),
};

function recolocar() {
  giro?.mudar();
  cuerpo.classList.toggle('con-cielo', techo() > 0);
  if (S.vista === 'torre') torre.encuadrar(encuadres.torre());
  if (S.vista === 'ficha') torre.encuadrar(encuadres.ficha(S.planta));
  if (S.vista === 'balcon' || S.vista === 'sala') { torre.encuadrar(encuadres.dentro(S.planta, 3)); balcon.encuadrar(encuadres.balcon()); }
  if (visor && S.vista === 'sala') visor.sucio = true;
  marcar(null);
}

// ================================================================ bandas de cada planta
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (e, a = {}, ...h) => { const x = document.createElementNS(SVG, e); for (const [k, v] of Object.entries(a)) if (v !== null && v !== undefined) k.startsWith('on') ? x.addEventListener(k.slice(2), v) : x.setAttribute(k, v); x.append(...h); return x; };
const puntos = (pol) => pol.map((p) => `${(p[0] * 1600).toFixed(1)},${(p[1] * 900).toFixed(1)}`).join(' ');
function pintarBandas() {
  const svg = $('#bandas');
  svg.innerHTML = `<defs>
    <linearGradient id="oro" x1="0" x2="1"><stop offset="0" stop-color="#ffd98f" stop-opacity=".62"/><stop offset=".4" stop-color="#ffcd72" stop-opacity=".86"/><stop offset="1" stop-color="#e8b05a" stop-opacity=".58"/></linearGradient>
    <filter id="difuso" filterUnits="userSpaceOnUse" x="-200" y="-200" width="2000" height="1300"><feGaussianBlur stdDeviation="15"/></filter></defs>`;
  for (const n of poligonos.keys()) svg.append(svgEl('g', { 'data-n': n }, svgEl('polygon', { class: 'halo', filter: 'url(#difuso)' }), svgEl('polygon', { class: 'luz' }), svgEl('polygon', { class: 'filo' })));
  svg.append(svgEl('g', { id: 'casa' }));
  colocarBandas();
}
function colocarBandas() {
  for (const g of $$('#bandas g[data-n]')) { const p = puntos(poligonos.get(+g.dataset.n)); for (const e of g.children) e.setAttribute('points', p); }
  pintarCasa();
}

/** La vivienda elegida (o la que hay bajo el puntero), encendida en la fachada. */
let casaVista = null;
function pintarCasa(n = S.planta, letra = S.vivienda) {
  const g = $('#casa');
  if (!g || !geo) return;
  const si = letra && (S.vista === 'ficha' || S.vista === 'torre');
  g.classList.toggle('viva', !!si);
  if (!si) return;
  casaVista = n + letra;
  const f = geo.vivienda(n, letra).map(puntos);
  g.replaceChildren(...f.map((p) => svgEl('polygon', { points: p, class: 'halo', filter: 'url(#difuso)' })), ...f.map((p) => svgEl('polygon', { points: p })));
}

/** Mientras se mueve no se pinta nada encima de la torre: va mas ligero. Al parar, se colocan las plantas. */
function alMover() {
  if (!cuerpo.classList.contains('moviendo')) { cuerpo.classList.add('moviendo'); if (marcada !== null) marcar(null); }
  rotularGiro();
}
function alParar() {
  for (const n of poligonos.keys()) poligonos.set(n, giro.inicio ? portada.get(n) : geo.planta(n) ?? portada.get(n));
  colocarBandas(); rotularGiro();
  cuerpo.classList.remove('moviendo');
}
function rotularGiro() {
  const f = geo.rumbo(), t = giro.k > 3 ? 'Desde arriba' : `${f.length > 5 ? 'Esquina' : 'Fachada'} ${f}`, b = $('#gira b');
  if (b.textContent !== t) b.textContent = t;
  $('#sube').disabled = giro.k >= geo.alturas - 1 && lente.y >= lente.tope() - 1; $('#baja').disabled = giro.k <= 0 && lente.y <= 1 - lente.tope();
}

/** Alto que ocupa el poligono en la vertical x (sirve aunque la banda vaya en perspectiva). */
function tramo(pol, x) {
  let a = Infinity, b = -Infinity;
  for (let i = 0; i < pol.length; i++) {
    const [x1, y1] = pol[i], [x2, y2] = pol[(i + 1) % pol.length];
    if ((x1 <= x) === (x2 <= x)) continue;
    const y = y1 + (y2 - y1) * (x - x1) / (x2 - x1);
    a = Math.min(a, y); b = Math.max(b, y);
  }
  return a < b ? [a, b] : null;
}

/** La planta que hay bajo el puntero (la banda o, entre dos bandas, la mas cercana) y la vivienda, si se sabe. */
function plantaEn(cx, cy) {
  const r = torre.lienzo.getBoundingClientRect();
  const x = (cx - r.left) / r.width, y = (cy - r.top) / r.height;
  if (geo) {
    for (const n of plantas) for (const letra of Object.keys(geo.contornos(n))) if (geo.vivienda(n, letra).some((p) => dentroDe(p, x, y))) return [n, letra];
  }
  const t = [];
  for (const [n, pol] of poligonos) { const s = tramo(pol, x); if (s) t.push([n, ...s]); }
  if (!t.length) return [null, null];
  t.sort((a, b) => a[1] - b[1]);
  const paso = t.length > 1 ? (t[t.length - 1][1] - t[0][1]) / (t.length - 1) : .06;
  let mejor = null, d0 = paso * .75;
  for (const [n, a, b] of t) { const d = y < a ? a - y : y > b ? y - b : 0; if (d < d0) { d0 = d; mejor = n; } }
  return [mejor, null];
}

let marcada = null;
function marcar(n, letra = null) {
  if (S.vista !== 'torre' && S.vista !== 'ficha') n = null;
  marcada = n; marcar.letra = letra;
  if (n !== null && letra) pintarCasa(n, letra); else pintarCasa();
  $$('#bandas g[data-n]').forEach((g) => { const k = +g.dataset.n; g.classList.toggle('viva', k === n && !letra); g.classList.toggle('elegida', S.vista === 'ficha' && k === S.planta && !S.vivienda && !letra); });
  $$('#ascensor button').forEach((b) => b.classList.toggle('viva', +b.dataset.n === n));
  $('#torre').classList.toggle('sobre', n !== null);
  const et = $('#etiqueta'), pol = poligonos.get(n);
  const mostrar = pol && S.vista === 'torre' && performance.now() >= (torre.hasta || 0) && (marcar.dedo || matchMedia('(hover: hover)').matches);
  et.classList.toggle('viva', !!mostrar);
  if (!mostrar) return;
  const r = torre.lienzo.getBoundingClientRect();
  const der = pol.reduce((m, p) => (p[0] > m[0] ? p : m));
  const lado = pol.filter((p) => Math.abs(p[0] - der[0]) < .004);
  const y = lado.reduce((s, p) => s + p[1], 0) / lado.length;
  const v = letra && tipoDe(n, letra);
  $('b', et).textContent = letra ? n + letra : `Planta ${n}`;
  $('span', et).textContent = v ? plural(v.dormitorios, 'dormitorio', 'dormitorios') : marcar.dedo ? 'Toca otra vez para verla' : resumen(n);
  et.style.transform = `translate(${Math.min(r.left + der[0] * r.width + 12, innerWidth - 210)}px, ${r.top + y * r.height}px) translateY(-50%)`;
}

const deLaPlanta = (n) => D.viviendas.filter((v) => v.planta === n);
const conVivienda = () => [...new Set(D.viviendas.map((v) => v.planta))];
const letras = (n) => (geo ? Object.keys(geo.contornos(n)) : deLaPlanta(n).map((v) => v.id.slice(-1)));
const grupo = (n) => (n >= 2 && n <= 7 ? '2-7' : String(n));
/** Lo que se sabe de una vivienda: su ficha publicada o, si no la tiene, el tipo de su letra. */
const publicada = (n, letra) => D.viviendas.find((v) => v.id === n + letra);
const tipoDe = (n, letra) => publicada(n, letra) ?? (D.tipos?.[grupo(n)]?.[letra] ? { ...D.tipos[grupo(n)][letra], id: n + letra, planta: n } : null);
const resumen = (n) => { const k = letras(n).length; return k ? plural(k, 'vivienda', 'viviendas') : D.sin_viviendas; };
const nombrar = (e) => D.nombres?.[e.id] ?? e.nombre ?? e.id;
const conPano = (j) => (interiores[j] ?? []).filter((e) => hayAlguno(`pano_${j}_${e.id}`));
/** El juego de panoramicas que ensena una vivienda: el suyo o el de otra del mismo tipo. */
const juego = (n, letra) => {
  if (!letra) return null;
  if (conPano(n + letra).length) return n + letra;
  return [D.muestra?.[grupo(n)]?.[letra]].flat().find((m) => m && conPano(m).length) ?? null;
};
const hayBalcon = (n, letra) => !!letra && hayAlguno(`balcon_${n}${letra}`);
const visitable = (n, letra) => !!letra && (hayBalcon(n, letra) || !!juego(n, letra));
const fachadas = (n, letra) => {
  const [U, V] = geo.d.fachada.muro, k = geo.contornos(n)[letra], s = new Set();
  for (const p of [k.casa, ...(k.fuera ?? [])]) p.forEach((a, i) => { const b = p[(i + 1) % p.length];
    if (Math.abs(Math.abs(a[0]) - U) < .3 && Math.abs(a[0] - b[0]) < .3) s.add(a[0] > 0 ? 'este' : 'oeste'); if (Math.abs(Math.abs(a[1]) - V) < .3 && Math.abs(a[1] - b[1]) < .3) s.add(a[1] > 0 ? 'norte' : 'sur'); });
  return ['norte', 'sur', 'este', 'oeste'].filter((x) => s.has(x)).join(' y ');
};

// ================================================================ ficha
/** El plano de la planta con sus viviendas: se elige tocando. */
function pintarPlano(n, letra) {
  const svg = $('#plano');
  if (!geo || !letras(n).length) { svg.replaceChildren(); return; }
  const [U, V] = geo.d.fachada.banda, k = geo.contornos(n), pt = (p) => p.map(([u, v]) => `${u.toFixed(2)},${(-v).toFixed(2)}`).join(' ');
  const centro = (p) => { let a = 0, x = 0, y = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length], w = q[0] * r[1] - r[0] * q[1]; a += w; x += (q[0] + r[0]) * w; y += (q[1] + r[1]) * w; }); return [x / a / 3, -y / a / 3]; };
  svg.setAttribute('viewBox', n === 1 ? '-16.5 -12.7 32 28.6' : '-12.4 -12.7 28 25.4');      // en la 1 cabe tambien el jardin
  svg.replaceChildren(svgEl('rect', { x: -U, y: -V, width: 2 * U, height: 2 * V, class: 'losa' }), ...Object.entries(k).map(([l, c]) => {
    const [x, y] = centro(c.casa), v = tipoDe(n, l);
    return svgEl('g', { class: `casa${l === letra ? ' elegida' : ''}${visitable(n, l) ? ' con' : ''}`, role: 'button', tabindex: 0, 'aria-pressed': l === letra, 'aria-label': `Vivienda ${n}${l}${v ? `, ${plural(v.dormitorios, 'dormitorio', 'dormitorios')}` : ''}, fachadas ${fachadas(n, l)}`,
      onclick: () => ir({ vista: 'ficha', planta: n, vivienda: l }), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ir({ vista: 'ficha', planta: n, vivienda: l }); } },
      onpointerenter: () => pintarCasa(n, l), onpointerleave: () => pintarCasa() },
    ...(c.fuera ?? []).map((p) => svgEl('polygon', { points: pt(p), class: 'terraza' })), svgEl('polygon', { points: pt(c.casa) }), ...(c.dentro ? [svgEl('polygon', { points: pt(c.dentro), class: 'balcon' })] : []), svgEl('text', { x, y: y + 1.15 }, l));
  }), svgEl('g', { class: 'norte', transform: `translate(${U + 1.9} ${-V + 2.6}) rotate(${geo.d.giro})` }, svgEl('path', { d: 'M0 2.2V-1.4M-.9 -.4L0 -1.6L.9 -.4' }), svgEl('text', { x: 0, y: -2.2 }, 'N')));
}

function llenarFicha(n, letra) {
  const suyas = deLaPlanta(n), i = plantas.indexOf(n), caja = $('#ficha-cuerpo'), pie = $('#ficha-pie'), v = letra && tipoDe(n, letra), pub = letra && publicada(n, letra), j = juego(n, letra);
  $('#ficha-numero').textContent = letra ? n + letra : n;
  $('#ficha-titulo small').textContent = letra ? 'Vivienda' : 'Planta';
  $('#ficha').classList.toggle('de-casa', !!letra);
  $('#ficha-sube').disabled = i >= plantas.length - 1;
  $('#ficha-baja').disabled = i <= 0;
  caja.scrollTop = 0;
  pintarPlano(n, letra);
  const partes = [], fila = (a, b) => crea('tr', {}, crea('td', {}, a), crea('td', {}, b));
  if (letra) {
    if (v) partes.push(crea('p', { class: 'resumen' }, `${plural(v.dormitorios, 'dormitorio', 'dormitorios')}, ${plural(v.banos, 'baño', 'baños')}`, crea('span', {}, `Da al ${fachadas(n, letra).replace(' y ', ' y al ')}`)));
    if (pub) {
      partes.push(crea('table', { class: 'medidas', 'aria-label': 'Superficies' }, crea('tbody', {}, fila('Construida con zonas comunes', `${m2(pub.m2)} m²`), fila('Útil', `${m2(pub.util)} m²`), fila(pub.planta === 1 ? 'Terrazas y jardín' : 'Terraza', `${m2(pub.terraza)} m²`))));
      partes.push(crea('p', { class: 'precio' }, 'Precio', crea('b', {}, D.precio)));
    } else partes.push(crea('p', { class: 'nota' }, 'Superficie sin publicar: el plano es orientativo.'));
    const pl = planoDe(n, letra);
    if (pl) partes.splice(v ? 1 : 0, 0, crea('button', { type: 'button', class: 'plano3d', 'aria-label': `Ampliar el plano de la ${n}${letra}`, onclick: () => ampliarPlano(n, letra) },
      crea('img', { src: url(`plano_${pl.tipo}_s.webp`), alt: '', width: pl.ancho, height: pl.alto, class: pl.espejo ? 'vuelta' : null, decoding: 'async' }), crea('span', {}, 'Ampliar el plano')));
    if (j) {
      partes.push(crea('h3', {}, 'Estancias en 360'));
      partes.push(crea('ul', { class: 'lista-estancias' }, ...conPano(j).map((e) => crea('li', {}, crea('button', { type: 'button', onclick: () => ir({ vista: 'sala', planta: n, vivienda: letra, estancia: e.id }) },
        crea('span', { class: 'mini', 'data-mini': `${j}_${e.id}` }), crea('span', { class: 'nombre' }, nombrar(e)), icono('M9 5l7 7-7 7'))))));
      partes.push(crea('p', { class: 'nota' }, j === n + letra ? 'Levantado de su plano. Muebles y acabados de ejemplo.' : `Se enseña la ${j}, del mismo tipo: cambian la altura y la orientación de las vistas. Muebles y acabados de ejemplo.`));
    } else if (!pl) partes.push(crea('p', { class: 'nota' }, 'El interior de esta vivienda todavía no está hecho.'));
  } else if (letras(n).length) {
    partes.push(crea('p', { class: 'vacia' }, 'Elige una vivienda'));
    partes.push(crea('table', { class: 'viviendas', 'aria-label': 'Viviendas de la planta' }, crea('tbody', {}, ...letras(n).map((l) => { const q = tipoDe(n, l); return crea('tr', {}, crea('td', {},
      crea('button', { type: 'button', onclick: () => ir({ vista: 'ficha', planta: n, vivienda: l }), onpointerenter: () => pintarCasa(n, l), onpointerleave: () => pintarCasa() }, crea('b', {}, n + l), crea('span', {}, q ? plural(q.dormitorios, 'dormitorio', 'dormitorios') : ''), crea('i', {}, publicada(n, l) ? `${m2(q.m2)} m²` : planoDe(n, l) ? 'Ver plano' : 'Sin ficha')))); }))));
    if (suyas.length < letras(n).length) partes.push(crea('p', { class: 'nota' }, 'Donde pone «Ver plano» no hay superficie publicada: el plano es orientativo.'));
  } else partes.push(crea('p', { class: 'vacia' }, D.sin_viviendas));
  partes.forEach((p, k) => p.style.setProperty('--i', k + 1));
  caja.replaceChildren(...partes);
  pie.replaceChildren(...[
    visitable(n, letra) ? crea('button', { type: 'button', class: 'boton lleno', onclick: () => ir({ vista: hayBalcon(n, letra) ? 'balcon' : 'sala', planta: n, vivienda: letra, estancia: conPano(j)[0]?.id }) }, hayBalcon(n, letra) ? `Subir a la ${n}${letra}` : `Entrar en la ${n}${letra}`) : null,
    crea('button', { type: 'button', class: 'boton', onclick: () => avisar('info') }, visitable(n, letra) && estrecho() ? 'Información' : 'Solicitar información')].filter(Boolean));
  ponerMiniaturas();
}

/** El plano amueblado de una vivienda: el de su tipo, del derecho o en espejo. */
function planoDe(n, letra) {
  const q = planos?.viviendas[n + letra], t = q && planos.tipos[q[0]];
  return t && hay(`plano_${q[0]}_s.webp`) ? { ...t, tipo: q[0], espejo: !!q[1] } : null;
}
function ampliarPlano(n, letra) {
  const p = planoDe(n, letra), dlg = $('#lamina'), id = n + letra, sup = (e) => (typeof e.m2 === 'object' && e.m2 ? e.m2[letra] : e.m2);
  const chica = url(`plano_${p.tipo}_s.webp`), im = crea('img', { src: chica, alt: `Plano amueblado de la ${id}, visto desde arriba`, width: p.ancho, height: p.alto, class: p.espejo ? 'vuelta' : null });
  const g = new Image(); g.onload = () => { im.src = g.src; }; g.src = url(`plano_${p.tipo}.webp`);
  $('.lamina-dibujo', dlg).replaceChildren(crea('div', { style: `aspect-ratio:${p.ancho}/${p.alto};--r:${p.ancho / p.alto}` }, im, ...p.estancias.map((e, k) => crea('span', { style: `left:${(p.espejo ? 1 - e.x : e.x) * 100}%;top:${e.y * 100}%` }, crea('b', {}, String(k + 1)), crea('em', {}, e.n)))));
  $('h2', dlg).textContent = id;
  $('tbody', dlg).replaceChildren(...p.estancias.map((e, k) => crea('tr', {}, crea('td', {}, String(k + 1)), crea('td', {}, e.n), crea('td', {}, sup(e) ? `${p.publicado ? '' : 'unos '}${p.publicado ? m2(sup(e)) : Math.round(sup(e))} m²` : ''))));
  $('.nota', dlg).textContent = `${p.publicado ? (publicada(n, letra) ? 'Superficies útiles según su plano publicado.' : 'Superficies útiles del plano publicado para este tipo de vivienda.') : 'Esta vivienda no tiene plano publicado: la distribución sale del croquis general de la planta y las superficies son aproximadas.'} Muebles y acabados de ejemplo.`;
  dlg.showModal(); dlg.scrollTop = 0;
}

function ponerMiniaturas() {
  const e = ESTADOS[luz.meta];
  $$('[data-mini]').forEach(async (c) => {
    const id = c.dataset.mini;
    c.dataset.pide = e;
    const cual = [e, 'atardecer', 'dia', 'noche'].find((x) => hay(`mini_${id}_${x}.webp`));
    const src = cual && await miniatura(id, cual);
    if (!src || c.dataset.pide !== e || !c.isConnected) return;
    const im = crea('img', { alt: '', src });
    c.append(im);
    setTimeout(() => { while (c.children.length > 1 && c.lastChild === im) c.firstChild.remove(); }, 700);
  });
}

// ================================================================ video
const video = $('#vuelo');
const nombreVideo = (base, n) => {
  const e = ESTADOS[luz.meta];
  if (hay(`${base}_${n}_${e}.mp4`) && url(`${base}_${n}_${e}.mp4`).includes('?')) return `${base}_${n}_${e}.mp4`;   // opcional: uno por estado
  return e === D.video_estado && hay(`${base}_${n}.mp4`) ? `${base}_${n}.mp4` : null;
};
function preparar(nombre) {
  if (!nombre || reducido()) return;
  const u = url(nombre);
  if (video.dataset.src !== u) { video.dataset.src = u; video.src = u; video.load(); }
}

/** Reproduce y resuelve cuando va a terminar (true) o si no se puede (false). El ultimo cuadro queda puesto. */
function reproducir(nombre, desde, hasta) {
  return new Promise((fin) => {
    if (!nombre || reducido()) return fin(false);
    preparar(nombre);
    let vivo = true, empezado = false, ultimo = -1, quieto = 0;
    const limpia = (r) => {
      if (!vivo) return;
      vivo = false; saltarVuelo = null; clearInterval(vigia);
      ['playing', 'timeupdate', 'ended', 'error'].forEach((e) => video.removeEventListener(e, oye));
      cuerpo.classList.remove('con-video');
      fin(r);
    };
    const coloca = (g, s) => {                      // mismo encuadre que la imagen de la que sale y a la que llega
      const W = innerWidth, H = innerHeight, r = video.videoWidth ? video.videoWidth / video.videoHeight : 16 / 9, w = Math.max(W, H * r), h = w / r;
      const x = limita(g.q[0] * W - g.p[0] * w, W - w, 0), y = limita(g.q[1] * H - g.p[1] * h, H - h, 0);
      Object.assign(video.style, { width: `${w}px`, height: `${h}px`, transition: `opacity .5s ease${s ? `, transform ${s}s ease-in-out` : ''}`, transform: `translate(${x}px, ${y}px)` });
    };
    const oye = (e) => {
      if (e.type === 'error') return limpia(false);
      if (e.type === 'playing' && !empezado) {
        empezado = true;
        coloca(desde); void video.offsetWidth;
        coloca(hasta, Math.max(.5, (video.duration || 3) * .9));
        video.classList.add('visible'); cuerpo.classList.add('con-video');
      }
      if (e.type === 'ended' || (video.duration && video.currentTime > video.duration - .12)) limpia(true);
    };
    ['playing', 'timeupdate', 'ended', 'error'].forEach((e) => video.addEventListener(e, oye));
    const vigia = setInterval(() => {               // si no arranca o se atasca, se sigue sin el
      quieto = video.currentTime === ultimo ? quieto + 1 : 0; ultimo = video.currentTime;
      if (quieto >= (empezado ? 6 : 10)) limpia(empezado);
    }, 300);
    saltarVuelo = () => limpia(empezado);
    if (video.error) return limpia(false);
    video.currentTime = 0;
    video.play().catch(() => limpia(false));
  });
}
const quitarVideo = () => { video.style.transition = 'opacity .6s ease'; video.classList.remove('visible'); setTimeout(() => { if (!video.classList.contains('visible')) video.pause(); }, 650); };

// ================================================================ navegacion
const lugar = (d) => (d.vista === 'torre' ? '' : d.vista === 'ficha' ? (d.vivienda ? `#${d.planta}${d.vivienda}` : `#planta-${d.planta}`) : `#${d.planta}${d.vivienda}/${d.vista === 'balcon' ? 'balcon' : d.estancia}`);
function leerLugar() {
  const m = decodeURIComponent(location.hash).match(/^#(?:planta-(\d+)|(\d+)([A-Z]))(?:\/([\w-]+))?$/);
  const planta = m && +(m[1] ?? m[2]);
  if (!m || !plantas.includes(planta)) return { vista: 'torre' };
  let vivienda = letras(planta).includes(m[3]) ? m[3] : null;
  if (m[4] && !vivienda) vivienda = letras(planta).find((l) => conPano(planta + l).length) ?? null;      // enlaces de la version anterior
  if (!m[4] || !visitable(planta, vivienda)) return { vista: 'ficha', planta, vivienda };
  if (m[4] === 'balcon' && hayBalcon(planta, vivienda)) return { vista: 'balcon', planta, vivienda };
  return conPano(juego(planta, vivienda)).some((e) => e.id === m[4]) ? { vista: 'sala', planta, vivienda, estancia: m[4] } : { vista: 'ficha', planta, vivienda };
}

function poner(vista) {
  S.vista = vista;
  cuerpo.dataset.vista = vista;
  const activo = { portada: ['torre'], ascensor: ['torre'], ficha: ['ficha'], situacion: ['vuelo', 'balcon', 'sala'], entrar: ['balcon'], estancias: ['balcon', 'sala'], saltar: ['vuelo'], sala: ['sala'] };
  for (const [id, v] of Object.entries(activo)) $(`#${id}`).inert = !v.includes(vista);
  marcar(null);
}
const decir = (t) => { $('#voz').textContent = t; };
const enfocar = (e) => e?.focus({ preventScroll: true });

async function ir(d, { historial = true, directo = false } = {}) {
  if (d.vista === 'sala' && S.vista === 'sala' && d.planta === S.planta && d.vivienda === S.vivienda && !directo && !reducido() && cuerpo.classList.contains('con-paseo') && visor.paseo.camino?.id !== d.estancia && visor.paseo.irA(d.estancia)) return;      // de una estancia a otra se va andando; si se vuelve a pedir la misma, de golpe
  const yo = ++turno, sigo = () => yo === turno, antes = { ...S };
  saltarVuelo?.();
  if (giro?.sola && d.vista !== 'torre') giro.soltar(0);      // al elegir algo deja de girar
  cuerpo.classList.remove('con-menu'); $('#abre-menu').setAttribute('aria-expanded', 'false');
  if (historial && lugar(d) !== location.hash) history.pushState(null, '', lugar(d) || location.pathname);
  const id = d.vivienda ? d.planta + d.vivienda : null, j = juego(d.planta, d.vivienda), e = (interiores[j] ?? []).find((x) => x.id === d.estancia);
  document.title = [d.vista === 'sala' && e ? nombrar(e) : null, d.vista !== 'torre' ? id ?? `Planta ${d.planta}` : null, D.marca].filter(Boolean).join(' · ');
  const dentro = antes.vista === 'balcon' || antes.vista === 'sala' || antes.vista === 'vuelo';
  if (d.vista !== 'sala') cerrarSala();

  if (d.vista === 'torre' || d.vista === 'ficha') {
    if (dentro && antes.planta !== null) { torre.viaje?.fin(false); torre.viaje = null; torre.encuadrar(encuadres.dentro(antes.planta, 3.2, antes.vivienda)); }   // se sale por donde se estaba
    S.planta = d.vista === 'ficha' ? d.planta : null; S.vivienda = d.vista === 'ficha' ? d.vivienda ?? null : null; S.estancia = null;
    if (d.vista === 'ficha') { llenarFicha(d.planta, S.vivienda); preparar(nombreVideo('vuelo', id)); }
    ver(balcon.capa, false); quitarVideo();
    poner(d.vista);
    const ya = directo || reducido(), a = d.vista === 'ficha' && giro?.hay && !d.quieta ? { i: S.vivienda ? geo.mejor(d.planta, S.vivienda) : giro.i, k: Math.min(giro.k, 2) } : giro?.hay ? { i: giro.i, k: giro.k } : null;      // la torre se vuelve hasta ensenar la vivienda
    const cuadro_ = desde(a, () => (d.vista === 'torre' ? encuadres.torre() : encuadres.ficha(d.planta)));
    let viaje = null;
    if (ya) { lente.ir(1, 0, 0); torre.encuadrar(cuadro_); if (a && giro) giro.ir(a.i, 0, a.k); } else viaje = torre.viajar(cuadro_, dentro ? 1900 : antes.vista === 'ficha' && d.vista === 'ficha' ? 850 : 1250, a);
    if (d.vista === 'ficha') { decir(id ? `Vivienda ${id}` : `Planta ${d.planta}. ${resumen(d.planta)}`); if (antes.vista !== 'ficha') enfocar($('#ficha-titulo')); }
    else { decir('Torre completa'); if (antes.planta !== null) enfocar($(`#ascensor [data-n="${antes.planta}"]`)); }
    Promise.resolve(viaje).then(() => sigo() && marcar(marcada));   // la planta se enciende cuando la torre se para
    return;
  }

  // hacia el balcon o una estancia
  S.planta = d.planta; S.vivienda = d.vivienda;
  $('#situacion h2').textContent = id;
  $('#situacion .lugar').textContent = d.vista === 'balcon' ? 'Balcón' : nombrar(e);
  pintarEstancias(d);
  if (!dentro || antes.planta !== d.planta || antes.vivienda !== d.vivienda) {
    poner('vuelo');
    const llega = hayBalcon(d.planta, d.vivienda) ? balcon.cargar(`balcon_${id}`) : Promise.resolve(false);
    if (!directo) await volar(d.planta, id, llega, sigo);
    if (!sigo()) return;
    if (await llega) { if (!sigo()) return; balcon.encuadrar(encuadres.balcon()); ver(balcon.capa, true, directo); }
    else if (directo) torre.encuadrar(encuadres.dentro(d.planta, 3)); else await torre.viajar(encuadres.dentro(d.planta, 3), 1200);
  }
  if (d.vista === 'balcon') {
    S.estancia = null;
    ver(balcon.capa, true);
    balcon.encuadrar(encuadres.balcon(), dentro && !reducido() ? 1400 : 0);
    poner('balcon'); quitarVideo();
    decir(`Balcón de la ${id}`);
    enfocar($('#entrar').textContent ? $('#entrar') : $('#situacion h2'));
    preparar(nombreVideo('entrada', id));
    return;
  }
  await entrar(d, antes, directo, sigo);
}

/** De la torre al balcon: el video si lo hay para esta luz; si no, un acercamiento que funde. */
async function volar(n, id, llega, sigo) {
  const nombre = nombreVideo('vuelo', id);
  if (nombre && !reducido()) {
    preparar(nombre);
    await torre.viajar(encuadres.completa(), 900, giro?.hay ? { i: 0, k: giro.base } : null);      // el vuelo sale de la portada
    if (!sigo()) return;
    if (await reproducir(nombre, encuadres.completa(), encuadres.balcon())) {
      if (!sigo()) return;
      if (await llega) { balcon.encuadrar(encuadres.balcon()); ver(balcon.capa, true, true); }
      await cuadro();
      quitarVideo();
      return;
    }
    quitarVideo();
    if (!sigo()) return;
  }
  if (reducido()) return;
  const a = giro?.hay ? { i: S.vivienda && !geo.vivienda(n, S.vivienda).length ? geo.mejor(n, S.vivienda) : giro.i, k: giro.k } : null;
  const viaje = torre.viajar(desde(a, () => encuadres.dentro(n)), 2100, a);
  const [ok] = await Promise.all([llega, espera(torre.viaje.dura * .62)]);
  if (!ok) await viaje;
  if (!sigo() || !ok) return;
  balcon.encuadrar(encuadres.balcon(1.2));
  ver(balcon.capa, true);
  balcon.encuadrar(encuadres.balcon(), 2000, 'cubic-bezier(.15,.6,.2,1)');
  await espera(1300);
}

/** Del balcon (o de otra estancia) a la panoramica. */
async function entrar(d, antes, directo, sigo) {
  visor ??= new Visor360($('#visor'), { reducido: reducido(), alMover: () => { cuerpo.classList.remove('con-pista'); try { sessionStorage.vista360 = 1; } catch { /* modo privado */ } } });
  if (visor.paseo === undefined) { visor.paseo = Paseo.sirve(visor) ? new Paseo(visor, { alEntrar }) : null; if (visor.paseo) palanca($('#palanca'), visor.paseo, () => visor.primerToque()); }
  visor.reducido = reducido();
  visor.luz = luz.t; visor.destino = Math.round(luz.meta);
  const j = juego(d.planta, d.vivienda), id = d.planta + d.vivienda, E = interiores[j].find((x) => x.id === d.estancia), deSala = antes.vista === 'sala', primera = d.estancia === conPano(j)[0]?.id;
  let conVideo = false;
  const abrir = () => visor.abrir(`${j}_${d.estancia}`, {
    zoom: conVideo ? (innerWidth < innerHeight ? 1.254 : 1) : .88,      // en vertical la foto abarca 74 grados y el video 62: empieza igual y se abre
    mira: E[conVideo ? 'entrada' : 'rumbo'] ?? 0,
    baja: conVideo ? 0 : E.baja ?? 0,          // hacia donde mira el video al acabar, para enlazar sin salto
    antes: () => {
      if (!deSala || directo) { if (visor.paseo) visor.paseo.id = null; return; }
      const f = $('#fundido');                      // copia de lo que se ve, que se desvanece encima de lo nuevo
      visor.medir();
      const hay = visor.copiarEn(f); if (visor.paseo) visor.paseo.id = null; if (!hay) return;
      f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducido() ? 200 : 900, easing: 'ease' });
    },
  });
  if (!deSala && !directo && primera) {
    const v = nombreVideo('entrada', id);
    if (v && !reducido()) { poner('vuelo'); conVideo = await reproducir(v, encuadres.balcon(), { p: [.5, .5], q: [.5, .5] });      // acaba centrado, como abre la panoramica
      if (!sigo()) return; }
  }
  if (!deSala && !conVideo && !directo && !reducido()) balcon.encuadrar(encuadres.balcon(1.35), 1500, 'cubic-bezier(.5,0,.5,1)');
  $('#sala').classList.toggle('ya', directo || conVideo);
  // el lienzo necesita tamano antes de pintar
  visor.medir();
  const andar = visor.paseo?.abrir(j);
  const ok = await abrir();
  if (!sigo() || ok === null) return;
  if (!ok) { quitarVideo(); decir('Esta estancia todavía no tiene imagen'); return ir({ vista: hayBalcon(d.planta, d.vivienda) ? 'balcon' : 'ficha', planta: d.planta, vivienda: d.vivienda }, { historial: false }); }
  S.estancia = d.estancia;
  andar?.then((si) => { cuerpo.classList.toggle('con-paseo', si); $('#palanca').inert = !si; if (si && sigo()) visor.paseo.situar(d.estancia); });
  visor.dibujar();
  visor.encender();
  $('#sala').classList.add('visible');
  poner('sala');
  if (conVideo) { await cuadro(); quitarVideo(); }
  const nombre = nombrar(E);
  $('#visor').setAttribute('aria-label', `${nombre}, vista en 360 grados. Flechas para mirar, más y menos para acercar, Inicio para volver al frente.`);
  decir(`${nombre}, vivienda ${id}`);
  if (!visor.tocado) cuerpo.classList.add('con-pista');
  if (!deSala || document.activeElement === cuerpo) enfocar($('#visor'));
}

/** Se ha cruzado una puerta andando: cambia el rotulo, la lista y la direccion, sin tocar la vista. */
function alEntrar(estancia) {
  if (S.vista !== 'sala' || S.estancia === estancia) return;
  S.estancia = estancia; const e = interiores[juego(S.planta, S.vivienda)].find((x) => x.id === estancia), id = S.planta + S.vivienda, n = nombrar(e);
  $('#situacion .lugar').textContent = n; document.title = [n, id, D.marca].join(' · '); pintarEstancias({ ...S }); history.replaceState(null, '', lugar(S));
  $('#visor').setAttribute('aria-label', `${n}, vista en 360 grados. Flechas para mirar, W y S para andar, más y menos para acercar, Inicio para volver al frente.`); decir(n);
}

function cerrarSala() {
  cuerpo.classList.remove('con-pista');
  const s = $('#sala');
  if (!s.classList.contains('visible')) return;
  s.classList.remove('ya', 'visible');
  visor.apagar();
  const t = visor.turno;
  setTimeout(() => { if (visor.turno === t && !s.classList.contains('visible')) { visor.turno++; visor.paseo?.cerrar(); cuerpo.classList.remove('con-paseo'); visor.soltar(); visor.estancia = null; } }, 1300);
}

function pintarEstancias(d) {
  const lista = conPano(juego(d.planta, d.vivienda)), nav = $('#estancias'), base = { planta: d.planta, vivienda: d.vivienda };
  const boton = (texto, destino, actual) => crea('button', { type: 'button', 'aria-current': actual ? 'true' : null, onclick: () => !actual && ir(destino) }, texto);
  const foco = nav.contains(document.activeElement);
  nav.replaceChildren(...(hayBalcon(d.planta, d.vivienda) ? [boton('Balcón', { vista: 'balcon', ...base }, d.vista === 'balcon')] : []),
    ...lista.map((e) => boton(nombrar(e), { vista: 'sala', ...base, estancia: e.id }, d.vista === 'sala' && e.id === d.estancia)));
  if (foco) enfocar($('[aria-current]', nav));
  $('[aria-current]', nav)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reducido() ? 'auto' : 'smooth' });
  const p = lista[0], b = $('#entrar');
  b.textContent = p ? 'Ver el interior' : '';
  b.onclick = () => p && ir({ vista: 'sala', ...base, estancia: p.id });
}

// ================================================================ avisos
function avisar(cual) {
  const t = $('#aviso-titulo'), c = $('#aviso-texto'), dlg = $('#aviso');
  const demo = 'Esto es una maqueta de demostración: el botón no envía nada ni guarda ningún dato.';
  if (cual === 'visita') { t.textContent = 'Reservar visita'; c.replaceChildren(crea('p', {}, demo), crea('p', {}, 'En la web definitiva aquí iría la agenda de visitas.')); }
  if (cual === 'info') { t.textContent = 'Solicitar información'; c.replaceChildren(crea('p', {}, demo), crea('p', {}, 'En la web definitiva aquí iría el contacto con la comercializadora.')); }
  if (cual === 'ubicacion') {
    t.textContent = 'Ubicación'; c.replaceChildren(crea('p', { class: 'grande' }, D.direccion, crea('br'), D.poblacion));
    const e = ESTADOS[Math.round(luz.t)], foto = url(`barrio_${e}${estrecho() ? '_s' : ''}.webp`);
    if (foto) leerMedioJSON('barrio.json').then((b) => {
      if (!b || t.textContent !== 'Ubicación') return;
      const sitio = (l, i) => crea('li', {}, crea('b', {}, String(i + 1)), crea('span', {}, l.nombre), crea('i', {}, l.m < 1000 ? `${l.m} m` : `${(l.m / 1000).toFixed(1).replace('.', ',')} km`));
      c.append(crea('figure', { class: 'barrio' }, crea('img', { src: foto, alt: 'El barrio desde el aire, con la torre en primer término', width: 1920, height: 1200 }),
        crea('strong', { style: `left:${b.torre.x * 100}%;top:${b.torre.y * 100}%` }, D.marca ?? 'Torre Geim IV'),
        ...b.lugares.map((l, i) => crea('b', { style: `left:${l.x * 100}%;top:${l.y * 100}%`, title: l.nombre }, String(i + 1)))),
      crea('ol', { class: 'sitios' }, ...b.lugares.map(sitio)), crea('p', { class: 'nota' }, `Distancias en línea recta. Vista simulada. ${b.credito}.`));
    });
  }
  if (cual === 'viviendas') {
    t.textContent = 'Viviendas';
    c.replaceChildren(crea('table', { class: 'catalogo' }, crea('tbody', {}, ...D.viviendas.map((v) => crea('tr', {}, crea('td', {}, crea('button', {
      type: 'button', 'aria-label': `Vivienda ${v.id}, ${plural(v.dormitorios, 'dormitorio', 'dormitorios')}, ${m2(v.m2)} metros cuadrados`,
      onclick: () => { dlg.close(); ir({ vista: 'ficha', planta: v.planta, vivienda: v.id.slice(-1) }); } },
    crea('b', {}, v.id), crea('span', {}, estrecho() ? `${v.dormitorios} dorm.` : plural(v.dormitorios, 'dormitorio', 'dormitorios')), crea('span', {}, plural(v.banos, 'baño', 'baños')), crea('i', {}, `${m2(v.m2)} m²`))))))),
    crea('p', { class: 'nota' }, 'Superficie construida con zonas comunes, según los planos publicados.'), crea('p', { class: 'precio' }, 'Precio', crea('b', {}, D.precio)));
  }
  dlg.classList.toggle('ancho', cual === 'ubicacion' && !!url('barrio_atardecer.webp'));
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

// ================================================================ arranque
function textos() {
  $$('[data-dato]').forEach((e) => {
    const v = D[e.dataset.dato];
    if (Array.isArray(v)) e.replaceChildren(...v.map((l) => crea('span', {}, l + ' '))); else if (v) e.textContent = v;
  });
  const v = D.viviendas, dor = v.map((x) => x.dormitorios), sup = v.map((x) => x.m2);
  const rango = (a, f) => (Math.min(...a) === Math.max(...a) ? f(a[0]) : `${f(Math.min(...a))} a ${f(Math.max(...a))}`);
  const cifras = v.length ? [[String(v.length), 'viviendas con medidas'], [rango(dor, String), 'dormitorios'], [rango(sup, m2), 'metros cuadrados'], [D.precio, 'precio']] : [];
  $('#cifras').replaceChildren(...cifras.map(([n, t]) => crea('div', {}, crea('dt', {}, t), crea('dd', {}, n))));
}

function botonera() {
  $('#ascensor').replaceChildren(...[...plantas].reverse().map((n) => crea('button', {
    type: 'button', 'data-n': n, class: letras(n).some((l) => conPano(n + l).length) ? 'con' : null, 'aria-label': `Planta ${n}. ${resumen(n)}`,
    onclick: () => ir({ vista: 'ficha', planta: n }), onpointerenter: () => marcar(n), onpointerleave: () => marcar(null), onfocus: (e) => e.target.matches(':focus-visible') && marcar(n), onblur: () => marcar(null),
    onkeydown: (e) => {
      const d = { ArrowUp: 'previousElementSibling', ArrowDown: 'nextElementSibling' }[e.key];
      if (d) { e.preventDefault(); e.target[d]?.focus(); }
    },
  }, String(n))));
}

function eventos() {
  const capa = $('#torre');
  let tiro = null, trasGirar = 0, dedos = new Map(), pinza = null, dedo = false, paraba = false;
  const sirve = () => giro?.hay && (S.vista === 'torre' || S.vista === 'ficha');
  const porPixel = () => giro.n / (innerWidth < innerHeight ? innerWidth * 1.5 : Math.min(innerWidth, 1500) * .85), porAlto = () => 1 / (innerHeight * .17);
  const medio = () => { const [a, b] = [...dedos.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  /** Pellizco: lo que hay entre los dedos se queda entre los dedos. */
  const pellizcar = () => {
    let antes = performance.now();
    const f = (ahora) => {
      if (!pinza) return;
      const k = 1 - Math.exp(-Math.max(1, ahora - antes) / 32), [z, y, x] = pinza.va; antes = ahora;
      if (Math.abs(z - lente.zoom) > .0004 || Math.abs(y - lente.y) > .1 || Math.abs(x - lente.x) > .1) lente.poner(lente.zoom * (z / lente.zoom) ** k, lente.y + (y - lente.y) * k, lente.x + (x - lente.x) * k);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  };
  const separa = () => { const [a, b] = [...dedos.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  capa.addEventListener('pointerdown', (e) => {
    if (!sirve() || e.button) return;
    dedos.set(e.pointerId, [e.clientX, e.clientY]); giro.usar(); dedo = e.pointerType === 'touch'; paraba = !!(giro.anima || giro.sola || torre.viaje);      // tocarla en marcha es pararla, no elegir
    if (torre.viaje) return;
    if (dedos.size === 2) {
      tiro = null; giro.mano = true; cuerpo.classList.remove('girando'); cuerpo.classList.add('ha-girado'); cancelAnimationFrame(lente.anima);
      if (giro.paso % 1 || giro.alto % 1) giro.soltar(0);      // a medio girar, primero se posa: de cerca siempre se ve una foto entera
      pinza = { d: Math.max(20, separa()), z: lente.zoom, y: lente.y, x: lente.x, c: medio(), va: [lente.zoom, lente.y, lente.x] }; pellizcar(); return;
    }
    if (dedos.size > 2) return;
    giro.parar(); $('#sola').setAttribute('aria-pressed', 'false');
    tiro = { id: e.pointerId, x: e.clientX, y: e.clientY, paso: giro.paso, alto: giro.alto, pan: lente.y, mueve: false, ruta: [[performance.now(), e.clientX, 0]] };
  });
  capa.addEventListener('pointermove', (e) => {
    if (dedos.has(e.pointerId)) dedos.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinza && dedos.size === 2) {
      trasGirar = performance.now(); const { m } = torre, z = limita(pinza.z * separa() / pinza.d, lente.min(), lente.max), k = z / pinza.z, [cx, cy] = medio(), X0 = m.x + m.px * m.w, Y0 = m.y + m.py * m.w / 16 * 9, T = lente.tope(z), L = lente.lado(z);
      pinza.va = [z, limita(cy - Y0 - (pinza.c[1] - Y0 - pinza.y) * k, -T, T), limita(cx - X0 - (pinza.c[0] - X0 - pinza.x) * k, -L, L)]; return;
    }
    if (tiro?.id === e.pointerId) {
      const dx = e.clientX - tiro.x, dy = e.clientY - tiro.y;
      if (!tiro.mueve && Math.hypot(dx, dy) > 7) {
        Object.assign(tiro, { mueve: true, x: e.clientX, y: e.clientY, sube: Math.abs(dy) > Math.abs(dx), px: e.clientX, py: e.clientY, va: [giro.paso, giro.alto] }); giro.mano = true; seguir();
        try { capa.setPointerCapture(e.pointerId); } catch { /* ya suelto */ } cuerpo.classList.add('girando', 'ha-girado'); marcar(null); return;
      }
      if (tiro.mueve) {
        // o se gira o se sube: el dedo manda en una cosa, y la otra se posa. Para cambiar hay que quererlo
        tiro.gx = (tiro.gx ?? 0) * .9 + Math.abs(e.clientX - tiro.px); tiro.gy = (tiro.gy ?? 0) * .9 + Math.abs(e.clientY - tiro.py); tiro.px = e.clientX; tiro.py = e.clientY;
        if (tiro.sube ? tiro.gx > 26 && tiro.gx > tiro.gy * 1.6 : tiro.gy > 26 && tiro.gy > tiro.gx * 1.6) Object.assign(tiro, { sube: !tiro.sube, x: e.clientX, y: e.clientY, paso: Math.round(giro.paso * (tiro.sube ? 1 : giro.sub)) / (tiro.sube ? 1 : giro.sub), alto: giro.k, pan: lente.y, gx: 0, gy: 0, ruta: [[performance.now(), e.clientX, 0]] });
        let k = 0;
        if (tiro.sube) { const T = lente.tope(), y = tiro.pan + (e.clientY - tiro.y), v = limita(y, -T, T); k = (y - v) * porAlto(); if (T) lente.poner(lente.zoom, v); tiro.va = [Math.round(tiro.paso), limita(tiro.alto + k, 0, geo.alturas - 1)]; }
        else tiro.va = [tiro.paso - (e.clientX - tiro.x) * porPixel(), Math.round(tiro.alto)];
        tiro.ruta.push([performance.now(), e.clientX, k]); if (tiro.ruta.length > 6) tiro.ruta.shift(); return;
      }
    }
    if (e.pointerType !== 'touch' && !cuerpo.classList.contains('moviendo')) { const [n, l] = plantaEn(e.clientX, e.clientY); if (n !== marcada || l !== marcar.letra) marcar(n, l); }
  });
  /** La torre va detras del dedo, con un pelo de inercia: asi no da tirones y al cambiar de girar a subir se posa sola. */
  const seguir = () => {
    let t = performance.now();
    const f = (ahora) => {
      if (!tiro?.mueve) return;
      const k = 1 - Math.exp(-Math.max(0, ahora - t) / 45); t = ahora;
      const [p, a] = tiro.va, dp = p - giro.paso, da = a - giro.alto;
      if (Math.abs(dp) > .0005 || Math.abs(da) > .0005) giro.poner(Math.abs(dp) < .004 ? p : giro.paso + dp * k, Math.abs(da) < .003 ? a : giro.alto + da * k);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  };
  const suelta = (e) => {
    dedos.delete(e.pointerId);
    if (pinza) { trasGirar = performance.now(); if (!dedos.size) { const [z, y, x] = pinza.va; pinza = null; giro.mano = false; lente.ir(z, y, 160, x); if (!giro.anima) giro.descansa(); } return; }
    if (tiro?.id !== e.pointerId) return;
    giro.mano = false;
    if (tiro.mueve) { const [a, b] = [tiro.ruta[0], tiro.ruta[tiro.ruta.length - 1]], dt = Math.max(16, performance.now() - a[0]) / 1000, q = performance.now() - b[0] > 90; trasGirar = performance.now(); giro.soltar(q || tiro.sube ? 0 : -(b[1] - a[1]) * porPixel() / dt, q || !tiro.sube ? 0 : (b[2] - a[2]) / dt); }
    else if (giro.paso % 1 || giro.alto % 1) giro.soltar(0);
    tiro = null; cuerpo.classList.remove('girando');
  };
  for (const e of ['gesturestart', 'gesturechange']) document.addEventListener(e, (x) => x.preventDefault(), { passive: false });      // en el iPhone, que el pellizco no agrande la pagina entera
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  capa.addEventListener('dragstart', (e) => e.preventDefault());      // si no, el navegador se lleva la imagen y corta el giro
  capa.addEventListener('pointerup', suelta);
  capa.addEventListener('pointercancel', suelta);
  capa.addEventListener('wheel', (e) => {
    if (!sirve()) return;
    e.preventDefault(); cuerpo.classList.add('ha-girado');
    const z = limita(lente.meta[0] * Math.exp(-limita(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * .0022), lente.min(), lente.max), r = torre.lienzo.getBoundingClientRect(), c0 = r.top + torre.m.py * r.height - lente.y;
    lente.ir(z, z > 1 ? e.clientY - c0 - (e.clientY - c0 - lente.meta[1]) * z / lente.meta[0] : 0, 260);      // lo que hay bajo el puntero se queda a su altura
  }, { passive: false });
  capa.addEventListener('pointerleave', () => marcar(null));
  capa.addEventListener('click', (e) => {
    if ((S.vista !== 'torre' && S.vista !== 'ficha') || performance.now() - trasGirar < 350 || paraba || torre.viaje) return;
    const [n, l] = plantaEn(e.clientX, e.clientY);
    if (dedo && S.vista === 'torre' && n !== null && marcada !== n) { cuerpo.classList.add('ha-girado'); marcar.dedo = true; marcar(n); marcar.dedo = false; return; }      // con el dedo, el primer toque dice que planta es; el segundo entra
    if (n !== null) { if (n !== S.planta || l !== S.vivienda) ir({ vista: 'ficha', planta: n, vivienda: l, quieta: true }); } else if (S.vista === 'ficha') ir({ vista: 'torre' });
  });
  const mando = (f) => () => { cuerpo.classList.add('ha-girado'); $('#sola').setAttribute('aria-pressed', 'false'); f(); };
  $$('[data-gira]').forEach((b) => b.addEventListener('click', mando(() => giro.ir(Math.round(giro.paso / (giro.n / 8) + +b.dataset.gira) * giro.n / 8, 1100))));
  $('#sube').addEventListener('click', mando(() => lente.vertical(1)));
  $('#baja').addEventListener('click', mando(() => lente.vertical(-1)));
  $('#acerca').addEventListener('click', mando(() => lente.ir(lente.meta[0] * 1.42)));
  $('#aleja').addEventListener('click', mando(() => lente.ir(lente.meta[0] > 1 && lente.meta[0] / 1.42 < 1 ? 1 : lente.meta[0] / 1.42)));
  $('#sola').addEventListener('click', (e) => { const va = e.currentTarget.getAttribute('aria-pressed') !== 'true'; cuerpo.classList.add('ha-girado'); e.currentTarget.setAttribute('aria-pressed', va); if (va) giro.sola_(); else giro.soltar(0); });
  $('#ficha-cierra').addEventListener('click', () => ir({ vista: 'torre' }));
  $('#ficha-sube').addEventListener('click', () => ir({ vista: 'ficha', planta: plantas[plantas.indexOf(S.planta) + 1] }));
  $('#ficha-baja').addEventListener('click', () => ir({ vista: 'ficha', planta: plantas[plantas.indexOf(S.planta) - 1] }));
  $('#volver').addEventListener('click', () => ir({ vista: 'torre' }));
  $('#saltar').addEventListener('click', () => saltarVuelo?.());
  $$('[data-ir]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); ir({ vista: 'torre' }); }));
  $$('[data-abre]').forEach((b) => b.addEventListener('click', () => { cuerpo.classList.remove('con-menu'); avisar(b.dataset.abre); }));
  $('#abre-menu').addEventListener('click', (e) => e.currentTarget.setAttribute('aria-expanded', cuerpo.classList.toggle('con-menu')));
  const dlg = $('#aviso'), lamina = $('#lamina');
  $('[data-cierra]', lamina).addEventListener('click', () => lamina.close()); ampliar($('.lamina-dibujo', lamina), lamina);
  lamina.addEventListener('click', (e) => { if (e.target === lamina) lamina.close(); });
  $('[data-cierra]', dlg).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); } });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || dlg.open || lamina.open) return;
    if (cuerpo.classList.contains('con-menu')) { cuerpo.classList.remove('con-menu'); return; }
    if (S.vista === 'vuelo') saltarVuelo?.();
    else if (S.vista === 'sala') ir({ vista: hayBalcon(S.planta, S.vivienda) ? 'balcon' : 'ficha', planta: S.planta, vivienda: S.vivienda });
    else if (S.vista === 'balcon') ir({ vista: 'ficha', planta: S.planta, vivienda: S.vivienda });
    else if (S.vista === 'ficha') ir({ vista: 'torre' });
  });
  const anda = (e, si) => { const k = e.key.toLowerCase(); if (!'wasd'.includes(k) || k.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || S.vista !== 'sala' || !visor?.paseo) return; si ? visor.paseo.teclas.add(k) : visor.paseo.teclas.delete(k); if (si) visor.primerToque(); };
  addEventListener('keydown', (e) => anda(e, true)); addEventListener('keyup', (e) => anda(e, false)); addEventListener('blur', () => visor?.paseo?.teclas.clear());
  addEventListener('popstate', () => ir(leerLugar(), { historial: false }));
  addEventListener('resize', () => { recolocar(); if (!torre.viaje) lente.ir(lente.meta[0], undefined, 0); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && giro?.sola) { giro.soltar(0); $('#sola').setAttribute('aria-pressed', 'false'); } });
}

const SIN_DATOS = { marca: 'Torre Geim IV', titular: ['Torre', 'Geim IV'], precio: 'A consultar', sin_viviendas: 'Sin viviendas publicadas', viviendas: [], direccion: '', poblacion: '' };

async function arrancar() {
  const [datos] = await Promise.all([leerJSON('datos.json'), abrirIndice()]);
  D = { ...SIN_DATOS, video_estado: 'atardecer', ...datos };
  luz.t = luz.meta = Math.max(0, ESTADOS.indexOf(D.luz_inicial ?? 'atardecer'));
  const [pl, es, gi, pn] = await Promise.all(['plantas.json', 'estancias.json', 'giro.json', 'planos.json'].map(leerMedioJSON));
  planos = pn;
  for (const p of pl?.plantas ?? []) if (Number.isFinite(p.n) && p.poligono?.length > 2) poligonos.set(p.n, p.poligono);
  portada = new Map(poligonos);
  if (gi) { geo = new Geometria(gi); const movil = (matchMedia('(pointer: coarse)').matches || innerWidth <= 760) && GiroMovil.sirve() && !/medir=antes/.test(location.search); giro = new (movil ? (/medir=fotos/.test(location.search) ? GiroMovil : Giro3D) : Giro)($('#giro'), geo, { alMover, alParar }); giro.alSola = (va) => $('#sola').setAttribute('aria-pressed', va); cuerpo.classList.toggle('con-giro', giro.hay); }
  plantas = [...new Set([...poligonos.keys(), ...conVivienda()])].sort((a, b) => a - b);
  if (!poligonos.size && plantas.length) plantas = Array.from({ length: Math.max(...plantas) }, (_, i) => i + 1);
  interiores = es?.viviendas ?? {};
  textos(); pintarBandas(); botonera(); mandoLuz(); eventos(); rotularLuz(); aplicarLuz();

  const lista = torre.cargar('torre', (i, im) => {   // el cielo del borde de arriba, para prolongarlo en vertical
    try {
      const c = document.createElement('canvas'); c.width = c.height = 1;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(im, 0, im.naturalHeight * .01, im.naturalWidth, im.naturalHeight * .06, 0, 0, 1, 1);
      CIELO[i] = [...x.getImageData(0, 0, 1, 1).data].slice(0, 3);
      aplicarLuz();
    } catch { /* se queda el color por defecto */ }
  }, !!giro?.hay);
  await Promise.race([lista, espera(6000)]);
  recolocar();
  poner('torre');
  window.maqueta = { giro, lente, geo, torre, ir, get visor() { return visor; } };      // para probar desde la consola
  if (giro) { alParar(); lente.avisa(); if (giro.hay && !navigator.connection?.saveData) { if (giro.m3) { const c = $('#carga'); c.classList.add('medida'); giro.alAvanzar = (x) => c.style.setProperty('--avance', x); giro.usar(); await Promise.race([giro.espera3D(), espera(6000)]); } else setTimeout(() => giro.usar(), 900); } }      // lo primero de la vuelta se trae solo cuando ya se ve la portada
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);      // al entrar, siempre el edificio, aunque la direccion guarde una planta de otra visita
  cuerpo.classList.remove('cargando');
  if (giro?.hay && !mq.matches && !navigator.connection?.saveData) setTimeout(() => {      // si nadie la toca, da una vuelta ella sola
    if (S.vista === 'torre' && !giro.anima && !giro.mano && !document.hidden && !document.querySelector('dialog[open]') && !cuerpo.classList.contains('ha-girado') && !cuerpo.classList.contains('con-menu')) giro.sola_(48, 1);
  }, 3200);
  if (/[?&]medir/.test(location.search)) medir();
}

/** El plano se amplia con dos dedos (o con doble toque) y se arrastra; al cerrar vuelve a su sitio. */
function ampliar(caja, dlg) {
  const dedos = new Map(); let z = 1, x = 0, y = 0, a = null, toque = 0, mueve = 0, cual = null;
  const pon = (suave) => { const d = caja.firstElementChild; if (!d) return; const w = d.offsetWidth * (z - 1) / 2, h = d.offsetHeight * (z - 1) / 2; x = limita(x, -w, w); y = limita(y, -h, h); d.style.transition = suave ? 'transform .25s ease' : 'none'; d.style.transform = z > 1.001 ? `translate(${x}px, ${y}px) scale(${z})` : ''; caja.classList.toggle('ampliada', z > 1.001); };
  const mide = () => { const P = [...dedos.values()], c = caja.getBoundingClientRect(), [p, q = p] = P; return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), x: (p[0] + q[0]) / 2 - c.left - c.width / 2, y: (p[1] + q[1]) / 2 - c.top - c.height / 2, n: P.length }; };
  const empieza = () => { a = dedos.size ? { ...mide(), z, x0: x, y0: y } : null; };
  caja.addEventListener('pointerdown', (e) => { dedos.set(e.pointerId, [e.clientX, e.clientY]); mueve = 0; if (dedos.size < 3) empieza(); if (z > 1.001 || dedos.size === 2) try { caja.setPointerCapture(e.pointerId); } catch {} });
  caja.addEventListener('pointermove', (e) => {
    if (!dedos.has(e.pointerId) || !a) return; const v = dedos.get(e.pointerId); mueve += Math.hypot(e.clientX - v[0], e.clientY - v[1]); dedos.set(e.pointerId, [e.clientX, e.clientY]); if (z <= 1.001 && a.n < 2) return;
    const m = mide(), k = a.n > 1 ? limita(a.z * m.d / Math.max(20, a.d), 1, 4) / a.z : 1; z = a.z * k; x = m.x - (a.x - a.x0) * k; y = m.y - (a.y - a.y0) * k; pon();
  });
  const fin = (e) => {
    if (!dedos.delete(e.pointerId)) return; empieza();
    if (e.type === 'pointerup' && !dedos.size && mueve < 10) { const t = performance.now(); if (t - toque < 320) { const c = caja.getBoundingClientRect(), k = z > 1.001 ? 0 : 2.4; if (k) { x = -(e.clientX - c.left - c.width / 2) * (k - 1); y = -(e.clientY - c.top - c.height / 2) * (k - 1); z = k; } else z = 1; pon(true); toque = 0; } else toque = t; }
  };
  for (const e of ['pointerup', 'pointercancel']) caja.addEventListener(e, fin);
  const cero = () => { z = 1; x = y = 0; dedos.clear(); a = null; pon(); };
  dlg.addEventListener('close', cero); new MutationObserver(() => { if (caja.firstElementChild !== cual) { cual = caja.firstElementChild; cero(); } }).observe(caja, { childList: true });      // otro plano: desde el principio
}

/** Con ?medir en la direccion: cuadros por segundo y lo que cuesta cada cosa en este aparato. Solo se ve; no manda nada a ningun sitio. */
function medir() {
  const c = crea('pre', { style: 'position:fixed;left:8px;top:80px;z-index:99;margin:0;padding:6px 8px;font:11px/1.45 ui-monospace,monospace;background:#000b;color:#7f7;pointer-events:none;white-space:pre' }); document.body.append(c);
  let a = performance.now(), L = [], peor = [], v = 0;
  const f = (t) => {
    const d = t - a; a = t; if (giro?.anima || giro?.mano || lente.anima && cuerpo.classList.contains('acercando') || torre.viaje) { L.push(d); if (L.length > 90) L.shift(); if (d > 40) peor.push(Math.round(d)); if (peor.length > 6) peor.shift(); }
    if (++v % 12 === 0) { const m = L.reduce((s, x) => s + x, 0) / Math.max(1, L.length), q = giro?.dato ?? {}; c.textContent = `${Math.round(1000 / (m || 16.7))} cuadros/s   parones ${peor.join(' ') || 'no'}\npinta ${(q.pinta ?? 0).toFixed(1)}  sube ${(q.sube ?? 0).toFixed(1)}  foto ${(q.ms ?? 0).toFixed(0)} ms\nfotos ${giro?.V?.size ?? '-'}  puntos x${((giro?.lienzo.width ?? 0) / innerWidth).toFixed(2)} de ${devicePixelRatio} (al mover x${(giro?.fluido ?? 0).toFixed(2)})\nfoto parada ${giro?.finas?.length ? giro.finas.at(-1).t.n : 'aun no'}\nperdidas ${q.perdidas ?? '-'}  ${innerWidth}x${innerHeight}  ${giro?.constructor.name}` + (visor?.paseo?.id ? `\npaseo ${visor.paseo.ritmo.toFixed(0)} ms, nivel ${visor.paseo.nivel}` : '') + (giro?.m3 ? `\nmaqueta ${giro.en3D ? 'si, ' + giro.m3.luz : 'no'}  carga ${q.carga3 ?? '-'} ms  prueba ${q.mide?.join(' ') ?? '-'} ms\nnivel ${giro.nivel} de ${giro.NIVEL.length - 1}  foto encima ${(giro.fa ?? 0).toFixed(2)}` : '\nsin maqueta'); }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}

arrancar().catch((e) => { console.error(e); cuerpo.classList.remove('cargando'); });
