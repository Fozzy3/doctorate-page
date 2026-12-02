/**
 * Check de la parrilla del canal. Correr con:
 *   node --experimental-strip-types scripts/probar-programacion.ts
 *
 * Cubre lo que no es obvio: que la semana esté cubierta hora por hora y qué
 * programa está vigente en los bordes (entre franjas y en el bucle semanal).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PROGRAMACION,
  PARRILLA,
  CATALOGO,
  HORAS,
  franjaVigente,
  franjaSiguiente,
  peso,
  emisionEnCurso,
  MINIMO_POR_DEFECTO,
  type Video,
} from '../src/data/programacion.ts';

// ── Integridad de la parrilla ────────────────────────────────────────────────

// Los 7 días con sus 8 bloques: 24/7 sin huecos
assert.equal(PROGRAMACION.length, 7 * HORAS.length, 'la semana no está completa');
for (let dia = 0; dia < 7; dia++) {
  assert.equal(PARRILLA[dia]?.length, HORAS.length, `el día ${dia} no cubre las 24 horas`);
  for (const hora of HORAS) {
    const casilla = PROGRAMACION.filter((f) => f.dia === dia && f.hora === hora);
    assert.equal(casilla.length, 1, `día ${dia} ${hora}:00 debe tener exactamente un programa`);
  }
}

// Los bloques cubren el día entero sin solaparse ni dejar hueco
assert.equal(HORAS[0], 0, 'el día debe empezar a las 00:00');
for (let i = 1; i < HORAS.length; i++) {
  assert.ok(HORAS[i] > HORAS[i - 1], 'las horas deben ir en orden ascendente');
}
assert.ok(HORAS.at(-1)! < 24, 'ninguna franja puede empezar a las 24:00 o más');

// Toda playlist tiene forma de ID de YouTube
for (const p of Object.values(CATALOGO)) {
  assert.match(p.playlist, /^(PL|UU)[\w-]{10,}$/, `playlist sospechosa: ${p.playlist}`);
  assert.ok(p.sinopsis.length > 10, `falta sinopsis en "${p.titulo}"`);
}

// Todo programa del catálogo se usa (si no, es peso muerto)
const usados = new Set(Object.values(PARRILLA).flat());
for (const id of Object.keys(CATALOGO)) {
  assert.ok(usados.has(id), `el programa "${id}" está en el catálogo pero no en la parrilla`);
}

// Ambos idiomas presentes: el usuario pidió español e inglés
const idiomas = new Set(PROGRAMACION.map((f) => f.idioma));
assert.ok(idiomas.has('es') && idiomas.has('en'), 'la parrilla debe mezclar español e inglés');

// ── Qué está al aire ─────────────────────────────────────────────────────────

// Lunes 7:00 → sigue el bloque que empezó a las 6:00
assert.equal(franjaVigente(peso(1, 7)).hora, 6);
assert.equal(franjaVigente(peso(1, 7)).dia, 1);

// Lunes 9:00 en punto → entra el bloque nuevo
assert.equal(franjaVigente(peso(1, 9)).hora, 9);

// Lunes 00:00 → primer bloque del lunes, no el último del domingo
assert.equal(franjaVigente(peso(1, 0)).dia, 1);
assert.equal(franjaVigente(peso(1, 0)).hora, 0);

// Sábado 23:00 → último bloque de la semana
assert.equal(franjaVigente(peso(6, 23)).dia, 6);
assert.equal(franjaVigente(peso(6, 23)).hora, 21);

// El bucle: después del último bloque del sábado sigue el primero del domingo
const tras = franjaSiguiente(peso(6, 23));
assert.equal(tras.dia, 0, 'tras el sábado a las 21:00 debe seguir el domingo');
assert.equal(tras.hora, 0);

// "A continuación" siempre apunta al bloque siguiente, no al actual
const ahora = franjaVigente(peso(3, 13));
const luego = franjaSiguiente(peso(3, 13));
assert.equal(ahora.hora, 12);
assert.equal(luego.hora, 15);

// ── Qué video está sonando ───────────────────────────────────────────────────

const TRES: Video[] = [
  { id: 'aaaaaaaaaaa', seg: 100, titulo: 'uno' },
  { id: 'bbbbbbbbbbb', seg: 200, titulo: 'dos' },
  { id: 'ccccccccccc', seg: 300, titulo: 'tres' },
];

// Dentro del primer video
assert.deepEqual(emisionEnCurso(TRES, 0), {
  indice: 0,
  video: TRES[0],
  start: 0,
  restante: 100,
});

// Justo en el corte: el segundo empieza en cero, no el primero otra vez
assert.equal(emisionEnCurso(TRES, 100)!.indice, 1);
assert.equal(emisionEnCurso(TRES, 100)!.start, 0);

// Un segundo antes del corte sigue el primero, a punto de terminar
assert.equal(emisionEnCurso(TRES, 99)!.restante, 1);

// En el tercero, a la mitad
assert.deepEqual(emisionEnCurso(TRES, 450), {
  indice: 2,
  video: TRES[2],
  start: 150,
  restante: 150,
});

// La emisión es un bucle: pasado el total vuelve a empezar, sin hueco
assert.deepEqual(emisionEnCurso(TRES, 600), emisionEnCurso(TRES, 0));
assert.deepEqual(emisionEnCurso(TRES, 1234), emisionEnCurso(TRES, 634));
// Un reloj por detrás de la época no puede tumbarla
assert.deepEqual(emisionEnCurso(TRES, -50), emisionEnCurso(TRES, 550));

// Sin videos no hay emisión, y no revienta
assert.equal(emisionEnCurso([], 42), null);

// Nunca se pide un arranque fuera del video ni se salta un segundo
for (let t = 0; t < 600; t++) {
  const e = emisionEnCurso(TRES, t)!;
  assert.ok(e.start >= 0 && e.start < e.video.seg, `start fuera del video en t=${t}`);
  assert.equal(e.restante, e.video.seg - e.start, `restante mal calculado en t=${t}`);
}

// Avanzar el reloj avanza la emisión: es lo que impide que se reinicie en cada visita
for (const t of [0, 37, 99, 100, 355, 599]) {
  const a = emisionEnCurso(TRES, t)!;
  const b = emisionEnCurso(TRES, t + 1)!;
  assert.ok(
    b.indice !== a.indice || b.start === a.start + 1,
    `el segundo ${t + 1} debe ir por delante del ${t}`
  );
}

// ── La emisión congelada ─────────────────────────────────────────────────────

// Cada programa de la parrilla tiene su archivo, con videos de verdad
for (const clave of new Set(Object.values(PARRILLA).flat())) {
  const ruta = new URL(`../public/emision/${clave}.json`, import.meta.url);
  let datos: { videos: Video[] };
  try {
    datos = JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    assert.fail(`falta public/emision/${clave}.json — correr scripts/generar-emisiones.ts`);
  }

  const minimo = CATALOGO[clave].minimo ?? MINIMO_POR_DEFECTO;
  assert.ok(datos.videos.length > 0, `emisión vacía en "${clave}"`);
  for (const v of datos.videos) {
    assert.match(v.id, /^[\w-]{11}$/, `id de video sospechoso en "${clave}": ${v.id}`);
    assert.ok(v.seg >= minimo, `"${clave}" trae un video de ${v.seg}s, bajo el mínimo ${minimo}s`);
    assert.ok(v.titulo.length > 0, `video sin título en "${clave}"`);
  }

  // Una franja dura 3 h: con menos material el programa se repite dentro de su turno
  const total = datos.videos.reduce((s, v) => s + v.seg, 0);
  if (total < 3 * 3600) {
    console.warn(`  ! "${clave}" solo tiene ${(total / 3600).toFixed(1)} h: se repetirá en su franja`);
  }
}

console.log(
  `✓ parrilla 24/7 íntegra: ${PROGRAMACION.length} franjas, ` +
    `${HORAS.length} bloques diarios, ${Object.keys(CATALOGO).length} programas`
);
