/**
 * Congela la emisión del canal. Correr con:
 *   node --experimental-strip-types scripts/generar-emisiones.ts
 *   node --experimental-strip-types scripts/generar-emisiones.ts royal bbva
 *
 * Baja de YouTube el id y la duración REAL de cada video de cada programa y los
 * guarda en public/emision/<programa>.json. El canal necesita ese dato para
 * saber qué está sonando según el reloj sin tener que reproducir nada: con solo
 * la playlist habría que adivinar cuánto dura cada video, y adivinar se nota
 * (una clase de hora y media y un short de 40 segundos no se turnan igual).
 *
 * Requiere yt-dlp en el PATH. No usa la API de YouTube, así que no hay llave
 * que guardar ni cuota que gastar.
 *
 * Hay que volver a correrlo cuando se cambie el CATALOGO o cuando la emisión
 * empiece a saltarse videos (señal de que varios se cayeron de YouTube).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { CATALOGO, MINIMO_POR_DEFECTO, type Video } from '../src/data/programacion.ts';

/** Cuánto material guardar por programa. Una franja dura 3 h; con 8 h de
 *  catálogo, dos emisiones seguidas del mismo programa no se repiten. */
const HORAS_POR_PROGRAMA = 8;
/** Tope duro: hay canales con miles de subidas y no vale la pena bajarlas. */
const TOPE_VIDEOS = 150;
/** Cuántas entradas pedirle a YouTube antes de filtrar los shorts. */
const PROFUNDIDAD = 400;

const DESTINO = new URL('../public/emision/', import.meta.url);

/** yt-dlp escupe una línea por video; el título puede traer el separador. */
function bajarPlaylist(playlist: string): Video[] {
  const salida = execFileSync(
    'yt-dlp',
    [
      '--flat-playlist',
      '--playlist-end',
      String(PROFUNDIDAD),
      '--print',
      '%(id)s;;%(duration)s;;%(title)s',
      `https://www.youtube.com/playlist?list=${playlist}`,
    ],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
  );

  return salida
    .split('\n')
    .filter(Boolean)
    .map((linea) => {
      const partes = linea.split(';;');
      const id = partes[0];
      const seg = Number(partes[1]);
      // El título es lo que sobra: si trae ";;" se vuelve a unir
      const titulo = partes.slice(2).join(';;').trim();
      return { id, seg, titulo };
    })
    .filter((v) => v.id && Number.isFinite(v.seg) && v.seg > 0 && v.titulo);
}

/** Se queda con los videos largos hasta juntar las horas pedidas. */
function seleccionar(videos: Video[], minimo: number): Video[] {
  const meta = HORAS_POR_PROGRAMA * 3600;
  const cola: Video[] = [];
  let suma = 0;
  for (const v of videos) {
    if (v.seg < minimo) continue;
    cola.push(v);
    suma += v.seg;
    if (suma >= meta || cola.length >= TOPE_VIDEOS) break;
  }
  return cola;
}

const pedidos = process.argv.slice(2);
const claves = pedidos.length ? pedidos : Object.keys(CATALOGO);
const desconocidas = claves.filter((c) => !CATALOGO[c]);
if (desconocidas.length) {
  console.error(`No están en el catálogo: ${desconocidas.join(', ')}`);
  process.exit(1);
}

mkdirSync(DESTINO, { recursive: true });

const fallos: string[] = [];
for (const clave of claves) {
  const programa = CATALOGO[clave];
  const minimo = programa.minimo ?? MINIMO_POR_DEFECTO;
  process.stdout.write(`${clave.padEnd(14)} `);

  let crudos: Video[] = [];
  try {
    crudos = bajarPlaylist(programa.playlist);
  } catch {
    console.log('✗ yt-dlp no respondió (se conserva la emisión anterior)');
    fallos.push(clave);
    continue;
  }

  const cola = seleccionar(crudos, minimo);
  if (!cola.length) {
    console.log(`✗ ningún video supera ${minimo / 60} min (se conserva la anterior)`);
    fallos.push(clave);
    continue;
  }

  const total = cola.reduce((s, v) => s + v.seg, 0);
  writeFileSync(
    new URL(`${clave}.json`, DESTINO),
    `${JSON.stringify({ programa: programa.titulo, playlist: programa.playlist, videos: cola })}\n`
  );
  const descartados = crudos.length - crudos.filter((v) => v.seg >= minimo).length;
  console.log(
    `✓ ${String(cola.length).padStart(3)} videos · ${(total / 3600).toFixed(1)} h` +
      (descartados ? ` · ${descartados} descartados por cortos` : '')
  );
}

if (fallos.length) {
  console.error(`\nQuedaron sin actualizar: ${fallos.join(', ')}`);
  process.exit(1);
}
console.log('\nEmisión congelada en public/emision/');
