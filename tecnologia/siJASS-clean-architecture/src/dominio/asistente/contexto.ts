/**
 * Lo que el modelo de lenguaje puede recibir de la base (s2d, design.md D3 y D9). En la etapa 1
 * recibe todas las páginas permitidas, completas; por eso la base tiene un tope de tamaño.
 */
import type { Corpus, DocumentoCorpus } from './corpus.js';
import { contieneContenidoSanitarioRestringido, referenciaSanitariaPermitida } from './guarda.js';
import { contieneDatoIdentificable, contieneDatoPersonalEnDocumento } from './privacidad.js';
import { MAX_CARACTERES_BIBLIOTECA } from './documentos.js';

/** Máximo de caracteres entregables del corpus de archivo; por encima no se usa el modelo. */
export const MAX_CARACTERES_BASE = 20_000;

export interface PaginaEntregable {
  readonly documentoId: string;
  readonly documento: string;
  readonly version: string;
  readonly pagina: number;
  readonly texto: string;
}

/** Páginas sin contenido de dosificación (solas o junto a su referencia) ni datos identificables. */
export function paginasEntregables(corpus: Corpus): PaginaEntregable[] {
  return corpus.documentos
    .filter((d) => referenciaSanitariaPermitida(d))
    .flatMap((d) =>
      d.paginas
        .filter((p) =>
          !contieneContenidoSanitarioRestringido(p.texto)
          && !contieneContenidoSanitarioRestringido(`${d.id} ${d.titulo} ${d.version} ${p.texto}`)
          && !tieneDatos(d, p.texto))
        .map((p) => ({ documentoId: d.id, documento: d.titulo, version: d.version, pagina: p.numero, texto: p.texto })),
    );
}

/** Un documento que la JASS cargó como público admite referencias y fechas (s2e, design.md D7). */
function tieneDatos(documento: Pick<DocumentoCorpus, 'estado'>, texto: string): boolean {
  return documento.estado === 'cargado' ? contieneDatoPersonalEnDocumento(texto) : contieneDatoIdentificable(texto);
}

export type MotivoSinRedaccion = 'documentos-aprobados' | 'sin-paginas' | 'base-demasiado-grande';

/**
 * Por qué esta base no puede enviarse al proveedor; `undefined` si puede. Ningún documento puede
 * ser `aprobado` (un solo documento aprobado mezclado basta para no enviar nada). Los `cargado`
 * se envían porque quien los subió confirmó que son públicos (s2e, design.md D8).
 */
export function motivoSinRedaccion(corpus: Corpus): MotivoSinRedaccion | undefined {
  if (corpus.documentos.some((d) => d.estado === 'aprobado')) return 'documentos-aprobados';
  const paginas = paginasEntregables(corpus);
  if (paginas.length === 0) return 'sin-paginas';
  const tope = corpus.documentos.every((d) => d.estado === 'cargado') ? MAX_CARACTERES_BIBLIOTECA : MAX_CARACTERES_BASE;
  if (paginas.reduce((total, p) => total + p.texto.length, 0) > tope) return 'base-demasiado-grande';
  return undefined;
}
