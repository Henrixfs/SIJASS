/**
 * La API con PostgreSQL y un Redis real (`npm run test:integration:cache`; exige `DATABASE_URL` y
 * `REDIS_URL`). Entre la API y Redis hay un intermediario TCP que la prueba corta y restablece.
 */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { createClient } from 'redis';
import type { DecoradorRepositoriosAcceso } from '../../dominio/puertos-acceso.js';
import { conectarCacheRedis, type CacheRedis } from '../../infraestructura/cache-redis.js';
import { nuevaClave } from '../entorno-acceso.js';
import { crearPool } from '../integracion/entorno.js';
import { crearMundo, type Mundo } from '../integracion/entorno-api.js';

function direccionDeRedis(): URL {
  const url = process.env.REDIS_URL?.trim();
  if (!url) throw new Error('Falta REDIS_URL: estas pruebas exigen un Redis (docker compose --profile cache up -d --wait).');
  return new URL(url);
}

/** Intermediario TCP: `cortar()` simula la caída de Redis y `restablecer()` su vuelta. */
function crearIntermediario(destino: URL) {
  const abiertos = new Set<Socket>();
  let servidor: Server | undefined;
  let puerto = 0;
  return {
    async restablecer(): Promise<number> {
      servidor = createServer((entrada) => {
        const salida = connect(Number(destino.port || 6379), destino.hostname);
        for (const s of [entrada, salida]) {
          abiertos.add(s);
          s.on('error', () => undefined);
          s.on('close', () => {
            abiertos.delete(s);
            entrada.destroy();
            salida.destroy();
          });
        }
        entrada.pipe(salida).pipe(entrada);
      });
      await new Promise<void>((resolver) => servidor!.listen(puerto, '127.0.0.1', resolver));
      puerto = (servidor.address() as AddressInfo).port;
      return puerto;
    },
    async cortar(): Promise<void> {
      const cerrado = new Promise<void>((resolver) => servidor!.close(() => resolver()));
      for (const s of abiertos) s.destroy();
      await cerrado;
    },
  };
}

async function esperar(condicion: () => boolean, que: string): Promise<void> {
  for (let i = 0; i < 200 && !condicion(); i += 1) await new Promise((r) => setTimeout(r, 50));
  assert.ok(condicion(), que);
}

describe('caché del padrón con Redis', () => {
  const destino = direccionDeRedis();
  const pool = crearPool();
  const intermediario = crearIntermediario(destino);
  const directo = createClient({ url: destino.href });
  let calculos = 0;
  const contar: DecoradorRepositoriosAcceso = (r) => ({
    ...r,
    pagos: Object.assign(Object.create(r.pagos), {
      listarPorJass: (jassId: string) => {
        calculos += 1;
        return r.pagos.listarPorJass(jassId);
      },
    }),
  });
  let cache: CacheRedis;
  let m: Mundo;

  before(async () => {
    await directo.connect();
    const puerto = await intermediario.restablecer();
    const url = new URL(destino.href);
    url.hostname = '127.0.0.1';
    url.port = String(puerto);
    cache = conectarCacheRedis(url.href, () => undefined);
    await esperar(() => cache.disponible, 'la caché debe conectar');
    m = await crearMundo(pool, contar, undefined, cache);
    await m.api.peticion('POST', '/v1/cuotas/generar', { token: m.token.tesoreroA, cuerpo: { periodo: '2026-11', importeCentimos: 1500 } });
  });
  after(async () => {
    await m?.api.cerrar();
    cache?.cerrar();
    await intermediario.cortar();
    directo.destroy();
    await pool.end();
  });

  const clavesDe = (jassId: string) => directo.keys(`sijass:padron:*:${jassId}:*`);
  async function saldoA1(): Promise<number> {
    const r = await m.api.peticion('GET', '/v1/asociados', { token: m.token.tesoreroA });
    assert.equal(r.estado, 200, r.texto);
    return (r.cuerpo.asociados as { id: string; saldoCentimos: number }[]).find((a) => a.id === m.esc.asociadoA1.id)!.saldoCentimos;
  }
  async function pagar(importeCentimos: number): Promise<void> {
    const cuenta = await m.api.peticion('GET', `/v1/asociados/${m.esc.asociadoA1.id}/estado-de-cuenta`, { token: m.token.tesoreroA });
    const r = await m.api.peticion('POST', '/v1/pagos', {
      token: m.token.tesoreroA,
      cuerpo: { cuotaId: cuenta.cuerpo.cuotas[0].id, importeCentimos, comprobante: `R-${importeCentimos}` },
      cabeceras: { 'idempotency-key': nuevaClave() },
    });
    assert.ok(r.estado < 300, r.texto);
  }

  test('guarda una entrada con vencimiento y la reutiliza', async () => {
    const antes = calculos;
    assert.equal(await saldoA1(), 1500);
    assert.equal(await saldoA1(), 1500);
    assert.equal(calculos - antes, 1);
    const claves = await clavesDe(m.esc.jassA);
    assert.equal(claves.length, 1);
    const vence = await directo.ttl(claves[0]);
    assert.ok(vence > 3500 && vence <= 3600, `vence en ${vence} s`);
  });

  test('un pago se ve en la lectura siguiente', async () => {
    await saldoA1();
    await pagar(300);
    assert.equal(await saldoA1(), 1200);
  });

  test('cada JASS tiene su entrada y recibe solo lo suyo', async () => {
    for (let vuelta = 0; vuelta < 2; vuelta += 1) {
      const b = await m.api.peticion('GET', '/v1/asociados', { token: m.token.tesoreroB });
      assert.deepEqual(b.cuerpo.asociados.map((a: { id: string }) => a.id), [m.esc.asociadoB1.id]);
    }
    assert.equal((await clavesDe(m.esc.jassB)).length, 1);
  });

  test('con Redis caído la API responde correcto, y al volver reutiliza de nuevo', async () => {
    await intermediario.cortar();
    await esperar(() => !cache.disponible, 'la caché debe notar la caída');
    await pagar(200);
    const antes = calculos;
    assert.equal(await saldoA1(), 1000);
    assert.equal(await saldoA1(), 1000);
    assert.equal(calculos - antes, 2, 'sin caché se calcula cada vez');

    await intermediario.restablecer();
    await esperar(() => cache.disponible, 'la caché debe reconectar');
    const despues = calculos;
    assert.equal(await saldoA1(), 1000);
    assert.equal(await saldoA1(), 1000);
    assert.equal(calculos - despues, 1);
  });
});
