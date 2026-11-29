/**
 * `CacheTexto` sobre Redis (s2c-cache-padron, design.md D8–D9). La caché es opcional: sin conexión
 * se responde de inmediato, cada orden tiene un límite de tiempo y ningún fallo se propaga. Nunca se
 * registran la dirección (lleva la clave de acceso), las claves ni el contenido.
 */
import { createClient } from 'redis';
import type { CacheTexto } from '../dominio/puertos-cache.js';

/** Lo único que el adaptador necesita del cliente de Redis. */
export interface ClienteCache {
  readonly disponible: boolean;
  leer(clave: string): Promise<string | null>;
  guardar(clave: string, valor: string, segundos: number): Promise<unknown>;
  cerrar(): void;
}

const LIMITE_MS = 250;

async function conLimite<T>(orden: Promise<T>, ms: number): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      orden,
      new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(() => rechazar(new Error('tiempo agotado')), ms);
      }),
    ]);
  } finally {
    clearTimeout(temporizador);
  }
}

export class CacheRedis implements CacheTexto {
  constructor(
    private readonly cliente: ClienteCache,
    private readonly limiteMs: number = LIMITE_MS,
  ) {}

  get disponible(): boolean {
    return this.cliente.disponible;
  }

  async leer(clave: string): Promise<string | undefined> {
    if (!this.cliente.disponible) return undefined;
    try {
      return (await conLimite(this.cliente.leer(clave), this.limiteMs)) ?? undefined;
    } catch {
      return undefined;
    }
  }

  async guardar(clave: string, valor: string, segundos: number): Promise<void> {
    if (!this.cliente.disponible) return;
    try {
      await conLimite(this.cliente.guardar(clave, valor, segundos), this.limiteMs);
    } catch {
      // Sin caché el listado se vuelve a calcular: no hay nada que deshacer.
    }
  }

  cerrar(): void {
    this.cliente.cerrar();
  }
}

/**
 * Cliente real. La conexión se intenta en segundo plano y se reintenta siempre: la API arranca y
 * responde aunque Redis esté caído. Solo se registra cada cambio de estado.
 */
export function conectarCacheRedis(url: string, registrar: (mensaje: string) => void = (m) => console.warn(m)): CacheRedis {
  const cliente = createClient({
    url,
    // Sin conexión, las órdenes fallan al instante en lugar de acumularse.
    disableOfflineQueue: true,
    commandsQueueMaxLength: 1000,
    // Conectar no retrasa ninguna solicitud; un plazo corto vence mientras la API aún está arrancando.
    socket: { connectTimeout: 5000, reconnectStrategy: (intentos: number) => Math.min(100 * (intentos + 1), 5000) },
  });
  let avisado = false;
  cliente.on('error', (error: unknown) => {
    if (avisado) return;
    avisado = true;
    // Solo el código o la clase del error: el mensaje puede incluir la dirección.
    const codigo = (error as { code?: unknown }).code;
    const tipo = typeof codigo === 'string' ? codigo : error instanceof Error ? error.constructor.name : 'error';
    registrar(`caché no disponible (${tipo}): el listado se calcula desde la base`);
  });
  cliente.on('ready', () => {
    if (avisado) registrar('caché disponible de nuevo');
    avisado = false;
  });
  // La promesa solo se resuelve al conectar; los fallos llegan por el evento `error`.
  cliente.connect().catch(() => undefined);
  return new CacheRedis({
    get disponible() {
      return cliente.isReady;
    },
    async leer(clave) {
      const valor = await cliente.get(clave);
      return typeof valor === 'string' ? valor : null;
    },
    guardar: (clave, valor, segundos) => cliente.set(clave, valor, { expiration: { type: 'EX', value: segundos } }),
    cerrar() {
      if (cliente.isOpen) cliente.destroy();
    },
  });
}
