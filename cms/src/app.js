/**
 * CMS del sitio como Pages Function en /admin (functions/admin/*).
 *
 * Cada petición: JWT de Cloudflare Access válido → correo en CMS_EDITORES →
 * sesión del CMS (cookie HMAC, tras un código TOTP) → acción → API de GitHub.
 * Solo estándares web (WebCrypto, fetch, FormData): corre igual en Workers
 * (sin nodejs_compat) y en Node 22 para las pruebas.
 * Pruebas: test/app.test.js
 */
import { validarJwtAccess } from './access.js';
import { GitHub, ConflictoError } from './github.js';
import { claves, cifrar, descifrar, nuevoSecretoTotp, verificarTotp, crearSesion, leerSesion, firmar, verificarFirma } from './seguridad.js';
import * as estado from './estado.js';
import {
  COLECCIONES,
  RAIZ,
  EXT_IMAGENES,
  leerMarkdown,
  escribirMarkdown,
  aFormulario,
  deFormulario,
  aJson,
  slugValido,
  slugDe,
  rutaDentro,
  nombreArchivoSeguro,
  archivoPermitido,
} from './contenido.js';
import * as vista from './vistas.js';
import CSS from './estilos.js';

const MIN = 60_000;
const MiB = 1024 * 1024;

/**
 * Tope de subida. Lo decide la CPU, no la memoria: el plan Free de Workers da
 * 10 ms de CPU por petición y codificar en base64 cuesta ~2,4 ms/MiB (medido
 * en V8) más el parseo del multipart (~3 ms/MiB en total) → 3 MiB ≈ 9 ms.
 * Cubre el 95 % de los documentos actuales del sitio. Con Workers Paid puede
 * subir a 20 MiB (memoria: ~4,7 copias del archivo deben caber en 128 MB);
 * 25 MiB no cabe. Ver README → «Tope de subida».
 */
export const TOPE_SUBIDA = 3 * MiB;
const LIMITE_FORM = 2 * MiB;
const SESION = { inactividadMs: 30 * MIN, maximoMs: 12 * 60 * MIN };
const BLOQUEO_MS = 15 * MIN;

const COOKIE = '__Host-cms';
const ATRIBUTOS = 'Path=/; HttpOnly; Secure; SameSite=Strict';
const CABECERAS = {
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cache-Control': 'no-store',
};
const CONFIG = ['ACCESS_EQUIPO', 'ACCESS_AUD', 'CMS_EDITORES', 'CMS_CLAVE', 'CMS_DB', 'GITHUB_TOKEN', 'GITHUB_REPO', 'GITHUB_BRANCH'];
const MENSAJE_CONFLICTO =
  'Este contenido cambió desde que lo abriste (otra persona publicó). Tu versión NO se guardó: copia tu texto, recarga y aplícalo de nuevo.';

class HttpError extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

/** Punto de entrada de Pages Functions. */
export const onRequest = (contexto) => atender(contexto.request, contexto.env);

/**
 * @param {Request} request
 * @param {Record<string, any>} env
 * @param {{fetch?: typeof fetch, reloj?: () => number}} [deps] inyectables solo para pruebas
 */
export async function atender(request, env, { fetch: fetchFn = fetch, reloj = Date.now } = {}) {
  const ctx = { request, env, fetchFn, ahora: reloj(), url: new URL(request.url), setCookie: [] };
  try {
    return await rutear(ctx);
  } catch (e) {
    const codigo = e instanceof HttpError ? e.estado : 500;
    if (codigo === 500) console.error(e);
    return html(ctx, codigo, vista.error({ sesion: ctx.vistaSesion, mensaje: codigo === 500 ? 'Error interno. Revisa los registros de la función.' : e.message }));
  }
}

// ── Respuestas ──────────────────────────────────────────────────────────────

function html(ctx, codigo, cuerpo, tipo = 'text/html; charset=utf-8') {
  const h = new Headers({ ...CABECERAS, 'Content-Type': tipo });
  for (const c of ctx.setCookie) h.append('Set-Cookie', c);
  return new Response(cuerpo, { status: codigo, headers: h });
}

function redirigir(ctx, destino) {
  const h = new Headers({ ...CABECERAS, Location: destino });
  for (const c of ctx.setCookie) h.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers: h });
}

const auditar = (ctx, accion, archivo = null, detalle = null) =>
  estado.auditar(ctx.env.CMS_DB, { fecha: new Date(ctx.ahora).toISOString(), correo: ctx.correo, ip: ctx.ip, accion, archivo, detalle });

const hoy = (ctx) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(ctx.ahora);

function cookies(request) {
  const mapa = {};
  for (const par of (request.headers.get('Cookie') ?? '').split(';')) {
    const i = par.indexOf('=');
    if (i > 0) mapa[par.slice(0, i).trim()] = par.slice(i + 1).trim();
  }
  return mapa;
}

async function leerFormulario(request) {
  if (!String(request.headers.get('Content-Type')).startsWith('application/x-www-form-urlencoded'))
    throw new HttpError(415, 'Tipo de envío no admitido.');
  if (Number(request.headers.get('Content-Length') ?? 0) > LIMITE_FORM) throw new HttpError(413, 'El envío es demasiado grande.');
  const texto = await request.text();
  if (texto.length > LIMITE_FORM) throw new HttpError(413, 'El envío es demasiado grande.');
  return Object.fromEntries(new URLSearchParams(texto));
}

/** Escrituras: el Origin (o el Referer) debe ser este mismo sitio. */
function verificarOrigen(ctx) {
  let origen = ctx.request.headers.get('Origin');
  if (!origen) {
    try {
      origen = new URL(ctx.request.headers.get('Referer')).origin;
    } catch {}
  }
  if (!origen || origen !== ctx.url.origin) throw new HttpError(403, 'Solicitud de un origen no permitido.');
}

async function exigirCsrf(ctx, token) {
  if (!(await verificarFirma(ctx.k.firma, `csrf|${ctx.sesion.c}|${ctx.sesion.i}`, token)))
    throw new HttpError(403, 'El formulario expiró. Recarga la página.');
}

// ── Enrutador ───────────────────────────────────────────────────────────────

async function rutear(ctx) {
  const { request, env, url, ahora } = ctx;
  const faltan = CONFIG.filter((k) => !env[k]);
  if (faltan.length) throw new HttpError(503, `CMS sin configurar: faltan ${faltan.join(', ')}.`);

  // 1. Identidad: JWT de Cloudflare Access, validado aquí en cada petición
  let reclamos;
  try {
    reclamos = await validarJwtAccess(request.headers.get('Cf-Access-Jwt-Assertion'), {
      equipo: env.ACCESS_EQUIPO,
      aud: env.ACCESS_AUD,
      ahora,
      fetch: ctx.fetchFn,
    });
  } catch (e) {
    console.log(`Access rechazó la petición: ${e.message}`);
    return html(ctx, 403, vista.denegado({ mensaje: 'Esta sección requiere iniciar sesión con Cloudflare Access desde la dirección oficial del sitio.' }));
  }
  ctx.correo = reclamos.email.toLowerCase();
  ctx.ip = request.headers.get('CF-Connecting-IP') ?? '?';

  // 2. Lista blanca de editores (además de la política de Access)
  let editores;
  try {
    editores = Object.fromEntries(Object.entries(JSON.parse(env.CMS_EDITORES)).map(([c, n]) => [c.toLowerCase(), String(n)]));
  } catch {
    throw new HttpError(503, 'CMS_EDITORES no es un JSON válido ({"correo": "Nombre"}).');
  }
  ctx.nombre = editores[ctx.correo];
  if (!ctx.nombre) return html(ctx, 403, vista.denegado({ mensaje: `Tu correo (${ctx.correo}) no está autorizado para editar el sitio.` }));

  const ruta = url.pathname.replace(/\/+$/, '');
  if (ruta === '/admin/admin.css') return html(ctx, 200, CSS, 'text/css; charset=utf-8');

  const post = request.method === 'POST';
  if (!post && request.method !== 'GET') throw new HttpError(405, 'Método no permitido.');
  if (post) verificarOrigen(ctx);
  ctx.k = await claves(env.CMS_CLAVE);

  // 3. Segundo factor
  if (ruta === '/admin/entrar') return post ? postEntrar(ctx) : getEntrar(ctx);

  const s = await leerSesion(ctx.k.firma, cookies(request)[COOKIE], ctx.correo, ahora, SESION);
  if (!s) return redirigir(ctx, '/admin/entrar');
  ctx.sesion = s;
  ctx.vistaSesion = { nombre: ctx.nombre, csrf: await firmar(ctx.k.firma, `csrf|${s.c}|${s.i}`) };
  ctx.setCookie.push(`${COOKIE}=${await crearSesion(ctx.k.firma, ctx.correo, ahora, s.i)}; ${ATRIBUTOS}`); // renueva la inactividad
  ctx.gh = new GitHub({ token: env.GITHUB_TOKEN, repo: env.GITHUB_REPO, rama: env.GITHUB_BRANCH, fetch: ctx.fetchFn });

  // 4. Contenido
  let seg;
  try {
    seg = ruta.split('/').slice(2).map(decodeURIComponent);
  } catch {
    throw new HttpError(404, 'No existe.');
  }
  if (seg.length === 0) return redirigir(ctx, '/admin/c/paginas');

  if (seg[0] === 'salir' && seg.length === 1 && post) {
    await exigirCsrf(ctx, (await leerFormulario(request)).csrf);
    await auditar(ctx, 'salir');
    ctx.setCookie = [`${COOKIE}=; ${ATRIBUTOS}; Max-Age=0`];
    return redirigir(ctx, '/cdn-cgi/access/logout'); // cierra también la sesión de Access
  }
  if (seg[0] === 'archivos' && seg.length === 1)
    return post ? subir(ctx) : html(ctx, 200, vista.archivos({ sesion: ctx.vistaSesion, topeMb: TOPE_SUBIDA / MiB }));

  if (seg[0] === 'c' && Object.hasOwn(COLECCIONES, seg[1] ?? '')) {
    const col = seg[1];
    const spec = COLECCIONES[col];
    if (seg.length === 2 && !post) return listar(ctx, col);
    if (seg.length === 3 && seg[2] === 'nuevo' && spec.crear) {
      if (post) return guardar(ctx, col, null);
      return html(ctx, 200, vista.editar({ sesion: ctx.vistaSesion, col, nuevo: true, modo: spec.formato, valores: valoresDe(spec, spec.formato, null), sha: '' }));
    }
    if (seg.length >= 3 && slugValido(seg[2])) {
      if (seg.length === 4 && seg[3] === 'borrar' && post) return borrar(ctx, col, seg[2]);
      if (seg.length === 3) return post ? guardar(ctx, col, seg[2]) : abrir(ctx, col, seg[2]);
    }
  }
  throw new HttpError(404, 'No existe.');
}

// ── Segundo factor (TOTP) ───────────────────────────────────────────────────

const uriTotp = (correo, secreto) =>
  `otpauth://totp/${encodeURIComponent(`Doctorado CMS:${correo}`)}?secret=${secreto}&issuer=${encodeURIComponent('Doctorado CMS')}&algorithm=SHA1&digits=6&period=30`;

async function getEntrar(ctx) {
  const db = ctx.env.CMS_DB;
  let fila = await estado.editor(db, ctx.correo);
  if (!fila) {
    // Primer ingreso: secreto nuevo, cifrado y atado al correo, pendiente de confirmar
    await estado.crearEditor(db, ctx.correo, await cifrar(ctx.k.cifrado, nuevoSecretoTotp(), ctx.correo), new Date(ctx.ahora).toISOString());
    fila = await estado.editor(db, ctx.correo);
  }
  const csrf = await firmar(ctx.k.firma, `entrar|${ctx.correo}`);
  if (fila.confirmado) return html(ctx, 200, vista.entrar({ csrf, correo: ctx.correo }));
  const secreto = await descifrar(ctx.k.cifrado, fila.secreto, ctx.correo);
  return html(ctx, 200, vista.enrolar({ csrf, correo: ctx.correo, secreto, uri: uriTotp(ctx.correo, secreto) }));
}

async function postEntrar(ctx) {
  const db = ctx.env.CMS_DB;
  const form = await leerFormulario(ctx.request);
  if (!(await verificarFirma(ctx.k.firma, `entrar|${ctx.correo}`, form.csrf))) throw new HttpError(403, 'El formulario expiró. Recarga la página.');
  const fila = await estado.editor(db, ctx.correo);
  if (!fila) return redirigir(ctx, '/admin/entrar');

  const secreto = await descifrar(ctx.k.cifrado, fila.secreto, ctx.correo);
  const repintar = (codigo, error) =>
    html(
      ctx,
      codigo,
      fila.confirmado
        ? vista.entrar({ csrf: form.csrf, correo: ctx.correo, error })
        : vista.enrolar({ csrf: form.csrf, correo: ctx.correo, error, secreto, uri: uriTotp(ctx.correo, secreto) })
    );

  if (fila.bloqueado_hasta > ctx.ahora) {
    await auditar(ctx, 'totp-bloqueado');
    return repintar(429, 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.');
  }
  const contador = await verificarTotp(secreto, String(form.codigo ?? '').replace(/\s/g, ''), { ahora: ctx.ahora, ultimo: fila.ultimo });
  if (contador === null || !(await estado.aceptarCodigo(db, ctx.correo, contador))) {
    await estado.registrarFallo(db, ctx.correo, ctx.ahora + BLOQUEO_MS);
    await auditar(ctx, 'totp-fallido');
    return repintar(401, 'Código incorrecto o ya usado. Espera el siguiente código de la app.');
  }
  await auditar(ctx, fila.confirmado ? 'entrar' : 'enrolar');
  ctx.setCookie.push(`${COOKIE}=${await crearSesion(ctx.k.firma, ctx.correo, ctx.ahora)}; ${ATRIBUTOS}`);
  return redirigir(ctx, '/admin/');
}

// ── Contenido ───────────────────────────────────────────────────────────────

const extensiones = (spec) => (spec.formato === 'md' ? ['.md', '.mdx'] : ['.json']);
const autor = (ctx) => ({ name: ctx.nombre, email: ctx.correo });
const etiquetaDe = (slug) => slug.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** { rel, ext, texto, sha } del archivo de esa entrada, o null. */
async function archivoDe(ctx, col, slug) {
  const spec = COLECCIONES[col];
  for (const ext of extensiones(spec)) {
    const rel = `${spec.dir}/${slug}${ext}`;
    const r = await ctx.gh.leerTexto(rel);
    if (r) return { rel, ext, ...r };
  }
  return null;
}

/** ¿La dirección ya está tomada? Páginas y perfiles comparten la raíz /<slug>/. */
async function ocupado(ctx, col, slug) {
  const rutas = (RAIZ.includes(col) ? RAIZ : [col]).flatMap((c) => extensiones(COLECCIONES[c]).map((ext) => `${COLECCIONES[c].dir}/${slug}${ext}`));
  return (await Promise.all(rutas.map((r) => ctx.gh.obtener(r)))).some(Boolean);
}

async function listar(ctx, col) {
  const spec = COLECCIONES[col];
  const q = ctx.url.searchParams.get('q') ?? '';
  const plano = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  // ponytail: la API de contenidos lista nombres, no títulos (leer cada archivo pasaría las 50 subpeticiones del plan Free)
  const entradas = (await ctx.gh.listar(spec.dir))
    .filter((e) => e.type === 'file' && extensiones(spec).some((x) => e.name.endsWith(x)))
    .map((e) => {
      const slug = e.name.replace(/\.(mdx?|json)$/, '');
      return { slug, etiqueta: etiquetaDe(slug), mdx: e.name.endsWith('.mdx') };
    })
    .filter((e) => !q || plano(`${e.etiqueta} ${e.slug}`).includes(plano(q)))
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
  const mensaje = ctx.url.searchParams.get('borrado') ? 'Borrado y publicado.' : '';
  return html(ctx, 200, vista.lista({ sesion: ctx.vistaSesion, col, entradas, q, mensaje }));
}

/** Modo del editor: formulario (md/json) o texto crudo (MDX o frontmatter no plano). */
function modoDe(spec, ext, texto) {
  if (spec.formato === 'json') return 'json';
  return ext === '.mdx' || (texto !== null && !leerMarkdown(texto)) ? 'crudo' : 'md';
}

function valoresDe(spec, modo, texto) {
  if (modo === 'crudo') return { crudo: texto ?? '' };
  if (modo === 'json') return aFormulario(texto ? JSON.parse(texto) : {}, spec.campos);
  const md = texto ? leerMarkdown(texto) : null;
  const v = Object.fromEntries(spec.campos.map((c) => [c.clave, md?.datos[c.clave] ?? '']));
  v.cuerpo = md ? md.cuerpo.replace(/^\n/, '') : '';
  return v;
}

const normalizar = (s) => String(s ?? '').replace(/\r\n?/g, '\n');
const conSalto = (s) => (s.endsWith('\n') ? s : `${s}\n`);

/** Formulario → contenido del archivo. `actual` = texto vigente (o null si es nuevo). */
function construir(ctx, spec, modo, form, actual) {
  if (modo === 'crudo') {
    const crudo = conSalto(normalizar(form.crudo));
    if (!/^---\n[\s\S]*?\n---\n/.test(crudo))
      return { errores: [{ clave: 'crudo', mensaje: 'El archivo debe empezar con el bloque --- … --- del encabezado.' }] };
    return { contenido: crudo, errores: [] };
  }
  if (modo === 'json') {
    const { obj, errores } = deFormulario(form, spec.campos, actual ? JSON.parse(actual) : {});
    return { contenido: aJson(obj), errores };
  }
  // md: frontmatter de una línea por campo → sin saltos dentro de los valores
  const md = actual ? leerMarkdown(actual) : null;
  const planos = Object.fromEntries(spec.campos.map((c) => [c.clave, c.hoy ? hoy(ctx) : String(form[c.clave] ?? '').replace(/\s*\r?\n\s*/g, ' ')]));
  const { obj, errores } = deFormulario(planos, spec.campos, md?.datos ?? {});
  return { contenido: escribirMarkdown(obj, conSalto(normalizar(form.cuerpo)), md?.fm), errores };
}

async function abrir(ctx, col, slug) {
  const spec = COLECCIONES[col];
  const a = await archivoDe(ctx, col, slug);
  if (!a) throw new HttpError(404, 'Ese contenido no existe.');
  const modo = modoDe(spec, a.ext, a.texto);
  const p = ctx.url.searchParams.get('publicado') ?? '';
  const mensaje = /^[0-9a-f]{7}$/.test(p)
    ? `Publicado (cambio ${p}). El sitio se actualiza en unos minutos.`
    : p === 'sin-cambios'
      ? 'No había cambios que publicar.'
      : '';
  return html(ctx, 200, vista.editar({ sesion: ctx.vistaSesion, col, slug, modo, valores: valoresDe(spec, modo, a.texto), sha: a.sha, mensaje }));
}

async function guardar(ctx, col, slugUrl) {
  const spec = COLECCIONES[col];
  const nuevo = slugUrl === null;
  const form = await leerFormulario(ctx.request);
  await exigirCsrf(ctx, form.csrf);

  let slug = slugUrl;
  let actual = null;
  if (nuevo) slug = String(form.slug ?? '').trim() || slugDe(form[spec.etiqueta] ?? '');
  else {
    actual = await archivoDe(ctx, col, slug);
    if (!actual) throw new HttpError(404, 'Ese contenido no existe.');
  }
  const modo = nuevo ? spec.formato : modoDe(spec, actual.ext, actual.texto);
  const rel = nuevo ? `${spec.dir}/${slug}.${spec.formato}` : actual.rel;
  const repintar = (codigo, extra) =>
    html(ctx, codigo, vista.editar({ sesion: ctx.vistaSesion, col, slug: nuevo ? '' : slug, nuevo, modo, valores: form, sha: form.sha, ...extra }));

  if (nuevo && !slugValido(slug)) return repintar(422, { errores: [{ clave: 'slug', mensaje: 'Dirección: usa solo minúsculas, números y guiones.' }] });
  if (!nuevo && actual.sha !== form.sha) {
    await auditar(ctx, 'conflicto', rel);
    return repintar(409, { error: MENSAJE_CONFLICTO });
  }
  const { contenido, errores } = construir(ctx, spec, modo, form, actual?.texto ?? null);
  if (errores.length) return repintar(422, { errores });
  if (!nuevo && contenido === actual.texto) return redirigir(ctx, `/admin/c/${col}/${slug}?publicado=sin-cambios`);
  const yaExiste = { errores: [{ clave: 'slug', mensaje: `La dirección /${slug}/ ya existe en el sitio (página o perfil). Elige otra.` }] };
  if (nuevo && (await ocupado(ctx, col, slug))) return repintar(422, yaExiste);

  try {
    const commit = await ctx.gh.escribir({ ruta: rel, contenido, sha: actual?.sha, mensaje: `cms: ${nuevo ? 'crear' : 'editar'} ${rel}`, autor: autor(ctx) });
    await auditar(ctx, nuevo ? 'crear' : 'editar', rel, commit);
    return redirigir(ctx, `/admin/c/${col}/${slug}?publicado=${commit.slice(0, 7)}`);
  } catch (e) {
    if (e instanceof ConflictoError) {
      await auditar(ctx, 'conflicto', rel);
      return nuevo ? repintar(422, yaExiste) : repintar(409, { error: MENSAJE_CONFLICTO });
    }
    console.error(e);
    return repintar(502, { error: `${e.message} Tu texto sigue en el formulario.` });
  }
}

async function borrar(ctx, col, slug) {
  if (!COLECCIONES[col].borrar) throw new HttpError(404, 'No disponible.');
  const form = await leerFormulario(ctx.request);
  await exigirCsrf(ctx, form.csrf);
  if (form.confirmar !== 'si') throw new HttpError(422, 'Marca la confirmación para borrar.');
  const a = await archivoDe(ctx, col, slug);
  if (!a) throw new HttpError(404, 'Ese contenido no existe.');
  if (a.sha !== form.sha) throw new HttpError(409, MENSAJE_CONFLICTO);
  try {
    await ctx.gh.borrar({ ruta: a.rel, sha: a.sha, mensaje: `cms: borrar ${a.rel}`, autor: autor(ctx) });
  } catch (e) {
    if (e instanceof ConflictoError) throw new HttpError(409, MENSAJE_CONFLICTO);
    throw e;
  }
  await auditar(ctx, 'borrar', a.rel);
  return redirigir(ctx, `/admin/c/${col}?borrado=${slug}`);
}

// ── Archivos ────────────────────────────────────────────────────────────────

const DESTINOS = {
  documentos: null, // public/documentos/AAAA/MM/
  imagenes: 'public/images',
  'imagenes-docentes': 'public/images/docentes',
  'imagenes-estudiantes': 'public/images/estudiantes',
  'imagenes-grupos': 'public/images/grupos',
};

async function subir(ctx) {
  const topeMb = TOPE_SUBIDA / MiB;
  const valores = {};
  const fallo = (codigo, error) => html(ctx, codigo, vista.archivos({ sesion: ctx.vistaSesion, error, valores, topeMb }));
  const demasiado = `El archivo pasa de ${topeMb} MB. Comprímelo (p. ej. «Reducir tamaño» al exportar el PDF) o pide que lo suban por git.`;

  // Cortar antes de leer el cuerpo: no gastar memoria ni CPU en algo que se va a rechazar
  if (Number(ctx.request.headers.get('Content-Length') ?? 0) > TOPE_SUBIDA + 64 * 1024) return fallo(413, demasiado);
  if (!String(ctx.request.headers.get('Content-Type')).startsWith('multipart/form-data')) throw new HttpError(415, 'Tipo de envío no admitido.');
  const fd = await ctx.request.formData();
  await exigirCsrf(ctx, fd.get('csrf'));
  valores.destino = String(fd.get('destino') ?? '');
  valores.reemplazar = String(fd.get('reemplazar') ?? '').trim();

  const archivo = fd.get('archivo');
  if (!archivo || typeof archivo === 'string' || !archivo.size) return fallo(422, 'Elige un archivo.');
  if (archivo.size > TOPE_SUBIDA) return fallo(413, demasiado);
  const bytes = new Uint8Array(await archivo.arrayBuffer());

  let rel;
  const reemplazo = Boolean(valores.reemplazar);
  if (reemplazo) {
    if (fd.get('confirmar') !== 'si') return fallo(422, 'Marca la confirmación para reemplazar un archivo existente.');
    const m = valores.reemplazar.match(/^\/(documentos|images)\/(.+)$/);
    try {
      rel = rutaDentro(`public/${m[1]}`, decodeURIComponent(m[2]));
    } catch {
      return fallo(422, 'La dirección a reemplazar debe ser /documentos/… o /images/… de un archivo existente.');
    }
    if (!archivoPermitido(rel, bytes)) return fallo(422, 'El archivo nuevo no es del mismo tipo que el que vas a reemplazar.');
  } else {
    if (!Object.hasOwn(DESTINOS, valores.destino)) return fallo(422, 'Elige dónde va el archivo.');
    const nombre = nombreArchivoSeguro(archivo.name);
    if (!nombre) return fallo(422, 'Tipo de archivo no permitido. Usa PDF, DOCX, XLSX, PNG, JPG o WEBP.');
    if (valores.destino !== 'documentos' && !EXT_IMAGENES.includes(nombre.split('.').pop()))
      return fallo(422, 'Ese destino es solo para imágenes (PNG, JPG o WEBP).');
    if (!archivoPermitido(nombre, bytes)) return fallo(422, 'El contenido del archivo no corresponde a su extensión.');
    const [anio, mes] = hoy(ctx).split('-');
    rel = `${DESTINOS[valores.destino] ?? `public/documentos/${anio}/${mes}`}/${nombre}`;
  }

  const existente = await ctx.gh.obtener(rel);
  if (reemplazo && !existente) return fallo(422, 'No existe un archivo en esa dirección.');
  const ocupadoMsg = `Ya existe un archivo con ese nombre (/${rel.replace(/^public\//, '')}). Cámbiale el nombre; si es un formato vivo, usa «Reemplazar».`;
  if (!reemplazo && existente) return fallo(409, ocupadoMsg);

  try {
    await ctx.gh.escribir({ ruta: rel, contenido: bytes, sha: existente?.sha, mensaje: `cms: ${reemplazo ? 'reemplazar' : 'subir'} ${rel}`, autor: autor(ctx) });
  } catch (e) {
    if (e instanceof ConflictoError) return fallo(409, reemplazo ? MENSAJE_CONFLICTO : ocupadoMsg);
    throw e;
  }
  await auditar(ctx, reemplazo ? 'reemplazar' : 'subir', rel);
  const url = encodeURI(`/${rel.replace(/^public\//, '')}`);
  return html(ctx, 200, vista.archivos({ sesion: ctx.vistaSesion, subido: { url, nombre: rel.split('/').pop() }, topeMb }));
}
