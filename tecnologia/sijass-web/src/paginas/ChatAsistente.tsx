import { useEffect, useRef, useState, type FormEvent } from 'react';
import { mensajeDeError, useApp } from '../contexto';
import { useEnvio } from '../hooks';
import { Bt, Ic } from '../v3/base';

interface Cita {
  documentoId: string;
  documento: string;
  version: string;
  pagina: number;
  fragmento: string;
}

export interface RespuestaConversacion {
  tipo: 'saludo' | 'respuesta' | 'sin-informacion' | 'fuera-de-alcance';
  corpus: 'ejemplo' | 'aprobado' | 'cargado';
  mensaje: string;
  citas: Cita[];
  ofrecimiento?: string;
  sugerencias: string[];
  aviso: string;
  redaccion?: 'generada' | 'no-disponible';
  omitido?: string;
}

type Turno = { id: number; de: 'persona'; texto: string } | { id: number; de: 'asistente'; respuesta: RespuestaConversacion };

/** Turnos que se envían para que el asistente siga el hilo; no se guardan en ningún lado. */
const TURNOS_ENVIADOS = 8;
const MAX_TEXTO = 600;

function comoHistorial(turnos: readonly Turno[]) {
  return turnos.slice(-TURNOS_ENVIADOS).map((t) => ({
    de: t.de,
    texto: (t.de === 'persona' ? t.texto : [t.respuesta.mensaje, t.respuesta.ofrecimiento].filter(Boolean).join(' ')).slice(0, MAX_TEXTO),
  }));
}

function Contestacion({ r }: { r: RespuestaConversacion }) {
  const conIa = r.redaccion === 'generada';
  return (
    <div className="burbuja de-asistente" data-testid="turno-asistente" data-tipo={r.tipo}>
      {r.redaccion === 'no-disponible' && <p className="nota-r" role="status" data-testid="aviso-sin-ia">La redacción con IA no está disponible ahora; busqué directamente en los documentos.</p>}
      <p className="dicho" data-testid="mensaje-asistente">{r.mensaje}</p>
      {r.omitido && <p className="nota-r" data-testid="aviso-omitido">{r.omitido}</p>}
      {conIa && <small className="sello-ia" data-testid="sello-ia">Respuesta de la IA a partir de tus documentos · compruébala</small>}
      {r.citas.length > 0 && (
        <ol className="fuentes" data-testid="citas" aria-label={conIa ? 'Páginas consultadas' : 'Citas'}>
          {r.citas.map((c, n) => (
            <li key={`${c.documentoId}-${c.pagina}`}>
              {/* Con la IA, el texto literal se despliega; sin ella, es la respuesta y va abierto. */}
              <details open={!conIa}>
                <summary><i>{n + 1}</i><span><strong>{c.documento}</strong> · versión {c.version} · página {c.pagina}</span></summary>
                {/* Enfocable: una página larga se recorre con el teclado. */}
                <blockquote tabIndex={0}>{c.fragmento}</blockquote>
              </details>
            </li>
          ))}
        </ol>
      )}
      {r.ofrecimiento && <p className="ofrece">{r.ofrecimiento}</p>}
    </div>
  );
}

/** Conversación con el asistente (s2f). Todo se muestra como texto. */
export function ChatAsistente({ sugerenciasIniciales }: { sugerenciasIniciales: readonly string[] }) {
  const { api, sesion } = useApp();
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { enviando, ejecutar } = useEnvio();
  const siguiente = useRef(1);
  const final = useRef<HTMLDivElement>(null);
  const nombre = sesion?.nombre?.split(' ')[0];

  useEffect(() => {
    // `?.`: no todos los entornos implementan el desplazamiento.
    if (turnos.length > 0) final.current?.scrollIntoView?.({ block: 'nearest' });
  }, [turnos, enviando]);

  async function enviar(texto: string) {
    const propio = texto.trim();
    if (!propio) return setError('Escribe un mensaje para conversar.');
    await ejecutar(async () => {
      setError(null);
      setMensaje('');
      const historial = comoHistorial(turnos);
      const id = siguiente.current++;
      setTurnos((t) => [...t, { id, de: 'persona', texto: propio }]);
      try {
        const respuesta = await api.solicitar<RespuestaConversacion>('POST', '/v1/asistente/conversacion', { mensaje: propio, historial });
        const idRespuesta = siguiente.current++;
        setTurnos((t) => [...t, { id: idRespuesta, de: 'asistente', respuesta }]);
      } catch (err) {
        // El mensaje que no se pudo enviar vuelve al cuadro para reintentar.
        setTurnos((t) => t.filter((x) => x.id !== id));
        setMensaje(propio);
        setError(mensajeDeError(err));
      }
    });
  }

  const ultimo = turnos.at(-1);
  const sugerencias = ultimo === undefined ? sugerenciasIniciales : ultimo.de === 'asistente' ? ultimo.respuesta.sugerencias : [];

  return (
    <div className="tarj chat-v3">
      <div className="hilo" role="log" aria-live="polite" aria-label="Conversación" tabIndex={0}>
        <div className="burbuja de-asistente" data-testid="saludo-inicial">
          <p>¡Hola{nombre ? `, ${nombre}` : ''}! 👋 Soy tu asistente de la JASS.</p>
          <p className="ofrece">¿En qué te ayudo hoy? Puedo explicarte tus documentos, darte consejos y ayudarte a organizar tareas.</p>
        </div>
        {turnos.map((t) => (t.de === 'persona'
          ? <div key={t.id} className="burbuja de-persona" data-testid="turno-persona"><p>{t.texto}</p></div>
          : <Contestacion key={t.id} r={t.respuesta} />))}
        {enviando && <p className="burbuja de-asistente pensando" role="status">Pensando…</p>}
        <div ref={final} />
      </div>
      {!enviando && sugerencias.length > 0 && (
        <div className="sugeridas" role="group" aria-label="Sugerencias">
          {sugerencias.map((s) => <button key={s} type="button" onClick={() => void enviar(s)}>{s}</button>)}
        </div>
      )}
      {error && <p className="error-cajon" role="alert" data-testid="aviso-error">{error}</p>}
      <form className="campo grande-c" aria-label="Consultar al asistente" onSubmit={(e: FormEvent) => { e.preventDefault(); void enviar(mensaje); }}>
        <Ic n="lupa" />
        <input name="mensaje" maxLength={500} autoComplete="off" placeholder="Escribe tu mensaje" value={mensaje} disabled={enviando} aria-label="Tu mensaje" onChange={(e) => setMensaje(e.target.value)} />
        <Bt type="submit" clase="teal" disabled={enviando}>Enviar</Bt>
      </form>
      {turnos.length > 0 && <Bt clase="suave" disabled={enviando} onClick={() => { setTurnos([]); setError(null); }}>Nueva conversación</Bt>}
    </div>
  );
}
