export interface ResumenAsociado {
  id: string;
  nombre: string;
  documento: string;
  estado: 'activo' | 'baja';
  saldoCentimos: number;
  /** Si tiene cuenta de acceso al portal. */
  acceso: EstadoAcceso;
}

export type EstadoAcceso = 'sin-acceso' | 'activo' | 'inactivo';

/** Respuesta que entrega una clave temporal: solo se muestra una vez. */
export interface AccesoEntregado {
  usuarioId: string;
  claveTemporal: string;
}

export interface VistaCuota {
  id: string;
  periodo: string;
  importeCentimos: number;
  pagadoCentimos: number;
  pendienteCentimos: number;
  estado: 'pendiente' | 'parcial' | 'pagada';
}

export interface VistaPago {
  id: string;
  cuotaId: string;
  periodo: string;
  importeCentimos: number;
  pagadoEn: string;
  comprobante: string;
  estado: 'vigente' | 'revertido';
}

export type PagoConReversa = Omit<VistaPago, 'periodo'> & {
  reversa: { motivo: string; creadaEn: string } | null;
};

export interface EstadoDeCuenta {
  asociado: { id: string; nombre: string; documento: string; estado: 'activo' | 'baja' };
  /** Solo en la consulta del personal. */
  acceso?: EstadoAcceso;
  saldoCentimos: number;
  periodoActual: string;
  cuotas: VistaCuota[];
  pagos: VistaPago[];
}

export interface SaldoPortal {
  asociado: { nombre: string; estado: 'activo' | 'baja' };
  saldoCentimos: number;
  periodoActual: string;
}

export type FiltroPadron = 'todos' | 'deuda' | 'dia' | 'activos' | 'baja';

export interface FilaPadron extends ResumenAsociado {
  cuotas: VistaCuota[];
  pagoParcial: boolean;
}

/** `GET /v1/asociados` con parámetros: una página con los contadores de todo el padrón. */
export interface PaginaPadron {
  asociados: FilaPadron[];
  contadores: Record<FiltroPadron, number>;
  pendienteCentimos: number;
  coincidencias: number;
  pagina: number;
  limite: number;
}

export type PagoDeCaja = VistaPago & { asociadoId: string; nombre: string };

export interface PaginaPagos {
  pagos: PagoDeCaja[];
  pagina: number;
  limite: number;
  total: number;
  vigentes: number;
}

/** `GET /v1/caja/resumen`: la API entrega las cifras ya sumadas. */
export interface ResumenCaja {
  periodoActual: string;
  emitidoCentimos: number;
  cobradoCentimos: number;
  pendienteCentimos: number;
  porMes: Array<{ periodo: string; emitidoCentimos: number; cobradoCentimos: number }>;
  importeCuotaCentimos: number | null;
  activos: number;
  conSaldo: number;
  mayoresSaldos: Array<{ id: string; nombre: string; saldoCentimos: number; cuotasPendientes: number; cuotas: VistaCuota[] }>;
  pagosVigentes: number;
  ultimosPagos: PagoDeCaja[];
}
