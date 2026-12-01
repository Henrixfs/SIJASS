/**
 * Cargar y eliminar documentos propios de la JASS para el asistente (s2e, spec
 * `documentos-de-la-jass`). El archivo no se guarda: solo el texto por página. La auditoría anota
 * el hecho y los conteos, nunca el título ni el contenido.
 */
import { createHash } from 'node:crypto';
import { exigirPermiso, type ContextoAcceso } from '../dominio/acceso.js';
import {
  decodificarTexto,
  MAX_BYTES_DOCUMENTO,
  MAX_CARACTERES_BIBLIOTECA,
  MAX_DOCUMENTOS_JASS,
  MAX_PAGINAS_DOCUMENTO,
  paginarTexto,
  paginasConTexto,
  paginaUtilizable,
  validarTitulo,
  type DocumentoCargado,
  type FormatoDocumento,
} from '../dominio/asistente/documentos.js';
import { ErrorCargaExcesiva, ErrorConflicto, ErrorDatoInvalido, ErrorTipoNoAdmitido } from '../dominio/errores.js';
import { esUuid } from '../dominio/padron.js';
import { auditar, enJass, recursoAjeno, type DependenciasAcceso } from './acceso/comun.js';
import { resumenDeCargado, type ResumenDocumento } from './asistente.js';

/** Lo que debe llegar para dar por hecho que quien sube sabe que el documento es público y saldrá a Google. */
export const CONFIRMACION_DOCUMENTO_PUBLICO = 'publico';

const SOLO_PDF_O_TEXTO = 'solo PDF o texto (.txt)';

/** El formato declarado, comprobado con el comienzo del archivo en el caso del PDF. */
function formatoDe(contenido: Buffer, tipoDeclarado: string | undefined): FormatoDocumento {
  const tipo = (tipoDeclarado ?? '').split(';')[0].trim().toLowerCase();
  const esPdf = contenido.subarray(0, 5).toString('latin1') === '%PDF-';
  if (tipo === 'application/pdf' && esPdf) return 'pdf';
  if (tipo === 'text/plain' && !esPdf) return 'txt';
  throw new ErrorTipoNoAdmitido(SOLO_PDF_O_TEXTO);
}

export interface ComandoSubirDocumento {
  readonly titulo: unknown;
  readonly confirmacion: unknown;
  readonly contenido: unknown;
  readonly tipo: string | undefined;
}

export class SubirDocumentoAsistente {
  constructor(private readonly d: DependenciasAcceso) {}

  async ejecutar(actor: ContextoAcceso, comando: ComandoSubirDocumento): Promise<ResumenDocumento> {
    exigirPermiso(actor, 'asistente.documentos.gestionar');
    if (comando.confirmacion !== CONFIRMACION_DOCUMENTO_PUBLICO) {
      throw new ErrorDatoInvalido('confirmacion-requerida', 'confirme que el documento es público y no tiene datos personales');
    }
    const titulo = validarTitulo(comando.titulo);
    const { contenido } = comando;
    if (!Buffer.isBuffer(contenido) || contenido.length === 0) throw new ErrorTipoNoAdmitido(SOLO_PDF_O_TEXTO);
    if (contenido.length > MAX_BYTES_DOCUMENTO) throw new ErrorCargaExcesiva('el archivo supera 5 MB');
    const formato = formatoDe(contenido, comando.tipo);

    // La extracción es costosa: se hace antes de abrir la transacción.
    const textos = formato === 'pdf' ? await this.d.extractor.extraerPdf(contenido) : paginarTexto(decodificarTexto(contenido));
    if (textos.length > MAX_PAGINAS_DOCUMENTO) throw new ErrorDatoInvalido('documento-demasiado-largo', `como máximo ${MAX_PAGINAS_DOCUMENTO} páginas`);
    const paginas = paginasConTexto(textos);
    if (paginas.length === 0) throw new ErrorDatoInvalido('documento-sin-texto', 'no tiene texto que leer; un PDF escaneado como imagen no sirve');
    const utiles = paginas.filter((p) => paginaUtilizable(titulo, p.texto));
    if (utiles.length === 0) throw new ErrorDatoInvalido('documento-sin-contenido-utilizable', 'todas sus páginas tienen dosificación o datos personales');
    const caracteres = utiles.reduce((total, p) => total + p.texto.length, 0);
    const llena = () => new ErrorConflicto('biblioteca-llena', `la biblioteca admite ${MAX_DOCUMENTOS_JASS} documentos y ${MAX_CARACTERES_BIBLIOTECA} caracteres utilizables`);
    if (caracteres > MAX_CARACTERES_BIBLIOTECA) throw llena();

    const ahora = this.d.reloj.ahora();
    const documento: DocumentoCargado = {
      id: this.d.ids.nuevo(),
      jassId: actor.jassId,
      titulo,
      formato,
      paginas,
      caracteres,
      sha256: createHash('sha256').update(contenido).digest('hex'),
      subidoPor: actor.usuarioId,
      subidoEn: ahora.toISOString(),
    };
    await enJass(this.d, actor)(async (r) => {
      await r.documentos.bloquearBiblioteca(actor.jassId);
      const actuales = await r.documentos.listar(actor.jassId);
      if (actuales.some((x) => x.sha256 === documento.sha256)) throw new ErrorConflicto('documento-duplicado', 'ese archivo ya está en la biblioteca');
      if (actuales.length >= MAX_DOCUMENTOS_JASS || actuales.reduce((total, x) => total + x.caracteres, caracteres) > MAX_CARACTERES_BIBLIOTECA) throw llena();
      await r.documentos.crear(documento);
      const detalle = { formato, paginas: paginas.length, utiles: utiles.length, caracteres };
      await auditar(r, actor, { accion: 'asistente.documento.subido', recurso: 'documento-asistente', recursoId: documento.id, detalle }, ahora);
    });
    return resumenDeCargado(documento);
  }
}

export class EliminarDocumentoAsistente {
  constructor(private readonly d: DependenciasAcceso) {}

  async ejecutar(actor: ContextoAcceso, id: string): Promise<void> {
    exigirPermiso(actor, 'asistente.documentos.gestionar');
    if (!esUuid(id)) throw recursoAjeno();
    const ahora = this.d.reloj.ahora();
    await enJass(this.d, actor)(async (r) => {
      if (!(await r.documentos.eliminar(actor.jassId, id))) throw recursoAjeno();
      await auditar(r, actor, { accion: 'asistente.documento.eliminado', recurso: 'documento-asistente', recursoId: id }, ahora);
    });
  }
}
