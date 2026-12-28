// Andar por el piso. Cada panoramica trae la distancia de todo lo que se ve en ella, asi que la foto se levanta en relieve y se puede mirar desde
// cualquier sitio del suelo libre. Se pintan las dos fotos mas cercanas y en cada punto manda la que lo ve mejor.
import { ESTADOS, url, leerMedioJSON } from './medios.js?v=0d555e25';

const NX = 1024, NY = 512, TROZOS = 16, PI2 = Math.PI * 2;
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
uniform sampler2D a, b; uniform float f, rumbo; uniform vec2 campo, tam; uniform vec3 tono;
const float PI = 3.141592653589793;
void main(){
  vec3 n = normalize(q); float v = length(cross(dFdx(n), dFdy(n)));      // cuanta foto cae en este punto de la pantalla: 1, la justa; casi 0, estirada
  vec2 p = (gl_FragCoord.xy / tam * 2.0 - 1.0) * campo; float s = 4.0 * campo.x * campo.y / (tam.x * tam.y) / pow(1.0 + dot(p, p), 1.5);
  vec2 w = vec2(fract((atan(n.x, n.y) - rumbo) / (2.0 * PI) + .5), .5 - asin(clamp(n.z, -1.0, 1.0)) / PI);
  o = vec4(mix(textureLod(a, w, 0.0).rgb, textureLod(b, w, 0.0).rgb, f) * tono, sqrt(clamp(v / s, 0.0, 1.0)) * (1.0 - .8 * borde));
}`;
const LISO = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p; gl_Position = vec4(p, 0.0, 1.0); }`;
const MEZCLA = `#version 300 es
precision highp float;
in vec2 v; out vec4 o; uniform sampler2D a, b; uniform vec2 peso;
void main(){
  vec2 w = v * .5 + .5; vec4 A = texture(a, w), B = texture(b, w); float x = A.a * A.a * peso.x, y = B.a * B.a * peso.y;
  vec3 c = mix(A.rgb, B.rgb, peso.y > 0.0 ? smoothstep(.3, .7, y / (x + y + 1e-6)) : 0.0);
  o = vec4(c * (1.0 - .16 * smoothstep(.55, 1.6, length(v))), 1.0);
}`;

export class Paseo {
  static sirve(v) { return !!v.gl2 && typeof DecompressionStream !== 'undefined' && typeof Worker !== 'undefined'; }

  constructor(visor, { alEntrar = () => {} } = {}) {
    this.v = visor; this.alEntrar = alEntrar; this.planos = new Map(); this.fondos = new Map(); this.piso = null; this.d = null;
    this.mando = [0, 0]; this.va = [0, 0]; this.pos = [0, 0]; this.otra = null; this.teclas = new Set(); this.nivel = 0; this.ritmo = 16; this.lentos = 0; this.empuje = 0; this.camino = null;
  }

  /** Deja listo un piso. Devuelve si se puede andar por el. */
  async abrir(j) {
    if (this.piso === j) return !!this.d;
    this.cerrar(); this.piso = j; if (!url(`paseo_${j}.json`)) return false;
    let d = this.planos.get(j);
    if (!d) {
      d = await leerMedioJSON(`paseo_${j}.json`); if (!d) return false;
      const s = d.suelo, b = Uint8Array.from(atob(s.libre), (c) => c.charCodeAt(0)), n = s.n[0] * s.n[1]; d.libre = new Uint8Array(n); for (let i = 0; i < n; i++) d.libre[i] = b[i >> 3] >> (7 - (i & 7)) & 1;
      d.pasos = {}; d.denso = Object.keys(d.camaras).some((e) => e.includes('~')); this.planos.set(j, d);
    }
    if (this.piso !== j) return false; this.d = d; return true;
  }
  cerrar() { this.soltarOtra(); this.d = null; this.piso = null; this.id = null; this.mando = [0, 0]; this.va = [0, 0]; this.camino = null; this.empuje = 0; for (const f of this.fondos.values()) if (f.t) this.v.gl.deleteTexture(f.t); this.fondos.clear(); }
  soltarOtra() { if (this.otra) for (const x of this.otra.tex) if (x) this.v.gl.deleteTexture(x.t); this.otra = null; }

  /** De pie en el sitio desde el que se hizo la foto. */
  situar(id) { if (!this.d?.camaras[id]) return; const c = this.d.camaras[id]; this.id = id; this.pos = [c.u, c.v]; this.alto = c.z; this.va = [0, 0]; this.camino = null; this.empuje = 0; this.soltarOtra(); this.fondo(id); this.espera = performance.now() + 700; this.quieto = 0; this.cerca(); }
  get listo() { return !!(this.d && this.id && this.fondos.get(this.id)?.t); }
  get fuera() { if (!this.listo) return false; const c = this.d.camaras[this.id]; return Math.hypot(this.pos[0] - c.u, this.pos[1] - c.v) > .004; }
  get andando() { return !!(this.mando[0] || this.mando[1] || this.teclas.size || this.empuje > 0 || (this.camino && !this.camino.suave)); }

  // ------------------------------------------------------------ lo que se trae
  fondo(id) {
    let f = this.fondos.get(id); if (f) return f.p; f = {}; this.fondos.set(id, f); const { d, v } = this, j = this.piso, u = url(`fondo_${j}_${id}.bin`);
    f.p = (async () => {
      if (!u) return; const r = await v.pedir({ relieve: new URL(u, document.baseURI).href, ancho: d.ancho }); if (r.falla || this.piso !== j) { this.fondos.delete(id); return; }
      const gl = v.gl, w = d.ancho, h = r.datos.byteLength / w / 2, b = new Uint8Array(r.datos), t = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, w, h); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RG, gl.UNSIGNED_BYTE, b); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.activeTexture(gl.TEXTURE0);
      const c = d.camaras[id], P = new Float32Array(TROZOS * 5 * 7 * 2);      // unos pocos puntos de cada gajo, para no pintar lo que queda a la espalda
      for (let s = 0, k = 0; s < TROZOS; s++) for (let i = 0; i < 5; i++) for (let y = 0; y < 7; y++, k += 2) {
        const tx = Math.min(w - 1, Math.round((s + i / 4) * w / TROZOS)), ty = Math.round((.15 + .7 * y / 6) * (h - 1)), o = (ty * w + tx) * 2, D = Math.min(c.cerca * d.maximo / Math.max(1, b[o] << 8 | b[o + 1]), 80), l = ((tx + .5) / w - .5) * PI2 + c.rumbo * Math.PI / 180, q = D * Math.cos((.5 - (ty + .5) / h) * Math.PI);
        P[k] = c.u + Math.sin(l) * q; P[k + 1] = c.v + Math.cos(l) * q;
      }
      f.P = P; f.t = t; v.sucio = true;
    })(); return f.p;
  }
  /** Se va adelantando lo de alrededor: distancias, fotos (solo que esten en la memoria del navegador) y caminos, poco a poco. */
  async cerca() {
    const yo = this.ronda = (this.ronda ?? 0) + 1, { d, v } = this, sigo = () => yo === this.ronda && this.d === d, pausa = (m) => new Promise((r) => setTimeout(r, m)), lejos = (e) => Math.hypot(d.camaras[e].u - this.pos[0], d.camaras[e].v - this.pos[1]);
    const L = Object.keys(d.camaras).sort((a, b) => lejos(a) - lejos(b)); for (const e of L) { if (!sigo()) return; if (!d.pasos[e]) { this.metros(e); await pausa(24); } }
    const M = (e) => this.metros(e)[this.libreCerca(...this.pos)]; for (const e of L.sort((a, b) => M(a) - M(b)).slice(0, 7)) {
      if (!sigo()) return; const i = Math.round(v.destino ?? v.luz), u = url(`pano_${this.piso}_${e}_${ESTADOS[i]}.webp`); await this.fondo(e); if (!sigo()) return; const k = u && `${e} ${i}`; if (k && !(d.traidas ??= new Set()).has(k) && e !== this.id) { d.traidas.add(k); try { await (await fetch(u, { priority: 'low' })).arrayBuffer(); } catch { d.traidas.delete(k); } }
    }
    const lejanas = new Set(L.slice(14)); for (const [e, f] of this.fondos) if (lejanas.has(e) && e !== this.id && e !== this.otra?.id && f.t) { v.gl.deleteTexture(f.t); this.fondos.delete(e); }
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
    const { d } = this, i0 = this.libreCerca(...this.pos), va = this.camino && !this.camino.suave && this.d.pasos[this.camino.id], H = va ? this.sale(this.camino.id, i0) : this.haciaDonde(), i = va ? this.luego(this.camino.id, i0, 18) : i0, [u, w] = this.pos, D = {};      // yendo solo se elige mirando 90 cm mas adelante, pero sin saltarse la que aun no se ha pasado
    for (const e in d.camaras) if (this.sirve(e) && (d.pasos[e] || e === this.id)) D[e] = this.metros(e)[i];
    this.D = D; let m = null, k = 1e9;
    for (const e in d.camaras) { if (e === this.id || D[e] === undefined) continue; const c = d.camaras[e], g = Math.atan2(c.u - u, c.v - w), x = D[e] + (this.andando ? .9 * (1 - Math.cos(g - H)) : 0) - (e === this.otra?.id ? .3 : 0) - (e === this.camino?.id ? (this.d.denso ? .5 : 2.5) : 0); if (x < k) { k = x; m = e; } }
    return m;
  }
  haciaDonde() { const c = this.d.camaras[this.id]; return this.v.oRumbo + c.rumbo * Math.PI / 180; }
  async traerOtra(id) {
    const o = this.otra = { id, tex: [null, null, null], p: 0, va: true }; await Promise.all([this.fondo(id), this.luzDe(o)]); o.va = false; this.v.sucio = true;
  }
  async luzDe(o) {
    const v = this.v, i = Math.round(v.destino ?? v.luz); if (o.tex[i] || o.pide === i || o.falta?.[i]) return; if (v.justo) { if (v.trayendo || (v.tex[i] === null && v.tex.some(Boolean) && !v.falta?.has(i))) { if (o.tex.some(Boolean)) { o.tex.forEach((x) => x && v.gl.deleteTexture(x.t)); o.tex = [null, null, null]; o.p = 0; v.sucio = true; } return; } } o.pide = i; const vale = () => this.otra === o, e = `${this.piso}_${o.id}`;
    let t = null; if (v.justo) t = await v.poco(e, i, null, vale); else { const b = await v.traer(e, i); t = b && vale() ? v.subir(b) : null; }
    if (!vale()) { if (t) v.gl.deleteTexture(t); return; } o.pide = null; if (!t) { (o.falta ??= [])[i] = 1; return; }
    o.tex.forEach((x, k) => { if (x) { v.gl.deleteTexture(x.t); o.tex[k] = null; } }); o.tex[i] = { t, p: 1 }; v.sucio = true;
  }
  /** Se ha pasado a la otra estancia: su foto es ahora la que manda. */
  cambiar() {
    const v = this.v, o = this.otra, a = this.d.camaras[this.id], b = this.d.camaras[o.id], g = (a.rumbo - b.rumbo) * Math.PI / 180, i = o.tex.findIndex(Boolean), mia = v.tex, antes = this.id;
    v.rumbo += g; v.oRumbo += g; v.tex = o.tex; v.estancia = `${this.piso}_${o.id}`; v.turno++; v.trayendo = false; v.falta = new Set(); this.id = o.id;
    const k = mia[i] ? i : mia.findIndex(Boolean); mia.forEach((x, n) => { if (x && n !== k) { v.gl.deleteTexture(x.t); mia[n] = null; } }); if (mia[k]) mia[k].p = 1;
    this.otra = { id: antes, tex: mia, p: 1, va: false }; if (!v.justo) v.completar(); this.alEntrar(b.sala ?? this.id); this.cerca();
  }

  // ------------------------------------------------------------ andar
  /** Se llama en cada cuadro. x: girar; y: andar, de -1 a 1. */
  paso(dt) {
    const v = this.v; if (!this.d || !this.id) return; const T = this.teclas, hoy = performance.now(), l_ = hoy - (this.ayer ?? hoy); this.ayer = hoy;
    if (this.fuera && l_ < 250 && l_ > 1) { this.ritmo += (l_ - this.ritmo) * .08; if (this.ritmo > 24 && ++this.lentos > 25 && this.nivel < 2) { this.nivel++; this.lentos = 0; this.ritmo = 17; } else if (this.ritmo < 20) this.lentos = 0; } let [x, y] = this.mando, lado = (T.has('d') ? 1 : 0) - (T.has('a') ? 1 : 0); y += (T.has('w') ? 1 : 0) - (T.has('s') ? 1 : 0);
    if (this.empuje > 0) { this.empuje -= dt; y = .8 * (this.sentido ?? 1); }
    if (x || y || lado) { this.camino = null; this.quieto = 0; } else if (!this.camino && this.listo && (this.quieto += dt) > .12 && this.quieto < 9 && this.D && this.fuera) this.asentar();
    if (x) { const g = Math.sign(x) * Math.abs(x) ** 1.6 * 1.75 * dt; v.oRumbo += g; v.vRumbo = 0; }
    const H = this.haciaDonde(); let mu = Math.sin(H) * y + Math.cos(H) * lado, mv = Math.cos(H) * y - Math.sin(H) * lado, m = Math.hypot(mu, mv); if (m > 1) { mu /= m; mv /= m; }
    let R = 1.55; if (this.camino) [mu, mv, R] = this.guia(dt); if (!this.camino?.suave) R *= this.freno();
    const k = 1 - Math.exp(-dt * (m || this.camino ? 7 : 11)); this.va[0] += (mu * R - this.va[0]) * k; this.va[1] += (mv * R - this.va[1]) * k; if (!m && !this.camino && Math.hypot(...this.va) < .01) this.va = [0, 0];
    if (this.listo && (this.va[0] || this.va[1])) { this.mover(this.va[0] * dt, this.va[1] * dt); v.sucio = true; }
    const c = this.d.camaras[this.id]; if (Math.abs(this.alto - c.z) > 1e-4) { this.alto += (c.z - this.alto) * (1 - Math.exp(-dt * 3)); v.sucio = true; }
    if (!this.listo || !v.tex.some(Boolean)) return;
    const ahora = performance.now(); if (this.andando || ahora > this.espera) { if (!this.toca || ahora > this.toca) { this.toca = ahora + 140; const e = this.elegir(); if (e && e !== this.otra?.id && !(this.otra?.va)) this.quiere = e; else if (e === this.otra?.id) this.quiere = null; } }
    const o = this.otra;
    if (this.quiere) { if (o && o.p > 0) { o.p = Math.max(0, o.p - dt / .25); v.sucio = true; } else { const e = this.quiere; this.quiere = null; this.soltarOtra(); this.traerOtra(e); } }
    else if (o && !o.va && o.p < 1 && o.tex.some(Boolean) && this.fondos.get(o.id)?.t) { o.p = Math.min(1, o.p + dt / .35); v.sucio = true; }
    if (o && !o.va) this.luzDe(o);
    if (o && o.p >= 1 && this.D && !this.quiere && v.tex.every((q) => !q || q.p >= 1)) { const i = this.libreCerca(...this.pos); if (this.metros(o.id)[i] < this.metros(this.id)[i] - .15 && o.tex.some(Boolean)) this.cambiar(); }
  }
  /** Si la foto que toca todavia no ha llegado, se afloja el paso: mejor esperar un momento que ver la imagen estirada. */
  freno() {
    if (!this.listo) return 1; const c = this.d.camaras[this.id], l = Math.hypot(c.u - this.pos[0], c.v - this.pos[1]), o = this.otra; if (l < .55 || (o && !this.quiere && o.p > .4)) { this.falto = 0; return 1; }
    this.falto = (this.falto ?? 0) + 1; return this.falto > 240 ? 1 : limita(1.35 - l * .8, .12, 1);      // como mucho unos segundos: sin conexion se sigue andando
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
  irA(id) { if (!this.listo || !this.d.camaras[id] || this.metros(id)[this.libreCerca(...this.pos)] > 60) return false; this.camino = { id, t: 0 }; const u_ = url(`pano_${this.piso}_${id}_${ESTADOS[Math.round(this.v.destino ?? this.v.luz)]}.webp`); this.fondo(id); if (u_) fetch(u_).then((r) => r.arrayBuffer()).catch(() => {}); return true; }      // la foto de llegada se va pidiendo ya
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
      gl.uniform1f(U.f, m); gl.uniform3f(U.sitio, c.u, c.v, c.z); gl.uniform1f(U.rumbo, c.rumbo * Math.PI / 180); gl.uniform1f(U.cerca, c.cerca); gl.uniform3f(U.tono, Math.exp(t[0] - q[0]), Math.exp(t[1] - q[1]), Math.exp(t[2] - q[2]));
      const n = NX * NY * 6 / TROZOS / (this.nivel > 0 ? 4 : 1); for (const [s, e] of this.gajos(id, H, cx)) gl.drawElements(gl.TRIANGLES, (e - s) * n, gl.UNSIGNED_INT, s * n * 4);
    };
    capa(0, a1, v.tex[A].t, v.tex[B].t, f); if (hay) { const x = o.tex.find(Boolean).t; capa(1, b1, x, x, 0); }
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H_); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(null); gl.useProgram(this.junta.p); gl.uniform1i(this.junta.u.a, 0); gl.uniform1i(this.junta.u.b, 1); gl.uniform2f(this.junta.u.peso, pa, pb);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.caja.L[1].t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.caja.L[0].t); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  perdido() { this.prog = this.junta = this.caja = this.gl = null; this.otra = null; this.fondos.clear(); if (this.id) this.fondo(this.id); }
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
  e.addEventListener('keydown', (q) => { const k = { ArrowUp: 'w', ArrowDown: 's', w: 'w', s: 's', a: 'a', d: 'd' }[q.key]; if (k) { paseo.teclas.add(k); q.preventDefault(); alUsar(); } else if (q.key === 'ArrowLeft' || q.key === 'ArrowRight') { paseo.mando = [q.key === 'ArrowLeft' ? -.7 : .7, 0]; q.preventDefault(); } });
  e.addEventListener('keyup', (q) => { paseo.teclas.delete({ ArrowUp: 'w', ArrowDown: 's' }[q.key] ?? q.key); if (q.key === 'ArrowLeft' || q.key === 'ArrowRight') paseo.mando = [0, 0]; }); e.addEventListener('blur', () => { paseo.teclas.clear(); if (id === null) paseo.mando = [0, 0]; });
}
