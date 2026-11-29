import { fileURLToPath } from 'node:url';

/**
 * Configuración de la API leída del entorno (design.md D2). La API **no arranca** sin un
 * `JWT_SECRET` de al menos 32 bytes ni sin `DATABASE_URL`: no hay valores por defecto.
 */
export interface ConfiguracionApi {
  readonly jwtSecret: string;
  readonly databaseUrl: string;
  readonly puerto: number;
  /** Orígenes autorizados para CORS; vacío = sin CORS (misma procedencia o proxy). */
  readonly origenesPermitidos: readonly string[];
  /** Directorio de la interfaz construida para servirla desde la API; `undefined` = no se sirve. */
  readonly directorioWeb: string | undefined;
  /** Directorio con `manifiesto.json` del corpus del asistente; sin él se usa el corpus de EJEMPLO. */
  readonly corpusDir: string | undefined;
  /** Archivo OpenAPI que se publica en `/docs`; sin él (o si no existe) no hay documentación interactiva. */
  readonly archivoOpenapi: string | undefined;
  /** Detrás de un proxy de confianza (Caddy): el origen de la solicitud sale de `X-Forwarded-For`. */
  readonly confiarEnProxy: boolean;
  /** Redis para la caché del listado del padrón (s2c); sin él la API funciona sin caché. */
  readonly redisUrl: string | undefined;
}

/** Valida la dirección sin repetirla en el error: lleva la clave de Redis. */
function leerRedisUrl(valor: string | undefined): string | undefined {
  const url = (valor ?? '').trim();
  if (url === '') return undefined;
  const protocolo = URL.canParse(url) ? new URL(url).protocol : '';
  if (protocolo !== 'redis:' && protocolo !== 'rediss:') throw new Error('REDIS_URL inválida: se espera redis://… o rediss://…');
  return url;
}

/** En el repositorio el contrato está en `docs/api/openapi.yaml` (cuatro niveles sobre `dist/api`). */
const ARCHIVO_OPENAPI_LOCAL = fileURLToPath(new URL('../../../../docs/api/openapi.yaml', import.meta.url));

export function leerConfiguracion(env: NodeJS.ProcessEnv = process.env): ConfiguracionApi {
  const jwtSecret = env.JWT_SECRET ?? '';
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('Falta JWT_SECRET o tiene menos de 32 bytes: la API no arranca sin un secreto de firma suficiente.');
  }
  const databaseUrl = (env.DATABASE_URL ?? '').trim();
  if (databaseUrl === '') throw new Error('Falta DATABASE_URL: la API no arranca sin base de datos.');
  const puerto = env.PORT === undefined || env.PORT === '' ? 3000 : Number(env.PORT);
  if (!Number.isInteger(puerto) || puerto < 0 || puerto > 65535) throw new Error(`PORT inválido: ${String(env.PORT)}`);
  const origenesPermitidos = (env.CORS_ORIGIN ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '');
  const directorioWeb = (env.WEB_DIR ?? '').trim() || undefined;
  const corpusDir = (env.ASISTENTE_CORPUS_DIR ?? '').trim() || undefined;
  const confiarEnProxy = (env.TRUST_PROXY ?? '').trim() === '1';
  const archivoOpenapi = (env.OPENAPI_FILE ?? '').trim() || ARCHIVO_OPENAPI_LOCAL;
  const redisUrl = leerRedisUrl(env.REDIS_URL);
  return { jwtSecret, databaseUrl, puerto, origenesPermitidos, directorioWeb, corpusDir, archivoOpenapi, confiarEnProxy, redisUrl };
}
