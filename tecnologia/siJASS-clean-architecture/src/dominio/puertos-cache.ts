/**
 * Caché de textos con vencimiento (s2c-cache-padron). Es opcional y nunca es la fuente de verdad:
 * ninguna operación debe lanzar; si la caché no responde, `leer` devuelve `undefined`.
 */
export interface CacheTexto {
  leer(clave: string): Promise<string | undefined>;
  guardar(clave: string, valor: string, segundos: number): Promise<void>;
}
