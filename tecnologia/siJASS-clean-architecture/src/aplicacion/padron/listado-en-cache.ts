/**
 * Reutilización del listado del padrón (s2c-cache-padron, design.md D1, D5–D7). La clave lleva la
 * JASS, el mes vigente y la marca de versión que PostgreSQL cambia con cada escritura, así que nunca
 * se borra nada: una entrada vieja deja de pedirse y vence sola.
 */
import type { CacheTexto } from '../../dominio/puertos-cache.js';
import type { ResumenAsociado } from './padron.js';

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

/** `undefined` si no hay nada guardado o lo guardado no se puede interpretar. */
function interpretar(texto: string | undefined): ResumenAsociado[] | undefined {
  if (texto === undefined) return undefined;
  try {
    const valor: unknown = JSON.parse(texto);
    return Array.isArray(valor) && valor.every(esResumen) ? valor : undefined;
  } catch {
    return undefined;
  }
}

export class ListadoEnCache {
  /** Cálculos en marcha por clave: las solicitudes simultáneas comparten el mismo. */
  private readonly enCurso = new Map<string, Promise<ResumenAsociado[]>>();

  constructor(private readonly cache: CacheTexto) {}

  obtener(pedido: PedidoListado, calcular: () => Promise<ResumenAsociado[]>): Promise<ResumenAsociado[]> {
    const clave = `sijass:padron:${FORMATO}:${pedido.jassId}:${pedido.periodo}:${pedido.marca}`;
    const pendiente = this.enCurso.get(clave);
    if (pendiente) return pendiente;
    const nuevo = this.leerOCalcular(clave, calcular).finally(() => this.enCurso.delete(clave));
    this.enCurso.set(clave, nuevo);
    return nuevo;
  }

  private async leerOCalcular(clave: string, calcular: () => Promise<ResumenAsociado[]>): Promise<ResumenAsociado[]> {
    // El puerto no debe lanzar; aun así, un fallo de la caché nunca puede hacer fallar la solicitud.
    const guardado = interpretar(await this.cache.leer(clave).catch(() => undefined));
    if (guardado) return guardado;
    const lista = await calcular();
    await this.cache.guardar(clave, JSON.stringify(lista), VENCIMIENTO_PADRON_S).catch(() => undefined);
    return lista;
  }
}
