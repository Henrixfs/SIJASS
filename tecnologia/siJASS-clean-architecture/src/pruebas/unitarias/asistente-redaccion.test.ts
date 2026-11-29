/** Privacidad, base entregable y verificación de la redacción (s2d, tareas 1.2 a 1.4). */
import { fileURLToPath } from 'node:url';
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { MAX_CARACTERES_BASE, motivoSinRedaccion, paginasEntregables } from '../../dominio/asistente/contexto.js';
import { validarManifiesto } from '../../dominio/asistente/corpus.js';
import { contieneDatoIdentificable, ocultarDatos } from '../../dominio/asistente/privacidad.js';
import { Indice } from '../../dominio/asistente/recuperacion.js';
import { verificarPropuesta } from '../../dominio/asistente/redaccion.js';
import { cargarCorpus, DIRECTORIO_CORPUS_EJEMPLO } from '../../infraestructura/corpus-archivo.js';

const ejemplo = cargarCorpus(fileURLToPath(DIRECTORIO_CORPUS_EJEMPLO));
const vocabulario = new Indice(ejemplo).vocabulario();
const ocultar = (pregunta: string) => ocultarDatos(pregunta, vocabulario);

const corpusDe = (...documentos: Array<{ estado?: 'ejemplo' | 'aprobado'; titulo?: string; paginas: string[] }>) =>
  validarManifiesto({
    corpus: { nombre: 'C' },
    documentos: documentos.map((d, i) => ({
      id: `d${i + 1}`, titulo: d.titulo ?? 'EJEMPLO guía', version: '1', estado: d.estado ?? 'ejemplo', responsable: 'x',
      paginas: d.paginas.map((texto, j) => ({ numero: j + 1, texto })),
    })),
  });

describe('privacidad de la pregunta', () => {
  const datos: Array<[string, string, string]> = [
    ['un DNI', 'Mi DNI es 70000001, ¿cómo tomo la muestra?', '70000001'],
    ['un teléfono separado', 'llame al 987 654 321 por la muestra', '654'],
    ['un fijo con paréntesis y guiones', 'número (064) 23-45-67 del reservorio', '23-45'],
    ['dígitos con un carácter invisible', 'documento 7000​0001', '0001'],
    ['dígitos de ancho completo', 'documento ７０００００００１', '000'],
    ['un correo', 'escriba a rosa.q@correo.pe sobre la muestra', 'correo.pe'],
    ['una clave generada', 'mi clave es rio-luna-maiz', 'luna'],
    ['una clave con tildes y mayúsculas', 'uso Río-Luna-Maíz para entrar', 'Luna'],
  ];
  for (const [nombre, pregunta, secreto] of datos) {
    test(`oculta ${nombre}`, () => {
      const salida = ocultar(pregunta);
      assert.ok(salida.includes('[dato]'), salida);
      assert.ok(!salida.includes(secreto), salida);
      assert.equal(contieneDatoIdentificable(pregunta), true);
    });
  }

  test('un nombre probable se oculta y el resto de la pregunta se conserva', () => {
    assert.equal(ocultar('¿Cómo explica Rosa Quispe el uso del comparador?'), '¿Cómo explica [nombre] [nombre] el uso del comparador?');
  });

  test('un nombre completo que abre la pregunta se oculta, también tras una abreviatura', () => {
    assert.equal(ocultar('Rosa Quispe pregunta cómo usar el comparador'), '[nombre] [nombre] pregunta cómo usar el comparador');
    const conTrato = ocultar('Dr. Juan Pérez quiere saber la hora de la toma');
    for (const parte of ['Juan', 'Pérez']) assert.ok(!conTrato.includes(parte), conTrato);
    assert.equal(ocultar('¿Qué le digo a Pedro?'), '¿Qué le digo a [nombre]?');
  });

  test('con la pregunta en mayúsculas solo quedan las palabras de la base y las de función', () => {
    const salida = ocultar('ROSA QUISPE COMO LEE EL COMPARADOR');
    for (const parte of ['ROSA', 'QUISPE']) assert.ok(!salida.includes(parte), salida);
    assert.match(salida, /COMO .*EL COMPARADOR/);
  });

  test('una pregunta sin datos, de cualquier tema, viaja igual', () => {
    for (const pregunta of [
      '¿Cómo se prepara un lomo saltado?',
      '¿Cuántas lecturas debo registrar por día?',
      '¿Cómo se hace la lectura con el comparador DPD?',
      'Hola, ¿qué hago si la muestra tiene turbidez?',
      '¿Qué dice la JASS sobre el equipo de protección?',
    ]) {
      assert.equal(ocultar(pregunta), pregunta);
    }
  });

  test('límite conocido: un nombre en minúsculas, o solo al abrir, no se detecta', () => {
    assert.equal(ocultar('que pregunta rosa quispe'), 'que pregunta rosa quispe');
    assert.equal(ocultar('Rosa pregunta por la muestra'), 'Rosa pregunta por la muestra');
  });
});

describe('base entregable al modelo', () => {
  test('todas las páginas del corpus de ejemplo, en orden y con su texto literal', () => {
    const paginas = paginasEntregables(ejemplo);
    assert.deepEqual(
      paginas.map((p) => `${p.documentoId}#${p.pagina}`),
      ejemplo.documentos.flatMap((d) => d.paginas.map((p) => `${d.id}#${p.numero}`)),
    );
    for (const p of paginas) assert.equal(p.texto, ejemplo.documentos.find((d) => d.id === p.documentoId)!.paginas[p.pagina - 1].texto);
    assert.equal(motivoSinRedaccion(ejemplo), undefined);
  });

  test('excluye dosificación (sola o con su referencia) y datos identificables', () => {
    const corpus = corpusDe(
      { paginas: ['Texto permitido.', 'Incorpore el hipoclorito según [MARCADOR].', 'Contacto: ana@correo.pe', 'Teléfono 987 654 321.'] },
      { titulo: 'EJEMPLO para incorporar', paginas: ['Hipoclorito: nota de archivo.'] },
    );
    assert.deepEqual(paginasEntregables(corpus).map((p) => p.texto), ['Texto permitido.']);
  });

  test('un solo documento aprobado impide el envío, aunque el corpus figure como ejemplo', () => {
    const mezclado = corpusDe({ paginas: ['Uno.'] }, { estado: 'aprobado', titulo: 'Guía', paginas: ['Dos.'] });
    assert.equal(mezclado.estado, 'ejemplo');
    assert.equal(motivoSinRedaccion(mezclado), 'documentos-aprobados');
    assert.equal(motivoSinRedaccion(corpusDe({ estado: 'aprobado', titulo: 'Guía', paginas: ['Uno.'] })), 'documentos-aprobados');
  });

  test('tope de tamaño: justo en el límite se admite; un carácter más, no', () => {
    assert.equal(motivoSinRedaccion(corpusDe({ paginas: ['a'.repeat(MAX_CARACTERES_BASE)] })), undefined);
    assert.equal(motivoSinRedaccion(corpusDe({ paginas: ['a'.repeat(MAX_CARACTERES_BASE), 'b'] })), 'base-demasiado-grande');
  });

  test('sin páginas entregables no hay redacción', () => {
    assert.equal(motivoSinRedaccion(corpusDe({ paginas: ['Contacto: ana@correo.pe'] })), 'sin-paginas');
  });
});

describe('verificación de la propuesta', () => {
  // 0-2: lectura DPD (p. 1-3); 3-4: registro (p. 1-2); 5-6: cloración (p. 1-2). Las citas van desde 1.
  const paginas = paginasEntregables(ejemplo).map((p) => p.texto);
  const proponer = (...frases: Array<[string, unknown]>) => verificarPropuesta({ suficiente: true, frases: frases.map(([texto, citas]) => ({ texto, citas })) }, paginas);

  const aceptadas: Array<[string, number]> = [
    ['Enjuague el frasco de muestra con el mismo agua antes de llenarlo.', 1],
    ['Para tomar la muestra, enjuague el frasco con la misma agua.', 1],
    ['Tome la muestra en el punto de salida del reservorio y evite tocar el interior del frasco.', 1],
    ['No registre valores estimados; registre solo lo que lea en el comparador.', 3],
    ['Si no se puede comparar el color por falta de luz, repita la toma en otro momento.', 3],
    ['Un registro enviado con la misma clave no se duplica.', 4],
    ['Las correcciones conservan el valor original.', 5],
    ['Tome la muestra en el punto de salida del reservorio sin tocar el interior del frasco.', 1],
    ['Registre solo lo que lea en el comparador.', 3],
    ['El sistema no emite dictámenes sobre la calidad del agua.', 5],
    ['Debe enjuagar el frasco de muestra con el mismo agua antes de llenarlo y anotar la hora exacta de la toma.', 1],
  ];
  for (const [texto, cita] of aceptadas) {
    test(`acepta: ${texto}`, () => {
      assert.deepEqual(proponer([texto, [cita]]), { tipo: 'aceptada', paginas: [cita - 1], frases: [{ texto, citas: [1] }] });
    });
  }

  test('las citas se renumeran según el orden en que se usan, sin repetirse', () => {
    const r = proponer(['Las correcciones conservan el valor original.', [5, 5]], ['Enjuague el frasco de muestra.', [1]], ['El sistema no emite dictámenes sobre la calidad del agua.', [5]]);
    assert.ok(r.tipo === 'aceptada');
    assert.deepEqual(r.paginas, [4, 0]);
    assert.deepEqual(r.frases.map((f) => f.citas), [[1], [2], [1]]);
  });

  const rechazadas: Array<[string, string, unknown]> = [
    ['cita inexistente', 'Enjuague el frasco de muestra.', [8]],
    ['cita cero', 'Enjuague el frasco de muestra.', [0]],
    ['cita no entera', 'Enjuague el frasco de muestra.', [1.5]],
    ['cita como texto', 'Enjuague el frasco de muestra.', ['1']],
    ['sin citas', 'Enjuague el frasco de muestra.', []],
    ['un número que no está en la cita', 'Enjuague el frasco de muestra durante 30 segundos.', [1]],
    ['un enlace', 'Enjuague el frasco de muestra: www.ejemplo.pe', [1]],
    ['un correo', 'Enjuague el frasco de muestra y avise a a@b.pe', [1]],
    ['conocimiento propio del modelo', 'La capital de Francia es París.', [1]],
    ['una cita que no respalda', 'Las correcciones conservan el valor original.', [1]],
    ['afirma lo que la cita niega', 'Registre valores estimados.', [3]],
    ['afirma lo negado y niega otra cosa', 'Registre valores estimados si no puede comparar el color.', [3]],
    ['afirma lo negado sin puntuación que separe', 'Si no puede comparar el color registre valores estimados.', [3]],
    ['afirma lo negado, con más contexto', 'El sistema emite dictámenes sobre la calidad del agua.', [5]],
    ['niega lo que la cita afirma, con rodeo', 'No es necesario enjuagar el frasco de muestra.', [1]],
    ['quita una advertencia', 'Toque el interior del frasco de muestra.', [1]],
    ['niega lo que la cita pide', 'No enjuague el frasco de muestra.', [1]],
    ['dosificación', 'Incorpore el hipoclorito en el reservorio y registre la hora de inicio.', [6]],
    ['texto vacío', '   ', [1]],
    ['texto demasiado largo', `Enjuague el frasco de muestra. ${'frasco '.repeat(50)}`, [1]],
  ];
  for (const [nombre, texto, citas] of rechazadas) {
    test(`rechaza: ${nombre}`, () => assert.deepEqual(proponer([texto, citas]), { tipo: 'rechazada' }));
  }

  test('una sola frase mala descarta toda la explicación', () => {
    assert.deepEqual(proponer(['Enjuague el frasco de muestra.', [1]], ['La capital de Francia es París.', [1]]), { tipo: 'rechazada' });
  });

  test('rechaza más de 4 frases y más de 3 páginas citadas', () => {
    const frase: [string, number[]] = ['Enjuague el frasco de muestra.', [1]];
    assert.deepEqual(proponer(frase, frase, frase, frase, frase), { tipo: 'rechazada' });
    assert.deepEqual(
      proponer(['Enjuague el frasco de muestra.', [1]], ['Compare el color con la escala del comparador.', [2]], ['Repita la toma en otro momento.', [3]], ['Las correcciones conservan el valor original.', [5]]),
      { tipo: 'rechazada' },
    );
  });

  test('propuestas mal formadas', () => {
    for (const p of [null, 'texto', [], {}, { suficiente: 'si', frases: [] }, { suficiente: true }, { suficiente: true, frases: [] }, { suficiente: true, frases: ['a'] }, { suficiente: true, frases: [{ texto: 1, citas: [1] }] }, { suficiente: true, frases: [{ texto: 'a', citas: 1 }] }]) {
      assert.deepEqual(verificarPropuesta(p, paginas), { tipo: 'rechazada' }, JSON.stringify(p));
    }
  });

  test('si además declara la pregunta ajena es «fuera-de-tema»; ausente o ilegible, se trata como del tema', () => {
    assert.deepEqual(verificarPropuesta({ suficiente: false, delTema: false, frases: [{ texto: 'París.', citas: [1] }] }, paginas), { tipo: 'fuera-de-tema' });
    for (const delTema of [true, undefined, 'false', 0, null]) {
      assert.deepEqual(verificarPropuesta({ suficiente: false, delTema, frases: [] }, paginas), { tipo: 'sin-informacion' }, String(delTema));
    }
  });

  test('una explicación con evidencia pasa la verificación normal aunque marque la pregunta como ajena', () => {
    const frases = [{ texto: 'Las correcciones conservan el valor original.', citas: [5] }];
    assert.equal(verificarPropuesta({ suficiente: true, delTema: false, frases }, paginas).tipo, 'aceptada');
    assert.equal(verificarPropuesta({ suficiente: true, delTema: false, frases: [{ texto: 'La capital de Francia es París.', citas: [1] }] }, paginas).tipo, 'rechazada');
  });

  test('si el modelo declara que la base no responde, se ignora cualquier frase', () => {
    assert.deepEqual(verificarPropuesta({ suficiente: false, frases: [{ texto: 'París.', citas: [1] }] }, paginas), { tipo: 'sin-informacion' });
    assert.deepEqual(verificarPropuesta({ suficiente: false }, paginas), { tipo: 'sin-informacion' });
  });
});
