/** Conversación con el asistente (s2f): misma batería sobre la memoria y PostgreSQL. */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import type { ProveedorLLM, ResultadoProveedor, SolicitudConversacion } from '../../aplicacion/asistente.js';
import { MENSAJES } from '../../dominio/asistente/conversacion.js';
import { ErrorAccesoDenegado, ErrorDatoInvalido } from '../../dominio/errores.js';
import type { UnidadDeTrabajoAcceso } from '../../dominio/puertos-acceso.js';
import { comoSistema, crearEntorno, sembrarEscenario, type Entorno, type Escenario } from '../entorno-acceso.js';
import type { FabricaUnidadDeTrabajoAcceso } from './casos-acceso.js';

const ACTA = 'La asamblea general se reúne el primer domingo de cada trimestre en el local comunal.';
const PREGUNTA = '¿Cuándo se reúne la asamblea general?';
const SIGUIENTE = '¿Dónde se reúne la asamblea?';

export function suiteConversacion(fabrica: FabricaUnidadDeTrabajoAcceso): void {
  describe('conversación con el asistente', () => {
    let base: UnidadDeTrabajoAcceso;
    let sin: Entorno;
    let esc: Escenario;
    before(async () => {
      base = fabrica();
      sin = crearEntorno(base);
      esc = await sembrarEscenario(sin);
      await sin.casos.subirDocumento.ejecutar(esc.consejoA.actor, { titulo: 'Estatuto', confirmacion: 'publico', contenido: Buffer.from(ACTA), tipo: 'text/plain' });
    });
    after(async () => {
      if (!esc) return;
      const lista = await sin.casos.documentosAsistente.ejecutar(esc.consejoA.actor);
      if (lista.corpus === 'cargado') for (const d of lista.documentos) await sin.casos.eliminarDocumento.ejecutar(esc.consejoA.actor, d.id);
    });

    /** Un entorno cuyo modelo devuelve lo que se le diga, anotando lo que recibe. */
    function con(propuesta: Record<string, unknown> | 'caido' | 'lanza') {
      const solicitudes: SolicitudConversacion[] = [];
      const proveedor: ProveedorLLM = {
        redactar: async () => ({ disponible: false }),
        conversar: async (s): Promise<ResultadoProveedor> => {
          solicitudes.push(s);
          if (propuesta === 'lanza') throw new Error('red');
          return propuesta === 'caido' ? { disponible: false } : { disponible: true, modelo: 'falso', propuesta };
        },
      };
      const e = crearEntorno(base, { proveedor });
      const decir = (mensaje: unknown, historial?: unknown, actor = esc.operadorA.actor) => e.casos.conversacion.ejecutar(actor, { mensaje, historial });
      return { decir, solicitudes };
    }
    const buena = {
      respuesta: 'Te conviene anotar la fecha:\n- La asamblea es el primer domingo de cada trimestre.\n- Avisa a las familias con anticipación.',
      paginas: [1],
      sugerencias: [SIGUIENTE],
    };

    test('el modelo razona y aconseja con libertad: su respuesta se muestra con las páginas que usó', async () => {
      const m = con(buena);
      const r = await m.decir(PREGUNTA);
      assert.deepEqual([r.tipo, r.mensaje, r.redaccion, r.modelo, r.corpus], ['respuesta', buena.respuesta, 'generada', 'falso', 'cargado']);
      assert.deepEqual(r.citas.map((c) => [c.documento, c.pagina, c.fragmento]), [['Estatuto', 1, ACTA]]);
      assert.deepEqual(r.sugerencias, [SIGUIENTE]);
      assert.equal(r.ofrecimiento, undefined);
      assert.equal(r.omitido, undefined);
      assert.match(r.aviso, /cargados por su JASS/);
    });

    test('un saludo lo contesta el modelo, sin citas', async () => {
      const m = con({ respuesta: '¡Hola! ¿Vemos la próxima asamblea?', paginas: [], sugerencias: [] });
      const r = await m.decir('Hola');
      assert.deepEqual([r.mensaje, r.citas.length], ['¡Hola! ¿Vemos la próxima asamblea?', 0]);
      assert.equal(m.solicitudes.length, 1);
    });

    test('lo que el modelo diga sobre dosis se retira y se avisa; las páginas inexistentes se ignoran', async () => {
      const r = await con({ respuesta: 'Limpia la maleza. Agrega 3 cucharadas de cloro.', paginas: [1, 8], sugerencias: ['¿Cuánto cloro echo?'] }).decir(PREGUNTA);
      assert.deepEqual([r.mensaje, r.omitido, r.sugerencias], ['Limpia la maleza.', MENSAJES.omitido, []]);
      assert.equal(r.citas.length, 1);
      const todo = await con({ respuesta: 'Para 50 ppm multiplica el volumen.', paginas: [1], sugerencias: [] }).decir(PREGUNTA);
      assert.deepEqual([todo.tipo, todo.mensaje, todo.citas.length], ['fuera-de-alcance', MENSAJES.dosis, 0]);
    });

    test('un pedido de dosis se rechaza con amabilidad sin llamar al modelo', async () => {
      const m = con(buena);
      const r = await m.decir('¿Cuánto hipoclorito agrego al reservorio?');
      assert.deepEqual([r.tipo, r.mensaje], ['fuera-de-alcance', MENSAJES.dosis]);
      assert.ok(!/\d/.test(r.mensaje));
      assert.equal(m.solicitudes.length, 0);
    });

    test('el modelo recibe los turnos anteriores y las páginas de la JASS, con los datos ocultos', async () => {
      const m = con(buena);
      await m.decir('¿Y dónde, según Rosa Quispe DNI 70123456?', [{ de: 'persona', texto: 'Mi DNI es 70123456' }, { de: 'asistente', texto: 'La asamblea general se reúne.' }]);
      const [s] = m.solicitudes;
      assert.equal(s.historial.length, 2);
      assert.equal(s.historial[1].de, 'asistente');
      assert.deepEqual(s.paginas, [ACTA]);
      assert.ok(!JSON.stringify(s).includes('70123456') && !JSON.stringify(s).includes('Quispe'), JSON.stringify(s));
    });

    test('con el modelo caído o con una respuesta ilegible, responde la búsqueda local', async () => {
      for (const fallo of ['caido', 'lanza', { raro: 1 }] as const) {
        const r = await con(fallo).decir(PREGUNTA);
        assert.deepEqual([r.tipo, r.redaccion, r.citas.length], ['respuesta', 'no-disponible', 1]);
      }
    });

    test('sin modelo conversa igual: saluda, agradece, busca y reconoce que no sabe', async () => {
      const decir = (mensaje: string) => sin.casos.conversacion.ejecutar(esc.tesoreroA.actor, { mensaje });
      const saludo = await decir('Hola');
      assert.deepEqual([saludo.tipo, saludo.mensaje], ['saludo', MENSAJES.saludo]);
      assert.match(saludo.ofrecimiento ?? '', /Estatuto/);
      assert.equal((await decir('muchas gracias')).mensaje, MENSAJES.gracias);
      const hallado = await decir(PREGUNTA);
      assert.deepEqual([hallado.tipo, hallado.mensaje, hallado.redaccion], ['respuesta', MENSAJES.fragmentos, undefined]);
      assert.equal((await decir('¿Cuál es la capital de Francia?')).tipo, 'sin-informacion');
    });

    test('otra JASS conversa sobre su propia base', async () => {
      const m = con(buena);
      const r = await m.decir(PREGUNTA, undefined, esc.operadorB.actor);
      assert.equal(r.corpus, 'ejemplo');
      assert.ok(!JSON.stringify(m.solicitudes).includes(ACTA));
    });

    test('el asociado no conversa y lo inválido se rechaza sin llamar al modelo', async () => {
      const m = con(buena);
      await assert.rejects(m.decir('Hola', undefined, esc.asociadoA1.cuenta.actor), ErrorAccesoDenegado);
      await assert.rejects(m.decir(''), ErrorDatoInvalido);
      await assert.rejects(m.decir('Hola', 'x'), ErrorDatoInvalido);
      assert.equal(m.solicitudes.length, 0);
    });

    test('la auditoría guarda el tipo y los conteos, nunca lo conversado', async () => {
      await con(buena).decir(`${PREGUNTA} zzsecreto`);
      const eventos = await comoSistema(base).ejecutar((x) => x.auditoria.listarPorJass(esc.jassA));
      const turnos = eventos.filter((x) => x.accion === 'asistente.conversacion');
      assert.ok(turnos.length >= 1);
      assert.ok(turnos.every((x) => Object.keys(x.detalle).every((k) => ['tipo', 'citas', 'corpus', 'redaccion'].includes(k))));
      const todo = JSON.stringify(eventos);
      for (const f of ['zzsecreto', 'primer domingo', 'anotar la fecha']) assert.ok(!todo.includes(f), f);
    });
  });
}
