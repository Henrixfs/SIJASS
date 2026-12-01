import { useRef, useState, type FormEvent } from 'react';
import { ErrorApi } from '../api/cliente';
import { mensajeDeError, useApp } from '../contexto';
import { useEnvio } from '../hooks';
import { Bt } from '../v3/base';

export interface DocumentoAsistente {
  id: string;
  titulo: string;
  version: string;
  estado: string;
  paginas: number;
  paginasExcluidas?: number;
}

const MAX_BYTES = 5 * 1024 * 1024;

const MOTIVOS: Record<string, string> = {
  'confirmacion-requerida': 'Marca la confirmación antes de subir el documento.',
  'titulo-invalido': 'Escribe un título de hasta 150 caracteres.',
  'titulo-no-admitido': 'El título anuncia dosificación, y SIJASS no usa ese contenido.',
  'documento-ilegible': 'No se pudo leer el archivo: puede estar dañado, protegido con contraseña o no estar en UTF-8.',
  'documento-sin-texto': 'El archivo no tiene texto que leer. Un PDF escaneado como imagen no sirve.',
  'documento-sin-contenido-utilizable': 'Ninguna página se puede usar: todas tienen dosificación o datos personales.',
  'documento-demasiado-largo': 'El documento tiene más de 200 páginas.',
  'documento-duplicado': 'Ese archivo ya está en la biblioteca.',
  'biblioteca-llena': 'La biblioteca está llena: elimina algún documento o sube uno más corto.',
  'tipo-no-admitido': 'Solo se admiten archivos PDF o de texto (.txt).',
};

function motivo(e: unknown): string {
  if (e instanceof ErrorApi && e.estado === 413) return 'El archivo supera 5 MB.';
  return (e instanceof ErrorApi && MOTIVOS[e.codigo]) || mensajeDeError(e);
}

const paginas = (n: number) => `${n} ${n === 1 ? 'página' : 'páginas'}`;

/** Carga y eliminación de los documentos que usa el asistente (s2e). Solo se muestra al Consejo. */
export function BibliotecaAsistente({ documentos, alCambiar }: { documentos: DocumentoAsistente[]; alCambiar: () => void }) {
  const { api } = useApp();
  const archivoRef = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [titulo, setTitulo] = useState('');
  const [publico, setPublico] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [porEliminar, setPorEliminar] = useState<DocumentoAsistente | null>(null);
  const { enviando, ejecutar } = useEnvio();

  const cargados = documentos.filter((d) => d.estado === 'cargado');

  function elegir(f: File | null) {
    setArchivo(f);
    setError(null);
    setAviso(null);
    if (f) setTitulo(f.name.replace(/\.(pdf|txt)$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 150));
  }

  async function subir(e: FormEvent) {
    e.preventDefault();
    setAviso(null);
    if (!archivo) return setError('Elige un archivo PDF o de texto.');
    const esPdf = /\.pdf$/i.test(archivo.name);
    if (!esPdf && !/\.txt$/i.test(archivo.name)) return setError(MOTIVOS['tipo-no-admitido']);
    if (archivo.size > MAX_BYTES) return setError('El archivo supera 5 MB.');
    if (!titulo.trim()) return setError(MOTIVOS['titulo-invalido']);
    if (!publico) return setError(MOTIVOS['confirmacion-requerida']);
    await ejecutar(async () => {
      setError(null);
      try {
        // El tipo se fija aquí: algunos equipos no informan el de un `.txt`.
        const cuerpo = new Blob([archivo], { type: esPdf ? 'application/pdf' : 'text/plain' });
        const d = await api.solicitar<DocumentoAsistente>('POST', `/v1/asistente/documentos?titulo=${encodeURIComponent(titulo.trim())}&confirmacion=publico`, cuerpo);
        const fuera = d.paginasExcluidas ?? 0;
        setAviso(`«${d.titulo}» se cargó con ${paginas(d.paginas)}.${fuera ? ` No se usan ${paginas(fuera)}, por tener dosificación o datos personales.` : ''}`);
        setArchivo(null);
        setTitulo('');
        setPublico(false);
        if (archivoRef.current) archivoRef.current.value = '';
        alCambiar();
      } catch (err) {
        setError(motivo(err));
      }
    });
  }

  async function eliminar(d: DocumentoAsistente) {
    await ejecutar(async () => {
      setError(null);
      setAviso(null);
      try {
        await api.solicitar<void>('DELETE', `/v1/asistente/documentos/${d.id}`);
        setPorEliminar(null);
        setAviso(`Se eliminó «${d.titulo}».`);
        alCambiar();
      } catch (err) {
        setError(motivo(err));
      }
    });
  }

  return (
    <section className="tarj biblio-v3" aria-label="Documentos de tu JASS">
      <h3>Documentos de tu JASS</h3>
      <p className="biblio-nota">{cargados.length ? 'El asistente responde solo con estos documentos.' : 'Mientras no subas ninguno, el asistente usa los documentos de ejemplo.'}</p>
      {cargados.length > 0 && (
        <ul data-testid="documentos-cargados">
          {cargados.map((d) => (
            <li key={d.id}>
              <span><strong>{d.titulo}</strong><small>{paginas(d.paginas)}{d.paginasExcluidas ? ` · ${d.paginasExcluidas} sin usar` : ''}</small></span>
              {porEliminar?.id === d.id ? (
                <span className="biblio-confirmar" role="group" aria-label={`Confirmar eliminación de ${d.titulo}`}>
                  <Bt clase="peligro" disabled={enviando} onClick={() => void eliminar(d)}>Sí, eliminar</Bt>
                  <Bt clase="borde" onClick={() => setPorEliminar(null)}>Cancelar</Bt>
                </span>
              ) : (
                <Bt clase="borde" disabled={enviando} aria-label={`Eliminar ${d.titulo}`} onClick={() => setPorEliminar(d)}>Eliminar</Bt>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => void subir(e)} aria-label="Subir documento" noValidate>
        <label className="biblio-campo">Archivo (PDF con texto o .txt, hasta 5 MB)
          <input ref={archivoRef} type="file" accept=".pdf,.txt,application/pdf,text/plain" disabled={enviando} onChange={(e) => elegir(e.target.files?.[0] ?? null)} />
        </label>
        <label className="biblio-campo">Título
          <input type="text" maxLength={150} value={titulo} disabled={enviando} onChange={(e) => setTitulo(e.target.value)} />
        </label>
        <label className="biblio-acepto">
          <input type="checkbox" checked={publico} disabled={enviando} onChange={(e) => setPublico(e.target.checked)} />
          <span>Es un documento público, sin datos personales. Entiendo que su texto se envía a Google (Gemini) para responder.</span>
        </label>
        {error && <p className="error-cajon" role="alert" data-testid="error-documento">{error}</p>}
        {aviso && <p className="nota-r" role="status" data-testid="aviso-documento">{aviso}</p>}
        <Bt type="submit" clase="teal" disabled={enviando}>{enviando ? 'Procesando…' : 'Subir documento'}</Bt>
      </form>
    </section>
  );
}
