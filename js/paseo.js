// Andar por el piso. Cada panoramica trae la distancia de todo lo que se ve en ella, asi que la foto se levanta en relieve y se puede mirar desde
// cualquier sitio del suelo libre. Se pintan las dos fotos mas cercanas y en cada punto manda la que lo ve mejor.
// Para no esperar nunca andando, el piso entero baja en pequeno en una sola descarga; la foto buena de donde se esta se pone encima en cuanto llega.
import { ESTADOS, url, leerMedioJSON } from './medios.js?v=156d2332';

const NX = 1024, NY = 512, TROZOS = 16, PI2 = Math.PI * 2;
const espera = (m) => new Promise((r) => setTimeout(r, m));
/** Otro trabajador, solo para lo pequeno: asi no hace cola detras de una foto grande. */
const ayudante = () => { const w = new Worker(new URL('./obrero.js' + new URL(import.meta.url).search, import.meta.url)), m = new Map(); let n = 0; w.onmessage = ({ data }) => { m.get(data.id)?.(data); m.delete(data.id); }; w.onerror = () => { for (const f of m.values()) f({ falla: 'obrero' }); m.clear(); }; return (q) => new Promise((f) => { const id = ++n; m.set(id, f); w.postMessage({ id, ...q }); }); };
const limita = (x, a, b) => Math.min(b, Math.max(a, x)), vuelta = (a) => a - PI2 * Math.round(a / PI2);

const RELIEVE = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D z; uniform vec3 sitio, ojo; uniform vec2 campo, giro; uniform float rumbo, cerca;
out vec3 q; out float borde;
const float PI = 3.141592653589793;
float inv(ivec2 t, ivec2 m){ vec4 c = texelFetch(z, ivec2((t.x + m.x) % m.x, clamp(t.y, 0, m.y - 1)), 0); return c.r * 65280.0 + c.g * 255.0; }
void main(){
  int ix = gl_VertexID % ${NX + 1}, iy = gl_VertexID / ${NX + 1}; ivec2 m = textureSize(z, 0);
  ivec2 t = ivec2(ix * m.x / ${NX}, min(iy * m.y / ${NY}, m.y - 1)); float k = inv(t, m), h1 = abs(inv(t + ivec2(1, 0), m) + inv(t - ivec2(1, 0), m) - 2.0 * k), h2 = abs(inv(t + ivec2(0, 1), m) + inv(t - ivec2(0, 1), m) - 2.0 * k);
  borde = smoothstep(.05, .14, (max(h1, h2) - 6.0) / (k + 20.0));      // en un plano la inversa de la distancia no da saltos: donde los da acaba un objeto y empieza otro
  float d = min(cerca / max(k / 8191.0, 1e-6), 80.0);
  float l = ((float(t.x) + .5) / float(m.x) - .5) * 2.0 * PI + rumbo, f = iy == 0 ? PI * .5 : iy == ${NY} ? -PI * .5 : (.5 - (float(t.y) + .5) / float(m.y)) * PI;
  q = vec3(sin(l) * cos(f), cos(l) * cos(f), sin(f)) * d;
  vec3 r = q + sitio - ojo; float ch = cos(giro.x), sh = sin(giro.x), cb = cos(giro.y), sb = sin(giro.y);
  float x = r.x * ch - r.y * sh, a = r.x * sh + r.y * ch, y = a * cb + r.z * sb, h = -a * sb + r.z * cb;
  gl_Position = vec4(x / campo.x, h / campo.y, (y * 120.05 - 12.0) / 119.95, y);
}`;
const FOTO = `#version 300 es
precision highp float;
in vec3 q; in float borde; out vec4 o;
uniform sampler2D a, b; uniform float f, rumbo, lejos; uniform vec2 campo, tam; uniform vec3 tono;
const float PI = 3.141592653589793;
void main(){
  vec3 n = normalize(q); float v = length(cross(dFdx(n), dFdy(n)));      // cuanta foto cae en este punto de la pantalla: 1, la justa; casi 0, estirada
  vec2 p = (gl_FragCoord.xy / tam * 2.0 - 1.0) * campo; float s = 4.0 * campo.x * campo.y / (tam.x * tam.y) / pow(1.0 + dot(p, p), 1.5);
  float r = length(q), rx = dFdx(r), ry = dFdy(r); vec3 g = dFdx(n) * rx + dFdy(n) * ry; float salto = (rx * rx + ry * ry) / (r * length(g) + 1e-9);      // cuanto se aleja por cada grado: en una pared, poco aunque se mire de lado; entre un objeto y su fondo, muchisimo
  float st = borde * max(1.0 - smoothstep(.12, .5, v / s), smoothstep(6.0, 16.0, salto) * mix(1.0 - smoothstep(.45, .8, v / s), 1.0, lejos));      // ese trozo no existe: se pinta con el color del fondo, sin picos en los bordes, y cuenta poco
  if (st > 0.0) n = normalize(n + g / max(length(g), 1e-9) * st * .02);
  vec2 w = vec2(fract((atan(n.x, n.y) - rumbo) / (2.0 * PI) + .5), .5 - asin(clamp(n.z, -1.0, 1.0)) / PI);
  o = vec4(mix(textureLod(a, w, 0.0).rgb, textureLod(b, w, 0.0).rgb, f) * tono, max(.05 * smoothstep(.02, .06, v / s), sqrt(clamp(v / s, 0.0, 1.0)) * (1.0 - .8 * borde) * (1.0 - .7 * st)));      // si esta estiradisimo cuenta como hueco
}`;
const LISO = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p; gl_Position = vec4(p, 0.0, 1.0); }`;
const MEZCLA = `#version 300 es
precision highp float;
in vec2 v; out vec4 o; uniform sampler2D a, b, c; uniform vec2 peso, campo, giro; uniform vec3 tono;
const float PI = 3.141592653589793;
void main(){
  vec2 w = v * .5 + .5; vec4 A = texture(a, w), B = texture(b, w); float x = A.a * A.a * peso.x, y = B.a * B.a * peso.y;
  vec3 q = mix(A.rgb, B.rgb, peso.y > 0.0 ? smoothstep(.3, .7, y / (x + y + 1e-6)) : 0.0); float hay = max(A.a, peso.y > 0.0 ? B.a : 0.0);
  if (hay < .045) {      // un hueco que ninguna foto ve: se rellena con lo que se veia en esa direccion
    vec3 d = normalize(vec3(v.x * campo.x, 1.0, v.y * campo.y)); float g = cos(giro.y), s = sin(giro.y); d = vec3(d.x, d.y * g - d.z * s, d.y * s + d.z * g);
    q = mix(textureLod(c, vec2(fract((atan(d.x, d.y) + giro.x) / (2.0 * PI) + .5), .5 - asin(clamp(d.z, -1.0, 1.0)) / PI), 0.0).rgb * tono, q, smoothstep(.004, .045, hay));
  }
  o = vec4(q * (1.0 - .16 * smoothstep(.55, 1.6, length(v))), 1.0);
}`;

export class Paseo {
  static sirve(v) { return !!v.gl2 && typeof DecompressionStream !== 'undefined' && typeof Worker !== 'undefined'; }

  constructor(visor, { alEntrar = () => {} } = {}) {
    this.v = visor; this.alEntrar = alEntrar; this.planos = new Map(); this.fondos = new Map(); this.piso = null; this.d = null;
    this.mando = [0, 0]; this.va = [0, 0]; this.pos = [0, 0]; this.otra = null; this.teclas = new Set(); this.nivel = visor.justo ? 1 : 0; this.chicas = new Map(); this.pidiendo = new Map(); this.haciendo = new Set(); this.desvio = 0; this.ritmo = 16; this.lentos = 0; this.empuje = 0; this.camino = null;
  }

  /** Deja listo un piso. Devuelve si se puede andar por el. */
  async abrir(j) {
    if (this.piso === j) return !!this.d;
    this.cerrar(); this.piso = j; if (!url(`paseo_${j}.json`)) return false;
    let d = this.planos.get(j);
    if (!d) {
      d = await leerMedioJSON(`paseo_${j}.json`); if (!d) return false;
      const s = d.suelo, b = Uint8Array.from(atob(s.libre), (c) => c.charCodeAt(0)), n = s.n[0] * s.n[1]; d.libre = new Uint8Array(n); for (let i = 0; i < n; i++) d.libre[i] = b[i >> 3] >> (7 - (i & 7)) & 1;
      d.pasos = {}; d.relieve = new Map(); d.fotos = [new Map(), new Map(), new Map()]; d.baja = {}; d.brutas = new Map(); d.malas = new Map(); d.aire = this.holgura(d); d.denso = Object.keys(d.camaras).some((e) => e.includes('~')); this.planos.set(j, d);
    }
    if (this.piso !== j) return false; this.d = d; this.traerRelieve(); return true;
  }
  cerrar() {
    this.soltarOtra(); const { gl } = this.v; this.d = null; this.piso = null; this.id = null; this.mando = [0, 0]; this.va = [0, 0]; this.camino = null; this.empuje = 0; this.quiere = null;
    for (const f of this.fondos.values()) if (f.t) gl.deleteTexture(f.t); this.fondos.clear(); for (const [k, q] of this.chicas) if (!this.usada(q.t)) { gl.deleteTexture(q.t); this.chicas.delete(k); } for (const q of this.pidiendo.values()) q.abort(); this.pidiendo.clear();
  }
  soltarOtra() { if (this.otra) for (const x of this.otra.tex) this.v.borra(x); this.otra = null; }
  get luz() { return Math.round(this.v.destino ?? this.v.luz); }
  /** La luz con la que se esta pintando de verdad: la nueva, en cuanto la hay; mientras baja, la de antes. */
  get luzV() { const i = this.luz, { tex } = this.v; if (tex[i]) return i; const k = tex.findIndex(Boolean); return k < 0 ? i : k; }
  usada(t) { return [...this.v.tex, ...(this.otra?.tex ?? [])].some((x) => x && (x.t === t || x.de === t)); }
  /** La foto ligera de donde se esta, si ya la hay con esa luz. */
  presta(i) { const o = this.otra; if (!this.id || this.v.estancia !== `${this.piso}_${this.id}` || (o?.p > 0 && !this.chica(o.id, i) && this.d?.baja[i])) return null; return this.chica(this.id, i); }      // las dos fotos cambian de luz a la vez
  viene(i) { return !!this.d && !!this.id && (this.d.baja[i] === 1 || this.haciendo.size > 0) && this.v.tex.some(Boolean); }
  chica(id, i) { return this.chicas.get(`${this.piso} ${id} ${i}`)?.t ?? null; }

  /** De pie en el sitio desde el que se hizo la foto. */
  situar(id) { if (!this.d?.camaras[id]) return; const c = this.d.camaras[id]; this.id = id; this.pos = [c.u, c.v]; this.alto = c.z; this.va = [0, 0]; this.camino = null; this.empuje = 0; this.soltarOtra(); this.fondo(id); this.espera = performance.now() + 700; this.quieto = 0; this.desvio = 0; this.surte = 0; this.traerFotos(this.luz); this.cerca(); }
  get listo() { return !!(this.d && this.id && this.fondos.get(this.id)?.t); }
  get fuera() { if (!this.listo) return false; const c = this.d.camaras[this.id]; return Math.hypot(this.pos[0] - c.u, this.pos[1] - c.v) > .004; }
  get andando() { return !!(this.mando[0] || this.mando[1] || this.teclas.size || this.empuje > 0 || (this.camino && !this.camino.suave)); }

  // ------------------------------------------------------------ lo que se trae
  /** Una descarga con muchos trozos seguidos: cada uno se entrega segun llega. */
  async bajar(nombre, largos, da, sigo) {
    const u = url(nombre); if (!u) return false;
    for (let k = 0; k < 6 && sigo(); k++) {
      try {
        const r = await fetch(u); if (!r.ok) throw new Error(r.status); const b = new Uint8Array(largos.reduce((x, y) => x + y, 0)), lector = r.body.getReader(); let n = 0, i = 0, ini = 0;
        for (;;) { const { done, value } = await lector.read(); if (done) break; if (!sigo()) { lector.cancel(); return false; } b.set(value, n); n += value.length; for (; i < largos.length && ini + largos[i] <= n; ini += largos[i++]) if (largos[i]) da(i, b.slice(ini, ini + largos[i]).buffer); }
        if (i === largos.length) return true;
      } catch { /* se vuelve a pedir */ }
      await espera(400 * 2 ** k);
    }
    return false;
  }
  traerRelieve() {
    const { d } = this, g = d.ligero; if (!g) return; for (const [e, b] of d.relieve) this.monta(e, b, g.ancho); if (d.baja.r) return; d.baja.r = 1;
    this.bajar(`relieve_${this.piso}.paq`, g.relieve, (k, b) => { d.relieve.set(g.ids[k], b); if (this.d === d) this.monta(g.ids[k], b, g.ancho); }, () => this.d === d).then((si) => { if (!si) d.baja.r = 0; });
  }
  traerFotos(i) {
    const { d } = this, g = d?.ligero; if (!g || d.baja[i]) return; d.baja[i] = 1;
    this.bajar(`ligera_${this.piso}_${ESTADOS[i]}.paq`, g.fotos[i], (k, b) => { d.fotos[i].set(g.ids[k], b); this.surte = 0; }, () => this.d === d).then((si) => { d.baja[i] = si ? 2 : 0; });
  }
  /** Distancias de una foto: primero las ligeras; las finas, solo donde la grafica va sobrada. */
  fondo(id) { const f = this.fondos.get(id), u = url(`fondo_${this.piso}_${id}.bin`); if (u && (!this.d.ligero || !this.v.justo) && !(f?.pide >= this.d.ancho)) this.monta(id, new URL(u, document.baseURI).href, this.d.ancho); }
  async monta(id, de, w) {
    let f = this.fondos.get(id); if (!f) this.fondos.set(id, f = {}); if ((f.pide ?? 0) >= w) return; const { d, v } = this, antes = f.pide ?? 0; f.pide = w; const r = await (this.ayuda ??= ayudante())({ relieve: de, ancho: w });
    if (this.d !== d || this.fondos.get(id) !== f || (f.w ?? 0) >= w) return; if (r.falla) { f.pide = antes; return; }
    const gl = v.gl, h = r.datos.byteLength / w / 2, b = new Uint8Array(r.datos), t = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, w, h); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RG, gl.UNSIGNED_BYTE, b); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.activeTexture(gl.TEXTURE0);
    const c = d.camaras[id], P = new Float32Array(TROZOS * 5 * 7 * 2);      // unos pocos puntos de cada gajo, para no pintar lo que queda a la espalda
    for (let s = 0, k = 0; s < TROZOS; s++) for (let i = 0; i < 5; i++) for (let y = 0; y < 7; y++, k += 2) {
      const tx = Math.min(w - 1, Math.round((s + i / 4) * w / TROZOS)), ty = Math.round((.15 + .7 * y / 6) * (h - 1)), o = (ty * w + tx) * 2, D = Math.min(c.cerca * d.maximo / Math.max(1, b[o] << 8 | b[o + 1]), 80), l = ((tx + .5) / w - .5) * PI2 + c.rumbo * Math.PI / 180, q = D * Math.cos((.5 - (ty + .5) / h) * Math.PI);
      P[k] = c.u + Math.sin(l) * q; P[k + 1] = c.v + Math.cos(l) * q;
    }
    if (f.t) gl.deleteTexture(f.t); Object.assign(f, { P, t, w }); v.sucio = true;
  }
  /** Los caminos hasta cada foto, poco a poco para que no se note. */
  async cerca() {
    const yo = this.ronda = (this.ronda ?? 0) + 1, { d } = this, lejos = (e) => Math.hypot(d.camaras[e].u - this.pos[0], d.camaras[e].v - this.pos[1]);
    for (const e of Object.keys(d.camaras).sort((a, b) => lejos(a) - lejos(b))) { if (yo !== this.ronda || this.d !== d) return; if (!d.pasos[e]) { this.metros(e); await espera(20); } }
  }
  /** Lo que hace falta alrededor: las ligeras de las fotos mas a mano, listas en la grafica, y las buenas bajandose por orden. */
  surtir() {
    const { d, v } = this, i = this.luz, c = this.libreCerca(...this.pos), M = {}, { gl } = v; this.traerFotos(i); for (const e in d.camaras) if (this.sirve(e) && d.pasos[e]) M[e] = d.pasos[e][c]; M[this.id] ??= 0;
    const L = Object.keys(M).sort((a, b) => M[a] - M[b]), va = this.camino?.id, cerca = [...new Set([this.id, ...L.slice(0, 8), ...(va && !this.camino.suave ? [va] : [])])], j = this.piso;
    for (const e of cerca) { if (this.haciendo.size > 1) break; const k = `${j} ${e} ${i}`, b = d.fotos[i].get(e); if (b && !this.chicas.has(k) && !this.haciendo.has(k)) this.achica(k, b, d); }
    const z = this.luzV; if (this.chicas.size > 11) for (const [k, q] of this.chicas) if (!cerca.some((e, n) => k === `${j} ${e} ${i}` || (n < 5 && k === `${j} ${e} ${z}`)) && !this.usada(q.t)) { gl.deleteTexture(q.t); this.chicas.delete(k); if (this.chicas.size < 11) break; }
    if (d.ligero && d.baja[i] === 2 || !d.ligero) {      // las buenas, despues del paquete
      const Q = [...new Set([...(va ? [va] : []), ...L.slice(0, 6)])]; for (const [k, q] of this.pidiendo) if (!L.slice(0, 9).some((e) => k === `${e} ${i}`) && k !== `${va} ${i}`) { q.abort(); this.pidiendo.delete(k); }
      for (const e of Q) { const k = `${e} ${i}`; if (this.pidiendo.size > 1) break; if (!d.brutas.has(k) && !this.pidiendo.has(k) && !((d.malas.get(k) ?? 0) > performance.now())) this.enBruto(k, `pano_${j}_${e}_${ESTADOS[i]}.webp`, d); }
    }
    if (!v.justo) for (const e of L.slice(0, 5)) this.fondo(e);
    if (!this.afina) { const o = this.otra, P = []; if (v.tex[i]?.lig) P.push(this.id); if (o?.tex[i]?.lig) P.push(o.id); const e = P.filter((q) => d.brutas.has(`${q} ${i}`)).sort((a, b) => (M[a] ?? 9) - (M[b] ?? 9) - (this.andando ? .5 * ((a === o?.id) - (b === o?.id)) : 0))[0]; if (e) this.pule(e, i, d); }
  }
  async achica(k, b, d) {
    this.haciendo.add(k); const r = await (this.ayuda ??= ayudante())({ foto: b }), t = !r.falla && this.d === d ? await this.v.echar(r.foto, () => this.d === d, 384) : null; this.haciendo.delete(k); if (!t) return;
    if (this.d !== d || this.chicas.has(k)) this.v.gl.deleteTexture(t); else this.chicas.set(k, { t }); this.surte = 0; this.toca = 0;
  }
  async enBruto(k, nombre, d) {
    const u = url(nombre), q = new AbortController(); if (!u) { d.malas.set(k, Infinity); return; } this.pidiendo.set(k, q);
    try { const r = await fetch(u, { signal: q.signal, priority: 'low' }); if (!r.ok) throw new Error(r.status); d.brutas.set(k, await r.arrayBuffer()); while (d.brutas.size > 16) d.brutas.delete(d.brutas.keys().next().value); } catch { if (!q.signal.aborted) d.malas.set(k, performance.now() + 4000); }
    if (this.pidiendo.get(k) === q) this.pidiendo.delete(k); this.surte = 0;
  }
  /** La foto buena encima de la ligera, sin que se note el cambio. */
  async pule(e, i, d) {
    const { v } = this, k = `${e} ${i}`, vale = () => this.d === d && this.luz === i && (e === this.id || e === this.otra?.id); this.afina = e; let t = null;
    try { const r = await v.pedir({ foto: d.brutas.get(k) }); v.obrero.postMessage({ limpia: 1 }); if (r.falla) { d.brutas.delete(k); d.malas.set(k, performance.now() + 20000); } else if (vale()) t = await v.echar(r.foto, vale); } finally { this.afina = null; }
    if (!t) return; const x = vale() ? (e === this.id ? v.tex : this.otra.tex)[i] : null; if (!x?.lig) { v.gl.deleteTexture(t); return; } Object.assign(x, { de: x.t, t, m: 0, lig: false }); v.sucio = true;
  }
  sirve(e) { const l = this.d.camaras[e].luces; return !l || l.includes(Math.round(this.v.destino ?? this.v.luz)); }
  /** Metros andando desde cada sitio hasta una foto, rodeando paredes y muebles. */
  metros(id) {
    const d = this.d, s = d.suelo, [w, h] = s.n; if (d.pasos[id]) return d.pasos[id];
    const c = d.camaras[id], M = new Float32Array(w * h).fill(99), cola = [this.libreCerca(c.u, c.v)]; M[cola[0]] = 0; const V = [[1, 1], [-1, 1], [w, 1], [-w, 1], [w + 1, 1.4142], [w - 1, 1.4142], [1 - w, 1.4142], [-w - 1, 1.4142]];
    for (let k = 0; k < cola.length; k++) { const i = cola[k], m = M[i]; for (const [o, l] of V) { const n = i + o; if (d.libre[n] && M[n] > m + l * s.paso + 1e-4) { M[n] = m + l * s.paso; cola.push(n); } } }
    return (d.pasos[id] = M);
  }
  celda(u, v) { const s = this.d.suelo; return Math.floor((v - s.v) / s.paso) * s.n[0] + Math.floor((u - s.u) / s.paso); }
  libreCerca(u, v) { const s = this.d.suelo, L = this.d.libre, i = this.celda(u, v); if (L[i]) return i; let m = 1e9, r = i; for (let y = -24; y <= 24; y++) for (let x = -24; x <= 24; x++) { const k = x * x + y * y; if (k < m && L[i + y * s.n[0] + x]) { m = k; r = i + y * s.n[0] + x; } } return r; }
  pisa(u, v) { return !!this.d.libre[this.celda(u, v)]; }

  /** La segunda foto: la mas a mano desde aqui, contando hacia donde se va. */
  elegir() {
    const { d } = this, i0 = this.libreCerca(...this.pos), va = this.camino && !this.camino.suave && this.d.pasos[this.camino.id], H = va ? this.sale(this.camino.id, i0) : this.marcha ?? this.haciaDonde(), i = va ? this.luego(this.camino.id, i0, 18) : this.delante(i0), [u, w] = this.pos, D = {};      // yendo solo se elige mirando 90 cm mas adelante, pero sin saltarse la que aun no se ha pasado
    const lz = this.luzV; for (const e in d.camaras) if (this.sirve(e) && (d.pasos[e] || e === this.id) && (e === this.id || e === this.otra?.id || (this.chica(e, lz) && this.fondos.get(e)?.t))) D[e] = this.metros(e)[i];
    this.D = D; let m = null, k = 1e9;
    for (const e in d.camaras) { if (e === this.id || D[e] === undefined) continue; const c = d.camaras[e], g = Math.atan2(c.u - u, c.v - w), x = D[e] + (this.andando ? .9 * (1 - Math.cos(g - H)) : 0) - (e === this.otra?.id ? .3 : 0) - (e === this.camino?.id ? (this.d.denso ? .5 : 2.5) : 0); if (x < k) { k = x; m = e; } }
    return m;
  }
  /** La casilla a la que se llega siguiendo asi unos 60 cm. */
  delante(i) { if (this.marcha === null || !(Math.hypot(...this.va) > .5)) return i; const [u, v] = this.pos, C = Math.sin(this.marcha), S = Math.cos(this.marcha); for (let l = .1; l <= .6; l += .1) { if (!this.pisa(u + C * l, v + S * l)) break; i = this.celda(u + C * l, v + S * l); } return i; }
  haciaDonde() { const c = this.d.camaras[this.id]; return this.v.oRumbo + c.rumbo * Math.PI / 180; }
  /** La segunda foto, con la misma luz que la primera (mientras cambia, con las dos). Dice si esta para verse. */
  luzDe(o, dt) {
    const { v } = this, i = this.luzV, fija = v.tex[i]?.p >= 1 && Math.abs(v.luz - i) < .01;
    if (!o.tex[i]) { const t = this.chica(o.id, i); if (t) { o.tex[i] = { t, p: 1, lig: true }; v.sucio = true; } else if (fija) { o.p = Math.max(0, o.p - dt / .25); v.sucio = true; return false; } }
    if (o.tex[i] && fija) o.tex.forEach((x, k) => { if (x && k !== i) { v.borra(x); o.tex[k] = null; } }); return o.tex.some(Boolean);
  }
  /** Se ha pasado a la otra estancia: su foto es ahora la que manda. */
  cambiar() {
    const v = this.v, o = this.otra, a = this.d.camaras[this.id], b = this.d.camaras[o.id], g = (a.rumbo - b.rumbo) * Math.PI / 180, i = o.tex[this.luzV] ? this.luzV : o.tex.findIndex(Boolean), mia = v.tex, antes = this.id;
    v.rumbo += g; v.oRumbo += g; v.tex = o.tex; v.estancia = `${this.piso}_${o.id}`; v.turno++; v.trayendo = false; v.falta = new Set(); this.id = o.id;
    const k = mia[i] ? i : mia.findIndex(Boolean); mia.forEach((x, n) => { if (x && n !== k) { v.borra(x); mia[n] = null; } }); if (mia[k]) mia[k].p = 1;
    this.otra = { id: antes, tex: mia, p: 1 }; this.completa = !v.justo; this.alEntrar(b.sala ?? this.id); this.cerca();
  }

  // ------------------------------------------------------------ andar
  /** Se llama en cada cuadro. x: girar; y: andar, de -1 a 1. */
  paso(dt) {
    const v = this.v; if (this.dicho !== this.listo) { this.dicho = this.listo; this.alListo?.(this.dicho); } if (!this.d || !this.id) return; const T = this.teclas, hoy = performance.now(), l_ = hoy - (this.ayer ?? hoy); this.ayer = hoy;
    if (this.fuera && l_ < 250 && l_ > 1) { this.ritmo += (l_ - this.ritmo) * .08; if (this.ritmo > 24 && ++this.lentos > 25 && this.nivel < 2) { this.nivel++; this.lentos = 0; this.ritmo = 17; } else if (this.ritmo < 20) this.lentos = 0; } let [x, y] = this.mando, lado = (T.has('d') ? 1 : 0) - (T.has('a') ? 1 : 0); y += (T.has('w') ? 1 : 0) - (T.has('s') ? 1 : 0);
    if (this.empuje > 0) { this.empuje -= dt; y = .8 * (this.sentido ?? 1); }
    if (x || y || lado) { this.camino = null; this.quieto = 0; } else if (!this.camino && this.listo && (this.quieto += dt) > .12 && this.quieto < 9 && this.D && this.fuera) this.asentar();
    if (x) { const g = Math.sign(x) * Math.abs(x) ** 1.6 * 1.75 * dt; v.oRumbo += g; v.vRumbo = 0; }
    const H = this.haciaDonde(); let mu = Math.sin(H) * y + Math.cos(H) * lado, mv = Math.cos(H) * y - Math.sin(H) * lado, m = Math.hypot(mu, mv); if (m > 1) { mu /= m; mv /= m; }
    let R = 1.55; if (this.camino) [mu, mv, R] = this.guia(dt); else if (m > .02 && this.listo) { const q = this.rodea(Math.atan2(mu, mv), dt), z = Math.min(1, m) * q.k; mu = Math.sin(q.a) * z; mv = Math.cos(q.a) * z; if (y > .3 && Math.abs(x) < .35 && !v.dedos.size) v.oRumbo += this.desvio * (1 - Math.exp(-dt * 1.3)); } else this.desvio = 0; this.marcha = !this.camino && Math.hypot(...this.va) > .3 ? Math.atan2(...this.va) : null; if (!this.camino?.suave) R *= this.freno();
    const k = 1 - Math.exp(-dt * (m || this.camino ? 7 : 11)); this.va[0] += (mu * R - this.va[0]) * k; this.va[1] += (mv * R - this.va[1]) * k; if (!m && !this.camino && Math.hypot(...this.va) < .01) this.va = [0, 0];
    if (this.listo && (this.va[0] || this.va[1])) { this.mover(this.va[0] * dt, this.va[1] * dt); v.sucio = true; }
    const c = this.d.camaras[this.id]; if (Math.abs(this.alto - c.z) > 1e-4) { this.alto += (c.z - this.alto) * (1 - Math.exp(-dt * 3)); v.sucio = true; }
    const ahora = performance.now(), i = this.luz; if (!v.tex.some(Boolean)) return; if (!(this.surte > ahora)) { this.surte = ahora + 110; this.surtir(); } if (!this.listo) return;
    if (!v.justo && !v.tex[i]) { const t = this.presta(i); if (t) { v.tex[i] = { t, p: 0, lig: true }; v.sucio = true; } }
    for (const q of [...v.tex, ...(this.otra?.tex ?? [])]) if (q?.de) { q.m = Math.min(1, q.m + dt / .22); if (q.m >= 1) q.de = null; v.sucio = true; }
    this.reposo = this.andando || this.camino ? 0 : (this.reposo ?? 0) + dt; if (this.completa && this.reposo > .6) { this.completa = false; v.completar(); }
    if (this.andando || ahora > this.espera) { if (!(this.toca > ahora)) { this.toca = ahora + 90; const e = this.elegir(); this.quiere = e && e !== this.otra?.id ? e : null; } }
    const o = this.otra, r = this.andando ? 2 : 1;
    if (this.quiere) { if (o && o.p > 0) { o.p = Math.max(0, o.p - dt * r / .24); v.sucio = true; } else { const e = this.quiere, l = this.luzV, t = this.chica(e, l); this.quiere = null; this.soltarOtra(); if (t) { this.otra = { id: e, tex: [null, null, null], p: 0 }; this.otra.tex[l] = { t, p: 1, lig: true }; } } }
    else if (o && this.luzDe(o, dt) && o.p < 1 && this.fondos.get(o.id)?.t) { o.p = Math.min(1, o.p + dt * r / .4); v.sucio = true; }
    if (o && o === this.otra && o.p >= 1 && this.D && !this.quiere && v.tex[this.luzV]?.p >= 1) { const c = this.libreCerca(...this.pos); if (this.metros(o.id)[c] < this.metros(this.id)[c] - .15 && o.tex.some(Boolean)) this.cambiar(); }
  }
  /** Solo al entrar, mientras baja el piso: se afloja un poco el paso si no hay otra foto cerca. Despues, nunca. */
  freno() { const { d } = this; if (!this.listo || !d.ligero || d.baja[this.luz] === 2 || this.otra?.p > .3) return 1; const c = d.camaras[this.id]; return limita(1.5 - Math.hypot(c.u - this.pos[0], c.v - this.pos[1]) * .6, .5, 1); }
  /** A cuantas casillas queda lo que estorba (hasta tres). */
  holgura(d) { const [w, h] = d.suelo.n, L = d.libre, A = new Uint8Array(w * h).fill(4); for (let i = 0; i < A.length; i++) if (!L[i]) A[i] = 0; for (let k = 1; k < 4; k++) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (A[i] > k && (A[i - 1] < k || A[i + 1] < k || A[i - w] < k || A[i + w] < k)) A[i] = k; } return A; }
  /** Se empuja hacia un lado y hay algo delante: por donde echar para seguir avanzando hacia alli (rodear una silla, enfilar una puerta que queda un poco a un lado). Devuelve direccion y cuanta marcha. */
  rodea(W, dt) {
    const { d } = this, s = d.suelo, [u, v] = this.pos, n = s.n[0], C = Math.sin(W), S = Math.cos(W), hoy = performance.now(); let q = this.vuelta_;
    if (!q || hoy > q.t || Math.abs(vuelta(W - q.W)) > .12) {
      q = this.vuelta_ = { t: hoy + 70, W, e: 0, k: 1 }; let l = 0; while (l < 1 && this.pisa(u + C * l, v + S * l)) l += .03;
      if (l < 1) {
        const i0 = this.libreCerca(u, v), x0 = i0 % n, y0 = Math.floor(i0 / n), R = Math.round(1.5 / s.paso), m = this.m_?.length === d.libre.length ? this.m_ : (this.m_ = new Float32Array(d.libre.length).fill(99)), de = this.de_?.length === m.length ? this.de_ : (this.de_ = new Int32Array(m.length)), cola = [i0], V = [[1, 1], [-1, 1], [n, 1], [-n, 1], [n + 1, 1.4142], [n - 1, 1.4142], [1 - n, 1.4142], [-n - 1, 1.4142]]; m[i0] = 0; de[i0] = -1; let mejor = i0, nota = .05;
        for (let k = 0; k < cola.length; k++) {
          const i = cola[k], a = m[i], dx = i % n - x0, dy = Math.floor(i / n) - y0, z = (dx * C + dy * S) * s.paso - .38 * a; if (z > nota) { nota = z; mejor = i; } if (dx * dx + dy * dy > R * R || a > 2.4) continue;
          for (const [o, p] of V) { const j = i + o; if (!d.libre[j]) continue; const b = a + p * s.paso * (1 + [0, .9, .35, .1, 0][d.aire[j]]); if (m[j] > b + 1e-4) { m[j] = b; de[j] = i; cola.push(j); } }
        }
        if (mejor === i0) q.k = 0; else {      // se mira a lo mas lejano del rodeo que se ve en linea recta
          const L = []; for (let i = mejor; i !== -1 && L.length < 400; i = de[i]) L.push(i); L.reverse(); let a = L[Math.min(2, L.length - 1)]; for (let k = 3; k < L.length && m[L[k]] < 1.1; k++) { if (!this.recta(u, v, ...this.centro(L[k]))) break; a = L[k]; }
          const [x, y] = this.centro(a); q.e = vuelta(Math.atan2(x - u, y - v) - W); q.k = limita(m[mejor] / .35, .25, 1);
        }
        for (const i of cola) m[i] = 99;
      }
    }
    this.desvio += vuelta(q.e - this.desvio) * (1 - Math.exp(-dt * 12)); return { a: W + this.desvio, k: q.k };
  }
  /** Da el paso; si hay algo delante, resbala por el lado que este libre. */
  mover(u, v) {
    const [a, b] = this.pos, l = Math.hypot(u, v), n = Math.max(1, Math.ceil(l / .03)); let [x, y] = [a, b];
    for (let k = 0; k < n; k++) {
      const du = u / n, dv = v / n, dentro = this.pisa(x, y); if (!dentro || this.pisa(x + du, y + dv)) { x += du; y += dv; continue; }      // si se empieza encima de un mueble, se sale por donde se quiera
      let ya = false; for (const g of [.35, -.35, .7, -.7, 1.05, -1.05, 1.35, -1.35]) { const c = Math.cos(g), s = Math.sin(g), p = (du * c - dv * s) * c, q = (du * s + dv * c) * c; if (this.pisa(x + p, y + q) && this.pisa(x + p * 2, y + q * 2)) { x += p; y += q; ya = true; break; } }
      if (!ya) { this.va[0] *= .5; this.va[1] *= .5; break; }
    }
    this.pos = [x, y];
  }
  /** Al soltar, se acaba el paso en la foto mas a mano (mejor si esta delante): parado siempre se ve una foto entera. */
  asentar() {
    const i = this.libreCerca(...this.pos), H = this.haciaDonde(), R = this.d.denso ? 1.7 : .7; let m = null, k = 2.4;
    for (const e in this.d.camaras) { if (!this.sirve(e) || !this.d.pasos[e]) continue; const c = this.d.camaras[e], l = this.metros(e)[i], x = l + .3 * (1 - Math.cos(Math.atan2(c.u - this.pos[0], c.v - this.pos[1]) - H)) * Math.min(1, l); if (l < R && x < k) { k = x; m = e; } }
    if (m) this.camino = { id: m, t: 0, suave: true }; else this.quieto = 9;
  }
  /** Un toque en el mando: a los lados se gira; delante y detras se va a la siguiente foto de esa direccion. */
  toque(x, y) {
    if (Math.abs(x) > Math.abs(y) && Math.abs(x) > .3) { this.v.vRumbo = 0; this.v.oRumbo += Math.sign(x) * Math.PI / 5; return; } if (!this.listo) return;
    const i = this.libreCerca(...this.pos), H = this.haciaDonde() + (y < -.3 ? Math.PI : 0); let m = null, k = 1e9;
    for (const e in this.d.camaras) { if (!this.sirve(e) || !this.d.pasos[e]) continue; const c = this.d.camaras[e], l = this.metros(e)[i], g = Math.max(Math.cos(Math.atan2(c.u - this.pos[0], c.v - this.pos[1]) - H), Math.cos(this.sale(e, i) - H)), x = l * (1 + 1.6 * (1 - g)); if (l > .45 && l < 9 && g > .45 && x < k) { k = x; m = e; } }
    if (m) this.camino = { id: m, t: 0, quieta: this.metros(m)[i] < 2.2 }; else { this.empuje = .5; this.sentido = y < -.3 ? -1 : 1; }
  }
  /** Hacia donde echa a andar el camino a una foto. */
  sale(e, i) { const n = this.d.suelo.n[0], k = this.luego(e, i, 18); return Math.atan2(k % n - i % n, Math.floor(k / n) - Math.floor(i / n)); }
  /** La casilla que toca tras tantos pasos por el camino a una foto. */
  luego(e, i, N) { const M = this.metros(e), n = this.d.suelo.n[0]; let k = i; for (let p = 0; p < N; p++) { let m = M[k], z = k; for (const o of [1, -1, n, -n, n + 1, n - 1, 1 - n, -n - 1]) if (this.d.libre[k + o] && M[k + o] < m) { m = M[k + o]; z = k + o; } if (z === k) break; k = z; } return k; }
  centro(i) { const s = this.d.suelo; return [s.u + (i % s.n[0] + .5) * s.paso, s.v + (Math.floor(i / s.n[0]) + .5) * s.paso]; }
  recta(u, v, a, b) { const n = Math.ceil(Math.hypot(a - u, b - v) / .04); for (let k = 1; k < n; k++) if (!this.pisa(u + (a - u) * k / n, v + (b - v) * k / n)) return false; return true; }
  /** Ir solo hasta otra estancia, por las puertas. */
  irA(id) { if (!this.listo || !this.d.camaras[id] || this.metros(id)[this.libreCerca(...this.pos)] > 60) return false; this.camino = { id, t: 0 }; this.surte = 0; return true; }      // la foto de llegada se va pidiendo ya (surtir)
  guia(dt) {
    const c = this.camino, M = this.metros(c.id), s = this.d.suelo, [u, v] = this.pos, i = this.libreCerca(u, v), q = this.d.camaras[c.id], n = s.n[0]; c.t += dt;
    const falta = Math.hypot(q.u - u, q.v - v); if (falta < (c.suave ? .012 : .05) || c.t > (c.suave ? 6 : 25)) { this.camino = null; if (falta < .06 && this.id === c.id) { this.pos = [q.u, q.v]; this.va = [0, 0]; this.v.sucio = true; } return [0, 0, 1]; }
    let a = q.u, b = q.v, k = i, ya = false; const recta = this.recta(u, v, a, b);
    if (!recta) for (let p = 0; p < 26; p++) {      // se apunta a lo mas lejano del camino que se ve en linea recta, sin cortar esquinas
      let m = M[k], z = k; for (const o of [1, -1, n, -n, n + 1, n - 1, 1 - n, -n - 1]) if (this.d.libre[k + o] && M[k + o] < m) { m = M[k + o]; z = k + o; } if (z === k) break; k = z;
      const x = s.u + (k % n + .5) * s.paso, y = s.v + (Math.floor(k / n) + .5) * s.paso; if (ya && !this.recta(u, v, x, y)) break; a = x; b = y; ya = true;
    }
    const g = Math.atan2(a - u, b - v), H = this.haciaDonde(), mira = !c.suave && !c.quieta && !this.v.dedos.size && M[i] > 1.1 ? g : null; if (mira !== null) { const e = vuelta(mira - H); this.v.oRumbo += e * (1 - Math.exp(-dt * 3.2)); this.v.oCabeceo *= Math.exp(-dt * 2); this.v.vRumbo = 0; }
    const e = mira === null ? 0 : Math.abs(vuelta(mira - H)), r = c.suave ? Math.min(.95, .05 + falta * 2.2) : Math.min(2.1, .5 + M[i] * 1.2) * limita(1.25 - e, .15, 1), l = Math.hypot(a - u, b - v) || 1; return [(a - u) / l, (b - v) / l, r];
  }

  // ------------------------------------------------------------ dibujo
  preparar() {
    const gl = this.v.gl; if (this.gl === gl && this.prog) return; this.gl = gl;
    const hace = (a, b) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
    this.prog = hace(RELIEVE, FOTO); this.junta = hace(LISO, MEZCLA);
    this.vaos = [1, 2].map((f) => {      // la malla entera y otra con un punto de cada dos, por si el movil va justo
      const I = new Uint32Array(NX * NY * 6 / f / f), w = NX / TROZOS; let k = 0; for (let s = 0; s < TROZOS; s++) for (let y = 0; y < NY; y += f) for (let x = s * w; x < (s + 1) * w; x += f) { const a = y * (NX + 1) + x, b = a + (NX + 1) * f; I[k++] = a; I[k++] = b; I[k++] = a + f; I[k++] = a + f; I[k++] = b; I[k++] = b + f; }
      const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW); gl.bindVertexArray(null); return v;
    }); this.caja = null;
  }
  cajas(w, h) {
    const gl = this.gl; if (this.caja?.w === w && this.caja.h === h) return; if (this.caja) { for (const x of this.caja.L) { gl.deleteFramebuffer(x.f); gl.deleteTexture(x.t); } gl.deleteRenderbuffer(this.caja.z); }
    const z = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, z); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    const L = [0, 1].map(() => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z); return { t, f }; }); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.caja = { w, h, z, L };
  }
  /** Gajos de la foto que pueden caer dentro de la vista. */
  gajos(id, H, cx) {
    const P = this.fondos.get(id).P, [u, w] = this.pos, m = Math.atan(cx) + .16, r = []; if (Math.abs(this.v.cabeceo) > .7) return [[0, TROZOS]];
    for (let s = 0; s < TROZOS; s++) { let ve = false, a0 = null, lo = 0, hi = 0; for (let k = s * 70; k < s * 70 + 70; k += 2) { const x = P[k] - u, y = P[k + 1] - w; if (x * x + y * y < .5) { ve = true; break; } const a = vuelta(Math.atan2(x, y) - H); if (a0 === null) { a0 = a; continue; } const e = vuelta(a - a0); lo = Math.min(lo, e); hi = Math.max(hi, e); } if (!ve) { const c = vuelta(a0 + (lo + hi) / 2); ve = Math.abs(c) < m + (hi - lo) / 2; } if (ve) { if (r.length && r.at(-1)[1] === s) r.at(-1)[1] = s + 1; else r.push([s, s + 1]); } }
    return r;
  }
  dibujar(A, B, f, cx, cy) {
    this.preparar(); const { gl, v, d } = this, { width: W, height: H_ } = v.lienzo, e_ = this.nivel > 1 && this.andando ? .7 : 1, w = Math.round(W * e_), h = Math.round(H_ * e_); this.cajas(w, h); const H = v.rumbo + d.camaras[this.id].rumbo * Math.PI / 180, o = this.otra, hay = o && o.p > 0 && this.fondos.get(o.id)?.t && o.tex.some(Boolean), D = (id) => this.metros(id)[this.libreCerca(...this.pos)];
    const i = ESTADOS[Math.round(v.luz)], T = d.tono?.[i] ?? {}, a1 = this.id, b1 = o?.id, pa = 1 / (D(a1) + .3) ** 1.5, pb = hay ? o.p / (D(b1) + .3) ** 1.5 : 0;
    const t = [0, 1, 2].map((k) => ((T[a1]?.[k] ?? 0) * pa ** 1.5 + (hay ? (T[b1]?.[k] ?? 0) * pb ** 1.5 : 0)) / (pa ** 1.5 + pb ** 1.5));      // el ojo se acostumbra a cada estancia
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(this.cara ?? gl.CCW); gl.useProgram(this.prog.p);      // la foto no sabe como es una pared por detras: si se esta al otro lado, no se pinta y se ve lo que hay mas alla
    gl.bindVertexArray(this.vaos[this.nivel > 0 ? 1 : 0]); const U = this.prog.u; gl.uniform1i(U.a, 0); gl.uniform1i(U.b, 1); gl.uniform1i(U.z, 2); gl.uniform2f(U.campo, cx, cy); gl.uniform2f(U.tam, w, h); gl.uniform2f(U.giro, H, v.cabeceo); gl.uniform3f(U.ojo, this.pos[0], this.pos[1], this.alto); gl.viewport(0, 0, w, h);
    const capa = (k, id, x, y, m) => {
      const c = d.camaras[id], q = T[id] ?? [0, 0, 0]; gl.bindFramebuffer(gl.FRAMEBUFFER, this.caja.L[k].f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.fondos.get(id).t); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, y); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, x);
      gl.uniform1f(U.f, m); gl.uniform3f(U.sitio, c.u, c.v, c.z); gl.uniform1f(U.rumbo, c.rumbo * Math.PI / 180); gl.uniform1f(U.cerca, c.cerca); gl.uniform1f(U.lejos, limita((Math.hypot(c.u - this.pos[0], c.v - this.pos[1]) - .12) / .25, 0, 1)); gl.uniform3f(U.tono, Math.exp(t[0] - q[0]), Math.exp(t[1] - q[1]), Math.exp(t[2] - q[2]));
      const n = NX * NY * 6 / TROZOS / (this.nivel > 0 ? 4 : 1); for (const [s, e] of this.gajos(id, H, cx)) gl.drawElements(gl.TRIANGLES, (e - s) * n, gl.UNSIGNED_INT, s * n * 4);
    };
    const x1 = A === B && v.tex[A].de; x1 ? capa(0, a1, x1, v.tex[A].t, v.tex[A].m) : capa(0, a1, v.tex[A].t, v.tex[B].t, f); if (hay) { const x = o.tex[A] ?? o.tex[B] ?? o.tex.find(Boolean); A !== B && o.tex[A] && o.tex[B] ? capa(1, b1, o.tex[A].t, o.tex[B].t, f) : x.de ? capa(1, b1, x.de, x.t, x.m) : capa(1, b1, x.t, x.t, 0); }
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H_); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(null); gl.useProgram(this.junta.p); gl.uniform1i(this.junta.u.a, 0); gl.uniform1i(this.junta.u.b, 1); gl.uniform2f(this.junta.u.peso, pa, pb);
    const de = hay && o.p > .6 && D(b1) < D(a1) ? b1 : a1, q1 = T[de] ?? [0, 0, 0]; gl.uniform1i(this.junta.u.c, 2); gl.uniform2f(this.junta.u.campo, cx, cy); gl.uniform2f(this.junta.u.giro, H - d.camaras[de].rumbo * Math.PI / 180, v.cabeceo); gl.uniform3f(this.junta.u.tono, Math.exp(t[0] - q1[0]), Math.exp(t[1] - q1[1]), Math.exp(t[2] - q1[2])); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, de === a1 ? v.tex[f > .5 ? B : A].t : (o.tex[f > .5 ? B : A] ?? o.tex.find(Boolean)).t);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.caja.L[1].t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.caja.L[0].t); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  perdido() { this.prog = this.junta = this.caja = this.gl = null; this.otra = null; this.fondos.clear(); this.chicas.clear(); if (this.d) this.traerRelieve(); }
}

/** El mando redondo de abajo a la izquierda: hacia arriba se anda, a los lados se gira. Un toque sin arrastrar da un paso. */
export function palanca(e, paseo, alUsar = () => {}) {
  const p = e.querySelector('i'); let id = null, x0 = 0, y0 = 0, r = 1, t0 = 0, lejos = 0, lejos0 = 0, x1 = 0, y1 = 0; const zona = .16;
  const pon = (x, y) => { p.style.transform = `translate(${x * r * .62}px, ${y * r * .62}px)`; const c = (a) => Math.sign(a) * Math.max(0, Math.abs(a) - zona) / (1 - zona); paseo.mando = [c(x), -c(y)]; };
  const lee = (q) => { let x = (q.clientX - x0) / (r * .8), y = (q.clientY - y0) / (r * .8); const l = Math.hypot(x, y); lejos = Math.max(lejos, l); if (l > 1) { x /= l; y /= l; } pon(x, y); };
  e.addEventListener('pointerdown', (q) => { if (id !== null || q.button > 0) return; q.preventDefault(); id = q.pointerId; try { e.setPointerCapture(id); } catch { /* ya suelto */ } const c = e.getBoundingClientRect(); r = c.width / 2; x0 = c.left + r; y0 = c.top + r; t0 = q.timeStamp; lejos = 0; x1 = (q.clientX - x0) / r; y1 = -(q.clientY - y0) / r; e.classList.add('usa'); lee(q); lejos0 = lejos; alUsar(); });
  e.addEventListener('pointermove', (q) => { if (q.pointerId === id) lee(q); });
  const fin = (q) => { if (q.pointerId !== id) return; id = null; e.classList.remove('usa'); pon(0, 0); if (q.type === 'pointerup' && q.timeStamp - t0 < 280 && lejos - lejos0 < .35) paseo.toque(x1, y1); };
  e.addEventListener('pointerup', fin); e.addEventListener('pointercancel', fin); e.addEventListener('lostpointercapture', fin); e.addEventListener('contextmenu', (q) => q.preventDefault());
  const suelta = () => { if (id !== null) { id = null; e.classList.remove('usa'); } pon(0, 0); paseo.teclas.clear(); }; addEventListener('blur', suelta); addEventListener('pagehide', suelta); document.addEventListener('visibilitychange', () => { if (document.hidden) suelta(); });      // al salir a otra aplicacion no se queda apretado
  const t = e.querySelector('span'); paseo.alListo = (si) => { e.classList.toggle('espera', !si); if (t) t.textContent = si ? 'Andar' : 'Cargando'; }; paseo.alListo(paseo.listo);
  e.addEventListener('keydown', (q) => { const k = { ArrowUp: 'w', ArrowDown: 's', w: 'w', s: 's', a: 'a', d: 'd' }[q.key]; if (k) { paseo.teclas.add(k); q.preventDefault(); alUsar(); } else if (q.key === 'ArrowLeft' || q.key === 'ArrowRight') { paseo.mando = [q.key === 'ArrowLeft' ? -.7 : .7, 0]; q.preventDefault(); } });
  e.addEventListener('keyup', (q) => { paseo.teclas.delete({ ArrowUp: 'w', ArrowDown: 's' }[q.key] ?? q.key); if (q.key === 'ArrowLeft' || q.key === 'ArrowRight') paseo.mando = [0, 0]; }); e.addEventListener('blur', () => { paseo.teclas.clear(); if (id === null) paseo.mando = [0, 0]; });
}
