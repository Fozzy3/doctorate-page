// JWT de Cloudflare Access: se firma con una llave RSA generada aquí y los
// certificados se sirven con un fetch simulado. Sin red, sin bypass.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { validarJwtAccess } from '../src/access.js';
import { llavesAccess, firmarJwt, fetchDeCerts } from './utiles.js';

const AUD = 'aud-tag-de-la-app';
const AHORA = Date.UTC(2026, 10, 18, 15, 0, 0);
const s = Math.floor(AHORA / 1000);

let k1, k2;
before(async () => {
  [k1, k2] = await Promise.all([llavesAccess('k1'), llavesAccess('k2')]);
});

const reclamos = (equipo, extra = {}) => ({
  iss: `https://${equipo}.cloudflareaccess.com`,
  aud: [AUD],
  email: 'Ana@UDistrital.edu.co',
  iat: s - 10,
  nbf: s - 10,
  exp: s + 3600,
  ...extra,
});

/** Cada prueba usa su propio equipo: la caché de certificados es por equipo. */
async function validar(equipo, jwt, { publicas = [k1], contador, ahora = AHORA } = {}) {
  return validarJwtAccess(jwt, { equipo, aud: AUD, ahora, fetch: fetchDeCerts(equipo, publicas, contador) });
}

test('válido: devuelve los reclamos con el correo', async () => {
  const jwt = await firmarJwt(k1, reclamos('eq-valido'));
  const r = await validar('eq-valido', jwt);
  assert.equal(r.email, 'Ana@UDistrital.edu.co');
});

test('aud como cadena (no lista) también se acepta si coincide', async () => {
  const jwt = await firmarJwt(k1, reclamos('eq-aud-str', { aud: AUD }));
  assert.ok(await validar('eq-aud-str', jwt));
});

const RECHAZOS = [
  ['expirado', { exp: s - 1 }],
  ['sin exp', { exp: undefined }],
  ['nbf en el futuro', { nbf: s + 600 }],
  ['aud de otra app', { aud: ['otra-app'] }],
  ['iss de otro equipo', { iss: 'https://intruso.cloudflareaccess.com' }],
  ['iss con barra final', { iss: 'https://eq.cloudflareaccess.com/' }],
  ['sin correo (token de servicio)', { email: undefined }],
];
for (const [nombre, extra] of RECHAZOS) {
  test(`rechaza: ${nombre}`, async () => {
    const equipo = 'eq';
    const jwt = await firmarJwt(k1, reclamos(equipo, extra));
    await assert.rejects(validar(equipo, jwt));
  });
}

test('rechaza firma mala: firmado con otra llave pero declarando kid k1', async () => {
  const jwt = await firmarJwt({ ...k2, kid: 'k1' }, reclamos('eq-firma'));
  await assert.rejects(validar('eq-firma', jwt), /firma/);
});

test('rechaza payload alterado tras firmar', async () => {
  const jwt = await firmarJwt(k1, reclamos('eq-alterado'));
  const [h, , f] = jwt.split('.');
  const p = btoa(JSON.stringify(reclamos('eq-alterado', { email: 'intruso@x.co' }))).replace(/=+$/, '');
  await assert.rejects(validar('eq-alterado', `${h}.${p}.${f}`));
});

test('rechaza kid desconocido', async () => {
  const jwt = await firmarJwt(k2, reclamos('eq-kid'));
  await assert.rejects(validar('eq-kid', jwt, { publicas: [k1] }), /kid/);
});

test('rechaza alg distinto de RS256 (none, HS256)', async () => {
  const jwt = await firmarJwt(k1, reclamos('eq-alg'));
  const [, p, f] = jwt.split('.');
  for (const alg of ['none', 'HS256']) {
    const h = btoa(JSON.stringify({ alg, kid: 'k1', typ: 'JWT' })).replace(/=+$/, '');
    await assert.rejects(validar('eq-alg', `${h}.${p}.${f}`), /alg/);
  }
});

test('rechaza basura y ausencia de token', async () => {
  for (const malo of [undefined, '', 'a.b', 'a.b.c', '...']) await assert.rejects(validar('eq-basura', malo));
});

test('rechaza equipo mal configurado (no se arma una URL arbitraria)', async () => {
  const jwt = await firmarJwt(k1, reclamos('eq'));
  await assert.rejects(validarJwtAccess(jwt, { equipo: 'evil.com/x?', aud: AUD, ahora: AHORA, fetch: () => assert.fail('no debe pedir') }), /equipo/);
});

test('certificados en caché: dos validaciones, una sola descarga', async () => {
  const contador = { n: 0 };
  const jwt = await firmarJwt(k1, reclamos('eq-cache'));
  await validar('eq-cache', jwt, { contador });
  await validar('eq-cache', jwt, { contador });
  assert.equal(contador.n, 1);
});

test('rotación: un kid nuevo recarga los certificados (máximo una vez por minuto)', async () => {
  const contador = { n: 0 };
  await validar('eq-rota', await firmarJwt(k1, reclamos('eq-rota')), { publicas: [k1], contador });
  // Access publica k2 (y mantiene k1 un tiempo). Antes del minuto: no recarga
  const jwt2 = await firmarJwt(k2, reclamos('eq-rota'));
  await assert.rejects(validar('eq-rota', jwt2, { publicas: [k1, k2], contador, ahora: AHORA + 30_000 }), /kid/);
  assert.equal(contador.n, 1, 'kids inventados no fuerzan una descarga por petición');
  // Pasado el minuto: recarga y acepta
  assert.ok(await validar('eq-rota', jwt2, { publicas: [k1, k2], contador, ahora: AHORA + 61_000 }));
  assert.equal(contador.n, 2);
});
