// La torre y el barrio en 3D de verdad, ligeros: la luz va ya pintada encima (montaje en movil3d/) y se cargan una sola vez.
// Al moverse no se trae ni se descodifica nada: solo se dibuja. Parada, la foto grande entra fundiendo encima.
import { ESTADOS, url } from './medios.js?v=6b8b9bf4';
import { ejes, limita, vuelta } from './giro.js?v=6b8b9bf4';
import { GiroMovil } from './movil.js?v=6b8b9bf4';

const MB = 1048576, R = 1.7777778, CAB = '#version 300 es\nprecision highp float;\n';
const AIRE = { dia: [.72, .80, .90, 1 / 24000], atardecer: [.93, .72, .56, 1 / 9500], noche: [.10, .11, .15, 1 / 14000] };      // color del aire y cuanto tapa por metro
const NITIDA = 1.35;      // puntos de foto por punto de pantalla: con menos (muy de cerca) la maqueta se ve mejor que la foto
const SOMBRA = { dia: [.50, .56, .64], atardecer: [.50, .56, .60], noche: [1.7, 1.65, 1.3] }, AZUL = { dia: [.02, .035, .06], atardecer: [.02, .035, .075], noche: [.05, .035, .045] };                                          // lo que queda del color de un arbol cuando no le da el sol

const V_MALLA = CAB + `
layout(location=0) in vec3 p; layout(location=1) in vec2 uv; layout(location=2) in vec3 col; layout(location=3) in vec4 donde;
uniform mat4 M; uniform float esc; uniform vec3 ojo; uniform vec4 aire; out vec2 t; out vec3 c; out float n;
void main() { float s = sin(donde.w), k = cos(donde.w); vec3 q = p * esc; q = vec3(q.x * k - q.y * s, q.x * s + q.y * k, q.z) + donde.xyz; gl_Position = M * vec4(q, 1.); t = uv; c = col; n = 1. - exp(-distance(q, ojo) * aire.a); }`;
const F_MALLA = CAB + `
in vec2 t; in vec3 c; in float n; uniform sampler2D foto; uniform float k; uniform vec4 aire; out vec4 o;
void main() { vec3 x = c; if (k > 0.) x = mix(c, texture(foto, t).rgb, k); o = vec4(mix(x, aire.rgb, n), 1.); }`;
const V_SUELO = CAB + `
layout(location=0) in vec3 p; uniform mat4 M; uniform float baja; out vec3 w; void main() { w = p; gl_Position = M * vec4(p.xy, p.z - baja, 1.); }`;
const F_SUELO = CAB + `
in vec3 w; uniform sampler2D pie, cerca, medio, lejos; uniform vec4 aire, lado; uniform vec3 ojo; out vec4 o;
void main() {
  float m = max(abs(w.x), abs(w.y)); vec2 f = vec2(1., -1.);
  vec3 p = texture(pie, .5 + w.xy * f / lado.x).rgb, a = texture(cerca, .5 + w.xy * f / lado.y).rgb, b = texture(medio, .5 + w.xy * f / lado.z).rgb, c = texture(lejos, .5 + w.xy * f / lado.w).rgb;
  c = mix(b, c, smoothstep(.46, .497, m / lado.z)); c = mix(a, c, smoothstep(.46, .497, m / lado.y)); c = mix(p, c, smoothstep(.45, .495, m / lado.x));
  o = vec4(mix(c, aire.rgb, 1. - exp(-distance(w, ojo) * aire.a)), 1.);
}`;
const V_CIELO = CAB + `
uniform vec3 F, D, U; uniform vec4 lente, marco; out vec3 d;
void main() { vec2 a = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.), s = (a - marco.xy) / marco.zw; d = F + D * ((s.x - .5 + lente.y) / lente.x) + U * (((.5 - s.y) / ${R} + lente.z) / lente.x); gl_Position = vec4(a, 1., 1.); }`;
const CIELO = `
uniform sampler2D cielo, linea; uniform vec4 bandas;
vec3 mira(vec3 d) { d = normalize(d); float x = .5 + atan(d.x, d.y) / 6.2831853, e = asin(clamp(d.z, -1., 1.)) * 57.29578; vec3 c = textureLod(cielo, vec2(x, (bandas.x - e) / (bandas.x - bandas.y)), 0.).rgb; float k = smoothstep(bandas.w, bandas.w + .5, e) * smoothstep(bandas.z, bandas.z - 1.5, e); return k > 0. ? mix(c, textureLod(linea, vec2(x, (bandas.z - e) / (bandas.z - bandas.w)), 0.).rgb, k) : c; }`;
const F_CIELO = CAB + 'in vec3 d; out vec4 o;' + CIELO + 'void main() { o = vec4(mira(d), 1.); }';
const V_VIDRIO = CAB + `
layout(location=0) in vec3 p; uniform mat4 M; uniform float esc; out vec3 q; void main() { q = p * esc; gl_Position = M * vec4(q, 1.); }`;
const F_VIDRIO = CAB + `
in vec3 q; out vec4 o; uniform vec3 ojo;` + CIELO + `
void main() { vec3 v = normalize(q - ojo), n = normalize(cross(dFdx(q), dFdy(q))); float c = abs(dot(v, n)), f = .05 + .7 * pow(1. - c, 5.); vec3 r = reflect(v, n); r.z = abs(r.z); o = vec4(mira(r) * f, f + .04); }`;
const V_ARBOL = CAB + `
layout(location=0) in vec4 pie; layout(location=1) in vec2 que;                 // x, y, z del pie y tamano; clase y sol que le da
uniform mat4 M; uniform vec3 ojo, hoja; uniform vec4 tipo[24], aire; uniform vec2 calle; uniform float grandes; out vec2 a, b, e, g; out vec3 k; out float n;
void main() {
  int i = int(que.x + .5); vec4 T = tipo[i]; float s = pie.w, l = length(ojo.xy - pie.xy); vec3 cen = pie.xyz + vec3(0., 0., T.x * .5 * s);
  if (T.w > 100.) s *= 1. - calle.y * smoothstep(17., 14., abs(length(pie.xy) - calle.x));                          // a pie de calle, los que quedan delante se apartan
  s *= smoothstep(5., 11., l); vec3 d = normalize(ojo - cen), x = normalize(vec3(-d.y, d.x, 0.)), y = cross(d, x);
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1); cen.z = pie.z + T.x * .5 * s; gl_Position = M * vec4(cen + (x * (q.x - .5) + y * (q.y - .5)) * T.z * s, 1.);
  if (s < .05) gl_Position = vec4(2., 2., 2., 1.);
  float an = atan(d.y, d.x) / .78539816, el = asin(clamp(d.z, 0., 1.)) * 57.29578, h = el < 25. ? clamp((el - 5.) / 20., 0., 1.) : 1. + clamp((el - 25.) / 25., 0., 1.);
  an = mod(an + 8., 8.); float a0 = floor(an), h0 = min(floor(h), 1.); k = vec3(smoothstep(.25, .75, an - a0), smoothstep(.2, .8, h - h0), que.y); vec2 u = vec2(q.x, 1. - q.y) * .97 + .015;
  float P = T.w, col = floor(hoja.x / P), base = P > 100. ? float(i) * 24. : (float(i) - grandes) * 24., y0 = P > 100. ? 0. : hoja.z;
  vec4 c = base + vec4(h0 * 8. + a0, h0 * 8. + mod(a0 + 1., 8.), h0 * 8. + 8. + a0, h0 * 8. + 8. + mod(a0 + 1., 8.)), f = floor(c / col), w = c - f * col;
  a = (vec2(w.x, f.x) + u) * P; b = (vec2(w.y, f.y) + u) * P; e = (vec2(w.z, f.z) + u) * P; g = (vec2(w.w, f.w) + u) * P; a.y += y0; b.y += y0; e.y += y0; g.y += y0; a /= hoja.xy; b /= hoja.xy; e /= hoja.xy; g /= hoja.xy;
  n = 1. - exp(-l * aire.a);
}`;
const F_ARBOL = CAB + `
in vec2 a, b, e, g; in vec3 k; in float n; uniform sampler2D foto; uniform vec3 sombra, azul; uniform vec4 aire; out vec4 o;
void main() {
  vec4 c = mix(mix(texture(foto, a), texture(foto, b), k.x), mix(texture(foto, e), texture(foto, g), k.x), k.y); float t = c.a; if (t < .06) discard;
  o = vec4(mix(c.rgb / t * mix(sombra, vec3(1.), k.z) + azul * (1. - k.z), aire.rgb, n), clamp((t - .42) / max(fwidth(t), .12) + .5, 0., 1.)); if (o.a < .02) discard;
}`;
const V_TAPA = CAB + `
in vec2 a; uniform vec2 parte; out vec2 t; void main() { t = a * parte; gl_Position = vec4(a * 2. - 1., 0., 1.); }`;
const F_TAPA = CAB + 'in vec2 t; uniform sampler2D foto; uniform float alfa; out vec4 o; void main() { o = vec4(texture(foto, t).rgb, 1.) * alfa; }';

/** Dibuja la maqueta con una camara. Todo lo que llega se sube a la grafica a trozos (sube), sin parar el dibujo. */
class Motor {
  constructor(pintor, trae) {
    const g = this.g = pintor.g; Object.assign(this, { pintor, trae, cola: [], T: {}, B: {}, k: { torre: 0, edif: 0, ciudad: 0 }, lista: false, luz: null, w: 0, h: 0, alfa: 0 });
    const hace = (v, f) => {
      const p = g.createProgram(); g.bindAttribLocation(p, 0, 'a');
      for (const [tipo, txt] of [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]]) { const s = g.createShader(tipo); g.shaderSource(s, txt); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s)); g.attachShader(p, s); }
      g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p)); const o = {};
      return { p, l: new Proxy(o, { get: (_, k) => (k in o ? o[k] : (o[k] = g.getUniformLocation(p, k))) }) };
    };
    this.p = { malla: hace(V_MALLA, F_MALLA), suelo: hace(V_SUELO, F_SUELO), cielo: hace(V_CIELO, F_CIELO), vidrio: hace(V_VIDRIO, F_VIDRIO), arbol: hace(V_ARBOL, F_ARBOL), tapa: hace(V_TAPA, F_TAPA) };
    this.nada = g.createVertexArray(); this.aniso = g.getExtension('EXT_texture_filter_anisotropic'); this.msaa = Math.min(4, g.getParameter(g.MAX_SAMPLES));
    this.fm = g.createFramebuffer(); this.rc = g.createRenderbuffer(); this.rz = g.createRenderbuffer(); this.sale = [0, 1].map(() => ({ f: g.createFramebuffer(), t: g.createTexture(), w: 0, h: 0 }));
  }
  // ---------------------------------------------------------------- subir
  /** Hace `f` cuando toque; `n`, los bytes que mueve. */
  luego(n, f) { return new Promise((ok) => { this.cola.push([n, () => ok(f())]); this.avisa?.(); }); }
  sube(bytes) { while (bytes > 0 && this.cola.length) { const [n, f] = this.cola.shift(); f(); bytes -= n; } return this.cola.length > 0; }
  async bufer(d, tipo = this.g.ARRAY_BUFFER) {
    const { g } = this, b = g.createBuffer(), v = new Uint8Array(d.buffer ?? d); await this.luego(1, () => { g.bindVertexArray(null); g.bindBuffer(tipo, b); g.bufferData(tipo, v.length, g.STATIC_DRAW); });
    const L = []; for (let i = 0; i < v.length; i += MB) L.push(this.luego(Math.min(MB, v.length - i), () => { g.bindVertexArray(null); g.bindBuffer(tipo, b); g.bufferSubData(tipo, i, v.subarray(i, i + MB)); })); await Promise.all(L);
    return b;
  }
  crea(w, h, { niveles = 1, repite = false, lineal = true } = {}) {
    const { g } = this, t = g.createTexture(); t.medida = [w, h, niveles]; g.activeTexture(g.TEXTURE4); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, niveles, g.RGBA8, w, h);
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, niveles > 1 ? g.LINEAR_MIPMAP_LINEAR : lineal ? g.LINEAR : g.NEAREST], [g.TEXTURE_MAG_FILTER, lineal ? g.LINEAR : g.NEAREST], [g.TEXTURE_WRAP_S, repite ? g.REPEAT : g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
    return t;
  }
  async rellena(t, { w, h, datos }, x = 0, y = 0) { const { g } = this, n = Math.max(16, Math.floor(MB / w / 4)), L = []; for (let i = 0; i < h; i += n) { const m = Math.min(n, h - i); L.push(this.luego(m * w * 4, () => { g.activeTexture(g.TEXTURE4); g.bindTexture(g.TEXTURE_2D, t); g.texSubImage2D(g.TEXTURE_2D, 0, x, y + i, w, m, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(datos, i * w * 4, m * w * 4)); })); } await Promise.all(L); }
  niveles(t) { const { g } = this; return this.luego(4 * MB, () => { g.activeTexture(g.TEXTURE4); g.bindTexture(g.TEXTURE_2D, t); g.generateMipmap(g.TEXTURE_2D); }); }
  async textura(n, o = {}) {
    const f = await this.trae({ foto: n, alfa: o.alfa }), t = this.crea(f.foto.w, f.foto.h, o); if (o.aniso && this.aniso) this.g.texParameterf(this.g.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, o.aniso);
    await this.rellena(t, f.foto); if (o.niveles > 1) await this.niveles(t); return t;
  }
  datos(n, tira) { return this.trae({ datos: n, tira }).then((d) => d.datos); }

  // ---------------------------------------------------------------- traer
  async carga(J, luz, alListo) {
    const { g, B } = this; this.J = J; let mas = 0; for (const n of ['torre', 'edif', 'ciudad', 'baranda']) mas = Math.max(mas, J[n]?.n ?? 0);
    const cuadros = () => { const q = mas / 4, ix = new Uint32Array(q * 6); for (let i = 0, a = 0; i < ix.length; a += 4) { ix[i++] = a; ix[i++] = a + 1; ix[i++] = a + 2; ix[i++] = a; ix[i++] = a + 2; ix[i++] = a + 3; } return this.bufer(ix, g.ELEMENT_ARRAY_BUFFER).then((b) => { B.ix = b; }); };
    const malla = (n, uv) => J[n] && this.datos(`m3_${n}.bin`, uv ? 'xyz_uv' : 'xyz_').then((d) => this.bufer(d)).then((b) => { B[n] = b; });
    await Promise.all([cuadros(), malla('torre', 1), malla('edif', 1), malla('ciudad', 1), malla('baranda'), this.relieve(), this.arboles(), this.coches(), this.ilumina(luz)]);
    await this.luego(1, () => { this.une(); this.luz = luz; this.antes?.(); }); this.lista = true; alListo?.(); await this.detalle(luz);
  }
  async relieve() {
    const { g, J } = this, z = new Int16Array(await this.datos('m3_terreno.bin')), S = this.S = []; let o = 0;
    for (const [q, { l, p, n }] of J.terreno.entries()) {
      const hueco = q === 1 ? 96 : q === 2 ? 420 : 0, v = new Float32Array(n * n * 3), ix = [];
      for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++) { v[i++] = k * p - l; v[i++] = j * p - l; v[i++] = z[o++] / 100; }
      for (let j = 0; j < n - 1; j++) for (let k = 0; k < n - 1; k++) { const x = k * p - l, y = j * p - l; if (hueco && x >= -hueco && x + p <= hueco && y >= -hueco && y + p <= hueco) continue; const a = j * n + k; ix.push(a, a + 1, a + n + 1, a, a + n + 1, a + n); }
      const s = { n: ix.length, baja: [0, .15, .6][q] }; S.push(s); [s.v, s.ix] = await Promise.all([this.bufer(v), this.bufer(new Uint32Array(ix), g.ELEMENT_ARRAY_BUFFER)]);
    }
  }
  async arboles() { const d = await this.datos('m3_plantas.bin'), f = new Float32Array(d), n = this.J.plantas.n, k = f.length / n, c = this.arb = new Float32Array(n * 6); for (let i = 0; i < n; i++) { for (let j = 0; j < 4; j++) c[i * 6 + j] = f[i * k + j]; c[i * 6 + 4] = f[i * k + 4]; } this.solDe = f; this.paso = k; this.B.arbol = await this.bufer(c); this.nArbol = n; }
  async coches() {
    const d = await this.datos('m3_coches.bin'), { J } = this; let o = 0; this.C = [];
    for (const [n, m] of J.coches) { const p = new Int16Array(d, o, n * 3), v = new Int16Array(n * 4); o += n * 6; for (let i = 0; i < n; i++) { v[i * 4] = p[i * 3]; v[i * 4 + 1] = p[i * 3 + 1]; v[i * 4 + 2] = p[i * 3 + 2]; } const s = d.slice(o, o + m * 16); o += m * 16; const c = { n, m }; this.C.push(c); [c.v, c.d] = await Promise.all([this.bufer(v), this.bufer(s)]); }
  }
  /** Lo que cambia con la luz y hace falta para ver algo: colores por esquina, suelo, cielo y arboles. */
  async ilumina(e) {
    const { J } = this, N = {}, col = (n) => J[n] && url(`m3_${n}_c_${e}.bin`) && this.datos(`m3_${n}_c_${e}.bin`, 'rgb').then((d) => this.bufer(d)).then((b) => { N['c_' + n] = b; }), tex = (n, o) => url(`m3_${n}_${e}.webp`) && this.textura(`m3_${n}_${e}.webp`, o).then((t) => { N[n] = t; });
    const coches = async () => { if (!J.coches) return; const d = new Uint8Array(await this.datos(`m3_coches_c_${e}.bin`)); let o = 0; N.cc = []; for (const [n] of J.coches) { const c = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { c[i * 4] = d[o++]; c[i * 4 + 1] = d[o++]; c[i * 4 + 2] = d[o++]; } N.cc.push(await this.bufer(c)); } };
    await Promise.all([col('torre'), col('edif'), col('ciudad'), coches(), tex('pie', { niveles: 8, aniso: 8 }), tex('cerca', { niveles: 8, aniso: 8 }), tex('medio', { niveles: 8, aniso: 8 }), tex('lejos', { niveles: 6, aniso: 4 }), tex('cielo', { repite: true }), tex('linea', { repite: true }), tex('arboles', { niveles: 4, alfa: true })]);
    this.N = N;
  }
  /** Lo nuevo en el sitio de lo viejo, de una vez. */
  une(e) {
    const { g, N, B, T } = this; this.N = null;
    for (const [n, x] of Object.entries(N)) { if (n === 'cc') { this.C.forEach((c, i) => { if (c.c) g.deleteBuffer(c.c); c.c = x[i]; }); continue; } if (n.startsWith('c_')) { if (B[n]) g.deleteBuffer(B[n]); B[n] = x; } else { if (T[n]) g.deleteTexture(T[n]); T[n] = x; } }
    const va = (L, ix) => { const a = g.createVertexArray(); g.bindVertexArray(a); for (const [i, b, n, tipo, norma, paso, o, div] of L) { g.bindBuffer(g.ARRAY_BUFFER, b); g.enableVertexAttribArray(i); g.vertexAttribPointer(i, n, tipo, norma, paso, o); if (div) g.vertexAttribDivisor(i, 1); } if (ix) g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ix); g.bindVertexArray(null); return a; }, { SHORT, FLOAT, UNSIGNED_SHORT, UNSIGNED_BYTE } = g;
    this.A ??= {}; const A = this.A, pon = (n, a) => { if (A[n]) g.deleteVertexArray(A[n]); A[n] = a; };
    for (const n of ['torre', 'edif', 'ciudad']) if (B[n]) pon(n, va([[0, B[n], 3, SHORT, false, 12, 0], [1, B[n], 2, UNSIGNED_SHORT, true, 12, 8], [2, B['c_' + n], 3, UNSIGNED_BYTE, true, 4, 0]], B.ix));
    if (B.baranda) pon('baranda', va([[0, B.baranda, 3, SHORT, false, 8, 0]], B.ix));
    this.C?.forEach((c, i) => pon('coche' + i, va([[0, c.v, 3, SHORT, false, 8, 0], [2, c.c, 3, UNSIGNED_BYTE, true, 4, 0], [3, c.d, 4, FLOAT, false, 16, 0, 1]])));
    this.S.forEach((s, i) => pon('suelo' + i, va([[0, s.v, 3, FLOAT, false, 12, 0]], s.ix))); pon('arbol', va([[0, B.arbol, 4, FLOAT, false, 24, 0, 1], [1, B.arbol, 2, FLOAT, false, 24, 16, 1]]));
  }
  /** Las laminas grandes de la torre y de los edificios: entran sobre los colores, sin salto. */
  async detalle(e) {
    const vale = () => this.luz === e && (!this.quiere || this.quiere === e), { T } = this;
    const una = async (n, lado, partes) => {
      if (!url(`m3_${partes[0][0]}_${e}.webp`)) return; T[n] ??= this.crea(lado, lado, { niveles: 2 });
      for (const [f, x, y] of partes) { const d = await this.trae({ foto: `m3_${f}_${e}.webp` }); if (!vale()) return; await this.rellena(T[n], d.foto, x, y); if (!vale()) return; }
      await this.niveles(T[n]); if (vale()) { this.k[n] = .001; this.avisa?.(); }
    };
    await una('torre', 4096, [['torre0', 0, 0], ['torre1', 2048, 0], ['torre2', 0, 2048], ['torre3', 2048, 2048]]); await una('edif', 2048, [['edif', 0, 0]]); await una('ciudad', 1024, [['ciudad', 0, 0]]);
  }
  sol(e) { const c = e === 'dia' ? 6 : 5, { arb, solDe: f, paso: k, g } = this; for (let i = 0; i < this.nArbol; i++) arb[i * 6 + 5] = e === 'noche' ? limita((Math.hypot(f[i * k], f[i * k + 1]) - 70) / 60, 0, 1) : f[i * k + c]; /* de noche, a los de cerca les llega la luz de la calle */  g.bindBuffer(g.ARRAY_BUFFER, this.B.arbol); g.bufferSubData(g.ARRAY_BUFFER, 0, arb); this.solPuesto = e; }
  /** Una sola luz pidiendose; si se cambia de idea, manda la ultima. */
  async cambia(e) {
    this.quiere = e; if (this.cambiando) return; this.cambiando = true;
    try {
      while (this.quiere && this.quiere !== this.luz) {
        const q = this.quiere; await this.ilumina(q); if (this.quiere !== q) { this.tira(); continue; }
        await this.luego(1, () => { this.congela(); this.k.torre = this.k.edif = this.k.ciudad = 0; this.une(); this.luz = q; }); await this.detalle(q);
      }
    } finally { this.cambiando = false; this.quiere = null; this.limpia?.(); }
  }
  tira() { const { g, N } = this; if (!N) return; this.N = null; for (const [n, x] of Object.entries(N)) for (const y of [x].flat()) if (n.startsWith('c')&& n !== 'cerca' && n !== 'cielo') g.deleteBuffer(y); else g.deleteTexture(y); }

  // ---------------------------------------------------------------- dibujar
  lienzos(w, h) {
    h = Math.ceil(h / 128) * 128; if (this.w === w && this.h === h) return; const { g } = this; this.w = w; this.h = h;
    g.bindRenderbuffer(g.RENDERBUFFER, this.rc); g.renderbufferStorageMultisample(g.RENDERBUFFER, this.msaa, g.RGBA8, w, h); g.bindRenderbuffer(g.RENDERBUFFER, this.rz); g.renderbufferStorageMultisample(g.RENDERBUFFER, this.msaa, g.DEPTH_COMPONENT24, w, h);
    g.bindFramebuffer(g.FRAMEBUFFER, this.fm); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.RENDERBUFFER, this.rc); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, this.rz);
    for (const s of this.sale) { g.deleteTexture(s.t); s.t = this.crea(w, h); g.bindFramebuffer(g.FRAMEBUFFER, s.f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, s.t, 0); s.w = s.h = 0; } this.alfa = 0;
  }
  /** El ultimo cuadro se queda encima y se va borrando: asi no se ve el cambio. */
  congela() { if (!this.sale[0].w) return; this.sale.reverse(); this.alfa = 1; this.desde = performance.now(); }

  /** c: camara; marco: donde cae la imagen en la pantalla (de W por H); w, h: puntos con que se dibuja; nivel: la altura (0, a pie de calle). */
  dibuja(c, marco, W, H, w, h, amplio, nivel, centro) {
    const { g, p, A, T, J, k } = this, [F, D, U] = ejes(c), L = [c.focal / 36 / amplio, c.dx / amplio, c.dy / amplio], m = [marco.x / W * 2 - 1, 1 - marco.y / H * 2, marco.w / W * 2, -marco.h / H * 2], aire = AIRE[this.luz], ya = performance.now();
    if (this.solPuesto !== this.luz) this.sol(this.luz);
    const n0 = .8, f0 = 9000, X = [0, 1, 2].map((i) => F[i] * (m[0] + m[2] * (.5 - L[1])) + m[2] * L[0] * D[i]), Y = [0, 1, 2].map((i) => F[i] * (m[1] + m[3] * (.5 + L[2] * R)) - m[3] * L[0] * R * U[i]), a = (f0 + n0) / (f0 - n0), b = -2 * f0 * n0 / (f0 - n0), o = [c.x, c.y, c.z], q = (v) => -(v[0] * o[0] + v[1] * o[1] + v[2] * o[2]);
    const M = new Float32Array([X[0], Y[0], F[0] * a, F[0], X[1], Y[1], F[1] * a, F[1], X[2], Y[2], F[2] * a, F[2], q(X), q(Y), q(F) * a + b, q(F)]);
    for (const n of ['torre', 'edif', 'ciudad']) if (k[n] > 0 && k[n] < 1) k[n] = Math.min(1, k[n] + .06);
    const pon = (i, t) => { g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); }, usa = (x) => { g.useProgram(x.p); g.uniformMatrix4fv(x.l.M, false, M); g.uniform3fv(x.l.ojo, o); g.uniform4fv(x.l.aire, aire); return x.l; }, cielo = (l) => { g.uniform1i(l.cielo, 0); g.uniform1i(l.linea, 1); g.uniform4fv(l.bandas, [...J.cielo, ...(T.linea ? J.linea : [-90, -91])]); pon(0, T.cielo); pon(1, T.linea ?? T.cielo); };
    g.bindFramebuffer(g.FRAMEBUFFER, this.fm); g.viewport(0, 0, w, h); g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL); g.depthMask(true); g.disable(g.BLEND); g.disable(g.CULL_FACE); g.enable(g.SCISSOR_TEST); g.scissor(0, 0, w, h); g.clearColor(aire[0], aire[1], aire[2], 1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    let l = usa(p.malla); g.uniform1i(l.foto, 0); g.vertexAttrib4f(3, 0, 0, 0, 0);
    for (const n of ['torre', 'edif', 'ciudad']) if (A[n]) { g.bindVertexArray(A[n]); g.uniform1f(l.esc, J[n].esc); g.uniform1f(l.k, k[n] || 0); pon(0, T[n] ?? T.cielo); g.drawElements(g.TRIANGLES, J[n].n * 1.5, g.UNSIGNED_INT, 0); }
    g.uniform1f(l.k, 0); g.uniform1f(l.esc, .001); this.C?.forEach((x, i) => { g.bindVertexArray(A['coche' + i]); g.drawArraysInstanced(g.TRIANGLES, 0, x.n, x.m); });
    l = usa(p.suelo); g.uniform1i(l.cerca, 0); g.uniform1i(l.medio, 1); g.uniform1i(l.lejos, 2); g.uniform1i(l.pie, 3); g.uniform4fv(l.lado, J.suelo); pon(0, T.cerca); pon(1, T.medio); pon(2, T.lejos); pon(3, T.pie); this.S.forEach((s, i) => { g.bindVertexArray(A['suelo' + i]); g.uniform1f(l.baja, s.baja); g.drawElements(g.TRIANGLES, s.n, g.UNSIGNED_INT, 0); });
    l = usa(p.cielo); cielo(l); g.uniform3fv(l.F, F); g.uniform3fv(l.D, D); g.uniform3fv(l.U, U); g.uniform4f(l.lente, L[0], L[1], L[2], 0); g.uniform4fv(l.marco, m); g.bindVertexArray(this.nada); g.drawArrays(g.TRIANGLES, 0, 3);
    if (A.arbol && T.arboles) { l = usa(p.arbol); g.enable(g.SAMPLE_ALPHA_TO_COVERAGE); g.uniform1i(l.foto, 0); pon(0, T.arboles); const P = J.plantas; g.uniform4fv(l.tipo, this.tipos ??= new Float32Array(P.info.flatMap((x, i) => [...x, P.px[i]]))); g.uniform1f(l.grandes, P.px.filter((x) => x > 100).length); g.uniform3fv(l.hoja, P.hoja); g.uniform3fv(l.sombra, SOMBRA[this.luz]); g.uniform3fv(l.azul, AZUL[this.luz]); g.uniform2f(l.calle, 50, limita(1 - nivel, 0, 1) > 0 ? limita((1 - nivel) * 2.5, 0, 1) : 0); g.bindVertexArray(A.arbol); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.nArbol); g.disable(g.SAMPLE_ALPHA_TO_COVERAGE); }
    if (A.baranda) { l = usa(p.vidrio); cielo(l); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.depthMask(false); g.uniform1f(l.esc, J.baranda.esc); g.bindVertexArray(A.baranda); g.drawElements(g.TRIANGLES, J.baranda.n * 1.5, g.UNSIGNED_INT, 0); g.disable(g.BLEND); g.depthMask(true); }
    g.invalidateFramebuffer(g.FRAMEBUFFER, [g.DEPTH_ATTACHMENT]);
    const s = this.sale[0]; g.bindFramebuffer(g.READ_FRAMEBUFFER, this.fm); g.bindFramebuffer(g.DRAW_FRAMEBUFFER, s.f); g.disable(g.SCISSOR_TEST); g.blitFramebuffer(0, 0, w, h, 0, 0, w, h, g.COLOR_BUFFER_BIT, g.NEAREST); g.invalidateFramebuffer(g.READ_FRAMEBUFFER, [g.COLOR_ATTACHMENT0]); s.w = w; s.h = h; g.bindVertexArray(null);
    return ['torre', 'edif', 'ciudad'].some((n) => k[n] > 0 && k[n] < 1);
  }
  /** Lo dibujado, al lienzo de la pantalla. */
  saca(ancho, alto) {
    const { g, p, pintor } = this, l = p.tapa.l; g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, ancho, alto); g.disable(g.DEPTH_TEST); g.useProgram(p.tapa.p); g.bindVertexArray(pintor.vb); g.uniform1i(l.foto, 0); g.activeTexture(g.TEXTURE0);
    const una = (s, x) => { g.bindTexture(g.TEXTURE_2D, s.t); g.uniform2f(l.parte, s.w / this.w, s.h / this.h); g.uniform1f(l.alfa, x); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); };
    g.disable(g.BLEND); una(this.sale[0], 1); if (this.alfa > 0) { this.alfa = Math.max(0, 1 - (performance.now() - this.desde) / 380); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); if (this.sale[1].w) una(this.sale[1], this.alfa); g.disable(g.BLEND); }
    return this.alfa > 0;
  }
}

export class Giro3D extends GiroMovil {
  empezar() {
    super.empezar(); this.soltadas = false; this.posadas = []; this.fa = 0; this.fp = null; this.m3 = null; if (!url('m3.json') || this.caidas > 1) return;      // si el movil la ha tirado dos veces por memoria, se queda con las fotos
    try { this.m3 = new Motor(this.pintor, (q) => this.pideM3(q)); this.m3.avisa = () => this.pedir(); this.m3.antes = () => this.calibra(); this.m3.limpia = () => this.obreros.forEach((o) => o.postMessage({ limpia: 1 })); } catch (e) { console.warn('sin maqueta 3D:', e.message); return; }
    if (this.usado) this.arranca3D();
  }
  async pideM3(q) {
    const abs = (n) => new URL(url(n), document.baseURI).href, p = { ...q, foto: q.foto && abs(q.foto), datos: q.datos && abs(q.datos) };
    for (let i = 0; ; i++) {      // con mala cobertura un fichero suelto puede fallar: se vuelve a pedir
      const d = await this.pon_({ ...p }); if (!d.falla) { if (!this.m3?.lista) this.alAvanzar?.(Math.min(1, (this.hechos = (this.hechos ?? 0) + 1) / 18)); this.pedir(); return d; }
      if (i > 3) throw new Error(d.falla); await new Promise((r) => setTimeout(r, 700 * 2 ** i));
    }
  }
  async arranca3D() {
    const m = this.m3; if (!m || m.va) return; m.va = true;
    try { const J = await (await fetch(url('m3.json'))).json(); this.J3 = J; const e = this.luz3(); if (!e) { m.va = false; return; } const t = performance.now(); const n = m.carga(J, e, () => { this.estreno = performance.now(); this.eraMarco = { ...this.marco }; this.repasa(); this.alEstar3D?.(); const f = this.alListo; this.alListo = null; f?.(); }); await n; this.dato.carga3 = Math.round(performance.now() - t); m.limpia(); this.repasa(); }
    catch (e) { console.warn('maqueta 3D:', e.message); if (this.m3 === m && !m.lista) this.m3 = null; this.alEstar3D?.(); }
  }
  /** La luz a la que se va, si la maqueta la tiene. */
  /** Puntos de dibujo por punto de pantalla, como mucho (en pantallas grandes, menos: no se gana nada). */
  get nitido() { return Math.min(2.5, Math.max(1, devicePixelRatio || 1), Math.sqrt(3.4e6 / (this.W * this.H))); }
  fino3() { const S = [this.W * this.nitido, this.H * this.nitido].map(Math.round); this.m3.lienzos(...S); return S; }
  /** Antes de ensenar la maqueta se mide cuanto tarda este aparato en dibujarla, y se elige la nitidez con la que va sobrado. */
  calibra() {
    const N = this.nitido; this.NIVEL_ = [1, .8, .66, .53].map((x) => x * N); this.fluido = this.NIVEL_[this.nivel]; if (!this.marco) return; const m = this.m3, { g } = m, S = this.fino3(), uno = new Uint8Array(4), L = [];
    const mide = (x) => { const w = Math.round(S[0] * x / N), h = Math.round(S[1] * x / N), t = performance.now(); m.dibuja(this.geo.camara(3, 1.5), this.marco, this.W, this.H, w, h, this.geo.amplio, 1.5); g.bindFramebuffer(g.FRAMEBUFFER, m.sale[0].f); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, uno); return performance.now() - t; };
    let n = 0;
    if (this.mano || this.anima) n = 1;
    else { for (let i = 0; i < 4; i++) mide(N); for (; n < 3; n++) { const v = [0, 0, 0].map(() => mide(this.NIVEL_[n])).sort((a, b) => a - b)[1]; if (n && v > L[n - 1] * .85) { n--; break; } L.push(+v.toFixed(1)); if (v < 9.5) break; } }
    this.sueltaFotos(); this.nivel = n; this.fluido = this.NIVEL_[n]; this.fijo = false; this.prueba = null; this.bajas = 0; this.dato.mide = L; m.sale[0].w = m.sale[0].h = 0;
  }
  /** Se cumple cuando la maqueta esta lista (o no va a estarlo). */
  espera3D() { return !this.m3 || this.m3.lista ? Promise.resolve() : new Promise((r) => { this.alEstar3D = r; }); }
  luz3() { const e = ESTADOS[Math.round(this.t)]; return this.J3?.luces.includes(e) ? e : null; }
  get en3D() { return !!this.m3?.lista && !!this.luz3(); }
  sueltaFotos() { if (this.soltadas) return; this.soltadas = true; if (this.V.size || this.finas.length) { this.suelta_(); this.finas = []; } for (const L of this.pintor.libres.values()) L.forEach((t) => this.pintor.g.deleteTexture(t)); this.pintor.libres.clear(); }

  /** La vuelta que da sola al entrar espera a la maqueta; si antes se toca, no se hace. */
  sola_(segundos, vueltas = Infinity) { if (vueltas !== Infinity && this.m3?.va && !this.m3.lista) { this.alListo = () => super.sola_(segundos, vueltas); return; } super.sola_(segundos, vueltas); }
  parar() { this.alListo = null; super.parar(); }
  usar() { super.usar(); this.arranca3D(); }
  poner(...a) { super.poner(...a); if (this.m3 && !this.m3.va) this.arranca3D(); }
  pensar() { if (!this.en3D) { this.soltadas = false; return super.pensar(); } this.repasa(); }
  lista() { return this.m3?.va && !this.m3.lista && !this.mano && !this.anima && !this.sola ? super.lista().slice(0, 2) : super.lista(); }      // mientras llega la maqueta, las fotos justas
  luz(t) {
    super.luz(t); if (!this.en3D) return; const e = ESTADOS[this.destino ?? Math.round(t)];      // la luz a la que se va, no las que se cruzan por el camino
    if (this.J3.luces.includes(e) && (this.m3.luz !== e || this.m3.quiere)) this.m3.cambia(e).catch((x) => { console.warn(x.message); setTimeout(() => this.luz(this.t), 5000); });
  }

  // ---------------------------------------------------------------- la foto de cuando esta parada
  nombrePosada(e) { const f = this.finaDe(this.i, this.k, e); return url(f) ? f : url(this.fotoDe(this.i * this.sub, this.k * this.filas, e)) ? this.fotoDe(this.i * this.sub, this.k * this.filas, e) : null; }
  quieta() { return !this.anima && !this.mano && !this.sola && Math.abs(this.paso - Math.round(this.paso)) < .002 && Math.abs(this.alto - Math.round(this.alto)) < .002; }
  repasa() { clearTimeout(this.fino); this.fino = setTimeout(() => { if (this.quieta() && this.en3D && 2160 / this.marco.h > NITIDA) for (const e of new Set([Math.round(this.t), Math.floor(this.t), Math.ceil(this.t)])) this.traePosada(e); }, 90); }
  afinar() { if (this.en3D) this.repasa(); else super.afinar(); }
  async traePosada(e) {
    const n = this.nombrePosada(e); if (!n || !this.pintor) return; const ya = this.posadas.find((p) => p.n === n); if (ya) { ya.uso = performance.now(); return ya.listo; }
    const m = this.m3, q = { n, e, uso: performance.now(), t: null }; this.posadas.push(q);
    q.listo = this.pideM3({ foto: n }).then(async (d) => {
      if (this.m3 !== m || !this.posadas.includes(q)) return; const t = this.pintor.pide(d.foto.w, d.foto.h, true); await m.rellena(t, d.foto); if (this.m3 !== m) return; q.t = t; q.nace = performance.now(); this.pedir();
      while (this.posadas.length > 2) { const v = [...this.posadas].filter((p) => p !== q && p !== this.fp && p.t).sort((a, b) => a.uso - b.uso)[0]; if (!v) break; this.pintor.deja(v.t); this.posadas.splice(this.posadas.indexOf(v), 1); }
    }).catch((x) => { console.warn(x.message); this.posadas = this.posadas.filter((p) => p !== q); });
    return q.listo;
  }
  vista(j, r, e) { if (!this.en3D) return super.vista(j, r, e); return j === this.i * this.sub && r === this.k * this.filas && this.quieta() ? this.traePosada(e) : Promise.resolve(); }
  subir(bytes) { const a = super.subir(bytes); return this.m3?.sube(this.m3.lista ? bytes : bytes * (document.body.classList.contains('cargando') ? 6 : 2)) || a; }
  camino(i, k = this.k) { if (!this.en3D) return super.camino(i, k); const c = super.camino(i, k); return { ...c, preparar: () => { this.usado = true; return Promise.resolve(); } }; }

  // ---------------------------------------------------------------- pintar
  pintar() {
    if (!this.en3D || !this.m3.T.cielo) return super.pintar();
    if (!this.pintor || !this.marco || !this.usado) return;
    const m = this.m3, P = this.pintor, { g } = P, ya = performance.now(), dt = Math.min(60, ya - (this.antes3 ?? ya)); this.antes3 = ya; let viva = false;
    if (this.estreno) {      // recien llegada la maqueta: si la torre esta quieta, se sigue con lo que hay a la vista hasta tener la foto, para que no se note el cambio
      const n = this.quieta() && this.nombrePosada(Math.round(this.t)), q = n && this.posadas.find((p) => p.n === n && p.t), M = this.marco, igual = this.eraMarco && ['x', 'y', 'w'].every((k) => Math.abs(M[k] - this.eraMarco[k]) < .5);
      if (n && !q && igual && ya - this.estreno < 4000) return; this.estreno = 0; if (q) { this.fp = q; this.fa = 1; }
    }
    const [W, H] = P.medidas(this.W, this.H, Math.min(devicePixelRatio || 1, 3)), S = this.fino3();
    // la foto: solo donde se hizo; al irse de ahi se borra enseguida
    const pq = Math.abs(this.paso - Math.round(this.paso)), aq = Math.abs(this.alto - Math.round(this.alto)), aqui = pq < .002 && aq < .002, e0 = Math.floor(this.t), f = this.t - e0, busca = (e) => { const n = this.nombrePosada(e); return this.posadas.find((p) => p.n === n && p.t && +p.t.n.split('x')[1] / this.marco.h > NITIDA); };
    if (aqui) { const a = busca(e0), b = f > .001 ? busca(e0 + 1) : null, q = f > .5 ? b ?? a : a ?? b; if (q && (f > .001 || e0 === Math.round(this.t))) { if (this.fp !== q && !(this.fa > 0 && this.fp && f > .001)) { if (this.fp && this.fa > 0) m.alfa = m.alfa; this.fp = q; this.fa = f > .001 ? this.fa : Math.min(this.fa, 0); } this.f2 = a && b && a !== b ? { a, b, f } : null; this.fa = Math.min(1, this.fa + dt / 280); viva = this.fa < 1; } else if (this.fa > 0) { this.fa = Math.max(0, this.fa - dt / 140); viva = true; } }
    else { this.fa = Math.max(0, Math.min(this.fa - dt / 130, 1 - Math.max(pq, aq) * 5)); this.f2 = null; if (!this.fa) this.fp = null; viva = this.fa > 0; }
    const tapa = this.fa >= 1 && this.fp && this.marco.y <= 0 && this.marco.y + this.marco.h >= this.H;
    if (tapa) for (const n in m.k) { if (m.k[n] > 0) m.k[n] = 1; }      // lo que llega mientras la foto tapa, ya entero para cuando se mueva
    if (!tapa) {
      const v3 = [this.paso, this.alto, this.marco.x, this.marco.y, this.marco.w, this.H].join();
      if (v3 !== this.v3) { this.v3 = v3; this.entera = false; clearTimeout(this.reposo); if (this.fluido < this.nitido - .01) this.reposo = setTimeout(() => { if (!(this.fp && this.fa > 0) && this.en3D) { this.entera = true; this.pedir(); } }, 220); }
      const q = this.entera ? 1 : Math.min(1, this.fluido / this.nitido), w = Math.round(S[0] * q), h = Math.round(S[1] * q);
      if (m.dibuja(this.geo.cam, this.marco, this.W, this.H, w, h, this.geo.amplio, this.alto, this.geo.d.centro)) viva = true; if (m.saca(W, H)) viva = true;
    }
    if (this.fp && this.fa > 0) {
      const { l } = P.dos, M = this.marco, A = this.f2; g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, W, H); g.disable(g.DEPTH_TEST); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.useProgram(P.dos.p); g.bindVertexArray(P.vb);
      g.uniform4fv(l.rec, this.pie ? [this.geo.d.rec[0], 0, this.geo.d.rec[2], 1] : [0, 0, 1, 1]); g.uniform4f(l.sitio, M.x / this.W, 1 - (M.y + M.h) / this.H, M.w / this.W, M.h / this.H); g.uniform1f(l.pluma, .07); P.pon(1, (A?.a ?? this.fp).t); P.pon(2, (A?.b ?? this.fp).t); g.uniform1f(l.luz, A ? A.f : 0); g.uniform1f(l.alfa, this.fa); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); g.uniform1f(l.pluma, 0); g.disable(g.BLEND);
    }
    this.lienzo.classList.add('puesto'); if (viva) this.pedir();
  }
}
