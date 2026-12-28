// Visor de panoramicas equirrectangulares escrito a mano sobre WebGL.
// Un triangulo a pantalla completa; el sombreador saca de cada pixel su direccion y
// mezcla dos panoramicas (los dos estados de luz vecinos), asi que la luz cambia sin
// tocar la orientacion. Sin WebGL queda un modo plano en 2D con el mismo manejo.

import { ESTADOS, bitmap } from './medios.js?v=87b975fa';

const VERTICES = `
attribute vec2 p; varying vec2 v;
void main(){ v = p; gl_Position = vec4(p, 0.0, 1.0); }`;

const PIXELES = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;
uniform sampler2D a, b;
uniform float f;         // cuanto hay de b
uniform vec2 campo;      // tangentes del medio angulo (ancho, alto)
uniform vec2 giro;       // rumbo y cabeceo
const float PI = 3.141592653589793;
void main(){
  vec3 d = normalize(vec3(v.x * campo.x, 1.0, v.y * campo.y));
  float c = cos(giro.y), s = sin(giro.y);
  d = vec3(d.x, d.y * c - d.z * s, d.y * s + d.z * c);
  float u = fract((atan(d.x, d.y) + giro.x) / (2.0 * PI) + 0.5);
  float w = 0.5 - asin(clamp(d.z, -1.0, 1.0)) / PI;
  vec3 color = mix(texture2D(a, vec2(u, w)).rgb, texture2D(b, vec2(u, w)).rgb, f);
  color *= 1.0 - 0.16 * smoothstep(0.55, 1.6, length(v));   // vineta muy leve
  gl_FragColor = vec4(color, 1.0);
}`;

const RAD = Math.PI / 180;
const limita = (x, a, b) => Math.min(b, Math.max(a, x));

export class Visor360 {
  constructor(lienzo, { reducido = false, alMover = () => {} } = {}) {
    this.lienzo = lienzo;
    this.reducido = reducido;
    this.alMover = alMover;
    this.rumbo = 0; this.cabeceo = 0; this.zoom = 1;       // lo que se ve
    this.oRumbo = 0; this.oCabeceo = 0; this.oZoom = 1;    // a donde se va
    this.vRumbo = 0; this.vCabeceo = 0;                    // inercia
    this.luz = 1;
    this.tex = [null, null, null];                         // {t, p} por estado; p = aparicion de 0 a 1
    this.estancia = null;
    this.turno = 0;
    this.activo = false;
    this.teclas = new Set();
    this.dedos = new Map();
    this.tocado = false;
    this.sucio = true;
    this.arrancarGL();
    this.escuchar();
    this.cuadro = this.cuadro.bind(this);
  }

  // ------------------------------------------------------------ WebGL
  arrancarGL() {
    const op = { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' };
    const gl = this.lienzo.getContext('webgl2', op) || this.lienzo.getContext('webgl', op);
    if (!gl) { this.gl = null; this.plano = this.lienzo.getContext('2d'); return; }
    this.gl = gl;
    this.gl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const compila = (tipo, texto) => {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, texto); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compila(gl.VERTEX_SHADER, VERTICES));
    gl.attachShader(prog, compila(gl.FRAGMENT_SHADER, PIXELES));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    this.u = Object.fromEntries(['a', 'b', 'f', 'campo', 'giro'].map((n) => [n, gl.getUniformLocation(prog, n)]));
    gl.uniform1i(this.u.a, 0); gl.uniform1i(this.u.b, 1);
    // En un movil no se pasa de 4096 de ancho: tres panoramicas de 8192 son 400 MB de grafica
    const movil = matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory || 8) < 8;
    this.maximo = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), movil ? 4096 : 8192);
  }

  subir(b) {
    const gl = this.gl;
    if (!gl) return b;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, b);
    const pot = (n) => (n & (n - 1)) === 0;
    const repite = this.gl2 || (pot(b.width) && pot(b.height));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repite ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    b.close?.();
    return t;
  }

  soltar() {
    for (const x of this.tex) if (x) this.gl ? this.gl.deleteTexture(x.t) : x.t.close?.();
    this.tex = [null, null, null];
  }

  async traer(estancia, i) {
    let b = await bitmap(`pano_${estancia}_${ESTADOS[i]}.webp`);
    if (b && this.gl && b.width > this.maximo) {
      const chico = await createImageBitmap(b, { resizeWidth: this.maximo, resizeHeight: this.maximo / 2, resizeQuality: 'high' });
      b.close(); b = chico;
    }
    return b;
  }

  /**
   * Abre una estancia. Espera a la panoramica del estado actual y deja las otras dos
   * cargando. Devuelve false si no hay ninguna. `antes` se llama justo antes de
   * cambiar la imagen, para fundir desde lo que se estaba viendo.
   */
  async abrir(estancia, { antes = () => {}, zoom = .9, mira = 0, baja = 0 } = {}) {
    const turno = ++this.turno;
    const orden = [0, 1, 2].sort((x, y) => Math.abs(x - this.luz) - Math.abs(y - this.luz) || x - y);
    let primera = null, k = 0;
    for (; k < orden.length && !primera; k++) primera = await this.traer(estancia, orden[k]);
    if (turno !== this.turno) { primera?.close?.(); return null; }
    if (!primera) return false;
    antes();
    this.soltar();
    this.estancia = estancia;
    this.tex[orden[k - 1]] = { t: this.subir(primera), p: 1 };
    Object.assign(this, { rumbo: mira * Math.PI / 180, cabeceo: -baja * Math.PI / 180, oRumbo: mira * Math.PI / 180, oCabeceo: -baja * Math.PI / 180, vRumbo: 0, vCabeceo: 0, zoom: this.reducido ? 1 : zoom, oZoom: 1 });
    this.sucio = true;
    (async () => {
      for (; k < orden.length; k++) {
        const b = await this.traer(estancia, orden[k]);
        if (turno !== this.turno) { b?.close?.(); return; }
        if (b) { this.tex[orden[k]] = { t: this.subir(b), p: 0 }; this.sucio = true; }
      }
    })();
    return true;
  }

  ponerLuz(t) { this.luz = t; this.sucio = true; }

  // ------------------------------------------------------------ dibujo
  /** Las dos panoramicas que tocan y su mezcla, con lo que haya cargado. */
  pareja() {
    const hay = (i) => i >= 0 && i < 3 && this.tex[i];
    const vecina = (i, menos) => [0, 1, 2].filter((j) => j !== menos && hay(j)).sort((x, y) => Math.abs(x - i) - Math.abs(y - i))[0];
    const a = Math.min(2, Math.floor(this.luz + 1e-4)), r = limita(this.luz - a, 0, 1);
    if (r < 1e-3) {
      if (!hay(a)) { const v = vecina(a); return v === undefined ? null : [v, v, 0]; }
      const v = this.tex[a].p < 1 ? vecina(a, a) : undefined;
      return v === undefined ? [a, a, 0] : [v, a, this.tex[a].p];
    }
    const A = hay(a) ? a : vecina(a), B = hay(a + 1) ? a + 1 : A;
    if (A === undefined) return null;
    return [A, B, A === B ? 0 : r * this.tex[B].p];
  }

  campos() {
    const { width: w, height: h } = this.lienzo;
    const alto = w >= h ? 62 : 74;
    const ty = Math.tan(alto * RAD / 2) / this.zoom;
    return [ty * w / h, ty];
  }

  medir() {
    const r = this.lienzo.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.lienzo.clientWidth * dpr)), h = Math.max(1, Math.round(this.lienzo.clientHeight * dpr));
    if (this.lienzo.width !== w || this.lienzo.height !== h) { this.lienzo.width = w; this.lienzo.height = h; this.sucio = true; }
    return r;
  }

  dibujar() {
    const par = this.pareja();
    if (!par) return;
    const [A, B, f] = par, { width: w, height: h } = this.lienzo, [cx, cy] = this.campos();
    const gl = this.gl;
    if (!gl) return this.dibujarPlano(A, B, f, cx, cy);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex[A].t);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tex[B].t);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(this.u.f, f);
    gl.uniform2f(this.u.campo, cx, cy);
    gl.uniform2f(this.u.giro, this.rumbo, this.cabeceo);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dibujarPlano(A, B, f, cx, cy) {
    const x = this.plano, { width: w, height: h } = this.lienzo;
    [[A, 1], [B, f]].forEach(([i, alfa]) => {
      const im = this.tex[i].t;
      const aw = 2 * Math.atan(cx) / (2 * Math.PI) * im.width, ah = 2 * Math.atan(cy) / Math.PI * im.height;
      const x0 = (((this.rumbo / (2 * Math.PI) + .5) * im.width - aw / 2) % im.width + im.width) % im.width;
      const y0 = limita((.5 - this.cabeceo / Math.PI) * im.height - ah / 2, 0, im.height - ah);
      x.globalAlpha = alfa;
      const uno = Math.min(aw, im.width - x0);
      x.drawImage(im, x0, y0, uno, ah, 0, 0, w * uno / aw, h);
      if (uno < aw) x.drawImage(im, 0, y0, aw - uno, ah, w * uno / aw, 0, w * (1 - uno / aw), h);
    });
    x.globalAlpha = 1;
  }

  /** Copia lo que se ve ahora mismo en otro lienzo (para los fundidos). */
  copiarEn(destino) {
    if (!this.estancia) return false;
    this.dibujar();                                      // en el mismo turno, o el bufer estaria vacio
    destino.width = this.lienzo.width; destino.height = this.lienzo.height;
    destino.getContext('2d').drawImage(this.lienzo, 0, 0);
    return true;
  }

  // ------------------------------------------------------------ movimiento
  encender() {
    if (this.activo) return;
    this.activo = true; this.sucio = true; this.antes = performance.now();
    requestAnimationFrame(this.cuadro);
  }

  apagar() { this.activo = false; this.teclas.clear(); this.dedos.clear(); this.lienzo.classList.remove('agarrado'); }

  cuadro(ahora) {
    if (!this.activo) return;
    const dt = Math.min(.05, (ahora - this.antes) / 1000); this.antes = ahora;
    this.medir();
    this.paso(dt);
    for (const x of this.tex) if (x && x.p < 1) { x.p = this.reducido ? 1 : Math.min(1, x.p + dt / .6); this.sucio = true; }
    if (this.sucio) { this.sucio = false; this.dibujar(); }
    requestAnimationFrame(this.cuadro);
  }

  paso(dt) {
    const k = this.teclas, vel = 1.15 / this.zoom;
    const tx = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    const ty = (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
    if (tx || ty) {                                      // el teclado empuja la misma inercia
      const g = 1 - Math.exp(-dt * 7);
      this.vRumbo += (tx * vel - this.vRumbo) * g; this.vCabeceo += (ty * vel * .7 - this.vCabeceo) * g;
    }
    if (!this.dedos.size) {
      this.oRumbo += this.vRumbo * dt; this.oCabeceo += this.vCabeceo * dt;
      if (!(tx || ty)) {
        const f = Math.exp(-dt * (this.reducido ? 30 : 2.4));
        this.vRumbo *= f; this.vCabeceo *= f;
        if (Math.abs(this.vRumbo) < .0008) this.vRumbo = 0;
        if (Math.abs(this.vCabeceo) < .0008) this.vCabeceo = 0;
      }
    }
    this.oCabeceo = limita(this.oCabeceo, -78 * RAD, 78 * RAD);
    this.oZoom = limita(this.oZoom, .8, 2.4);
    const s = this.reducido ? 1 : 1 - Math.exp(-dt * (this.dedos.size ? 22 : 14)), sz = this.reducido ? 1 : 1 - Math.exp(-dt * 3.2);
    const dr = (this.oRumbo - this.rumbo) * s, dc = (this.oCabeceo - this.cabeceo) * s, dz = (this.oZoom - this.zoom) * sz;
    if (Math.abs(dr) + Math.abs(dc) + Math.abs(dz) > 1e-6) {
      this.rumbo += dr; this.cabeceo += dc; this.zoom += dz; this.sucio = true;
    }
  }

  primerToque() { if (!this.tocado) { this.tocado = true; this.alMover(); } }

  escuchar() {
    const l = this.lienzo, d = this.dedos;
    const separacion = () => { const [a, b] = [...d.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    l.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      try { l.setPointerCapture(e.pointerId); } catch { /* puntero ya suelto */ }
      d.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
      this.vRumbo = this.vCabeceo = 0;
      if (d.size === 2) this.pinza = { s: separacion(), z: this.oZoom };
      l.classList.add('agarrado');
    });
    l.addEventListener('pointermove', (e) => {
      const p = d.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y, dt = Math.max(1, e.timeStamp - p.t) / 1000;
      Object.assign(p, { x: e.clientX, y: e.clientY, t: e.timeStamp });
      if (d.size === 2) { this.oZoom = this.pinza.z * separacion() / Math.max(20, this.pinza.s); return; }
      if (Math.abs(dx) + Math.abs(dy) > 1) this.primerToque();
      const porPixel = 2 * this.campos()[1] / Math.max(1, l.clientHeight);   // lo agarrado sigue al dedo
      const gx = -dx * porPixel / Math.max(.35, Math.cos(this.oCabeceo)), gy = dy * porPixel;
      this.oRumbo += gx; this.oCabeceo += gy;
      const m = 1 - Math.exp(-dt / .045);
      this.vRumbo += (limita(gx / dt, -5, 5) - this.vRumbo) * m; this.vCabeceo += (limita(gy / dt, -4, 4) - this.vCabeceo) * m;
    });
    const suelta = (e) => {
      const p = d.get(e.pointerId);
      if (!p) return;
      d.delete(e.pointerId);
      if (e.timeStamp - p.t > 90) this.vRumbo = this.vCabeceo = 0;            // se paro antes de soltar
      if (!d.size) l.classList.remove('agarrado');
    };
    l.addEventListener('pointerup', suelta);
    l.addEventListener('pointercancel', suelta);
    l.addEventListener('wheel', (e) => { e.preventDefault(); this.oZoom *= Math.exp(-e.deltaY * .0011); }, { passive: false });
    l.addEventListener('keydown', (e) => {
      if (e.key.startsWith('Arrow')) { this.teclas.add(e.key); this.primerToque(); }
      else if (e.key === '+') this.oZoom *= 1.15;
      else if (e.key === '-') this.oZoom /= 1.15;
      else if (e.key === 'Home') { this.oRumbo = Math.round(this.oRumbo / (2 * Math.PI)) * 2 * Math.PI; this.oCabeceo = 0; this.oZoom = 1; this.vRumbo = this.vCabeceo = 0; }
      else return;
      e.preventDefault();
    });
    l.addEventListener('keyup', (e) => this.teclas.delete(e.key));
    l.addEventListener('blur', () => this.teclas.clear());
    l.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.tex = [null, null, null]; });
    l.addEventListener('webglcontextrestored', () => {
      const e = this.estancia, giro = [this.oRumbo, this.oCabeceo];
      this.arrancarGL();
      if (e) this.abrir(e).then(() => { [this.oRumbo, this.oCabeceo] = giro; [this.rumbo, this.cabeceo] = giro; this.sucio = true; });
    });
  }
}
