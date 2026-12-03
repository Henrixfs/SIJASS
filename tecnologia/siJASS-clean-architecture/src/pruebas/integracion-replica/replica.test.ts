/**
 * Portal del asociado leído de una réplica real de PostgreSQL en streaming
 * (`npm run test:integration:replica`; exige `DATABASE_URL` y `DATABASE_URL_LECTURA`, véase
 * `scripts/replica-lectura.sh`). Spec `replica-lectura`.
 */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import pg from 'pg';
import { UnidadDeTrabajoAccesoPostgres } from '../../infraestructura/postgres/unidad-de-trabajo-acceso-postgres.js';
import { UnidadDeLecturaConRespaldo } from '../../infraestructura/lectura-con-respaldo.js';
import type { ContextoTransaccion, RepositoriosAcceso, UnidadDeTrabajoAcceso } from '../../dominio/puertos-acceso.js';
import { crearEntorno, nuevaClave, sembrarEscenario, type Entorno, type Escenario } from '../entorno-acceso.js';
import { crearPool } from '../integracion/entorno.js';

function direccionDeReplica(): string {
  const url = process.env.DATABASE_URL_LECTURA?.trim();
  if (!url) throw new Error('Falta DATABASE_URL_LECTURA: estas pruebas exigen una réplica (bash scripts/replica-lectura.sh <contenedor>).');
  return url;
}

/** Cuenta cuántas lecturas atendió la réplica. */
class Contador implements UnidadDeTrabajoAcceso {
  llamadas = 0;
  constructor(private readonly base: UnidadDeTrabajoAcceso) {}
  ejecutar<T>(trabajo: (repos: RepositoriosAcceso) => Promise<T>, contexto: ContextoTransaccion): Promise<T> {
    this.llamadas += 1;
    return this.base.ejecutar(trabajo, contexto);
  }
}

describe('portal en una réplica real de PostgreSQL', () => {
  const pool = crearPool();
  const poolReplica = new pg.Pool({ connectionString: direccionDeReplica(), max: 4, connectionTimeoutMillis: 2000 });
  const principal = new UnidadDeTrabajoAccesoPostgres(pool);
  const replica = new Contador(new UnidadDeTrabajoAccesoPostgres(poolReplica, undefined, { soloLectura: true }));
  const lectura = new UnidadDeLecturaConRespaldo(replica, principal);
  let e: Entorno;
  let esc: Escenario;

  /** Espera a que la réplica aplique todo lo que la principal ya confirmó. */
  async function alcanzar(): Promise<void> {
    const { rows } = await pool.query<{ lsn: string }>('SELECT pg_current_wal_lsn()::text AS lsn');
    for (let i = 0; i < 100; i++) {
      const r = await poolReplica.query<{ al_dia: boolean }>('SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS al_dia', [rows[0].lsn]);
      if (r.rows[0].al_dia) return;
      await new Promise((listo) => setTimeout(listo, 50));
    }
    throw new Error('la réplica no alcanzó a la principal en 5 s');
  }

  before(async () => {
    e = crearEntorno(principal, { unidadDeLectura: lectura });
    esc = await sembrarEscenario(e);
    await e.casos.generarCuotas.ejecutar(esc.tesoreroA.actor, { periodo: '2026-11', importeCentimos: 1500 });
    await alcanzar();
  });
  after(async () => {
    await pool.end();
    await poolReplica.end();
  });

  test('la dirección de lectura es de verdad una réplica en espera activa', async () => {
    assert.equal((await poolReplica.query('SELECT pg_is_in_recovery() AS r')).rows[0].r, true);
    assert.equal((await pool.query('SELECT pg_is_in_recovery() AS r')).rows[0].r, false);
  });

  test('el portal se lee de la réplica y coincide con lo que ve el tesorero en la principal', async () => {
    const antes = replica.llamadas;
    const portal = await e.casos.portal.ejecutar(esc.asociadoA1.cuenta.actor);
    const tesoreria = await e.casos.estadoDeCuenta.ejecutar(esc.tesoreroA.actor, esc.asociadoA1.id);
    assert.equal(replica.llamadas, antes + 1);
    assert.equal(portal.saldoCentimos, tesoreria.saldoCentimos);
    assert.deepEqual(portal.cuotas.map((c) => c.id), tesoreria.cuotas.map((c) => c.id));
  });

  test('un pago confirmado en la principal llega al portal leído de la réplica', async () => {
    const actor = esc.asociadoA2.cuenta.actor;
    const base = (await e.casos.portal.ejecutar(actor)).saldoCentimos;
    const cuotaId = (await e.casos.estadoDeCuenta.ejecutar(esc.tesoreroA.actor, esc.asociadoA2.id)).cuotas[0].id;
    await e.casos.registrarPago.ejecutar(esc.tesoreroA.actor, { cuotaId, importeCentimos: 700, comprobante: 'REPLICA-1' }, nuevaClave());
    await alcanzar();
    const tras = await e.casos.portal.ejecutar(actor);
    assert.equal(tras.saldoCentimos, base - 700);
    assert.equal(tras.pagos.find((p) => p.comprobante === 'REPLICA-1')?.estado, 'vigente');
    assert.equal(lectura.enPausa, false, 'nunca hizo falta la principal');
  });

  test('la seguridad por filas se aplica igual en la réplica', async () => {
    const ajeno = await replica.ejecutar((r) => r.asociados.buscar(esc.jassB, esc.asociadoA1.id), { jassId: esc.jassB });
    assert.equal(ajeno, undefined);
    const sinJass = await replica.ejecutar((r) => r.asociados.buscar(esc.jassA, esc.asociadoA1.id), { sistema: true });
    assert.equal(sinJass, undefined, 'en modo de sistema las tablas de negocio no muestran filas');
  });

  test('la réplica rechaza escribir aunque la transacción no fuera de solo lectura', async () => {
    const directa = new UnidadDeTrabajoAccesoPostgres(poolReplica);
    await assert.rejects(
      directa.ejecutar((r) => r.jass.crear({ id: '00000000-0000-4000-8000-000000000001', nombre: 'no-debe-existir' }), { sistema: true }),
      (err: Error & { code?: string }) => err.code === '25006',
    );
  });
});
