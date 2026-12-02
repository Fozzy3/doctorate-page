/**
 * Validación del JWT de Cloudflare Access (cabecera Cf-Access-Jwt-Assertion).
 * La función lo valida ella misma en CADA petición: así el CMS queda cerrado
 * también en *.pages.dev y en los previews, que Access no cubre por sí solo.
 *
 * - RS256 solamente (nada de alg del token: evita confusión de algoritmo).
 * - Llave elegida por `kid` desde https://<equipo>.cloudflareaccess.com/cdn-cgi/access/certs
 *   (URL fija por configuración, nunca tomada del token). Caché por isolate;
 *   un kid desconocido recarga como mucho una vez por minuto (rotación cada
 *   6 semanas; la llave anterior sigue válida 7 días).
 * - iss exacto, aud contiene el AUD tag de la app, exp futuro, nbf no futuro.
 * Pruebas: test/access.test.js
 */
import { deB64url } from './seguridad.js';

const TTL = 60 * 60_000; // recargar certificados cada hora
const ESPERA_KID = 60_000; // un kid desconocido no recarga más de una vez por minuto
const HOLGURA_S = 30; // desfase de reloj tolerado en nbf

const cache = new Map(); // equipo → { llaves: Map<kid, CryptoKey>, cargado }

const json = (parte) => JSON.parse(new TextDecoder().decode(deB64url(parte)));

async function cargar(equipo, ahora, fetchFn) {
  const res = await fetchFn(`https://${equipo}.cloudflareaccess.com/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`certificados de Access: HTTP ${res.status}`);
  const { keys = [] } = await res.json();
  const llaves = new Map();
  for (const k of keys) {
    if (k.kty !== 'RSA' || !k.kid) continue;
    llaves.set(
      k.kid,
      await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    );
  }
  const entrada = { llaves, cargado: ahora };
  cache.set(equipo, entrada);
  return entrada;
}

async function llaveDe(equipo, kid, ahora, fetchFn) {
  let e = cache.get(equipo);
  if (!e || ahora - e.cargado > TTL || (!e.llaves.has(kid) && ahora - e.cargado > ESPERA_KID)) {
    e = await cargar(equipo, ahora, fetchFn);
  }
  const llave = e.llaves.get(kid);
  if (!llave) throw new Error('kid desconocido');
  return llave;
}

/**
 * @returns {Promise<object>} reclamos del token (con `email`); lanza si no es válido
 */
export async function validarJwtAccess(jwt, { equipo, aud, ahora = Date.now(), fetch: fetchFn = fetch }) {
  if (!/^[a-z0-9-]+$/.test(String(equipo))) throw new Error('equipo de Access mal configurado');
  if (!aud) throw new Error('AUD de Access sin configurar');
  const partes = String(jwt ?? '').split('.');
  if (partes.length !== 3 || partes.some((p) => !p)) throw new Error('JWT mal formado');

  let cabecera;
  let reclamos;
  try {
    cabecera = json(partes[0]);
    reclamos = json(partes[1]);
  } catch {
    throw new Error('JWT mal formado');
  }
  if (cabecera.alg !== 'RS256') throw new Error('alg no permitido');

  const llave = await llaveDe(equipo, cabecera.kid, ahora, fetchFn);
  const valida = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    llave,
    deB64url(partes[2]),
    new TextEncoder().encode(`${partes[0]}.${partes[1]}`)
  );
  if (!valida) throw new Error('firma inválida');

  const s = Math.floor(ahora / 1000);
  if (reclamos.iss !== `https://${equipo}.cloudflareaccess.com`) throw new Error('iss inválido');
  if (!(Array.isArray(reclamos.aud) ? reclamos.aud : [reclamos.aud]).includes(aud)) throw new Error('aud inválido');
  if (typeof reclamos.exp !== 'number' || reclamos.exp <= s) throw new Error('JWT vencido');
  if (typeof reclamos.nbf === 'number' && reclamos.nbf > s + HOLGURA_S) throw new Error('JWT aún no válido');
  if (typeof reclamos.email !== 'string' || !reclamos.email.includes('@')) throw new Error('JWT sin correo');
  return reclamos;
}
