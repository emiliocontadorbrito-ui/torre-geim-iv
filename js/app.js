// Recorrido de la maqueta: torre -> ficha -> balcon -> estancias, con una sola luz para todo.
import { ESTADOS, abrirIndice, leerJSON, leerMedioJSON, url, hay, hayAlguno, imagen, miniatura } from './medios.js';
import { Visor360 } from './visor360.js';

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
const S = { vista: 'torre', planta: null, estancia: null };
let turno = 0;                 // cada navegacion nueva anula la que este a medias
let D, plantas = [], poligonos = new Map(), estancias = [], visor = null, saltarVuelo = null;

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
  visor?.ponerLuz(t);
}

function rotularLuz() {
  const i = Math.round(luz.meta), nombre = $(`[data-luz="${i}"]`).textContent;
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
  async cargar(prefijo, alLlegar = () => {}) {
    if (this.prefijo === prefijo) return this.lista;
    this.prefijo = prefijo;
    this.caja.replaceChildren();
    this.capas = [null, null, null];
    this.razon = 16 / 9;
    const trae = async (i) => {
      const im = await imagen(`${prefijo}_${ESTADOS[i]}.jpg`);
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
    this.lista = (async () => { let ok = await trae(orden[0]); const resto = orden.slice(1).map(trae); if (!ok) ok = (await Promise.all(resto)).some(Boolean); return ok; })();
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

const torre = new Grupo($('#torre'));
const balcon = new Grupo($('#balcon'));
const ver = (capa, si, ya = false) => { capa.classList.toggle('ya', ya); if (ya) void capa.offsetWidth; capa.classList.toggle('visible', si); };

// ================================================================ encuadres
const centroTorre = () => {
  const pts = [...poligonos.values()].flat();
  if (!pts.length) return [D.encuadre?.torre_x ?? .5, .5];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const centroPlanta = (n) => {
  const pol = poligonos.get(n);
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
  dentro: (n, escala = 5.5) => ({ p: centroPlanta(n), q: [.5, .5], escala }),
  balcon: (escala = 1) => ({ p: [D.encuadre?.balcon_x ?? .5, .5], q: [.5, .5], escala }),
};

function recolocar() {
  cuerpo.classList.toggle('con-cielo', techo() > 0);
  if (S.vista === 'torre') torre.encuadrar(encuadres.torre());
  if (S.vista === 'ficha') torre.encuadrar(encuadres.ficha(S.planta));
  if (S.vista === 'balcon' || S.vista === 'sala') { torre.encuadrar(encuadres.dentro(S.planta, 3)); balcon.encuadrar(encuadres.balcon()); }
  if (visor && S.vista === 'sala') visor.sucio = true;
  marcar(null);
}

// ================================================================ bandas de cada planta
const SVG = 'http://www.w3.org/2000/svg';
function pintarBandas() {
  const svg = $('#bandas');
  svg.innerHTML = `<defs>
    <linearGradient id="oro" x1="0" x2="1"><stop offset="0" stop-color="#ffd98f" stop-opacity=".62"/><stop offset=".4" stop-color="#ffcd72" stop-opacity=".86"/><stop offset="1" stop-color="#e8b05a" stop-opacity=".58"/></linearGradient>
    <filter id="difuso" filterUnits="userSpaceOnUse" x="-200" y="-200" width="2000" height="1300"><feGaussianBlur stdDeviation="15"/></filter></defs>`;
  for (const [n, pol] of poligonos) {
    const g = document.createElementNS(SVG, 'g');
    g.dataset.n = n;
    const pts = pol.map((p) => `${(p[0] * 1600).toFixed(1)},${(p[1] * 900).toFixed(1)}`).join(' ');
    for (const c of ['halo', 'luz', 'filo']) {
      const e = document.createElementNS(SVG, 'polygon');
      e.setAttribute('points', pts); e.setAttribute('class', c);
      if (c === 'halo') e.setAttribute('filter', 'url(#difuso)');
      g.append(e);
    }
    svg.append(g);
  }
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

/** La planta que hay bajo el puntero: la banda o, entre dos bandas, la mas cercana. */
function plantaEn(cx, cy) {
  const r = torre.lienzo.getBoundingClientRect();
  const x = (cx - r.left) / r.width, y = (cy - r.top) / r.height;
  const t = [];
  for (const [n, pol] of poligonos) { const s = tramo(pol, x); if (s) t.push([n, ...s]); }
  if (!t.length) return null;
  t.sort((a, b) => a[1] - b[1]);
  const paso = t.length > 1 ? (t[t.length - 1][1] - t[0][1]) / (t.length - 1) : .06;
  let mejor = null, d0 = paso * .75;
  for (const [n, a, b] of t) { const d = y < a ? a - y : y > b ? y - b : 0; if (d < d0) { d0 = d; mejor = n; } }
  return mejor;
}

let marcada = null;
function marcar(n) {
  if (S.vista !== 'torre' && S.vista !== 'ficha') n = null;
  marcada = n;
  $$('#bandas g').forEach((g) => { const k = +g.dataset.n; g.classList.toggle('viva', k === n); g.classList.toggle('elegida', S.vista === 'ficha' && k === S.planta); });
  $$('#ascensor button').forEach((b) => b.classList.toggle('viva', +b.dataset.n === n));
  $('#torre').classList.toggle('sobre', n !== null);
  const et = $('#etiqueta'), pol = poligonos.get(n);
  const mostrar = pol && S.vista === 'torre' && performance.now() >= (torre.hasta || 0) && matchMedia('(hover: hover)').matches;
  et.classList.toggle('viva', !!mostrar);
  if (!mostrar) return;
  const r = torre.lienzo.getBoundingClientRect();
  const der = pol.reduce((m, p) => (p[0] > m[0] ? p : m));
  const lado = pol.filter((p) => Math.abs(p[0] - der[0]) < .004);
  const y = lado.reduce((s, p) => s + p[1], 0) / lado.length;
  $('b', et).textContent = `Planta ${n}`;
  const k = deLaPlanta(n).length;
  $('span', et).textContent = k ? plural(k, 'vivienda', 'viviendas') : D.sin_viviendas;
  et.style.transform = `translate(${Math.min(r.left + der[0] * r.width + 12, innerWidth - 210)}px, ${r.top + y * r.height}px) translateY(-50%)`;
}

const deLaPlanta = (n) => D.viviendas.filter((v) => v.planta === n);
const resumen = (n) => { const k = deLaPlanta(n).length; return k ? plural(k, 'vivienda publicada', 'viviendas publicadas') : D.sin_viviendas; };
const conVivienda = () => [...new Set(D.viviendas.map((v) => v.planta))].sort((a, b) => a - b);
const hayBalcon = (n) => hayAlguno(`balcon_${n}`);
const conPano = () => estancias.filter((e) => hayAlguno(`pano_${e.id}`));
const visitable = (n) => deLaPlanta(n).length > 0 && (hayBalcon(n) || conPano().length > 0);

// ================================================================ ficha
function llenarFicha(n) {
  const suyas = deLaPlanta(n), i = plantas.indexOf(n), caja = $('#ficha-cuerpo'), pie = $('#ficha-pie');
  $('#ficha-numero').textContent = n;
  $('#ficha-sube').disabled = i >= plantas.length - 1;
  $('#ficha-baja').disabled = i <= 0;
  caja.scrollTop = 0;
  const partes = [];
  if (suyas.length) {
    partes.push(crea('table', { class: 'viviendas', 'aria-label': 'Viviendas publicadas' }, crea('tbody', {}, ...suyas.map((v) => crea('tr', {},
      crea('th', { scope: 'row' }, v.id), crea('td', {}, plural(v.dormitorios, 'dormitorio', 'dormitorios')),
      crea('td', {}, plural(v.banos, 'baño', 'baños')), crea('td', {}, `${m2(v.m2)} m²`))))));
    partes.push(crea('p', { class: 'precio' }, 'Precio', crea('b', {}, D.precio)));
    if (estancias.length) {
      partes.push(crea('h3', {}, 'Estancias en 360'));
      partes.push(crea('ul', { class: 'lista-estancias' }, ...estancias.map((e) => {
        const ok = hayAlguno(`pano_${e.id}`);
        return crea('li', {}, crea('button', { type: 'button', disabled: ok ? null : '', onclick: () => ir({ vista: 'sala', planta: n, estancia: e.id }) },
          crea('span', { class: 'mini', 'data-mini': e.id }), crea('span', { class: 'nombre' }, e.nombre), ok ? icono('M9 5l7 7-7 7') : crea('small', {}, 'Sin imagen todavía')));
      })));
      partes.push(crea('p', { class: 'nota' }, D.interior?.planta === n ? D.interior.nota : D.interior?.nota_otras ?? 'Interiores de muestra: no corresponden a una vivienda concreta.'));
    }
  } else {
    partes.push(crea('p', { class: 'vacia' }, D.sin_viviendas));
    partes.push(crea('p', { class: 'nota' }, 'Plantas con viviendas publicadas'));
    partes.push(crea('div', { class: 'cerca' }, ...conVivienda().map((k) => crea('button', { type: 'button', 'aria-label': `Planta ${k}`, onclick: () => ir({ vista: 'ficha', planta: k }) }, String(k)))));
  }
  partes.forEach((p, k) => p.style.setProperty('--i', k + 1));
  caja.replaceChildren(...partes);
  pie.replaceChildren(...[
    visitable(n) ? crea('button', { type: 'button', class: 'boton lleno', onclick: () => ir({ vista: hayBalcon(n) ? 'balcon' : 'sala', planta: n, estancia: conPano()[0]?.id }) }, `Subir a la planta ${n}`) : null,
    crea('button', { type: 'button', class: 'boton', onclick: () => avisar('info') }, visitable(n) && estrecho() ? 'Información' : 'Solicitar información')].filter(Boolean));
  ponerMiniaturas();
}

function ponerMiniaturas() {
  const e = ESTADOS[luz.meta];
  $$('[data-mini]').forEach(async (c) => {
    const id = c.dataset.mini;
    c.dataset.pide = e;
    const cual = [e, 'atardecer', 'dia', 'noche'].find((x) => hay(`pano_${id}_${x}.jpg`));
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
const lugar = (d) => (d.vista === 'torre' ? '' : d.vista === 'ficha' ? `#planta-${d.planta}` : `#planta-${d.planta}/${d.vista === 'balcon' ? 'balcon' : d.estancia}`);
function leerLugar() {
  const m = decodeURIComponent(location.hash).match(/^#planta-(-?\d+)(?:\/([\w-]+))?$/);
  if (!m || !plantas.includes(+m[1])) return { vista: 'torre' };
  const planta = +m[1];
  if (!m[2] || !visitable(planta)) return { vista: 'ficha', planta };
  if (m[2] === 'balcon' && hayBalcon(planta)) return { vista: 'balcon', planta };
  return conPano().some((e) => e.id === m[2]) ? { vista: 'sala', planta, estancia: m[2] } : { vista: 'ficha', planta };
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
  const yo = ++turno, sigo = () => yo === turno, antes = { ...S };
  saltarVuelo?.();
  cuerpo.classList.remove('con-menu'); $('#abre-menu').setAttribute('aria-expanded', 'false');
  if (historial && lugar(d) !== location.hash) history.pushState(null, '', lugar(d) || location.pathname);
  const e = estancias.find((x) => x.id === d.estancia);
  document.title = [d.vista === 'sala' ? e?.nombre : null, d.vista !== 'torre' ? `Planta ${d.planta}` : null, D.marca].filter(Boolean).join(' · ');
  const dentro = antes.vista === 'balcon' || antes.vista === 'sala' || antes.vista === 'vuelo';
  if (d.vista !== 'sala') cerrarSala();

  if (d.vista === 'torre' || d.vista === 'ficha') {
    S.planta = d.vista === 'ficha' ? d.planta : null; S.estancia = null;
    if (d.vista === 'ficha') { llenarFicha(d.planta); preparar(nombreVideo('vuelo', d.planta)); }
    if (dentro && antes.planta !== null) torre.encuadrar(encuadres.dentro(antes.planta, 3.2));   // se sale por la planta donde se estaba
    ver(balcon.capa, false); quitarVideo();
    poner(d.vista);
    torre.encuadrar(d.vista === 'torre' ? encuadres.torre() : encuadres.ficha(d.planta), directo || reducido() ? 0 : dentro ? 2100 : 1300);
    if (d.vista === 'ficha') { decir(`Planta ${d.planta}. ${resumen(d.planta)}`); enfocar($('#ficha-titulo')); }
    else { decir('Torre completa'); if (antes.planta !== null) enfocar($(`#ascensor [data-n="${antes.planta}"]`)); }
    setTimeout(() => sigo() && marcar(marcada), torre.hasta - performance.now() + 40);   // la etiqueta espera a que la torre se pare
    return;
  }

  // hacia el balcon o una estancia
  S.planta = d.planta;
  $('#situacion h2').textContent = `Planta ${d.planta}`;
  $('#situacion .lugar').textContent = d.vista === 'balcon' ? 'Balcón' : e.nombre;
  pintarEstancias(d);
  if (!dentro || antes.planta !== d.planta) {
    poner('vuelo');
    const llega = hayBalcon(d.planta) ? balcon.cargar(`balcon_${d.planta}`) : Promise.resolve(false);
    if (!directo) await volar(d.planta, llega, sigo);
    if (!sigo()) return;
    if (await llega) { if (!sigo()) return; balcon.encuadrar(encuadres.balcon()); ver(balcon.capa, true, directo); }
    else torre.encuadrar(encuadres.dentro(d.planta, 3), directo ? 0 : 1200);
  }
  if (d.vista === 'balcon') {
    S.estancia = null;
    ver(balcon.capa, true);
    balcon.encuadrar(encuadres.balcon(), dentro && !reducido() ? 1400 : 0);
    poner('balcon'); quitarVideo();
    decir(`Balcón de la planta ${d.planta}`);
    enfocar($('#entrar').textContent ? $('#entrar') : $('#situacion h2'));
    preparar(nombreVideo('entrada', d.planta));
    return;
  }
  await entrar(d, antes, directo, sigo);
}

/** De la torre al balcon: el video si lo hay para esta luz; si no, un acercamiento que funde. */
async function volar(n, llega, sigo) {
  const nombre = nombreVideo('vuelo', n);
  if (nombre && !reducido()) {
    preparar(nombre);
    torre.encuadrar(encuadres.completa(), 900);
    await espera(820);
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
  torre.encuadrar(encuadres.dentro(n), 2300, 'cubic-bezier(.6,.02,.5,1)');
  const [ok] = await Promise.all([llega, espera(1250)]);
  if (!sigo() || !ok) return;
  balcon.encuadrar(encuadres.balcon(1.2));
  ver(balcon.capa, true);
  balcon.encuadrar(encuadres.balcon(), 2000, 'cubic-bezier(.15,.6,.2,1)');
  await espera(1300);
}

/** Del balcon (o de otra estancia) a la panoramica. */
async function entrar(d, antes, directo, sigo) {
  visor ??= new Visor360($('#visor'), { reducido: reducido(), alMover: () => { cuerpo.classList.remove('con-pista'); try { sessionStorage.vista360 = 1; } catch { /* modo privado */ } } });
  visor.reducido = reducido();
  visor.luz = luz.t;
  const deSala = antes.vista === 'sala', primera = d.estancia === conPano()[0]?.id;
  let conVideo = false;
  const abrir = () => visor.abrir(d.estancia, {
    zoom: conVideo ? (innerWidth < innerHeight ? 1.254 : 1) : .88,      // en vertical la foto abarca 74 grados y el video 62: empieza igual y se abre
    mira: estancias.find((x) => x.id === d.estancia)?.[conVideo ? 'entrada' : 'rumbo'] ?? 0,
    baja: conVideo ? 0 : estancias.find((x) => x.id === d.estancia)?.baja ?? 0,          // hacia donde mira el video al acabar, para enlazar sin salto
    antes: () => {
      if (!deSala || directo) return;
      const f = $('#fundido');                      // copia de lo que se ve, que se desvanece encima de lo nuevo
      visor.medir();
      if (!visor.copiarEn(f)) return;
      f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducido() ? 200 : 900, easing: 'ease' });
    },
  });
  if (!deSala && !directo && primera) {
    const v = nombreVideo('entrada', d.planta);
    if (v && !reducido()) { poner('vuelo'); conVideo = await reproducir(v, encuadres.balcon(), { p: [.5, .5], q: [.5, .5] });      // acaba centrado, como abre la panoramica
      if (!sigo()) return; }
  }
  if (!deSala && !conVideo && !directo && !reducido()) balcon.encuadrar(encuadres.balcon(1.35), 1500, 'cubic-bezier(.5,0,.5,1)');
  $('#sala').classList.toggle('ya', directo || conVideo);
  // el lienzo necesita tamano antes de pintar
  visor.medir();
  const ok = await abrir();
  if (!sigo() || ok === null) return;
  if (!ok) { quitarVideo(); decir('Esta estancia todavía no tiene imagen'); return ir({ vista: hayBalcon(d.planta) ? 'balcon' : 'ficha', planta: d.planta }, { historial: false }); }
  S.estancia = d.estancia;
  visor.dibujar();
  visor.encender();
  $('#sala').classList.add('visible');
  poner('sala');
  if (conVideo) { await cuadro(); quitarVideo(); }
  const nombre = estancias.find((x) => x.id === d.estancia).nombre;
  $('#visor').setAttribute('aria-label', `${nombre}, vista en 360 grados. Flechas para mirar, más y menos para acercar, Inicio para volver al frente.`);
  decir(`${nombre}, planta ${d.planta}`);
  if (!visor.tocado) cuerpo.classList.add('con-pista');
  if (!deSala || document.activeElement === cuerpo) enfocar($('#visor'));
}

function cerrarSala() {
  cuerpo.classList.remove('con-pista');
  const s = $('#sala');
  if (!s.classList.contains('visible')) return;
  s.classList.remove('ya', 'visible');
  visor.apagar();
  const t = visor.turno;
  setTimeout(() => { if (visor.turno === t && !s.classList.contains('visible')) { visor.turno++; visor.soltar(); visor.estancia = null; } }, 1300);
}

function pintarEstancias(d) {
  const lista = conPano(), nav = $('#estancias');
  const boton = (texto, destino, actual) => crea('button', { type: 'button', 'aria-current': actual ? 'true' : null, onclick: () => !actual && ir(destino) }, texto);
  const foco = nav.contains(document.activeElement);
  nav.replaceChildren(...(hayBalcon(d.planta) ? [boton('Balcón', { vista: 'balcon', planta: d.planta }, d.vista === 'balcon')] : []),
    ...lista.map((e) => boton(e.nombre, { vista: 'sala', planta: d.planta, estancia: e.id }, d.vista === 'sala' && e.id === d.estancia)));
  if (foco) enfocar($('[aria-current]', nav));
  $('[aria-current]', nav)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reducido() ? 'auto' : 'smooth' });
  const p = lista[0], b = $('#entrar');
  b.textContent = p ? 'Ver el interior' : '';
  b.onclick = () => p && ir({ vista: 'sala', planta: d.planta, estancia: p.id });
}

// ================================================================ avisos
function avisar(cual) {
  const t = $('#aviso-titulo'), c = $('#aviso-texto'), dlg = $('#aviso');
  const demo = 'Esto es una maqueta de demostración: el botón no envía nada ni guarda ningún dato.';
  if (cual === 'visita') { t.textContent = 'Reservar visita'; c.replaceChildren(crea('p', {}, demo), crea('p', {}, 'En la web definitiva aquí iría la agenda de visitas.')); }
  if (cual === 'info') { t.textContent = 'Solicitar información'; c.replaceChildren(crea('p', {}, demo), crea('p', {}, 'En la web definitiva aquí iría el contacto con la comercializadora.')); }
  if (cual === 'ubicacion') { t.textContent = 'Ubicación'; c.replaceChildren(crea('p', { class: 'grande' }, D.direccion, crea('br'), D.poblacion)); }
  if (cual === 'viviendas') {
    t.textContent = 'Viviendas';
    c.replaceChildren(crea('table', { class: 'catalogo' }, crea('tbody', {}, ...D.viviendas.map((v) => crea('tr', {}, crea('td', {}, crea('button', {
      type: 'button', 'aria-label': `Vivienda ${v.id}, ${plural(v.dormitorios, 'dormitorio', 'dormitorios')}, ${m2(v.m2)} metros cuadrados`,
      onclick: () => { dlg.close(); ir({ vista: 'ficha', planta: v.planta }); } },
    crea('b', {}, v.id), crea('span', {}, estrecho() ? `${v.dormitorios} dorm.` : plural(v.dormitorios, 'dormitorio', 'dormitorios')), crea('span', {}, plural(v.banos, 'baño', 'baños')), crea('i', {}, `${m2(v.m2)} m²`))))))),
    crea('p', { class: 'precio' }, 'Precio', crea('b', {}, D.precio)));
  }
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
  const cifras = v.length ? [[String(v.length), 'viviendas publicadas'], [rango(dor, String), 'dormitorios'], [rango(sup, m2), 'metros cuadrados'], [D.precio, 'precio']] : [];
  $('#cifras').replaceChildren(...cifras.map(([n, t]) => crea('div', {}, crea('dt', {}, t), crea('dd', {}, n))));
}

function botonera() {
  $('#ascensor').replaceChildren(...[...plantas].reverse().map((n) => crea('button', {
    type: 'button', 'data-n': n, class: deLaPlanta(n).length ? 'con' : null, 'aria-label': `Planta ${n}. ${resumen(n)}`,
    onclick: () => ir({ vista: 'ficha', planta: n }), onpointerenter: () => marcar(n), onpointerleave: () => marcar(null), onfocus: (e) => e.target.matches(':focus-visible') && marcar(n), onblur: () => marcar(null),
    onkeydown: (e) => {
      const d = { ArrowUp: 'previousElementSibling', ArrowDown: 'nextElementSibling' }[e.key];
      if (d) { e.preventDefault(); e.target[d]?.focus(); }
    },
  }, String(n))));
}

function eventos() {
  const capa = $('#torre');
  capa.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { const n = plantaEn(e.clientX, e.clientY); if (n !== marcada) marcar(n); } });
  capa.addEventListener('pointerleave', () => marcar(null));
  capa.addEventListener('click', (e) => {
    if (S.vista !== 'torre' && S.vista !== 'ficha') return;
    const n = plantaEn(e.clientX, e.clientY);
    if (n !== null) { if (n !== S.planta) ir({ vista: 'ficha', planta: n }); } else if (S.vista === 'ficha') ir({ vista: 'torre' });
  });
  $('#ficha-cierra').addEventListener('click', () => ir({ vista: 'torre' }));
  $('#ficha-sube').addEventListener('click', () => ir({ vista: 'ficha', planta: plantas[plantas.indexOf(S.planta) + 1] }));
  $('#ficha-baja').addEventListener('click', () => ir({ vista: 'ficha', planta: plantas[plantas.indexOf(S.planta) - 1] }));
  $('#volver').addEventListener('click', () => ir({ vista: 'torre' }));
  $('#saltar').addEventListener('click', () => saltarVuelo?.());
  $$('[data-ir]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); ir({ vista: 'torre' }); }));
  $$('[data-abre]').forEach((b) => b.addEventListener('click', () => { cuerpo.classList.remove('con-menu'); avisar(b.dataset.abre); }));
  $('#abre-menu').addEventListener('click', (e) => e.currentTarget.setAttribute('aria-expanded', cuerpo.classList.toggle('con-menu')));
  const dlg = $('#aviso');
  $('[data-cierra]', dlg).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); } });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || dlg.open) return;
    if (cuerpo.classList.contains('con-menu')) { cuerpo.classList.remove('con-menu'); return; }
    if (S.vista === 'vuelo') saltarVuelo?.();
    else if (S.vista === 'sala') ir({ vista: hayBalcon(S.planta) ? 'balcon' : 'ficha', planta: S.planta });
    else if (S.vista === 'balcon') ir({ vista: 'ficha', planta: S.planta });
    else if (S.vista === 'ficha') ir({ vista: 'torre' });
  });
  addEventListener('popstate', () => ir(leerLugar(), { historial: false }));
  addEventListener('resize', recolocar);
}

const SIN_DATOS = { marca: 'Torre Geim IV', titular: ['Torre', 'Geim IV'], precio: 'A consultar', sin_viviendas: 'Sin viviendas publicadas', viviendas: [], direccion: '', poblacion: '' };

async function arrancar() {
  const [datos] = await Promise.all([leerJSON('datos.json'), abrirIndice()]);
  D = { ...SIN_DATOS, video_estado: 'atardecer', ...datos };
  luz.t = luz.meta = Math.max(0, ESTADOS.indexOf(D.luz_inicial ?? 'atardecer'));
  const [pl, es] = await Promise.all([leerMedioJSON('plantas.json'), leerMedioJSON('estancias.json')]);
  for (const p of pl?.plantas ?? []) if (Number.isFinite(p.n) && p.poligono?.length > 2) poligonos.set(p.n, p.poligono);
  plantas = [...new Set([...poligonos.keys(), ...conVivienda()])].sort((a, b) => a - b);
  if (!poligonos.size && plantas.length) plantas = Array.from({ length: Math.max(...plantas) }, (_, i) => i + 1);
  estancias = (es?.estancias ?? []).filter((e) => e.id).map((e) => ({ ...e, nombre: D.nombres?.[e.id] ?? e.nombre ?? e.id }));
  textos(); pintarBandas(); botonera(); mandoLuz(); eventos(); rotularLuz(); aplicarLuz();

  const lista = torre.cargar('torre', (i, im) => {   // el cielo del borde de arriba, para prolongarlo en vertical
    try {
      const c = document.createElement('canvas'); c.width = c.height = 1;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(im, 0, im.naturalHeight * .01, im.naturalWidth, im.naturalHeight * .06, 0, 0, 1, 1);
      CIELO[i] = [...x.getImageData(0, 0, 1, 1).data].slice(0, 3);
      aplicarLuz();
    } catch { /* se queda el color por defecto */ }
  });
  await Promise.race([lista, espera(6000)]);
  recolocar();
  poner('torre');
  const d = leerLugar();
  if (d.vista !== 'torre') await Promise.race([ir(d, { historial: false, directo: true }), espera(4000)]);
  cuerpo.classList.remove('cargando');
}

arrancar().catch((e) => { console.error(e); cuerpo.classList.remove('cargando'); });
