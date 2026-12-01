/**
 * Privacidad de lo que sale hacia el proveedor del modelo (s2d, design.md D6): la pregunta viaja
 * completa salvo los datos identificables y los nombres probables. Es una defensa por patrones:
 * un nombre escrito en minúsculas, o solo al abrir la pregunta, puede pasar.
 */
import { normalizar } from './guarda.js';
import { PALABRAS_VACIAS } from './recuperacion.js';

export const MARCA_DATO = '[dato]';
export const MARCA_NOMBRE = '[nombre]';

/** Correos; 7 o más dígitos, aunque estén separados; claves generadas (tres o más palabras con guiones). */
const PATRONES_DATO: readonly RegExp[] = [
  /\S+@\S+/gu,
  /\p{Nd}(?:[\s\p{Pd}()./_,·+]*\p{Nd}){6,}/gu,
  /\p{L}+(?:\p{Pd}\p{L}+){2,}/gu,
];

/** Palabras que no se toman por nombres aunque lleven mayúscula, además de las de la base. */
const PALABRAS_DE_FUNCION = new Set(
  ('a al de del el la lo en y e o u ni se su mi me te le yo tu si no ya es he ha va muy mas menos son sus mis nos les un porque pero ' +
    'cual cuales cuanto cuanta cuantos cuantas quienes hola gracias buenos buenas dias tardes noches puedo debo hago hace senor senora jass sijass dni')
    .split(' '),
);

/** Quita variantes de escritura y caracteres invisibles que ocultarían un dato a los patrones. */
const limpiar = (texto: string): string => texto.normalize('NFKC').replace(/\p{Cf}/gu, '');

/**
 * En un documento que la JASS declara público (s2e, design.md D7): correos, DNI (8 dígitos
 * seguidos, o más separados tras la sigla) y celulares. Las normas y las fechas («007-2021») se
 * admiten, a diferencia de la regla estricta de arriba, que descartaría casi cualquier norma.
 */
const PATRONES_PERSONALES_EN_DOCUMENTO: readonly RegExp[] = [
  /\S+@\S+/u,
  /(?<!\p{Nd})\p{Nd}{8}(?!\p{Nd})/u,
  /(?<!\p{Nd})9\p{Nd}{2}[\s.-]?\p{Nd}{3}[\s.-]?\p{Nd}{3}(?!\p{Nd})/u,
  /\bD\.?N\.?I\.?\b\D{0,12}\p{Nd}(?:[\s.-]?\p{Nd}){6,}/iu,
];

export function contieneDatoPersonalEnDocumento(texto: string): boolean {
  const t = limpiar(texto);
  return PATRONES_PERSONALES_EN_DOCUMENTO.some((patron) => patron.test(t));
}

export function contieneDatoIdentificable(texto: string): boolean {
  const t = limpiar(texto);
  return PATRONES_DATO.some((patron) => t.search(patron) !== -1);
}

/** `true` si la palabra que empieza en `inicio` abre una oración. Un punto tras una abreviatura corta no cuenta. */
function abreOracion(texto: string, inicio: number): boolean {
  const previo = texto.slice(0, inicio);
  // También abre oración lo que empieza una línea o una viñeta («- Coordina…»).
  if (/(?:(?:^|\n|[.!?:])[ \t]*(?:[-•*]|\d{1,2}[.)])|\n)[ \t"'«“¿¡(]*$/u.test(previo)) return true;
  const antes = previo.replace(/[\s"'«»“”([]+$/u, '');
  return antes === '' || /[!?¿¡…]$/u.test(antes) || /\p{L}{4,}\.$/u.test(antes);
}

/**
 * La pregunta con los datos identificables y los nombres probables sustituidos por una marca.
 * Un nombre probable es una palabra con mayúscula que no está en la base ni es de función, si no
 * abre la oración o si la abre seguida de otra igual. Con la pregunta mayormente en mayúsculas,
 * toda palabra desconocida se oculta.
 */
export function ocultarDatos(pregunta: string, vocabulario: ReadonlySet<string>): string {
  let texto = limpiar(pregunta);
  for (const patron of PATRONES_DATO) texto = texto.replace(patron, MARCA_DATO);

  const palabras = [...texto.matchAll(/\[(?:dato|nombre)\]|[\p{L}\p{M}]+/gu)]
    .filter((m) => !m[0].startsWith('['))
    .map((m) => {
      const n = normalizar(m[0]);
      const conocida = vocabulario.has(n) || PALABRAS_VACIAS.has(n) || PALABRAS_DE_FUNCION.has(n);
      return { texto: m[0], inicio: m.index, fin: m.index + m[0].length, conocida, mayuscula: /^[\p{Lu}\p{Lt}]/u.test(m[0]) };
    });
  const letras = palabras.map((p) => p.texto).join('');
  const gritada = (letras.match(/\p{Lu}/gu)?.length ?? 0) * 2 > letras.length;

  const ocultas = palabras.filter((p, i) => {
    if (p.conocida) return false;
    if (gritada) return true;
    if (!p.mayuscula) return false;
    if (!abreOracion(texto, p.inicio)) return true;
    const siguiente = palabras[i + 1];
    return siguiente !== undefined && siguiente.mayuscula && !siguiente.conocida && texto.slice(p.fin, siguiente.inicio).trim() === '';
  });

  // De atrás hacia adelante para que las posiciones anteriores sigan siendo válidas.
  for (const p of ocultas.reverse()) texto = texto.slice(0, p.inicio) + MARCA_NOMBRE + texto.slice(p.fin);
  return texto;
}
