import { useState } from 'react';
import { useApp } from '../contexto';
import { formatearSoles } from '../lib/dinero';
import { SinPermiso } from '../ui';
import { Av, Bt, Cargando, FalloCarga, Ic, Olas } from '../v3/base';
import { cuando, mesDe, porcentajeCobrado, usePagos, useResumenCaja } from '../v3/datos';
import { CajonesCaja, MotivoReversa, VerMotivo, type Pedido } from './Cajones';
import { TituloVista } from './NavegacionPersonal';

function Kpi({ nombre, valor, pct, clase, testid }: { nombre: string; valor: number; pct: number; clase: string; testid: string }) {
  return (
    <div className={`kpi ${clase}`}>
      <div className="nivel" style={{ ['--h' as string]: `${Math.max(0, Math.min(100, pct))}%` }}><Olas /></div>
      <span>{nombre}</span><b data-testid={testid}>{formatearSoles(valor)}</b>
    </div>
  );
}

/** Cuotas y pagos (maqueta v3): tres niveles de agua (emitido, cobrado, pendiente) y todos los pagos. */
export function CuotasYPagos({ cuentaId = null }: { cuentaId?: string | null }) {
  const { navegar } = useApp();
  const caja = useResumenCaja();
  const [pagina, setPagina] = useState(1);
  const lista = usePagos(pagina);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [motivoDe, setMotivoDe] = useState<string | null>(null);
  if (caja.prohibido || lista.prohibido) return <SinPermiso />;
  const c = caja.datos;
  const pagos = lista.datos;
  const cambiando = !lista.error && pagos?.pedida !== pagina;
  const paginas = pagos ? Math.max(1, Math.ceil(pagos.total / pagos.limite)) : 1;
  const recargar = () => { void caja.recargar(); void lista.recargar(); };
  const pedidoActual: Pedido | null = cuentaId ? { tipo: 'cuenta', id: cuentaId } : pedido;

  return (
    <>
      <TituloVista titulo="Cuotas y pagos" sub={c ? `${c.importeCuotaCentimos !== null ? `Cuota mensual ${formatearSoles(c.importeCuotaCentimos)} · ` : ''}${c.pagosVigentes} ${c.pagosVigentes === 1 ? 'pago vigente' : 'pagos vigentes'}` : 'Cuotas por periodo e historial de pagos'}
        acciones={<><Bt clase="borde" ic="mas" onClick={() => setPedido({ tipo: 'generar' })}>Generar cuotas</Bt><Bt clase="teal" ic="wallet" onClick={() => setPedido({ tipo: 'pago', id: null })}>Registrar pago</Bt></>} />
      {caja.error && <FalloCarga texto={caja.error} recargar={() => void caja.recargar()} />}
      {!c && !caja.error && <Cargando texto="Sumando cuotas y pagos…" />}
      {c && (
        <div className="kpis">
          <Kpi nombre="Emitido" valor={c.emitidoCentimos} pct={100} clase="k1" testid="kpi-emitido" />
          <Kpi nombre="Cobrado" valor={c.cobradoCentimos} pct={porcentajeCobrado(c)} clase="k2" testid="kpi-cobrado" />
          <Kpi nombre="Pendiente" valor={c.pendienteCentimos} pct={100 - porcentajeCobrado(c)} clase="k3" testid="kpi-pendiente" />
        </div>
      )}
      {lista.error && <FalloCarga texto={lista.error} recargar={() => void lista.recargar()} />}
      {cambiando && (c || caja.error) && <Cargando texto="Leyendo los pagos…" />}
      {pagos && !cambiando && (
        <>
          <div className="tabla pagos-t" data-testid="pagos-jass" role="list" aria-label="Pagos registrados">
            {pagos.total === 0 && <p className="vacio-l">Todavía no hay pagos registrados.</p>}
            {pagos.pagos.map((p) => (
              <div className={`fam ${p.estado}`} key={p.id} role="listitem" data-testid={`pago-${p.comprobante}`}>
                <Av id={p.asociadoId} tam="m" />
                <div><b>{p.nombre}</b><small>Cuota de {mesDe(p.periodo).toLowerCase()} · {p.comprobante} · {cuando(p.pagadoEn)}</small></div>
                <span className={`chip ${p.estado === 'vigente' ? 'ok' : 'gris'}`}>{p.estado === 'vigente' ? <><Ic n="check" />Vigente</> : 'Revertido'}</span>
                <span className="m">{formatearSoles(p.importeCentimos)}</span>
                {p.estado === 'vigente'
                  ? <button type="button" className="mini-bt" aria-label={`Revertir el pago ${p.comprobante}`} onClick={() => setPedido({ tipo: 'reversa', pago: p, asociado: { id: p.asociadoId, nombre: p.nombre } })}><Ic n="revertir" />Revertir</button>
                  : <VerMotivo pago={p} abierto={motivoDe === p.id} alternar={() => setMotivoDe(motivoDe === p.id ? null : p.id)} />}
                {motivoDe === p.id && <MotivoReversa pagoId={p.id} />}
              </div>
            ))}
          </div>
          {paginas > 1 && <nav className="filtros" aria-label="Páginas de pagos">
            <Bt clase="borde" disabled={pagos.pagina === 1} onClick={() => setPagina(pagos.pagina - 1)}>Anterior</Bt>
            <span>Página {pagos.pagina} de {paginas}</span>
            <Bt clase="borde" disabled={pagos.pagina === paginas} onClick={() => setPagina(pagos.pagina + 1)}>Siguiente</Bt>
          </nav>}
        </>
      )}
      <CajonesCaja pedido={pedidoActual} setPedido={setPedido} importeSugerido={c?.importeCuotaCentimos} recargar={recargar} alCerrarCuenta={() => navegar('/personal/cuotas')} />
    </>
  );
}
