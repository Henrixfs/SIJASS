/**
 * Reutilización del listado del padrón (s2c-cache-padron, design.md D1, D5–D7). La clave lleva la
 * JASS, el mes vigente y la marca de versión que PostgreSQL cambia con cada escritura, así que nunca
 * se borra nada: una entrada vieja deja de pedirse y vence sola.
 */
import type { CacheTexto } from '../../dominio/puertos-cache.js';
import type { ResumenAsociado } from './padron.js';
import { ReutilizacionEnCache } from './reutilizacion-en-cache.js';

/** Versión del formato guardado: se incrementa si cambia la forma de `ResumenAsociado`. */
const FORMATO = 'f1';
export const VENCIMIENTO_PADRON_S = 3600;

export interface PedidoListado {
  readonly jassId: string;
  readonly periodo: string;
  readonly marca: string;
}

function esResumen(valor: unknown): valor is ResumenAsociado {
  if (typeof valor !== 'object' || valor === null) return false;
  const v = valor as Record<string, unknown>;
  return typeof v.saldoCentimos === 'number' && [v.id, v.nombre, v.documento, v.estado, v.acceso].every((x) => typeof x === 'string');
}

const esListado = (valor: unknown): valor is ResumenAsociado[] => Array.isArray(valor) && valor.every(esResumen);

export class ListadoEnCache {
  private readonly reutilizacion: ReutilizacionEnCache<ResumenAsociado[]>;

  constructor(cache: CacheTexto) {
    this.reutilizacion = new ReutilizacionEnCache(cache, VENCIMIENTO_PADRON_S, esListado);
  }

  obtener(pedido: PedidoListado, calcular: () => Promise<ResumenAsociado[]>): Promise<ResumenAsociado[]> {
    return this.reutilizacion.obtener(`sijass:padron:${FORMATO}:${pedido.jassId}:${pedido.periodo}:${pedido.marca}`, calcular);
  }
}
