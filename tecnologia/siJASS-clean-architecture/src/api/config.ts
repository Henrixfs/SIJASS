import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { MAX_DIARIO_POR_DEFECTO, MODELO_GEMINI_POR_DEFECTO } from '../infraestructura/proveedor-gemini.js';

/** Proveedor de modelo de lenguaje elegido (s2d). Sin `clave` la API arranca y no lo usa. */
export interface ConfiguracionLlm {
  readonly clave: string | undefined;
  readonly modelo: string;
  readonly maxDiario: number;
}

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
  /** Redacción del asistente con un modelo de lenguaje (s2d, ADR-019); `undefined` = solo citas. */
  readonly llm: ConfiguracionLlm | undefined;
  /** Réplica de lectura de PostgreSQL para el portal (s3a, ADR-021); `undefined` = todo a la principal. */
  readonly databaseUrlLectura: string | undefined;
  /** Conexiones máximas de cada pool, principal y réplica (`DB_POOL_MAX`, por defecto 10). */
  readonly tamanoPool: number;
  /** Procesos de la API en esta máquina (`API_PROCESOS`: entero o `auto`; por defecto 1; s3d). */
  readonly procesos: number;
}

export const TAMANO_POOL_POR_DEFECTO = 10;
const TAMANO_POOL_MAXIMO = 200;

/** Valida la dirección de la réplica sin repetirla en el error: lleva la clave de la base. */
function leerDatabaseUrlLectura(valor: string | undefined): string | undefined {
  const url = (valor ?? '').trim();
  if (url === '') return undefined;
  const protocolo = URL.canParse(url) ? new URL(url).protocol : '';
  if (protocolo !== 'postgres:' && protocolo !== 'postgresql:') throw new Error('DATABASE_URL_LECTURA inválida: se espera postgres://… o postgresql://…');
  return url;
}

const PROCESOS_MAXIMO = 32;

/** `auto` = una por CPU disponible; vacío = 1, como antes de `s3d`. */
export function leerProcesos(valor: string | undefined, cpus: () => number = availableParallelism): number {
  const texto = (valor ?? '').trim().toLowerCase();
  if (texto === '') return 1;
  if (texto === 'auto') return Math.min(Math.max(1, cpus()), PROCESOS_MAXIMO);
  const n = Number(texto);
  if (!Number.isInteger(n) || n < 1 || n > PROCESOS_MAXIMO) throw new Error(`API_PROCESOS inválido: entero de 1 a ${PROCESOS_MAXIMO} o «auto».`);
  return n;
}

function leerTamanoPool(valor: string | undefined): number {
  const texto = (valor ?? '').trim();
  if (texto === '') return TAMANO_POOL_POR_DEFECTO;
  const n = Number(texto);
  if (!Number.isInteger(n) || n < 1 || n > TAMANO_POOL_MAXIMO) throw new Error(`DB_POOL_MAX inválido: entero de 1 a ${TAMANO_POOL_MAXIMO}.`);
  return n;
}

/** Solo las variables propias de SIJASS: un `GEMINI_API_KEY` del equipo no activa nada. Ningún error repite valores. */
function leerLlm(env: NodeJS.ProcessEnv): ConfiguracionLlm | undefined {
  const proveedor = (env.ASISTENTE_LLM_PROVEEDOR ?? '').trim();
  if (proveedor === '') return undefined;
  if (proveedor !== 'gemini') throw new Error('ASISTENTE_LLM_PROVEEDOR no admitido: use «gemini» o déjelo vacío.');
  const modelo = (env.ASISTENTE_LLM_MODELO ?? '').trim() || MODELO_GEMINI_POR_DEFECTO;
  if (!/^[a-z0-9.-]{1,80}$/.test(modelo)) throw new Error('ASISTENTE_LLM_MODELO inválido: se espera un nombre de modelo como gemini-3.5-flash-lite.');
  const tope = (env.ASISTENTE_LLM_MAX_DIARIO ?? '').trim();
  const maxDiario = tope === '' ? MAX_DIARIO_POR_DEFECTO : Number(tope);
  if (!Number.isInteger(maxDiario) || maxDiario < 1 || maxDiario > 100_000) throw new Error('ASISTENTE_LLM_MAX_DIARIO inválido: entero de 1 a 100000.');
  return { clave: (env.ASISTENTE_LLM_API_KEY ?? '').trim() || undefined, modelo, maxDiario };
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
  return {
    jwtSecret,
    databaseUrl,
    puerto,
    origenesPermitidos,
    directorioWeb,
    corpusDir,
    archivoOpenapi,
    confiarEnProxy,
    redisUrl,
    llm: leerLlm(env),
    databaseUrlLectura: leerDatabaseUrlLectura(env.DATABASE_URL_LECTURA),
    tamanoPool: leerTamanoPool(env.DB_POOL_MAX),
    procesos: leerProcesos(env.API_PROCESOS),
  };
}
