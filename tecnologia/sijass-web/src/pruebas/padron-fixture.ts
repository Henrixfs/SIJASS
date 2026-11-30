export async function simularPaginaPadron(ruta: string, respuesta: Response): Promise<Response> {
  if (!ruta.startsWith('/v1/asociados?') || !respuesta.ok) return respuesta;
  const { asociados } = await respuesta.json() as {
    asociados: Array<{ nombre: string; documento: string; estado: string; saldoCentimos: number; cuotas?: unknown[] }>;
  };
  const consulta = new URLSearchParams(ruta.split('?')[1]);
  const activos = asociados.filter((a) => a.estado === 'activo');
  const grupos = {
    todos: asociados,
    activos,
    deuda: activos.filter((a) => a.saldoCentimos > 0),
    dia: activos.filter((a) => a.saldoCentimos <= 0),
    baja: asociados.filter((a) => a.estado === 'baja'),
  };
  const filtro = consulta.get('filtro') as keyof typeof grupos;
  const texto = consulta.get('texto') ?? '';
  const filas = grupos[filtro].filter((a) => `${a.nombre} ${a.documento}`.toLowerCase().includes(texto.toLowerCase()));
  const pagina = Number(consulta.get('pagina'));
  const limite = Number(consulta.get('limite'));
  return Response.json({
    asociados: filas.slice((pagina - 1) * limite, pagina * limite).map((a) => ({ cuotas: [], pagoParcial: false, ...a })),
    pagina, limite, coincidencias: filas.length,
    contadores: Object.fromEntries(Object.entries(grupos).map(([clave, lista]) => [clave, lista.length])),
    pendienteCentimos: asociados.reduce((suma, a) => suma + Math.max(a.saldoCentimos, 0), 0),
  });
}
