/**
 * Autorización en una sola sentencia (s3d-api-multiproceso, design.md D3): da lo mismo que la
 * lectura en modo sistema dentro de la unidad de trabajo, no deja estado en la conexión y una baja
 * o una suspensión se aplican en la solicitud siguiente.
 */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { AutorizacionPostgres } from '../../infraestructura/postgres/acceso-postgres.js';
import { crearPool } from './entorno.js';
import { crearMundo, type Mundo } from './entorno-api.js';

describe('autorización en una sentencia (PostgreSQL)', () => {
  const pool = crearPool();
  const lectura = new AutorizacionPostgres(pool);
  let m: Mundo;
  before(async () => {
    m = await crearMundo(pool);
  });
  after(async () => {
    await m.api.cerrar();
    await pool.end();
  });

  const enTransaccion = (id: string) => m.api.entorno.dependencias.unidadDeTrabajo.ejecutar((r) => r.usuarios.buscarParaAutorizar(id), { sistema: true });

  test('da lo mismo que la lectura en transacción: personal, asociado, inexistente', async () => {
    for (const id of [m.esc.tesoreroA.usuarioId, m.esc.asociadoA1.cuenta.usuarioId, m.esc.tesoreroB.usuarioId, crypto.randomUUID()]) {
      assert.deepEqual(await lectura.buscar(id), await enTransaccion(id), id);
    }
    assert.equal((await lectura.buscar(m.esc.tesoreroA.usuarioId))?.membresia?.jassId, m.esc.jassA);
  });

  test('no deja rol ni contexto en la conexión', async () => {
    const cliente = await pool.connect();
    try {
      const { rows } = await cliente.query<{ rol: string; jass: string | null; sistema: string | null }>(
        "SELECT current_user AS rol, current_setting('app.jass_id', true) AS jass, current_setting('app.sistema', true) AS sistema",
      );
      assert.notEqual(rows[0].rol, 'sijass_app');
      assert.ok(!rows[0].jass && rows[0].sistema !== 'on', JSON.stringify(rows[0]));
    } finally {
      cliente.release();
    }
  });

  test('una cuenta desactivada y una JASS suspendida se rechazan en la solicitud siguiente', async () => {
    const yo = () => m.api.peticion('GET', '/v1/yo', { token: m.token.operadorB });
    assert.equal((await yo()).estado, 200);
    await m.api.entorno.dependencias.unidadDeTrabajo.ejecutar((r) => r.jass.cambiarEstado(m.esc.jassB, 'suspendida'), { sistema: true });
    const suspendida = await yo();
    assert.equal(suspendida.estado, 403, suspendida.texto);
    assert.deepEqual(await lectura.buscar(m.esc.operadorB.usuarioId), await enTransaccion(m.esc.operadorB.usuarioId));
    await m.api.entorno.dependencias.unidadDeTrabajo.ejecutar((r) => r.jass.cambiarEstado(m.esc.jassB, 'activa'), { sistema: true });
    assert.equal((await yo()).estado, 200);

    await m.api.entorno.dependencias.unidadDeTrabajo.ejecutar((r) => r.usuarios.cambiarEstado(m.esc.operadorB.usuarioId, 'inactivo'), { sistema: true });
    const desactivada = await yo();
    assert.equal(desactivada.estado, 403, desactivada.texto);
    assert.equal((await lectura.buscar(m.esc.operadorB.usuarioId))?.membresia, undefined);
    assert.deepEqual(await lectura.buscar(m.esc.operadorB.usuarioId), await enTransaccion(m.esc.operadorB.usuarioId));
  });
});
