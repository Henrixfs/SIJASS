import { useCallback, useEffect, useState } from 'react';
import type { FilaPadron, FiltroPadron as Filtro, PaginaPadron } from '../api/tipos';
import { useApp } from '../contexto';
import { useCarga } from '../hooks';
import { formatearSoles } from '../lib/dinero';
import { FOTOS } from '../lib/fotos';
import { SinPermiso } from '../ui';
import { Av, Banda, Bt, Cargando, FalloCarga, Gotas, Ic } from '../v3/base';
import { CajonesCaja, type Pedido } from './Cajones';
import { TituloVista } from './NavegacionPersonal';

const FILTROS: ReadonlyArray<readonly [Filtro, string]> = [['todos', 'Todos'], ['deuda', 'Con saldo'], ['dia', 'Al día'], ['activos', 'Activos'], ['baja', 'De baja']];

function estadoDe(a: FilaPadron) {
  if (a.estado === 'baja') return { texto: 'De baja', clase: 'gris' };
  if (a.saldoCentimos <= 0) return { texto: 'Al día', clase: 'ok' };
  return { texto: a.pagoParcial ? 'Pago parcial' : 'Pendiente', clase: 'pen' };
}

const TEXTO_ACCESO = { activo: 'con acceso', inactivo: 'acceso inactivo', 'sin-acceso': 'sin acceso' } as const;

export function Asociados({ cuentaId = null }: { cuentaId?: string | null }) {
  const { api, navegar } = useApp();
  const [texto, setTexto] = useState('');
  const [consulta, setConsulta] = useState({ filtro: 'todos' as Filtro, texto: '', pagina: 1 });
  const [pedido, setPedido] = useState<Pedido | null>(null);
  useEffect(() => {
    const termino = texto.trim();
    if (termino === consulta.texto) return;
    const temporizador = setTimeout(() => setConsulta((actual) => ({ ...actual, texto: termino, pagina: 1 })), 250);
    return () => clearTimeout(temporizador);
  }, [texto, consulta.texto]);
  const cargar = useCallback(async () => {
    const parametros = new URLSearchParams({ ...consulta, pagina: String(consulta.pagina), limite: '30' });
    return { consulta, pagina: await api.solicitar<PaginaPadron>('GET', `/v1/asociados?${parametros}`) };
  }, [api, consulta]);
  const carga = useCarga(cargar);

  if (carga.prohibido) return <SinPermiso />;
  const datos = carga.datos?.pagina;
  const esperando = !carga.error && (carga.cargando || carga.datos?.consulta !== consulta);
  const paginas = datos ? Math.max(1, Math.ceil(datos.coincidencias / datos.limite)) : 1;
  const cambiarPagina = (pagina: number) => setConsulta((actual) => ({ ...actual, pagina }));
  const pedidoActual: Pedido | null = cuentaId ? { tipo: 'cuenta', id: cuentaId } : pedido;

  return (
    <>
      <TituloVista titulo="Asociados" sub={datos ? `${datos.contadores.todos} en el padrón · saldo total ${formatearSoles(datos.pendienteCentimos)}` : 'Padrón de la JASS'}
        acciones={<Bt clase="teal" ic="mas" onClick={() => setPedido({ tipo: 'nuevo' })}>Registrar asociado</Bt>} />
      {carga.error && <FalloCarga texto={carga.error} recargar={() => void carga.recargar()} />}
      {datos && (
        <div className="filtros">
          <label className="buscar"><Ic n="lupa" /><input type="search" placeholder="Buscar por nombre o DNI" aria-label="Buscar asociado por nombre o DNI" maxLength={120} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
          <div className="chips-f" role="group" aria-label="Filtrar">
            {FILTROS.map(([filtro, nombre]) => (
              <button key={filtro} type="button" aria-pressed={consulta.filtro === filtro}
                onClick={() => setConsulta({ filtro, texto: texto.trim(), pagina: 1 })}>{nombre}<em>{datos.contadores[filtro]}</em></button>
            ))}
          </div>
        </div>
      )}
      {esperando && <Cargando texto="Leyendo el padrón." />}
      {datos && !esperando && !carga.error && (
        <>
          <div className="lista-aso" data-testid="tabla-asociados" role="list" aria-label="Padrón de asociados">
            {datos.asociados.map((a) => {
              const est = estadoDe(a);
              return (
                <article className="fila-aso" key={a.id} role="listitem" data-testid={`fila-${a.documento}`} aria-label={a.nombre}>
                  <Av id={a.id} tam="l" />
                  <div className="n"><b>{a.nombre}</b><small>DNI {a.documento} · {TEXTO_ACCESO[a.acceso] ?? 'sin acceso'}</small></div>
                  <Gotas cuotas={a.cuotas} />
                  <span className={`chip ${est.clase}`}>{est.texto}</span>
                  <span className="m">{formatearSoles(Math.max(0, a.saldoCentimos))}</span>
                  <span className="botones">
                    <Bt clase="borde" onClick={() => navegar(`/personal/asociados/${a.id}`)}>Ver cuenta</Bt>
                    {a.estado === 'activo' && a.saldoCentimos > 0 && <Bt clase="teal" onClick={() => setPedido({ tipo: 'pago', id: a.id })}>Cobrar</Bt>}
                  </span>
                </article>
              );
            })}
            {datos.asociados.length === 0 && <p className="vacio-l">{datos.contadores.todos === 0 ? 'Aún no hay asociados registrados.' : 'Nadie coincide con la búsqueda.'}</p>}
          </div>
          {paginas > 1 && <nav className="filtros" aria-label="Páginas del padrón">
            <Bt clase="borde" disabled={datos.pagina === 1} onClick={() => cambiarPagina(datos.pagina - 1)}>Anterior</Bt>
            <span>Página {datos.pagina} de {paginas}</span>
            <Bt clase="borde" disabled={datos.pagina === paginas} onClick={() => cambiarPagina(datos.pagina + 1)}>Siguiente</Bt>
          </nav>}
          <p className="nota">El avatar se asigna a cada familia por su registro; no se deduce de su nombre.</p>
          {datos.contadores.todos < 5 && <Banda foto={FOTOS.bofedales} sobre="Padrón de la JASS" titulo={`${datos.contadores.dia} al día · ${datos.contadores.deuda} con saldo`} texto="Cada familia con su estado de cuenta." />}
        </>
      )}
      <CajonesCaja pedido={pedidoActual} setPedido={setPedido} recargar={() => void carga.recargar()} alCerrarCuenta={() => navegar('/personal/asociados')} />
    </>
  );
}
