/**
 * Punto de entrada de la API: `npm run api` (requiere `JWT_SECRET` y `DATABASE_URL`; `REDIS_URL`,
 * `DATABASE_URL_LECTURA` y `DB_POOL_MAX` son opcionales).
 */
import { crearAplicacion } from './aplicacion.js';
import { componer } from './composicion.js';
import { leerConfiguracion } from './config.js';

const config = leerConfiguracion();
const { pool, poolLectura, casos, cache } = componer(config); // lanza ErrorCorpus si el manifiesto del asistente no es válido
const app = await crearAplicacion({ casos, origenesPermitidos: config.origenesPermitidos, directorioWeb: config.directorioWeb, archivoOpenapi: config.archivoOpenapi, confiarEnProxy: config.confiarEnProxy });

const cerrar = async (): Promise<void> => {
  await app.close();
  await pool.end();
  await poolLectura?.end();
  cache?.cerrar();
  process.exit(0);
};
process.on('SIGINT', () => void cerrar());
process.on('SIGTERM', () => void cerrar());

await app.listen(config.puerto, '0.0.0.0');
console.log(`API SIJASS escuchando en el puerto ${config.puerto}`);
