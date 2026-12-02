import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHub, ConflictoError, base64Bytes } from '../src/github.js';
import { githubFalso } from './utiles.js';

const crear = (archivos) => {
  const falso = githubFalso({ archivos });
  const gh = new GitHub({ token: 'tok', repo: 'org/sitio', rama: 'main', fetch: (u, i) => falso.fetch(u, i) });
  return { falso, gh };
};
const autor = { name: 'Ana Ruiz', email: 'ana@udistrital.edu.co' };

test('base64Bytes: idéntico a Buffer en todos los restos y en binario arbitrario', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 6, 59, 60, 61, 1000, 1001, 1002]) {
    const x = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255);
    assert.equal(new TextDecoder().decode(base64Bytes(x)), Buffer.from(x).toString('base64'), `n=${n}`);
  }
});

test('leerTexto: decodifica UTF-8 (tildes) desde base64 partido en líneas', async () => {
  const largo = `---\ntitle: 'Acción y canción'\n---\n\n${'ñandú '.repeat(200)}\n`;
  const { gh } = crear({ 'src/content/noticias/a.md': largo });
  const r = await gh.leerTexto('src/content/noticias/a.md');
  assert.equal(r.texto, largo);
  assert.match(r.sha, /^[0-9a-f]{40}$/);
  assert.equal(await gh.leerTexto('src/content/noticias/no.md'), null);
});

test('listar: entradas directas de la carpeta; carpeta inexistente → []', async () => {
  const { gh } = crear({ 'd/a.md': 'a', 'd/b.json': '{}', 'd/sub/c.md': 'c' });
  assert.deepEqual((await gh.listar('d')).map((e) => e.name).sort(), ['a.md', 'b.json']);
  assert.deepEqual(await gh.listar('nada'), []);
});

test('escribir: crea y actualiza con autor = editor; binario intacto', async () => {
  const { falso, gh } = crear({});
  const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0, 255, 128, 10, 13]);
  const c1 = await gh.escribir({ ruta: 'public/documentos/2026/11/x.pdf', contenido: pdf, mensaje: 'cms: subir', autor });
  assert.match(c1, /^[0-9a-f]{40}$/);
  assert.deepEqual(new Uint8Array(falso.bytes('public/documentos/2026/11/x.pdf')), pdf);
  assert.deepEqual(falso.commits.at(-1).author, autor);

  const { sha } = await gh.leerTexto('public/documentos/2026/11/x.pdf');
  await gh.escribir({ ruta: 'public/documentos/2026/11/x.pdf', contenido: 'texto', sha, mensaje: 'cms: editar', autor });
  assert.equal(falso.texto('public/documentos/2026/11/x.pdf'), 'texto');
});

test('conflicto: sha viejo (409) o archivo que ya existe sin sha (422) → ConflictoError', async () => {
  const { gh } = crear({ 'a.md': 'v1' });
  await assert.rejects(
    gh.escribir({ ruta: 'a.md', contenido: 'mío', sha: '0'.repeat(40), mensaje: 'm', autor }),
    ConflictoError
  );
  await assert.rejects(gh.escribir({ ruta: 'a.md', contenido: 'mío', mensaje: 'm', autor }), ConflictoError);
});

test('otro 422 (validación de GitHub) no se confunde con conflicto', async () => {
  const { falso, gh } = crear({});
  falso.forzar.estado = 422;
  await assert.rejects(gh.escribir({ ruta: 'b.md', contenido: 'x', mensaje: 'm', autor }), (e) => !(e instanceof ConflictoError));
});

test('borrar: exige el sha vigente', async () => {
  const { falso, gh } = crear({ 'n.md': 'x' });
  await assert.rejects(gh.borrar({ ruta: 'n.md', sha: '0'.repeat(40), mensaje: 'm', autor }), ConflictoError);
  const { sha } = await gh.leerTexto('n.md');
  await gh.borrar({ ruta: 'n.md', sha, mensaje: 'cms: borrar', autor });
  assert.equal(falso.texto('n.md'), null);
});

test('rutas: cada segmento va codificado (espacios, tildes)', async () => {
  const { falso, gh } = crear({});
  await gh.escribir({ ruta: 'public/documentos/2026/11/Acta 1 ñ.pdf', contenido: '%PDF-x', mensaje: 'm', autor });
  assert.ok(falso.estado.has('public/documentos/2026/11/Acta 1 ñ.pdf'));
});
