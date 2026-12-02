/**
 * Seguridad del CMS solo con WebCrypto (corre igual en Workers y en Node 22):
 * TOTP RFC 6238, cifrado AES-GCM de los secretos TOTP, firma HMAC de la
 * sesión y del CSRF. Todo barato en CPU: el plan Free de Workers da 10 ms por
 * petición, así que aquí no hay hashes de contraseña (no hay contraseñas:
 * la identidad la pone Cloudflare Access).
 * Pruebas: test/seguridad.test.js
 */

const utf8 = (s) => new TextEncoder().encode(s);

export function aB64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function deB64url(texto) {
  const s = String(texto).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

/** Comparación de tiempo constante (la longitud sí se revela; aquí no importa). */
export function iguales(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ── TOTP (RFC 6238 sobre HOTP RFC 4226) ──────────────────────────────────────

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const base32 = {
  codificar(bytes) {
    let bits = 0;
    let valor = 0;
    let salida = '';
    for (const byte of bytes) {
      valor = ((valor << 8) | byte) & 0xffff;
      bits += 8;
      while (bits >= 5) {
        salida += ALFABETO[(valor >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) salida += ALFABETO[(valor << (5 - bits)) & 31];
    return salida;
  },
  decodificar(texto) {
    const limpio = String(texto).toUpperCase().replace(/[\s=]/g, '');
    let bits = 0;
    let valor = 0;
    const bytes = [];
    for (const c of limpio) {
      const i = ALFABETO.indexOf(c);
      if (i < 0) throw new Error('base32 inválido');
      valor = ((valor << 5) | i) & 0xffff;
      bits += 5;
      if (bits >= 8) {
        bytes.push((valor >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Uint8Array.from(bytes);
  },
};

const llaveHotp = (secreto) => crypto.subtle.importKey('raw', secreto, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);

async function hotp(llave, contador, digitos) {
  const mensaje = new Uint8Array(8);
  new DataView(mensaje.buffer).setBigUint64(0, BigInt(contador));
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', llave, mensaje));
  const o = h[h.length - 1] & 15;
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 10 ** digitos;
  return String(n).padStart(digitos, '0');
}

/** Código para un contador (paso de 30 s). `secreto` en bytes. */
export async function totp(secreto, contador, digitos = 6) {
  return hotp(await llaveHotp(secreto), contador, digitos);
}

export const nuevoSecretoTotp = () => base32.codificar(crypto.getRandomValues(new Uint8Array(20)));

/**
 * Devuelve el contador aceptado o null. Ventana ±1 paso (relojes desfasados
 * hasta 30 s). Anti-replay: el contador debe ser MAYOR que el último usado.
 */
export async function verificarTotp(secretoB32, codigo, { ahora = Date.now(), ultimo = -1 } = {}) {
  if (!/^\d{6}$/.test(String(codigo))) return null;
  const llave = await llaveHotp(base32.decodificar(secretoB32));
  const paso = Math.floor(ahora / 30_000);
  let aceptado = null;
  for (const c of [paso - 1, paso, paso + 1]) {
    if (iguales(await hotp(llave, c, 6), String(codigo)) && c > ultimo) aceptado = c;
  }
  return aceptado;
}

// ── Claves derivadas de CMS_CLAVE (HKDF) ────────────────────────────────────

const cacheClaves = new Map();

/** { cifrado: AES-GCM 256, firma: HMAC-SHA256 } derivadas de CMS_CLAVE (base64, ≥ 32 bytes). */
export async function claves(claveB64) {
  if (cacheClaves.has(claveB64)) return cacheClaves.get(claveB64);
  let crudo;
  try {
    crudo = deB64url(claveB64);
  } catch {
    crudo = new Uint8Array();
  }
  if (crudo.length < 32) throw new Error('CMS_CLAVE debe ser base64 de al menos 32 bytes (openssl rand -base64 32)');
  const base = await crypto.subtle.importKey('raw', crudo, 'HKDF', false, ['deriveKey']);
  const derivar = (info, algoritmo, usos) =>
    crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8(info) }, base, algoritmo, false, usos);
  const k = {
    cifrado: await derivar('cms/totp', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
    firma: await derivar('cms/sesion', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign', 'verify']),
  };
  cacheClaves.set(claveB64, k);
  return k;
}

// ── AES-GCM: `contexto` (el correo) va como dato autenticado ────────────────

export async function cifrar(clave, texto, contexto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(contexto) }, clave, utf8(texto));
  return `${aB64url(iv)}.${aB64url(new Uint8Array(ct))}`;
}

export async function descifrar(clave, sobre, contexto) {
  const [iv, ct] = String(sobre).split('.');
  if (!iv || !ct) throw new Error('Sobre cifrado inválido');
  const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64url(iv), additionalData: utf8(contexto) }, clave, deB64url(ct));
  return new TextDecoder().decode(claro);
}

// ── HMAC: sesión sin estado y CSRF ──────────────────────────────────────────

export async function firmar(clave, datos) {
  return aB64url(new Uint8Array(await crypto.subtle.sign('HMAC', clave, utf8(datos))));
}

/** crypto.subtle.verify compara en tiempo constante. */
export async function verificarFirma(clave, datos, firmaB64) {
  try {
    return await crypto.subtle.verify('HMAC', clave, deB64url(firmaB64), utf8(datos));
  } catch {
    return false;
  }
}

/** Cookie `datos.firma`; datos = {c: correo, i: emitida, t: último uso} en base64url. */
export async function crearSesion(clave, correo, ahora, emitida = ahora) {
  const datos = aB64url(utf8(JSON.stringify({ c: correo, i: emitida, t: ahora })));
  return `${datos}.${await firmar(clave, `sesion|${datos}`)}`;
}

/** Sesión válida para ESTE correo (el del JWT) o null. */
export async function leerSesion(clave, cookie, correo, ahora, { inactividadMs, maximoMs }) {
  const [datos, sello, sobra] = String(cookie ?? '').split('.');
  if (!datos || !sello || sobra !== undefined) return null;
  if (!(await verificarFirma(clave, `sesion|${datos}`, sello))) return null;
  let s;
  try {
    s = JSON.parse(new TextDecoder().decode(deB64url(datos)));
  } catch {
    return null;
  }
  if (s.c !== correo || !Number.isFinite(s.i) || !Number.isFinite(s.t)) return null;
  if (ahora - s.t > inactividadMs || ahora - s.i > maximoMs || s.t > ahora + 60_000) return null;
  return { c: s.c, i: s.i, t: s.t };
}
