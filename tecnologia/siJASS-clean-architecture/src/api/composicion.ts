import pg from 'pg';
import type { DependenciasAcceso } from '../aplicacion/acceso/comun.js';
import { construirCasos, type Casos } from '../aplicacion/casos.js';
import { cargarCorpus, DIRECTORIO_CORPUS_EJEMPLO } from '../infraestructura/corpus-archivo.js';
import { fileURLToPath } from 'node:url';
import { UnidadDeTrabajoPostgres } from '../infraestructura/postgres/unidad-de-trabajo-postgres.js';
import { UnidadDeTrabajoAccesoPostgres } from '../infraestructura/postgres/unidad-de-trabajo-acceso-postgres.js';
import { ContrasenasScrypt } from '../infraestructura/seguridad/contrasenas-scrypt.js';
import { TokensHs256 } from '../infraestructura/seguridad/tokens-hs256.js';
import { GeneradorClavesAleatorio, palabrasDeClaveDeEntorno } from '../infraestructura/seguridad/generador-claves.js';
import { LimitadorDeIntentosMemoria } from '../infraestructura/limitador-memoria.js';
import { conectarCacheRedis, type CacheRedis } from '../infraestructura/cache-redis.js';
import { GeneradorIdsAleatorio, RelojSistema } from '../infraestructura/sistema.js';
import type { ProveedorLLM } from '../aplicacion/asistente.js';
import { motivoSinRedaccion, type MotivoSinRedaccion } from '../dominio/asistente/contexto.js';
import type { Corpus } from '../dominio/asistente/corpus.js';
import { ProveedorGemini } from '../infraestructura/proveedor-gemini.js';
import { ExtractorPdf } from '../infraestructura/extractor-pdf.js';
import type { ConfiguracionApi, ConfiguracionLlm } from './config.js';

const MOTIVOS: Record<MotivoSinRedaccion, string> = {
  'documentos-aprobados': 'solo se admite con documentos de EJEMPLO y el corpus tiene documentos aprobados',
  'sin-paginas': 'el corpus no tiene páginas que puedan enviarse',
  'base-demasiado-grande': 'las páginas del corpus superan el tamaño máximo',
};

/** El proveedor de modelo de lenguaje, si está elegido, tiene clave y la base puede enviarse. Avisa lo que decide. */
export function crearProveedor(llm: ConfiguracionLlm | undefined, corpus: Corpus, registrar: (mensaje: string) => void = console.warn): ProveedorLLM | undefined {
  if (!llm) return undefined;
  const desactivar = (motivo: string): undefined => void registrar(`Asistente: redacción con IA desactivada (${motivo}).`);
  if (llm.clave === undefined) return desactivar('falta ASISTENTE_LLM_API_KEY');
  const motivo = motivoSinRedaccion(corpus);
  if (motivo) return desactivar(MOTIVOS[motivo]);
  registrar(`Asistente: redacción con IA activa (Gemini, ${llm.modelo}). Las preguntas y las páginas del corpus o de los documentos cargados se envían a Google.`);
  return new ProveedorGemini({ clave: llm.clave, modelo: llm.modelo, maxDiario: llm.maxDiario, registrar });
}

export interface Composicion {
  readonly pool: pg.Pool;
  readonly casos: Casos;
  readonly dependencias: DependenciasAcceso;
  /** Solo si se configuró `REDIS_URL`; hay que cerrarla al apagar. */
  readonly cache: CacheRedis | undefined;
}

/** Composición de producción: PostgreSQL, `scrypt` con parámetros de producción y reloj real. */
export function componer(config: Pick<ConfiguracionApi, 'databaseUrl' | 'jwtSecret'> & { corpusDir?: string; redisUrl?: string; llm?: ConfiguracionLlm }, tamanoPool = 10): Composicion {
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: tamanoPool });
  const cache = config.redisUrl === undefined ? undefined : conectarCacheRedis(config.redisUrl);
  const dependencias: DependenciasAcceso = {
    unidadDeTrabajo: new UnidadDeTrabajoAccesoPostgres(pool),
    reloj: new RelojSistema(),
    ids: new GeneradorIdsAleatorio(),
    contrasenas: new ContrasenasScrypt(),
    tokens: new TokensHs256(config.jwtSecret),
    claves: new GeneradorClavesAleatorio(palabrasDeClaveDeEntorno(process.env)),
    limitador: new LimitadorDeIntentosMemoria(),
    extractor: new ExtractorPdf(),
    cache,
  };
  const corpus = cargarCorpus(config.corpusDir ?? fileURLToPath(DIRECTORIO_CORPUS_EJEMPLO));
  return { pool, cache, dependencias, casos: construirCasos(dependencias, new UnidadDeTrabajoPostgres(pool), corpus, crearProveedor(config.llm, corpus)) };
}
