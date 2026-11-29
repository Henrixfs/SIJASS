/**
 * Lo que el modelo de lenguaje puede recibir de la base (s2d, design.md D3 y D9). En la etapa 1
 * recibe todas las páginas permitidas, completas; por eso la base tiene un tope de tamaño.
 */
import type { Corpus } from './corpus.js';
import { contieneContenidoSanitarioRestringido, referenciaSanitariaPermitida } from './guarda.js';
import { contieneDatoIdentificable } from './privacidad.js';

/** Máximo de caracteres de las páginas entregables; por encima no se usa el modelo. */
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
          && !contieneDatoIdentificable(p.texto))
        .map((p) => ({ documentoId: d.id, documento: d.titulo, version: d.version, pagina: p.numero, texto: p.texto })),
    );
}

export type MotivoSinRedaccion = 'documentos-aprobados' | 'sin-paginas' | 'base-demasiado-grande';

/**
 * Por qué esta base no puede enviarse al proveedor; `undefined` si puede. Exige que **todos** los
 * documentos sean de ejemplo: el estado `ejemplo` del corpus no basta, lo tiene también uno mezclado.
 */
export function motivoSinRedaccion(corpus: Corpus): MotivoSinRedaccion | undefined {
  if (corpus.documentos.some((d) => d.estado !== 'ejemplo')) return 'documentos-aprobados';
  const paginas = paginasEntregables(corpus);
  if (paginas.length === 0) return 'sin-paginas';
  if (paginas.reduce((total, p) => total + p.texto.length, 0) > MAX_CARACTERES_BASE) return 'base-demasiado-grande';
  return undefined;
}
