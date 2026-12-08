/**
 * Supervisor de varios procesos de la API en una máquina (s3d-api-multiproceso, design.md D1–D2).
 * Node ejecuta el código de un proceso en un solo hilo: con `cluster`, cada CPU atiende su parte
 * del mismo puerto. El principal no conecta a la base ni a Redis; solo arranca, reemplaza y apaga.
 */

/** Lo que el supervisor usa de un proceso de trabajo (`cluster.Worker` lo cumple). */
export interface ProcesoDeTrabajo {
  readonly id: number;
  readonly process: { kill(senal?: NodeJS.Signals): boolean };
}

/** Lo que el supervisor usa de `node:cluster`. */
export interface Agrupador {
  fork(): ProcesoDeTrabajo;
  on(evento: 'listening', oyente: (proceso: ProcesoDeTrabajo) => void): unknown;
  on(evento: 'exit', oyente: (proceso: ProcesoDeTrabajo, codigo: number | null, senal: string | null) => void): unknown;
}

export interface OpcionesSupervisor {
  readonly registrar: (mensaje: string) => void;
  readonly salir: (codigo: number) => void;
  readonly senales: { on(senal: 'SIGTERM' | 'SIGINT', oyente: () => void): unknown };
  readonly ahora?: () => number;
}

/** Más reemplazos que estos en la ventana indican un fallo persistente: se detiene la API. */
export const MAX_REEMPLAZOS = 5;
export const VENTANA_REEMPLAZOS_MS = 60_000;

export function supervisar(agrupador: Agrupador, cantidad: number, opciones: OpcionesSupervisor): { apagar: (codigo?: number) => void } {
  const ahora = opciones.ahora ?? Date.now;
  const vivos = new Map<number, ProcesoDeTrabajo>();
  const escuchando = new Set<number>();
  const reemplazos: number[] = [];
  let apagando = false;
  let codigoSalida = 0;

  const arrancar = (): void => {
    const proceso = agrupador.fork();
    vivos.set(proceso.id, proceso);
  };

  function apagar(codigo = 0): void {
    if (codigo !== 0) codigoSalida = codigo;
    if (apagando) return;
    apagando = true;
    if (vivos.size === 0) {
      opciones.salir(codigoSalida);
      return;
    }
    for (const proceso of vivos.values()) proceso.process.kill('SIGTERM');
  }

  agrupador.on('listening', (proceso) => {
    escuchando.add(proceso.id);
  });

  agrupador.on('exit', (proceso, codigo, senal) => {
    vivos.delete(proceso.id);
    const habiaEscuchado = escuchando.delete(proceso.id);
    if (apagando) {
      if (vivos.size === 0) opciones.salir(codigoSalida);
      return;
    }
    const causa = codigo !== null ? `código ${codigo}` : `señal ${senal ?? 'desconocida'}`;
    if (!habiaEscuchado) {
      opciones.registrar(`Un proceso de la API terminó antes de escuchar (${causa}): se detiene la API.`);
      apagar(1);
      return;
    }
    const momento = ahora();
    reemplazos.push(momento);
    while (reemplazos.length > 0 && reemplazos[0] <= momento - VENTANA_REEMPLAZOS_MS) reemplazos.shift();
    if (reemplazos.length > MAX_REEMPLAZOS) {
      opciones.registrar(`Los procesos de la API caen una y otra vez (${causa}): se detiene la API.`);
      apagar(1);
      return;
    }
    opciones.registrar(`Un proceso de la API terminó (${causa}): se arranca otro.`);
    arrancar();
  });

  opciones.senales.on('SIGTERM', () => apagar());
  opciones.senales.on('SIGINT', () => apagar());
  for (let i = 0; i < cantidad; i += 1) arrancar();
  return { apagar };
}
