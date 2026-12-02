import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  base32,
  totp,
  verificarTotp,
  nuevoSecretoTotp,
  iguales,
  claves,
  cifrar,
  descifrar,
  crearSesion,
  leerSesion,
  firmar,
  verificarFirma,
} from '../src/seguridad.js';

// RFC 6238, apéndice B (SHA-1, 8 dígitos, secreto ASCII "12345678901234567890")
const SECRETO_RFC = new TextEncoder().encode('12345678901234567890');
const VECTORES = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

test('TOTP: vectores del RFC 6238', async () => {
  for (const [t, esperado] of VECTORES) {
    assert.equal(await totp(SECRETO_RFC, Math.floor(t / 30), 8), esperado, `T=${t}`);
  }
});

test('base32: ida y vuelta, ignora espacios y minúsculas', () => {
  const s = base32.codificar(SECRETO_RFC);
  assert.equal(s, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(base32.decodificar(s.toLowerCase().replace(/(.{4})/g, '$1 ')), SECRETO_RFC);
  assert.throws(() => base32.decodificar('A1!'), /base32/);
});

test('verificarTotp: ventana ±1 paso y anti-replay', async () => {
  const secreto = base32.codificar(SECRETO_RFC);
  const ahora = 1111111111 * 1000;
  const paso = Math.floor(1111111111 / 30);
  const codigo = (c) => totp(SECRETO_RFC, c, 6);

  assert.equal(await verificarTotp(secreto, await codigo(paso), { ahora }), paso);
  assert.equal(await verificarTotp(secreto, await codigo(paso - 1), { ahora }), paso - 1, 'reloj atrasado 30 s');
  assert.equal(await verificarTotp(secreto, await codigo(paso + 1), { ahora }), paso + 1, 'reloj adelantado 30 s');
  assert.equal(await verificarTotp(secreto, await codigo(paso + 2), { ahora }), null, 'fuera de ventana');
  assert.equal(await verificarTotp(secreto, await codigo(paso), { ahora, ultimo: paso }), null, 'ya usado');
  assert.equal(await verificarTotp(secreto, await codigo(paso - 1), { ahora, ultimo: paso }), null, 'anterior al último');
  assert.equal(await verificarTotp(secreto, '12a456', { ahora }), null);
  assert.equal(await verificarTotp(secreto, '', { ahora }), null);
});

test('nuevoSecretoTotp: 160 bits en base32', () => {
  const s = nuevoSecretoTotp();
  assert.match(s, /^[A-Z2-7]{32}$/);
  assert.notEqual(s, nuevoSecretoTotp());
});

test('iguales: comparación de tiempo constante tolera longitudes y tipos distintos', () => {
  assert.equal(iguales('abc', 'abc'), true);
  assert.equal(iguales('abc', 'abd'), false);
  assert.equal(iguales('abc', 'abcd'), false);
  assert.equal(iguales('', undefined), false);
});

const CLAVE = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

test('claves: exige al menos 32 bytes y deriva claves estables', async () => {
  await assert.rejects(claves(btoa('corta')), /32 bytes/);
  await assert.rejects(claves(''), /32 bytes/);
  assert.equal(await claves(CLAVE), await claves(CLAVE), 'cacheadas por isolate');
});

test('AES-GCM: ida y vuelta; alterar el sobre o cambiar el contexto falla', async () => {
  const { cifrado } = await claves(CLAVE);
  const sobre = await cifrar(cifrado, 'JBSWY3DPEHPK3PXP', 'ana@x.co');
  assert.doesNotMatch(sobre, /JBSWY3DP/, 'el secreto no queda en claro');
  assert.equal(await descifrar(cifrado, sobre, 'ana@x.co'), 'JBSWY3DPEHPK3PXP');
  assert.notEqual(sobre, await cifrar(cifrado, 'JBSWY3DPEHPK3PXP', 'ana@x.co'), 'IV aleatorio');

  // El sobre de ana no sirve para otro correo (contexto = dato autenticado)
  await assert.rejects(descifrar(cifrado, sobre, 'luis@x.co'));
  const [iv, ct] = sobre.split('.');
  const alterado = `${iv}.${ct.slice(0, -2)}${ct.at(-2) === 'A' ? 'B' : 'A'}${ct.at(-1)}`;
  await assert.rejects(descifrar(cifrado, alterado, 'ana@x.co'));
  await assert.rejects(descifrar(cifrado, 'basura', 'ana@x.co'));
});

test('firma HMAC: verifica la propia, rechaza alterada o basura', async () => {
  const { firma } = await claves(CLAVE);
  const f = await firmar(firma, 'csrf|ana@x.co|1');
  assert.equal(await verificarFirma(firma, 'csrf|ana@x.co|1', f), true);
  assert.equal(await verificarFirma(firma, 'csrf|ana@x.co|2', f), false);
  assert.equal(await verificarFirma(firma, 'csrf|ana@x.co|1', 'no-es-base64!!'), false);
  assert.equal(await verificarFirma(firma, 'csrf|ana@x.co|1', undefined), false);
});

test('sesión firmada: válida, atada al correo, alterada, inactiva y vencida', async () => {
  const { firma } = await claves(CLAVE);
  const lim = { inactividadMs: 1000, maximoMs: 5000 };
  const cookie = await crearSesion(firma, 'ana@x.co', 0);

  assert.deepEqual(await leerSesion(firma, cookie, 'ana@x.co', 900, lim), { c: 'ana@x.co', i: 0, t: 0 });
  assert.equal(await leerSesion(firma, cookie, 'luis@x.co', 900, lim), null, 'otro correo del JWT');
  assert.equal(await leerSesion(firma, cookie, 'ana@x.co', 1001, lim), null, 'inactiva');

  // Renovar en cada petición mantiene viva la sesión, hasta el tope absoluto
  let c = cookie;
  for (let t = 900; t < 5000; t += 900) {
    const s = await leerSesion(firma, c, 'ana@x.co', t, lim);
    assert.ok(s, `t=${t}`);
    c = await crearSesion(firma, 'ana@x.co', t, s.i);
  }
  assert.equal(await leerSesion(firma, c, 'ana@x.co', 5001, lim), null, 'tope absoluto');

  // Cambiar el contenido sin la clave invalida la firma
  const [datos, sello] = cookie.split('.');
  const falso = btoa(JSON.stringify({ c: 'ana@x.co', i: 0, t: 99_999 })).replace(/=+$/, '');
  assert.equal(await leerSesion(firma, `${falso}.${sello}`, 'ana@x.co', 100_000, lim), null);
  assert.equal(await leerSesion(firma, `${datos}.x${sello}`, 'ana@x.co', 10, lim), null);
  assert.equal(await leerSesion(firma, undefined, 'ana@x.co', 10, lim), null);
  assert.equal(await leerSesion(firma, 'sin-punto', 'ana@x.co', 10, lim), null);
});
