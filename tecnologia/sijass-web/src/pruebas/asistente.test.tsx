import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { App } from '../App';
import { ClienteApi } from '../api/cliente';
import { ingresarPorDni, respuestaYo } from './ayudas';

// Vite transforma los módulos diferidos al primer import. Esa preparación pertenece al setup de jsdom.
beforeAll(async () => {
  await Promise.all([import('../paginas/Personal'), import('../paginas/Asistente')]);
});

const json = (estado: number, cuerpo?: unknown) =>
  new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } });

const documentos = (corpus: 'ejemplo' | 'aprobado' = 'ejemplo') => ({
  corpus,
  nombre: 'Corpus',
  documentos: [{ id: 'd1', titulo: corpus === 'ejemplo' ? 'EJEMPLO — Guía DPD' : 'Guía DPD', version: '0.1-ejemplo', estado: corpus, paginas: 3 }],
});
const cita = { documentoId: 'd1', documento: 'EJEMPLO — Guía DPD', version: '0.1-ejemplo', pagina: 2, fragmento: 'Compare el color con la escala del comparador inmediatamente.' };

const turno = (cambios: Record<string, unknown> = {}) => ({
  tipo: 'respuesta', corpus: 'ejemplo', mensaje: 'Encontré esto en tus documentos:', citas: [cita],
  ofrecimiento: '¿Quieres que te ayude con otra cosa?', sugerencias: [], aviso: 'Documentos de EJEMPLO', ...cambios,
});

interface CuerpoTurno {
  mensaje: string;
  historial: Array<{ de: string; texto: string }>;
}

function montar(conversacion: (cuerpo: CuerpoTurno) => Response, corpus: 'ejemplo' | 'aprobado' = 'ejemplo', rol = 'operador', redaccionActiva = false) {
  window.history.replaceState(null, '', '/');
  const llamadas: Array<{ ruta: string; cuerpo: unknown }> = [];
  const peticion = vi.fn(async (ruta: RequestInfo | URL, init?: RequestInit) => {
    const r = String(ruta);
    const cuerpo = init?.body ? JSON.parse(init.body as string) : undefined;
    llamadas.push({ ruta: r, cuerpo });
    if (r === '/v1/auth/login') return json(200, { tokenAcceso: 'a', tokenRefresco: 'r', perfil: 'personal', rol });
    if (r === '/v1/yo') return json(200, respuestaYo('personal', rol));
    if (r === '/v1/asistente/documentos') return json(200, { ...documentos(corpus), redaccionActiva });
    if (r === '/v1/asistente/conversacion') return conversacion(cuerpo);
    if (r === '/v1/reservorios') return json(200, { reservorios: [] });
    if (r === '/v1/mediciones/catalogo') return json(200, { metodos: [], unidad: 'mg/L' });
    if (r === '/v1/asociados') return json(200, { asociados: [] });
    return json(404, {});
  });
  const usuario = userEvent.setup();
  render(<App api={new ClienteApi(peticion as unknown as typeof fetch)} />);
  return { usuario, llamadas };
}

async function abrirAsistente(usuario: ReturnType<typeof userEvent.setup>) {
  await ingresarPorDni(usuario);
  await usuario.click(await screen.findByRole('link', { name: 'Asistente' }));
  await screen.findByRole('heading', { name: 'Asistente documental' });
}

async function decir(usuario: ReturnType<typeof userEvent.setup>, texto: string) {
  await usuario.type(screen.getByLabelText('Tu mensaje'), texto);
  await usuario.click(screen.getByRole('button', { name: 'Enviar' }));
}

const enviados = (llamadas: Array<{ ruta: string; cuerpo: unknown }>) => llamadas.filter((l) => l.ruta === '/v1/asistente/conversacion').map((l) => l.cuerpo as CuerpoTurno);

describe('conversación con el asistente', () => {
  test('saluda por el nombre antes de que se escriba nada, sin llamar al servidor', async () => {
    const { usuario, llamadas } = montar(() => json(200, turno()));
    await abrirAsistente(usuario);
    expect(await screen.findByTestId('saludo-inicial')).toHaveTextContent('¡Hola, Ana! 👋 Soy tu asistente de la JASS.');
    expect(enviados(llamadas)).toHaveLength(0);
  });

  test('una respuesta muestra el trato, el ofrecimiento y las citas con documento, versión y página', async () => {
    const { usuario, llamadas } = montar(() => json(200, turno()));
    await abrirAsistente(usuario);
    await decir(usuario, '¿Cómo se hace la lectura?');
    const citas = await screen.findByTestId('citas');
    expect(citas).toHaveTextContent('EJEMPLO — Guía DPD · versión 0.1-ejemplo · página 2');
    expect(citas).toHaveTextContent(cita.fragmento);
    expect(citas.querySelector('details')).toHaveAttribute('open');
    expect(screen.getByTestId('turno-persona')).toHaveTextContent('¿Cómo se hace la lectura?');
    expect(screen.getByTestId('turno-asistente')).toHaveTextContent('¿Quieres que te ayude con otra cosa?');
    expect(enviados(llamadas)).toEqual([{ mensaje: '¿Cómo se hace la lectura?', historial: [] }]);
    expect(screen.getByLabelText('Tu mensaje')).toHaveValue('');
  });

  test('una respuesta de la IA conserva sus líneas, va rotulada y sus páginas quedan plegadas', async () => {
    const texto = 'Te propongo esto:\n- Arma un plan.\n- Avisa a las familias.';
    const { usuario } = montar(() => json(200, turno({ mensaje: texto, redaccion: 'generada', ofrecimiento: undefined })));
    await abrirAsistente(usuario);
    await decir(usuario, 'consejos');
    expect((await screen.findByTestId('mensaje-asistente')).textContent).toBe(texto);
    expect(screen.getByTestId('sello-ia')).toHaveTextContent('Respuesta de la IA');
    expect(screen.getByTestId('citas').querySelector('details')).not.toHaveAttribute('open');
    expect(screen.queryByTestId('aviso-omitido')).not.toBeInTheDocument();
  });

  test('si se quitó una indicación de dosis, lo dice', async () => {
    const { usuario } = montar(() => json(200, turno({ redaccion: 'generada', omitido: 'Dejé fuera las indicaciones de dosis.' })));
    await abrirAsistente(usuario);
    await decir(usuario, 'limpieza');
    expect(await screen.findByTestId('aviso-omitido')).toHaveTextContent('indicaciones de dosis');
  });

  test('el segundo mensaje lleva los turnos anteriores; «Nueva conversación» empieza de cero', async () => {
    const { usuario, llamadas } = montar(() => json(200, turno()));
    await abrirAsistente(usuario);
    await decir(usuario, 'primero');
    await screen.findByTestId('turno-asistente');
    await decir(usuario, 'segundo');
    await screen.findAllByTestId('turno-asistente');
    expect(enviados(llamadas)[1].historial).toEqual([
      { de: 'persona', texto: 'primero' },
      { de: 'asistente', texto: 'Encontré esto en tus documentos: ¿Quieres que te ayude con otra cosa?' },
    ]);
    await usuario.click(screen.getByRole('button', { name: 'Nueva conversación' }));
    expect(screen.queryByTestId('turno-persona')).not.toBeInTheDocument();
    await decir(usuario, 'tercero');
    await screen.findByTestId('turno-asistente');
    expect(enviados(llamadas)[2].historial).toEqual([]);
  });

  test('tocar una sugerencia la envía como mensaje', async () => {
    const { usuario, llamadas } = montar(() => json(200, turno({ tipo: 'saludo', citas: [], sugerencias: ['¿Dónde se anota la lectura?'] })));
    await abrirAsistente(usuario);
    await usuario.click(await screen.findByRole('button', { name: '¿En qué me puedes ayudar?' }));
    await usuario.click(await screen.findByRole('button', { name: '¿Dónde se anota la lectura?' }));
    expect(enviados(llamadas).map((c) => c.mensaje)).toEqual(['¿En qué me puedes ayudar?', '¿Dónde se anota la lectura?']);
    expect(screen.queryByTestId('citas')).not.toBeInTheDocument();
  });

  test('avisa cuando la redacción no está disponible', async () => {
    const { usuario } = montar(() => json(200, turno({ redaccion: 'no-disponible' })));
    await abrirAsistente(usuario);
    await decir(usuario, 'lectura');
    expect(await screen.findByTestId('aviso-sin-ia')).toHaveTextContent('no está disponible');
  });

  test('lo que llega con marcado se muestra como texto', async () => {
    const malicioso = '<img src=x onerror="window.__xss = 1"> <b>negrita</b>';
    const { usuario } = montar(() => json(200, turno({ mensaje: malicioso, ofrecimiento: malicioso, citas: [{ ...cita, fragmento: malicioso, documento: '<b>EJEMPLO</b>' }] })));
    await abrirAsistente(usuario);
    await decir(usuario, 'lectura');
    const globo = await screen.findByTestId('turno-asistente');
    expect(globo).toHaveTextContent('<b>negrita</b>');
    expect(globo.querySelector('img, script, b')).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  test('si el servidor rechaza el mensaje, se explica y el texto vuelve al cuadro', async () => {
    const { usuario } = montar(() => json(403, { codigo: 'acceso-denegado', mensaje: 'Acceso denegado' }));
    await abrirAsistente(usuario);
    await decir(usuario, 'algo');
    expect(await screen.findByTestId('aviso-error')).toHaveTextContent('Acceso denegado');
    expect(screen.queryByTestId('turno-persona')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tu mensaje')).toHaveValue('algo');
  });

  test('un mensaje vacío no se envía', async () => {
    const { usuario, llamadas } = montar(() => json(200, turno()));
    await abrirAsistente(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByTestId('aviso-error')).toHaveTextContent('Escribe un mensaje');
    expect(enviados(llamadas)).toHaveLength(0);
  });

  test('aviso permanente de ejemplo; con el corpus aprobado no aparece', async () => {
    const ejemplo = montar(() => json(200, turno()));
    await abrirAsistente(ejemplo.usuario);
    expect(await screen.findByTestId('aviso-corpus-ejemplo')).toHaveTextContent('Documentos de EJEMPLO');
  });

  test('con el corpus aprobado no aparece el aviso de ejemplo', async () => {
    const { usuario } = montar(() => json(200, turno()), 'aprobado');
    await abrirAsistente(usuario);
    await screen.findByTestId('documentos');
    expect(screen.queryByTestId('aviso-corpus-ejemplo')).not.toBeInTheDocument();
  });

  test('lista los documentos disponibles con versión y páginas', async () => {
    const { usuario } = montar(() => json(200, turno()));
    await abrirAsistente(usuario);
    expect(await screen.findByTestId('documentos')).toHaveTextContent('EJEMPLO — Guía DPD · versión 0.1-ejemplo · 3 páginas');
  });

  test('con la redacción activa avisa, antes de escribir, que se envía a Google; sin ella no', async () => {
    const { usuario } = montar(() => json(200, turno()), 'ejemplo', 'operador', true);
    await abrirAsistente(usuario);
    const aviso = await screen.findByTestId('aviso-envio-ia');
    expect(aviso).toHaveTextContent('se envía a Google');
    expect(aviso).toHaveTextContent('No escribas nombres, DNI');
  });

  test('sin redacción activa no aparece el aviso', async () => {
    const { usuario } = montar(() => json(200, turno()));
    await abrirAsistente(usuario);
    await screen.findByTestId('documentos');
    expect(screen.queryByTestId('aviso-envio-ia')).not.toBeInTheDocument();
  });

  test('no hay ningún control de dosis, ni de carga de imágenes', async () => {
    const { usuario } = montar(() => json(200, turno()));
    await abrirAsistente(usuario);
    const texto = document.body.textContent ?? '';
    expect(texto).not.toMatch(/calcular dosis|dosis recomendada|dosis sugerida|subir foto|fotograf/i);
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /dosis|calcular/i })).not.toBeInTheDocument();
  });

  test.each(['consejo', 'tesorero'])('el %s también ve la pestaña Asistente', async (rol) => {
    const { usuario } = montar(() => json(200, turno()), 'ejemplo', rol);
    await abrirAsistente(usuario);
    expect(await screen.findByRole('form', { name: 'Consultar al asistente' })).toBeInTheDocument();
  });
});

describe('documentos de la JASS', () => {
  const cargado = { id: '5f000000-0000-4000-8000-000000000001', titulo: 'Reglamento interno', version: '2026-11-30', estado: 'cargado', paginas: 3, paginasExcluidas: 1 };

  /** Servidor simulado con estado: la lista cambia al subir y al eliminar. */
  function montarBiblioteca(rol: string, respuestaAlta: () => Response = () => json(201, cargado), inicial: Array<typeof cargado> = []) {
    window.history.replaceState(null, '', '/');
    let docs = [...inicial];
    const llamadas: Array<{ metodo: string; ruta: string; tipo?: string; cuerpo?: unknown }> = [];
    const peticion = vi.fn(async (ruta: RequestInfo | URL, init?: RequestInit) => {
      const r = String(ruta);
      const metodo = init?.method ?? 'GET';
      llamadas.push({ metodo, ruta: r, tipo: (init?.headers as Record<string, string> | undefined)?.['Content-Type'], cuerpo: init?.body });
      if (r === '/v1/auth/login') return json(200, { tokenAcceso: 'a', tokenRefresco: 'r', perfil: 'personal', rol });
      if (r === '/v1/yo') return json(200, respuestaYo('personal', rol));
      if (r.startsWith('/v1/asistente/documentos') && metodo === 'POST') {
        const alta = respuestaAlta();
        if (alta.status === 201) docs = [cargado];
        return alta;
      }
      if (r.startsWith('/v1/asistente/documentos/') && metodo === 'DELETE') {
        docs = [];
        return new Response(null, { status: 204 });
      }
      if (r === '/v1/asistente/documentos') {
        return json(200, docs.length ? { corpus: 'cargado', nombre: 'Documentos de la JASS', documentos: docs, puedeGestionar: rol === 'consejo', redaccionActiva: true } : { ...documentos(), puedeGestionar: rol === 'consejo', redaccionActiva: false });
      }
      if (r === '/v1/reservorios') return json(200, { reservorios: [] });
      if (r === '/v1/asociados') return json(200, { asociados: [] });
      return json(404, {});
    });
    const usuario = userEvent.setup();
    render(<App api={new ClienteApi(peticion as unknown as typeof fetch)} />);
    return { usuario, llamadas };
  }

  const archivo = (nombre = 'reglamento_interno.txt', contenido = 'La cuota se paga cada mes.') => new File([contenido], nombre);

  test('el Consejo sube un documento: exige la confirmación, envía el archivo y lo ve en la biblioteca', async () => {
    const { usuario, llamadas } = montarBiblioteca('consejo');
    await abrirAsistente(usuario);
    const panel = await screen.findByRole('region', { name: 'Documentos de tu JASS' });
    await usuario.upload(within(panel).getByLabelText(/Archivo/), archivo());
    expect(within(panel).getByLabelText('Título')).toHaveValue('reglamento interno');
    await usuario.click(within(panel).getByRole('button', { name: 'Subir documento' }));
    expect(within(panel).getByTestId('error-documento')).toHaveTextContent('Marca la confirmación');
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta.startsWith('/v1/asistente/documentos'))).toBe(false);
    await usuario.click(within(panel).getByRole('checkbox', { name: /documento público/ }));
    await usuario.click(within(panel).getByRole('button', { name: 'Subir documento' }));
    expect(await screen.findByTestId('aviso-documento')).toHaveTextContent('se cargó con 3 páginas. No se usan 1 página');
    const alta = llamadas.find((l) => l.metodo === 'POST' && l.ruta.startsWith('/v1/asistente/documentos'))!;
    expect(alta.ruta).toBe('/v1/asistente/documentos?titulo=reglamento%20interno&confirmacion=publico');
    expect(alta.tipo).toBe('text/plain');
    expect(alta.cuerpo).toBeInstanceOf(Blob);
    expect(await screen.findByTestId('aviso-documentos-cargados')).toBeInTheDocument();
    expect(screen.getByTestId('documentos-cargados')).toHaveTextContent('Reglamento interno');
    expect(screen.queryByTestId('aviso-corpus-ejemplo')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Sugerencias' })).toHaveTextContent('¿De qué trata el documento?');
  });

  test('un rechazo del servidor se explica; un archivo de otro tipo no se envía', async () => {
    const { usuario, llamadas } = montarBiblioteca('consejo', () => json(422, { codigo: 'documento-sin-texto', mensaje: 'x' }));
    await abrirAsistente(usuario);
    const panel = await screen.findByRole('region', { name: 'Documentos de tu JASS' });
    await usuario.upload(within(panel).getByLabelText(/Archivo/), archivo('escaneado.pdf', '%PDF-1.4'));
    await usuario.click(within(panel).getByRole('checkbox'));
    await usuario.click(within(panel).getByRole('button', { name: 'Subir documento' }));
    expect(await screen.findByText(/escaneado como imagen/)).toBeInTheDocument();
    expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta.startsWith('/v1/asistente/documentos'))!.tipo).toBe('application/pdf');
  });

  test('eliminar pide confirmación y devuelve el corpus de ejemplo', async () => {
    const { usuario, llamadas } = montarBiblioteca('consejo', undefined, [cargado]);
    await abrirAsistente(usuario);
    await usuario.click(await screen.findByRole('button', { name: 'Eliminar Reglamento interno' }));
    expect(llamadas.some((l) => l.metodo === 'DELETE')).toBe(false);
    await usuario.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    expect(await screen.findByTestId('aviso-corpus-ejemplo')).toBeInTheDocument();
    expect(llamadas.find((l) => l.metodo === 'DELETE')!.ruta).toBe(`/v1/asistente/documentos/${cargado.id}`);
  });

  test('Operación ve los documentos y no ve la carga ni la eliminación', async () => {
    const { usuario } = montarBiblioteca('operador', undefined, [cargado]);
    await abrirAsistente(usuario);
    expect(await screen.findByTestId('aviso-documentos-cargados')).toBeInTheDocument();
    expect(screen.getByTestId('documentos')).toHaveTextContent('Reglamento interno · cargado el 2026-11-30');
    expect(screen.queryByRole('region', { name: 'Documentos de tu JASS' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Eliminar/ })).not.toBeInTheDocument();
  });
});
