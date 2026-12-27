// Que hay en medios/ y donde. Si el servidor da el indice, no se pide nada que falte;
// si no lo da (otro servidor), se intenta todo y lo que falle se da por ausente.

export const ESTADOS = ['dia', 'atardecer', 'noche'];
const BASE = 'medios/';
let archivos = null;

export async function leerJSON(url, porDefecto = null) {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    return r.ok ? await r.json() : porDefecto;
  } catch { return porDefecto; }
}

export async function abrirIndice() {
  const d = await leerJSON(BASE + 'indice.json');
  archivos = d && d.archivos ? d.archivos : null;
}

/** Direccion del medio, o null si consta que no esta. */
export function url(nombre) {
  if (!archivos) return BASE + nombre;
  return nombre in archivos ? `${BASE}${nombre}?v=${archivos[nombre]}` : null;
}

export const hay = (nombre) => url(nombre) !== null;
export const hayAlguno = (prefijo) => ESTADOS.some((e) => hay(`${prefijo}_${e}.jpg`));

export async function leerMedioJSON(nombre) {
  const u = url(nombre);
  return u ? leerJSON(u) : null;
}

/** Carga y descodifica una imagen; devuelve null si falta o esta rota. */
export async function imagen(nombre) {
  const u = url(nombre);
  if (!u) return null;
  const im = new Image();
  im.decoding = 'async';
  return new Promise((fin) => {
    im.onload = () => fin(im.naturalWidth ? im : null);
    im.onerror = () => fin(null);
    im.src = u;
  });
}

export async function bitmap(nombre, opciones) {
  const u = url(nombre);
  if (!u) return null;
  try {
    const r = await fetch(u);
    if (!r.ok) return null;
    const b = await r.blob();
    return await createImageBitmap(b, opciones);
  } catch { return null; }
}

/** Miniatura: el centro de la panoramica, que con este angulo casi no se deforma. */
const miniaturas = new Map();
let cola = Promise.resolve();
export function miniatura(estancia, estado) {
  const clave = `${estancia}_${estado}`;
  if (!miniaturas.has(clave)) {
    // de una en una: cada panoramica se descodifica entera y son grandes
    const p = cola.then(async () => {
      const b = await bitmap(`pano_${clave}.jpg`);
      if (!b) return null;
      const c = document.createElement('canvas');
      c.width = 288; c.height = 192;
      const w = b.width * 0.27, h = w * c.height / c.width;
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(b, (b.width - w) / 2, b.height * 0.52 - h / 2, w, h, 0, 0, c.width, c.height);
      b.close();
      return c.toDataURL('image/jpeg', 0.86);
    });
    cola = p.catch(() => null);
    miniaturas.set(clave, p);
  }
  return miniaturas.get(clave);
}
