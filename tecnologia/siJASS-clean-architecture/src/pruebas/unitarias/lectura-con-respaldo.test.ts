/** Réplica de lectura con respaldo en la principal y su uso en el portal (s3a, spec `replica-lectura`). */
import { before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import type { ContextoTransaccion, RepositoriosAcceso, UnidadDeTrabajoAcceso } from '../../dominio/puertos-acceso.js';
import { ErrorAccesoDenegado } from '../../dominio/errores.js';
import { esFalloDeReplica, PAUSA_REPLICA_MS, UnidadDeLecturaConRespaldo } from '../../infraestructura/lectura-con-respaldo.js';
import { UnidadDeTrabajoAccesoMemoria } from '../../infraestructura/memoria-acceso.js';
import { paraLeer } from '../../aplicacion/acceso/comun.js';
import { CLAVE, crearEntorno, nuevaClave, sembrarEscenario, type Entorno, type Escenario } from '../entorno-acceso.js';

const conCodigo = (code: string, mensaje = 'fallo') => Object.assign(new Error(mensaje), { code });

/** Unidad de pruebas: cuenta las llamadas y falla con el error indicado mientras lo tenga. */
class UnidadEspia implements UnidadDeTrabajoAcceso {
  llamadas = 0;
  contextos: ContextoTransaccion[] = [];
  constructor(
    private readonly base: UnidadDeTrabajoAcceso,
    public fallo?: unknown,
  ) {}
  async ejecutar<T>(trabajo: (repos: RepositoriosAcceso) => Promise<T>, contexto: ContextoTransaccion): Promise<T> {
    this.llamadas += 1;
    this.contextos.push(contexto);
    if (this.fallo !== undefined) throw this.fallo;
    return this.base.ejecutar(trabajo, contexto);
  }
}

describe('qué errores cuentan como réplica no disponible', () => {
  test('conexión, apagado, arranque, demasiadas conexiones y conflicto de recuperación', () => {
    for (const c of ['08006', '08001', '08P01', '57P01', '57P02', '57P03', '53300', '40001']) assert.equal(esFalloDeReplica(conCodigo(c)), true, c);
    for (const c of ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND']) assert.equal(esFalloDeReplica(conCodigo(c)), true, c);
    assert.equal(esFalloDeReplica(new Error('timeout exceeded when trying to connect')), true);
    assert.equal(esFalloDeReplica(new Error('Connection terminated unexpectedly')), true);
  });
  test('errores del negocio o de SQL no cuentan: se entregan tal cual', () => {
    assert.equal(esFalloDeReplica(new ErrorAccesoDenegado('recurso-ajeno')), false);
    for (const c of ['25006', '42501', '23505', '22P02']) assert.equal(esFalloDeReplica(conCodigo(c)), false, c);
    assert.equal(esFalloDeReplica(new Error('otra cosa')), false);
    assert.equal(esFalloDeReplica('ECONNREFUSED'), false);
    assert.equal(esFalloDeReplica(undefined), false);
  });
});

describe('unidad de lectura con respaldo', () => {
  const contexto: ContextoTransaccion = { sistema: true };
  const trabajo = async () => 'dato';

  function armar(fallo?: unknown) {
    let reloj = 1_000_000;
    const avisos: string[] = [];
    const replica = new UnidadEspia(new UnidadDeTrabajoAccesoMemoria(), fallo);
    const principal = new UnidadEspia(new UnidadDeTrabajoAccesoMemoria());
    const lectura = new UnidadDeLecturaConRespaldo(replica, principal, { ahora: () => reloj, registrar: (m) => avisos.push(m) });
    return { replica, principal, lectura, avisos, avanzar: (ms: number) => void (reloj += ms) };
  }

  test('con la réplica sana lee de la réplica con el mismo contexto', async () => {
    const { replica, principal, lectura } = armar();
    assert.equal(await lectura.ejecutar(trabajo, { jassId: '11111111-1111-1111-1111-111111111111' }), 'dato');
    assert.equal(replica.llamadas, 1);
    assert.equal(principal.llamadas, 0);
    assert.deepEqual(replica.contextos, [{ jassId: '11111111-1111-1111-1111-111111111111' }]);
  });

  test('réplica caída: la misma lectura se responde desde la principal y se avisa sin datos', async () => {
    const { replica, principal, lectura, avisos } = armar(conCodigo('ECONNREFUSED', 'connect ECONNREFUSED 10.0.0.9:5432'));
    assert.equal(await lectura.ejecutar(trabajo, contexto), 'dato');
    assert.equal(replica.llamadas, 1);
    assert.equal(principal.llamadas, 1);
    assert.deepEqual(principal.contextos, [contexto]);
    assert.equal(avisos.length, 1);
    assert.ok(!avisos[0].includes('10.0.0.9'), 'el aviso no repite la dirección');
  });

  test('cortocircuito: durante la pausa no se espera a la réplica; después se vuelve a probar', async () => {
    const { replica, principal, lectura, avanzar } = armar(conCodigo('57P03'));
    await lectura.ejecutar(trabajo, contexto);
    assert.equal(lectura.enPausa, true);
    await lectura.ejecutar(trabajo, contexto);
    await lectura.ejecutar(trabajo, contexto);
    assert.equal(replica.llamadas, 1, 'en pausa la réplica no se toca');
    assert.equal(principal.llamadas, 3);

    replica.fallo = undefined; // la réplica se recupera
    avanzar(PAUSA_REPLICA_MS - 1);
    await lectura.ejecutar(trabajo, contexto);
    assert.equal(replica.llamadas, 1, 'todavía en pausa');
    avanzar(1);
    assert.equal(lectura.enPausa, false);
    await lectura.ejecutar(trabajo, contexto);
    assert.equal(replica.llamadas, 2, 'pasada la pausa vuelve a la réplica');
    assert.equal(principal.llamadas, 4);
  });

  test('un error del negocio no se repite en la principal ni pausa la réplica', async () => {
    const { principal, lectura } = armar(new ErrorAccesoDenegado('recurso-ajeno'));
    await assert.rejects(lectura.ejecutar(trabajo, contexto), ErrorAccesoDenegado);
    assert.equal(principal.llamadas, 0);
    assert.equal(lectura.enPausa, false);
  });

  test('si la principal también falla, se entrega su error', async () => {
    const replica = new UnidadEspia(new UnidadDeTrabajoAccesoMemoria(), conCodigo('08006'));
    const principal = new UnidadEspia(new UnidadDeTrabajoAccesoMemoria(), conCodigo('08006', 'principal caída'));
    const lectura = new UnidadDeLecturaConRespaldo(replica, principal);
    await assert.rejects(lectura.ejecutar(trabajo, contexto), /principal caída/);
  });

  test('sin opciones usa la pausa por defecto y el reloj real', async () => {
    const lectura = new UnidadDeLecturaConRespaldo(new UnidadEspia(new UnidadDeTrabajoAccesoMemoria(), conCodigo('08006')), new UnidadDeTrabajoAccesoMemoria());
    await lectura.ejecutar(trabajo, contexto);
    assert.equal(lectura.enPausa, true);
  });
});

describe('qué casos de uso leen de la réplica', () => {
  let e: Entorno;
  let esc: Escenario;
  let lectura: UnidadEspia;
  let principal: UnidadEspia;

  before(async () => {
    const memoria = new UnidadDeTrabajoAccesoMemoria();
    principal = new UnidadEspia(memoria);
    lectura = new UnidadEspia(memoria);
    e = crearEntorno(principal, { secuencial: true, unidadDeLectura: lectura });
    esc = await sembrarEscenario(e);
    await e.casos.generarCuotas.ejecutar(esc.tesoreroA.actor, { periodo: '2026-11', importeCentimos: 1500 });
  });

  test('sin réplica, paraLeer devuelve la principal', () => {
    const unidad = new UnidadDeTrabajoAccesoMemoria();
    assert.equal(paraLeer({ unidadDeTrabajo: unidad }), unidad);
    assert.equal(paraLeer({ unidadDeTrabajo: unidad, unidadDeLectura: lectura }), lectura);
  });

  test('el portal del asociado lee de la réplica, en la JASS del asociado', async () => {
    const antes = { lectura: lectura.llamadas, principal: principal.llamadas };
    const cuenta = await e.casos.portal.ejecutar(esc.asociadoA1.cuenta.actor);
    assert.equal(cuenta.asociado.id, esc.asociadoA1.id);
    assert.equal(cuenta.cuotas.length, 1);
    assert.equal(lectura.llamadas, antes.lectura + 1);
    assert.equal(principal.llamadas, antes.principal);
    assert.deepEqual(lectura.contextos.at(-1), { jassId: esc.asociadoA1.cuenta.actor.jassId });
  });

  test('la autorización, el personal y los cobros siguen en la principal', async () => {
    const antes = lectura.llamadas;
    const sesion = await e.casos.autenticar.ejecutar({ documento: esc.asociadoA1.cuenta.documento, contrasena: CLAVE });
    await e.casos.autorizar.ejecutar(sesion.tokenAcceso);
    await e.casos.listarAsociados.ejecutar(esc.tesoreroA.actor);
    const estado = await e.casos.estadoDeCuenta.ejecutar(esc.tesoreroA.actor, esc.asociadoA1.id);
    const cuotaId = estado.cuotas[0].id;
    await e.casos.registrarPago.ejecutar(esc.tesoreroA.actor, { cuotaId, importeCentimos: 500, comprobante: 'REPLICA-1' }, nuevaClave());
    assert.equal(lectura.llamadas, antes, 'ninguno de estos pasos usó la réplica');
  });
});
