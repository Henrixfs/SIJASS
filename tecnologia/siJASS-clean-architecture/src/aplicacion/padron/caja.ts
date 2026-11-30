/**
 * Cifras de la caja y lista de pagos ya calculadas en el servidor, para que la interfaz no tenga
 * que pedir un estado de cuenta por asociado (cambio `optimizar-caja-y-cobros`).
 */
import { exigirPermiso, type ContextoAcceso } from '../../dominio/acceso.js';
import { pendienteDeCuota, periodoActual, saldoAsociado, type Asociado, type Cuota, type Pago } from '../../dominio/padron.js';
import type { RepositoriosAcceso } from '../../dominio/puertos-acceso.js';
import { enJass, type DependenciasAcceso } from '../acceso/comun.js';
import { agrupar, leerPaginacion, vistaCuota, type VistaCuota, type VistaPago } from './padron.js';

const MESES_DEL_RESUMEN = 4;
const MAYORES_SALDOS = 2;
const ULTIMOS_PAGOS = 3;
const CUOTAS_RECIENTES = 4;

/** Un pago con la familia que lo hizo. */
export interface PagoDeCaja extends VistaPago {
  readonly asociadoId: string;
  readonly nombre: string;
}

export interface FamiliaConSaldo {
  readonly id: string;
  readonly nombre: string;
  readonly saldoCentimos: number;
  readonly cuotasPendientes: number;
  readonly cuotas: readonly VistaCuota[];
}

export interface ResumenDeCaja {
  readonly periodoActual: string;
  readonly emitidoCentimos: number;
  readonly cobradoCentimos: number;
  readonly pendienteCentimos: number;
  /** Los últimos periodos con cuotas, del más antiguo al más reciente. */
  readonly porMes: readonly { readonly periodo: string; readonly emitidoCentimos: number; readonly cobradoCentimos: number }[];
  /** Importe de las cuotas del último periodo si todas son iguales. */
  readonly importeCuotaCentimos: number | null;
  readonly activos: number;
  /** Asociados activos que deben. */
  readonly conSaldo: number;
  readonly mayoresSaldos: readonly FamiliaConSaldo[];
  readonly pagosVigentes: number;
  /** Los pagos vigentes más recientes. */
  readonly ultimosPagos: readonly PagoDeCaja[];
}

export interface PaginaDePagos {
  readonly pagos: readonly PagoDeCaja[];
  readonly pagina: number;
  readonly limite: number;
  /** Todos los pagos, vigentes y revertidos. */
  readonly total: number;
  readonly vigentes: number;
}

interface LibroDeCaja {
  readonly asociados: Asociado[];
  readonly cuotas: Cuota[];
  /** Del más antiguo al más reciente. */
  readonly pagos: Pago[];
}

async function leerLibro(r: RepositoriosAcceso, jassId: string): Promise<LibroDeCaja> {
  return {
    asociados: await r.asociados.listar(jassId),
    cuotas: await r.cuotas.listarPorJass(jassId),
    pagos: await r.pagos.listarPorJass(jassId),
  };
}

/** Pone a cada pago el periodo de su cuota y el nombre de su asociado. */
function describirPagos(libro: LibroDeCaja): (pago: Pago) => PagoDeCaja {
  const cuotaDe = new Map(libro.cuotas.map((c) => [c.id, c]));
  const nombreDe = new Map(libro.asociados.map((a) => [a.id, a.nombre]));
  return (p) => {
    const cuota = cuotaDe.get(p.cuotaId);
    return {
      id: p.id,
      cuotaId: p.cuotaId,
      asociadoId: cuota?.asociadoId ?? '',
      nombre: nombreDe.get(cuota?.asociadoId ?? '') ?? '',
      periodo: cuota?.periodo ?? '',
      importeCentimos: p.importeCentimos,
      pagadoEn: p.pagadoEn,
      comprobante: p.comprobante,
      estado: p.estado,
    };
  };
}

export class ConsultarResumenDeCaja {
  constructor(private readonly d: DependenciasAcceso) {}

  async ejecutar(actor: ContextoAcceso): Promise<ResumenDeCaja> {
    exigirPermiso(actor, 'pagos.leer');
    const periodo = periodoActual(this.d.reloj.ahora());
    const libro = await enJass(this.d, actor)((r) => leerLibro(r, actor.jassId));
    const cuotasDe = agrupar(libro.cuotas, (c) => c.asociadoId);
    const pagosPorCuota = agrupar(libro.pagos, (p) => p.cuotaId);
    const pendienteDe = (c: Cuota) => pendienteDeCuota(c, pagosPorCuota.get(c.id) ?? []);

    const meses = new Map<string, { emitidoCentimos: number; cobradoCentimos: number }>();
    let emitidoCentimos = 0;
    let pendienteCentimos = 0;
    for (const c of libro.cuotas) {
      const pendiente = pendienteDe(c);
      emitidoCentimos += c.importeCentimos;
      pendienteCentimos += pendiente;
      const mes = meses.get(c.periodo) ?? { emitidoCentimos: 0, cobradoCentimos: 0 };
      mes.emitidoCentimos += c.importeCentimos;
      mes.cobradoCentimos += c.importeCentimos - pendiente;
      meses.set(c.periodo, mes);
    }
    const periodos = [...meses.keys()].sort();
    const importes = new Set(libro.cuotas.filter((c) => c.periodo === periodos.at(-1)).map((c) => c.importeCentimos));

    const activos = libro.asociados.filter((a) => a.estado === 'activo');
    const deudores = activos
      .map((a) => {
        const cuotas = cuotasDe.get(a.id) ?? [];
        const pagos = cuotas.flatMap((c) => pagosPorCuota.get(c.id) ?? []);
        return { asociado: a, cuotas, saldoCentimos: saldoAsociado(cuotas, pagos, periodo) };
      })
      .filter((x) => x.saldoCentimos > 0)
      // El orden estable conserva el del padrón entre saldos iguales.
      .sort((a, b) => b.saldoCentimos - a.saldoCentimos);

    const vigentes = libro.pagos.filter((p) => p.estado === 'vigente');
    return {
      periodoActual: periodo,
      emitidoCentimos,
      cobradoCentimos: emitidoCentimos - pendienteCentimos,
      pendienteCentimos,
      porMes: periodos.slice(-MESES_DEL_RESUMEN).map((p) => ({ periodo: p, ...meses.get(p)! })),
      importeCuotaCentimos: importes.size === 1 ? [...importes][0] : null,
      activos: activos.length,
      conSaldo: deudores.length,
      mayoresSaldos: deudores.slice(0, MAYORES_SALDOS).map((x) => ({
        id: x.asociado.id,
        nombre: x.asociado.nombre,
        saldoCentimos: x.saldoCentimos,
        cuotasPendientes: x.cuotas.filter((c) => pendienteDe(c) > 0).length,
        cuotas: x.cuotas.slice(-CUOTAS_RECIENTES).map((c) => vistaCuota(c, pagosPorCuota.get(c.id) ?? [])),
      })),
      pagosVigentes: vigentes.length,
      ultimosPagos: vigentes.slice(-ULTIMOS_PAGOS).reverse().map(describirPagos(libro)),
    };
  }
}

/** Pagos de la JASS, del más reciente al más antiguo, por páginas. */
export class ListarPagos {
  constructor(private readonly d: DependenciasAcceso) {}

  async ejecutar(actor: ContextoAcceso, consulta: { pagina: unknown; limite: unknown }): Promise<PaginaDePagos> {
    exigirPermiso(actor, 'pagos.leer');
    const { pagina, limite } = leerPaginacion(consulta.pagina, consulta.limite, 'consulta-pagos-invalida');
    const libro = await enJass(this.d, actor)((r) => leerLibro(r, actor.jassId));
    const total = libro.pagos.length;
    // Pedir más allá del final devuelve la última página.
    const actual = Math.min(pagina, Math.max(1, Math.ceil(total / limite)));
    const inicio = (actual - 1) * limite;
    return {
      pagos: [...libro.pagos].reverse().slice(inicio, inicio + limite).map(describirPagos(libro)),
      pagina: actual,
      limite,
      total,
      vigentes: libro.pagos.filter((p) => p.estado === 'vigente').length,
    };
  }
}
