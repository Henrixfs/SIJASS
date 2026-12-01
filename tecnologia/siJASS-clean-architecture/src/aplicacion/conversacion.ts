/**
 * Conversación con el asistente (s2f, spec `conversacion-asistente`). Usa la misma base que la
 * consulta documental. No guarda la conversación: los turnos anteriores los envía quien conversa.
 */
import { exigirPermiso, type ContextoAcceso } from '../dominio/acceso.js';
import { cortesia, leerPropuesta, MENSAJES, validarHistorial, validarMensaje, type Turno } from '../dominio/asistente/conversacion.js';
import type { EstadoCorpus } from '../dominio/asistente/corpus.js';
import { contieneContenidoSanitarioRestringido, pideDosisOTratamiento } from '../dominio/asistente/guarda.js';
import { ocultarDatos } from '../dominio/asistente/privacidad.js';
import type { Cita } from '../dominio/asistente/recuperacion.js';
import { auditar, enJass, type DependenciasAcceso } from './acceso/comun.js';
import { AVISOS, type Base, type BasesAsistente, type ResultadoProveedor } from './asistente.js';

export type TipoTurno = 'saludo' | 'respuesta' | 'sin-informacion' | 'fuera-de-alcance';

export interface RespuestaConversacion {
  readonly tipo: TipoTurno;
  readonly corpus: EstadoCorpus;
  /** Lo que dice el asistente; puede tener varias líneas. */
  readonly mensaje: string;
  /** Páginas en las que se apoya. */
  readonly citas: readonly Cita[];
  /** Solo sin modelo: una pregunta que ofrece ayuda. */
  readonly ofrecimiento?: string;
  readonly sugerencias: readonly string[];
  readonly aviso: string;
  /** Qué pasó con el modelo; ausente si no se usó. */
  readonly redaccion?: 'generada' | 'no-disponible';
  /** Se quitaron de la respuesta indicaciones de dosis o aplicación. */
  readonly omitido?: string;
  readonly modelo?: string;
}

type Parte = Pick<RespuestaConversacion, 'tipo' | 'mensaje'> & Partial<RespuestaConversacion>;

export class ConversarAsistente {
  constructor(
    private readonly d: DependenciasAcceso,
    private readonly bases: BasesAsistente,
  ) {}

  async ejecutar(actor: ContextoAcceso, comando: { mensaje: unknown; historial?: unknown }): Promise<RespuestaConversacion> {
    exigirPermiso(actor, 'asistente.consultar');
    const mensaje = validarMensaje(comando.mensaje);
    const historial = validarHistorial(comando.historial);
    const base = await this.bases.para(actor);
    const respuesta = await this.responder(base, mensaje, historial);

    // Ni el mensaje ni la respuesta se guardan: solo el tipo y los conteos.
    const { tipo, citas, corpus, redaccion } = respuesta;
    await enJass(this.d, actor)((r) =>
      auditar(r, actor, { accion: 'asistente.conversacion', recurso: 'asistente', detalle: { tipo, citas: citas.length, corpus, ...(redaccion ? { redaccion } : {}) } }, this.d.reloj.ahora()),
    );
    return respuesta;
  }

  private completar(base: Base, parte: Parte): RespuestaConversacion {
    return { corpus: base.corpus.estado, citas: [], sugerencias: [], aviso: AVISOS[base.corpus.estado], ...parte };
  }

  private async responder(base: Base, mensaje: string, historial: readonly Turno[]): Promise<RespuestaConversacion> {
    // La dosis se rechaza aquí: ni siquiera llega al modelo.
    if (pideDosisOTratamiento(mensaje)) return this.completar(base, { tipo: 'fuera-de-alcance', mensaje: MENSAJES.dosis });
    const redaccion = base.redaccion;
    if (!redaccion?.proveedor.conversar) return this.local(base, mensaje);

    const vocabulario = base.indice.vocabulario();
    let resultado: ResultadoProveedor;
    try {
      resultado = await redaccion.proveedor.conversar({
        mensaje: ocultarDatos(mensaje, vocabulario),
        historial: historial.map((t) => ({ de: t.de, texto: ocultarDatos(t.texto, vocabulario) })),
        paginas: redaccion.paginas.map((p) => p.texto),
      });
    } catch {
      resultado = { disponible: false };
    }
    const propuesta = resultado.disponible ? leerPropuesta(resultado.propuesta, redaccion.paginas.length) : undefined;
    if (!resultado.disponible || !propuesta) return { ...this.local(base, mensaje), redaccion: 'no-disponible' };
    if (propuesta.texto === '') return this.completar(base, { tipo: 'fuera-de-alcance', mensaje: MENSAJES.dosis, redaccion: 'generada', modelo: resultado.modelo });

    const citas: Cita[] = propuesta.paginas.map((i) => {
      const { documentoId, documento, version, pagina, texto } = redaccion.paginas[i];
      return { documentoId, documento, version, pagina, fragmento: texto };
    });
    return this.completar(base, {
      tipo: 'respuesta',
      mensaje: propuesta.texto,
      citas,
      sugerencias: propuesta.sugerencias,
      redaccion: 'generada',
      modelo: resultado.modelo,
      ...(propuesta.omitido ? { omitido: MENSAJES.omitido } : {}),
    });
  }

  /** Sin modelo, o si falla: cortesías reconocidas y búsqueda en los documentos. */
  private local(base: Base, mensaje: string): RespuestaConversacion {
    const titulos = base.corpus.documentos.filter((d) => d.paginas.length > 0).map((d) => d.titulo).filter((t) => !contieneContenidoSanitarioRestringido(t));
    const ofrecimiento = titulos.length > 0 ? `¿Quieres que busque algo en «${titulos[0]}»?` : MENSAJES.ofrecimiento;
    const amable = cortesia(mensaje);
    if (amable) return this.completar(base, { tipo: 'saludo', mensaje: MENSAJES[amable], ofrecimiento });
    const citas = base.indice.buscar(mensaje).filter((c) => !contieneContenidoSanitarioRestringido(c.fragmento));
    return citas.length > 0
      ? this.completar(base, { tipo: 'respuesta', mensaje: MENSAJES.fragmentos, citas, ofrecimiento: MENSAJES.ofrecimiento })
      : this.completar(base, { tipo: 'sin-informacion', mensaje: MENSAJES.sinInformacion, ofrecimiento });
  }
}
