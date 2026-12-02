import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  leerMarkdown,
  escribirMarkdown,
  COLECCIONES,
  aFormulario,
  deFormulario,
  slugValido,
  slugDe,
  rutaDentro,
  nombreArchivoSeguro,
  archivoPermitido,
  aJson,
} from '../src/contenido.js';

const PAGINA = `---
title: 'Acerca del doctorado'
description: 'Misión, visión y perfiles del programa.'
section: 'programa'
updated: '2026-05-08'
plantilla: 'panorama'
---

import Franja from '../../components/blocks/Franja.astro';

Texto del cuerpo con **negrita**.
`;

test('frontmatter: leer + escribir sin cambios devuelve el archivo idéntico', () => {
  const md = leerMarkdown(PAGINA);
  assert.equal(md.datos.title, 'Acerca del doctorado');
  assert.equal(md.datos.plantilla, 'panorama');
  assert.match(md.cuerpo, /^\nimport Franja/);
  assert.equal(escribirMarkdown(md.datos, md.cuerpo, md.fm), PAGINA);
});

test('frontmatter: cambiar un campo conserva los demás, su orden y su formato', () => {
  const md = leerMarkdown(PAGINA);
  const salida = escribirMarkdown({ ...md.datos, title: "Doctorado de l'Ingeniería" }, md.cuerpo, md.fm);
  const lineas = salida.split('\n');
  assert.equal(lineas[1], "title: 'Doctorado de l''Ingeniería'", 'comilla simple escapada al estilo YAML');
  assert.equal(lineas[5], "plantilla: 'panorama'", 'orden original intacto');
  assert.equal(leerMarkdown(salida).datos.title, "Doctorado de l'Ingeniería", 'ida y vuelta');
});

test('frontmatter: campo desconocido por el CMS no se pierde; vacío opcional se quita', () => {
  const conExtra = PAGINA.replace("plantilla: 'panorama'", "plantilla: 'panorama'\nautor: 'Ana'");
  const md = leerMarkdown(conExtra);
  const salida = escribirMarkdown({ ...md.datos, plantilla: '' }, md.cuerpo, md.fm);
  assert.match(salida, /^autor: 'Ana'$/m);
  assert.doesNotMatch(salida, /plantilla:/);
});

test('frontmatter: fechas sin comillas (noticias) y valores con dos puntos o #', () => {
  const noticia = "---\ntitle: 'Hola: mundo #1'\ndate: 2026-07-10\n---\n\nCuerpo\n";
  const md = leerMarkdown(noticia);
  assert.equal(md.datos.date, '2026-07-10');
  assert.equal(md.datos.title, 'Hola: mundo #1');
  assert.equal(escribirMarkdown(md.datos, md.cuerpo, md.fm), noticia);
  // Archivo nuevo: fecha sin comillas, texto entre comillas simples
  assert.equal(
    escribirMarkdown({ title: 'A', date: '2026-01-02' }, 'x\n'),
    "---\ntitle: 'A'\ndate: 2026-01-02\n---\n\nx\n"
  );
});

test('frontmatter: YAML no plano (listas, bloques) → null para editar como texto crudo', () => {
  assert.equal(leerMarkdown("---\ntags:\n  - a\n---\nx"), null);
  assert.equal(leerMarkdown("---\ntexto: |\n  largo\n---\nx"), null);
  assert.equal(leerMarkdown('sin frontmatter'), null);
});

test('formularios JSON: ida y vuelta de un docente conserva campos que el CMS no muestra', () => {
  const { campos } = COLECCIONES.docentes;
  const docente = {
    nombre: 'Parra Peña Javier',
    grupos: [{ nombre: 'ARCO-SES', url: '/arcos-ses/' }, { nombre: 'Sin URL' }],
    redes: { cvlac: 'https://scienti.minciencias.gov.co/x', orcid: 'https://orcid.org/0000' },
    estudiantes: { activos: [], codirigidos: [], egresados: [{ nombre: 'Luis', url: '/luis/' }] },
    correo: 'jparrap@udistrital.edu.co',
    campoFuturo: { algo: 1 },
  };
  const form = aFormulario(docente, campos);
  assert.equal(form.grupos, 'ARCO-SES | /arcos-ses/\nSin URL');
  assert.equal(form.redes, 'cvlac | https://scienti.minciencias.gov.co/x\norcid | https://orcid.org/0000');
  assert.equal(form['estudiantes.egresados'], 'Luis | /luis/');

  const { obj, errores } = deFormulario({ ...form, correo: 'nuevo@udistrital.edu.co' }, campos, docente);
  assert.deepEqual(errores, []);
  assert.deepEqual(obj, { ...docente, correo: 'nuevo@udistrital.edu.co' });
  assert.deepEqual(Object.keys(obj), Object.keys(docente), 'orden de claves intacto');
});

test('formularios JSON: requeridos, opciones y URLs peligrosas se rechazan', () => {
  const { campos } = COLECCIONES.estudiantes;
  const { errores } = deFormulario(
    {
      nombre: '',
      tipo: 'otro',
      foto: 'javascript:alert(1)',
      grupos: 'GEFEM | javascript:alert(1)',
      director: 'Ana | data:text/html,x',
    },
    campos,
    {}
  );
  const claves = errores.map((e) => e.clave).sort();
  assert.deepEqual(claves, ['director', 'foto', 'grupos', 'nombre', 'tipo']);
});

test('formularios JSON: objeto opcional vacío se elimina; uno lleno se arma por partes', () => {
  const { campos } = COLECCIONES.grupos;
  const original = { sigla: 'GEFEM', director: { nombre: 'X' }, convocatoria: { etiqueta: 'a', url: '/b' } };
  const { obj, errores } = deFormulario(
    { sigla: 'GEFEM', director: 'Ana Ruiz | /ana/ | ana@udistrital.edu.co', convocatoria: '', descripcion: 'P1\n\nP2\n' },
    campos,
    original
  );
  assert.deepEqual(errores, []);
  assert.deepEqual(obj.director, { nombre: 'Ana Ruiz', url: '/ana/', correo: 'ana@udistrital.edu.co' });
  assert.equal('convocatoria' in obj, false);
  assert.deepEqual(obj.descripcion, ['P1', 'P2'], 'un párrafo por línea, sin vacías');
});

test('slugs: válidos, derivados de títulos con tildes, y nunca rutas', () => {
  assert.equal(slugValido('resultados-admisiones-2026-4'), true);
  assert.equal(slugValido('giraldo_ramos'), true);
  for (const malo of ['', '../x', 'a/b', 'A', '-a', 'a-', 'a..b', 'x'.repeat(121)]) {
    assert.equal(slugValido(malo), false, malo);
  }
  assert.equal(slugDe('  Convocatoria 35 – Becas Roberto Zarama  '), 'convocatoria-35-becas-roberto-zarama');
  assert.equal(slugDe('Núñez Peña, María José'), 'nunez-pena-maria-jose');
});

test('rutaDentro: ruta del repo dentro de la base; rechaza traversal y rarezas', () => {
  assert.equal(rutaDentro('public/documentos', '2026/11/a.pdf'), 'public/documentos/2026/11/a.pdf');
  for (const malo of ['../x.pdf', '2026/../../x', '/etc/passwd', '', '.', 'a//b', 'a/./b', 'a\\..\\b', 'a\u0000b', undefined]) {
    assert.throws(() => rutaDentro('public/documentos', malo), /fuera/, String(malo));
  }
});

test('nombreArchivoSeguro: sin tildes, espacios ni caracteres raros; extensión en minúscula', () => {
  assert.equal(nombreArchivoSeguro('Acta 022 – Consejo (firmada).PDF'), 'Acta-022-Consejo-firmada.pdf');
  assert.equal(nombreArchivoSeguro('Resolución año.docx'), 'Resolucion-ano.docx');
  assert.equal(nombreArchivoSeguro('../../.htaccess'), null, 'sin extensión permitida');
  assert.equal(nombreArchivoSeguro('virus.exe'), null);
  assert.equal(nombreArchivoSeguro('.pdf'), null, 'sin nombre');
});

test('archivoPermitido: la firma del contenido debe coincidir con la extensión', () => {
  const pdf = Buffer.from('%PDF-1.7\n...');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]);
  assert.equal(archivoPermitido('a.pdf', pdf), true);
  assert.equal(archivoPermitido('a.png', png), true);
  assert.equal(archivoPermitido('a.jpg', jpg), true);
  assert.equal(archivoPermitido('a.jpeg', jpg), true);
  assert.equal(archivoPermitido('a.webp', webp), true);
  assert.equal(archivoPermitido('a.docx', zip), true);
  assert.equal(archivoPermitido('a.xlsx', zip), true);
  assert.equal(archivoPermitido('a.pdf', Buffer.from('<html><script>')), false, 'HTML disfrazado de PDF');
  assert.equal(archivoPermitido('a.png', pdf), false);
  assert.equal(archivoPermitido('a.svg', Buffer.from('<svg/>')), false, 'SVG no: puede llevar scripts');
});

test('dato heredado inválido no bloquea guardar otro campo; si el editor lo toca, se valida', () => {
  const { campos } = COLECCIONES.estudiantes;
  // Así vienen ~40 perfiles migrados del WP: codirector sin nombre
  const original = { nombre: 'Ana', tipo: 'activo', codirector: { nombre: '', url: 'https://bogota.gov.co/' } };
  const form = aFormulario(original, campos);

  const r1 = deFormulario({ ...form, cohorte: '2026-1' }, campos, original);
  assert.deepEqual(r1.errores, []);
  assert.deepEqual(r1.obj.codirector, original.codirector, 'intacto, byte a byte');
  assert.equal(r1.obj.cohorte, '2026-1');

  const r2 = deFormulario({ ...form, codirector: '| javascript:alert(1)' }, campos, original);
  assert.deepEqual(r2.errores.map((e) => e.clave), ['codirector']);
});

// ── Contra el contenido real del repo (solo lectura) ───────────────────────

const CONTENIDO = fileURLToPath(new URL('../../src/content/', import.meta.url));
// Solo archivos de contenido: hay carpetas de herramientas (p. ej. .impeccable/)
const archivos = (col, re) => readdirSync(CONTENIDO + col).filter((f) => re.test(f));

test('real: todo Markdown con frontmatter plano va y vuelve idéntico', () => {
  for (const col of ['paginas', 'noticias']) {
    for (const f of archivos(col, /\.mdx?$/)) {
      const texto = readFileSync(`${CONTENIDO}${col}/${f}`, 'utf8');
      const md = leerMarkdown(texto);
      assert.ok(md, `${col}/${f} debería ser editable con formulario`);
      assert.equal(escribirMarkdown(md.datos, md.cuerpo, md.fm), texto, `${col}/${f}`);
    }
  }
});

test('real: todo perfil JSON va y vuelve por el formulario sin errores ni cambios', () => {
  for (const col of ['docentes', 'estudiantes', 'grupos']) {
    const { campos } = COLECCIONES[col];
    for (const f of archivos(col, /\.json$/)) {
      const texto = readFileSync(`${CONTENIDO}${col}/${f}`, 'utf8');
      const original = JSON.parse(texto);
      const { obj, errores } = deFormulario(aFormulario(original, campos), campos, original);
      assert.deepEqual(errores, [], `${col}/${f}`);
      assert.equal(aJson(obj), texto, `${col}/${f}: mismo archivo byte a byte`);
    }
  }
});
