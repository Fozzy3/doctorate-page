// Integración de la Pages Function de punta a punta: Access → TOTP → sesión →
// edición/subida → API de GitHub (simulada) → D1 (node:sqlite).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { atender, TOPE_SUBIDA } from '../src/app.js';
import { totp, base32 } from '../src/seguridad.js';
import { llavesAccess, firmarJwt, githubFalso, d1Falso } from './utiles.js';

const EQUIPO = 'doctorado-app';
const AUD = 'aud-cms';
const ORIGEN = 'https://www.ciber-ud.com';
const AHORA = Date.UTC(2026, 10, 18, 15, 0, 0); // 18-nov-2026, reloj fijo
const PASO = Math.floor(AHORA / 30_000);
const ANA = 'ana@udistrital.edu.co';
const LUIS = 'luis@udistrital.edu.co';

const NOTICIA = "---\ntitle: 'Hola'\ndescription: 'Resumen'\ndate: 2026-07-10\nimage: '/images/x.png'\n---\n\nCuerpo original.\n";

let llave, env, gh, fetchFalso;
const secretos = {};

before(async () => {
  llave = await llavesAccess('k1');
  gh = githubFalso({
    archivos: {
      'src/content/noticias/hola.md': NOTICIA,
      'src/content/paginas/inicio.md': "---\ntitle: 'Inicio'\ndescription: 'D'\nsection: 'programa'\n---\n\nX\n",
      'src/content/paginas/bloques.mdx': "---\ntitle: 'B'\ndescription: 'D'\nsection: 'programa'\n---\n\nimport X from 'y';\n",
      'src/content/docentes/ruiz-ana.json': JSON.stringify({ nombre: 'Ruiz Ana', correo: 'a@x', extra: [1] }, null, 2),
      'public/documentos/2026/01/formato.docx': Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]),
    },
  });
  fetchFalso = async (url, init) => {
    if (url === `https://${EQUIPO}.cloudflareaccess.com/cdn-cgi/access/certs`) return Response.json({ keys: [llave.publicaJwk] });
    const r = await gh.fetch(url, init);
    if (r) return r;
    throw new Error(`fetch inesperado: ${url}`);
  };
  env = {
    ACCESS_EQUIPO: EQUIPO,
    ACCESS_AUD: AUD,
    CMS_EDITORES: JSON.stringify({ [ANA]: 'Ana Ruiz', [LUIS]: 'Luis Pérez' }),
    CMS_CLAVE: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
    CMS_DB: d1Falso(),
    GITHUB_TOKEN: 'tok',
    GITHUB_REPO: 'org/sitio',
    GITHUB_BRANCH: 'main',
  };
});

const s = Math.floor(AHORA / 1000);
const jwtDe = (correo, extra = {}) =>
  firmarJwt(llave, { iss: `https://${EQUIPO}.cloudflareaccess.com`, aud: [AUD], email: correo, nbf: s - 5, exp: s + 3 * 3600, ...extra });

async function pedir(ruta, { metodo = 'GET', correo = ANA, jwt, cookie, form, multipart, origen = ORIGEN, host = ORIGEN, ahora = AHORA, entorno = env } = {}) {
  const headers = new Headers({ 'CF-Connecting-IP': '203.0.113.7' });
  const token = jwt === undefined ? await jwtDe(correo) : jwt;
  if (token) headers.set('Cf-Access-Jwt-Assertion', token);
  if (cookie) headers.set('Cookie', cookie);
  if (metodo === 'POST' && origen) headers.set('Origin', origen);
  let body;
  if (form) body = new URLSearchParams(form);
  if (multipart) body = multipart;
  const res = await atender(new Request(host + ruta, { method: metodo, headers, body, redirect: 'manual' }), entorno, {
    fetch: fetchFalso,
    reloj: () => ahora,
  });
  return { res, html: await res.text() };
}

const campo = (html, nombre) => html.match(new RegExp(`name="${nombre}" value="([^"]*)"`))?.[1];
const cookieDe = (res) => res.headers.getSetCookie().find((c) => c.startsWith('__Host-cms='))?.split(';')[0];
const codigo = async (correo, delta = 0) => totp(base32.decodificar(secretos[correo]), PASO + delta);
const filaDe = (correo) => env.CMS_DB.sqlite.prepare('SELECT * FROM editores WHERE correo = ?').get(correo);

async function entrar(correo, cod) {
  const { html } = await pedir('/admin/entrar', { correo });
  return pedir('/admin/entrar', { metodo: 'POST', correo, form: { csrf: campo(html, 'csrf'), codigo: cod } });
}

let sesion; // cookie de ana

// ── Cloudflare Access ───────────────────────────────────────────────────────

test('sin JWT de Access → 403 (también en *.pages.dev y previews)', async () => {
  for (const host of [ORIGEN, 'https://doctorado.pages.dev', 'https://abc123.doctorado.pages.dev']) {
    const { res } = await pedir('/admin/c/noticias', { jwt: null, host });
    assert.equal(res.status, 403, host);
  }
});

test('JWT de otra app, vencido o mal firmado → 403', async () => {
  for (const jwt of [await jwtDe(ANA, { aud: ['otra'] }), await jwtDe(ANA, { exp: s - 1 }), (await jwtDe(ANA)).slice(0, -4) + 'AAAA']) {
    assert.equal((await pedir('/admin/', { jwt })).res.status, 403);
  }
});

test('correo autenticado por Access pero fuera de CMS_EDITORES → 403', async () => {
  const { res, html } = await pedir('/admin/', { correo: 'intruso@gmail.com' });
  assert.equal(res.status, 403);
  assert.match(html, /no está autorizado/);
});

test('cabeceras de seguridad y CSS servido por la función', async () => {
  const { res } = await pedir('/admin/entrar');
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|script-src/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const css = await pedir('/admin/admin.css');
  assert.equal(css.res.status, 200);
  assert.match(css.res.headers.get('content-type'), /^text\/css/);
  assert.match(css.html, /--crimson/);
});

test('sin sesión del CMS → /admin/entrar', async () => {
  for (const ruta of ['/admin', '/admin/', '/admin/c/noticias', '/admin/archivos']) {
    const { res } = await pedir(ruta);
    assert.equal(res.status, 303, ruta);
    assert.equal(res.headers.get('location'), '/admin/entrar');
  }
});

// ── TOTP: enrolamiento, ingreso, anti-replay, bloqueo ───────────────────────

test('primer ingreso: enrolamiento con URI otpauth; el secreto queda cifrado en D1', async () => {
  const { res, html } = await pedir('/admin/entrar');
  assert.equal(res.status, 200);
  assert.match(html, /otpauth:\/\/totp\//);
  secretos[ANA] = html.match(/secret=([A-Z2-7]+)/)[1];
  const fila = filaDe(ANA);
  assert.equal(fila.confirmado, 0);
  assert.ok(!fila.secreto.includes(secretos[ANA]), 'secreto cifrado, no en claro');
  // Recargar muestra el MISMO secreto pendiente (no uno nuevo cada vez)
  assert.match((await pedir('/admin/entrar')).html, new RegExp(`secret=${secretos[ANA]}`));
});

test('código malo → 401; código correcto confirma, abre sesión y redirige', async () => {
  const malo = await entrar(ANA, '000000');
  assert.equal(malo.res.status, 401);
  assert.match(malo.html, /Código incorrecto/);

  const ok = await entrar(ANA, await codigo(ANA, -1));
  assert.equal(ok.res.status, 303);
  assert.equal(ok.res.headers.get('location'), '/admin/');
  const set = ok.res.headers.getSetCookie().find((c) => c.startsWith('__Host-cms='));
  for (const a of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(set.includes(a), a);
  sesion = cookieDe(ok.res);
  assert.equal(filaDe(ANA).confirmado, 1);
});

test('ya enrolado: nunca vuelve a mostrar el secreto', async () => {
  const { html } = await pedir('/admin/entrar');
  assert.doesNotMatch(html, /otpauth|secret=/);
  assert.ok(!html.includes(secretos[ANA]));
});

test('anti-replay: el mismo código no sirve dos veces', async () => {
  assert.equal((await entrar(ANA, await codigo(ANA, -1))).res.status, 401);
});

test('5 códigos malos bloquean 15 min aunque luego acierte', async () => {
  secretos[LUIS] = (await pedir('/admin/entrar', { correo: LUIS })).html.match(/secret=([A-Z2-7]+)/)[1];
  for (let i = 0; i < 5; i++) assert.equal((await entrar(LUIS, '111111')).res.status, 401, `intento ${i + 1}`);
  const r = await entrar(LUIS, await codigo(LUIS));
  assert.equal(r.res.status, 429);
  assert.match(r.html, /Demasiados intentos/);
});

test('la cookie de ana no sirve con el JWT de luis (sesión atada al correo)', async () => {
  const { res } = await pedir('/admin/c/noticias', { correo: LUIS, cookie: sesion });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/entrar');
});

test('POST de entrar sin Origin o con CSRF malo → 403', async () => {
  const { html } = await pedir('/admin/entrar');
  const form = { csrf: campo(html, 'csrf'), codigo: '123456' };
  assert.equal((await pedir('/admin/entrar', { metodo: 'POST', form, origen: null })).res.status, 403);
  assert.equal((await pedir('/admin/entrar', { metodo: 'POST', form, origen: 'https://malo.example' })).res.status, 403);
  assert.equal((await pedir('/admin/entrar', { metodo: 'POST', form: { ...form, csrf: 'x' } })).res.status, 403);
});

// ── Edición y publicación ───────────────────────────────────────────────────

test('lista de noticias con sesión y renovación de la cookie', async () => {
  const { res, html } = await pedir('/admin/c/noticias', { cookie: sesion });
  assert.equal(res.status, 200);
  assert.match(html, /href="\/admin\/c\/noticias\/hola"/);
  assert.ok(cookieDe(res), 'la sesión se renueva en cada petición');
});

test('editar noticia: sin CSRF 403; con CSRF hace PUT con sha, autor = editor y campos conservados', async () => {
  const { html } = await pedir('/admin/c/noticias/hola', { cookie: sesion });
  assert.match(html, /value="Hola"/);
  const form = {
    csrf: campo(html, 'csrf'),
    sha: campo(html, 'sha'),
    title: 'Hola editada',
    description: 'Resumen',
    date: '2026-07-10',
    image: '/images/x.png',
    imageAlt: '',
    cuerpo: 'Cuerpo nuevo.\r\n',
  };
  assert.equal((await pedir('/admin/c/noticias/hola', { metodo: 'POST', cookie: sesion, form: { ...form, csrf: 'malo' } })).res.status, 403);
  assert.equal((await pedir('/admin/c/noticias/hola', { metodo: 'POST', cookie: sesion, form, origen: 'https://malo.example' })).res.status, 403);

  const { res } = await pedir('/admin/c/noticias/hola', { metodo: 'POST', cookie: sesion, form });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/admin\/c\/noticias\/hola\?publicado=[0-9a-f]{7}$/);
  assert.equal(
    gh.texto('src/content/noticias/hola.md'),
    "---\ntitle: 'Hola editada'\ndescription: 'Resumen'\ndate: 2026-07-10\nimage: '/images/x.png'\n---\n\nCuerpo nuevo.\n"
  );
  const c = gh.commits.at(-1);
  assert.deepEqual(c.author, { name: 'Ana Ruiz', email: ANA });
  assert.equal(c.message, 'cms: editar src/content/noticias/hola.md');
});

test('conflicto: el archivo cambió desde que se abrió → 409, nada se publica y el texto vuelve', async () => {
  const { html } = await pedir('/admin/c/noticias/hola', { cookie: sesion });
  gh.poner('src/content/noticias/hola.md', NOTICIA.replace('Hola', 'Hola ajena'));
  const antes = gh.commits.length;
  const r = await pedir('/admin/c/noticias/hola', {
    metodo: 'POST',
    cookie: sesion,
    form: { csrf: campo(html, 'csrf'), sha: campo(html, 'sha'), title: 'Mi versión', description: 'R', date: '2026-07-10', cuerpo: 'Texto que no debe perderse' },
  });
  assert.equal(r.res.status, 409);
  assert.match(r.html, /cambió/);
  assert.match(r.html, /Texto que no debe perderse/);
  assert.equal(gh.commits.length, antes);
  assert.match(gh.texto('src/content/noticias/hola.md'), /Hola ajena/);
});

test('conflicto en carrera: GitHub responde 409 al PUT → 409 con el texto del editor', async () => {
  const { html } = await pedir('/admin/c/noticias/hola', { cookie: sesion });
  gh.forzar.estado = 409;
  const r = await pedir('/admin/c/noticias/hola', {
    metodo: 'POST',
    cookie: sesion,
    form: { csrf: campo(html, 'csrf'), sha: campo(html, 'sha'), title: 'Carrera', description: 'R', date: '2026-07-10', cuerpo: 'Texto de carrera' },
  });
  assert.equal(r.res.status, 409);
  assert.match(r.html, /Texto de carrera/);
});

test('crear noticia: slug del título y fecha sin comillas', async () => {
  const { html } = await pedir('/admin/c/noticias/nuevo', { cookie: sesion });
  const { res } = await pedir('/admin/c/noticias/nuevo', {
    metodo: 'POST',
    cookie: sesion,
    form: { csrf: campo(html, 'csrf'), slug: '', title: 'Convocatoria Becas 2027', description: 'R', date: '2026-11-18', cuerpo: 'Texto' },
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location').split('?')[0], '/admin/c/noticias/convocatoria-becas-2027');
  assert.match(gh.texto('src/content/noticias/convocatoria-becas-2027.md'), /^date: 2026-11-18$/m);
});

test('crear docente con la dirección de una página → 422 (comparten la raíz del sitio)', async () => {
  const { html } = await pedir('/admin/c/docentes/nuevo', { cookie: sesion });
  const r = await pedir('/admin/c/docentes/nuevo', { metodo: 'POST', cookie: sesion, form: { csrf: campo(html, 'csrf'), slug: 'inicio', nombre: 'Alguien' } });
  assert.equal(r.res.status, 422);
  assert.match(r.html, /ya existe/);
});

test('editar docente JSON: formato idéntico al repo y campos desconocidos intactos', async () => {
  const { html } = await pedir('/admin/c/docentes/ruiz-ana', { cookie: sesion });
  const { res } = await pedir('/admin/c/docentes/ruiz-ana', {
    metodo: 'POST',
    cookie: sesion,
    form: { csrf: campo(html, 'csrf'), sha: campo(html, 'sha'), nombre: 'Ruiz Ana', correo: 'nuevo@x' },
  });
  assert.equal(res.status, 303);
  assert.equal(gh.texto('src/content/docentes/ruiz-ana.json'), JSON.stringify({ nombre: 'Ruiz Ana', correo: 'nuevo@x', extra: [1] }, null, 2));
});

test('página MDX: se edita como texto completo', async () => {
  const { html } = await pedir('/admin/c/paginas/bloques', { cookie: sesion });
  assert.match(html, /name="crudo"/);
  assert.match(html, /import X from/);
});

test('rutas raras → 404', async () => {
  for (const ruta of ['/admin/c/secretos', '/admin/c/__proto__', '/admin/c/noticias/..%2F..%2Fpaginas%2Finicio', '/admin/c/noticias/NO_EXISTE', '/admin/c/noticias/no-existe']) {
    assert.equal((await pedir(ruta, { cookie: sesion })).res.status, 404, ruta);
  }
});

// ── Subidas ─────────────────────────────────────────────────────────────────

async function subir(nombre, contenido, extra = {}) {
  const { html } = await pedir('/admin/archivos', { cookie: sesion });
  const fd = new FormData();
  fd.set('csrf', campo(html, 'csrf'));
  fd.set('destino', extra.destino ?? 'documentos');
  for (const [k, v] of Object.entries(extra)) if (k !== 'destino') fd.set(k, v);
  fd.set('archivo', new Blob([contenido]), nombre);
  return pedir('/admin/archivos', { metodo: 'POST', cookie: sesion, multipart: fd });
}

test('subir PDF: PUT con el binario exacto en public/documentos/AAAA/MM/', async () => {
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from(crypto.getRandomValues(new Uint8Array(5000)))]);
  const r = await subir('Acta 022 – Consejo.pdf', pdf);
  assert.equal(r.res.status, 200);
  assert.match(r.html, /\/documentos\/2026\/11\/Acta-022-Consejo\.pdf/);
  assert.ok(gh.bytes('public/documentos/2026/11/Acta-022-Consejo.pdf').equals(pdf));
  assert.equal(gh.commits.at(-1).message, 'cms: subir public/documentos/2026/11/Acta-022-Consejo.pdf');
});

test('subir: HTML disfrazado 422, repetido 409, más del tope 413', async () => {
  assert.equal((await subir('malo.pdf', '<html><script>alert(1)</script>')).res.status, 422);
  const rep = await subir('Acta 022 – Consejo.pdf', '%PDF-1.7 otra');
  assert.equal(rep.res.status, 409);
  assert.match(rep.html, /Ya existe/);
  const grande = new Uint8Array(TOPE_SUBIDA + 1);
  grande.set(new TextEncoder().encode('%PDF-'));
  const g = await subir('grande.pdf', grande);
  assert.equal(g.res.status, 413);
  assert.match(g.html, /MB/);
});

test('reemplazar formato vivo: exige confirmación, misma clase de archivo y que exista', async () => {
  const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 9, 9, 9]);
  assert.equal((await subir('x.docx', docx, { reemplazar: '/documentos/2026/01/formato.docx' })).res.status, 422);
  assert.equal((await subir('x.pdf', '%PDF-1', { reemplazar: '/documentos/2026/01/formato.docx', confirmar: 'si' })).res.status, 422);
  assert.equal((await subir('x.docx', docx, { reemplazar: '/documentos/../../src/content/noticias/hola.md', confirmar: 'si' })).res.status, 422);
  assert.equal((await subir('x.docx', docx, { reemplazar: '/documentos/2026/01/no-existe.docx', confirmar: 'si' })).res.status, 422);
  const ok = await subir('x.docx', docx, { reemplazar: '/documentos/2026/01/formato.docx', confirmar: 'si' });
  assert.equal(ok.res.status, 200);
  assert.ok(gh.bytes('public/documentos/2026/01/formato.docx').equals(docx));
});

// ── Expiración, revocación, salida, auditoría ──────────────────────────────

test('30 min sin actividad → vuelve a pedir el código', async () => {
  const { res } = await pedir('/admin/c/noticias', { cookie: sesion, ahora: AHORA + 31 * 60_000 });
  assert.equal(res.headers.get('location'), '/admin/entrar');
});

test('quitar a alguien de CMS_EDITORES le corta el acceso en el siguiente clic', async () => {
  const sinAna = { ...env, CMS_EDITORES: JSON.stringify({ [LUIS]: 'Luis Pérez' }) };
  assert.equal((await pedir('/admin/c/noticias', { cookie: sesion, entorno: sinAna })).res.status, 403);
});

test('salir: borra la cookie y cierra también la sesión de Access', async () => {
  const { html } = await pedir('/admin/c/noticias', { cookie: sesion });
  const { res } = await pedir('/admin/salir', { metodo: 'POST', cookie: sesion, form: { csrf: campo(html, 'csrf') } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/cdn-cgi/access/logout');
  assert.ok(res.headers.getSetCookie().some((c) => c.startsWith('__Host-cms=;') && c.includes('Max-Age=0')));
});

test('auditoría en D1: ingresos, fallos, ediciones y subidas; nunca códigos ni secretos', () => {
  const filas = env.CMS_DB.sqlite.prepare('SELECT * FROM auditoria').all();
  const acciones = new Set(filas.map((f) => f.accion));
  for (const a of ['enrolar', 'totp-fallido', 'totp-bloqueado', 'editar', 'crear', 'subir', 'reemplazar', 'conflicto', 'salir']) assert.ok(acciones.has(a), a);
  for (const f of filas) assert.ok(f.fecha && f.correo && f.ip === '203.0.113.7', JSON.stringify(f));
  const todo = JSON.stringify(filas);
  assert.ok(!todo.includes(secretos[ANA]) && !todo.includes('111111'));
});
