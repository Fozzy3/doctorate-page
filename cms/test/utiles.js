// Dobles de prueba: llaves y JWT de Access, certificados, GitHub en memoria y
// D1 sobre node:sqlite. Solo para pruebas; nada de esto entra al código de producción.
import { DatabaseSync } from 'node:sqlite';

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };

/** Par de llaves RSA como las de Access, con su kid. */
export async function llavesAccess(kid) {
  const par = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', par.publicKey);
  return { kid, privada: par.privateKey, publicaJwk: { kid, kty: 'RSA', alg: 'RS256', use: 'sig', e: jwk.e, n: jwk.n } };
}

export async function firmarJwt({ kid, privada }, reclamos) {
  const h = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const p = b64url(JSON.stringify(reclamos));
  const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privada, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(firma))}`;
}

/** fetch que solo responde el endpoint de certificados del equipo. */
export function fetchDeCerts(equipo, publicas, contador) {
  return async (url) => {
    if (url !== `https://${equipo}.cloudflareaccess.com/cdn-cgi/access/certs`) throw new Error(`fetch inesperado: ${url}`);
    if (contador) contador.n++;
    return Response.json({ keys: publicas.map((k) => k.publicaJwk), public_cert: {}, public_certs: [] });
  };
}

/** Repositorio GitHub en memoria que imita la API de contenidos (incluye 409/422 por sha). */
export function githubFalso({ repo = 'org/sitio', rama = 'main', token = 'tok', archivos = {} } = {}) {
  const estado = new Map();
  const commits = [];
  const forzar = { estado: 0 };
  let n = 0;
  const nuevoSha = () => (++n).toString(16).padStart(40, '0');
  const poner = (ruta, c) => estado.set(ruta, { bytes: typeof c === 'string' ? Buffer.from(c) : Buffer.from(c), sha: nuevoSha() });
  for (const [r, c] of Object.entries(archivos)) poner(r, c);
  const prefijo = `/repos/${repo}/contents/`;

  async function fetch(url, init = {}) {
    const u = new URL(url);
    if (u.hostname !== 'api.github.com' || !u.pathname.startsWith(prefijo)) return null;
    const h = new Headers(init.headers);
    if (h.get('authorization') !== `Bearer ${token}`) return Response.json({ message: 'Bad credentials' }, { status: 401 });
    if (!h.get('user-agent')) return Response.json({ message: 'UA requerido' }, { status: 403 });
    const ruta = u.pathname.slice(prefijo.length).split('/').map(decodeURIComponent).join('/');
    const metodo = init.method ?? 'GET';

    if (metodo === 'GET') {
      if (u.searchParams.get('ref') !== rama) return Response.json({ message: 'No ref' }, { status: 404 });
      const f = estado.get(ruta);
      if (f) {
        const b64 = f.bytes.toString('base64').replace(/.{60}/g, '$&\n'); // GitHub parte el base64 en líneas
        return Response.json({ type: 'file', name: ruta.split('/').pop(), path: ruta, sha: f.sha, size: f.bytes.length, encoding: 'base64', content: b64 });
      }
      const hijos = [...estado.keys()].filter((k) => k.startsWith(`${ruta}/`) && !k.slice(ruta.length + 1).includes('/'));
      if (hijos.length)
        return Response.json({
          type: 'dir',
          path: ruta,
          entries: hijos.map((k) => ({ type: 'file', name: k.split('/').pop(), path: k, sha: estado.get(k).sha })),
        });
      return Response.json({ message: 'Not Found' }, { status: 404 });
    }

    const cuerpo = JSON.parse(await new Response(init.body).text());
    if (forzar.estado) {
      const s = forzar.estado;
      forzar.estado = 0;
      return Response.json({ message: 'forzado' }, { status: s });
    }
    if (cuerpo.branch !== rama) return Response.json({ message: 'Branch not found' }, { status: 404 });
    const actual = estado.get(ruta);
    if (actual && !cuerpo.sha) return Response.json({ message: 'Invalid request.\n\n"sha" wasn\'t supplied.' }, { status: 422 });
    if (actual && cuerpo.sha !== actual.sha)
      return Response.json({ message: `${ruta} does not match ${cuerpo.sha}` }, { status: 409 });

    const commit = { sha: nuevoSha(), message: cuerpo.message, author: cuerpo.author, ruta, metodo };
    if (metodo === 'DELETE') {
      if (!actual) return Response.json({ message: 'Not Found' }, { status: 404 });
      estado.delete(ruta);
      commits.push(commit);
      return Response.json({ content: null, commit: { sha: commit.sha } });
    }
    if (metodo === 'PUT') {
      poner(ruta, Buffer.from(cuerpo.content, 'base64'));
      commits.push(commit);
      return Response.json({ content: { sha: estado.get(ruta).sha }, commit: { sha: commit.sha } }, { status: actual ? 200 : 201 });
    }
    return Response.json({ message: 'Método' }, { status: 405 });
  }

  return {
    fetch,
    estado,
    commits,
    forzar,
    poner, // cambio ajeno: otra persona publica (nuevo sha)
    texto: (ruta) => (estado.has(ruta) ? estado.get(ruta).bytes.toString('utf8') : null),
    bytes: (ruta) => estado.get(ruta)?.bytes ?? null,
  };
}

/** Binding D1 mínimo (prepare/bind/first/run/all/batch) sobre node:sqlite en memoria. */
export function d1Falso() {
  const db = new DatabaseSync(':memory:');
  const sentencia = (sql, args = []) => ({
    bind: (...a) => sentencia(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => {
      const r = db.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
  });
  return {
    prepare: (sql) => sentencia(sql),
    batch: async (lista) => {
      const salida = [];
      for (const s of lista) salida.push(await s.run());
      return salida;
    },
    sqlite: db,
  };
}
