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

self.onmessage = async ({ data: q }) => {
  if (q.limpia) { for (const x of lienzos.values()) x.canvas.width = x.canvas.height = 1; lienzos.clear(); return; }
  const t = performance.now();
  try {
    const [f, z, d] = await Promise.all([q.foto ? foto(q.foto, q.alfa) : null, q.fondo ? fondo(q.fondo, q.ancho, q.cerca) : null, q.datos ? datos(q.datos, q.tira) : q.relieve ? relieve(q.relieve, q.ancho) : null]);
    self.postMessage({ id: q.id, foto: f, fondo: z, datos: d, ms: performance.now() - t }, [f?.datos, z?.datos, d].filter(Boolean));
  } catch (e) { self.postMessage({ id: q.id, falla: String(e) }); }
};
