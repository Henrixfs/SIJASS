import type { ContextoTransaccion, RepositoriosAcceso, UnidadDeTrabajoAcceso } from '../dominio/puertos-acceso.js';

/** Tiempo que la réplica se deja de usar tras un fallo (s3a, design.md D5). */
export const PAUSA_REPLICA_MS = 15_000;

/** Códigos de PostgreSQL que indican que la réplica no puede atender, no un error del negocio. */
const CODIGOS_REPLICA = new Set([
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (arrancando o en recuperación)
  '53300', // too_many_connections
  '40001', // conflicto con la recuperación en una réplica en espera activa
]);
/** Errores de red de Node.js al conectar o durante la consulta. */
const CODIGOS_RED = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE']);
/** Mensajes de `pg` sin código: tiempo de conexión agotado o conexión cortada. */
const MENSAJES = /timeout exceeded when trying to connect|Connection terminated|connection timeout/i;

/**
 * ¿El error dice que la réplica no está disponible? Solo entonces se repite la lectura en la
 * principal: un permiso denegado, un recurso ajeno o un dato inválido se entregan tal cual.
 */
export function esFalloDeReplica(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const codigo = (error as { code?: unknown }).code;
  if (typeof codigo === 'string') {
    if (codigo.startsWith('08') || CODIGOS_REPLICA.has(codigo) || CODIGOS_RED.has(codigo)) return true;
  }
  return MENSAJES.test(error.message);
}

export interface OpcionesLecturaConRespaldo {
  readonly esFallo?: (error: unknown) => boolean;
  readonly pausaMs?: number;
  /** Milisegundos actuales; costura de pruebas. */
  readonly ahora?: () => number;
  /** Aviso sin datos de la solicitud ni direcciones. */
  readonly registrar?: (mensaje: string) => void;
}

/**
 * Lecturas en la réplica con respaldo en la base principal (s3a, design.md D5). Si la réplica no
 * responde, la misma lectura se repite en la principal (es segura: no escribe) y la réplica se
 * omite durante `pausaMs` para no sumar esperas; después se vuelve a probar.
 */
export class UnidadDeLecturaConRespaldo implements UnidadDeTrabajoAcceso {
  private pausadaHasta = 0;
  private readonly esFallo: (error: unknown) => boolean;
  private readonly pausaMs: number;
  private readonly ahora: () => number;
  private readonly registrar: (mensaje: string) => void;

  constructor(
    private readonly replica: UnidadDeTrabajoAcceso,
    private readonly principal: UnidadDeTrabajoAcceso,
    opciones: OpcionesLecturaConRespaldo = {},
  ) {
    this.esFallo = opciones.esFallo ?? esFalloDeReplica;
    this.pausaMs = opciones.pausaMs ?? PAUSA_REPLICA_MS;
    this.ahora = opciones.ahora ?? Date.now;
    this.registrar = opciones.registrar ?? (() => undefined);
  }

  /** `true` mientras la réplica está en pausa tras un fallo. */
  get enPausa(): boolean {
    return this.ahora() < this.pausadaHasta;
  }

  async ejecutar<T>(trabajo: (repos: RepositoriosAcceso) => Promise<T>, contexto: ContextoTransaccion): Promise<T> {
    if (this.enPausa) return this.principal.ejecutar(trabajo, contexto);
    try {
      return await this.replica.ejecutar(trabajo, contexto);
    } catch (error) {
      if (!this.esFallo(error)) throw error;
      this.pausadaHasta = this.ahora() + this.pausaMs;
      this.registrar(`Base de datos: la réplica de lectura no respondió; se lee de la principal durante ${Math.round(this.pausaMs / 1000)} s.`);
      return this.principal.ejecutar(trabajo, contexto);
    }
  }
}
