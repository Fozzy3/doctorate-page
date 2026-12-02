/**
 * HTML del admin (/admin), renderizado en la función. Sin JavaScript: la CSP
 * prohíbe scripts y nada aquí los necesita. TODO valor dinámico pasa por esc().
 */
import { COLECCIONES } from './contenido.js';

export const BASE = '/admin';

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// El parser de HTML se come un salto de línea inicial dentro de <textarea>:
// se antepone uno para que el valor llegue intacto.
const area = (atributos, valor, filas = 4) => `<textarea ${atributos} rows="${filas}">\n${esc(valor)}</textarea>`;
const oculto = (nombre, valor) => `<input type="hidden" name="${nombre}" value="${esc(valor)}">`;
const aviso = (tipo, html) => (html ? `<div class="aviso aviso-${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}">${html}</div>` : '');

/** @param {{nombre: string, csrf: string} | undefined} sesion */
export function layout({ titulo, sesion, contenido, actual = '' }) {
  const nav = sesion
    ? `<nav class="nav" aria-label="Secciones">
        <ul>
          ${Object.entries(COLECCIONES)
            .map(([k, c]) => `<li><a href="${BASE}/c/${k}"${actual === k ? ' aria-current="page"' : ''}>${esc(c.titulo)}</a></li>`)
            .join('')}
          <li><a href="${BASE}/archivos"${actual === 'archivos' ? ' aria-current="page"' : ''}>Documentos e imágenes</a></li>
        </ul>
        <form method="post" action="${BASE}/salir" class="salir">
          ${oculto('csrf', sesion.csrf)}
          <span>${esc(sesion.nombre)}</span>
          <button type="submit" class="btn-link">Salir</button>
        </form>
      </nav>`
    : '';
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(titulo)} · CMS Doctorado en Ingeniería</title>
<link rel="stylesheet" href="${BASE}/admin.css">
</head>
<body>
<a class="skip" href="#contenido">Ir al contenido</a>
<header class="cabecera"><p class="marca">CMS · Doctorado en Ingeniería</p>${nav}</header>
<main id="contenido">
${contenido}
</main>
</body>
</html>`;
}

// ── Acceso ──────────────────────────────────────────────────────────────────

export function denegado({ mensaje }) {
  return layout({ titulo: 'Acceso restringido', contenido: `<h1>Acceso restringido</h1>${aviso('error', esc(mensaje))}` });
}

const campoCodigo = `<div class="campo"><label for="codigo">Código de 6 dígitos de la app autenticadora</label>
  <input id="codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required maxlength="7" autofocus></div>`;

export function entrar({ csrf, error, correo }) {
  return layout({
    titulo: 'Entrar',
    contenido: `<div class="login">
  <h1>Entrar</h1>
  <p class="meta">${esc(correo)}</p>
  ${aviso('error', error && esc(error))}
  <form method="post" action="${BASE}/entrar">
    ${oculto('csrf', csrf)}
    ${campoCodigo}
    <button type="submit" class="btn">Entrar</button>
  </form>
  <p class="ayuda">¿Perdiste el celular? Pide a quien administra el CMS que reinicie tu 2FA.</p>
</div>`,
  });
}

/** Primer ingreso: el secreto se muestra SOLO hasta confirmarlo con un código. */
export function enrolar({ csrf, error, correo, secreto, uri }) {
  return layout({
    titulo: 'Configurar 2FA',
    contenido: `<div class="login">
  <h1>Configura tu segundo factor</h1>
  <p class="meta">${esc(correo)}</p>
  ${aviso('error', error && esc(error))}
  <ol>
    <li>Abre tu app autenticadora (Google Authenticator, Microsoft Authenticator, Aegis…) y elige <strong>agregar con clave</strong>.</li>
    <li>Escribe esta clave:<p><code class="clave">${esc(secreto.match(/.{1,4}/g).join(' '))}</code></p>
      <p class="ayuda">O, si tu app acepta enlaces, usa: <code>${esc(uri)}</code></p></li>
    <li>Escribe abajo el código de 6 dígitos que muestra la app.</li>
  </ol>
  <form method="post" action="${BASE}/entrar">
    ${oculto('csrf', csrf)}
    ${campoCodigo}
    <button type="submit" class="btn">Confirmar y entrar</button>
  </form>
  <p class="ayuda">Esta clave no se vuelve a mostrar después de confirmarla.</p>
</div>`,
  });
}

// ── Contenido ───────────────────────────────────────────────────────────────

export function lista({ sesion, col, entradas, q, mensaje }) {
  const spec = COLECCIONES[col];
  const filas = entradas
    .map(
      (e) => `<li><a href="${BASE}/c/${col}/${esc(e.slug)}">${esc(e.etiqueta)}</a>
        <span class="meta">/${col === 'noticias' ? 'noticias/' : ''}${esc(e.slug)}/${e.mdx ? ' · bloques (MDX)' : ''}</span></li>`
    )
    .join('');
  return layout({
    titulo: spec.titulo,
    sesion,
    actual: col,
    contenido: `<div class="titulo-fila">
  <h1>${esc(spec.titulo)} <span class="meta">(${entradas.length})</span></h1>
  ${spec.crear ? `<a class="btn" href="${BASE}/c/${col}/nuevo">Nueva ${esc(spec.singular)}</a>` : ''}
</div>
${aviso('ok', mensaje && esc(mensaje))}
<form method="get" class="buscar" role="search">
  <label for="q">Buscar</label>
  <input id="q" name="q" value="${esc(q)}" type="search">
  <button class="btn btn-sec" type="submit">Buscar</button>
</form>
<ul class="entradas">${filas || '<li>No hay resultados.</li>'}</ul>`,
  });
}

function campoHtml(c, valor, errores) {
  const id = `f-${c.clave.replace(/\./g, '-')}`;
  const error = errores.find((e) => e.clave === c.clave);
  const attrs = `id="${id}" name="${esc(c.clave)}"${c.requerido ? ' required' : ''}${
    error ? ` aria-invalid="true" aria-describedby="${id}-error"` : ''
  }`;
  let control;
  if (c.tipo === 'opcion') {
    const vacia = !valor ? `<option value=""${c.requerido ? ' disabled' : ''} selected>— Elige —</option>` : c.requerido ? '' : '<option value="">—</option>';
    control = `<select ${attrs}>${vacia}${c.opciones.map((o) => `<option${o === valor ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  } else if (c.tipo === 'fecha' && c.hoy) {
    control = `<input ${attrs} type="date" value="${esc(valor)}" readonly aria-describedby="${id}-ayuda">
      <p class="ayuda" id="${id}-ayuda">Se actualiza sola con la fecha de hoy al publicar.</p>`;
  } else if (c.tipo === 'fecha') {
    control = `<input ${attrs} type="date" value="${esc(valor)}">`;
  } else if (['textoLargo', 'lineas', 'pares', 'registro'].includes(c.tipo)) {
    control = area(attrs, valor, c.tipo === 'textoLargo' ? 3 : 4);
  } else {
    control = `<input ${attrs} value="${esc(valor)}" maxlength="20000">`;
  }
  return `<div class="campo">
  <label for="${id}">${esc(c.etiqueta)}${c.requerido ? ' <span class="req">(obligatorio)</span>' : ''}</label>
  ${control}
  ${error ? `<p class="error-campo" id="${id}-error">${esc(error.mensaje)}</p>` : ''}
</div>`;
}

/**
 * Formulario de edición o creación.
 * modo: 'md' (frontmatter + cuerpo) | 'json' (campos) | 'crudo' (archivo completo, p. ej. MDX)
 * sha: versión del archivo con la que se abrió (detecta conflictos al publicar)
 */
export function editar({ sesion, col, slug, nuevo, modo, valores, sha, errores = [], error, mensaje }) {
  const spec = COLECCIONES[col];
  const accion = nuevo ? `${BASE}/c/${col}/nuevo` : `${BASE}/c/${col}/${esc(slug)}`;
  const resumen = errores.length ? `<ul>${errores.map((e) => `<li>${esc(e.mensaje)}</li>`).join('')}</ul>` : '';
  const ruta = col === 'noticias' ? `/noticias/${esc(slug)}/` : `/${esc(slug)}/`;

  let campos = '';
  if (nuevo) {
    campos += `<div class="campo">
  <label for="f-slug">Dirección (opcional)</label>
  <input id="f-slug" name="slug" value="${esc(valores.slug)}" pattern="[a-z0-9]+([\\-_][a-z0-9]+)*" maxlength="120" aria-describedby="f-slug-ayuda">
  <p class="ayuda" id="f-slug-ayuda">Solo minúsculas, números y guiones. Si la dejas vacía se genera del ${spec.formato === 'md' ? 'título' : 'nombre'}.</p>
</div>`;
  }
  if (modo === 'crudo') {
    campos += `<div class="campo">
  <label for="f-crudo">Archivo completo</label>
  <p class="ayuda">Esta página usa bloques (MDX). Edita con cuidado: el bloque <code>---</code> del inicio y las líneas <code>import</code> deben quedar intactos.</p>
  ${area('id="f-crudo" name="crudo" class="codigo" spellcheck="false" required', valores.crudo, 28)}
</div>`;
  } else {
    campos += spec.campos.map((c) => campoHtml(c, valores[c.clave] ?? '', errores)).join('');
    if (modo === 'md') {
      campos += `<div class="campo">
  <label for="f-cuerpo">Contenido</label>
  <p class="ayuda">Markdown: <code>**negrita**</code>, <code>- elemento de lista</code>, <code>## Subtítulo</code>, <code>[texto](/documentos/2026/11/archivo.pdf)</code>.</p>
  ${area('id="f-cuerpo" name="cuerpo" class="codigo"', valores.cuerpo, 22)}
</div>`;
    }
  }

  const borrar =
    !nuevo && spec.borrar
      ? `<form method="post" action="${BASE}/c/${col}/${esc(slug)}/borrar" class="zona-peligro">
  ${oculto('csrf', sesion.csrf)}${oculto('sha', sha)}
  <h2>Borrar ${esc(spec.singular)}</h2>
  <div class="campo-check"><input type="checkbox" id="confirmar" name="confirmar" value="si" required>
  <label for="confirmar">Entiendo que se borra del sitio publicado.</label></div>
  <button type="submit" class="btn btn-peligro">Borrar</button>
</form>`
      : '';

  return layout({
    titulo: nuevo ? `Nueva ${spec.singular}` : `${spec.singular}: ${slug}`,
    sesion,
    actual: col,
    contenido: `<p class="migas"><a href="${BASE}/c/${col}">${esc(spec.titulo)}</a> /</p>
<h1>${nuevo ? `Nueva ${esc(spec.singular)}` : esc(slug)}</h1>
${nuevo ? '' : `<p class="meta">En el sitio: <code>${ruta}</code></p>`}
${aviso('ok', mensaje && esc(mensaje))}
${aviso('error', (error || errores.length) && `${esc(error ?? 'Revisa estos campos:')}${resumen}`)}
<form method="post" action="${accion}" class="editor">
  ${oculto('csrf', sesion.csrf)}${oculto('sha', sha ?? '')}
  ${campos}
  <div class="acciones"><button type="submit" class="btn">Publicar</button>
  <span class="ayuda">Al publicar, el sitio se actualiza en unos minutos.</span></div>
</form>
${borrar}`,
  });
}

export function archivos({ sesion, error, subido, valores = {}, topeMb }) {
  const destinos = [
    ['documentos', 'Documento (PDF, Word, Excel) → /documentos/AAAA/MM/'],
    ['imagenes', 'Imagen general → /images/'],
    ['imagenes-docentes', 'Foto de docente → /images/docentes/'],
    ['imagenes-estudiantes', 'Foto de estudiante → /images/estudiantes/'],
    ['imagenes-grupos', 'Logo de grupo → /images/grupos/'],
  ];
  const ok = subido
    ? `<p>Publicado. Dirección del archivo:</p>
<p><code>${esc(subido.url)}</code></p>
<p>Para enlazarlo en una página o noticia, copia esto en el contenido:</p>
<p><code>[${esc(subido.nombre)}](${esc(subido.url)})</code></p>`
    : '';
  const elegido = valores.destino || 'documentos';
  return layout({
    titulo: 'Documentos e imágenes',
    sesion,
    actual: 'archivos',
    contenido: `<h1>Documentos e imágenes</h1>
${aviso('ok', ok)}
${aviso('error', error && esc(error))}
<form method="post" action="${BASE}/archivos" enctype="multipart/form-data" class="editor">
  ${oculto('csrf', sesion.csrf)}
  <div class="campo"><label for="archivo">Archivo (PDF, DOCX, XLSX, PNG, JPG o WEBP; máximo ${topeMb} MB)</label>
    <input id="archivo" name="archivo" type="file" required accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.webp" aria-describedby="archivo-ayuda">
    <p class="ayuda" id="archivo-ayuda">¿Un PDF más pesado? Comprímelo (p. ej. «Reducir tamaño» al exportar) o pide que lo suban por git.</p></div>
  <fieldset class="campo"><legend>¿Dónde va?</legend>
    ${destinos
      .map(([v, t]) => `<div class="campo-check"><input type="radio" id="d-${v}" name="destino" value="${v}"${elegido === v ? ' checked' : ''}><label for="d-${v}">${esc(t)}</label></div>`)
      .join('')}
  </fieldset>
  <details class="campo"${valores.reemplazar ? ' open' : ''}>
    <summary>Reemplazar un archivo existente (solo formatos vivos)</summary>
    <p class="ayuda">Los documentos normativos (acuerdos, resoluciones, actas) <strong>nunca</strong> se reemplazan: súbelos como archivo nuevo. Los formatos que se actualizan (p. ej. un formulario .docx) sí pueden reemplazarse conservando su dirección.</p>
    <label for="reemplazar">Dirección del archivo a reemplazar</label>
    <input id="reemplazar" name="reemplazar" value="${esc(valores.reemplazar)}" placeholder="/documentos/2023/03/Formato-ejemplo.docx">
    <div class="campo-check"><input type="checkbox" id="confirmar" name="confirmar" value="si">
    <label for="confirmar">Confirmo que es un formato vivo y quiero reemplazarlo.</label></div>
  </details>
  <div class="acciones"><button type="submit" class="btn">Subir y publicar</button></div>
</form>`,
  });
}

export function error({ sesion, mensaje }) {
  return layout({ titulo: 'Error', sesion, contenido: `<h1>Algo salió mal</h1>${aviso('error', esc(mensaje))}<p><a href="${BASE}/">Volver</a></p>` });
}
