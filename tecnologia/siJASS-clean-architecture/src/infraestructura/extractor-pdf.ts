/**
 * Texto de un PDF con `unpdf` (pdf.js empaquetado, que no evalúa código; s2e design.md D3). El
 * archivo es de un tercero: ningún error repite su contenido.
 */
import { extractText, getDocumentProxy } from 'unpdf';
import { MAX_PAGINAS_DOCUMENTO } from '../dominio/asistente/documentos.js';
import { ErrorDatoInvalido } from '../dominio/errores.js';
import type { ExtractorTexto } from '../dominio/puertos-acceso.js';

const ILEGIBLE = 'no se pudo leer el PDF: puede estar dañado o protegido con contraseña';

export class ExtractorPdf implements ExtractorTexto {
  async extraerPdf(contenido: Uint8Array): Promise<string[]> {
    let documento: Awaited<ReturnType<typeof getDocumentProxy>>;
    try {
      // Copia propia: pdf.js se queda con el búfer que recibe. `verbosity: 0` calla sus avisos.
      documento = await getDocumentProxy(new Uint8Array(contenido), { verbosity: 0 });
    } catch {
      throw new ErrorDatoInvalido('documento-ilegible', ILEGIBLE);
    }
    try {
      if (documento.numPages > MAX_PAGINAS_DOCUMENTO) {
        throw new ErrorDatoInvalido('documento-demasiado-largo', `como máximo ${MAX_PAGINAS_DOCUMENTO} páginas`);
      }
      const { text } = await extractText(documento, { mergePages: false });
      return text;
    } catch (error) {
      if (error instanceof ErrorDatoInvalido) throw error;
      throw new ErrorDatoInvalido('documento-ilegible', ILEGIBLE);
    } finally {
      await documento.loadingTask.destroy().catch(() => undefined);
    }
  }
}
