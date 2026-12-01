/** Documentos del asistente por HTTP sobre PostgreSQL (spec `documentos-de-la-jass`, migración `0008`). */
import { after, before, describe, test } from '../marco.js';
import { strict as assert } from 'node:assert';
import { aplicarContextoDeFilas } from '../../infraestructura/postgres/contexto-filas.js';
import { pdfDePrueba } from '../pdf-prueba.js';
import { crearPool } from './entorno.js';
import { crearMundo, type Mundo } from './entorno-api.js';

const RUTA = '/v1/asistente/documentos';
const CONSULTA = '?titulo=Estatuto%20de%20la%20JASS&confirmacion=publico';

describe('documentos del asistente (HTTP)', () => {
  const pool = crearPool();
  let m: Mundo;
  before(async () => {
    m = await crearMundo(pool);
  });
  after(async () => {
    await m.api.cerrar();
    await pool.end();
  });

  async function enviar(token: string | undefined, cuerpo: Buffer | string, tipo: string, consulta = CONSULTA) {
    const r = await fetch(`${m.api.url}${RUTA}${consulta}`, {
      method: 'POST',
      headers: { 'content-type': tipo, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: typeof cuerpo === 'string' ? cuerpo : new Uint8Array(cuerpo),
    });
    const texto = await r.text();
    return { estado: r.status, cuerpo: texto ? JSON.parse(texto) : undefined };
  }

  test('401 sin sesión y 403 para quien no es del Consejo', async () => {
    const pdf = pdfDePrueba(['La asamblea aprueba la cuota.']);
    assert.equal((await enviar(undefined, pdf, 'application/pdf')).estado, 401);
    for (const token of [m.token.tesoreroA, m.token.operadorA, m.token.asociadoA1]) assert.equal((await enviar(token, pdf, 'application/pdf')).estado, 403);
  });

  test('415, 413 y 422 con su motivo', async () => {
    const t = m.token.consejoA;
    assert.equal((await enviar(t, Buffer.from('x'), 'image/png')).estado, 415);
    assert.equal((await enviar(t, JSON.stringify({ a: 1 }), 'application/json')).estado, 415);
    assert.equal((await enviar(t, Buffer.alloc(6 * 1024 * 1024, 'a'), 'text/plain')).estado, 413);
    const sinConfirmar = await enviar(t, Buffer.from('Texto'), 'text/plain', '?titulo=A');
    assert.deepEqual([sinConfirmar.estado, sinConfirmar.cuerpo.codigo], [422, 'confirmacion-requerida']);
    const roto = await enviar(t, Buffer.from('%PDF-1.4 roto'), 'application/pdf');
    assert.deepEqual([roto.estado, roto.cuerpo.codigo], [422, 'documento-ilegible']);
  });

  test('201 con PDF, lista, respuesta con cita, 409 al repetir, 403 ajeno y 204 al eliminar', async () => {
    const t = m.token.consejoA;
    const pdf = pdfDePrueba(['La asamblea general ordinaria se reúne cada tres meses en el local comunal.']);
    const alta = await enviar(t, pdf, 'application/pdf');
    assert.equal(alta.estado, 201, JSON.stringify(alta.cuerpo));
    assert.deepEqual([alta.cuerpo.titulo, alta.cuerpo.estado, alta.cuerpo.paginas], ['Estatuto de la JASS', 'cargado', 1]);
    const repetido = await enviar(t, pdf, 'application/pdf');
    assert.deepEqual([repetido.estado, repetido.cuerpo.codigo], [409, 'documento-duplicado']);

    const lista = await m.api.peticion('GET', RUTA, { token: m.token.operadorA });
    assert.equal(lista.cuerpo.corpus, 'cargado');
    assert.equal(lista.cuerpo.puedeGestionar, false);
    assert.equal(lista.cabeceras.get('cache-control'), 'no-store');

    const r = await m.api.peticion('POST', '/v1/asistente/consultas', { token: m.token.operadorA, cuerpo: { pregunta: '¿Cada cuánto se reúne la asamblea general?' } });
    assert.equal(r.estado, 200);
    assert.equal(r.cuerpo.corpus, 'cargado');
    assert.equal(r.cuerpo.citas[0].documentoId, alta.cuerpo.id);
    assert.equal((await m.api.peticion('GET', RUTA, { token: m.token.consejoB })).cuerpo.corpus, 'ejemplo');

    const ruta = `${RUTA}/${alta.cuerpo.id}`;
    assert.equal((await m.api.peticion('DELETE', ruta, { token: m.token.consejoB })).estado, 403);
    assert.equal((await m.api.peticion('DELETE', ruta, { token: m.token.operadorA })).estado, 403);
    assert.equal((await m.api.peticion('DELETE', ruta, { token: t })).estado, 204);
    assert.equal((await m.api.peticion('DELETE', ruta, { token: t })).estado, 403);
    assert.equal((await m.api.peticion('GET', RUTA, { token: t })).cuerpo.corpus, 'ejemplo');
  });

  test('conversación por HTTP: 200, 401, 403 y 422, sin caché', async () => {
    const ruta = '/v1/asistente/conversacion';
    const r = await m.api.peticion('POST', ruta, { token: m.token.operadorA, cuerpo: { mensaje: 'Hola', historial: [{ de: 'asistente', texto: 'antes' }] } });
    assert.equal(r.estado, 200, r.texto);
    assert.deepEqual([r.cuerpo.tipo, r.cuerpo.citas], ['saludo', []]);
    assert.equal(r.cabeceras.get('cache-control'), 'no-store');
    assert.equal((await m.api.peticion('POST', ruta, { cuerpo: { mensaje: 'Hola' } })).estado, 401);
    assert.equal((await m.api.peticion('POST', ruta, { token: m.token.asociadoA1, cuerpo: { mensaje: 'Hola' } })).estado, 403);
    for (const cuerpo of [{}, { mensaje: 'x'.repeat(501) }, { mensaje: 'a', historial: [{ de: 'otro', texto: 'a' }] }]) {
      assert.equal((await m.api.peticion('POST', ruta, { token: m.token.operadorA, cuerpo })).estado, 422);
    }
  });

  test('la base aísla por filas y la aplicación no puede modificar un documento', async () => {
    const alta = await enviar(m.token.consejoA, Buffer.from('Las faenas son los sábados.'), 'text/plain');
    assert.equal(alta.estado, 201);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await aplicarContextoDeFilas(db, { jassId: m.esc.jassB });
      assert.equal((await db.query('SELECT 1 FROM documento_asistente WHERE id = $1', [alta.cuerpo.id])).rowCount, 0);
      assert.equal((await db.query('DELETE FROM documento_asistente WHERE id = $1', [alta.cuerpo.id])).rowCount, 0);
      await assert.rejects(db.query("UPDATE documento_asistente SET titulo = 'x'"), /permission denied|permiso denegado/);
    } finally {
      await db.query('ROLLBACK');
      db.release();
    }
    assert.equal((await m.api.peticion('DELETE', `${RUTA}/${alta.cuerpo.id}`, { token: m.token.consejoA })).estado, 204);
  });
});
