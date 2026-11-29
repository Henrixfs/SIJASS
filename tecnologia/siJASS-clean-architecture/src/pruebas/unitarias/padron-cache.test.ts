/** Caché del listado del padrón sobre la memoria (spec `cache-padron`). */
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { ErrorAccesoDenegado } from '../../dominio/errores.js';
import type { CacheTexto } from '../../dominio/puertos-cache.js';
import type { DecoradorRepositoriosAcceso } from '../../dominio/puertos-acceso.js';
import { UnidadDeTrabajoAccesoMemoria, AlmacenAccesoMemoria } from '../../infraestructura/memoria-acceso.js';
import { CacheMapa } from '../dobles.js';
import { crearEntorno, nuevaClave, nuevoDni, sembrarEscenario } from '../entorno-acceso.js';

/** Escenario con cuotas, con la caché pedida y un contador de cuántas veces se calculó el listado. */
async function preparar(cache: CacheTexto | undefined) {
  const contador = { calculos: 0, marcas: 0, fallar: false };
  const contar: DecoradorRepositoriosAcceso = (r) => ({
    ...r,
    pagos: Object.assign(Object.create(r.pagos), {
      listarPorJass: async (jassId: string) => {
        contador.calculos += 1;
        if (contador.fallar) throw new Error('base caída');
        return r.pagos.listarPorJass(jassId);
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
  const listar = (actor = esc.tesoreroA.actor) => e.casos.listarAsociados.ejecutar(actor);
  const saldoA1 = async () => (await listar()).find((a) => a.id === esc.asociadoA1.id)!.saldoCentimos;
  return { e, esc, contador, listar, saldoA1 };
}

describe('caché del padrón', () => {
  test('sin caché configurada se calcula siempre y no se consulta la marca', async () => {
    const { contador, listar } = await preparar(undefined);
    await listar();
    await listar();
    assert.equal(contador.calculos, 2);
    assert.equal(contador.marcas, 0);
  });

  test('la segunda lectura sin cambios es igual y no vuelve a calcular; vence como máximo en una hora', async () => {
    const cache = new CacheMapa();
    const { contador, listar } = await preparar(cache);
    const primera = await listar();
    const segunda = await listar();
    assert.deepEqual(segunda, primera);
    assert.equal(contador.calculos, 1);
    assert.deepEqual(cache.vencimientos, [3600]);
  });

  test('un pago, su reversa, un alta y una baja se ven en la lectura siguiente', async () => {
    const { e, esc, listar, saldoA1 } = await preparar(new CacheMapa());
    const actor = esc.tesoreroA.actor;
    assert.equal(await saldoA1(), 1500);
    const cuota = (await e.casos.estadoDeCuenta.ejecutar(actor, esc.asociadoA1.id)).cuotas[0].id;
    const { pago } = await e.casos.registrarPago.ejecutar(actor, { cuotaId: cuota, importeCentimos: 600, comprobante: 'C-1' }, nuevaClave());
    assert.equal(await saldoA1(), 900);
    await e.casos.reversarPago.ejecutar(actor, pago.id, { motivo: 'error' });
    assert.equal(await saldoA1(), 1500);
    const nuevo = await e.casos.registrarAsociado.ejecutar(actor, { nombre: 'Nueva Familia', documento: nuevoDni() });
    assert.equal((await listar()).find((a) => a.id === nuevo.id)?.acceso, 'sin-acceso');
    await e.casos.crearAcceso.ejecutar(actor, nuevo.id);
    assert.equal((await listar()).find((a) => a.id === nuevo.id)?.acceso, 'activo');
    await e.casos.darDeBaja.ejecutar(actor, nuevo.id);
    assert.equal((await listar()).find((a) => a.id === nuevo.id)?.estado, 'baja');
  });

  test('al cambiar el mes se recalcula aunque nadie haya escrito', async () => {
    const { e, esc, contador, saldoA1 } = await preparar(new CacheMapa());
    await e.casos.generarCuotas.ejecutar(esc.tesoreroA.actor, { periodo: '2026-12', importeCentimos: 400 });
    assert.equal(await saldoA1(), 1500, 'la cuota de diciembre aún no se debe');
    e.reloj.avanzar(20 * 24 * 60 * 60 * 1000);
    assert.equal(await saldoA1(), 1900);
    assert.equal(contador.calculos, 2);
  });

  test('diez lecturas simultáneas sin entrada calculan una sola vez', async () => {
    const { contador, listar } = await preparar(new CacheMapa());
    const resultados = await Promise.all(Array.from({ length: 10 }, () => listar()));
    assert.equal(contador.calculos, 1);
    for (const r of resultados) assert.deepEqual(r, resultados[0]);
  });

  test('si el cálculo falla, fallan quienes lo esperaban y el siguiente intento vuelve a calcular', async () => {
    const { contador, listar } = await preparar(new CacheMapa());
    contador.fallar = true;
    const intentos = await Promise.allSettled([listar(), listar(), listar()]);
    assert.ok(intentos.every((i) => i.status === 'rejected'));
    contador.fallar = false;
    assert.ok((await listar()).length >= 2);
  });

  test('cada JASS recibe solo lo suyo, también con entradas guardadas', async () => {
    const cache = new CacheMapa();
    const { esc, listar } = await preparar(cache);
    for (let vuelta = 0; vuelta < 2; vuelta += 1) {
      const a = await listar(esc.tesoreroA.actor);
      const b = await listar(esc.tesoreroB.actor);
      assert.ok(a.some((x) => x.id === esc.asociadoA1.id) && a.every((x) => x.id !== esc.asociadoB1.id));
      assert.deepEqual(b.map((x) => x.id), [esc.asociadoB1.id]);
    }
    const claves = [...cache.entradas.keys()];
    assert.equal(claves.length, 2);
    assert.ok(claves.some((k) => k.includes(`:${esc.jassA}:`)) && claves.some((k) => k.includes(`:${esc.jassB}:`)));
  });

  test('sin permiso se deniega antes de tocar la caché, aunque haya una entrada guardada', async () => {
    const cache = new CacheMapa();
    const { esc, listar } = await preparar(cache);
    await listar();
    const lecturas = cache.lecturas.length;
    await assert.rejects(listar(esc.operadorA.actor), ErrorAccesoDenegado);
    await assert.rejects(listar(esc.asociadoA1.cuenta.actor), ErrorAccesoDenegado);
    assert.equal(cache.lecturas.length, lecturas);
  });

  test('una entrada dañada o con otra forma se ignora y se recalcula', async () => {
    const cache = new CacheMapa();
    const { contador, listar } = await preparar(cache);
    const correcta = await listar();
    const clave = [...cache.entradas.keys()][0];
    for (const dañada of ['{no es json', '{}', '[1]', '[{"id":"x"}]', '[null]']) {
      cache.entradas.set(clave, dañada);
      assert.deepEqual(await listar(), correcta, dañada);
    }
    assert.equal(contador.calculos, 6);
  });

  test('una caché que falla no hace fallar la solicitud', async () => {
    const rota: CacheTexto = {
      leer: async () => {
        throw new Error('sin caché');
      },
      guardar: async () => {
        throw new Error('sin caché');
      },
    };
    const { contador, listar } = await preparar(rota);
    assert.ok((await listar()).length >= 2);
    assert.ok((await listar()).length >= 2);
    assert.equal(contador.calculos, 2);
  });
});
