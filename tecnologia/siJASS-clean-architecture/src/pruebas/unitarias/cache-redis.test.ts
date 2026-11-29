/** El adaptador de Redis nunca falla ni bloquea (spec `cache-padron`, «Caché opcional»). */
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { CacheRedis, conectarCacheRedis, type ClienteCache } from '../../infraestructura/cache-redis.js';

function cliente(cambios: Partial<ClienteCache> = {}) {
  const llamadas: string[] = [];
  const base: ClienteCache = {
    disponible: true,
    leer: async (clave) => {
      llamadas.push(`leer ${clave}`);
      return clave === 'hay' ? 'valor' : null;
    },
    guardar: async (clave, valor, segundos) => {
      llamadas.push(`guardar ${clave} ${valor} ${segundos}`);
    },
    cerrar: () => {
      llamadas.push('cerrar');
    },
    ...cambios,
  };
  return { base, llamadas };
}

const falla = async (): Promise<never> => {
  throw new Error('fallo de red');
};
const nunca = () => new Promise<never>(() => undefined);

describe('adaptador de caché Redis', () => {
  test('lee, guarda con vencimiento y cierra', async () => {
    const { base, llamadas } = cliente();
    const cache = new CacheRedis(base);
    assert.equal(cache.disponible, true);
    assert.equal(await cache.leer('hay'), 'valor');
    assert.equal(await cache.leer('no-hay'), undefined);
    await cache.guardar('k', 'v', 60);
    cache.cerrar();
    assert.deepEqual(llamadas, ['leer hay', 'leer no-hay', 'guardar k v 60', 'cerrar']);
  });

  test('sin conexión responde sin enviar órdenes', async () => {
    const { base, llamadas } = cliente({ disponible: false });
    const cache = new CacheRedis(base);
    assert.equal(await cache.leer('hay'), undefined);
    await cache.guardar('k', 'v', 60);
    assert.deepEqual(llamadas, []);
  });

  test('una orden que falla no propaga el error', async () => {
    const cache = new CacheRedis(cliente({ leer: falla, guardar: falla }).base);
    assert.equal(await cache.leer('hay'), undefined);
    await cache.guardar('k', 'v', 60);
  });

  test('una orden que no responde se abandona al cumplirse el límite', async () => {
    const cache = new CacheRedis(cliente({ leer: nunca, guardar: nunca }).base, 20);
    const inicio = Date.now();
    assert.equal(await cache.leer('hay'), undefined);
    await cache.guardar('k', 'v', 60);
    assert.ok(Date.now() - inicio < 2000);
  });

  test('con Redis inalcanzable arranca, responde enseguida y avisa una vez, sin la dirección ni la clave', async () => {
    const avisos: string[] = [];
    // El puerto 1 no tiene a nadie escuchando.
    const cache = conectarCacheRedis('redis://:secreta@127.0.0.1:1', (m) => avisos.push(m));
    try {
      await new Promise((resolver) => setTimeout(resolver, 700));
      assert.equal(cache.disponible, false);
      assert.equal(await cache.leer('k'), undefined);
      await cache.guardar('k', 'v', 60);
      assert.equal(avisos.length, 1, avisos.join(' | '));
      assert.ok(!/secreta|127\.0\.0\.1|redis:\/\//.test(avisos[0]), avisos[0]);
    } finally {
      cache.cerrar();
      cache.cerrar(); // cerrar dos veces no falla
    }
  });
});
