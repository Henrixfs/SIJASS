/**
 * Marca de versión del padrón en PostgreSQL (migración `0007`, spec `cache-padron`) y su efecto
 * por HTTP con una caché en un mapa. No necesita Redis.
 */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { aplicarContextoDeFilas } from '../../infraestructura/postgres/contexto-filas.js';
import { CacheMapa } from '../dobles.js';
import { nuevaClave, nuevoDni } from '../entorno-acceso.js';
import { crearPool } from './entorno.js';
import { crearMundo, type Mundo } from './entorno-api.js';

describe('marca de versión del padrón (PostgreSQL)', () => {
  const pool = crearPool();
  const cache = new CacheMapa();
  let m: Mundo;

  before(async () => {
    m = await crearMundo(pool, undefined, undefined, cache);
  });
  after(async () => {
    await m.api.cerrar();
    await pool.end();
  });

  const marca = async (jassId: string): Promise<string> => (await pool.query('SELECT marca FROM version_padron WHERE jass_id = $1', [jassId])).rows[0]?.marca;
  const insertar = (db: { query: (sql: string, valores: unknown[]) => Promise<unknown> }, jassId: string) =>
    db.query('INSERT INTO asociado (id, jass_id, nombre, documento) VALUES ($1, $2, $3, $4)', [randomUUID(), jassId, 'Directo', nuevoDni()]);

  test('un cambio hecho por SQL directo, fuera de la aplicación, también cambia la marca', async () => {
    const antes = await marca(m.esc.jassA);
    await pool.query('UPDATE asociado SET nombre = nombre WHERE id = $1', [m.esc.asociadoA1.id]);
    assert.notEqual(await marca(m.esc.jassA), antes);
  });

  test('la marca no cambia hasta confirmar y no bloquea a otra escritura de la misma JASS', async () => {
    const antes = await marca(m.esc.jassA);
    const lenta = await pool.connect();
    const rapida = await pool.connect();
    try {
      await lenta.query('BEGIN');
      await insertar(lenta, m.esc.jassA);
      assert.equal(await marca(m.esc.jassA), antes);
      // Con disparadores inmediatos esta escritura esperaría a la anterior y agotaría el límite.
      await rapida.query('BEGIN');
      await rapida.query("SET LOCAL lock_timeout = '2s'");
      await insertar(rapida, m.esc.jassA);
      await rapida.query('COMMIT');
      const intermedia = await marca(m.esc.jassA);
      assert.notEqual(intermedia, antes);
      await lenta.query('COMMIT');
      assert.notEqual(await marca(m.esc.jassA), intermedia);
    } finally {
      await rapida.query('ROLLBACK');
      await lenta.query('ROLLBACK');
      rapida.release();
      lenta.release();
    }
  });

  test('la aplicación solo lee la marca de su JASS y no puede escribirla', async () => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await aplicarContextoDeFilas(db, { jassId: m.esc.jassA });
      const { rows } = await db.query('SELECT jass_id FROM version_padron');
      assert.deepEqual(rows, [{ jass_id: m.esc.jassA }]);
      for (const sql of ['UPDATE version_padron SET marca = gen_random_uuid()', 'DELETE FROM version_padron']) {
        await db.query('SAVEPOINT intento');
        await assert.rejects(db.query(sql), /permission denied|permiso denegado/);
        await db.query('ROLLBACK TO SAVEPOINT intento');
      }
    } finally {
      await db.query('ROLLBACK');
      db.release();
    }
  });

  test('por HTTP: se reutiliza el listado, un pago se ve enseguida y las JASS no se mezclan', async () => {
    const saldo = async (token: string, id: string): Promise<number> => {
      const r = await m.api.peticion('GET', '/v1/asociados', { token });
      assert.equal(r.estado, 200);
      assert.equal(r.cabeceras.get('cache-control'), 'no-store');
      return (r.cuerpo.asociados as { id: string; saldoCentimos: number }[]).find((a) => a.id === id)!.saldoCentimos;
    };
    const periodo = '2026-11';
    await m.api.peticion('POST', '/v1/cuotas/generar', { token: m.token.tesoreroA, cuerpo: { periodo, importeCentimos: 1500 } });
    assert.equal(await saldo(m.token.tesoreroA, m.esc.asociadoA1.id), 1500);
    const entradas = cache.entradas.size;
    assert.equal(await saldo(m.token.tesoreroA, m.esc.asociadoA1.id), 1500);
    assert.equal(cache.entradas.size, entradas, 'la segunda lectura no guarda otra entrada');

    const cuenta = await m.api.peticion('GET', `/v1/asociados/${m.esc.asociadoA1.id}/estado-de-cuenta`, { token: m.token.tesoreroA });
    const pago = await m.api.peticion('POST', '/v1/pagos', {
      token: m.token.tesoreroA,
      cuerpo: { cuotaId: cuenta.cuerpo.cuotas[0].id, importeCentimos: 400, comprobante: 'CACHE-1' },
      cabeceras: { 'idempotency-key': nuevaClave() },
    });
    assert.ok(pago.estado < 300, pago.texto);
    assert.equal(await saldo(m.token.tesoreroA, m.esc.asociadoA1.id), 1100);

    const b = await m.api.peticion('GET', '/v1/asociados', { token: m.token.tesoreroB });
    assert.deepEqual(b.cuerpo.asociados.map((a: { id: string }) => a.id), [m.esc.asociadoB1.id]);
    assert.equal((await m.api.peticion('GET', '/v1/asociados', { token: m.token.operadorA })).estado, 403);
  });
});
