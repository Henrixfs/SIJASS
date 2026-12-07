/**
 * Reutilización del estado de cuenta del portal (s3c-cache-portal, design.md D1–D5). La clave lleva
 * la JASS, el asociado, el mes vigente y la marca de versión del padrón, que PostgreSQL cambia con
 * cualquier escritura en asociado, membresía, cuota o pago (también una reversa).
 */
import type { CacheTexto } from '../../dominio/puertos-cache.js';
import type { EstadoDeCuenta } from './padron.js';
import { ReutilizacionEnCache } from './reutilizacion-en-cache.js';

/** Versión del formato guardado: se incrementa si cambia la forma de `EstadoDeCuenta`. */
const FORMATO = 'f1';
/** La marca y el mes dan la frescura; el vencimiento solo limita la memoria (design.md D3). */
export const VENCIMIENTO_PORTAL_S = 600;

export interface PedidoPortal {
  readonly jassId: string;
  readonly asociadoId: string;
  readonly periodo: string;
  readonly marca: string;
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textos = (o: Record<string, unknown>, campos: readonly string[]) => campos.every((c) => typeof o[c] === 'string');
const numeros = (o: Record<string, unknown>, campos: readonly string[]) => campos.every((c) => typeof o[c] === 'number');

function esEstadoDeCuenta(valor: unknown): valor is EstadoDeCuenta {
  if (!esObjeto(valor) || !esObjeto(valor.asociado)) return false;
  if (!textos(valor.asociado, ['id', 'nombre', 'documento', 'estado'])) return false;
  if (typeof valor.saldoCentimos !== 'number' || typeof valor.periodoActual !== 'string') return false;
  if (!Array.isArray(valor.cuotas) || !Array.isArray(valor.pagos)) return false;
  const cuotas = valor.cuotas.every(
    (c) => esObjeto(c) && textos(c, ['id', 'periodo', 'estado']) && numeros(c, ['importeCentimos', 'pagadoCentimos', 'pendienteCentimos']),
  );
  const pagos = valor.pagos.every(
    (p) => esObjeto(p) && textos(p, ['id', 'cuotaId', 'periodo', 'pagadoEn', 'comprobante', 'estado']) && numeros(p, ['importeCentimos']),
  );
  return cuotas && pagos;
}

export class PortalEnCache {
  private readonly reutilizacion: ReutilizacionEnCache<EstadoDeCuenta>;

  constructor(cache: CacheTexto) {
    this.reutilizacion = new ReutilizacionEnCache(cache, VENCIMIENTO_PORTAL_S, esEstadoDeCuenta);
  }

  async obtener(pedido: PedidoPortal, calcular: () => Promise<EstadoDeCuenta>): Promise<EstadoDeCuenta> {
    const clave = `sijass:portal:${FORMATO}:${pedido.jassId}:${pedido.asociadoId}:${pedido.periodo}:${pedido.marca}`;
    const cuenta = await this.reutilizacion.obtener(clave, calcular);
    // Defensa adicional (D5): lo guardado debe ser del asociado y del mes pedidos.
    return cuenta.asociado.id === pedido.asociadoId && cuenta.periodoActual === pedido.periodo ? cuenta : calcular();
  }
}
