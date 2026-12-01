/** `RepositorioDocumentos` sobre PostgreSQL (migración `0008`; la seguridad por filas aísla la JASS). */
import type { DocumentoCargado, FormatoDocumento } from '../../dominio/asistente/documentos.js';
import type { PaginaCorpus } from '../../dominio/asistente/corpus.js';
import { ErrorConflicto } from '../../dominio/errores.js';
import type { RepositorioDocumentos } from '../../dominio/puertos-acceso.js';
import type { Consultable } from './consultable.js';

interface Fila {
  id: string;
  jass_id: string;
  titulo: string;
  formato: FormatoDocumento;
  paginas: PaginaCorpus[];
  caracteres: number;
  sha256: string;
  subido_por: string;
  subido_en: Date;
}

export class DocumentosPostgres implements RepositorioDocumentos {
  constructor(private readonly db: Consultable) {}

  async listar(jassId: string): Promise<DocumentoCargado[]> {
    const { rows } = await this.db.query<Fila>('SELECT * FROM documento_asistente WHERE jass_id = $1 ORDER BY subido_en, id', [jassId]);
    return rows.map((f) => ({
      id: f.id,
      jassId: f.jass_id,
      titulo: f.titulo,
      formato: f.formato,
      // `jsonb` no conserva el orden de las claves: se reconstruye cada página.
      paginas: f.paginas.map((p) => ({ numero: p.numero, texto: p.texto })),
      caracteres: f.caracteres,
      sha256: f.sha256,
      subidoPor: f.subido_por,
      subidoEn: new Date(f.subido_en).toISOString(),
    }));
  }

  async bloquearBiblioteca(jassId: string): Promise<void> {
    await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`documento-asistente:${jassId}`]);
  }

  async crear(d: DocumentoCargado): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO documento_asistente (id, jass_id, titulo, formato, paginas, caracteres, sha256, subido_por, subido_en)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)`,
        [d.id, d.jassId, d.titulo, d.formato, JSON.stringify(d.paginas), d.caracteres, d.sha256, d.subidoPor, d.subidoEn],
      );
    } catch (error) {
      const e = error as { code?: string; constraint?: string };
      if (e.code === '23505' && e.constraint === 'documento_asistente_archivo_key') throw new ErrorConflicto('documento-duplicado');
      throw error;
    }
  }

  async eliminar(jassId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM documento_asistente WHERE jass_id = $1 AND id = $2', [jassId, id]);
    return rowCount === 1;
  }
}
