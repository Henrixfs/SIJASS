/**
 * Reutilización de un resultado calculado desde la base (s2c-cache-padron D5–D7, s3c-cache-portal D4).
 * Quien la usa pone la clave (con la marca de versión que PostgreSQL cambia con cada escritura), el
 * vencimiento y la validación de la forma guardada. Nunca se borra nada: una entrada vieja deja de
 * pedirse y vence sola. La caché nunca hace fallar ni altera una respuesta.
 */
import type { CacheTexto } from '../../dominio/puertos-cache.js';

export class ReutilizacionEnCache<T> {
  /** Cálculos en marcha por clave: las solicitudes simultáneas comparten el mismo. */
  private readonly enCurso = new Map<string, Promise<T>>();

  constructor(
    private readonly cache: CacheTexto,
    private readonly segundos: number,
    private readonly valido: (valor: unknown) => valor is T,
  ) {}

  obtener(clave: string, calcular: () => Promise<T>): Promise<T> {
    const pendiente = this.enCurso.get(clave);
    if (pendiente) return pendiente;
    const nuevo = this.leerOCalcular(clave, calcular).finally(() => this.enCurso.delete(clave));
    this.enCurso.set(clave, nuevo);
    return nuevo;
  }

  /** `undefined` si no hay nada guardado o lo guardado no se puede interpretar. */
  private interpretar(texto: string | undefined): T | undefined {
    if (texto === undefined) return undefined;
    try {
      const valor: unknown = JSON.parse(texto);
      return this.valido(valor) ? valor : undefined;
    } catch {
      return undefined;
    }
  }

  private async leerOCalcular(clave: string, calcular: () => Promise<T>): Promise<T> {
    // El puerto no debe lanzar; aun así, un fallo de la caché nunca puede hacer fallar la solicitud.
    const guardado = this.interpretar(await this.cache.leer(clave).catch(() => undefined));
    if (guardado !== undefined) return guardado;
    const valor = await calcular();
    await this.cache.guardar(clave, JSON.stringify(valor), this.segundos).catch(() => undefined);
    return valor;
  }
}
