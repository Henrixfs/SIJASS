/** Reglas de la conversación y operación de conversación de Gemini (spec `conversacion-asistente`). */
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import {
  cortesia,
  depurarRespuesta,
  leerPropuesta,
  MAX_RESPUESTA,
  MAX_TEXTO_TURNO,
  MAX_TURNOS,
  sugerenciaValida,
  validarHistorial,
  validarMensaje,
} from '../../dominio/asistente/conversacion.js';
import { ErrorDatoInvalido } from '../../dominio/errores.js';
import { ocultarDatos } from '../../dominio/asistente/privacidad.js';
import { INSTRUCCION_CONVERSACION, PLAZO_BASE_GRANDE_MS, ProveedorGemini } from '../../infraestructura/proveedor-gemini.js';

const codigo = (c: string) => (e: unknown) => e instanceof ErrorDatoInvalido && e.codigo === c;

describe('conversación: entrada del usuario', () => {
  test('el mensaje es un texto de 1 a 500 caracteres', () => {
    assert.equal(validarMensaje('  hola  '), 'hola');
    for (const m of [undefined, 3, '', '   ', 'x'.repeat(501)]) assert.throws(() => validarMensaje(m), codigo('mensaje-invalido'));
  });

  test('del historial se usan los últimos turnos, recortados; lo mal formado se rechaza', () => {
    assert.deepEqual(validarHistorial(undefined), []);
    const largo = Array.from({ length: 12 }, (_, i) => ({ de: i % 2 ? 'asistente' : 'persona', texto: `${i} ${'a'.repeat(700)}`, extra: true }));
    const turnos = validarHistorial(largo);
    assert.equal(turnos.length, MAX_TURNOS);
    assert.ok(turnos[0].texto.startsWith('4 '));
    assert.ok(turnos.every((t) => t.texto.length === MAX_TEXTO_TURNO && Object.keys(t).join() === 'de,texto'));
    for (const h of ['x', {}, [null], [{ de: 'sistema', texto: 'a' }], [{ de: 'persona', texto: ' ' }], [{ de: 'persona' }], Array.from({ length: 51 }, () => ({ de: 'persona', texto: 'a' }))]) {
      assert.throws(() => validarHistorial(h), codigo('historial-invalido'));
    }
  });

  test('saludos, agradecimientos y pedidos de ayuda se reconocen sin modelo; una pregunta no', () => {
    for (const m of ['Hola', '¡Hola!', 'Buenos días', 'hola, ¿cómo estás?', 'Buenas tardes amigo']) assert.equal(cortesia(m), 'saludo', m);
    for (const m of ['gracias', '¡Muchas gracias!', 'ok gracias', 'adiós']) assert.equal(cortesia(m), 'gracias', m);
    for (const m of ['¿En qué me puedes ayudar?', 'ayuda', '¿Qué sabes hacer?', 'necesito ayuda']) assert.equal(cortesia(m), 'ayuda', m);
    for (const m of ['hola, ¿cuándo es la asamblea?', '¿Cómo se paga la cuota?', 'gracias, ¿y las faenas?']) assert.equal(cortesia(m), undefined, m);
  });
});

describe('conversación: lo que propone el modelo', () => {
  test('una respuesta con razonamiento, consejos y pasos se conserva', () => {
    const texto = 'Te propongo organizarlo así:\n- Arma un plan con el Consejo Directivo.\n- Avisa antes a las familias.\n\n¿Seguimos con las herramientas?';
    assert.deepEqual(depurarRespuesta(texto), { texto, omitido: false });
    assert.deepEqual(depurarRespuesta('## Título\n**Importante**: revisa el cerco.\n* Usa guantes.'), { texto: 'Título\nImportante: revisa el cerco.\n- Usa guantes.', omitido: false });
    assert.equal(depurarRespuesta('a'.repeat(MAX_RESPUESTA + 50)).texto.length, MAX_RESPUESTA);
  });

  test('las viñetas escritas seguidas pasan a líneas, y sus verbos no se toman por nombres', () => {
    const { texto } = depurarRespuesta('Sigue estos consejos prácticos. - Prepara un plan. - Coordina con el operador.');
    assert.equal(texto, 'Sigue estos consejos prácticos.\n- Prepara un plan.\n- Coordina con el operador.');
    const vocabulario = new Set(['plan', 'operador']);
    for (const t of [texto, 'Puedes:\n- Reúnete con la directiva.\n- Comunica las fechas.', '1) Anota todo', 'Primero esto\nLuego aquello']) assert.equal(ocultarDatos(t, vocabulario), t);
    assert.equal(ocultarDatos('- Juan Pérez no asistió', vocabulario), '- [nombre] [nombre] no asistió');
    assert.equal(ocultarDatos('Avisa a - Rosa', vocabulario), 'Avisa a - [nombre]');
  });

  test('las oraciones y viñetas con dosis o aplicación de cloro se retiran y se avisa', () => {
    const r = depurarRespuesta('Primero limpia la maleza. Agrega 3 cucharadas de cloro al tanque. Luego revisa la tapa.\n- Disuelve cloro en el balde.\n- Usa botas.');
    assert.deepEqual(r, { texto: 'Primero limpia la maleza. Luego revisa la tapa.\n- Usa botas.', omitido: true });
    assert.deepEqual(depurarRespuesta('Para 50 ppm usa el factor.'), { texto: '', omitido: true });
    assert.ok(!/\d/.test(depurarRespuesta('La dosis es: 5 gramos de cloro.').texto));
  });

  test('una sugerencia es una sola pregunta que no pide dosis', () => {
    assert.equal(sugerenciaValida('¿Cada cuánto se limpia el reservorio?'), '¿Cada cuánto se limpia el reservorio?');
    for (const mala of ['Limpia ya. ¿Seguimos?', 'sin signos', '¿Cuánto cloro echo?', `¿${'a'.repeat(120)}?`, 7]) assert.equal(sugerenciaValida(mala), undefined, String(mala));
  });

  test('la propuesta se lee sin confiar en su forma', () => {
    for (const p of [null, 'x', {}, { respuesta: '  ' }, { respuesta: 5 }]) assert.equal(leerPropuesta(p, 3), undefined);
    const p = leerPropuesta({ respuesta: 'Claro.', paginas: [2, 2, 9, 0, 'x', 1.5, 3, 1, 2], sugerencias: ['¿Uno?', '¿Uno?', 'mala', '¿Dos?', '¿Tres?', '¿Cuatro?'] }, 3);
    assert.deepEqual(p, { texto: 'Claro.', omitido: false, paginas: [1, 2, 0], sugerencias: ['¿Uno?', '¿Dos?', '¿Tres?'] });
    assert.deepEqual(leerPropuesta({ respuesta: 'a', paginas: 'x', sugerencias: 'y' }, 3)?.paginas, []);
  });
});

describe('conversación: Gemini', () => {
  test('envía la instrucción de conversación, las páginas numeradas, los turnos y el mensaje, sin guardar, con razonamiento y más plazo', async () => {
    const enviadas: Array<Record<string, unknown>> = [];
    const salida = { respuesta: 'Hola', paginas: [], sugerencias: [] };
    const falso = (async (_url: unknown, init: RequestInit) => {
      enviadas.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(salida) }] }] }));
    }) as unknown as typeof fetch;
    const original = AbortSignal.timeout;
    const plazos: number[] = [];
    AbortSignal.timeout = (ms: number) => {
      plazos.push(ms);
      return original.call(AbortSignal, ms);
    };
    try {
      const r = await new ProveedorGemini({ clave: 'x', fetch: falso }).conversar({ mensaje: 'hola', historial: [{ de: 'persona', texto: 'antes' }], paginas: ['uno', 'dos'] });
      assert.deepEqual(r, { disponible: true, modelo: 'gemini-3.5-flash-lite', propuesta: salida });
    } finally {
      AbortSignal.timeout = original;
    }
    const [cuerpo] = enviadas;
    assert.equal(cuerpo.system_instruction, INSTRUCCION_CONVERSACION);
    assert.equal(cuerpo.store, false);
    assert.deepEqual(JSON.parse(cuerpo.input as string), { paginas: [{ numero: 1, texto: 'uno' }, { numero: 2, texto: 'dos' }], conversacion: [{ de: 'persona', texto: 'antes' }], mensaje: 'hola' });
    assert.deepEqual(cuerpo.generation_config, { thinking_level: 'low', max_output_tokens: 4096 });
    assert.deepEqual(plazos, [PLAZO_BASE_GRANDE_MS]);
    assert.ok(!('tools' in cuerpo));
  });

  test('comparte los límites con la consulta documental', async () => {
    let llamadas = 0;
    const falso = (async () => {
      llamadas += 1;
      return new Response('{}', { status: 429 });
    }) as unknown as typeof fetch;
    const proveedor = new ProveedorGemini({ clave: 'x', fetch: falso, registrar: () => undefined });
    assert.deepEqual(await proveedor.conversar({ mensaje: 'a', historial: [], paginas: [] }), { disponible: false });
    assert.deepEqual(await proveedor.redactar({ pregunta: 'a', paginas: [] }), { disponible: false });
    assert.equal(llamadas, 1, 'el 429 pausa ambas operaciones');
  });
});
