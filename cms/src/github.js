/**
 * Publicación por la API de contenidos de GitHub (sin git CLI, sin servidor).
 * Token fine-grained con permiso Contents: read/write solo en el repo del sitio.
 * Pruebas: test/github.test.js
 */

export class ConflictoError extends Error {
  constructor(mensaje = 'El archivo cambió en el repositorio mientras lo editabas.') {
    super(mensaje);
    this.name = 'ConflictoError';
  }
}

const B64 = new TextEncoder().encode('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/');
// Tabla de 12 bits → 2 caracteres ASCII (little-endian en un Uint16).
const PARES = new Uint16Array(4096);
for (let i = 0; i < 4096; i++) PARES[i] = B64[i >> 6] | (B64[i & 63] << 8);
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Base64 de bytes → bytes ASCII, sin strings intermedios. Medido en V8:
 * ~2,4 ms de CPU por MiB (btoa por trozos cuesta ~12 ms/MiB). Es lo que
 * decide el tope de subida en el plan Free (10 ms de CPU por petición).
 */
export function base64Bytes(b) {
  const n = b.length;
  const out = new Uint8Array(Math.ceil(n / 3) * 4);
  const completos = Math.floor(n / 3);
  let i = 0;
  if (LITTLE) {
    const o16 = new Uint16Array(out.buffer, 0, completos * 2);
    for (let j = 0; j < completos * 2; i += 3) {
      const v = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
      o16[j++] = PARES[v >>> 12];
      o16[j++] = PARES[v & 4095];
    }
  } else {
    for (let k = 0; i < completos * 3; i += 3) {
      const v = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
      out[k++] = B64[v >>> 18];
      out[k++] = B64[(v >>> 12) & 63];
      out[k++] = B64[(v >>> 6) & 63];
      out[k++] = B64[v & 63];
    }
  }
  if (i < n) {
    const k = completos * 4;
    const v = (b[i] << 16) | ((i + 1 < n ? b[i + 1] : 0) << 8);
    out[k] = B64[v >>> 18];
    out[k + 1] = B64[(v >>> 12) & 63];
    out[k + 2] = i + 1 < n ? B64[(v >>> 6) & 63] : 61; // '='
    out[k + 3] = 61;
  }
  return out;
}

const deBase64 = (s) => Uint8Array.from(atob(String(s).replace(/\s/g, '')), (c) => c.charCodeAt(0));

export class GitHub {
  constructor({ token, repo, rama, fetch: fetchFn = fetch }) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo))) throw new Error('GITHUB_REPO debe ser "dueño/repo"');
    Object.assign(this, { token, repo, rama, fetchFn });
  }

  url(ruta) {
    return `https://api.github.com/repos/${this.repo}/contents/${ruta.split('/').map(encodeURIComponent).join('/')}`;
  }

  pedir(metodo, ruta, cuerpo) {
    const consulta = metodo === 'GET' ? `?ref=${encodeURIComponent(this.rama)}` : '';
    return this.fetchFn(this.url(ruta) + consulta, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${this.token}`,
        // "object": misma forma para archivo y carpeta; archivos de 1–100 MB sin contenido pero con sha
        Accept: 'application/vnd.github.object+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'doctorado-cms',
        ...(cuerpo && { 'Content-Type': 'application/json' }),
      },
      body: cuerpo,
    });
  }

  async error(res) {
    let mensaje = '';
    try {
      mensaje = (await res.json()).message ?? '';
    } catch {}
    if (res.status === 409 || (res.status === 422 && /sha/i.test(mensaje))) return new ConflictoError();
    return new Error(`GitHub respondió ${res.status}${mensaje ? `: ${mensaje.slice(0, 200)}` : ''}`);
  }

  /** Metadatos (y contenido base64 si ≤ 1 MB) o null si no existe. */
  async obtener(ruta) {
    const res = await this.pedir('GET', ruta);
    if (res.status === 404) return null;
    if (!res.ok) throw await this.error(res);
    return res.json();
  }

  async leerTexto(ruta) {
    const o = await this.obtener(ruta);
    if (!o) return null;
    if (o.type !== 'file' || o.encoding !== 'base64') throw new Error(`${ruta} no es un archivo de texto editable (¿más de 1 MB?)`);
    return { texto: new TextDecoder().decode(deBase64(o.content)), sha: o.sha };
  }

  async listar(carpeta) {
    const o = await this.obtener(carpeta);
    return o?.type === 'dir' ? o.entries : [];
  }

  /** Crea (sin sha) o actualiza (con el sha leído). Devuelve el sha del commit. */
  async escribir({ ruta, contenido, sha, mensaje, autor }) {
    const bytes = typeof contenido === 'string' ? new TextEncoder().encode(contenido) : contenido;
    const cabeza = JSON.stringify({ message: mensaje, branch: this.rama, author: autor, ...(sha && { sha }) });
    // El base64 va como bytes dentro de un Blob: ni un string gigante ni un segundo JSON.stringify
    const cuerpo = new Blob([`${cabeza.slice(0, -1)},"content":"`, base64Bytes(bytes), '"}']);
    const res = await this.pedir('PUT', ruta, cuerpo);
    if (!res.ok) throw await this.error(res);
    return (await res.json()).commit.sha;
  }

  async borrar({ ruta, sha, mensaje, autor }) {
    const res = await this.pedir('DELETE', ruta, JSON.stringify({ message: mensaje, branch: this.rama, sha, author: autor }));
    if (!res.ok) throw await this.error(res);
    return (await res.json()).commit.sha;
  }
}
