/** Adaptador de Gemini con `fetch` falso: nunca sale a la red (s2d, tarea 3.1). */
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { INSTRUCCION, PAUSA_MS, ProveedorGemini, URL_GEMINI, type OpcionesGemini } from '../../infraestructura/proveedor-gemini.js';

const CLAVE = 'clave-SECRETA-de-prueba';
const SOLICITUD = { pregunta: 'PREGUNTA-MARCADA', paginas: ['PAGINA-UNO', 'PAGINA-DOS'] };
const PROPUESTA = { suficiente: true, frases: [{ texto: 'Frase.', citas: [1] }] };

const interaccion = (texto = JSON.stringify(PROPUESTA), status = 'completed') => ({
  status,
  steps: [{ type: 'thought', signature: 'x' }, { type: 'model_output', content: [{ type: 'text', text: texto }] }],
});
const json = (cuerpo: unknown, estado = 200) => new Response(JSON.stringify(cuerpo), { status: estado });

/** Proveedor con reloj manual, que anota las llamadas y lo registrado. */
function montar(responder: (n: number) => Response | Promise<Response>, opciones: Partial<OpcionesGemini> = {}) {
  const llamadas: Array<{ url: string; init: RequestInit }> = [];
  const registros: string[] = [];
  const reloj = { ahora: 1_000_000 };
  const proveedor = new ProveedorGemini({
    clave: CLAVE,
    ahora: () => reloj.ahora,
    registrar: (m) => registros.push(m),
    fetch: async (url, init) => {
      llamadas.push({ url: String(url), init: init! });
      return responder(llamadas.length);
    },
    ...opciones,
  });
  return { proveedor, llamadas, registros, reloj };
}

describe('adaptador de Gemini', () => {
  test('envía exactamente la instrucción, la pregunta y las páginas numeradas, sin almacenar ni herramientas', async () => {
    const m = montar(() => json(interaccion()));
    assert.deepEqual(await m.proveedor.redactar(SOLICITUD), { disponible: true, modelo: 'gemini-3.5-flash-lite', propuesta: PROPUESTA });
    const [{ url, init }] = m.llamadas;
    assert.equal(url, URL_GEMINI);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal);
    assert.deepEqual(init.headers, { 'Content-Type': 'application/json', 'x-goog-api-key': CLAVE });
    const cuerpo = JSON.parse(init.body as string);
    assert.deepEqual(Object.keys(cuerpo).sort(), ['generation_config', 'input', 'model', 'response_format', 'store', 'system_instruction']);
    assert.equal(cuerpo.store, false);
    assert.equal(cuerpo.system_instruction, INSTRUCCION);
    assert.deepEqual(JSON.parse(cuerpo.input), { paginas: [{ numero: 1, texto: 'PAGINA-UNO' }, { numero: 2, texto: 'PAGINA-DOS' }], pregunta: 'PREGUNTA-MARCADA' });
    assert.deepEqual(cuerpo.generation_config, { thinking_level: 'minimal', max_output_tokens: 1024 });
    assert.equal(cuerpo.response_format.mime_type, 'application/json');
    assert.deepEqual(cuerpo.response_format.schema.required, ['suficiente', 'delTema', 'frases']);
    assert.match(INSTRUCCION, /delTema.*agua potable, saneamiento.*cuotas, pagos/);
    assert.ok(!url.includes(CLAVE) && !(init.body as string).includes(CLAVE), 'la clave solo viaja en la cabecera');
  });

  test('usa el modelo configurado', async () => {
    const m = montar(() => json(interaccion()), { modelo: 'gemini-otro' });
    const r = await m.proveedor.redactar(SOLICITUD);
    assert.ok(r.disponible && r.modelo === 'gemini-otro');
    assert.equal(JSON.parse(m.llamadas[0].init.body as string).model, 'gemini-otro');
  });

  const fallos: Array<[string, () => Response | Promise<Response>, RegExp]> = [
    ...[400, 401, 403, 429, 500, 503].map((estado): [string, () => Response, RegExp] => [`HTTP ${estado}`, () => json({ error: { message: 'CUERPO-DE-ERROR' } }, estado), new RegExp(`http-${estado}`)]),
    ['interacción incompleta', () => json(interaccion('{}', 'incomplete')), /respuesta-incompleta/],
    ['sin texto de salida', () => json({ status: 'completed', steps: [] }), /respuesta-incompleta/],
    ['sin pasos', () => json({ status: 'completed' }), /respuesta-incompleta/],
    ['texto que no es JSON', () => json(interaccion('CUERPO-DE-ERROR no es json')), /respuesta-ilegible/],
    ['cuerpo HTTP ilegible', () => new Response('CUERPO-DE-ERROR', { status: 200 }), /respuesta-ilegible/],
    ['red caída', () => Promise.reject(new TypeError(`Headers.append: "${CLAVE}" is an invalid header value`)), /\(red,/],
  ];
  for (const [nombre, responder, categoria] of fallos) {
    test(`ante ${nombre} queda no disponible y registra solo la categoría`, async () => {
      const m = montar(responder);
      assert.deepEqual(await m.proveedor.redactar(SOLICITUD), { disponible: false });
      assert.equal(m.llamadas.length, 1, 'no reintenta');
      assert.equal(m.registros.length, 1);
      assert.match(m.registros[0], categoria);
      for (const secreto of [CLAVE, 'PREGUNTA-MARCADA', 'PAGINA-UNO', 'CUERPO-DE-ERROR']) assert.ok(!m.registros[0].includes(secreto), m.registros[0]);
    });
  }

  test('abandona al vencer el plazo', async () => {
    const m = montar(() => json({}), {
      plazoMs: 20,
      fetch: (_url, init) => new Promise((_ok, error) => init!.signal!.addEventListener('abort', () => error(init!.signal!.reason as Error))),
    });
    // El temporizador de AbortSignal.timeout no mantiene vivo el proceso por sí solo.
    const vivo = setInterval(() => undefined, 5);
    try {
      assert.deepEqual(await m.proveedor.redactar(SOLICITUD), { disponible: false });
    } finally {
      clearInterval(vivo);
    }
    assert.match(m.registros[0], /\(plazo,/);
  });

  for (const estado of [401, 403, 429]) {
    test(`un ${estado} pausa las llamadas durante un minuto`, async () => {
      const m = montar((n) => (n === 1 ? json({}, estado) : json(interaccion())));
      await m.proveedor.redactar(SOLICITUD);
      m.reloj.ahora += PAUSA_MS - 1;
      assert.deepEqual(await m.proveedor.redactar(SOLICITUD), { disponible: false });
      assert.equal(m.llamadas.length, 1);
      m.reloj.ahora += 1;
      assert.equal((await m.proveedor.redactar(SOLICITUD)).disponible, true);
    });
  }

  test('tres fallos seguidos pausan; un acierto reinicia la cuenta', async () => {
    const m = montar((n) => (n === 3 ? json(interaccion()) : json({}, 500)));
    for (let i = 0; i < 5; i++) await m.proveedor.redactar(SOLICITUD); // fallo, fallo, acierto, fallo, fallo
    assert.equal(m.llamadas.length, 5);
    await m.proveedor.redactar(SOLICITUD); // tercer fallo seguido
    await m.proveedor.redactar(SOLICITUD);
    assert.equal(m.llamadas.length, 6, 'en pausa');
  });

  test('como máximo 10 consultas por minuto', async () => {
    const m = montar(() => json(interaccion()));
    for (let i = 0; i < 10; i++) assert.equal((await m.proveedor.redactar(SOLICITUD)).disponible, true);
    assert.deepEqual(await m.proveedor.redactar(SOLICITUD), { disponible: false });
    assert.equal(m.llamadas.length, 10);
    m.reloj.ahora += 60_000;
    assert.equal((await m.proveedor.redactar(SOLICITUD)).disponible, true);
  });

  test('el máximo diario se libera pasadas 24 horas', async () => {
    const m = montar(() => json(interaccion()), { maxDiario: 3 });
    for (let i = 0; i < 3; i++) {
      await m.proveedor.redactar(SOLICITUD);
      m.reloj.ahora += 120_000;
    }
    assert.deepEqual(await m.proveedor.redactar(SOLICITUD), { disponible: false });
    assert.equal(m.llamadas.length, 3);
    m.reloj.ahora += 24 * 60 * 60_000;
    assert.equal((await m.proveedor.redactar(SOLICITUD)).disponible, true);
  });
});
