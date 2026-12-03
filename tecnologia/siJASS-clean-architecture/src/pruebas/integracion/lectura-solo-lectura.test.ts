/**
 * Unidad de lectura sobre PostgreSQL sin réplica real (s3a, spec `replica-lectura`): la
 * transacción de solo lectura rechaza escrituras y una réplica inalcanzable no falla el portal.
 */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { UnidadDeTrabajoAccesoPostgres } from '../../infraestructura/postgres/unidad-de-trabajo-acceso-postgres.js';
import { UnidadDeLecturaConRespaldo } from '../../infraestructura/lectura-con-respaldo.js';
import { componer } from '../../api/composicion.js';
import { crearEntorno, sembrarEscenario, type Entorno, type Escenario } from '../entorno-acceso.js';
import { crearPool, obtenerDatabaseUrl } from './entorno.js';

describe('lectura de solo lectura y respaldo (PostgreSQL)', () => {
  const pool = crearPool();
  // Nada escucha en el puerto 1: la «réplica» no acepta conexiones.
  const poolMuerto = new pg.Pool({ connectionString: 'postgres://sijass:sijass@127.0.0.1:1/sijass', max: 2, connectionTimeoutMillis: 500 });
  poolMuerto.on('error', () => undefined);
  const principal = new UnidadDeTrabajoAccesoPostgres(pool);
  const soloLectura = new UnidadDeTrabajoAccesoPostgres(pool, undefined, { soloLectura: true });
  let e: Entorno;
  let esc: Escenario;
  let lectura: UnidadDeLecturaConRespaldo;
  const avisos: string[] = [];

  before(async () => {
    lectura = new UnidadDeLecturaConRespaldo(new UnidadDeTrabajoAccesoPostgres(poolMuerto, undefined, { soloLectura: true }), principal, { registrar: (m) => avisos.push(m) });
    e = crearEntorno(principal, { unidadDeLectura: lectura });
    esc = await sembrarEscenario(e);
    await e.casos.generarCuotas.ejecutar(esc.tesoreroA.actor, { periodo: '2026-11', importeCentimos: 1500 });
  });
  after(async () => {
    await pool.end();
    await poolMuerto.end();
  });

  test('una transacción de solo lectura rechaza escribir y no deja nada', async () => {
    const id = randomUUID();
    await assert.rejects(
      soloLectura.ejecutar((r) => r.jass.crear({ id, nombre: `solo-lectura-${id}` }), { sistema: true }),
      (err: Error & { code?: string }) => err.code === '25006',
    );
    assert.equal(await principal.ejecutar((r) => r.jass.existe(id), { sistema: true }), false);
  });

  test('la misma transacción de solo lectura sí puede leer con seguridad por filas', async () => {
    const asociado = await soloLectura.ejecutar((r) => r.asociados.buscar(esc.jassA, esc.asociadoA1.id), { jassId: esc.jassA });
    assert.equal(asociado?.id, esc.asociadoA1.id);
    const ajeno = await soloLectura.ejecutar((r) => r.asociados.buscar(esc.jassB, esc.asociadoA1.id), { jassId: esc.jassB });
    assert.equal(ajeno, undefined, 'desde otra JASS no se ve');
  });

  test('con la réplica inalcanzable el portal responde desde la principal', async () => {
    const cuenta = await e.casos.portal.ejecutar(esc.asociadoA1.cuenta.actor);
    assert.equal(cuenta.asociado.id, esc.asociadoA1.id);
    assert.equal(cuenta.cuotas.length, 1);
    assert.equal(lectura.enPausa, true);
    assert.equal(avisos.length, 1);
  });

  test('la composición crea el pool de la réplica solo si se configura', async () => {
    const jwtSecret = 's'.repeat(32);
    const sin = componer({ databaseUrl: obtenerDatabaseUrl(), jwtSecret }, 1, () => undefined);
    assert.equal(sin.poolLectura, undefined);
    assert.equal(sin.dependencias.unidadDeLectura, undefined);
    await sin.pool.end();

    const mensajes: string[] = [];
    const con = componer({ databaseUrl: obtenerDatabaseUrl(), databaseUrlLectura: obtenerDatabaseUrl(), jwtSecret, tamanoPool: 3 }, undefined, (m) => mensajes.push(m));
    assert.ok(con.poolLectura);
    assert.equal(con.poolLectura.options.max, 3);
    assert.equal(con.pool.options.max, 3);
    assert.ok(con.dependencias.unidadDeLectura instanceof UnidadDeLecturaConRespaldo);
    assert.ok(mensajes.some((m) => m.includes('réplica')));
    assert.ok(!mensajes.some((m) => m.includes('sijass:sijass')), 'el aviso no repite la dirección');
    await con.pool.end();
    await con.poolLectura.end();
  });
});
