/**
 * Punto de entrada de la API: `npm run api` (requiere `JWT_SECRET` y `DATABASE_URL`; `REDIS_URL`,
 * `DATABASE_URL_LECTURA`, `DB_POOL_MAX` y `API_PROCESOS` son opcionales).
 */
import cluster from 'node:cluster';
import { crearAplicacion } from './aplicacion.js';
import { componer } from './composicion.js';
import { leerConfiguracion, type ConfiguracionApi } from './config.js';
import { supervisar } from './procesos.js';

async function arrancarProceso(config: ConfiguracionApi): Promise<void> {
  const { pool, poolLectura, casos, cache } = componer(config); // lanza ErrorCorpus si el manifiesto del asistente no es válido
  const app = await crearAplicacion({ casos, origenesPermitidos: config.origenesPermitidos, directorioWeb: config.directorioWeb, archivoOpenapi: config.archivoOpenapi, confiarEnProxy: config.confiarEnProxy });

  let cerrando = false;
  const cerrar = async (): Promise<void> => {
    // Con varios procesos, Ctrl+C llega a todos y además el principal reenvía SIGTERM: se cierra una vez.
    if (cerrando) return;
    cerrando = true;
    await app.close();
    await pool.end();
    await poolLectura?.end();
    cache?.cerrar();
    process.exit(0);
  };
  process.on('SIGINT', () => void cerrar());
  process.on('SIGTERM', () => void cerrar());

  await app.listen(config.puerto, '0.0.0.0');
  console.log(`API SIJASS escuchando en el puerto ${config.puerto}${cluster.isWorker ? ` (proceso ${cluster.worker?.id})` : ''}`);
}

const config = leerConfiguracion();
if (config.procesos > 1 && cluster.isPrimary) {
  // s3d: un proceso por CPU; el principal solo supervisa (design.md D1–D2).
  console.log(`API SIJASS: ${config.procesos} procesos en el puerto ${config.puerto}`);
  supervisar(cluster, config.procesos, { registrar: (m) => console.warn(m), salir: (codigo) => process.exit(codigo), senales: process });
} else {
  await arrancarProceso(config);
}
