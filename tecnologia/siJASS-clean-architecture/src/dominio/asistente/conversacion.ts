/**
 * Reglas de la conversación con el asistente (s2f, spec `conversacion-asistente`). El modelo razona
 * sobre los documentos y redacta con libertad: explica, aconseja y propone pasos. Aquí **no** se
 * verifica cada frase contra una cita; se limita la forma y se retira cualquier dosificación.
 */
import { ErrorDatoInvalido } from '../errores.js';
import { contieneCantidadDeProducto, contieneContenidoSanitarioRestringido, normalizar, pideDosisOTratamiento } from './guarda.js';
import { MAX_PREGUNTA } from './recuperacion.js';

export const MAX_MENSAJE = MAX_PREGUNTA;
export const MAX_TURNOS = 8;
export const MAX_TEXTO_TURNO = 600;
export const MAX_RESPUESTA = 3_000;
export const MAX_SUGERENCIA = 100;
export const MAX_SUGERENCIAS = 3;
/** Páginas que una respuesta puede señalar como usadas. */
export const MAX_PAGINAS_RESPUESTA = 4;

export interface Turno {
  readonly de: 'persona' | 'asistente';
  readonly texto: string;
}

export function validarMensaje(valor: unknown): string {
  if (typeof valor !== 'string' || valor.trim().length === 0 || valor.length > MAX_MENSAJE) {
    throw new ErrorDatoInvalido('mensaje-invalido', `texto de 1 a ${MAX_MENSAJE} caracteres`);
  }
  return valor.trim();
}

/** Los últimos turnos, recortados. @throws ErrorDatoInvalido si no tienen la forma esperada. */
export function validarHistorial(valor: unknown): Turno[] {
  if (valor === undefined) return [];
  const invalido = () => new ErrorDatoInvalido('historial-invalido', 'se espera una lista de turnos {de, texto}');
  if (!Array.isArray(valor) || valor.length > 50) throw invalido();
  return valor.slice(-MAX_TURNOS).map((t: unknown) => {
    const turno = t as { de?: unknown; texto?: unknown } | null;
    if ((turno?.de !== 'persona' && turno?.de !== 'asistente') || typeof turno.texto !== 'string' || turno.texto.trim() === '') throw invalido();
    return { de: turno.de, texto: turno.texto.trim().slice(0, MAX_TEXTO_TURNO) };
  });
}

export const MENSAJES = {
  saludo: '¡Hola! Qué gusto saludarte. Estoy para ayudarte con los documentos de tu JASS.',
  gracias: '¡Con mucho gusto! Aquí estoy cuando me necesites.',
  ayuda: 'Puedo explicarte lo que dicen tus documentos y mostrarte en qué página está.',
  fragmentos: 'Encontré esto en tus documentos; revísalo en las citas:',
  sinInformacion: 'Esa información no la encuentro en tus documentos, y prefiero no inventarla.',
  dosis: 'Con las dosis y el tratamiento del agua prefiero no arriesgarte: eso debe indicarlo el responsable técnico de tu JASS. ¿Te ayudo con otra parte, como la organización o los cuidados antes de la tarea?',
  omitido: 'Dejé fuera las indicaciones de dosis o aplicación de cloro: pídelas al responsable técnico de tu JASS.',
  ofrecimiento: '¿Quieres que te ayude con otra cosa de tus documentos?',
} as const;

const SALUDO = /^(?:(?:hola|holi|hey|saludos|buenas|buenos dias|buenas tardes|buenas noches|que tal|como estas|como te va)(?: |$))+(?:amigo|amiga|asistente|a todos)?$/;
const GRACIAS = /^(?:ok |ya |listo |perfecto |genial )?(?:muchas |muchisimas )?gracias(?: amigo| amiga| por todo| por la ayuda)?$|^(?:chau|adios|hasta luego|hasta pronto|nos vemos)$/;
const AYUDA = /^(?:(?:hola )?(?:en )?que (?:me )?(?:puedes|podrias) (?:hacer|ayudar|ayudarme)(?: tu)?|en que (?:me )?ayudas|que sabes hacer|ayudame|necesito ayuda|ayuda)$/;

/** Lo que se reconoce sin modelo: un saludo, un agradecimiento o un pedido de ayuda. */
export function cortesia(mensaje: string): 'saludo' | 'gracias' | 'ayuda' | undefined {
  const t = normalizar(mensaje);
  if (AYUDA.test(t)) return 'ayuda';
  if (SALUDO.test(t)) return 'saludo';
  return GRACIAS.test(t) ? 'gracias' : undefined;
}

const dosifica = (texto: string): boolean => contieneContenidoSanitarioRestringido(texto) || contieneCantidadDeProducto(texto);

/**
 * La respuesta sin las oraciones que dosifican o indican cómo aplicar productos (SIJASS no lo
 * ofrece). `omitido` avisa de que se quitó algo; `texto` vacío, de que no quedó nada que mostrar.
 */
export function depurarRespuesta(respuesta: string): { texto: string; omitido: boolean } {
  let omitido = false;
  const texto = respuesta
    .replace(/\r\n?/g, '\n')
    // El formato de marcas no se interpreta en pantalla: se quita.
    .replace(/\*\*|__|^#+\s*/gm, '')
    .replace(/^\s*\*\s+/gm, '- ')
    // Viñetas escritas seguidas («…prácticos. - Prepara…») pasan cada una a su línea.
    .replace(/([.!?:])[ \t]+-[ \t]+(?=[\p{Lu}¿¡])/gu, '$1\n- ')
    .split('\n')
    .map((linea) => {
      const oraciones = linea.split(/(?<=[.!?;])\s+/);
      const quedan = oraciones.filter((oracion) => !dosifica(oracion));
      if (quedan.length === oraciones.length) return linea.trimEnd();
      omitido = true;
      const resto = quedan.join(' ').trimEnd();
      // Una línea que se queda vacía, o solo con su viñeta, desaparece entera.
      return resto === '' || resto === '-' ? null : resto;
    })
    .filter((linea): linea is string => linea !== null)
    // Como mucho una línea en blanco seguida.
    .filter((linea, i, lineas) => linea !== '' || lineas[i - 1] !== '')
    .join('\n')
    .trim()
    .slice(0, MAX_RESPUESTA);
  // Una cantidad puede repartirse entre oraciones («cloro:» en una, la cifra en otra): se revisa el conjunto.
  return contieneCantidadDeProducto(texto) ? { texto: '', omitido: true } : { texto, omitido };
}

/** Una sugerencia es una sola pregunta corta que no lleva a pedir dosis. */
export function sugerenciaValida(valor: unknown): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const texto = valor.trim();
  if (texto.length > MAX_SUGERENCIA || !/^¿[^¿?\n]+\?$/u.test(texto)) return undefined;
  return pideDosisOTratamiento(texto) || dosifica(texto) ? undefined : texto;
}

/** Lo que propone el modelo, sin confiar en su forma: `undefined` si no hay una respuesta legible. */
export function leerPropuesta(propuesta: unknown, totalPaginas: number) {
  if (typeof propuesta !== 'object' || propuesta === null) return undefined;
  const p = propuesta as Record<string, unknown>;
  if (typeof p.respuesta !== 'string' || p.respuesta.trim() === '') return undefined;
  const paginas = (Array.isArray(p.paginas) ? p.paginas : [])
    .filter((n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= totalPaginas);
  const sugerencias = (Array.isArray(p.sugerencias) ? p.sugerencias : [])
    .map(sugerenciaValida)
    .filter((s): s is string => s !== undefined);
  return {
    ...depurarRespuesta(p.respuesta),
    /** Posiciones (desde 0) de las páginas usadas. */
    paginas: [...new Set(paginas)].slice(0, MAX_PAGINAS_RESPUESTA).map((n) => n - 1),
    sugerencias: [...new Set(sugerencias)].slice(0, MAX_SUGERENCIAS),
  };
}
