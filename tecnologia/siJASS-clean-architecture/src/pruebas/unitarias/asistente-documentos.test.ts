/** Dominio y extracción de los documentos propios del asistente (spec `documentos-de-la-jass`). */
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { motivoSinRedaccion, paginasEntregables } from '../../dominio/asistente/contexto.js';
import {
  corpusDeLaJass,
  decodificarTexto,
  limpiarTexto,
  MAX_CARACTERES_BIBLIOTECA,
  paginarTexto,
  paginasConTexto,
  paginaUtilizable,
  TAMANO_PAGINA_TXT,
  validarTitulo,
  type DocumentoCargado,
} from '../../dominio/asistente/documentos.js';
import { validarManifiesto } from '../../dominio/asistente/corpus.js';
import { ErrorDatoInvalido } from '../../dominio/errores.js';
import { ExtractorPdf } from '../../infraestructura/extractor-pdf.js';
import { PLAZO_BASE_GRANDE_MS, PLAZO_MS, ProveedorGemini } from '../../infraestructura/proveedor-gemini.js';
import { pdfDePrueba } from '../pdf-prueba.js';

const codigo = (c: string) => (e: unknown) => e instanceof ErrorDatoInvalido && e.codigo === c;

function documento(textos: string[], cambios: Partial<DocumentoCargado> = {}): DocumentoCargado {
  const paginas = paginasConTexto(textos);
  return {
    id: '00000000-0000-4000-8000-000000000001',
    jassId: '00000000-0000-4000-8000-000000000002',
    titulo: 'Reglamento interno',
    formato: 'txt',
    paginas,
    caracteres: paginas.reduce((t, p) => t + p.texto.length, 0),
    sha256: 'a'.repeat(64),
    subidoPor: '00000000-0000-4000-8000-000000000003',
    subidoEn: '2026-12-01T02:00:00.000Z',
    ...cambios,
  };
}

describe('documentos del asistente: texto y páginas', () => {
  test('la limpieza quita controles, el byte nulo y mitades sueltas, y une espacios', () => {
    assert.equal(limpiarTexto('  Uno \u0000\u0007  dos\r\n\r\n\r\n\r\ntres\uD800 \t fin  '), 'Uno dos\n\ntres fin');
  });

  test('un texto se parte en bloques que no pasan del tamaño, sin perder palabras', () => {
    const parrafos = Array.from({ length: 40 }, (_, i) => `Párrafo ${i} sobre la cuota familiar. ${'palabra '.repeat(20)}`.trim());
    const largo = `${'sinpuntos '.repeat(600)}final`;
    const texto = [...parrafos, largo].join('\n\n');
    const paginas = paginarTexto(texto);
    assert.ok(paginas.length > 3);
    assert.ok(paginas.every((p) => p.length > 0 && p.length <= TAMANO_PAGINA_TXT));
    assert.equal(paginas.join(' ').split(/\s+/).length, texto.split(/\s+/).length);
  });

  test('los saltos de página del archivo se respetan y una página vacía no cuenta, sin renumerar', () => {
    assert.deepEqual(paginasConTexto(paginarTexto('uno\f   \ftres')), [{ numero: 1, texto: 'uno' }, { numero: 3, texto: 'tres' }]);
    assert.deepEqual(paginarTexto('   \n\n  '), []);
  });

  test('solo UTF-8 de texto', () => {
    assert.equal(decodificarTexto(Buffer.from('cañería', 'utf8')), 'cañería');
    assert.throws(() => decodificarTexto(Buffer.from([0xff, 0xfe, 0xfd])), codigo('documento-ilegible'));
    assert.throws(() => decodificarTexto(Buffer.from('a\u0000b')), codigo('documento-ilegible'));
  });

  test('el título es obligatorio, corto y no anuncia dosificación', () => {
    assert.equal(validarTitulo('  Estatuto   de la JASS '), 'Estatuto de la JASS');
    for (const t of [undefined, 5, '', '   ', 'x'.repeat(151)]) assert.throws(() => validarTitulo(t), codigo('titulo-invalido'));
    assert.throws(() => validarTitulo('Tabla de dosificación de cloro'), codigo('titulo-no-admitido'));
  });
});

describe('documentos del asistente: qué se usa', () => {
  test('se excluyen DNI, celulares, correos y dosificación', () => {
    for (const texto of [
      'La socia con DNI 70123456 asistió.',
      'DNI N.° 70 123 456 de la presidenta.',
      'Identificado con 70123456.',
      'Llame al 987 654 321 ante una fuga.',
      'Celular: 987654321.',
      'Escriba a jass@ejemplo.pe para reportar.',
      'Agregue 5 gramos de cloro al reservorio.',
    ]) assert.equal(paginaUtilizable('Reglamento', texto), false, texto);
  });

  test('se excluyen las tablas y fórmulas de cloración de un manual real', () => {
    for (const texto of [
      'TABLA DEL COMPUESTO. PARA UNA CONCENTRACIÓN DE 50 ppm, SE MULTIPLICA EL VOLUMEN X EL FACTOR X 0,166 kg.',
      'Cantidad de cloro al 65% que se debe utilizar. (Una cuchara sopera es igual a 15 gramos).',
      'Hipoclorito de calcio. Sal clorada: 2 kg por cada tanque.',
    ]) assert.equal(paginaUtilizable('Cuaderno de trabajo', texto), false, texto);
    for (const texto of [
      'Insumos: hipoclorito de calcio al 65-70% en briquetas. Dejar en operación el clorinador durante 10 minutos.',
      'El kit para medir cloro residual consta de 1 comparador y 30 pastillas DPD1.',
      'Las herramientas pesan 2 kg y se guardan en el almacén.',
    ]) assert.equal(paginaUtilizable('Cuaderno de trabajo', texto), true, texto);
  });

  test('las normas, fechas, montos y numerales no se confunden con datos personales', () => {
    for (const texto of [
      'Según el D.S. 007-2021-VIVIENDA y la Ley 26842.',
      'Aprobado el 25/10/2023 por Resolución 192-2018.',
      'El numeral 4.2.1.3 fija la cuota en S/ 15.00 para 120 familias.',
      'La asamblea se reúne cada 3 meses.',
    ]) assert.equal(paginaUtilizable('Reglamento', texto), true, texto);
  });

  test('la base de la JASS lleva solo páginas utilizables, con la fecha de Lima como versión', () => {
    const corpus = corpusDeLaJass([documento(['La cuota se paga cada mes.', 'Socio DNI 70123456.', 'Las faenas son los sábados.'])]);
    assert.equal(corpus.estado, 'cargado');
    assert.deepEqual(corpus.documentos[0].paginas.map((p) => p.numero), [1, 3]);
    assert.equal(corpus.documentos[0].version, '2026-11-30');
    assert.deepEqual(paginasEntregables(corpus).map((p) => p.pagina), [1, 3]);
  });

  test('una base cargada puede enviarse hasta su tope, mayor que el del corpus de archivo', () => {
    const pagina = 'La cuota familiar se paga cada mes en el local comunal. '.repeat(40);
    const media = corpusDeLaJass([documento(Array.from({ length: 30 }, () => pagina))]);
    assert.equal(motivoSinRedaccion(media), undefined);
    const enorme = corpusDeLaJass([documento(Array.from({ length: Math.ceil(MAX_CARACTERES_BIBLIOTECA / (pagina.length - 1)) + 1 }, () => pagina))]);
    assert.equal(motivoSinRedaccion(enorme), 'base-demasiado-grande');
    assert.equal(motivoSinRedaccion({ ...media, estado: 'ejemplo', documentos: media.documentos.map((d) => ({ ...d, estado: 'ejemplo' as const })) }), 'base-demasiado-grande');
  });

  test('un archivo de corpus no puede declararse «cargado»', () => {
    assert.throws(() => validarManifiesto({ corpus: { nombre: 'X' }, documentos: [{ id: 'd', titulo: 'T', version: '1', estado: 'cargado', responsable: 'R', paginas: [{ numero: 1, texto: 'a' }] }] }), /estado desconocido/);
  });

  test('con una base grande el proveedor espera más', async () => {
    const original = AbortSignal.timeout;
    const plazos: number[] = [];
    AbortSignal.timeout = (ms: number) => {
      plazos.push(ms);
      return original.call(AbortSignal, ms);
    };
    try {
      const proveedor = new ProveedorGemini({ clave: 'x', fetch: (async () => new Response('{}', { status: 200 })) as typeof fetch, registrar: () => undefined });
      await proveedor.redactar({ pregunta: 'p', paginas: ['corta'] });
      await proveedor.redactar({ pregunta: 'p', paginas: ['a'.repeat(20_001)] });
    } finally {
      AbortSignal.timeout = original;
    }
    assert.deepEqual(plazos, [PLAZO_MS, PLAZO_BASE_GRANDE_MS]);
  });
});

describe('lectura de PDF', () => {
  const extractor = new ExtractorPdf();

  test('lee el texto de cada página, con tildes y eñes', async () => {
    const paginas = await extractor.extraerPdf(pdfDePrueba(['La reunión es mensual (primer domingo).', '', 'Cañería y niñez.']));
    assert.equal(paginas.length, 3);
    assert.match(paginas[0], /La reunión es mensual \(primer domingo\)\./);
    assert.equal(paginas[1].trim(), '');
    assert.match(paginas[2], /Cañería y niñez\./);
  });

  test('el archivo recibido no se altera', async () => {
    const pdf = pdfDePrueba(['Uno']);
    const copia = Buffer.from(pdf);
    await extractor.extraerPdf(pdf);
    assert.deepEqual(pdf, copia);
  });

  test('dañado → ilegible; demasiadas páginas → rechazo', async () => {
    await assert.rejects(extractor.extraerPdf(Buffer.from('%PDF-1.4\nbasura')), codigo('documento-ilegible'));
    await assert.rejects(extractor.extraerPdf(Buffer.from('no es un pdf')), codigo('documento-ilegible'));
    await assert.rejects(extractor.extraerPdf(pdfDePrueba(Array.from({ length: 201 }, () => 'x'))), codigo('documento-demasiado-largo'));
  });
});
