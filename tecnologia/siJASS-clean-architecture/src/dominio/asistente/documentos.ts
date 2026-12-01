/**
 * Documentos propios de una JASS para el asistente (s2e, spec `documentos-de-la-jass`): límites,
 * paso a páginas y qué páginas se pueden usar. Sin red, sin archivos y sin librerías.
 */
import { ErrorDatoInvalido } from '../errores.js';
import type { Corpus, PaginaCorpus } from './corpus.js';
import { contieneCantidadDeProducto, contieneContenidoSanitarioRestringido, referenciaSanitariaPermitida } from './guarda.js';
import { contieneDatoPersonalEnDocumento } from './privacidad.js';

export type FormatoDocumento = 'pdf' | 'txt';

export const MAX_BYTES_DOCUMENTO = 5 * 1024 * 1024;
export const MAX_PAGINAS_DOCUMENTO = 200;
export const MAX_DOCUMENTOS_JASS = 20;
/** Caracteres utilizables de toda la biblioteca de una JASS: todos viajan al modelo en cada consulta. */
export const MAX_CARACTERES_BIBLIOTECA = 200_000;
export const MAX_TITULO = 150;
/** Largo objetivo de cada «página» de un archivo de texto sin saltos de página. */
export const TAMANO_PAGINA_TXT = 2_500;

export interface DocumentoCargado {
  readonly id: string;
  readonly jassId: string;
  readonly titulo: string;
  readonly formato: FormatoDocumento;
  /** Solo las páginas con texto, con su número en el archivo. */
  readonly paginas: readonly PaginaCorpus[];
  /** Caracteres de las páginas utilizables. */
  readonly caracteres: number;
  readonly sha256: string;
  readonly subidoPor: string;
  readonly subidoEn: string;
}

/** Quita caracteres de control y mitades sueltas (la base no los admite) y une los espacios. */
export function limpiarTexto(texto: string): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ' ')
    .replace(/(?![\n\t])\p{Cc}/gu, ' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** @throws ErrorDatoInvalido('documento-ilegible') si no es UTF-8 o parece un archivo binario. */
export function decodificarTexto(contenido: Uint8Array): string {
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(contenido);
  } catch {
    throw new ErrorDatoInvalido('documento-ilegible', 'el archivo de texto debe estar en UTF-8');
  }
  if (texto.includes('\u0000')) throw new ErrorDatoInvalido('documento-ilegible', 'el archivo no es de texto');
  return texto;
}

/** Corta un párrafo largo en el último final de frase o espacio que quepa. */
function trocear(parrafo: string, tamano: number): string[] {
  const trozos: string[] = [];
  let resto = parrafo;
  while (resto.length > tamano) {
    const ventana = resto.slice(0, tamano);
    const frase = Math.max(ventana.lastIndexOf('. '), ventana.lastIndexOf('\n'));
    const corte = frase > tamano / 2 ? frase + 1 : ventana.lastIndexOf(' ') > 0 ? ventana.lastIndexOf(' ') : tamano;
    trozos.push(resto.slice(0, corte).trim());
    resto = resto.slice(corte).trim();
  }
  if (resto) trozos.push(resto);
  return trozos;
}

/** Páginas de un texto: las marcadas con salto de página o, si no hay, bloques de párrafos. */
export function paginarTexto(texto: string, tamano: number = TAMANO_PAGINA_TXT): string[] {
  if (texto.includes('\f')) return texto.split('\f');
  const paginas: string[] = [];
  let actual = '';
  for (const parrafo of limpiarTexto(texto).split(/\n\s*\n/).flatMap((p) => trocear(p, tamano))) {
    if (actual && actual.length + parrafo.length + 2 > tamano) {
      paginas.push(actual);
      actual = '';
    }
    actual = actual ? `${actual}\n\n${parrafo}` : parrafo;
  }
  if (actual) paginas.push(actual);
  return paginas;
}

/** Las páginas que quedan con texto tras la limpieza, numeradas como en el archivo. */
export function paginasConTexto(textos: readonly string[]): PaginaCorpus[] {
  return textos.map((t, i) => ({ numero: i + 1, texto: limpiarTexto(t) })).filter((p) => p.texto !== '');
}

/** Una página se usa si no tiene dosificación ni datos personales (design.md D7). */
export function paginaUtilizable(titulo: string, texto: string): boolean {
  return !contieneContenidoSanitarioRestringido(texto)
    && !contieneContenidoSanitarioRestringido(`${titulo} ${texto}`)
    && !contieneCantidadDeProducto(texto)
    && !contieneDatoPersonalEnDocumento(texto);
}

/** @throws ErrorDatoInvalido si falta, es demasiado largo o anuncia contenido que SIJASS no usa. */
export function validarTitulo(valor: unknown): string {
  const titulo = typeof valor === 'string' ? limpiarTexto(valor).replace(/\s+/g, ' ') : '';
  if (titulo.length === 0 || titulo.length > MAX_TITULO) throw new ErrorDatoInvalido('titulo-invalido', `de 1 a ${MAX_TITULO} caracteres`);
  if (!referenciaSanitariaPermitida({ id: '', titulo, version: '' })) {
    throw new ErrorDatoInvalido('titulo-no-admitido', 'el título anuncia dosificación, que SIJASS no usa');
  }
  return titulo;
}

/** La fecha de carga en Lima (UTC−5) sirve de versión. */
const fechaDeLima = (instante: string): string => new Date(Date.parse(instante) - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** La base del asistente de una JASS con documentos: solo sus páginas utilizables. */
export function corpusDeLaJass(documentos: readonly DocumentoCargado[]): Corpus {
  return {
    nombre: 'Documentos de la JASS',
    estado: 'cargado',
    documentos: documentos.map((d) => ({
      id: d.id,
      titulo: d.titulo,
      version: fechaDeLima(d.subidoEn),
      estado: 'cargado' as const,
      responsable: 'JASS',
      paginas: d.paginas.filter((p) => paginaUtilizable(d.titulo, p.texto)),
    })),
  };
}
