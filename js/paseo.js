// Andar por el piso. Baja la geometria de verdad del piso (la misma con la que se hicieron las fotos, aligerada) y encima se proyectan las dos fotos mas
// cercanas: cada punto toma el color de la foto que mejor lo ve, y lo que en ese momento no ve ninguna, su color medio. Asi las siluetas salen limpias.
// Para no esperar nunca andando, todas las fotos bajan primero en pequeno; las buenas se van preparando antes de llegar a ellas.
import { ESTADOS, url, leerMedioJSON } from './medios.js?v=84d26035';

const PI2 = Math.PI * 2, LADO = 640, CERCA = .04, LEJOS = 100, GAJOS = 96, FONDO0 = .03, OCTAVAS = 11.7;
const espera = (m) => new Promise((r) => setTimeout(r, m));
/** Otro trabajador, solo para lo pequeno: asi no hace cola detras de una foto grande. */
const ayudante = () => { const w = new Worker(new URL('./obrero.js' + new URL(import.meta.url).search, import.meta.url)), m = new Map(); let n = 0; w.onmessage = ({ data }) => { m.get(data.id)?.(data); m.delete(data.id); }; w.onerror = () => { for (const f of m.values()) f({ falla: 'obrero' }); m.clear(); }; return (q) => new Promise((f) => { const id = ++n; m.set(id, f); w.postMessage({ id, ...q }); }); };
const limita = (x, a, b) => Math.min(b, Math.max(a, x)), vuelta = (a) => a - PI2 * Math.round(a / PI2);

// La malla vista desde donde se esta
const PIEZA = `#version 300 es
in vec3 p, tinte; uniform vec3 ojo; uniform vec2 campo, giro; out vec3 w, tin;
void main(){
  w = p; tin = tinte; vec3 r = p - ojo; float ch = cos(giro.x), sh = sin(giro.x), cb = cos(giro.y), sb = sin(giro.y);
  float x = r.x * ch - r.y * sh, a = r.x * sh + r.y * ch, y = a * cb + r.z * sb, h = -a * sb + r.z * cb;
  gl_Position = vec4(x / campo.x, h / campo.y, (y * 100.06 - 12.0) / 99.94, y);
}`;
const FOTO = `#version 300 es
precision highp float;
in vec3 w, tin; out vec4 o;
uniform sampler2D a1, a2, b1, b2, c1, mt, lej; uniform samplerCube za, zb, zc; uniform float fa, fb, ra, rb, rc, na, nb, nc, nf, hayc, hayt, hayl, ver, k; uniform vec2 peso, campo, tam; uniform vec3 sa, sb, sc, centro;
const float PI = 3.141592653589793;
float suelta(vec2 c){ return ${FONDO0} * exp2(dot(c, vec2(65280.0, 255.0) / 65535.0) * ${OCTAVAS}); }
/** En que punto de una foto cae este. */
vec2 donde(vec3 q, float rumbo){ return vec2(fract((atan(q.x, q.y) - rumbo) / (2.0 * PI) + .5), .5 - asin(clamp(q.z / length(q), -1.0, 1.0)) / PI); }
/** Cada estancia se revelo con su exposicion y su blanco: cuanto se sube o se baja cada color, segun el brillo, para pasar al revelado comun (fila par) o para volver de el (impar). */
vec3 curva(float l, float fila){ return (textureLod(mt, vec2((clamp(l, 0.0, 1.0) * 31.0 + .5) / 32.0, (fila + .5) / (2.0 * nf)), 0.0).rgb * 1.28 - .64) * hayt; }
const vec3 LU = vec3(.25, .6, .15);
vec3 comun(vec3 c, float n){ return c * exp(curva(dot(c, LU), 2.0 * n)); }
/** Color de este punto en una foto y cuanto fiarse: si algo lo tapaba, nada; pegado al borde de lo que lo tapa, poco; y segun lo de frente y lo cerca que se hizo. */
vec4 mira(sampler2D t1, sampler2D t2, float f, samplerCube z, vec3 q, vec2 u, vec3 N, float s){
  vec3 k = abs(q); float r2 = dot(q, q), r = sqrt(r2), pl = abs(dot(N, q)), m = max(k.x, max(k.y, k.z)), tg = min(sqrt(max(r2 - pl * pl, 0.0)) / max(pl, 1e-4), 30.0); vec4 h = textureLod(z, q, 0.0);
  if (m > suelta(h.rg) * (1.004 + .0026 * tg) + .006) return vec4(0.0);      // algo lo tapaba. En una superficie muy de lado se da mas margen
  float c1 = suelta(h.ba) * (1.012 + .0085 * tg) + .02, b = 1.0 - smoothstep(0.0, .01 * m, m - c1), v = s * pl / (r2 * r);      // y pegado a el habia algo mas cerca: ahi la foto mezcla los dos colores
  vec3 c = textureLod(t1, u, 0.0).rgb; if (f > 0.0) c = mix(c, textureLod(t2, u, 0.0).rgb, f); return vec4(c, mix(.035, 1.0, b) * sqrt(clamp(v, 0.0, 1.0)));
}
void main(){
  vec3 q = cross(dFdx(w), dFdy(w)); float ar = length(q); vec3 N = q / max(ar, 1e-12); vec2 p = (gl_FragCoord.xy / tam * 2.0 - 1.0) * campo; float s = ar / (4.0 * campo.x * campo.y / (tam.x * tam.y) / pow(1.0 + dot(p, p), 1.5));
  vec3 qa = w - sa, c = tin; vec4 A = mira(a1, a2, fa, za, qa, donde(qa, ra), N, s), B = vec4(0.0); float x = A.a * A.a * peso.x; if (peso.y > x * .42) { vec3 qb = w - sb; B = mira(b1, b2, fb, zb, qb, donde(qb, rb), N, s); } float y = B.a * B.a * peso.y, hay = max(A.a, B.a * min(1.0, peso.y * 4.0));
  float t = hayl > 0.0 ? smoothstep(.15, .5, hay) : smoothstep(.01, .06, hay); if (t * ver < 1.0) {      // lo que no ve ninguna de las dos: una tercera foto, y si tampoco, su color medio o el paisaje entero
    if (hayl > 0.0) { vec2 u = donde(w - centro, 0.0); c = textureLod(lej, vec2(u.x, .5 + .5 * atan((u.y - .5) * PI) / atan(PI * .5)), 0.0).rgb; }
    else if (hayc > 0.0) { vec3 qc = w - sc; vec4 C = mira(c1, c1, 0.0, zc, qc, donde(qc, rc), N, s); c = mix(c, comun(C.rgb, nc), smoothstep(.01, .06, C.a)); }
  }
  float g = smoothstep(.3, .7, y / (x + y + 1e-7)); vec3 e = g <= 0.0 ? comun(A.rgb, na) : g >= 1.0 ? comun(B.rgb, nb) : mix(comun(A.rgb, na), comun(B.rgb, nb), g); c = mix(c, e, t * ver);
  float l = dot(c, LU) / 1.25; vec3 v = curva(l, 2.0 * na + 1.0); if (k > .004) v = mix(v, curva(l, 2.0 * nb + 1.0), k); o = vec4(c * exp(v), 1.0);      // y se revela como la estancia en la que se esta, pasando poco a poco a la otra
}`;
// La malla vista desde donde se hizo una foto, a los seis lados: a que distancia esta lo primero que se ve, y lo mas cercano de alrededor. Se guarda en una imagen normal (logaritmo, 16 bits cada una)
const HONDO = `#version 300 es
in vec3 p; uniform vec3 sitio; uniform mat3 cara;
void main(){ vec3 r = cara * (p - sitio); gl_Position = vec4(r.xy * ${LADO / (LADO + 8)}, r.z * ${(LEJOS + CERCA) / (LEJOS - CERCA)} - ${2 * LEJOS * CERCA / (LEJOS - CERCA)}, r.z); }`;
const NADA = `#version 300 es
precision lowp float; void main(){}`;
const HONDURA = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D z; out vec4 o;
float mide(ivec2 k){ return ${2 * LEJOS * CERCA / (LEJOS - CERCA)} / (${(LEJOS + CERCA) / (LEJOS - CERCA)} + 1.0 - 2.0 * texelFetch(z, ivec2(gl_FragCoord.xy) + 4 + k, 0).r); }
vec2 mete(float m){ float k = floor(clamp(log2(m / ${FONDO0}) / ${OCTAVAS}, 0.0, 1.0) * 65535.0 + .5); return vec2(floor(k / 256.0), mod(k, 256.0)) / 255.0; }
void main(){ float a = mide(ivec2(0)), b = a; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) if (abs(x * y) < 4) b = min(b, mide(ivec2(x, y))); o = vec4(mete(a), mete(b)); }`;
const CARAS = [[0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0], [1, 0, 0, 0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, -1, 0, -1, 0], [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1]].map((m) => new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]));
const LISO = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p; gl_Position = vec4(p, 0.0, 1.0); }`;
const FIN = `#version 300 es
precision mediump float;
in vec2 v; out vec4 o; uniform sampler2D a, b; uniform float f; void main(){ vec2 u = v * .5 + .5; vec3 c = texture(a, u).rgb; if (f > 0.0) c = mix(c, texture(b, u).rgb, f); o = vec4(c * (1.0 - .16 * smoothstep(.55, 1.6, length(v))), 1.0); }`;

export class Paseo {
  static sirve(v) { return !!v.gl2 && typeof DecompressionStream !== 'undefined' && typeof Worker !== 'undefined'; }

  constructor(visor, { alEntrar = () => {} } = {}) {
    this.v = visor; this.alEntrar = alEntrar; this.planos = new Map(); this.sombras = new Map(); this.buenas = new Map(); this.tintes = [null, null, null]; this.tonos = [null, null, null]; this.malla = null; this.piso = null; this.d = null; this.tres = {};
    this.mando = [0, 0]; this.va = [0, 0]; this.pos = [0, 0]; this.otra = null; this.teclas = new Set(); this.nivel = 0; this.chicas = new Map(); this.pidiendo = new Map(); this.haciendo = new Set(); this.desvio = 0; this.ritmo = 16; this.lentos = 0; this.empuje = 0; this.camino = null;
  }

  /** Deja listo un piso. Devuelve si se puede andar por el. */
  async abrir(j) {
    if (this.piso === j) return !!this.d;
    this.cerrar(); this.piso = j; if (!url(`paseo_${j}.json`)) return false;
    let d = this.planos.get(j);
    if (!d) {
      d = await leerMedioJSON(`paseo_${j}.json`); if (!d) return false;
      const s = d.suelo, b = Uint8Array.from(atob(s.libre), (c) => c.charCodeAt(0)), n = s.n[0] * s.n[1]; d.libre = new Uint8Array(n); for (let i = 0; i < n; i++) d.libre[i] = b[i >> 3] >> (7 - (i & 7)) & 1;
      d.pasos = {}; d.fotos = [new Map(), new Map(), new Map()]; d.baja = {}; d.brutas = new Map(); d.malas = new Map(); d.aire = this.holgura(d); d.denso = Object.keys(d.camaras).some((e) => e.includes('~')); this.planos.set(j, d);
    }
    if (this.piso !== j) return false; this.d = d; this.traerMalla(); return true;
  }
  cerrar() {
    this.soltarOtra(); const { gl } = this.v; this.d = null; this.piso = null; this.id = null; this.mando = [0, 0]; this.va = [0, 0]; this.camino = null; this.empuje = 0; this.quiere = null;
    for (const f of this.sombras.values()) gl.deleteTexture(f.t); this.sombras.clear(); for (const q of this.buenas.values()) gl.deleteTexture(q.t); this.buenas.clear(); if (this.malla) { gl.deleteVertexArray(this.malla.va); for (const b of [this.malla.p, this.malla.t]) gl.deleteBuffer(b); this.malla = null; } for (const b of this.tintes) if (b?.b) gl.deleteBuffer(b.b); this.tintes = [null, null, null]; for (const q of this.tonos) for (const t of [q?.t, q?.l]) if (t) gl.deleteTexture(t); this.tonos = [null, null, null]; this.tres = {};
    for (const [k, q] of this.chicas) if (!this.usada(q.t)) { gl.deleteTexture(q.t); this.chicas.delete(k); } for (const q of this.pidiendo.values()) q.abort(); this.pidiendo.clear();
  }
  soltarOtra() { const o = this.otra; if (o) o.tex.forEach((x, i) => this.suelta(o.id, i, x)); this.otra = null; }
  /** Una foto buena que ya no se usa se guarda por si se vuelve; las mas lejanas se tiran. */
  suelta(id, i, x) { if (!x) return; const k = `${id} ${i}`; if (x.lig || !this.d || i !== this.luz || this.buenas.has(k)) { this.v.borra(x); return; } this.buenas.set(k, { t: x.t }); }
  get luz() { return Math.round(this.v.destino ?? this.v.luz); }
  /** La luz con la que se esta pintando de verdad: la nueva, en cuanto la hay; mientras baja, la de antes. */
  get luzV() { const i = this.luz, { tex } = this.v; if (tex[i]) return i; const k = tex.findIndex(Boolean); return k < 0 ? i : k; }
  usada(t) { return [...this.v.tex, ...(this.otra?.tex ?? [])].some((x) => x && (x.t === t || x.de === t)); }
  /** La foto ligera de donde se esta, si ya la hay con esa luz. */
  presta(i) { const o = this.otra; if (!this.id || this.v.estancia !== `${this.piso}_${this.id}` || (o?.p > 0 && !this.chica(o.id, i) && this.d?.baja[i])) return null; return this.chica(this.id, i); }      // las dos fotos cambian de luz a la vez
  viene(i) { return !!this.d && !!this.id && (this.d.baja[i] === 1 || this.haciendo.size > 0) && this.v.tex.some(Boolean); }
  chica(id, i) { return this.chicas.get(`${this.piso} ${id} ${i}`)?.t ?? null; }

  /** De pie en el sitio desde el que se hizo la foto. */
  situar(id) { if (!this.d?.camaras[id]) return; const c = this.d.camaras[id]; this.id = id; this.pos = [c.u, c.v]; this.alto = c.z; this.va = [0, 0]; this.camino = null; this.empuje = 0; this.soltarOtra(); this.espera = performance.now() + 700; this.quieto = 0; this.desvio = 0; this.surte = 0; this.traerFotos(this.luz); this.cerca(); }
  get listo() { return !!(this.d && this.id && this.malla && (this.tintes.some((x) => x?.b) || performance.now() > this.malla.t0 + 2500) && this.sombras.get(this.id)?.n === 6); }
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
  async traerMalla() {
    const { d, v } = this, j = this.piso, u = url(`malla_${j}.bin`), gl = v.gl; if (!u) return; this.traerTinte(this.luz); let r; for (let k = 0; k < 6 && this.d === d; k++) { r = await (this.ayuda ??= ayudante())({ malla: new URL(u, document.baseURI).href }); if (!r.falla) break; await espera(400 * 2 ** k); }
    if (this.d !== d || r.falla || gl.isContextLost()) return; const p = new Float32Array(r.p), t = new Uint32Array(r.t), l = new Uint32Array(r.l), n = p.length / 3, K = Object.values(d.camaras), m = ['u', 'v', 'z'].map((q) => K.reduce((s, c) => s + c[q], 0) / K.length), M = GAJOS + 1, B = [], T = [];
    for (let b = 0; b <= GAJOS / 2; b++) for (let a = 0; a < M; a++) { const f = Math.PI / 2 - b / GAJOS * PI2, l = a / GAJOS * PI2; B.push(m[0] + 80 * Math.cos(f) * Math.sin(l), m[1] + 80 * Math.cos(f) * Math.cos(l), m[2] + 80 * Math.sin(f)); if (a < GAJOS && b < GAJOS / 2) { const i = n + b * M + a; T.push(i, i + M, i + 1, i + 1, i + M, i + M + 1); } }      // el cielo y lo lejano, en una bola
    gl.bindVertexArray(null); const P = gl.createBuffer(), I = gl.createBuffer(), va = gl.createVertexArray(); gl.bindBuffer(gl.COPY_WRITE_BUFFER, P); gl.bufferData(gl.COPY_WRITE_BUFFER, p.byteLength + B.length * 4, gl.STATIC_DRAW); gl.bufferSubData(gl.COPY_WRITE_BUFFER, 0, p); gl.bufferSubData(gl.COPY_WRITE_BUFFER, p.byteLength, new Float32Array(B));
    gl.bindVertexArray(va); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, I); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, t.byteLength + T.length * 4 + l.byteLength, gl.STATIC_DRAW); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, t.byteLength + T.length * 4, l); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, t); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, t.byteLength, new Uint32Array(T)); const viejo = gl.getParameter(gl.ARRAY_BUFFER_BINDING); gl.bindBuffer(gl.ARRAY_BUFFER, P); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, viejo); this.malla = { p: P, t: I, va, n: t.length, todo: t.length + T.length, m: l.length, tinte: null, t0: performance.now(), centro: m, c: new Float32Array(r.c) }; v.sucio = true;
  }
  async traerTinte(i) {
    const { d, v } = this, j = this.piso, u = url(`tinte_${j}_${ESTADOS[i]}.bin`), gl = v.gl, x = this.tintes; if (!u || x[i] && !(x[i].otra < performance.now())) return; const yo = x[i] = { b: null }, r = await (this.ayuda ??= ayudante())({ tinte: new URL(u, document.baseURI).href });
    this.traerTono(i); if (this.d !== d || this.tintes !== x) return; if (r.falla) { yo.otra = performance.now() + 2500; return; } const b = gl.createBuffer(); gl.bindBuffer(gl.COPY_WRITE_BUFFER, b); gl.bufferData(gl.COPY_WRITE_BUFFER, new Uint8Array(r.datos), gl.STATIC_DRAW); yo.b = b; v.sucio = true;
  }
  /** El tono de cada zona de cada foto, y el paisaje entero. */
  async traerTono(i) {
    const { d, v } = this, X = this.tonos, j = this.piso, pide = this.ayuda ??= ayudante(), vale = () => this.d === d && this.tonos === X; if (!vale() || X[i]) return; const q = X[i] = {};
    for (const [k, n, c] of [['t', `tono_${j}_${ESTADOS[i]}.bin`, 'tono'], ['l', `lejos_${j}_${ESTADOS[i]}.webp`, 'foto']]) for (let z = 0; z < 4 && url(n) && vale(); z++) { const r = await pide({ [c]: new URL(url(n), document.baseURI).href }); if (r.falla) { await espera(500 * 2 ** z); continue; } const t = vale() ? await v.echar(r.foto, vale) : null; if (t) { q[k] = t; v.sucio = true; } break; }
  }
  /** Que tapaba a que en cada foto: se saca de la malla, dos lados por cuadro, para las cuatro fotos mas a mano. */
  sombrea(L) {
    const { d, v, sombras: S } = this, gl = v.gl; if (!this.malla) return; const e = L.find((q) => S.get(q)?.n !== 6); if (!e) return; this.preparar(); let f = S.get(e);
    if (!f) {
      const sobra = [...S.keys()].filter((q) => !L.includes(q) && q !== this.id && q !== this.otra?.id); if (S.size >= 5) { if (!sobra.length) return; f = S.get(sobra[0]); S.delete(sobra[0]); f.n = 0; }
      else { f = { t: gl.createTexture(), n: 0 }; gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_CUBE_MAP, f.t); gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA8, LADO, LADO); for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, x); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null); gl.activeTexture(gl.TEXTURE0); }
      S.set(e, f);
    }
    const c = d.camaras[e], U = this.hondo.u, X = this.crudo, G = this.malla; gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthFunc(gl.LESS); gl.depthMask(true);
    for (let k = e === this.id && !this.fuera ? 6 : 2; k > 0 && f.n < 6; k--, f.n++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, X.f); gl.viewport(0, 0, LADO + 8, LADO + 8); gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(this.hondo.p); gl.uniform3f(U.sitio, c.u, c.v, c.z); gl.uniformMatrix3fv(U.cara, false, CARAS[f.n]); gl.bindVertexArray(G.va); gl.drawElements(gl.TRIANGLES, G.n, gl.UNSIGNED_INT, 0); if (G.m) gl.drawElements(gl.LINES, G.m, gl.UNSIGNED_INT, G.todo * 4);
      gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, X.g); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f.n, f.t, 0); gl.viewport(0, 0, LADO, LADO); gl.useProgram(this.hondura.p); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, X.t); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    }
    gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (f.n === 6) { this.toca = 0; v.sucio = true; }
  }
  traerFotos(i) {
    const { d } = this, g = d?.ligero; if (!g || d.baja[i]) return; d.baja[i] = 1;
    this.bajar(`ligera_${this.piso}_${ESTADOS[i]}.paq`, g.fotos[i], (k, b) => { d.fotos[i].set(g.ids[k], b); this.surte = 0; }, () => this.d === d).then((si) => { d.baja[i] = si ? 2 : 0; });
  }
  /** Los caminos hasta cada foto, poco a poco para que no se note. */
  async cerca() {
    const yo = this.ronda = (this.ronda ?? 0) + 1, { d } = this, lejos = (e) => Math.hypot(d.camaras[e].u - this.pos[0], d.camaras[e].v - this.pos[1]);
    for (const e of Object.keys(d.camaras).sort((a, b) => lejos(a) - lejos(b))) { if (yo !== this.ronda || this.d !== d) return; if (!d.pasos[e]) { this.metros(e); await espera(20); } }
  }
  /** Lo que hace falta alrededor: las ligeras de las fotos mas a mano, listas en la grafica, y las buenas bajandose por orden. */
  surtir() {
    const { d, v } = this, i = this.luz, c = this.libreCerca(...this.pos), M = {}, { gl } = v; this.traerFotos(i); this.traerTinte(i); for (const e in d.camaras) if (this.sirve(e) && d.pasos[e]) M[e] = d.pasos[e][c]; M[this.id] ??= 0;
    const H = this.marcha ?? this.haciaDonde(), rumbo = (e) => { const q = d.camaras[e]; return this.andando ? .6 * (1 - Math.cos(Math.atan2(q.u - this.pos[0], q.v - this.pos[1]) - H)) : 0; }, L = Object.keys(M).sort((a, b) => M[a] - M[b]), va = this.camino?.id, F = Object.keys(M).sort((a, b) => M[a] + rumbo(a) - M[b] - rumbo(b)), cerca = [...new Set([this.id, ...L.slice(0, v.justo ? 6 : 8), ...(va && !this.camino.suave ? [va] : [])])], j = this.piso;
    this.L4 = [...new Set([this.id, ...(this.otra ? [this.otra.id] : []), ...F.slice(0, 4)])].slice(0, 5);
    for (const e of cerca) { if (this.haciendo.size > 1) break; const k = `${j} ${e} ${i}`, b = d.fotos[i].get(e); if (b && !this.chicas.has(k) && !this.haciendo.has(k)) this.achica(k, b, d); }
    const z = this.luzV, tope = v.justo ? 8 : 11; if (this.chicas.size > tope) for (const [k, q] of this.chicas) if (!cerca.some((e, n) => k === `${j} ${e} ${i}` || (n < 5 && k === `${j} ${e} ${z}`)) && !this.usada(q.t)) { gl.deleteTexture(q.t); this.chicas.delete(k); if (this.chicas.size < tope) break; }
    if (d.ligero && d.baja[i] === 2 || !d.ligero) for (const e of new Set([...F.slice(0, 2), ...(va ? [va] : []), ...L])) { const k = `${e} ${i}`; if (this.pidiendo.size > 2) break; if (!d.brutas.has(k) && !this.pidiendo.has(k) && !((d.malas.get(k) ?? 0) > performance.now())) this.enBruto(k, `pano_${j}_${e}_${ESTADOS[i]}.webp`, d); }      // las buenas, todas, empezando por las de al lado
    for (const [k, q] of this.buenas) if (+k.at(-1) !== i || (this.buenas.size > 2 && !F.slice(0, 4).includes(k.slice(0, -2)))) { gl.deleteTexture(q.t); this.buenas.delete(k); }
    if (this.afina) return; const o = this.otra, P = []; if (v.tex[i]?.lig) P.push(this.id); if (o?.tex[i]?.lig) P.push(o.id); const e = P.filter((q) => d.brutas.has(`${q} ${i}`)).sort((a, b) => (M[a] ?? 9) - (M[b] ?? 9) - (this.andando ? .5 * ((a === o?.id) - (b === o?.id)) : 0))[0]; if (e) { this.pule(e, i, d); return; }
    const n = F.slice(0, 4).find((q) => q !== this.id && q !== o?.id && !this.buenas.has(`${q} ${i}`) && d.brutas.has(`${q} ${i}`)); if (n && this.buenas.size < 2) this.pule(n, i, d);      // y las dos siguientes se dejan listas en la grafica antes de llegar
  }
  async achica(k, b, d) {
    this.haciendo.add(k); const r = await (this.ayuda ??= ayudante())({ foto: b }), t = !r.falla && this.d === d ? await this.v.echar(r.foto, () => this.d === d, 384) : null; this.haciendo.delete(k); if (!t) return;
    if (this.d !== d || this.chicas.has(k)) this.v.gl.deleteTexture(t); else this.chicas.set(k, { t }); this.surte = 0; this.toca = 0;
  }
  async enBruto(k, nombre, d) {
    const u = url(nombre), q = new AbortController(); if (!u) { d.malas.set(k, Infinity); return; } this.pidiendo.set(k, q);
    try { const r = await fetch(u, { signal: q.signal, priority: 'low' }); if (!r.ok) throw new Error(r.status); d.brutas.set(k, await r.arrayBuffer()); while (d.brutas.size > 60) d.brutas.delete(d.brutas.keys().next().value); } catch { if (!q.signal.aborted) d.malas.set(k, performance.now() + 4000); }
    if (this.pidiendo.get(k) === q) this.pidiendo.delete(k); this.surte = 0;
  }
  /** La foto buena encima de la ligera, sin que se note el cambio; o guardada, si todavia no toca. */
  async pule(e, i, d) {
    const { v } = this, k = `${e} ${i}`, vale = () => this.d === d && this.luz === i; this.afina = e; let t = null;
    try { const r = await v.pedir({ foto: d.brutas.get(k) }); v.obrero.postMessage({ limpia: 1 }); if (r.falla) { d.brutas.delete(k); d.malas.set(k, performance.now() + 20000); } else if (vale()) t = await v.echar(r.foto, vale); } finally { this.afina = null; }
    if (!t) return; const x = e === this.id ? v.tex[i] : e === this.otra?.id ? this.otra.tex[i] : null; if (x?.lig) { Object.assign(x, { de: x.t, t, m: 0, lig: false }); v.sucio = true; } else if (x || !vale() || this.buenas.has(k)) v.gl.deleteTexture(t); else this.buenas.set(k, { t });
  }
  /** La mejor que haya de una foto: la buena si ya esta lista; si no, la ligera. */
  toma(e, i) { const k = `${e} ${i}`, b = this.buenas.get(k); if (b) { this.buenas.delete(k); return { t: b.t, p: 1 }; } const t = this.chica(e, i); return t ? { t, p: 1, lig: true } : null; }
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
    const lz = this.luzV; for (const e in d.camaras) if (this.sirve(e) && (d.pasos[e] || e === this.id) && (e === this.id || e === this.otra?.id || ((this.chica(e, lz) || this.buenas.has(`${e} ${lz}`)) && this.sombras.get(e)?.n === 6))) D[e] = this.metros(e)[i];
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
    if (!o.tex[i]) { const t = this.toma(o.id, i); if (t) { o.tex[i] = t; v.sucio = true; } else if (fija) { o.p = Math.max(0, o.p - dt / .25); v.sucio = true; return false; } }
    if (o.tex[i] && fija) o.tex.forEach((x, k) => { if (x && k !== i) { v.borra(x); o.tex[k] = null; } }); return o.tex.some(Boolean);
  }
  /** Se ha pasado a la otra estancia: su foto es ahora la que manda. */
  cambiar() {
    const v = this.v, o = this.otra, a = this.d.camaras[this.id], b = this.d.camaras[o.id], g = (a.rumbo - b.rumbo) * Math.PI / 180, i = o.tex[this.luzV] ? this.luzV : o.tex.findIndex(Boolean), mia = v.tex, antes = this.id;
    v.rumbo += g; v.oRumbo += g; v.tex = o.tex; v.estancia = `${this.piso}_${o.id}`; v.turno++; v.trayendo = false; v.falta = new Set(); this.id = o.id;
    const k = mia[i] ? i : mia.findIndex(Boolean); mia.forEach((x, n) => { if (x && n !== k && Math.abs(v.luz - k) < .01) { v.borra(x); mia[n] = null; } }); if (mia[k]) mia[k].p = 1;
    this.otra = { id: antes, tex: mia, p: 1 }; this.completa = !v.justo; this.alEntrar(b.sala ?? this.id); this.cerca();
  }

  // ------------------------------------------------------------ andar
  /** Se llama en cada cuadro. x: girar; y: andar, de -1 a 1. */
  paso(dt) {
    const v = this.v; if (this.dicho !== this.listo) { this.dicho = this.listo; this.alListo?.(this.dicho); } if (!this.d || !this.id) return; const T = this.teclas, hoy = performance.now(), l_ = hoy - (this.ayer ?? hoy); this.ayer = hoy;
    if (this.fuera && l_ < 250 && l_ > 1) { this.ritmo += (l_ - this.ritmo) * .08; if (this.ritmo > 21.5 && ++this.lentos > 25 && this.nivel < 2) { this.nivel++; this.lentos = 0; this.ritmo = 17; } else if (this.ritmo < 18.5) this.lentos = 0; } let [x, y] = this.mando, lado = (T.has('d') ? 1 : 0) - (T.has('a') ? 1 : 0); y += (T.has('w') ? 1 : 0) - (T.has('s') ? 1 : 0);
    if (this.empuje > 0) { this.empuje -= dt; y = .8 * (this.sentido ?? 1); }
    if (x || y || lado) { this.camino = null; this.quieto = 0; } else if (!this.camino && this.listo && (this.quieto += dt) > .12 && this.quieto < 9 && this.D && this.fuera) this.asentar();
    if (x) { const g = Math.sign(x) * Math.abs(x) ** 1.6 * 1.75 * dt; v.oRumbo += g; v.vRumbo = 0; }
    const H = this.haciaDonde(); let mu = Math.sin(H) * y + Math.cos(H) * lado, mv = Math.cos(H) * y - Math.sin(H) * lado, m = Math.hypot(mu, mv); if (m > 1) { mu /= m; mv /= m; }
    let R = 1.55; if (this.camino) [mu, mv, R] = this.guia(dt); else if (m > .02 && this.listo) { const q = this.rodea(Math.atan2(mu, mv), dt), z = Math.min(1, m) * q.k; mu = Math.sin(q.a) * z; mv = Math.cos(q.a) * z; if (y > .3 && Math.abs(x) < .35 && !v.dedos.size) v.oRumbo += this.desvio * (1 - Math.exp(-dt * 1.3)); } else this.desvio = 0; this.marcha = !this.camino && Math.hypot(...this.va) > .3 ? Math.atan2(...this.va) : null; if (!this.camino?.suave) R *= this.freno();
    const k = 1 - Math.exp(-dt * (m || this.camino ? 7 : 11)); this.va[0] += (mu * R - this.va[0]) * k; this.va[1] += (mv * R - this.va[1]) * k; if (!m && !this.camino && Math.hypot(...this.va) < .01) this.va = [0, 0];
    if (this.listo && (this.va[0] || this.va[1])) { this.mover(this.va[0] * dt, this.va[1] * dt); v.sucio = true; }
    const c = this.d.camaras[this.id]; if (Math.abs(this.alto - c.z) > 1e-4) { this.alto += (c.z - this.alto) * (1 - Math.exp(-dt * 3)); v.sucio = true; }
    const ahora = performance.now(), i = this.luz; if (!v.tex.some(Boolean)) return; if (!(this.surte > ahora)) { this.surte = ahora + 110; this.surtir(); } this.sombrea(this.L4 ?? [this.id]); if (!this.listo) return;
    if (!v.justo && !v.tex[i]) { const t = this.presta(i); if (t) { v.tex[i] = { t, p: 0, lig: true }; v.sucio = true; } }
    for (const q of [...v.tex, ...(this.otra?.tex ?? [])]) if (q?.de) { q.m = Math.min(1, q.m + dt / .22); if (q.m >= 1) q.de = null; v.sucio = true; }
    this.reposo = this.andando || this.camino ? 0 : (this.reposo ?? 0) + dt; if (this.completa && this.reposo > .6) { this.completa = false; v.completar(); }
    if (this.andando || ahora > this.espera) { if (!(this.toca > ahora)) { this.toca = ahora + 90; const e = this.elegir(); this.quiere = e && e !== this.otra?.id ? e : null; } }
    const o = this.otra, r = this.andando ? 2 : 1;
    if (this.quiere) { if (o && o.p > 0) { o.p = Math.max(0, o.p - dt * r / .24); v.sucio = true; } else { const e = this.quiere, l = this.luzV; this.quiere = null; this.soltarOtra(); const t = this.toma(e, l); if (t) { this.otra = { id: e, tex: [null, null, null], p: 0 }; this.otra.tex[l] = t; v.tex.forEach((x, n) => { const c = x && n !== l && this.chica(e, n); if (c) this.otra.tex[n] = { t: c, p: 1, lig: true }; }); } } }
    else if (o && this.luzDe(o, dt) && o.p < 1 && this.sombras.get(o.id)?.n === 6) { o.p = Math.min(1, o.p + dt * r / .4); v.sucio = true; }
    if (o && o === this.otra && o.p >= 1 && this.D && !this.quiere && !v.abriendo && v.tex[this.luzV]?.p >= 1 && o.tex[this.luzV]) { const c = this.libreCerca(...this.pos); if (this.metros(o.id)[c] < this.metros(this.id)[c] - .15 && o.tex.some(Boolean)) this.cambiar(); }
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
    const hace = (a, b) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'p'); gl.bindAttribLocation(p, 1, 'tinte'); gl.linkProgram(p); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
    this.prog = hace(PIEZA, FOTO); this.hondo = hace(HONDO, NADA); this.fin = hace(LISO, FIN); this.hondura = hace(LISO, HONDURA); gl.useProgram(this.hondura.p); gl.uniform1i(this.hondura.u.z, 2); this.caja = null; const z = this.crudo = { t: gl.createTexture(), f: gl.createFramebuffer(), g: gl.createFramebuffer() }; gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, z.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, LADO + 8, LADO + 8); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, z.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, z.t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); const U = this.prog.u; gl.useProgram(this.prog.p); ['a1', 'a2', 'b1', 'b2', 'za', 'zb', 'c1', 'zc', 'mt', 'lej'].forEach((n, k) => gl.uniform1i(U[n], k)); gl.useProgram(this.fin.p); gl.uniform1i(this.fin.u.a, 0); gl.uniform1i(this.fin.u.b, 1);
  }
  /** Donde se pinta: con los bordes suavizados (cuatro muestras por punto), y de ahi a una imagen lisa. */
  cajas(w, h) {
    const gl = this.gl; if (this.caja?.w === w && this.caja.h === h) return; if (this.caja) { const c = this.caja; for (const f of [c.f, ...c.g]) gl.deleteFramebuffer(f); for (const r of [c.c, c.z]) gl.deleteRenderbuffer(r); for (const t of c.t) gl.deleteTexture(t); }
    const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), [c, z] = [gl.RGBA8, gl.DEPTH_COMPONENT24].map((q) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, q, w, h); return r; }), f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.caja = { w, h, f, g: [], c, z, t: [] };
  }
  /** La imagen lisa numero n (la segunda solo hace falta mientras cambia la luz). */
  lisa(n) {
    const { gl, caja: K } = this; if (K.g[n]) return K.g[n]; const g = K.g[n] = gl.createFramebuffer(), t = K.t[n] = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, K.w, K.h);
    for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x); gl.bindFramebuffer(gl.FRAMEBUFFER, g); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return g;
  }
  /** Otra foto que ya este lista, cerca pero en otro sitio que las dos que se usan: ve lo que ellas no. */
  tercera(a, b, l) {
    const C = this.d.camaras, [u, w] = this.pos, lejos = (e, x, y) => Math.hypot(C[e].u - x, C[e].v - y); let m = null, k = 5;
    for (const [e, s] of this.sombras) { if (s.n !== 6 || e === a || e === b || !(this.chica(e, l) || this.buenas.has(`${e} ${l}`))) continue; const x = lejos(e, u, w) + (lejos(e, C[a].u, C[a].v) < .5 ? 2 : 0) + (b && lejos(e, C[b].u, C[b].v) < .5 ? 2 : 0) - (e === this.tres[l] ? .25 : 0); if (x < k) { k = x; m = e; } }
    return this.tres[l] = m;
  }
  /** Trozos de la malla que entran en la vista, de cerca a lejos (asi casi nada se pinta dos veces). */
  trozos(H, cab, cx, cy) {
    const { c, n } = this.malla, G = 1024 * 3, [u, v] = this.pos, ch = Math.cos(H), sh = Math.sin(H), cb = Math.cos(cab), sb = Math.sin(cab), lx = Math.hypot(1, cx), ly = Math.hypot(1, cy), L = [];
    for (let g = 0; g * 4 < c.length; g++) { const X = c[g * 4] - u, Y = c[g * 4 + 1] - v, Z = c[g * 4 + 2] - this.alto, r = c[g * 4 + 3], a = X * sh + Y * ch, x = X * ch - Y * sh, y = a * cb + Z * sb, h = -a * sb + Z * cb; if (y > -r && Math.abs(x) - y * cx < r * lx && Math.abs(h) - y * cy < r * ly) L.push([Math.hypot(X, Y, Z) - r * .5, g]); }
    return L.sort((a, b) => a[0] - b[0]).map(([, g]) => [g * G, Math.min(n, (g + 1) * G)]);
  }
  /** Mientras cambia la luz se pinta la vista entera con cada una y se funden: asi no se mezclan nunca el dia y la noche. */
  dibujar(A, B, f, cx, cy) {
    this.preparar(); const { gl, v } = this, { width: W, height: H } = v.lienzo, e = [1, .8, .64][this.nivel]; this.cajas(Math.round(W * e), Math.round(H * e)); const L = A === B || f <= 0 ? [A] : f >= 1 ? [B] : [A, B]; L.forEach((l, n) => this.capa(l, this.lisa(n), cx, cy));
    const K = this.caja, U = this.fin.u; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(this.fin.p); gl.uniform1f(U.f, L.length > 1 ? f : 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, K.t[L.length - 1]); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, K.t[0]); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** El piso con una luz: con la foto en la que se esta, con la que viene y con una tercera para lo que no ven ellas. */
  capa(l, g, cx, cy) {
    const { gl, v, d, malla: G, caja: K } = this, { w, h } = K, U = this.prog.u, C = d.camaras, H = v.rumbo + C[this.id].rumbo * Math.PI / 180, o = this.otra, D = (id) => this.metros(id)[this.libreCerca(...this.pos)], x = v.tex[l], y = o && o.p > 0 && this.sombras.get(o.id)?.n === 6 ? o.tex[l] : null, a = this.id, b = o?.id, sale = (e) => !C[e].vidrio, T = this.tonos[l], N = this.filas ??= {}, F = N[this.piso] ??= Object.keys(C);
    const pa = 1 / (D(a) + .3) ** 1.5, pb = y ? o.p / (D(b) + .3) ** 1.5 * (sale(a) && !sale(b) ? .1 : 1) : 0;      // desde fuera, lo que se vio a traves del cristal lleva reflejos: vale menos
    gl.bindFramebuffer(gl.FRAMEBUFFER, K.f); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(this.prog.p); gl.bindVertexArray(G.va);
    const ti = this.tintes[l]?.b ?? null; if (G.tinte !== ti) { if (ti) { const q = gl.getParameter(gl.ARRAY_BUFFER_BINDING); gl.bindBuffer(gl.ARRAY_BUFFER, ti); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 4, 0); gl.bindBuffer(gl.ARRAY_BUFFER, q); } else gl.disableVertexAttribArray(1); G.tinte = ti; } if (!ti) gl.vertexAttrib3f(1, ...[[.6, .56, .52], [.5, .42, .36], [.2, .17, .14]][l]);
    gl.uniform2f(U.campo, cx, cy); gl.uniform2f(U.tam, w, h); gl.uniform2f(U.giro, H, v.cabeceo); gl.uniform3f(U.ojo, this.pos[0], this.pos[1], this.alto); gl.uniform2f(U.peso, pa, pb); gl.uniform1f(U.k, pb ** 1.5 / (pa ** 1.5 + pb ** 1.5)); gl.uniform1f(U.nf, F.length); gl.uniform1f(U.hayt, T?.t ? 1 : 0); gl.uniform3f(U.centro, ...G.centro);
    const ata = (z, tipo, t) => { gl.activeTexture(gl.TEXTURE0 + z); gl.bindTexture(tipo, t); }, nada = x.de || x.t, pon = (n, e, t1, t2, m) => { const c = C[e], k = 'abc'.indexOf(n), z = [0, 2, 6][k]; ata(z, gl.TEXTURE_2D, t1); if (k < 2) { ata(z + 1, gl.TEXTURE_2D, t2); gl.uniform1f(U['f' + n], m); } ata([4, 5, 7][k], gl.TEXTURE_CUBE_MAP, this.sombras.get(e).t); gl.uniform1f(U['r' + n], c.rumbo * Math.PI / 180); gl.uniform1f(U['n' + n], F.indexOf(e)); gl.uniform3f(U['s' + n], c.u, c.v, c.z); };
    pon('a', a, x.de || x.t, x.t, x.de ? x.m : 0); if (y) pon('b', b, y.de || y.t, y.t, y.de ? y.m : 0); else pon('b', a, nada, nada, 0); ata(8, gl.TEXTURE_2D, T?.t ?? nada); ata(9, gl.TEXTURE_2D, T?.l ?? nada);
    const c3 = this.tercera(a, b, l), t3 = c3 && (this.buenas.get(`${c3} ${l}`)?.t ?? this.chica(c3, l)); gl.uniform1f(U.hayc, t3 ? 1 : 0); pon('c', t3 ? c3 : a, t3 || nada); gl.uniform1f(U.hayl, 0); gl.uniform1f(U.ver, 1);
    for (const [q, z] of this.trozos(H, v.cabeceo, cx, cy)) gl.drawElements(gl.TRIANGLES, z - q, gl.UNSIGNED_INT, q * 4); if (T?.l) { gl.uniform1f(U.hayl, 1); gl.uniform1f(U.ver, sale(a) ? 1 : 1 - limita(D(a) / .7, 0, 1)); if (y && !sale(b)) gl.uniform2f(U.peso, pa, 0); }      // lo lejano, visto a traves de un cristal, lleva reflejos: al echar a andar se pasa al paisaje limpio
    gl.drawElements(gl.TRIANGLES, G.todo - G.n, gl.UNSIGNED_INT, G.n * 4); gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST);
    for (const z of [4, 5, 7]) ata(z, gl.TEXTURE_CUBE_MAP, null); gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, K.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, g); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  perdido() { this.prog = this.caja = this.gl = this.crudo = this.malla = null; this.tintes = [null, null, null]; this.tonos = [null, null, null]; this.otra = null; this.sombras.clear(); this.buenas.clear(); this.chicas.clear(); if (this.d) this.traerMalla(); }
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
