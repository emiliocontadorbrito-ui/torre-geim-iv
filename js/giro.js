// La torre desde cualquier sitio: pocas fotos y su profundidad. Entre foto y foto, la grafica recoloca cada punto donde
// lo veria la camara, asi que se gira, se sube y se acerca sin saltos. Tambien, la geometria para saber que planta y que vivienda se ve.
import { ESTADOS, url, imagen, bitmap } from './medios.js?v=81fe54f7';

export const limita = (x, a, b) => Math.min(b, Math.max(a, x));
export const vuelta = (x, n) => ((x % n) + n) % n;
const mezcla = (a, b, k) => a + (b - a) * k;
export const rad = Math.PI / 180;

/** Las camaras (montaje/orbital.py) y la proyeccion de plantas y viviendas. La imagen es `amplio` veces mas abierta que el encuadre de la web. */
export class Geometria {
  constructor(d) {
    Object.assign(this, { d, sub: d.sub ?? 1, filas: d.filas ?? 1, m: d.pasos, n: d.pasos / (d.sub ?? 1), base: d.base, alturas: d.camaras.length, amplio: d.amplio });
    this.c = Math.cos(d.giro * rad); this.s = Math.sin(d.giro * rad);
    this.polar = d.camaras.map((L) => L.map(([x, y, z, rumbo, cab, focal, dx, dy]) => { const a = x - d.centro[0], b = y - d.centro[1]; return [Math.hypot(a, b), Math.atan2(b, a), z, rumbo, cab, focal, dx, dy]; }));
    this.pon(0, d.base);
  }

  /** La camara en un paso y una altura cualesquiera (con decimales), entre las cuatro de alrededor. */
  camara(paso, alto) {
    const k0 = limita(Math.floor(alto), 0, this.alturas - 1), k1 = Math.min(k0 + 1, this.alturas - 1), fk = alto - k0;
    const x = paso * this.sub, i0 = Math.floor(x), fi = x - i0, a = vuelta(i0, this.m), b = vuelta(i0 + 1, this.m), P = this.polar, da = 2 * Math.PI / this.n;
    const m = (q) => mezcla(mezcla(P[k0][a][q], P[k0][b][q], fi), mezcla(P[k1][a][q], P[k1][b][q], fi), fk);
    const r = m(0), an = P[k0][0][1] + paso * da;
    return { x: this.d.centro[0] + r * Math.cos(an), y: this.d.centro[1] + r * Math.sin(an), z: m(2), rumbo: P[k0][0][3] - paso * 360 / this.n, cab: m(4), focal: m(5), dx: m(6), dy: m(7) };
  }

  pon(paso, alto) { this.cam = this.camara(paso, alto); this.ejes = ejes(this.cam); }

  xy([u, v]) { return [u * this.c - v * this.s + this.d.centro[0], u * this.s + v * this.c + this.d.centro[1]]; }

  /** Punto (u, v, z) del edificio al encuadre de la web: x, y de 0 a 1. */
  punto(uv, z) {
    const [x, y] = this.xy(uv), { cam: c } = this, [f, d, a] = this.ejes, q = [x - c.x, y - c.y, z - c.z], k = c.focal / 36, p = Math.max(.1, por(q, f));
    return [.5 + k * por(q, d) / p - c.dx, .5 - (k * por(q, a) / p - c.dy) * 16 / 9];       // la lente de giro.json es la del encuadre, sin `amplio`
  }

  /** Donde esta la camara, en ejes del edificio. */
  ojo() { const a = this.cam.x - this.d.centro[0], b = this.cam.y - this.d.centro[1]; return [a * this.c + b * this.s, -a * this.s + b * this.c]; }

  /** Las esquinas de las fachadas que se ven, de izquierda a derecha. */
  caras([U, V]) {
    const [u, v] = this.ojo(), a = Math.sign(u) * U, b = Math.sign(v) * V;
    const q = Math.abs(u) <= U ? [[-a, b], [a, b]] : Math.abs(v) <= V ? [[a, b], [a, -b]] : [[-a, b], [a, b], [a, -b]];
    return this.punto(q[0], 10)[0] < this.punto(q[q.length - 1], 10)[0] ? q : q.reverse();
  }

  franja(q, [z0, z1]) { return [...q.map((p) => this.punto(p, z1)), ...[...q].reverse().map((p) => this.punto(p, z0))]; }

  planta(n) {
    const p = this.d.plantas[n];
    return p && this.franja(this.caras(this.d.fachada[n === 1 ? 'muro' : 'banda']), p.banda);
  }

  contornos(n) { return this.d.contornos[n === 1 ? 'baja' : n === 8 ? 'alta' : n === 9 ? 'atico' : 'tipo'] ?? {}; }

  /** Los trozos de fachada de una vivienda que se ven desde aqui (terraza incluida). */
  vivienda(n, letra) {
    const k = this.contornos(n)[letra], p = this.d.plantas[n];
    if (!k || !p) return [];
    const [U, V] = this.d.fachada.muro, [ou, ov] = this.ojo(), cerca = (x, y) => Math.abs(Math.abs(x) - y) < .3, sal = [];
    for (const pol of [k.casa, ...(k.fuera ?? [])]) {
      for (let j = 0; j < pol.length; j++) {
        const a = pol[j], b = pol[(j + 1) % pol.length];
        const enU = cerca(a[0], U) && cerca(b[0], U) && Math.sign(a[0]) === Math.sign(b[0]), enV = cerca(a[1], V) && cerca(b[1], V) && Math.sign(a[1]) === Math.sign(b[1]);
        if (!(enU && ou * a[0] > U * U) && !(enV && ov * a[1] > V * V)) continue;
        const [bu, bv] = this.d.fachada.banda, saca = ([u, v]) => [cerca(u, U) ? Math.sign(u) * bu : u, cerca(v, V) ? Math.sign(v) * bv : v];
        sal.push(this.franja([saca(a), saca(b)], p.piso));
      }
    }
    return sal;
  }

  /** El paso desde el que mejor se ve una vivienda: el que mas fachada suya ensena, a media altura. */
  mejor(n, letra) {
    const antes = [this.cam, this.ejes]; let m = 0, a0 = -1;
    for (let i = 0; i < this.n; i++) {
      this.pon(i, this.base);
      const a = this.vivienda(n, letra).reduce((s, p) => s + area(p), 0) * (i % (this.n / 4) === 0 ? 1.08 : 1);   // a igualdad, la esquina, que es la vista cuidada
      if (a > a0) { a0 = a; m = i; }
    }
    [this.cam, this.ejes] = antes;
    return m;
  }

  /** Que fachadas se ven, de palabra. */
  rumbo() { return ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round(vuelta(this.cam.rumbo + 180, 360) / 45) % 8]; }
}

const por = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Hacia donde mira, su derecha y su arriba. */
export function ejes(c) {
  const r = c.rumbo * rad, p = c.cab * rad, sr = Math.sin(r), cr = Math.cos(r), sp = Math.sin(p), cp = Math.cos(p);
  return [[sr * cp, cr * cp, sp], [cr, -sr, 0], [-sr * sp, -cr * sp, cp]];
}

const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
export const dentro = (p, x, y) => {
  let r = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r;
  return r;
};

// ================================================================ pintor
const VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D fondo;                    // cerca / distancia, en dos bytes (rojo y verde)
uniform ivec2 malla; uniform float cerca;   // puntos de la malla; distancia (m) de lo mas cercano que se guarda
uniform vec3 pos, f, d, u;                  // camara de la foto: sitio, frente, derecha y arriba
uniform vec4 lente;                         // k, dx, dy, peso
uniform vec3 POS, F, D, U;                  // la que mira ahora
uniform vec4 LENTE;                         // k, dx, dy, distancia al centro
uniform vec4 marco;                         // la foto en la pantalla: x, y, ancho y alto, de -1 a 1
uniform vec4 rec;                           // que trozo de la foto entera es esta: x, y, ancho, alto
out vec2 t, atras; out float corte, lejos, fuera;
invariant gl_Position;                       // las dos pasadas, clavadas: sin esto, en el iPhone la torre salia a trocitos
ivec2 tam;
float mide(ivec2 p) { vec4 c = texelFetch(fondo, clamp(p, ivec2(0), tam - 1), 0); return (c.r * 255. * 256. + c.g * 255.) / 65280. / cerca; }
void main() {
  tam = textureSize(fondo, 0);
  ivec2 n = ivec2(gl_VertexID % malla.x, gl_VertexID / malla.x), k = tam / malla, p = n * k + k / 2;     // cada punto de la malla, en el centro de un punto medido
  float inv = mide(p), h = 0.; vec2 g = vec2(0.);
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {                                             // los ocho de alrededor
    ivec2 o = ivec2(x, y) * k; float v = mide(p + o); g -= vec2(x, y) * v;
    if (y > 0 || (y == 0 && x > 0)) h = max(h, abs(v + mide(p - o) - 2. * inv));
  }
  atras = g / max(length(g), 1e-7) * 2.4 * vec2(k) / vec2(tam);                                          // hacia donde queda lo de detras
  corte = clamp(h / (inv * .24 + .0003), 0., 1.);                                                        // salto de profundidad: el borde de algo
  vec2 a = (vec2(p) + .5) / vec2(tam), e = a;
  if (n.x == 0) e.x = -.25; if (n.x == malla.x - 1) e.x = 1.25; if (n.y == 0) { e.y = -.6; a.y = 0.; } if (n.y == malla.y - 1) { e.y = 1.2; a.y = 1.; }     // el borde se estira hacia fuera: nada de huecos al girar
  t = vec2(e.x, a.y); fuera = max(max(-e.y, e.y - 1.), max(-e.x, e.x - 1.)); e = rec.xy + e * rec.zw;
  vec3 r = f + d * ((e.x - .5 + lente.y) / lente.x) + u * (((.5 - e.y) / 1.7777778 + lente.z) / lente.x);
  vec3 q = r + (pos - POS) * inv;           // homogeneo: con inv = 0 es el cielo, que no se mueve
  float w = max(dot(q, F), .02);
  vec2 s = vec2(.5 + LENTE.x * dot(q, D) / w - LENTE.y, .5 - (LENTE.x * dot(q, U) / w - LENTE.z) * 1.7777778);
  lejos = inv / w * LENTE.w;
  gl_Position = vec4((marco.xy + s * marco.zw) * w, (.98 - 1.96 * clamp(inv / w * cerca * .5, 0., 1.)) * w, w);        // el cielo, sin tocar el limite
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 t, atras; in float corte, lejos, fuera; out vec4 o;
uniform sampler2D fa, fb;
uniform vec4 rec; uniform float luz, peso, punto;            // punto: lo que avanza la foto por cada punto de pantalla, sin mover
void main() {
  vec2 dx = dFdx(t) * rec.zw, dy = dFdy(t) * rec.zw;
  float area = abs(dx.x * dy.y - dx.y * dy.x) / (punto * punto * 1.7777778), giro = abs(dx.y) + abs(dy.x), roto = smoothstep(.2, .6, corte) * max(max(smoothstep(.85, .6, area), smoothstep(1.35, 1.9, area)), smoothstep(.12, .3, giro / punto));      // estirado de verdad: entre el borde de algo y lo de detras
  vec2 p = t + atras * roto;                // ahi se pinta lo de detras, no una mezcla
  vec3 c = mix(texture(fa, p).rgb, texture(fb, p).rgb, luz);
  float z = clamp(lejos, .3, 2.6), k = 64. * peso * mix(z * z * z * z, .00012, roto) * mix(1., .0004, smoothstep(0., .012, fuera));     // manda lo que esta delante; lo estirado entre dos cosas, solo si no hay otra
  o = vec4(c * k, k);
}`;
const VERT2 = `#version 300 es
in vec2 a; out vec2 t; void main() { t = a; gl_Position = vec4(a * 2. - 1., 0., 1.); }`;
const FRAG2 = `#version 300 es
precision highp float;
in vec2 t; out vec4 o;
uniform sampler2D suma, fina;
uniform vec4 sitio, rec; uniform float cuanto, borde, alfa;      // sitio: la foto en la pantalla (x, y desde abajo, ancho, alto), de 0 a 1
void main() {
  vec4 s = texture(suma, t); vec3 c = s.rgb / max(s.a, 1e-6);
  vec2 p = (t - sitio.xy) / sitio.zw; p.y = 1. - p.y;
  if (cuanto > 0.) c = mix(c, texture(fina, (p - rec.xy) / rec.zw).rgb, cuanto * step(0., p.y) * step(p.y, 1.));
  o = vec4(c, 1.) * min(1., s.a * 1e5) * alfa * smoothstep(0., borde, p.y) * smoothstep(0., borde, 1. - p.y);
}`;

export class Pintor {
  constructor(lienzo, amplio = 1, malla = null) {
    const g = this.g = lienzo.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!g) throw new Error('sin webgl2');
    if (!g.getExtension('EXT_color_buffer_float') && !g.getExtension('EXT_color_buffer_half_float')) throw new Error('sin mezcla fina');
    this.lienzo = lienzo; this.amplio = amplio;
    const hace = (v, f) => {
      const p = g.createProgram();
      for (const [tipo, txt] of [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]]) {
        const s = g.createShader(tipo); g.shaderSource(s, txt); g.compileShader(s);
        if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s));
        g.attachShader(p, s);
      }
      if (v === VERT2) g.bindAttribLocation(p, 0, 'a');
      g.linkProgram(p);
      return { p, l: new Proxy({}, { get: (o, k) => (k in o ? o[k] : (o[k] = g.getUniformLocation(p, k))) }) };
    };
    this.uno = hace(VERT, FRAG); this.dos = hace(VERT2, FRAG2);
    this.va = g.createVertexArray(); g.bindVertexArray(this.va); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer());
    this.vb = g.createVertexArray(); g.bindVertexArray(this.vb); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.useProgram(this.uno.p); g.uniform1i(this.uno.l.fondo, 0); g.uniform1i(this.uno.l.fa, 1); g.uniform1i(this.uno.l.fb, 2); this.teje(malla ?? [480, 270]);
    g.useProgram(this.dos.p); g.uniform1i(this.dos.l.suma, 0); g.uniform1i(this.dos.l.fina, 1);
    g.depthFunc(g.LEQUAL); g.polygonOffset(1.5, 480); g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    this.fb = g.createFramebuffer(); this.tx = g.createTexture(); this.rb = g.createRenderbuffer();
  }

  /** La malla: un punto por cada distancia medida. */
  teje([X, Y]) {
    if (this.malla?.[0] === X && this.malla[1] === Y) return;
    const { g } = this, ix = new Uint32Array((X - 1) * (Y - 1) * 6); let i = 0; this.malla = [X, Y];
    for (let y = 0; y < Y - 1; y++) for (let x = 0; x < X - 1; x++) { const a = y * X + x, b = a + X; ix[i++] = a; ix[i++] = b; ix[i++] = a + 1; ix[i++] = a + 1; ix[i++] = b; ix[i++] = b + 1; }
    this.cuantos = ix.length; g.bindVertexArray(this.va); g.bufferData(g.ELEMENT_ARRAY_BUFFER, ix, g.STATIC_DRAW);
    g.useProgram(this.uno.p); g.uniform2i(this.uno.l.malla, X, Y);
  }

  /** El lienzo de sumar: color por peso, con decimales. */
  mide(w, h) {
    const { g } = this;
    g.activeTexture(g.TEXTURE3); g.bindTexture(g.TEXTURE_2D, this.tx); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, w, h, 0, g.RGBA, g.HALF_FLOAT, null);
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.NEAREST], [g.TEXTURE_MAG_FILTER, g.NEAREST], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
    g.bindRenderbuffer(g.RENDERBUFFER, this.rb); g.renderbufferStorage(g.RENDERBUFFER, g.DEPTH_COMPONENT24, w, h);
    g.bindFramebuffer(g.FRAMEBUFFER, this.fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, this.tx, 0); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, this.rb);
    if (g.checkFramebufferStatus(g.FRAMEBUFFER) !== g.FRAMEBUFFER_COMPLETE) throw new Error('sin lienzo de sumar');
  }

  textura(im, gris = false) {
    const g = this.g, t = g.createTexture();
    g.activeTexture(g.TEXTURE3); g.bindTexture(g.TEXTURE_2D, t);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGB8, g.RGB, g.UNSIGNED_BYTE, im);
    const f = gris ? g.NEAREST : g.LINEAR;
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, f], [g.TEXTURE_MAG_FILTER, f], [g.TEXTURE_WRAP_S, gris ? g.CLAMP_TO_EDGE : g.MIRRORED_REPEAT], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
    return t;
  }

  camara(c, mayus, extra) {
    const { g } = this, { l } = this.uno, [f, d, u] = ejes(c), n = mayus ? ['POS', 'F', 'D', 'U', 'LENTE'] : ['pos', 'f', 'd', 'u', 'lente'];
    g.uniform3f(l[n[0]], c.x, c.y, c.z); g.uniform3fv(l[n[1]], f); g.uniform3fv(l[n[2]], d); g.uniform3fv(l[n[3]], u);
    const m = this.amplio;                    // la foto abarca `amplio` veces mas que el encuadre: su lente tambien
    g.uniform4f(l[n[4]], c.focal / 36 / m, c.dx / m, c.dy / m, extra);
  }

  /** vistas: [{ cam, fondo, a, b, luz, peso }]. fina: { t, cuanto }, la foto grande, encima. marco: la foto en pantalla, en puntos. lejos: metros al centro de la torre. */
  pinta(vistas, cam, marco, W, H, { borde = .0001, fina = null, lejos = 80, cerca = 8, dpr = 1, rec = [0, 0, 1, 1] } = {}) {
    const { g, lienzo: c } = this, w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (this.w !== w || this.h !== h) { this.w = w; this.h = h; this.mide(w, h); }
    const { l } = this.uno;
    g.bindFramebuffer(g.FRAMEBUFFER, this.fb); g.viewport(0, 0, w, h); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
    g.useProgram(this.uno.p); g.bindVertexArray(this.va); g.enable(g.DEPTH_TEST); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE);
    this.camara(cam, true, lejos); g.uniform1f(l.cerca, cerca); g.uniform4fv(l.rec, rec); g.uniform1f(l.punto, 1 / (marco.w * dpr));
    g.uniform4f(l.marco, marco.x / W * 2 - 1, 1 - marco.y / H * 2, marco.w / W * 2, -marco.h / H * 2);
    for (const v of vistas) {
      this.camara(v.cam, false, 0);
      g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, v.fondo);
      g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, v.a);
      g.activeTexture(g.TEXTURE2); g.bindTexture(g.TEXTURE_2D, v.b ?? v.a);
      g.uniform1f(l.luz, v.b ? v.luz : 0); g.uniform1f(l.peso, v.peso);
      g.colorMask(false, false, false, false); g.clear(g.DEPTH_BUFFER_BIT); g.enable(g.POLYGON_OFFSET_FILL); g.drawElements(g.TRIANGLES, this.cuantos, g.UNSIGNED_INT, 0); g.disable(g.POLYGON_OFFSET_FILL);      // primero, que se ve de cada foto; medido un pelo mas atras, para que el redondeo de cada grafica no decida
      g.colorMask(true, true, true, true); g.drawElements(g.TRIANGLES, this.cuantos, g.UNSIGNED_INT, 0);
    }
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, w, h); g.disable(g.DEPTH_TEST); g.disable(g.BLEND); g.clear(g.COLOR_BUFFER_BIT);
    g.useProgram(this.dos.p); g.bindVertexArray(this.vb);
    g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, this.tx);
    g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, fina?.t ?? vistas[0].a);
    const m = this.dos.l; g.uniform4fv(m.rec, rec); g.uniform4f(m.sitio, marco.x / W, 1 - (marco.y + marco.h) / H, marco.w / W, marco.h / H); g.uniform1f(m.cuanto, fina?.cuanto ?? 0); g.uniform1f(m.borde, borde); g.uniform1f(m.alfa, 1);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, null);
  }
}

// ================================================================ la vuelta
const tres = (i) => String(i).padStart(3, '0'), dos = (i) => String(i).padStart(2, '0');

/** Lo que se ve: paso (la vuelta) y alto (la altura de la camara), con decimales. Trae solo lo que hace falta y suelta lo viejo.
 *  Columnas (j) hay `sub` por paso; filas (r), `filas` por altura. En las filas intermedias solo hay foto en las columnas de parada, porque para subir y bajar la torre se pone derecha.
 *  Paradas, una por paso y altura. En un telefono de pie se usa el juego recortado (tel_): lo que cabe en la pantalla y poco mas. */
export class Giro {
  constructor(lienzo, geo, { alMover = () => {}, alParar = () => {} } = {}) {
    Object.assign(this, { lienzo, geo, alMover, alParar, n: geo.n, sub: geo.sub, filas: geo.filas, m: geo.m, rapido: 0, sube: 0, base: geo.base, paso: 0, alto: geo.base, t: 1, vel: 0, W: 0, H: 0, marco: null, fotos: new Map(), pide: new Map(), quiere: new Set(), zoom: 1, fluido: 2 });
    this.movil = innerWidth <= 760 || matchMedia('(pointer: coarse)').matches;
    this.pie = this.dePie();
    this.hay = url(this.fondoDe(0, this.base * this.filas)) !== null;
    if (this.hay) { try { this.empezar(); } catch (e) { console.warn(e.message); this.hay = false; } }
    lienzo.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!document.hidden) this.caidas = (this.caidas ?? 0) + 1; this.fotos.clear(); this.pintor = null; lienzo.classList.remove('puesto'); });
    lienzo.addEventListener('webglcontextrestored', () => { this.empezar(); this.pensar(); });
  }
  empezar() { this.pintor = new Pintor(this.lienzo, this.geo.amplio, this.malla()); }
  malla() { return this.pie ? [Math.round(480 * this.geo.d.rec[2]), 270] : [480, 270]; }
  dePie() { return !!this.geo.d.rec && innerWidth <= 760 && innerWidth / innerHeight < .62 && url(`telz_${dos(this.base * this.filas)}_000.webp`) !== null; }
  get tope() { return this.pie ? 50 : this.movil ? 44 : 90; }      // fotos en la grafica a la vez

  fondoDe(j, r) { return `${this.pie ? 'telz' : 'fondo'}_${dos(r)}_${tres(j)}.webp`; }
  fotoDe(j, r, e) { return `${this.pie ? 'tel' : 'alto'}_${dos(r)}_${tres(j)}_${ESTADOS[e]}.webp`; }
  finaDe(i, k, e) { return `${this.pie ? 'telf' : 'fina'}_${dos(k * this.filas)}_${tres(i * this.sub)}_${ESTADOS[e]}.webp`; }
  get i() { return vuelta(Math.round(this.paso), this.n); }
  get j() { return vuelta(Math.round(this.paso * this.sub), this.m); }
  get k() { return limita(Math.round(this.alto), 0, this.geo.alturas - 1); }
  get r() { return Math.round(this.alto * this.filas); }
  get inicio() { return this.k === this.base && this.i === 0 && Math.abs(this.alto - this.base) < .01; }

  /** Al girar el telefono cambia el juego de fotos. */
  mudar() {
    const p = this.dePie(); if (p === this.pie || !this.hay) return;
    this.pie = p; if (this.pintor) { for (const f of this.fotos.values()) this.pintor.g.deleteTexture(f.t); this.pintor.teje(this.malla()); } this.fotos.clear(); this.pensar(); this.afinar();
  }

  // ---------------------------------------------------------------- traer
  async traer(nombre, tipo, j = 0, r = 0) {
    if (this.fotos.has(nombre) || !this.pintor) return;
    if (this.pide.has(nombre)) return this.pide.get(nombre);
    const p = (async () => {
      const b = await bitmap(nombre, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }) ?? await imagen(nombre), mio = nombre.startsWith('tel') === this.pie;
      if (b && this.pintor && mio) { const ya = performance.now(); this.fotos.set(nombre, { t: this.pintor.textura(b, tipo === 'fondo'), tipo, j, r, nace: ya, uso: ya }); this.pedir(); }
      b?.close?.();
    })();
    this.pide.set(nombre, p);
    try { await p; } finally { this.pide.delete(nombre); }
  }
  vista(j, r, e) { return Promise.all([this.traer(this.fondoDe(j, r), 'fondo', j, r), this.traer(this.fotoDe(j, r, e), 'foto', j, r)]); }

  /** Que hace falta ahora, de lo mas urgente a lo menos; de seis en seis. */
  pensar() {
    if (!this.hay || !this.usado) return;
    this.vez = (this.vez || 0) + 1;
    if (this.pensando) return;
    this.pensando = true;
    (async () => {
      let vez;
      do {
        vez = this.vez;
        const L = this.lista(), van = new Set();
        while ((L.length || van.size) && vez === this.vez) {
          while (L.length && van.size < 6) { const [j, k, e] = L.shift(), p = this.vista(j, k, e).catch(() => {}).then(() => van.delete(p)); van.add(p); }
          await Promise.race(van);
        }
      } while (vez !== this.vez);
      this.pensando = false;
      this.afinar();
    })();
  }
  lista() {
    const e = [...new Set([Math.round(this.t), Math.floor(this.t), Math.ceil(this.t)])], L = [], q = this.quiere = new Set(), { sub, m, filas } = this, tope = (this.geo.alturas - 1) * filas;
    const pon = (j, r, x = e[0]) => {
      j = vuelta(j, m); if (r < 0 || r > tope) return;
      const f = this.fotoDe(j, r, x), z = this.fondoDe(j, r); if (q.has(f) || !url(f) || !url(z)) return;
      q.add(f); q.add(z); if (!this.fotos.has(f) || !this.fotos.has(z)) L.push([j, r, x]);
    };
    const de = this.paso * sub, a = Math.floor(de), j0 = Math.round(de), J = Math.round(this.paso) * sub, y = this.alto * filas, r0 = Math.floor(y), R = this.k * filas, corre = this.sola || this.mano || this.anima || this.rapido > 1;
    const entre = y - R > .01 || y - R < -.01, s = Math.sign(this.vel || 0) || 1, v = this.sube || 1, salta = this.rapido > 26 ? 4 : this.rapido > 11 ? 2 : 1;      // girando muy deprisa, una de cada dos o de cada cuatro
    if (entre) {
      for (const x of e) { pon(J, r0, x); pon(J, r0 + 1, x); }
      for (let d = 1; d <= filas; d++) { pon(J, v > 0 ? r0 + 1 + d : r0 - d); if (d < 3) pon(J, v > 0 ? r0 - d : r0 + 1 + d); }
      if (de !== J) { pon(a, R); pon(a + 1, R); }
    } else {
      for (const x of e) { if (salta < 2) { pon(j0, R, x); pon(a, R, x); pon(a + 1, R, x); } else { const g = Math.floor(de / salta) * salta; pon(g, R, x); pon(g + salta, R, x); } }
      const g = Math.round(de / salta) * salta; for (let d = 1; d <= (corre ? 10 : 4); d++) { pon(g + d * s * salta, R); if (d < 4) pon(g - d * s * salta, R); }
    }
    for (let i = 0; i < m; i += sub * 3) pon(J + i, R);                                         // la vuelta, a lo grueso: por si se gira deprisa
    for (let d = 1; d <= filas; d++) { pon(J, R + d); pon(J, R - d); }                          // y la subida y la bajada desde aqui
    if (!this.sola) for (const o of [filas, -filas]) for (let i = 0; i < m; i += sub * 6) pon(J + i, R + o);
    if (!this.pie && !this.movil) for (let i = 0; i < m; i += sub) pon(i, R);
    return L;
  }
  /** Suelta las que no hacen falta y hace mas que no se ven. */
  limpiar() {
    for (const [tipo, tope] of [['fondo', 130], ['foto', this.tope], ['fina', 3]]) {
      const T = [...this.fotos].filter(([, f]) => f.tipo === tipo); let sobra = T.length - tope;
      if (sobra > 0) for (const [n, f] of T.sort((a, b) => this.quiere.has(a[0]) - this.quiere.has(b[0]) || a[1].uso - b[1].uso)) { if (sobra-- <= 0) break; this.pintor.g.deleteTexture(f.t); this.fotos.delete(n); }
    }
  }
  /** Parada: la foto grande de donde se esta, si la hay y merece la pena. */
  afinar() {
    clearTimeout(this.fino);
    this.fino = setTimeout(() => { if (!this.anima && !this.mano) { const n = this.finaDe(this.i, this.k, Math.round(this.t)); if (url(n)) this.traer(n, 'fina'); } }, 200);
  }

  // ---------------------------------------------------------------- pintar
  pedir() { if (!this.cuadro) this.cuadro = requestAnimationFrame((t) => { this.cuadro = 0; this.compas(t); this.pintar(); }); }
  /** Si el aparato no llega, se pinta con menos puntos mientras se mueve. */
  compas(t) {
    const d = t - (this.antes || 0); this.antes = t;
    if (d > 4 && d < 120 && (this.anima || this.mano)) { this.ritmo = (this.ritmo ?? 16) * .92 + d * .08; if (this.ritmo > 27 && this.fluido > 1.2) { this.fluido = Math.max(1.2, this.fluido - .3); this.ritmo = 18; } }
  }

  pintar() {
    if (!this.pintor || !this.marco || !this.usado) return;
    const ahora = performance.now(), a = Math.floor(this.t), b = Math.min(2, a + 1), f = this.t - a, C = [], { sub, m, filas } = this, x0 = this.paso * sub, y0 = this.alto * filas, cosa = Math.cos(this.geo.cam.cab * rad);
    for (const F of this.fotos.values()) {                                                      // lo que hay traido, por lo cerca que queda de donde se mira (en grados de giro, de diez en diez)
      if (F.tipo !== 'fondo') continue;
      const di = Math.abs(vuelta(F.j - x0 + m / 2, m) - m / 2) / sub * cosa, d = Math.hypot(di, (F.r - y0) / filas * 1.4);
      if (d > 7) continue;
      const A = this.fotos.get(this.fotoDe(F.j, F.r, a)), B = f > .001 ? this.fotos.get(this.fotoDe(F.j, F.r, b)) : null;
      if (A || B) C.push({ d, j: F.j, r: F.r, F, A, B });
    }
    if (!C.length) { this.lienzo.classList.remove('puesto'); return; }
    C.sort((x, y) => x.d - y.d);
    const V = C.slice(0, 3), lejos = (C[3]?.d ?? V[V.length - 1].d * 1.6) + .001;
    let viva = false;
    const duro = 1.6 + limita(V[0].d, 0, 3);                       // si la mas cercana queda lejos (aun no han llegado las de al lado), que mande ella y no una mezcla
    for (const v of V) {
      const nace = Math.min(1, (ahora - Math.max(v.F.nace, (v.A ?? v.B).nace)) / 220); if (nace < 1) viva = true;
      v.p = (Math.max(0, 1 - v.d / lejos) / (v.d + .006)) ** duro * (V.length > 1 ? nace + .001 : 1);
    }
    const mas = Math.max(...V.map((v) => v.p)), S = V.filter((v) => v.p > mas * .012);
    const cam = this.geo.cam, c = (j, r) => { if (r % filas) return this.geo.camara(j / sub, r / filas); const [x, y, z, rumbo, cab, focal, dx, dy] = this.geo.d.camaras[r / filas][j]; return { x, y, z, rumbo, cab, focal, dx, dy }; };
    const vistas = S.map((v) => {
      [v.F, v.A, v.B].forEach((x) => { if (x) x.uso = ahora; });
      return { cam: c(v.j, v.r), fondo: v.F.t, a: (v.A ?? v.B).t, b: v.A ? v.B?.t : null, luz: f, peso: v.p / mas };
    });
    const e = Math.round(this.t), v0 = V[0], g = v0.d < .006 && v0.j % sub === 0 && v0.r % filas === 0 && Math.abs(this.t - e) < .001 ? this.fotos.get(this.finaDe(v0.j / sub, v0.r / filas, e)) : null;
    let fina = null;
    if (g) { g.uso = ahora; const q = Math.min(1, (ahora - g.nace) / 260); if (q < 1) viva = true; fina = { t: g.t, cuanto: q }; }      // la grande entra fundiendo encima
    this.pintor.pinta(vistas, cam, this.marco, this.W, this.H, { borde: this.borde || .0001, fina, lejos: Math.hypot(cam.x - this.geo.d.centro[0], cam.y - this.geo.d.centro[1], cam.z - 16), cerca: this.geo.d.cerca ?? 8,
      dpr: Math.min(devicePixelRatio || 1, fina ? 2 : this.fluido), rec: this.pie ? [this.geo.d.rec[0], 0, this.geo.d.rec[2], 1] : undefined });
    this.lienzo.classList.add('puesto');
    if (this.fotos.size > this.tope) this.limpiar();
    if (viva) this.pedir();
  }

  // ---------------------------------------------------------------- mover
  poner(paso, alto = this.alto) {
    const ki = `${this.j}_${this.r}`, ya = performance.now(), dt = ya - (this.cuando ?? 0); this.cuando = ya;
    this.rapido = dt > 200 ? 0 : this.rapido * .8 + Math.abs(paso - this.paso) * this.sub / Math.max(dt, 4) * 1000 * .2;      // columnas por segundo
    this.vel = Math.sign(paso - this.paso) || this.vel; this.sube = Math.sign(alto - this.alto) || this.sube;
    this.paso = paso; this.alto = limita(alto, 0, this.geo.alturas - 1); this.usado = true;
    this.geo.pon(this.paso, this.alto);
    this.pedir(); this.alMover();
    if (ki !== `${this.j}_${this.r}`) this.pensar();
  }
  usar() { if (this.usado || !this.hay) return; this.usado = true; this.pensar(); this.pedir(); }
  luz(t) { if (Math.abs(t - this.t) > .001 && this.et !== undefined) this.usar(); this.t = t; this.et ??= Math.round(t); if (this.usado) { this.pedir(); if (t % 1 === 0 || Math.round(t) !== this.et) { this.et = Math.round(t); this.pensar(); } } }

  parar() { cancelAnimationFrame(this.anima); this.anima = 0; if (this.sola) { this.sola = false; this.alSola?.(false); } this.fin?.(false); this.fin = null; }
  descansa() { this.anima = 0; this.rapido = 0; this.paso = vuelta(this.paso, this.n); this.geo.pon(this.paso, this.alto); this.pensar(); this.afinar(); this.alParar(); }

  /** El camino al paso i (por el lado corto) y a la altura k. Primero se sube o se baja y despues se gira (las dos cosas a la vez no tienen fotos), cada tramo con su arranque y su frenada. */
  camino(i, k = this.k) {
    const de = this.paso, da = this.alto, d = vuelta(i - de + this.n / 2, this.n) - this.n / 2, dk = k - da, cd = Math.abs(d) / (this.n / 4), ck = Math.abs(dk) / 1.6, largo = cd + ck < .001 ? 0 : cd + ck, corta = largo ? ck / largo : 0;
    const suave = (q) => q * q * q * (q * (6 * q - 15) + 10), { sub, filas } = this;
    return {
      largo,
      en: (q) => { if (q >= 1) return this.poner(vuelta(i, this.n), k); if (largo) this.poner(de + d * (cd ? suave(limita((q - corta) / (1 - corta), 0, 1)) : 0), da + dk * (ck ? suave(limita(q / corta, 0, 1)) : 0)); },
      preparar: () => {
        this.usado = true; const L = [[i * sub, k * filas]], e = Math.round(this.t);
        for (let x = Math.ceil(Math.min(0, d)); x <= Math.max(0, d); x++) L.push([Math.round(de + x) * sub, k * filas]);
        return Promise.all(L.map(([j, r]) => this.vista(vuelta(j, this.m), r, e)));
      },
    };
  }
  ir(i, ms = 1400, k = this.k) {
    this.parar();
    const c = this.camino(i, k); this.usado = true;
    if (!this.hay || !c.largo || !ms) { this.poner(vuelta(i, this.n), k); this.descansa(); return Promise.resolve(true); }
    c.preparar();
    const dura = limita(ms * c.largo, 420, 2600); let t = 0, antes = performance.now();
    return new Promise((fin) => {
      this.fin = fin;
      const f = (ahora) => {
        t += limita(ahora - antes, 0, 34); antes = ahora; const q = limita(t / dura, 0, 1); c.en(q);
        if (q < 1) this.anima = requestAnimationFrame(f); else { this.fin = null; this.descansa(); fin(true); }
      };
      this.anima = requestAnimationFrame(f);
    });
  }

  /** Suelta el arrastre: sigue con la velocidad que llevaba (pasos y alturas por segundo) y se posa en la foto mas cercana. */
  soltar(vel, velk = 0) {
    this.parar();
    const meta = Math.round(this.paso + limita(vel * .3, -this.n / 3, this.n / 3)), mk = limita(Math.round(this.alto + limita(velk * .22, -1.4, 1.4)), 0, this.geo.alturas - 1);
    const de = this.paso, da = this.alto, t0 = performance.now(), dura = limita(Math.max(Math.abs(meta - de) * 110, Math.abs(mk - da) * 620), 240, 1400);
    const f = (ahora) => {
      const q = limita((ahora - t0) / dura, 0, 1), s = 1 - (1 - q) ** 3;
      this.poner(de + (meta - de) * s, da + (mk - da) * s);
      if (q < 1) this.anima = requestAnimationFrame(f); else this.descansa();
    };
    this.anima = requestAnimationFrame(f);
  }

  /** Vueltas despacio hasta que se toque, o las que se pidan. */
  sola_(segundos = 34, vueltas = Infinity) {
    this.parar(); this.sola = true; this.alSola?.(true); let queda = vueltas * this.n; this.usado = true; this.pensar();
    let t = performance.now(), v = 0;
    const f = (ahora) => {
      if (!this.sola) return;
      const dt = Math.min(60, ahora - t) / 1000; t = ahora; v = Math.min(1, v + dt * .8);
      const d = v * dt * this.n / segundos; queda -= d;
      if (queda < .5) { this.soltar(0); return; }
      this.poner(this.paso + d);
      this.anima = requestAnimationFrame(f);
    };
    this.anima = requestAnimationFrame(f);
  }
}
