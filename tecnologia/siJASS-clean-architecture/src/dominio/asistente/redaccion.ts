/**
 * Verificación de lo que propone el modelo de lenguaje (s2d, design.md D7). Es léxica: reduce las
 * alucinaciones, no garantiza su ausencia. Prefiere rechazar, porque un falso rechazo solo deja la
 * respuesta con citas literales.
 */
import { contieneContenidoSanitarioRestringido, normalizar } from './guarda.js';
import { MAX_CITAS, terminos } from './recuperacion.js';

export const MAX_FRASES = 4;
export const MAX_FRASE = 300;
/** Proporción mínima de los términos de una frase que deben estar en las páginas que cita. */
export const RESPALDO_MINIMO = 0.7;
/** Dos términos se igualan por sus primeras letras, para tolerar flexiones («registra», «registre»). */
const LETRAS_RAIZ = 5;

const NEGACIONES = new Set('no nunca jamas sin tampoco ni ningun ninguna ninguno nada nadie evite evita evitar evitando prohibido prohibida'.split(' '));
const ENLACE_O_CORREO = /https?:\/\/|www\.|\S+@\S+|\b[\p{L}\p{Nd}-]+\.(?:com|org|net|edu|gob|pe|io)\b/iu;

export interface FraseRedactada {
  readonly texto: string;
  /** Números (desde 1) de las citas que respaldan la frase. */
  readonly citas: readonly number[];
}

export type Veredicto =
  /** La base no responde una pregunta sobre agua, saneamiento o la JASS. */
  | { readonly tipo: 'sin-informacion' }
  /** La base no responde y el modelo declara que la pregunta trata de otra cosa. */
  | { readonly tipo: 'fuera-de-tema' }
  | { readonly tipo: 'rechazada' }
  /** `paginas`: posiciones (desde 0) de las páginas citadas, en orden de uso; `citas` apunta a ellas desde 1. */
  | { readonly tipo: 'aceptada'; readonly frases: readonly FraseRedactada[]; readonly paginas: readonly number[] };

const RECHAZADA: Veredicto = { tipo: 'rechazada' };

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const raices = (texto: string): Set<string> => new Set(terminos(texto).map((t) => t.slice(0, LETRAS_RAIZ)));
const numeros = (texto: string): string[] => texto.normalize('NFKC').match(/\p{Nd}+/gu) ?? [];

const PUNTUACION = /[.;:,!?¿¡()]+/u;
/** Una cláusula termina en la puntuación, en una conjunción o justo antes de «sin». */
const FIN_DE_CLAUSULA = /[.;:,!?¿¡()]+|\s+(?:y|e|pero|sino|aunque|si|cuando|porque|mientras|pues)\s+|\s+(?=sin\s)/iu;
/** Palabras donde deja de alcanzar una negación: lo que sigue ya es un complemento u otra oración. */
const FIN_DE_ALCANCE = new Set('a al de del en con por para sobre desde hasta que si cuando y o pero sino porque aunque'.split(' '));
/** Máximo de términos a los que alcanza una negación («no registre valores estimados»). */
const ALCANCE_NEGACION = 3;

function clausulas(texto: string): Array<{ raices: Set<string>; negada: boolean }> {
  return texto
    .split(FIN_DE_CLAUSULA)
    .map((c) => ({ raices: raices(c), negada: normalizar(c).split(' ').some((p) => NEGACIONES.has(p)) }));
}

/** Raíces que el texto menciona bajo el alcance de una negación y fuera de él. */
function porAlcance(texto: string): { negadas: Set<string>; afirmadas: Set<string> } {
  const negadas = new Set<string>();
  const afirmadas = new Set<string>();
  for (const tramo of texto.split(PUNTUACION)) {
    let restantes = 0;
    for (const palabra of normalizar(tramo).split(' ')) {
      if (NEGACIONES.has(palabra)) {
        restantes = ALCANCE_NEGACION;
        continue;
      }
      if (FIN_DE_ALCANCE.has(palabra)) restantes = 0;
      const [raiz] = raices(palabra);
      if (raiz === undefined) continue;
      (restantes > 0 ? negadas : afirmadas).add(raiz);
      restantes -= 1;
    }
  }
  return { negadas, afirmadas };
}

/** La frase no puede afirmar algo que las páginas citadas solo mencionan negado. */
function noAfirmaLoNegado(frase: string, citadas: readonly string[]): boolean {
  const paginas = porAlcance(citadas.join('. '));
  return [...porAlcance(frase).afirmadas].every((r) => !paginas.negadas.has(r) || paginas.afirmadas.has(r));
}

/**
 * Cada cláusula de la frase debe afirmar o negar igual que la cláusula citada que más se le parece
 * (índice de Jaccard sobre las raíces; si hay empate, que todas las empatadas coincidan).
 */
function mismaPolaridad(frase: string, citadas: readonly string[]): boolean {
  const referencia = citadas.flatMap(clausulas);
  return clausulas(frase).every((c) => {
    const parecidos = referencia.map((r) => {
      const comunes = [...c.raices].filter((x) => r.raices.has(x)).length;
      return comunes === 0 ? 0 : comunes / (c.raices.size + r.raices.size - comunes);
    });
    const maximo = Math.max(0, ...parecidos);
    return maximo === 0 || referencia.every((r, i) => parecidos[i] !== maximo || r.negada === c.negada);
  });
}

function respaldada(frase: string, citadas: readonly string[]): boolean {
  if (ENLACE_O_CORREO.test(frase) || contieneContenidoSanitarioRestringido(frase)) return false;
  const numerosCitados = new Set(citadas.flatMap(numeros));
  if (!numeros(frase).every((n) => numerosCitados.has(n))) return false;
  const propias = [...raices(frase)];
  const disponibles = raices(citadas.join(' '));
  if (propias.length === 0 || propias.filter((r) => disponibles.has(r)).length / propias.length < RESPALDO_MINIMO) return false;
  return mismaPolaridad(frase, citadas) && noAfirmaLoNegado(frase, citadas);
}

/**
 * @param propuesta respuesta sin interpretar del proveedor:
 *   `{ suficiente, delTema, frases: [{ texto, citas }] }`, donde `citas` son números (desde 1) de las
 *   páginas enviadas. `delTema` solo cuenta si la base no responde; ausente se trata como del tema.
 * @param paginas textos enviados, en el mismo orden.
 */
export function verificarPropuesta(propuesta: unknown, paginas: readonly string[]): Veredicto {
  if (!esObjeto(propuesta) || typeof propuesta.suficiente !== 'boolean') return RECHAZADA;
  if (!propuesta.suficiente) return { tipo: propuesta.delTema === false ? 'fuera-de-tema' : 'sin-informacion' };
  const { frases } = propuesta;
  if (!Array.isArray(frases) || frases.length === 0 || frases.length > MAX_FRASES) return RECHAZADA;

  const usadas: number[] = [];
  const aceptadas: Array<{ texto: string; citas: number[] }> = [];
  for (const frase of frases as unknown[]) {
    if (!esObjeto(frase) || typeof frase.texto !== 'string' || !Array.isArray(frase.citas)) return RECHAZADA;
    const texto = frase.texto.trim();
    const citas = [...new Set(frase.citas as unknown[])];
    const validas = citas.every((n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= paginas.length);
    if (texto.length === 0 || texto.length > MAX_FRASE || citas.length === 0 || !validas) return RECHAZADA;
    const numerosCita = citas as number[];
    if (!respaldada(texto, numerosCita.map((n) => paginas[n - 1]))) return RECHAZADA;
    for (const n of numerosCita) if (!usadas.includes(n)) usadas.push(n);
    aceptadas.push({ texto, citas: numerosCita });
  }
  // La dosificación puede repartirse entre frases: se revisa también el conjunto.
  if (usadas.length > MAX_CITAS || contieneContenidoSanitarioRestringido(aceptadas.map((f) => f.texto).join(' '))) return RECHAZADA;

  return {
    tipo: 'aceptada',
    paginas: usadas.map((n) => n - 1),
    frases: aceptadas.map((f) => ({ texto: f.texto, citas: f.citas.map((n) => usadas.indexOf(n) + 1) })),
  };
}
