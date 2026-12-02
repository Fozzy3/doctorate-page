/**
 * Estado del CMS en D1 (binding CMS_DB): secretos TOTP cifrados, anti-replay,
 * bloqueo por códigos fallidos y auditoría. Las tablas se crean al primer uso.
 *
 * Reiniciar el 2FA de un editor (celular perdido):
 *   DELETE FROM editores WHERE correo = 'persona@udistrital.edu.co';
 * En su siguiente ingreso vuelve a enrolarse.
 */

export const MAX_FALLOS = 5;

const listas = new WeakSet();

async function preparar(db) {
  if (listas.has(db)) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS editores (
        correo TEXT PRIMARY KEY,
        secreto TEXT NOT NULL,          -- secreto TOTP cifrado con AES-GCM (CMS_CLAVE)
        confirmado INTEGER NOT NULL DEFAULT 0,
        ultimo INTEGER NOT NULL DEFAULT -1, -- último contador TOTP aceptado (anti-replay)
        fallos INTEGER NOT NULL DEFAULT 0,
        bloqueado_hasta INTEGER NOT NULL DEFAULT 0,
        creado TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS auditoria (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fecha TEXT NOT NULL,
        correo TEXT,
        ip TEXT,
        accion TEXT NOT NULL,
        archivo TEXT,
        detalle TEXT
      )`
    ),
  ]);
  listas.add(db);
}

export async function editor(db, correo) {
  await preparar(db);
  return db.prepare('SELECT * FROM editores WHERE correo = ?1').bind(correo).first();
}

export async function crearEditor(db, correo, secretoCifrado, fecha) {
  await preparar(db);
  await db.prepare('INSERT OR IGNORE INTO editores (correo, secreto, creado) VALUES (?1, ?2, ?3)').bind(correo, secretoCifrado, fecha).run();
}

/** Acepta el código de forma atómica: si dos peticiones traen el mismo, solo una gana. */
export async function aceptarCodigo(db, correo, contador) {
  const r = await db
    .prepare('UPDATE editores SET ultimo = ?1, fallos = 0, confirmado = 1 WHERE correo = ?2 AND ultimo < ?1')
    .bind(contador, correo)
    .run();
  return r.meta.changes === 1;
}

/** Suma un fallo; al llegar a MAX_FALLOS bloquea hasta `bloqueoHasta` y reinicia el conteo. */
export async function registrarFallo(db, correo, bloqueoHasta) {
  await db
    .prepare(
      `UPDATE editores SET
        bloqueado_hasta = CASE WHEN fallos + 1 >= ?3 THEN ?2 ELSE bloqueado_hasta END,
        fallos = CASE WHEN fallos + 1 >= ?3 THEN 0 ELSE fallos + 1 END
      WHERE correo = ?1`
    )
    .bind(correo, bloqueoHasta, MAX_FALLOS)
    .run();
}

export async function auditar(db, { fecha, correo, ip, accion, archivo = null, detalle = null }) {
  await preparar(db);
  await db
    .prepare('INSERT INTO auditoria (fecha, correo, ip, accion, archivo, detalle) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(fecha, correo ?? null, ip ?? null, accion, archivo, detalle)
    .run();
}
