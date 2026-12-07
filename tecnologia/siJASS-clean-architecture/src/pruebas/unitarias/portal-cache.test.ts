/** Caché del estado de cuenta del portal sobre la memoria (spec `cache-portal`, s3c). */
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { ErrorAccesoDenegado } from '../../dominio/errores.js';
import type { CacheTexto } from '../../dominio/puertos-cache.js';
import type { DecoradorRepositoriosAcceso } from '../../dominio/puertos-acceso.js';
import { UnidadDeTrabajoAccesoMemoria, AlmacenAccesoMemoria } from '../../infraestructura/memoria-acceso.js';
import { CacheMapa } from '../dobles.js';
import { crearEntorno, nuevaClave, sembrarEscenario } from '../entorno-acceso.js';

/** Escenario con una cuota, la caché pedida y un contador de cuántas veces se armó un estado de cuenta. */
async function preparar(cache: CacheTexto | undefined) {
  const contador = { calculos: 0, marcas: 0 };
  const contar: DecoradorRepositoriosAcceso = (r) => ({
    ...r,
    cuotas: Object.assign(Object.create(r.cuotas), {
      listarPorAsociado: async (jassId: string, asociadoId: string) => {
        contador.calculos += 1;
        return r.cuotas.listarPorAsociado(jassId, asociadoId);
      },
    }),
    asociados: Object.assign(Object.create(r.asociados), {
      versionPadron: async (jassId: string) => {
        contador.marcas += 1;
        return r.asociados.versionPadron(jassId);
      },
    }),
  });
  const e = crearEntorno(new UnidadDeTrabajoAccesoMemoria(new AlmacenAccesoMemoria(), contar), { cache });
  const esc = await sembrarEscenario(e);
  await e.casos.generarCuotas.ejecutar(esc.tesoreroA.actor, { periodo: '2026-11', importeCentimos: 1500 });
  const portal = (actor = esc.asociadoA1.cuenta.actor) => e.casos.portal.ejecutar(actor);
  contador.calculos = 0;
  return { e, esc, contador, portal };
}

describe('caché del portal', () => {
  test('sin caché configurada se calcula siempre y no se consulta la marca', async () => {
    const { contador, portal } = await preparar(undefined);
    await portal();
    await portal();
    assert.equal(contador.calculos, 2);
    assert.equal(contador.marcas, 0);
  });

  test('la segunda visita sin cambios es igual y no vuelve a calcular; vence a los 10 minutos', async () => {
    const cache = new CacheMapa();
    const { contador, portal } = await preparar(cache);
    const primera = await portal();
    const segunda = await portal();
    assert.deepEqual(segunda, primera);
    assert.equal(contador.calculos, 1);
    assert.deepEqual(cache.vencimientos, [600]);
  });

  test('diez visitas simultáneas sin entrada calculan una sola vez', async () => {
    const { contador, portal } = await preparar(new CacheMapa());
    const resultados = await Promise.all(Array.from({ length: 10 }, () => portal()));
    assert.equal(contador.calculos, 1);
    for (const r of resultados) assert.deepEqual(r, resultados[0]);
  });

  test('un pago y su reversa, cuotas nuevas y una baja se ven en la visita siguiente', async () => {
    const { e, esc, portal } = await preparar(new CacheMapa());
    const actor = esc.tesoreroA.actor;
    const inicial = await portal();
    assert.equal(inicial.saldoCentimos, 1500);
    const { pago } = await e.casos.registrarPago.ejecutar(actor, { cuotaId: inicial.cuotas[0].id, importeCentimos: 600, comprobante: 'C-1' }, nuevaClave());
    const pagado = await portal();
    assert.equal(pagado.saldoCentimos, 900);
    assert.equal(pagado.pagos[0].estado, 'vigente');
    await e.casos.reversarPago.ejecutar(actor, pago.id, { motivo: 'error' });
    const revertido = await portal();
    assert.equal(revertido.saldoCentimos, 1500);
    assert.equal(revertido.pagos[0].estado, 'revertido');
    await e.casos.generarCuotas.ejecutar(actor, { periodo: '2026-10', importeCentimos: 500 });
    assert.equal((await portal()).cuotas.length, 2);
    await e.casos.darDeBaja.ejecutar(actor, esc.asociadoA1.id);
    assert.equal((await portal()).asociado.estado, 'baja');
  });

  test('al cambiar el mes se recalcula aunque nadie haya escrito', async () => {
    const { e, esc, contador, portal } = await preparar(new CacheMapa());
    await e.casos.generarCuotas.ejecutar(esc.tesoreroA.actor, { periodo: '2026-12', importeCentimos: 400 });
    assert.equal((await portal()).saldoCentimos, 1500, 'la cuota de diciembre aún no se debe');
    const antes = contador.calculos;
    e.reloj.avanzar(20 * 24 * 60 * 60 * 1000);
    assert.equal((await portal()).saldoCentimos, 1900);
    assert.equal(contador.calculos - antes, 1);
  });

  test('cada asociado recibe solo lo suyo, también con entradas guardadas, y cada JASS tiene sus claves', async () => {
    const cache = new CacheMapa();
    const { esc, portal } = await preparar(cache);
    for (let vuelta = 0; vuelta < 2; vuelta += 1) {
      assert.equal((await portal(esc.asociadoA1.cuenta.actor)).asociado.id, esc.asociadoA1.id);
      assert.equal((await portal(esc.asociadoA2.cuenta.actor)).asociado.id, esc.asociadoA2.id);
    }
    const claves = [...cache.entradas.keys()];
    assert.equal(claves.length, 2);
    assert.ok(claves.every((k) => k.startsWith(`sijass:portal:f1:${esc.jassA}:`)));
    assert.ok(claves.some((k) => k.includes(`:${esc.asociadoA1.id}:`)) && claves.some((k) => k.includes(`:${esc.asociadoA2.id}:`)));
  });

  test('sin perfil de asociado se deniega antes de tocar la caché', async () => {
    const cache = new CacheMapa();
    const { esc, portal } = await preparar(cache);
    await portal();
    const lecturas = cache.lecturas.length;
    await assert.rejects(portal(esc.tesoreroA.actor), ErrorAccesoDenegado);
    await assert.rejects(portal(esc.operadorA.actor), ErrorAccesoDenegado);
    assert.equal(cache.lecturas.length, lecturas);
  });

  test('una entrada dañada, con otra forma o de otro asociado se ignora y se calcula desde la base', async () => {
    const cache = new CacheMapa();
    const { esc, contador, portal } = await preparar(cache);
    const correcta = await portal();
    const ajena = await portal(esc.asociadoA2.cuenta.actor);
    const clave = [...cache.entradas.keys()].find((k) => k.includes(`:${esc.asociadoA1.id}:`))!;
    const antes = contador.calculos;
    const dañadas = ['{no es json', '{}', '[]', JSON.stringify({ ...correcta, cuotas: [{ id: 1 }] }), JSON.stringify({ ...correcta, pagos: null }), JSON.stringify(ajena)];
    for (const dañada of dañadas) {
      cache.entradas.set(clave, dañada);
      assert.deepEqual(await portal(), correcta, dañada);
    }
    assert.equal(contador.calculos - antes, dañadas.length);
  });

  test('una caché que falla no hace fallar la visita', async () => {
    const rota: CacheTexto = {
      leer: async () => {
        throw new Error('sin caché');
      },
      guardar: async () => {
        throw new Error('sin caché');
      },
    };
    const { contador, portal } = await preparar(rota);
    assert.equal((await portal()).saldoCentimos, 1500);
    assert.equal((await portal()).saldoCentimos, 1500);
    assert.equal(contador.calculos, 2);
  });
});
