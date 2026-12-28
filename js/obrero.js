// Trabaja aparte de la pantalla: trae cada foto y sus distancias, las descodifica y las entrega ya en bruto. Asi el movil no se para cuando llega una foto.
const lienzos = new Map();
const lee = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return r; };

async function foto(u) {
  const b = await createImageBitmap(await (await lee(u)).blob()), { width: w, height: h } = b, n = `${w}x${h}`;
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

self.onmessage = async ({ data: q }) => {
  const t = performance.now();
  try {
    const [f, z] = await Promise.all([q.foto ? foto(q.foto) : null, q.fondo ? fondo(q.fondo, q.ancho, q.cerca) : null]);
    self.postMessage({ id: q.id, foto: f, fondo: z, ms: performance.now() - t }, [f?.datos, z?.datos].filter(Boolean));
  } catch (e) { self.postMessage({ id: q.id, falla: String(e) }); }
};
