/** Supervisor de procesos de la API (s3d-api-multiproceso, design.md D2), con un `cluster` simulado. */
import { describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { MAX_REEMPLAZOS, supervisar, type Agrupador, type ProcesoDeTrabajo } from '../../api/procesos.js';

function simular() {
  const eventos = new EventEmitter();
  const senales = new EventEmitter();
  const procesos: (ProcesoDeTrabajo & { senales: string[] })[] = [];
  const registro: string[] = [];
  const salidas: number[] = [];
  let reloj = 0;
  const agrupador: Agrupador = {
    fork() {
      const proceso = { id: procesos.length + 1, senales: [] as string[], process: { kill: (s?: NodeJS.Signals) => (proceso.senales.push(s ?? 'SIGTERM'), true) } };
      procesos.push(proceso);
      return proceso;
    },
    on: (evento: string, oyente: (...args: unknown[]) => void) => eventos.on(evento, oyente),
  } as Agrupador;
  const escucha = (id: number) => eventos.emit('listening', procesos[id - 1]);
  const termina = (id: number, codigo: number | null = 1, senal: string | null = null) => eventos.emit('exit', procesos[id - 1], codigo, senal);
  const iniciar = (cantidad: number) =>
    supervisar(agrupador, cantidad, { registrar: (m) => registro.push(m), salir: (c) => salidas.push(c), senales, ahora: () => reloj });
  return { procesos, registro, salidas, senales, escucha, termina, iniciar, avanzar: (ms: number) => (reloj += ms) };
}

describe('supervisor de procesos de la API', () => {
  test('arranca tantos procesos como se piden', () => {
    const s = simular();
    s.iniciar(2);
    assert.equal(s.procesos.length, 2);
    assert.deepEqual(s.salidas, []);
  });

  test('un proceso que cae después de escuchar se reemplaza', () => {
    const s = simular();
    s.iniciar(2);
    s.escucha(1);
    s.escucha(2);
    s.termina(1, 1);
    assert.equal(s.procesos.length, 3);
    assert.match(s.registro[0], /se arranca otro/);
    assert.deepEqual(s.salidas, []);
  });

  test('si uno no logra escuchar, se detiene a los demás y se sale con 1', () => {
    const s = simular();
    s.iniciar(2);
    s.escucha(2);
    s.termina(1, 1);
    assert.deepEqual(s.procesos[1].senales, ['SIGTERM']);
    assert.equal(s.procesos.length, 2, 'no se reemplaza');
    assert.deepEqual(s.salidas, []);
    s.termina(2, 0);
    assert.deepEqual(s.salidas, [1]);
    assert.match(s.registro[0], /antes de escuchar/);
  });

  test('SIGTERM se reenvía a cada proceso y se sale con 0 cuando terminan todos', () => {
    const s = simular();
    s.iniciar(2);
    s.escucha(1);
    s.escucha(2);
    s.senales.emit('SIGTERM');
    s.senales.emit('SIGINT'); // un segundo aviso no repite el reenvío
    assert.deepEqual(s.procesos.map((p) => p.senales), [['SIGTERM'], ['SIGTERM']]);
    s.termina(1, 0);
    assert.deepEqual(s.salidas, []);
    s.termina(2, null, 'SIGTERM');
    assert.deepEqual(s.salidas, [0]);
    assert.equal(s.procesos.length, 2, 'durante el apagado no se reemplaza');
  });

  test('caídas repetidas en un minuto detienen la API; espaciadas, no', () => {
    const s = simular();
    s.iniciar(1);
    for (let i = 1; i <= MAX_REEMPLAZOS; i += 1) {
      s.escucha(i);
      s.termina(i, 1);
      s.avanzar(61_000);
    }
    assert.deepEqual(s.salidas, [], 'espaciadas se reemplazan');
    const n = s.procesos.length;
    for (let i = n; i <= n + MAX_REEMPLAZOS; i += 1) {
      s.escucha(i);
      s.termina(i, 1);
    }
    assert.match(s.registro.at(-1)!, /una y otra vez/);
    assert.deepEqual(s.salidas, [1], 'sin procesos vivos sale enseguida');
  });

  test('una caída por señal se informa con la señal', () => {
    const s = simular();
    s.iniciar(1);
    s.escucha(1);
    s.termina(1, null, 'SIGKILL');
    assert.match(s.registro[0], /señal SIGKILL/);
  });
});
