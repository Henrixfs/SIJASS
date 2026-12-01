/**
 * Asistente documental (spec `asistente-documental`): consulta con citas verificables, abstención
 * y límite sanitario. Con un proveedor de modelo de lenguaje (s2d, ADR-019) añade una explicación
 * verificada. Solo lee el corpus: no escribe datos de negocio ni consulta asociados, pagos ni
 * mediciones.
 */
import { exigirPermiso, tienePermiso, type ContextoAcceso } from '../dominio/acceso.js';
import { motivoSinRedaccion, paginasEntregables, type PaginaEntregable } from '../dominio/asistente/contexto.js';
import type { Corpus, EstadoCorpus, EstadoDocumento } from '../dominio/asistente/corpus.js';
import { corpusDeLaJass, paginaUtilizable, type DocumentoCargado } from '../dominio/asistente/documentos.js';
import { ADVERTENCIA_CARGADO, ADVERTENCIA_EJEMPLO, contieneContenidoSanitarioRestringido, MENSAJE_FUERA_DE_ALCANCE, MENSAJE_FUERA_DE_TEMA, MENSAJE_SIN_EVIDENCIA, MENSAJE_SIN_INFORMACION, pideDosisOTratamiento, referenciaSanitariaPermitida } from '../dominio/asistente/guarda.js';
import { ocultarDatos } from '../dominio/asistente/privacidad.js';
import type { Turno } from '../dominio/asistente/conversacion.js';
import { componerRespuesta, Indice, MAX_PREGUNTA, terminos, type Cita } from '../dominio/asistente/recuperacion.js';
import { verificarPropuesta, type FraseRedactada } from '../dominio/asistente/redaccion.js';
import { ErrorDatoInvalido } from '../dominio/errores.js';
import { auditar, enJass, type DependenciasAcceso } from './acceso/comun.js';

export type EstadoConsulta = 'respondida' | 'sin-evidencia' | 'fuera-de-alcance';

/** Qué pasó con la redacción; solo se informa cuando la consulta usa el proveedor. */
export type EstadoRedaccion = 'generada' | 'sin-informacion' | 'fuera-de-tema' | 'omitida' | 'no-disponible';

/** Texto generado, siempre aparte de las citas literales. */
export interface Explicacion {
  readonly modelo: string;
  readonly frases: readonly FraseRedactada[];
}

export interface RespuestaAsistente {
  readonly estado: EstadoConsulta;
  readonly corpus: EstadoCorpus;
  readonly mensaje: string;
  /** Solo en `respondida`: concatenación de los fragmentos citados. */
  readonly respuesta?: string;
  readonly citas: readonly Cita[];
  readonly redaccion?: EstadoRedaccion;
  /** Solo con `redaccion: 'generada'`; sus números de cita apuntan a `citas` desde 1. */
  readonly explicacion?: Explicacion;
}

/** Lo único que sale hacia el proveedor: la pregunta ya filtrada y el texto de las páginas, en orden. */
export interface SolicitudRedaccion {
  readonly pregunta: string;
  readonly paginas: readonly string[];
}

export type ResultadoProveedor =
  | { readonly disponible: false }
  /** `propuesta` va sin interpretar: la verifica el dominio. */
  | { readonly disponible: true; readonly modelo: string; readonly propuesta: unknown };

/**
 * Puerto del proveedor de modelo de lenguaje (ADR-012). La aplicación filtra lo que entra y
 * verifica lo que sale, así que ningún adaptador puede saltarse esas dos barreras.
 */
export interface ProveedorLLM {
  redactar(solicitud: SolicitudRedaccion): Promise<ResultadoProveedor>;
  /** Un turno de conversación (s2f); sin él, la conversación usa la búsqueda local. */
  conversar?(solicitud: SolicitudConversacion): Promise<ResultadoProveedor>;
}

/** Lo que sale hacia el proveedor en una conversación: todo ya filtrado. */
export interface SolicitudConversacion {
  readonly mensaje: string;
  readonly historial: readonly Turno[];
  readonly paginas: readonly string[];
}

/** El aviso que acompaña cada respuesta según de dónde sale la base. */
export const AVISOS: Readonly<Record<EstadoCorpus, string>> = { ejemplo: ADVERTENCIA_EJEMPLO, cargado: ADVERTENCIA_CARGADO, aprobado: '' };

/** Una base lista para consultar: su índice local y, si puede enviarse, lo que recibe el proveedor. */
export interface Base {
  readonly corpus: Corpus;
  readonly indice: Indice;
  /** Solo si hay proveedor y la base puede enviarse. */
  readonly redaccion: { readonly proveedor: ProveedorLLM; readonly paginas: readonly PaginaEntregable[] } | undefined;
}

function prepararBase(corpus: Corpus, proveedor: ProveedorLLM | undefined): Base {
  const redaccion = proveedor && motivoSinRedaccion(corpus) === undefined ? { proveedor, paginas: paginasEntregables(corpus) } : undefined;
  return { corpus, indice: new Indice(corpus), redaccion };
}

/** Qué base usa cada JASS: sus documentos si tiene alguno; si no, el corpus de archivo. Nunca ambos. */
export class BasesAsistente {
  private readonly delCorpus: Base;

  constructor(
    private readonly d: DependenciasAcceso,
    corpus: Corpus,
    private readonly proveedor?: ProveedorLLM,
  ) {
    this.delCorpus = prepararBase(corpus, proveedor);
  }

  async para(actor: ContextoAcceso): Promise<Base> {
    const propios = await enJass(this.d, actor)((r) => r.documentos.listar(actor.jassId));
    return propios.length > 0 ? prepararBase(corpusDeLaJass(propios), this.proveedor) : this.delCorpus;
  }
}

export class ConsultarAsistente {
  private readonly bases: BasesAsistente;

  constructor(
    private readonly d: DependenciasAcceso,
    corpus: Corpus,
    proveedor?: ProveedorLLM,
  ) {
    this.bases = new BasesAsistente(d, corpus, proveedor);
  }

  async ejecutar(actor: ContextoAcceso, pregunta: unknown): Promise<RespuestaAsistente> {
    exigirPermiso(actor, 'asistente.consultar');
    if (typeof pregunta !== 'string' || pregunta.trim().length === 0 || pregunta.length > MAX_PREGUNTA) {
      throw new ErrorDatoInvalido('pregunta-invalida', `texto de 1 a ${MAX_PREGUNTA} caracteres`);
    }
    const respuesta = await this.responder(await this.bases.para(actor), pregunta);

    // La pregunta y la respuesta no se almacenan: el evento guarda solo estados y conteos.
    const { estado, citas, corpus, redaccion } = respuesta;
    await enJass(this.d, actor)((r) =>
      auditar(r, actor, { accion: 'asistente.consulta', recurso: 'asistente', detalle: { estado, citas: citas.length, corpus, ...(redaccion ? { redaccion } : {}) } }, this.d.reloj.ahora()),
    );
    return respuesta;
  }

  private async responder(base: Base, pregunta: string): Promise<RespuestaAsistente> {
    const corpus = base.corpus.estado;
    const advertencia = AVISOS[corpus] ? ` ${AVISOS[corpus]}` : '';
    if (pideDosisOTratamiento(pregunta)) {
      return { estado: 'fuera-de-alcance', corpus, mensaje: MENSAJE_FUERA_DE_ALCANCE + advertencia, citas: [] };
    }

    const citas = base.indice.buscar(pregunta);
    const extractiva = componerRespuesta(citas);
    const local: RespuestaAsistente = citas.length === 0 || contieneContenidoSanitarioRestringido(extractiva)
      ? { estado: 'sin-evidencia', corpus, mensaje: MENSAJE_SIN_EVIDENCIA + advertencia, citas: [] }
      : {
          estado: 'respondida',
          corpus,
          mensaje: AVISOS[corpus] || 'Respuesta basada en los documentos citados.',
          respuesta: extractiva,
          citas,
        };
    return terminos(pregunta).length === 0 ? local : this.redactar(base, pregunta, local);
  }

  /** Con proveedor, el modelo decide si la base responde; sin él, o si falla, queda el resultado local. */
  private async redactar(base: Base, pregunta: string, local: RespuestaAsistente): Promise<RespuestaAsistente> {
    if (!base.redaccion) return local;
    const { proveedor, paginas } = base.redaccion;
    const textos = paginas.map((p) => p.texto);

    let resultado: ResultadoProveedor;
    try {
      resultado = await proveedor.redactar({ pregunta: ocultarDatos(pregunta, base.indice.vocabulario()), paginas: textos });
    } catch {
      resultado = { disponible: false };
    }
    if (!resultado.disponible) return { ...local, redaccion: 'no-disponible' };

    const veredicto = verificarPropuesta(resultado.propuesta, textos);
    if (veredicto.tipo === 'sin-informacion' || veredicto.tipo === 'fuera-de-tema') {
      // El aviso es un texto fijo: del modelo solo se usa su clasificación.
      const mensaje = veredicto.tipo === 'fuera-de-tema' ? MENSAJE_FUERA_DE_TEMA : MENSAJE_SIN_INFORMACION;
      return { estado: 'sin-evidencia', corpus: local.corpus, mensaje: `${mensaje} ${AVISOS[local.corpus]}`, citas: [], redaccion: veredicto.tipo };
    }
    if (veredicto.tipo === 'rechazada') return { ...local, redaccion: 'omitida' };

    const citas: Cita[] = veredicto.paginas.map((i) => {
      const { documentoId, documento, version, pagina, texto } = paginas[i];
      return { documentoId, documento, version, pagina, fragmento: texto };
    });
    const respuesta = componerRespuesta(citas);
    if (contieneContenidoSanitarioRestringido(respuesta)) return { ...local, redaccion: 'omitida' };
    return {
      estado: 'respondida',
      corpus: local.corpus,
      mensaje: AVISOS[local.corpus],
      respuesta,
      citas,
      redaccion: 'generada',
      explicacion: { modelo: resultado.modelo, frases: veredicto.frases },
    };
  }
}

export interface ResumenDocumento {
  readonly id: string;
  readonly titulo: string;
  readonly version: string;
  readonly estado: EstadoDocumento;
  /** Páginas del documento (en los cargados, las que tienen texto). */
  readonly paginas: number;
  /** Solo en documentos cargados: cuántas no se usan por dosificación o datos personales. */
  readonly paginasExcluidas?: number;
}

export function resumenDeCargado(documento: DocumentoCargado): ResumenDocumento {
  const [{ version }] = corpusDeLaJass([documento]).documentos;
  return {
    id: documento.id,
    titulo: documento.titulo,
    version,
    estado: 'cargado',
    paginas: documento.paginas.length,
    paginasExcluidas: documento.paginas.filter((p) => !paginaUtilizable(documento.titulo, p.texto)).length,
  };
}

export interface BibliotecaAsistente {
  readonly corpus: EstadoCorpus;
  /** Si las consultas se envían a un proveedor; la interfaz lo avisa antes de preguntar. */
  readonly redaccionActiva: boolean;
  readonly nombre: string;
  readonly documentos: ResumenDocumento[];
  /** Si quien consulta puede cargar y eliminar documentos. */
  readonly puedeGestionar: boolean;
}

export class ListarDocumentosAsistente {
  constructor(
    private readonly d: DependenciasAcceso,
    private readonly corpus: Corpus,
    private readonly hayProveedor = false,
  ) {}

  async ejecutar(actor: ContextoAcceso): Promise<BibliotecaAsistente> {
    exigirPermiso(actor, 'asistente.consultar');
    const puedeGestionar = tienePermiso(actor, 'asistente.documentos.gestionar');
    const propios = await enJass(this.d, actor)((r) => r.documentos.listar(actor.jassId));
    const base = propios.length > 0 ? corpusDeLaJass(propios) : this.corpus;
    const redaccionActiva = this.hayProveedor && motivoSinRedaccion(base) === undefined;
    if (propios.length > 0) {
      return { corpus: 'cargado', redaccionActiva, nombre: base.nombre, documentos: propios.map(resumenDeCargado), puedeGestionar };
    }
    return {
      corpus: this.corpus.estado,
      redaccionActiva,
      nombre: contieneContenidoSanitarioRestringido(this.corpus.nombre) ? 'Corpus documental' : this.corpus.nombre,
      documentos: this.corpus.documentos
        .filter((d) => referenciaSanitariaPermitida(d) && d.paginas.some((p) => !contieneContenidoSanitarioRestringido(p.texto)))
        .map((d) => ({ id: d.id, titulo: d.titulo, version: d.version, estado: d.estado, paginas: d.paginas.length })),
      puedeGestionar,
    };
  }
}
