// Mide el padrón con lectores simultáneos y su efecto en el portal, con o sin caché (ADR-018).
// SOLO contra bases locales desechables (registra pagos de prueba). Pasos: crear la base, migrarla,
// sembrarla con `scripts/sembrar-carga.mjs 2000`, compilar la API y, desde la raíz del repositorio:
//   node tecnologia/carga/medir-cache-padron.mjs tecnologia/siJASS-clean-architecture <base> <archivoConLaClave> [redisUrl]
// La API se arranca en el puerto 3200 y PostgreSQL se espera en 127.0.0.1:5433.
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [api, base, archivoClave, redisUrl] = process.argv.slice(2);
const clave = readFileSync(archivoClave, 'utf8').trim();
const BASE = 'http://127.0.0.1:3200';
const SEGUNDOS = 25;
const PORTAL_POR_SEGUNDO = 10;

const entorno = {
  ...process.env,
  DATABASE_URL: `postgres://sijass:sijass@127.0.0.1:5433/${base}`,
  JWT_SECRET: randomBytes(48).toString('hex'),
  PORT: '3200',
};
delete entorno.REDIS_URL;
if (redisUrl) entorno.REDIS_URL = redisUrl;
const dirApi = resolve(api);
const proceso = spawn(process.execPath, ['dist/api/main.js'], { cwd: dirApi, env: entorno, stdio: ['ignore', 'ignore', 'inherit'] });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

let redis;
if (redisUrl) {
  redis = createRequire(join(dirApi, 'package.json'))('redis').createClient({ url: redisUrl });
  await redis.connect();
}
async function estadisticas() {
  if (!redis) return null;
  const texto = await redis.info('stats');
  const n = (k) => Number(new RegExp(`${k}:(\\d+)`).exec(texto)[1]);
  return { aciertos: n('keyspace_hits'), fallos: n('keyspace_misses') };
}

async function pedir(ruta, token, opciones = {}) {
  const t = performance.now();
  try {
    const r = await fetch(BASE + ruta, { ...opciones, headers: { Authorization: `Bearer ${token}`, ...opciones.headers }, signal: AbortSignal.timeout(60_000) });
    const texto = await r.text();
    return { ms: performance.now() - t, ok: r.status < 300, estado: r.status, texto };
  } catch (e) {
    return { ms: performance.now() - t, ok: false, estado: 0, texto: String(e) };
  }
}
async function entrar(documento, tipo) {
  const r = await fetch(`${BASE}/v1/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ documento, contrasena: clave, tipo }),
  });
  if (r.status !== 200) throw new Error(`login ${r.status} ${await r.text()}`);
  return (await r.json()).tokenAcceso;
}
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]) : null; };

/** Paga 1 sol cada segundo y comprueba que el listado pedido justo después ya lo refleja. */
async function escritor(personal, pendientes, fin, cuenta) {
  while (performance.now() < fin && pendientes.length) {
    const inicio = performance.now();
    const { asociadoId, cuotaId, saldo } = pendientes.shift();
    const pago = await pedir('/v1/pagos', personal, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify({ cuotaId, importeCentimos: 100, comprobante: `MED-${randomUUID().slice(0, 8)}` }),
    });
    if (!pago.ok) { cuenta.erroresPago++; cuenta.detalle = pago.texto; }
    else {
      cuenta.pagos++;
      const lista = await pedir('/v1/asociados', personal);
      const fila = lista.ok && JSON.parse(lista.texto).asociados.find((a) => a.id === asociadoId);
      if (!fila || fila.saldoCentimos !== saldo - 100) cuenta.atrasados++;
    }
    await dormir(Math.max(0, 1000 - (performance.now() - inicio)));
  }
}

async function escenario(lectores, conPagos, personal, asociados, pendientes) {
  const padron = []; const portal = []; let errores = 0;
  const cuenta = { pagos: 0, erroresPago: 0, atrasados: 0 };
  const antes = await estadisticas();
  const fin = performance.now() + SEGUNDOS * 1000;
  const bucles = Array.from({ length: lectores }, async () => {
    while (performance.now() < fin) {
      const r = await pedir('/v1/asociados', personal);
      r.ok ? padron.push(r.ms) : errores++;
    }
  });
  if (conPagos) bucles.push(escritor(personal, pendientes, fin, cuenta));
  const sondas = []; let i = 0;
  while (performance.now() < fin) {
    sondas.push(pedir('/v1/portal/saldo', asociados[i++ % asociados.length]).then((r) => { r.ok ? portal.push(r.ms) : errores++; }));
    await dormir(1000 / PORTAL_POR_SEGUNDO);
  }
  await Promise.all([...bucles, ...sondas]);
  const despues = await estadisticas();
  return {
    lectores, conPagos,
    padronPorSegundo: Math.round((padron.length / SEGUNDOS) * 10) / 10,
    padronP50: pct(padron, 0.5), padronP95: pct(padron, 0.95),
    portalP50: pct(portal, 0.5), portalP95: pct(portal, 0.95),
    errores,
    ...(conPagos ? cuenta : {}),
    ...(antes ? { aciertosRedis: despues.aciertos - antes.aciertos, fallosRedis: despues.fallos - antes.fallos } : {}),
  };
}

try {
  let lista = false;
  for (let i = 0; i < 120 && !lista; i++) {
    try { lista = (await fetch(`${BASE}/v1/salud`)).ok; } catch { /* aún arrancando */ }
    if (!lista) await dormir(500);
  }
  if (!lista) throw new Error('la API no respondió');
  const personal = await entrar('99999999', 'administrador');
  const asociados = [];
  for (let i = 1; i <= 30; i++) asociados.push(await entrar(`9${String(i).padStart(7, '0')}`, 'asociado'));
  let muestra;
  for (let i = 0; i < 5; i++) muestra = await pedir('/v1/asociados', personal);
  const filas = JSON.parse(muestra.texto).asociados;
  console.log(JSON.stringify({ cache: Boolean(redisUrl), asociados: filas.length, bytes: muestra.texto.length }));
  const pendientes = [];
  for (const f of filas.slice(0, 40)) {
    const estado = await pedir(`/v1/asociados/${f.id}/estado-de-cuenta`, personal);
    const cuota = JSON.parse(estado.texto).cuotas.find((c) => c.pendienteCentimos >= 100 && c.periodo <= JSON.parse(estado.texto).periodoActual);
    if (cuota) pendientes.push({ asociadoId: f.id, cuotaId: cuota.id, saldo: f.saldoCentimos });
  }
  for (const n of [0, 1, 2, 5, 10, 20]) console.log(JSON.stringify(await escenario(n, false, personal, asociados, pendientes)));
  console.log(JSON.stringify(await escenario(5, true, personal, asociados, pendientes)));
} finally {
  proceso.kill();
  redis?.destroy();
}
