/**
 * Documentos propios del asistente (s2e, spec `documentos-de-la-jass`): misma batería sobre la
 * memoria y PostgreSQL.
 */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import type { ProveedorLLM, SolicitudRedaccion } from '../../aplicacion/asistente.js';
import { MAX_DOCUMENTOS_JASS } from '../../dominio/asistente/documentos.js';
import type { ContextoAcceso } from '../../dominio/acceso.js';
import { ErrorAccesoDenegado, ErrorCargaExcesiva, ErrorConflicto, ErrorDatoInvalido, ErrorTipoNoAdmitido } from '../../dominio/errores.js';
import { crearEntorno, sembrarEscenario, type Entorno, type Escenario, comoSistema } from '../entorno-acceso.js';
import { pdfDePrueba } from '../pdf-prueba.js';
import type { FabricaUnidadDeTrabajoAcceso } from './casos-acceso.js';

const REGLAMENTO = [
  'La cuota familiar mensual es de quince soles y se paga en el local comunal.',
  'La presidenta se identifica con DNI 70123456 y atiende los lunes.',
  'Las faenas de limpieza del canal se realizan el primer sábado de cada trimestre.',
].join('\f');
const PREGUNTA = '¿Cuándo se realizan las faenas de limpieza del canal?';

const falla = (clase: new (...a: never[]) => Error, codigo?: string) => (e: unknown) => {
  assert.ok(e instanceof clase, `se esperaba ${clase.name}, llegó ${String(e)}`);
  if (codigo) assert.equal((e as unknown as { codigo: string }).codigo, codigo);
  return true;
};

export function suiteDocumentos(fabrica: FabricaUnidadDeTrabajoAcceso): void {
  describe('documentos del asistente', () => {
    let e: Entorno;
    let esc: Escenario;
    const enviadas: SolicitudRedaccion[] = [];
    /** Responde con la frase de la página enviada que habla de faenas, o declara que no sabe. */
    const proveedor: ProveedorLLM = {
      redactar: async (s) => {
        enviadas.push(s);
        const i = s.paginas.findIndex((p) => p.includes('faenas'));
        const propuesta = i >= 0 && s.pregunta.includes('faenas')
          ? { suficiente: true, delTema: true, frases: [{ texto: s.paginas[i], citas: [i + 1] }] }
          : { suficiente: false, delTema: true, frases: [] };
        return { disponible: true, modelo: 'falso', propuesta };
      },
    };

    before(async () => {
      e = crearEntorno(fabrica(), { proveedor });
      esc = await sembrarEscenario(e);
    });

    const subir = (actor: ContextoAcceso, cambios: Partial<{ titulo: unknown; confirmacion: unknown; contenido: unknown; tipo: string }> = {}) =>
      e.casos.subirDocumento.ejecutar(actor, { titulo: 'Reglamento interno', confirmacion: 'publico', contenido: Buffer.from(REGLAMENTO), tipo: 'text/plain; charset=utf-8', ...cambios });
    const lista = (actor: ContextoAcceso) => e.casos.documentosAsistente.ejecutar(actor);
    async function vaciar(actor: ContextoAcceso) {
      const l = await lista(actor);
      if (l.corpus === 'cargado') for (const d of l.documentos) await e.casos.eliminarDocumento.ejecutar(actor, d.id);
    }
    after(async () => {
      if (esc) {
        await vaciar(esc.consejoA.actor);
        await vaciar(esc.consejoB.actor);
      }
    });

    test('solo el Consejo carga y elimina; el resto del personal ve la lista', async () => {
      assert.equal((await lista(esc.consejoA.actor)).puedeGestionar, true);
      for (const actor of [esc.tesoreroA.actor, esc.operadorA.actor]) {
        assert.equal((await lista(actor)).puedeGestionar, false);
        await assert.rejects(subir(actor), ErrorAccesoDenegado);
      }
      await assert.rejects(subir(esc.asociadoA1.cuenta.actor), ErrorAccesoDenegado);
      await assert.rejects(lista(esc.asociadoA1.cuenta.actor), ErrorAccesoDenegado);
      assert.equal((await lista(esc.consejoA.actor)).corpus, 'ejemplo');
    });

    test('lo inválido se rechaza sin guardar nada', async () => {
      const actor = esc.consejoA.actor;
      for (const confirmacion of [undefined, '', 'si', true]) await assert.rejects(subir(actor, { confirmacion }), falla(ErrorDatoInvalido, 'confirmacion-requerida'));
      await assert.rejects(subir(actor, { titulo: '  ' }), falla(ErrorDatoInvalido, 'titulo-invalido'));
      await assert.rejects(subir(actor, { tipo: 'image/png' }), falla(ErrorTipoNoAdmitido));
      await assert.rejects(subir(actor, { tipo: 'application/pdf' }), falla(ErrorTipoNoAdmitido));
      await assert.rejects(subir(actor, { contenido: pdfDePrueba(['x']) }), falla(ErrorTipoNoAdmitido));
      await assert.rejects(subir(actor, { contenido: { a: 1 } }), falla(ErrorTipoNoAdmitido));
      await assert.rejects(subir(actor, { contenido: Buffer.alloc(0) }), falla(ErrorTipoNoAdmitido));
      await assert.rejects(subir(actor, { contenido: Buffer.alloc(5 * 1024 * 1024 + 1, 'a') }), falla(ErrorCargaExcesiva));
      await assert.rejects(subir(actor, { contenido: pdfDePrueba(['', '']), tipo: 'application/pdf' }), falla(ErrorDatoInvalido, 'documento-sin-texto'));
      await assert.rejects(subir(actor, { contenido: Buffer.from('Agregue 5 gramos de cloro al reservorio.') }), falla(ErrorDatoInvalido, 'documento-sin-contenido-utilizable'));
      await assert.rejects(subir(actor, { contenido: Buffer.from('texto '.repeat(40_000)) }), (x: unknown) => x instanceof ErrorConflicto || x instanceof ErrorDatoInvalido);
      assert.equal((await lista(actor)).corpus, 'ejemplo');
    });

    test('una carga válida queda en su JASS, informa las páginas excluidas y se audita sin contenido', async () => {
      const r = await subir(esc.consejoA.actor);
      assert.deepEqual({ estado: r.estado, paginas: r.paginas, paginasExcluidas: r.paginasExcluidas }, { estado: 'cargado', paginas: 3, paginasExcluidas: 1 });
      const l = await lista(esc.operadorA.actor);
      assert.equal(l.corpus, 'cargado');
      assert.equal(l.redaccionActiva, true);
      assert.deepEqual(l.documentos, [r]);
      assert.equal((await lista(esc.consejoB.actor)).corpus, 'ejemplo');
      const eventos = await comoSistema(e.dependencias.unidadDeTrabajo).ejecutar((x) => x.auditoria.listarPorJass(esc.jassA));
      const subido = eventos.filter((x) => x.accion === 'asistente.documento.subido');
      assert.equal(subido.at(-1)?.recursoId, r.id);
      assert.deepEqual(Object.keys(subido.at(-1)!.detalle).sort(), ['caracteres', 'formato', 'paginas', 'utiles']);
      assert.ok(!JSON.stringify(eventos).includes('Reglamento interno') && !JSON.stringify(eventos).includes('quince soles'));
    });

    test('el mismo archivo no se repite en la JASS, pero otra JASS puede cargarlo', async () => {
      await assert.rejects(subir(esc.consejoA.actor, { titulo: 'Otro título' }), falla(ErrorConflicto, 'documento-duplicado'));
      await subir(esc.consejoB.actor);
      await vaciar(esc.consejoB.actor);
    });

    test('el asistente responde solo con los documentos de la JASS y solo envía sus páginas utilizables', async () => {
      enviadas.length = 0;
      const r = await e.casos.asistente.ejecutar(esc.operadorA.actor, PREGUNTA);
      assert.equal(r.estado, 'respondida');
      assert.equal(r.corpus, 'cargado');
      assert.equal(r.redaccion, 'generada');
      assert.match(r.mensaje, /cargados por su JASS/);
      assert.ok(!r.mensaje.includes('EJEMPLO'));
      assert.deepEqual(r.citas.map((c) => [c.documento, c.pagina]), [['Reglamento interno', 3]]);
      assert.equal(enviadas.length, 1);
      assert.equal(enviadas[0].paginas.length, 2);
      assert.ok(!JSON.stringify(enviadas[0]).includes('70123456'));
      assert.ok(!JSON.stringify(enviadas[0]).includes('comparador'), 'no se mezcla con el corpus de ejemplo');
    });

    test('si los documentos no lo dicen, lo declara; el corpus de ejemplo no rellena el hueco', async () => {
      const r = await e.casos.asistente.ejecutar(esc.operadorA.actor, '¿Cómo se hace la lectura con el comparador DPD?');
      assert.equal(r.estado, 'sin-evidencia');
      assert.deepEqual(r.citas, []);
      assert.match(r.mensaje, /no tienen información/);
      assert.ok(!r.mensaje.includes('EJEMPLO'));
    });

    test('otra JASS no recibe ni envía los documentos ajenos', async () => {
      enviadas.length = 0;
      const r = await e.casos.asistente.ejecutar(esc.operadorB.actor, PREGUNTA);
      assert.equal(r.corpus, 'ejemplo');
      assert.ok(!JSON.stringify(enviadas).includes('faenas de limpieza del canal se'));
      assert.ok(!r.citas.some((c) => c.documento === 'Reglamento interno'));
    });

    test('sin proveedor, la búsqueda local usa los documentos propios', async () => {
      const sin = crearEntorno(e.dependencias.unidadDeTrabajo);
      const r = await sin.casos.asistente.ejecutar(esc.operadorA.actor, PREGUNTA);
      assert.equal(r.estado, 'respondida');
      assert.equal(r.corpus, 'cargado');
      assert.equal(r.redaccion, undefined);
      assert.equal(r.citas[0].documento, 'Reglamento interno');
    });

    test('eliminar: otra JASS, un identificador mal formado y otros roles se deniegan; el último devuelve el ejemplo', async () => {
      const [{ id }] = (await lista(esc.consejoA.actor)).documentos;
      await assert.rejects(e.casos.eliminarDocumento.ejecutar(esc.consejoB.actor, id), ErrorAccesoDenegado);
      await assert.rejects(e.casos.eliminarDocumento.ejecutar(esc.consejoA.actor, 'no-es-uuid'), ErrorAccesoDenegado);
      for (const actor of [esc.tesoreroA.actor, esc.operadorA.actor]) await assert.rejects(e.casos.eliminarDocumento.ejecutar(actor, id), ErrorAccesoDenegado);
      assert.equal((await lista(esc.consejoA.actor)).documentos.length, 1);
      await e.casos.eliminarDocumento.ejecutar(esc.consejoA.actor, id);
      assert.equal((await lista(esc.consejoA.actor)).corpus, 'ejemplo');
      const eventos = await comoSistema(e.dependencias.unidadDeTrabajo).ejecutar((x) => x.auditoria.listarPorJass(esc.jassA));
      assert.ok(eventos.some((x) => x.accion === 'asistente.documento.eliminado' && x.recursoId === id));
    });

    test('un PDF válido se carga y responde con su número de página', async () => {
      const r = await subir(esc.consejoA.actor, { contenido: pdfDePrueba(['Portada', '', 'Las faenas de limpieza del canal son el primer sábado.']), tipo: 'application/pdf' });
      assert.equal(r.paginas, 2);
      const respuesta = await e.casos.asistente.ejecutar(esc.operadorA.actor, PREGUNTA);
      assert.deepEqual(respuesta.citas.map((c) => c.pagina), [3]);
      await vaciar(esc.consejoA.actor);
    });

    test('topes: dos cargas a la vez no pasan el de caracteres', async () => {
      const grande = (letra: string) => Buffer.from(`Documento ${letra}. ${`la cuota ${letra} se paga cada mes. `.repeat(4_300)}`);
      const resultados = await Promise.allSettled([
        subir(esc.consejoA.actor, { titulo: 'A', contenido: grande('a') }),
        subir(esc.consejoA.actor, { titulo: 'B', contenido: grande('b') }),
      ]);
      assert.deepEqual(resultados.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
      const rechazo = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      falla(ErrorConflicto, 'biblioteca-llena')(rechazo.reason);
      await vaciar(esc.consejoA.actor);
    });

    test('topes: como máximo 20 documentos', async () => {
      for (let i = 0; i < MAX_DOCUMENTOS_JASS; i += 1) await subir(esc.consejoB.actor, { titulo: `Acta ${i}`, contenido: Buffer.from(`Acta ${i} de la asamblea.`) });
      await assert.rejects(subir(esc.consejoB.actor, { contenido: Buffer.from('Una más.') }), falla(ErrorConflicto, 'biblioteca-llena'));
      assert.equal((await lista(esc.consejoB.actor)).documentos.length, MAX_DOCUMENTOS_JASS);
      await vaciar(esc.consejoB.actor);
    });
  });
}
