// La vuelta en el telefono: lo mismo que giro.js, gastando lo minimo. Las fotos llegan descodificadas de un obrero y suben a la grafica a trozos;
// se pinta con las dos mas cercanas (dos pasadas, sin sumas con decimales) y, parada o acercandose, con una sola foto plana.
import { ESTADOS, url } from './medios.js?v=0d555e25';
import { Giro, ejes, vuelta, limita, rad } from './giro.js?v=0d555e25';

const VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D fondo;                    // distancia (rojo y verde), borde (azul) y hacia donde queda lo de detras (alfa)
uniform ivec2 malla; uniform float cerca;
uniform vec3 pos, f, d, u, POS, F, D, U; uniform vec4 lente, LENTE, marco, rec;
out vec2 t, atras; out float corte, lejos, fuera;
void main() {
  ivec2 n = ivec2(gl_VertexID % malla.x, gl_VertexID / malla.x);
  vec4 c = texelFetch(fondo, n, 0) * 255.;
  float inv = (c.r * 256. + c.g) / 65280. / cerca, an = (c.a / 127.5 - 1.) * 3.14159265;
  atras = vec2(cos(an), sin(an)) * 2.4 / vec2(malla); corte = c.b / 255.;
  vec2 a = (vec2(n) + .5) / vec2(malla), e = a;
  if (n.x == 0) e.x = -.25; if (n.x == malla.x - 1) e.x = 1.25; if (n.y == 0) { e.y = -.6; a.y = 0.; } if (n.y == malla.y - 1) { e.y = 1.2; a.y = 1.; }
  t = vec2(e.x, a.y); fuera = max(max(-e.y, e.y - 1.), max(-e.x, e.x - 1.)); e = rec.xy + e * rec.zw;
  vec3 q = f + d * ((e.x - .5 + lente.y) / lente.x) + u * (((.5 - e.y) / 1.7777778 + lente.z) / lente.x) + (pos - POS) * inv;
  float w = max(dot(q, F), .02);
  vec2 s = vec2(.5 + LENTE.x * dot(q, D) / w - LENTE.y, .5 - (LENTE.x * dot(q, U) / w - LENTE.z) * 1.7777778);
  lejos = inv / w * LENTE.w;
  gl_Position = vec4((marco.xy + s * marco.zw) * w, (.98 - 1.96 * clamp(inv / w * cerca * .5, 0., 1.)) * w, w);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 t, atras; in float corte, lejos, fuera; out vec4 o;
uniform sampler2D fa, fb, otra;             // otra: la segunda foto, ya puesta en su sitio (en alfa, lo que vale cada punto)
uniform vec4 rec, sitio; uniform vec2 lienzo; uniform float luz, peso, punto;
void main() {
  vec2 dx = dFdx(t) * rec.zw, dy = dFdy(t) * rec.zw;
  float area = abs(dx.x * dy.y - dx.y * dy.x) / (punto * punto * 1.7777778), tuerce = abs(dx.y) + abs(dy.x), roto = smoothstep(.2, .6, corte) * max(max(smoothstep(.85, .6, area), smoothstep(1.35, 1.9, area)), smoothstep(.12, .3, tuerce / punto));
  vec2 p = t + atras * roto;
  vec3 c = texture(fa, p).rgb; if (luz > 0.) c = mix(c, texture(fb, p).rgb, luz);
  float z = clamp(lejos, .3, 2.6) * (1. - roto) * (1. - smoothstep(0., .012, fuera));
  if (peso < 0.) { o = vec4(c, z / 2.6); return; }
  vec2 s = gl_FragCoord.xy / lienzo; vec4 b = texture(otra, s);
  float y = b.a * 2.6, ka = peso * max(z * z * z * z, .0001), kb = (1. - peso) * max(y * y * y * y, .0001), v = 1. - (s.y - sitio.y) / sitio.w;
  o = vec4((c * ka + b.rgb * kb) / (ka + kb), 1.) * step(0., v) * step(v, 1.);
}`;
const PLANO_V = `#version 300 es
in vec2 a; out vec2 t; void main() { t = a; gl_Position = vec4(a * 2. - 1., 0., 1.); }`;
const PLANO_F = `#version 300 es
precision highp float;
in vec2 t; out vec4 o;
uniform sampler2D fa, fb; uniform vec4 rec, sitio; uniform float luz, alfa, pluma;
void main() {
  vec2 p = (t - sitio.xy) / sitio.zw; p.y = 1. - p.y; vec2 q = (p - rec.xy) / rec.zw;
  vec3 c = texture(fa, q).rgb; if (luz > 0.) c = mix(c, texture(fb, q).rgb, luz);
  o = vec4(c, 1.) * alfa * (pluma > 0. ? smoothstep(0., pluma, p.y) * smoothstep(1., 1. - pluma * .3, p.y) : step(0., p.y) * step(p.y, 1.));
}`;

class Pintor {
  constructor(lienzo, amplio) {
    const g = this.g = lienzo.getContext('webgl2', { alpha: true, antialias: false, depth: true, stencil: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!g) throw new Error('sin webgl2');
    this.lienzo = lienzo; this.amplio = amplio; this.libres = new Map(); this.w = this.h = 0;
    const hace = (v, f) => {
      const p = g.createProgram(); g.bindAttribLocation(p, 0, 'a');
      for (const [tipo, txt] of [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]]) { const s = g.createShader(tipo); g.shaderSource(s, txt); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s)); g.attachShader(p, s); }
      g.linkProgram(p); const o = {};
      return { p, l: new Proxy(o, { get: (_, k) => (k in o ? o[k] : (o[k] = g.getUniformLocation(p, k))) }) };
    };
    this.uno = hace(VERT, FRAG); this.dos = hace(PLANO_V, PLANO_F);
    this.va = g.createVertexArray(); g.bindVertexArray(this.va); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer());
    this.vb = g.createVertexArray(); g.bindVertexArray(this.vb); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.useProgram(this.uno.p); g.uniform1i(this.uno.l.fondo, 0); g.uniform1i(this.uno.l.fa, 1); g.uniform1i(this.uno.l.fb, 2); g.uniform1i(this.uno.l.otra, 3);
    g.useProgram(this.dos.p); g.uniform1i(this.dos.l.fa, 1); g.uniform1i(this.dos.l.fb, 2);
    g.depthFunc(g.LEQUAL); this.fb = g.createFramebuffer(); this.tx = g.createTexture(); this.rb = g.createRenderbuffer();
  }
  teje(X, Y) {
    if (this.X === X && this.Y === Y) return;
    const { g } = this, ix = new Uint32Array((X - 1) * (Y - 1) * 6); let i = 0; this.X = X; this.Y = Y;
    for (let y = 0; y < Y - 1; y++) for (let x = 0; x < X - 1; x++) { const a = y * X + x, b = a + X; ix[i++] = a; ix[i++] = b; ix[i++] = a + 1; ix[i++] = a + 1; ix[i++] = b; ix[i++] = b + 1; }
    this.cuantos = i; g.bindVertexArray(this.va); g.bufferData(g.ELEMENT_ARRAY_BUFFER, ix, g.STATIC_DRAW); g.useProgram(this.uno.p); g.uniform2i(this.uno.l.malla, X, Y);
  }
  /** Una textura de ese tamano: de las que ya no se usan, o nueva. No se crean y se tiran, que es lo que atasca. */
  pide(w, h, lisa) {
    const { g } = this, n = `${w}x${h}`, L = this.libres.get(n); if (L?.length) return L.pop();
    const t = g.createTexture(), f = lisa ? g.LINEAR : g.NEAREST; t.n = n; t.bytes = w * h * 4;
    g.activeTexture(g.TEXTURE4); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA8, w, h);
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, f], [g.TEXTURE_MAG_FILTER, f], [g.TEXTURE_WRAP_S, lisa ? g.MIRRORED_REPEAT : g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
    return t;
  }
  deja(t) { if (!t) return; const L = this.libres.get(t.n) ?? []; if (L.length < 4) { L.push(t); this.libres.set(t.n, L); } else this.g.deleteTexture(t); }
  trozo(t, d, w, y, n) { const { g } = this; g.activeTexture(g.TEXTURE4); g.bindTexture(g.TEXTURE_2D, t); g.texSubImage2D(g.TEXTURE_2D, 0, 0, y, w, n, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(d, y * w * 4, n * w * 4)); }

  medidas(W, H, dpr) {
    const c = this.lienzo, w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return [w, h];
  }
  camara(c, mayus, extra) {
    const { g } = this, { l } = this.uno, [f, d, u] = ejes(c), n = mayus ? ['POS', 'F', 'D', 'U', 'LENTE'] : ['pos', 'f', 'd', 'u', 'lente'], m = this.amplio;
    g.uniform3f(l[n[0]], c.x, c.y, c.z); g.uniform3fv(l[n[1]], f); g.uniform3fv(l[n[2]], d); g.uniform3fv(l[n[3]], u); g.uniform4f(l[n[4]], c.focal / 36 / m, c.dx / m, c.dy / m, extra);
  }
  pon(n, t) { const { g } = this; g.activeTexture(g.TEXTURE0 + n); g.bindTexture(g.TEXTURE_2D, t); }

  /** Una foto plana (la camara esta justo donde se hizo). Encima, fundiendo, la grande si la hay. */
  plano(fotos, luz, marco, W, H, dpr, rec, fina) {
    const { g } = this, { l } = this.dos; this.medidas(W, H, dpr);
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, this.lienzo.width, this.lienzo.height); g.disable(g.DEPTH_TEST); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
    g.useProgram(this.dos.p); g.bindVertexArray(this.vb); g.uniform4fv(l.rec, rec); g.uniform4f(l.sitio, marco.x / W, 1 - (marco.y + marco.h) / H, marco.w / W, marco.h / H);
    if (!fina || fina.cuanto < 1) { this.pon(1, fotos[0]); this.pon(2, fotos[1] ?? fotos[0]); g.uniform1f(l.luz, fotos[1] ? luz : 0); g.uniform1f(l.alfa, 1); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); }
    if (fina) { g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); this.pon(1, fina.t); this.pon(2, fina.t); g.uniform1f(l.luz, 0); g.uniform1f(l.alfa, fina.cuanto); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); g.disable(g.BLEND); }
  }

  /** Entre fotos: la segunda se pone en su sitio en un lienzo aparte y la primera la mira al pintarse. a, b: { cam, fondo, fotos, luz }; peso, lo que manda la primera. */
  malla(a, b, peso, cam, marco, W, H, dpr, rec, lejos, cerca) {
    const { g } = this, { l } = this.uno, [w, h] = this.medidas(W, H, dpr);
    if (this.w !== w || this.h !== h) {
      this.w = w; this.h = h; g.activeTexture(g.TEXTURE4); g.bindTexture(g.TEXTURE_2D, this.tx); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
      for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.NEAREST], [g.TEXTURE_MAG_FILTER, g.NEAREST], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
      g.bindRenderbuffer(g.RENDERBUFFER, this.rb); g.renderbufferStorage(g.RENDERBUFFER, g.DEPTH_COMPONENT24, w, h);
      g.bindFramebuffer(g.FRAMEBUFFER, this.fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, this.tx, 0); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, this.rb);
    }
    g.useProgram(this.uno.p); g.bindVertexArray(this.va); g.enable(g.DEPTH_TEST); g.disable(g.BLEND); g.viewport(0, 0, w, h); g.clearColor(0, 0, 0, 0);
    this.camara(cam, true, lejos); g.uniform1f(l.cerca, cerca); g.uniform4fv(l.rec, rec); g.uniform1f(l.punto, 1 / (marco.w * dpr)); g.uniform2f(l.lienzo, w, h);
    g.uniform4f(l.marco, marco.x / W * 2 - 1, 1 - marco.y / H * 2, marco.w / W * 2, -marco.h / H * 2); g.uniform4f(l.sitio, marco.x / W, 1 - (marco.y + marco.h) / H, marco.w / W, marco.h / H);
    this.pon(3, null);
    for (const v of b ? [b, a] : [a]) {
      g.bindFramebuffer(g.FRAMEBUFFER, v === a ? null : this.fb); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
      this.camara(v.cam, false, 0); this.pon(0, v.fondo); this.pon(1, v.fotos[0]); this.pon(2, v.fotos[1] ?? v.fotos[0]); if (v === a) this.pon(3, b ? this.tx : v.fotos[0]);
      g.uniform1f(l.luz, v.fotos[1] ? v.luz : 0); g.uniform1f(l.peso, v === a ? (b ? peso : 1) : -1);
      g.drawElements(g.TRIANGLES, this.cuantos, g.UNSIGNED_INT, 0);
      if (v !== a) g.invalidateFramebuffer(g.FRAMEBUFFER, [g.DEPTH_ATTACHMENT]);
    }
  }
}

const MB = 1048576;                      // puntos de lienzo por punto de pantalla al moverse; parada, siempre todos
export class GiroMovil extends Giro {
  get NIVEL() { return this.NIVEL_ ?? [2, 1.66, 1.33]; }
  static sirve() { return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof DecompressionStream !== 'undefined' && typeof createImageBitmap !== 'undefined'; }

  empezar() {
    this.pintor = new Pintor(this.lienzo, this.geo.amplio); this.pintor.teje(...this.malla());
    Object.assign(this, { V: new Map(), subidas: [], finas: [], cola: [], vuelo: new Set(), esperan: new Map(), fluido: this.NIVEL[this.nivel ??= 0], dato: this.dato ?? { ms: 0, n: 0, perdidas: -1, sube: 0 } }); this.dato.perdidas++;
    if (this.dato.perdidas) this.tope_ = Math.max(12, Math.round(this.tope * .6));      // si la grafica se quedo sin sitio, con menos fotos
    if (!this.obreros) {
      const u = new URL('./obrero.js' + new URL(import.meta.url).search, import.meta.url); this.pedidos = new Map(); this.vale = 0;
      this.obreros = [0, 1].map(() => { const o = new Worker(u); o.onmessage = ({ data }) => { this.pedidos.get(data.id)?.(data); this.pedidos.delete(data.id); }; return o; });
    }
  }
  get tope() { return this.tope_ ?? (this.pie ? 28 : 22); }
  pon_(q) { const id = ++this.vale; return new Promise((f) => { this.pedidos.set(id, f); this.obreros[id % 2].postMessage({ ...q, id, ancho: this.malla()[0], cerca: this.geo.d.cerca }); }); }
  fondoDe(j, r) { return `${this.pie ? 'pz' : 'fz'}_${String(r).padStart(2, '0')}_${String(j).padStart(3, '0')}.bin`; }
  dePie() { return !!this.geo.d.rec && innerWidth / innerHeight < .62 && url(`pz_${String(this.base * this.filas).padStart(2, '0')}_000.bin`) !== null; }
  mudar() { const p = this.dePie(); if (p === this.pie || !this.hay) return; this.pie = p; if (this.pintor) { this.suelta_(); this.pintor.teje(...this.malla()); } this.pensar(); }
  suelta_() { for (const v of this.V.values()) { this.pintor.deja(v.fondo); v.fotos.forEach((f) => this.pintor.deja(f?.t)); } this.finas.forEach((f) => this.pintor.deja(f.t)); this.V.clear(); this.subidas = []; this.finas = []; this.vuelo.clear(); this.tanda = (this.tanda ?? 0) + 1; }

  // ---------------------------------------------------------------- traer
  tengo(j, r, e) { return !!this.V.get(`${r}_${j}`)?.fotos[e]; }
  lista() {
    const e0 = Math.round(this.t), e = [...new Set([e0, Math.floor(this.t), Math.ceil(this.t)])], L = [], q = this.quiere = new Set(), { sub, m, filas } = this, alto = (this.geo.alturas - 1) * filas;
    const pon = (j, r, x = e0) => {
      j = vuelta(j, m); if (r < 0 || r > alto) return; const n = `${r}_${j}_${x}`; if (q.has(n)) return;
      if (!this.tengo(j, r, x) && !(url(this.fotoDe(j, r, x)) && url(this.fondoDe(j, r)))) return;
      q.add(n); if (!this.tengo(j, r, x) && !this.vuelo.has(n)) L.push([j, r, x]);
    };
    const de = this.paso * sub, a = Math.floor(de), J = Math.round(this.paso) * sub, y = this.alto * filas, r0 = Math.floor(y), R = this.k * filas, corre = this.sola || this.mano || this.anima || this.rapido > 1, s = Math.sign(this.vel || 0) || 1, v = this.sube || 1;
    const salta = this.rapido > 22 ? 4 : this.rapido > 9 ? 2 : 1;
    if (Math.abs(y - R) > .01) {
      for (const x of e) { pon(J, r0, x); pon(J, r0 + 1, x); } pon(J, R); pon(J, R + filas); pon(J, R - filas);
      for (let d = 1; d <= filas; d++) pon(J, v > 0 ? r0 + 1 + d : r0 - d);
    } else {
      const g = Math.floor(de / salta) * salta; for (const x of e) { pon(g, R, x); if (g !== de) pon(g + salta, R, x); }
      const h = s > 0 ? g + salta : g; for (let d = 1; d <= (corre ? 6 : 3); d++) { pon(h + d * s * salta, R); if (d < 3) pon(h - (d + 1) * s * salta, R); }
      if (salta < 4) { pon(a, R); pon(a + 1, R); }
    }
    for (let i = 0; i < m; i += sub * 6) pon(J + i, R);
    if (!this.sola) { pon(J, R + filas); pon(J, R - filas); if (!corre) for (let d = 1; d < filas; d++) { pon(J, R + d); pon(J, R - d); } }
    return L;
  }
  pensar() { if (!this.hay || !this.usado || !this.pintor) return; this.cola = this.lista(); this.bombea(); }
  bombea() {
    while (this.vuelo.size < 4 && this.cola.length) { const [j, r, e] = this.cola.shift(); if (!this.tengo(j, r, e) && !this.vuelo.has(`${r}_${j}_${e}`)) this.trae(j, r, e); }
    if (!this.vuelo.size) this.afinar();
  }
  async trae(j, r, e) {
    const n = `${r}_${j}_${e}`, tanda = this.tanda, abs = (x) => { const u = url(x); return u && new URL(u, document.baseURI).href; }, foto = abs(this.fotoDe(j, r, e)), fondo = this.V.get(`${r}_${j}`)?.fondo ? null : abs(this.fondoDe(j, r));
    if (!foto) return; this.vuelo.add(n);
    const d = await this.pon_({ foto, fondo }); if (tanda !== this.tanda) return;
    if (d.falla) { console.warn(d.falla); setTimeout(() => { this.vuelo.delete(n); this.llego(n); }, 1500); return; }
    this.dato.ms += (d.ms - this.dato.ms) * .1; this.dato.n++;
    this.subidas.push({ n, j, r, e, foto: d.foto, fondo: d.fondo, y: 0 }); this.pedir(); this.bombea();
  }
  llego(n) { this.esperan.get(n)?.forEach((f) => f()); this.esperan.delete(n); }
  /** Promesa de que esa foto ya se puede pintar. */
  vista(j, r, e) {
    if (!this.pintor || this.tengo(j, r, e) || !url(this.fotoDe(j, r, e))) return Promise.resolve();
    const n = `${r}_${j}_${e}`; if (!this.vuelo.has(n)) this.trae(j, r, e);
    return new Promise((f) => { this.esperan.set(n, [...(this.esperan.get(n) ?? []), f]); });
  }
  /** Sube a la grafica unos pocos megas por cuadro, para que no se note. */
  subir(bytes) {
    const p = this.pintor;
    while (bytes > 0 && this.subidas.length) {
      const s = this.subidas[0], { w, h, datos } = s.foto;
      if (!s.y && !s.fina && !this.quiere.has(s.n) && !this.esperan.has(s.n)) { this.subidas.shift(); this.vuelo.delete(s.n); continue; }      // ya no hace falta
      s.t ??= p.pide(w, h, true); const n = Math.min(h - s.y, Math.max(32, Math.floor(bytes / w / 4)));
      p.trozo(s.t, datos, w, s.y, n); s.y += n; bytes -= n * w * 4; if (s.y < h) break;
      this.subidas.shift(); const ya = performance.now();
      if (s.fina) { this.finas.push({ ...s.fina, t: s.t, nace: ya }); if (this.finas.length > 2) p.deja(this.finas.shift().t); continue; }
      const c = `${s.r}_${s.j}`, v = this.V.get(c) ?? { j: s.j, r: s.r, fondo: null, fotos: [], nace: ya };
      if (s.fondo && !v.fondo) { v.fondo = p.pide(s.fondo.w, s.fondo.h, false); p.trozo(v.fondo, s.fondo.datos, s.fondo.w, 0, s.fondo.h); }
      if (v.fotos[s.e]) p.deja(s.t); else v.fotos[s.e] = { t: s.t, uso: ya }; this.V.set(c, v); this.vuelo.delete(s.n); this.llego(s.n); this.bombea();
    }
    let T = null; const cuantas = () => { T = []; for (const v of this.V.values()) v.fotos.forEach((f, e) => f && T.push([v, e, f])); return T.length - this.tope; };
    let sobra = cuantas();
    if (sobra > 0) for (const [v, e, f] of T.filter(([v, e]) => !this.quiere.has(`${v.r}_${v.j}_${e}`)).sort((a, b) => a[2].uso - b[2].uso)) { if (sobra-- <= 0) break; p.deja(f.t); v.fotos[e] = undefined; if (!v.fotos.some(Boolean)) { p.deja(v.fondo); this.V.delete(`${v.r}_${v.j}`); } }
    return this.subidas.length > 0;
  }
  afinar() {
    clearTimeout(this.fino);
    this.fino = setTimeout(async () => {
      if (this.anima || this.mano || this.t % 1 || !this.pintor) return;
      const j = this.i * this.sub, r = this.k * this.filas, e = this.t, u = url(this.finaDe(this.i, this.k, e)), es = (f) => f.j === j && f.r === r && f.e === e;
      if (!u || this.finas.some(es) || (this.finaPide && es(this.finaPide))) return;
      const q = this.finaPide = { j, r, e }, tanda = this.tanda, d = await this.pon_({ foto: new URL(u, document.baseURI).href }); if (this.finaPide === q) this.finaPide = null;
      if (tanda === this.tanda && !d.falla && this.pintor && j === this.i * this.sub && r === this.k * this.filas) { this.subidas.push({ fina: q, foto: d.foto, y: 0 }); this.pedir(); }
    }, 160);
  }

  // ---------------------------------------------------------------- pintar
  pedir() {
    if (this.cuadro) return;
    this.cuadro = requestAnimationFrame((t) => {
      this.cuadro = 0; if (!this.pintor) return; const t0 = performance.now(), anda = this.anima || this.mano;
      if (anda) this.vigila(); const queda = this.subir((anda ? 1.6 : 3.2) * MB * (this.ritmo > 22 ? .6 : 1)), t1 = performance.now(); this.pintar(); if (queda) this.pedir();
      this.dato.sube += (t1 - t0 - this.dato.sube) * .1; this.dato.pinta = (this.dato.pinta ?? 0) + (performance.now() - t1 - (this.dato.pinta ?? 0)) * .1;
    });
  }
  /** Ritmo de la pantalla mientras algo se mueve, se dibuje o no: el dedo quieto no es lentitud. Solo baja la resolucion si la mitad de los cuadros llegan tarde, y la recupera cuando deja de hacer falta. */
  vigila() {
    if (this.late) return; let a = 0, L = [];
    const f = (t) => {
      if (!this.pintor || !(this.anima || this.mano || this.sola)) { this.late = 0; return; }
      this.late = requestAnimationFrame(f); const d = t - a; a = t; if (d > 250 || document.hidden) { L = []; return; }
      L.push(d); if (L.length < 45) return; const m = [...L].sort((x, y) => x - y)[22]; L = []; this.ritmo = m;
      if (this.prueba) { const { de, era } = this.prueba; this.prueba = null; if (m > era * .85) { this.nivel = de; this.fijo = true; } }      // bajar no ha servido (ahorro de bateria, por ejemplo): se deja como estaba
      else if (!this.fijo && m > 23 && this.nivel < this.NIVEL.length - 1) { this.prueba = { de: this.nivel, era: m }; this.nivel = this.NIVEL.length - 1; this.bien = 0; this.bajas = (this.bajas ?? 0) + 1; }
      else if (m < 18.5 && this.nivel && this.bajas < 3 && (this.bien = (this.bien ?? 0) + 1) >= 4) { this.nivel--; this.bien = 0; }
      this.fluido = this.NIVEL[this.nivel];
    };
    this.late = requestAnimationFrame(f);
  }
  camaraDe(j, r) { if (r % this.filas) return this.geo.camara(j / this.sub, r / this.filas); const [x, y, z, rumbo, cab, focal, dx, dy] = this.geo.d.camaras[r / this.filas][j]; return { x, y, z, rumbo, cab, focal, dx, dy }; }

  pintar() {
    if (!this.pintor || !this.marco || !this.usado) return;
    const ya = performance.now(), e0 = Math.floor(this.t), { sub, m, filas } = this, x0 = this.paso * sub, y0 = this.alto * filas, cosa = Math.cos(this.geo.cam.cab * rad), C = [];
    let a = e0, b = Math.min(2, a + 1), f = this.t - a;
    const hay = (x) => { for (const v of this.V.values()) if (v.fotos[x]) return true; return false; };
    if (!hay(a) && !(f > .001 && hay(b))) { const o = [0, 1, 2].filter(hay).sort((x, y) => Math.abs(x - this.t) - Math.abs(y - this.t))[0]; if (o !== undefined) { a = b = o; f = 0; } }      // aun no ha llegado esa luz: se sigue con la que hay, sin soltar la vista
    for (const v of this.V.values()) {
      const A = v.fotos[a], B = f > .001 ? v.fotos[b] : null; if (!A && !B) continue;
      const u = (vuelta(v.j - x0 + m / 2, m) - m / 2) / sub * cosa, w = (v.r - y0) / filas * 1.4; C.push({ v, u, w, d: Math.hypot(u, w), A, B });
    }
    if (!C.length) { this.lienzo.classList.remove('puesto'); return; }
    C.sort((x, y) => x.d - y.d);
    const A = C[0], usa = (c) => { for (const q of [c.A, c.B]) if (q) q.uso = ya; return [(c.A ?? c.B).t, c.A ? c.B?.t : undefined]; }, rec = this.pie ? [this.geo.d.rec[0], 0, this.geo.d.rec[2], 1] : [0, 0, 1, 1], P = this.pintor, D = devicePixelRatio || 1;
    let viva = false;
    if (A.d < .004) {
      const g = f < .001 ? this.finas.find((q) => q.j === A.v.j && q.r === A.v.r && q.e === a) : null, cuanto = g ? Math.min(1, (ya - g.nace) / 200) : 0; viva = !!g && cuanto < 1;
      P.plano(usa(A), f, this.marco, this.W, this.H, Math.min(D, this.mano || this.anima ? 2 : 3), rec, g && { t: g.t, cuanto });
    } else {
      const B = C.find((c, i) => i && c.v.fondo && c.u * A.u + c.w * A.w < 0 && c.d < A.d * 6 + 1) ?? C[1], k = (c) => (Math.min(1, (ya - c.v.nace) / 160 + .02) / (c.d + .003)) ** 1.6, pa = k(A), pb = B ? k(B) : 0, peso = pa / (pa + pb), cam = this.geo.cam;
      viva = ya - A.v.nace < 170 || (B && ya - B.v.nace < 170);
      const hace = (c) => ({ cam: this.camaraDe(c.v.j, c.v.r), fondo: c.v.fondo, fotos: usa(c), luz: f });
      P.malla(hace(A), B && peso < .985 ? hace(B) : null, peso, cam, this.marco, this.W, this.H, Math.min(D, this.fluido), rec, Math.hypot(cam.x - this.geo.d.centro[0], cam.y - this.geo.d.centro[1], cam.z - 16), this.geo.d.cerca ?? 8);
    }
    this.lienzo.classList.add('puesto');
    if (viva) this.pedir();
  }
}
