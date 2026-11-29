/**
 * Asistente documental (spec `asistente-documental`): consulta con citas verificables, abstención
 * y límite sanitario. Con un proveedor de modelo de lenguaje (s2d, ADR-019) añade una explicación
 * verificada. Solo lee el corpus: no escribe datos de negocio ni consulta asociados, pagos ni
 * mediciones.
 */
import { exigirPermiso, type ContextoAcceso } from '../dominio/acceso.js';
import { motivoSinRedaccion, paginasEntregables, type PaginaEntregable } from '../dominio/asistente/contexto.js';
import type { Corpus, EstadoCorpus } from '../dominio/asistente/corpus.js';
import { ADVERTENCIA_EJEMPLO, contieneContenidoSanitarioRestringido, MENSAJE_FUERA_DE_ALCANCE, MENSAJE_FUERA_DE_TEMA, MENSAJE_SIN_EVIDENCIA, MENSAJE_SIN_INFORMACION, pideDosisOTratamiento, referenciaSanitariaPermitida } from '../dominio/asistente/guarda.js';
import { ocultarDatos } from '../dominio/asistente/privacidad.js';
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
}

export class ConsultarAsistente {
  private readonly indice: Indice;
  /** Solo si hay proveedor y la base puede enviarse. */
  private readonly redaccion: { readonly proveedor: ProveedorLLM; readonly paginas: readonly PaginaEntregable[] } | undefined;

  constructor(
    private readonly d: DependenciasAcceso,
    private readonly corpus: Corpus,
    proveedor?: ProveedorLLM,
  ) {
    this.indice = new Indice(corpus);
    this.redaccion = proveedor && motivoSinRedaccion(corpus) === undefined ? { proveedor, paginas: paginasEntregables(corpus) } : undefined;
  }

  async ejecutar(actor: ContextoAcceso, pregunta: unknown): Promise<RespuestaAsistente> {
    exigirPermiso(actor, 'asistente.consultar');
    if (typeof pregunta !== 'string' || pregunta.trim().length === 0 || pregunta.length > MAX_PREGUNTA) {
      throw new ErrorDatoInvalido('pregunta-invalida', `texto de 1 a ${MAX_PREGUNTA} caracteres`);
    }
    const respuesta = await this.responder(pregunta);

    // La pregunta y la respuesta no se almacenan: el evento guarda solo estados y conteos.
    const { estado, citas, corpus, redaccion } = respuesta;
    await enJass(this.d, actor)((r) =>
      auditar(r, actor, { accion: 'asistente.consulta', recurso: 'asistente', detalle: { estado, citas: citas.length, corpus, ...(redaccion ? { redaccion } : {}) } }, this.d.reloj.ahora()),
    );
    return respuesta;
  }

  private async responder(pregunta: string): Promise<RespuestaAsistente> {
    const corpus = this.corpus.estado;
    const advertencia = corpus === 'ejemplo' ? ` ${ADVERTENCIA_EJEMPLO}` : '';
    if (pideDosisOTratamiento(pregunta)) {
      return { estado: 'fuera-de-alcance', corpus, mensaje: MENSAJE_FUERA_DE_ALCANCE + advertencia, citas: [] };
    }

    const citas = this.indice.buscar(pregunta);
    const extractiva = componerRespuesta(citas);
    const local: RespuestaAsistente = citas.length === 0 || contieneContenidoSanitarioRestringido(extractiva)
      ? { estado: 'sin-evidencia', corpus, mensaje: MENSAJE_SIN_EVIDENCIA + advertencia, citas: [] }
      : {
          estado: 'respondida',
          corpus,
          mensaje: corpus === 'ejemplo' ? ADVERTENCIA_EJEMPLO : 'Respuesta basada en los documentos citados.',
          respuesta: extractiva,
          citas,
        };
    return terminos(pregunta).length === 0 ? local : this.redactar(pregunta, local);
  }

  /** Con proveedor, el modelo decide si la base responde; sin él, o si falla, queda el resultado local. */
  private async redactar(pregunta: string, local: RespuestaAsistente): Promise<RespuestaAsistente> {
    if (!this.redaccion) return local;
    const { proveedor, paginas } = this.redaccion;
    const textos = paginas.map((p) => p.texto);

    let resultado: ResultadoProveedor;
    try {
      resultado = await proveedor.redactar({ pregunta: ocultarDatos(pregunta, this.indice.vocabulario()), paginas: textos });
    } catch {
      resultado = { disponible: false };
    }
    if (!resultado.disponible) return { ...local, redaccion: 'no-disponible' };

    const veredicto = verificarPropuesta(resultado.propuesta, textos);
    if (veredicto.tipo === 'sin-informacion' || veredicto.tipo === 'fuera-de-tema') {
      // El aviso es un texto fijo: del modelo solo se usa su clasificación.
      const mensaje = veredicto.tipo === 'fuera-de-tema' ? MENSAJE_FUERA_DE_TEMA : MENSAJE_SIN_INFORMACION;
      return { estado: 'sin-evidencia', corpus: local.corpus, mensaje: `${mensaje} ${ADVERTENCIA_EJEMPLO}`, citas: [], redaccion: veredicto.tipo };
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
      mensaje: ADVERTENCIA_EJEMPLO,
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
  readonly estado: 'aprobado' | 'ejemplo';
  readonly paginas: number;
}

export class ListarDocumentosAsistente {
  constructor(
    private readonly corpus: Corpus,
    /** Si las consultas se envían a un proveedor; la interfaz lo avisa antes de preguntar. */
    private readonly redaccionActiva = false,
  ) {}

  ejecutar(actor: ContextoAcceso): { corpus: EstadoCorpus; redaccionActiva: boolean; nombre: string; documentos: ResumenDocumento[] } {
    exigirPermiso(actor, 'asistente.consultar');
    return {
      corpus: this.corpus.estado,
      redaccionActiva: this.redaccionActiva,
      nombre: contieneContenidoSanitarioRestringido(this.corpus.nombre) ? 'Corpus documental' : this.corpus.nombre,
      documentos: this.corpus.documentos
        .filter((d) => referenciaSanitariaPermitida(d) && d.paginas.some((p) => !contieneContenidoSanitarioRestringido(p.texto)))
        .map((d) => ({ id: d.id, titulo: d.titulo, version: d.version, estado: d.estado, paginas: d.paginas.length })),
    };
  }
}
