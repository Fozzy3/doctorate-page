/**
 * Modelo de contenido del CMS: colecciones, frontmatter, formularios de los
 * perfiles JSON, slugs, rutas y archivos subidos. Sin dependencias.
 * Pruebas: test/contenido.test.js
 */

// ─────────────────────────────────────────────────────────────────────────────
// SINCRONIZAR CON src/content.config.ts (schema de Astro). El CMS no puede
// importar astro:content; si cambia un campo allá, cambiarlo aquí. Si se
// olvida, el CMS conserva igual los campos que no conoce (no los borra) y el
// build de Astro avisa si un valor nuevo no cumple el schema.
// ─────────────────────────────────────────────────────────────────────────────

const SECCIONES = ['programa', 'admisiones', 'posdoctorado', 'comunidad', 'investigacion', 'acreditacion', 'cecad'];

/**
 * Tipos de campo:
 *  texto | textoLargo | opcion | fecha | imagen | url
 *  lineas   → lista de textos, uno por línea
 *  pares    → lista de objetos, una línea "a | b" por objeto (partes)
 *  registro → objeto clave → URL, una línea "clave | url"
 *  objeto   → un objeto en una sola línea "a | b | c" (partes); vacío = se quita
 * `url` en partes marca qué parte debe ser un enlace seguro.
 */
export const COLECCIONES = {
  paginas: {
    titulo: 'Páginas',
    singular: 'página',
    dir: 'src/content/paginas',
    formato: 'md',
    crear: true,
    borrar: false,
    etiqueta: 'title',
    campos: [
      { clave: 'title', etiqueta: 'Título', tipo: 'texto', requerido: true },
      { clave: 'description', etiqueta: 'Descripción (aparece en buscadores)', tipo: 'textoLargo', requerido: true },
      { clave: 'section', etiqueta: 'Sección del menú', tipo: 'opcion', opciones: SECCIONES, requerido: true },
      { clave: 'plantilla', etiqueta: 'Plantilla', tipo: 'opcion', opciones: ['documento', 'panorama'] },
      { clave: 'updated', etiqueta: 'Fecha de actualización', tipo: 'fecha', hoy: true },
    ],
  },
  noticias: {
    titulo: 'Noticias',
    singular: 'noticia',
    dir: 'src/content/noticias',
    formato: 'md',
    crear: true,
    borrar: true,
    etiqueta: 'title',
    campos: [
      { clave: 'title', etiqueta: 'Título', tipo: 'texto', requerido: true },
      { clave: 'description', etiqueta: 'Resumen', tipo: 'textoLargo', requerido: true },
      { clave: 'date', etiqueta: 'Fecha', tipo: 'fecha', requerido: true },
      { clave: 'image', etiqueta: 'Imagen (ruta, p. ej. /images/noticia-x.png)', tipo: 'imagen' },
      { clave: 'imageAlt', etiqueta: 'Descripción de la imagen (accesibilidad)', tipo: 'texto' },
    ],
  },
  docentes: {
    titulo: 'Docentes',
    singular: 'docente',
    dir: 'src/content/docentes',
    formato: 'json',
    crear: true,
    borrar: false,
    etiqueta: 'nombre',
    campos: [
      { clave: 'nombre', etiqueta: 'Nombre (Apellidos Nombres)', tipo: 'texto', requerido: true },
      { clave: 'correo', etiqueta: 'Correo', tipo: 'texto' },
      { clave: 'estado', etiqueta: 'Estado', tipo: 'texto' },
      { clave: 'enfasis', etiqueta: 'Énfasis', tipo: 'texto' },
      { clave: 'foto', etiqueta: 'Foto (ruta)', tipo: 'imagen' },
      { clave: 'tesis', etiqueta: 'Tesis', tipo: 'textoLargo' },
      { clave: 'director', etiqueta: 'Director', tipo: 'texto' },
      { clave: 'grupos', etiqueta: 'Grupos (Nombre | /url/)', tipo: 'pares', partes: ['nombre', 'url'], url: 'url' },
      { clave: 'redes', etiqueta: 'Perfiles (red | https://…)', tipo: 'registro' },
      { clave: 'estudiantes.activos', etiqueta: 'Estudiantes activos (Nombre | /url/)', tipo: 'pares', partes: ['nombre', 'url'], url: 'url' },
      { clave: 'estudiantes.codirigidos', etiqueta: 'Estudiantes codirigidos (Nombre | /url/)', tipo: 'pares', partes: ['nombre', 'url'], url: 'url' },
      { clave: 'estudiantes.egresados', etiqueta: 'Egresados dirigidos (Nombre | /url/)', tipo: 'pares', partes: ['nombre', 'url'], url: 'url' },
    ],
  },
  estudiantes: {
    titulo: 'Estudiantes',
    singular: 'estudiante',
    dir: 'src/content/estudiantes',
    formato: 'json',
    crear: true,
    borrar: false,
    etiqueta: 'nombre',
    campos: [
      { clave: 'nombre', etiqueta: 'Nombre (Apellidos Nombres)', tipo: 'texto', requerido: true },
      { clave: 'tipo', etiqueta: 'Tipo', tipo: 'opcion', opciones: ['activo', 'egresado'], requerido: true },
      { clave: 'cohorte', etiqueta: 'Cohorte', tipo: 'texto' },
      { clave: 'enfasis', etiqueta: 'Énfasis', tipo: 'texto' },
      { clave: 'foto', etiqueta: 'Foto (ruta)', tipo: 'imagen' },
      { clave: 'proyectoEtiqueta', etiqueta: 'Etiqueta del proyecto (p. ej. PROPUESTA)', tipo: 'texto' },
      { clave: 'proyecto', etiqueta: 'Proyecto', tipo: 'textoLargo' },
      { clave: 'tesis', etiqueta: 'Tesis', tipo: 'textoLargo' },
      { clave: 'director', etiqueta: 'Director (Nombre | /url/)', tipo: 'objeto', partes: ['nombre', 'url'], url: 'url' },
      { clave: 'codirector', etiqueta: 'Codirector (Nombre | /url/)', tipo: 'objeto', partes: ['nombre', 'url'], url: 'url' },
      { clave: 'grupos', etiqueta: 'Grupos (Nombre | /url/)', tipo: 'pares', partes: ['nombre', 'url'], url: 'url' },
      { clave: 'redes', etiqueta: 'Perfiles (red | https://…)', tipo: 'registro' },
    ],
  },
  grupos: {
    titulo: 'Grupos',
    singular: 'grupo',
    dir: 'src/content/grupos',
    formato: 'json',
    crear: true,
    borrar: false,
    etiqueta: 'sigla',
    campos: [
      { clave: 'sigla', etiqueta: 'Sigla', tipo: 'texto', requerido: true },
      { clave: 'nombre', etiqueta: 'Nombre completo', tipo: 'texto' },
      { clave: 'enfasis', etiqueta: 'Énfasis', tipo: 'texto' },
      { clave: 'logo', etiqueta: 'Logo (ruta)', tipo: 'imagen' },
      { clave: 'descripcion', etiqueta: 'Descripción (un párrafo por línea)', tipo: 'lineas' },
      { clave: 'clasificacion', etiqueta: 'Clasificación MinCiencias', tipo: 'texto' },
      { clave: 'convocatoria', etiqueta: 'Convocatoria (Etiqueta | https://…)', tipo: 'objeto', partes: ['etiqueta', 'url'], url: 'url', todas: true },
      { clave: 'gruplac', etiqueta: 'GrupLAC (https://…)', tipo: 'url' },
      { clave: 'enlaces', etiqueta: 'Enlaces (Etiqueta | https://…)', tipo: 'pares', partes: ['etiqueta', 'url'], url: 'url', todas: true },
      { clave: 'director', etiqueta: 'Director (Nombre | /url/ | correo)', tipo: 'objeto', partes: ['nombre', 'url', 'correo'], url: 'url' },
      { clave: 'actualizado', etiqueta: 'Actualizado', tipo: 'texto' },
    ],
  },
};

/** Las cuatro colecciones que comparten la raíz del sitio (/<slug>/). */
export const RAIZ = ['paginas', 'docentes', 'estudiantes', 'grupos'];

// ── Frontmatter (subconjunto plano de YAML: clave: valor) ──────────────────

function valorYaml(crudo) {
  const v = crudo.trim();
  if (v.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(v)) return undefined;
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (v.startsWith('"')) {
    try {
      return JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  // Escalares sin comillas: solo los inofensivos (fechas, números, palabras)
  if (v === '' || /^[|>[{&*!%@`#]/.test(v) || /:\s|\s#/.test(v)) return undefined;
  return v;
}

const lineaYaml = (clave, valor) =>
  /^\d{4}-\d{2}-\d{2}$/.test(valor) && clave === 'date'
    ? `${clave}: ${valor}`
    : `${clave}: '${String(valor).replace(/'/g, "''")}'`;

/** Markdown con frontmatter plano → { datos, cuerpo, fm } o null si no es editable con formulario. */
export function leerMarkdown(texto) {
  const m = texto.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const datos = {};
  const crudos = {};
  for (const linea of m[1].split('\n')) {
    if (!linea.trim()) continue;
    const mm = linea.match(/^([A-Za-z_][\w-]*):(.*)$/);
    if (!mm) return null;
    const valor = valorYaml(mm[2]);
    if (valor === undefined) return null;
    datos[mm[1]] = valor;
    crudos[mm[1]] = linea;
  }
  return { datos, cuerpo: texto.slice(m[0].length), fm: { crudos, orden: Object.keys(datos) } };
}

/**
 * Reconstruye el archivo. Las claves que no cambiaron conservan su línea
 * original byte a byte; las nuevas van al final; las vacías se quitan.
 */
export function escribirMarkdown(datos, cuerpo, fm = { crudos: {}, orden: [] }) {
  const claves = [...fm.orden, ...Object.keys(datos).filter((k) => !fm.orden.includes(k))];
  const lineas = [];
  for (const k of claves) {
    const v = datos[k];
    if (v === undefined || v === null || String(v) === '') continue;
    const original = fm.crudos[k];
    lineas.push(original && valorYaml(original.slice(k.length + 1)) === String(v) ? original : lineaYaml(k, v));
  }
  const resto = cuerpo.startsWith('\n') ? cuerpo : `\n${cuerpo}`;
  return `---\n${lineas.join('\n')}\n---\n${resto}`;
}

// ── Formularios de perfiles JSON ────────────────────────────────────────────

const leerRuta = (obj, clave) => clave.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

function ponerRuta(obj, clave, valor) {
  const partes = clave.split('.');
  let o = obj;
  for (const k of partes.slice(0, -1)) {
    if (typeof o[k] !== 'object' || o[k] === null) {
      if (valor === undefined) return; // nada que quitar: no inventar padres vacíos
      o[k] = {};
    }
    o = o[k];
  }
  const ultima = partes.at(-1);
  if (valor === undefined) delete o[ultima];
  else o[ultima] = valor;
}

/** Enlace seguro: ruta del sitio o http(s). Nada de javascript:, data:, //host. */
export const urlSegura = (u) => /^(https?:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/.test(u);
const imagenSegura = (u) => /^\/(images|documentos)\/[\w./%-]+\.(png|jpe?g|webp|svg|gif)$/i.test(u) && !u.includes('..');

/** Objeto JSON → valores de texto para el formulario. */
export function aFormulario(obj, campos) {
  const form = {};
  for (const c of campos) {
    const v = leerRuta(obj, c.clave);
    if (v === undefined || v === null) form[c.clave] = '';
    else if (c.tipo === 'lineas') form[c.clave] = v.join('\n');
    else if (c.tipo === 'pares') form[c.clave] = v.map((e) => c.partes.map((p) => e[p] ?? '').join(' | ').replace(/( \| )+$/, '')).join('\n');
    else if (c.tipo === 'objeto') form[c.clave] = c.partes.map((p) => v[p] ?? '').join(' | ').replace(/( \| )+$/, '');
    else if (c.tipo === 'registro') form[c.clave] = Object.entries(v).map(([k, u]) => `${k} | ${u}`).join('\n');
    else form[c.clave] = String(v);
  }
  return form;
}

const lineas = (texto) => String(texto ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Línea "a | b | c" → objeto con las partes; errores si falta lo obligatorio o la URL es insegura. */
function objetoDeLinea(linea, c) {
  const valores = linea.split('|').map((s) => s.trim());
  if (valores.length > c.partes.length) return { error: `sobran partes en «${linea}»` };
  const obj = {};
  c.partes.forEach((p, i) => {
    if (valores[i]) obj[p] = valores[i];
  });
  if (!obj[c.partes[0]]) return { error: `falta «${c.partes[0]}» en «${linea}»` };
  if (c.todas && c.partes.some((p) => !obj[p])) return { error: `«${linea}» necesita: ${c.partes.join(' | ')}` };
  if (c.url && obj[c.url] && !urlSegura(obj[c.url])) return { error: `enlace no permitido en «${linea}»` };
  return { obj };
}

/**
 * Valores del formulario → objeto JSON. Parte del original: los campos que el
 * CMS no conoce se conservan intactos, en su orden.
 */
export function deFormulario(form, campos, original) {
  const obj = structuredClone(original ?? {});
  const errores = [];
  const error = (c, mensaje) => errores.push({ clave: c.clave, mensaje: `${c.etiqueta}: ${mensaje}` });

  const normal = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim();
  const antes = aFormulario(original ?? {}, campos);

  for (const c of campos) {
    const crudo = String(form[c.clave] ?? '');
    // Campo que el editor no tocó: se conserva tal cual, sin revalidar. Hay
    // datos heredados del WP (p. ej. directores con nombre vacío) que no
    // deben bloquear el guardado de otro campo.
    const tenia = leerRuta(original ?? {}, c.clave) !== undefined;
    if (tenia && normal(crudo) === normal(antes[c.clave])) continue;
    const texto = crudo.trim();
    let valor;

    if (['texto', 'textoLargo', 'opcion', 'fecha', 'imagen', 'url'].includes(c.tipo)) {
      if (!texto) {
        if (c.requerido) error(c, 'es obligatorio');
        valor = undefined;
      } else if (c.tipo === 'opcion' && !c.opciones.includes(texto)) error(c, `debe ser una de: ${c.opciones.join(', ')}`);
      else if (c.tipo === 'fecha' && !/^\d{4}-\d{2}-\d{2}$/.test(texto)) error(c, 'usa el formato AAAA-MM-DD');
      else if (c.tipo === 'imagen' && !imagenSegura(texto)) error(c, 'debe ser una ruta /images/… o /documentos/… de imagen');
      else if (c.tipo === 'url' && !urlSegura(texto)) error(c, 'enlace no permitido');
      else if (texto.length > 20_000) error(c, 'es demasiado largo');
      else valor = c.tipo === 'textoLargo' ? crudo.replace(/\r\n/g, '\n').trim() : texto;
    } else if (c.tipo === 'lineas') {
      const ls = lineas(crudo);
      valor = ls.length || tenia ? ls : undefined;
    } else if (c.tipo === 'pares') {
      const lista = [];
      for (const l of lineas(crudo)) {
        const r = objetoDeLinea(l, c);
        if (r.error) error(c, r.error);
        else lista.push(r.obj);
      }
      valor = lista.length || tenia ? lista : undefined;
    } else if (c.tipo === 'objeto') {
      if (texto) {
        const r = objetoDeLinea(texto, c);
        if (r.error) error(c, r.error);
        else valor = r.obj;
      }
    } else if (c.tipo === 'registro') {
      const registro = {};
      for (const l of lineas(crudo)) {
        const [k, u, ...sobra] = l.split('|').map((s) => s.trim());
        if (!k || !u || sobra.length || !/^[\w-]+$/.test(k)) error(c, `usa «red | https://…» en «${l}»`);
        else if (!urlSegura(u)) error(c, `enlace no permitido en «${l}»`);
        else registro[k] = u;
      }
      valor = Object.keys(registro).length || tenia ? registro : undefined;
    }
    ponerRuta(obj, c.clave, valor);
  }
  return { obj, errores };
}

/** Formato de los JSON del repo: 2 espacios y SIN salto de línea final (así están los 224). */
export const aJson = (obj) => JSON.stringify(obj, null, 2);

// ── Slugs, rutas y archivos ─────────────────────────────────────────────────

export const slugValido = (s) =>
  typeof s === 'string' && s.length <= 120 && /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(s);

const sinTildes = (s) => s.normalize('NFD').replace(/\p{M}/gu, '');

export const slugDe = (texto) =>
  sinTildes(String(texto).toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/, '');

/**
 * Ruta relativa al repo dentro de `base` (p. ej. 'public/documentos').
 * Lanza si algún segmento está vacío, es . o .., o trae \ o caracteres de control.
 */
export function rutaDentro(base, relativa) {
  const segmentos = typeof relativa === 'string' && relativa ? relativa.split('/') : [''];
  if (segmentos.some((s) => !s || s === '.' || s === '..' || /[\\\u0000-\u001f\u007f]/.test(s)))
    throw new Error('Ruta fuera de lo permitido');
  return `${base}/${relativa}`;
}

const EXTENSIONES = {
  pdf: 'pdf',
  png: 'png',
  jpg: 'jpg',
  jpeg: 'jpg',
  webp: 'webp',
  docx: 'zip',
  xlsx: 'zip',
};
export const EXT_DOCUMENTOS = ['pdf', 'docx', 'xlsx'];
export const EXT_IMAGENES = ['png', 'jpg', 'jpeg', 'webp'];

const extension = (nombre) => (/\.([^./\\]+)$/.exec(String(nombre))?.[1] ?? '').toLowerCase();

/** Nombre de archivo saneado (sin tildes, espacios ni símbolos) o null si no es aceptable. */
export function nombreArchivoSeguro(nombre) {
  const base = String(nombre).split(/[\\/]/).pop();
  const punto = base.lastIndexOf('.');
  if (punto < 1) return null;
  const ext = base.slice(punto + 1).toLowerCase();
  if (!(ext in EXTENSIONES)) return null;
  const raiz = sinTildes(base.slice(0, punto))
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 120);
  return raiz ? `${raiz}.${ext}` : null;
}

/** Tipo real por los primeros bytes; el MIME que manda el navegador no es confiable. */
function firma(bytes) {
  const b = bytes.subarray(0, 12);
  const empieza = (firma, desde = 0) => firma.every((x, i) => b[desde + i] === x);
  const ascii = (texto) => [...texto].map((c) => c.charCodeAt(0));
  if (empieza(ascii('%PDF-'))) return 'pdf';
  if (empieza([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (empieza([0xff, 0xd8, 0xff])) return 'jpg';
  if (empieza(ascii('RIFF')) && empieza(ascii('WEBP'), 8)) return 'webp';
  if (empieza([0x50, 0x4b, 0x03, 0x04])) return 'zip';
  return null;
}

/** ¿La extensión está permitida y el contenido real corresponde a ella? */
export function archivoPermitido(nombre, bytes) {
  const ext = extension(nombre);
  return ext in EXTENSIONES && firma(bytes) === EXTENSIONES[ext];
}
