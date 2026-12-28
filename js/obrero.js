// Trabaja aparte de la pantalla: trae cada foto y sus distancias, las descodifica y las entrega ya en bruto. Asi el movil no se para cuando llega una foto.
const lienzos = new Map();
const lee = async (u) => { const r = await fetch(u, AbortSignal.timeout ? { signal: AbortSignal.timeout(45000) } : undefined); if (!r.ok) throw new Error(`${r.status} ${u}`); return r; };

/** Numeros en bruto, comprimidos. `tira`: vienen por columnas y se entregan como los quiere la grafica (xyz_uv y xyz_, enteros de 16; rgb, de 8). */
async function datos(u, tira) {
  const b = await new Response((await lee(u)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(); if (!tira) return b;
  const s = tira === 'rgb' ? new Uint8Array(b) : new Int16Array(b), c = tira === 'xyz_uv' ? 5 : 3, p = tira === 'xyz_uv' ? 6 : 4, n = s.length / c, o = new s.constructor(n * p);
  for (let k = 0; k < c; k++) for (let i = 0, a = k * n, d = k > 2 ? k + 1 : k; i < n; i++, d += p) o[d] = s[a + i];
  return o.buffer;
}

async function foto(u, alfa) {
  if (alfa) {      // con transparencia: cada color ya multiplicado por lo que tapa, que es como se promedia bien
    const b = await createImageBitmap(await (await lee(u)).blob()), { width: w, height: h } = b, c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0); b.close();
    const d = x.getImageData(0, 0, w, h).data; c.width = c.height = 1; for (let i = 0; i < d.length; i += 4) { const k = d[i + 3] / 255; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } return { w, h, datos: d.buffer };
  }
  const b = await createImageBitmap(typeof u === 'string' ? await (await lee(u)).blob() : new Blob([u], { type: 'image/webp' })), { width: w, height: h } = b, n = `${w}x${h}`;
  if (!lienzos.has(n)) lienzos.set(n, new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false }));
  const x = lienzos.get(n); x.drawImage(b, 0, 0); b.close();
  return { w, h, datos: x.getImageData(0, 0, w, h).data.buffer };
}

/** Distancias: error de prediccion en dos planos, comprimido. Sale cada punto con lo que necesita la grafica: distancia (rojo y verde), borde (azul) y hacia donde queda lo de detras (alfa). */
async function fondo(u, w, cerca) {
  const r = await lee(u), s = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = s.length / 2, h = n / w, v = new Uint16Array(n), o = new Uint8Array(n * 4);
  if (h % 1) throw new Error('distancias rotas');
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const a = x ? v[i - 1] : 0, b = y ? v[i - w] : 0, c = x && y ? v[i - w - 1] : 0, p = c >= Math.max(a, b) ? Math.min(a, b) : c <= Math.min(a, b) ? Math.max(a, b) : a + b - c, e = s[i] | s[n + i] << 8;
    v[i] = p + (e & 1 ? -(e + 1 >> 1) : e >> 1);
  }
  const k = 32 / 65280 / cerca, g = (x, y) => v[(y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x)] * k;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const m = v[i] * k, a = g(x - 1, y - 1), b = g(x, y - 1), c = g(x + 1, y - 1), d = g(x - 1, y), e = g(x + 1, y), f = g(x - 1, y + 1), q = g(x, y + 1), t = g(x + 1, y + 1), z = v[i] * 32;
    const s_ = Math.max(Math.abs(a + t - 2 * m), Math.abs(b + q - 2 * m), Math.abs(c + f - 2 * m), Math.abs(d + e - 2 * m)), an = Math.atan2(-(f + q + t - a - b - c), -(c + e + t - a - d - f));
    o[i * 4] = z >> 8; o[i * 4 + 1] = z & 255; o[i * 4 + 2] = Math.min(255, s_ / (m * .24 + .0003) * 255); o[i * 4 + 3] = Math.round((an / Math.PI + 1) * 127.5);
  }
  return { w, h, datos: o.buffer };
}

/** Distancias de una habitacion: lo mismo, sin calcular bordes. Dos bytes por punto. Vale una direccion o lo ya bajado. */
async function relieve(u, w) {
  const s = new Uint8Array(await new Response((typeof u === 'string' ? await lee(u) : new Response(u)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = s.length / 2, v = new Uint16Array(n), o = new Uint8Array(n * 2); if (n % w) throw new Error('distancias rotas');
  for (let i = 0; i < n; i++) {
    const x = i % w, a = x ? v[i - 1] : 0, b = i >= w ? v[i - w] : 0, c = x && i >= w ? v[i - w - 1] : 0, p = c >= Math.max(a, b) ? Math.min(a, b) : c <= Math.min(a, b) ? Math.max(a, b) : a + b - c, e = s[i] | s[n + i] << 8;
    v[i] = p + (e & 1 ? -(e + 1 >> 1) : e >> 1); o[i * 2] = v[i] >> 8; o[i * 2 + 1] = v[i] & 255;
  }
  return o.buffer;
}

/** La geometria de un piso: puntos (en metros) y triangulos, tal como los quiere la grafica. */
async function malla(u) {
  const b = await new Response((await lee(u)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(), [n, m] = new Uint32Array(b, 0, 2), C = new Float32Array(b, 8, 4), s = new Uint8Array(b, 24), p = new Float32Array(n * 3), t = new Uint32Array(m * 3); let o = 0;
  for (let k = 0; k < 3; k++, o += n * 3) for (let i = 0, a = 0; i < n; i++) { const e = s[o + i] | s[o + n + i] << 8 | s[o + 2 * n + i] << 16; a += e & 1 ? -(e + 1 >> 1) : e >> 1; p[i * 3 + k] = a * C[3] + C[k]; }
  for (let i = 0, q = 0, l = m * 3; i < l; i++) { const v = q - (s[o + i] | s[o + l + i] << 8 | s[o + 2 * l + i] << 16); t[i] = v; if (v === q) q++; }
  const G = 1024 * 3, c = new Float32Array(Math.ceil(t.length / G) * 4);      // en trozos vecinos, con la bola que encierra a cada uno: asi solo se pinta lo que entra en la vista
  for (let g = 0; g * G < t.length; g++) {
    const a = g * G, b = Math.min(t.length, a + G), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = a; i < b; i++) for (let k = 0, q = t[i] * 3; k < 3; k++) { const x = p[q + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    let r = 0; const x = (lo[0] + hi[0]) / 2, y = (lo[1] + hi[1]) / 2, z = (lo[2] + hi[2]) / 2; for (let i = a; i < b; i++) { const q = t[i] * 3; r = Math.max(r, (p[q] - x) ** 2 + (p[q + 1] - y) ** 2 + (p[q + 2] - z) ** 2); } c.set([x, y, z, Math.sqrt(r)], g * 4);
  }
  const L = []; for (let i = 0; i < t.length; i += 3) {      // lo mas fino (cables, varillas, hojas de canto) se repasa con lineas al calcular que tapa a que, para que nunca se pierda
    const [a, b, d] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3], q = [[a, b], [b, d], [d, a]], l = q.map(([x, y]) => (p[x] - p[y]) ** 2 + (p[x + 1] - p[y + 1]) ** 2 + (p[x + 2] - p[y + 2]) ** 2), k = l[0] > l[1] ? (l[0] > l[2] ? 0 : 2) : l[1] > l[2] ? 1 : 2; if (l[k] < 1e-4) continue;
    const u = [0, 1, 2].map((n) => p[b + n] - p[a + n]), v = [0, 1, 2].map((n) => p[d + n] - p[a + n]), ar = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); if (ar / Math.sqrt(l[k]) < .008) L.push(q[k][0] / 3, q[k][1] / 3);
  }
  return { p: p.buffer, t: t.buffer, c: c.buffer, l: new Uint32Array(L).buffer };
}
/** El color medio de cada punto de la malla con una luz. */
async function tinte(u) {
  const s = new Uint8Array(await new Response((await lee(u)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = s.length / 3, o = new Uint8Array(n * 4);
  for (let k = 0; k < 3; k++) for (let i = 0, a = 0; i < n; i++) o[i * 4 + k] = a = a + s[k * n + i] & 255; return o.buffer;
}

/** Las curvas de revelado de las fotos de un piso: dos filas de 32 por foto, al revelado comun y de vuelta. */
async function tono(u) {
  const s = new Uint8Array(await new Response((await lee(u)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = s.length / 3, o = new Uint8Array(n * 4); if (n % 64) throw new Error('tono roto');
  for (let i = 0, k = 0; i < n * 4; i += 4) { o[i] = s[k++]; o[i + 1] = s[k++]; o[i + 2] = s[k++]; o[i + 3] = 255; } return { w: 32, h: n / 32, datos: o.buffer };
}

self.onmessage = async ({ data: q }) => {
  if (q.limpia) { for (const x of lienzos.values()) x.canvas.width = x.canvas.height = 1; lienzos.clear(); return; }
  const t = performance.now();
  try {
    if (q.malla) { const r = await malla(q.malla); self.postMessage({ id: q.id, ...r }, [r.p, r.t, r.c, r.l]); return; } if (q.tono) { const r = await tono(q.tono); self.postMessage({ id: q.id, foto: r }, [r.datos]); return; } if (q.tinte) { const r = await tinte(q.tinte); self.postMessage({ id: q.id, datos: r }, [r]); return; }
    const [f, z, d] = await Promise.all([q.foto ? foto(q.foto, q.alfa) : null, q.fondo ? fondo(q.fondo, q.ancho, q.cerca) : null, q.datos ? datos(q.datos, q.tira) : q.relieve ? relieve(q.relieve, q.ancho) : null]);
    self.postMessage({ id: q.id, foto: f, fondo: z, datos: d, ms: performance.now() - t }, [f?.datos, z?.datos, d].filter(Boolean));
  } catch (e) { self.postMessage({ id: q.id, falla: String(e) }); }
};
