// Hoja de estilos del admin, servida por la función en /admin/admin.css (CSP: style-src 'self').
export default `/* CMS del Doctorado — misma paleta del sitio (src/styles/global.css). Sin fuentes externas: la CSP no las permite. */
:root {
  --crimson: oklch(0.44 0.16 18);
  --crimson-dark: oklch(0.34 0.13 18);
  --crimson-soft: oklch(0.96 0.02 18);
  --ink: oklch(0.22 0.015 260);
  --ink-soft: oklch(0.42 0.015 260);
  --bg: oklch(0.995 0 0);
  --surface: oklch(0.965 0.003 260);
  --line: oklch(0.88 0.005 260);
  --ok-bg: oklch(0.95 0.04 150);
  --ok-ink: oklch(0.35 0.09 150);
  color-scheme: light;
}

*, *::before, *::after { box-sizing: border-box; }

body {
  margin: 0;
  font: 16px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  color: var(--ink);
  background: var(--bg);
}

a { color: var(--crimson); }
a:hover { color: var(--crimson-dark); }

:focus-visible { outline: 3px solid var(--crimson); outline-offset: 2px; }

.skip { position: absolute; left: -9999px; }
.skip:focus { left: 1rem; top: 1rem; background: var(--bg); padding: 0.5rem 1rem; z-index: 10; }

.cabecera {
  background: var(--ink);
  color: #fff;
  padding: 0.75rem 1.5rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 2rem;
  border-bottom: 4px solid var(--crimson);
}
.marca { margin: 0; font-weight: 700; letter-spacing: 0.01em; }

.nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.5rem; flex: 1; }
.nav ul { list-style: none; display: flex; flex-wrap: wrap; gap: 0.25rem 1.25rem; margin: 0; padding: 0; }
.nav a { color: oklch(0.9 0.005 260); text-decoration: none; font-size: 0.95rem; }
.nav a:hover, .nav a[aria-current='page'] { color: #fff; text-decoration: underline; text-underline-offset: 4px; }
.salir { margin-left: auto; display: flex; gap: 0.75rem; align-items: center; font-size: 0.9rem; }

main { max-width: 960px; margin: 0 auto; padding: 2rem 1.5rem 4rem; }

h1 { font-size: 1.75rem; line-height: 1.2; margin: 0 0 1rem; }
h2 { font-size: 1.2rem; }
.meta { color: var(--ink-soft); font-size: 0.875rem; font-weight: 400; }
.migas { margin: 0 0 0.25rem; font-size: 0.9rem; }
code { font: 0.875em ui-monospace, 'Cascadia Code', Menlo, monospace; background: var(--surface); padding: 0.1em 0.35em; overflow-wrap: anywhere; }

.titulo-fila { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: 1rem; }
.titulo-fila h1 { margin: 0; }

.btn {
  display: inline-block;
  font: inherit;
  font-weight: 650;
  background: var(--crimson);
  color: #fff;
  border: 0;
  padding: 0.65rem 1.25rem;
  cursor: pointer;
  text-decoration: none;
}
.btn:hover { background: var(--crimson-dark); color: #fff; }
.btn-sec { background: var(--ink); }
.btn-peligro { background: oklch(0.45 0.18 25); }
.btn-link { font: inherit; background: none; border: 0; color: #fff; text-decoration: underline; cursor: pointer; padding: 0; }

.aviso { padding: 0.9rem 1.1rem; margin: 0 0 1.25rem; border-left: 4px solid; }
.aviso p { margin: 0.25rem 0; }
.aviso ul { margin: 0.5rem 0 0; padding-left: 1.25rem; }
.aviso-ok { background: var(--ok-bg); color: var(--ok-ink); border-color: var(--ok-ink); }
.aviso-error { background: var(--crimson-soft); color: var(--crimson-dark); border-color: var(--crimson); }

.buscar { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-bottom: 1rem; }
.buscar label { font-weight: 650; }
.buscar input { flex: 1; min-width: 12rem; }

.entradas { list-style: none; padding: 0; margin: 0; border-top: 1px solid var(--line); }
.entradas li { padding: 0.7rem 0.25rem; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; justify-content: space-between; }
.entradas a { font-weight: 600; text-decoration: none; }
.entradas a:hover { text-decoration: underline; }

.campo { margin: 0 0 1.25rem; }
fieldset.campo { border: 1px solid var(--line); padding: 0.75rem 1rem; }
label, legend, summary { display: block; font-weight: 650; font-size: 0.95rem; margin-bottom: 0.35rem; }
summary { cursor: pointer; }
.req { color: var(--ink-soft); font-weight: 400; font-size: 0.85rem; }
.ayuda { color: var(--ink-soft); font-size: 0.875rem; margin: 0.3rem 0; }

input:not([type='checkbox']):not([type='radio']):not([type='file']), select, textarea {
  width: 100%;
  font: inherit;
  padding: 0.6rem 0.8rem;
  border: 1px solid var(--line);
  background: #fff;
  color: var(--ink);
}
input:hover, select:hover, textarea:hover { border-color: var(--ink-soft); }
input:focus, select:focus, textarea:focus { outline: none; border-color: var(--crimson); box-shadow: 0 0 0 3px var(--crimson-soft); }
input[readonly] { background: var(--surface); }
textarea { resize: vertical; }
textarea.codigo { font: 0.9rem/1.5 ui-monospace, 'Cascadia Code', Menlo, monospace; }
[aria-invalid='true'] { border-color: var(--crimson) !important; }
.error-campo { color: var(--crimson-dark); font-size: 0.875rem; margin: 0.3rem 0 0; font-weight: 600; }

.campo-check { display: flex; gap: 0.5rem; align-items: baseline; margin: 0.35rem 0; }
.campo-check label { font-weight: 400; margin: 0; }
.campo-check input { accent-color: var(--crimson); }

.acciones { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; margin-top: 1.5rem; }

.zona-peligro { margin-top: 3rem; padding: 1rem 1.25rem; border: 1px solid var(--crimson); background: var(--crimson-soft); }
.zona-peligro h2 { margin-top: 0; }

.login { max-width: 26rem; margin: 3rem auto; }

@media (prefers-reduced-motion: no-preference) {
  input, select, textarea { transition: border-color 150ms, box-shadow 150ms; }
}
`;
