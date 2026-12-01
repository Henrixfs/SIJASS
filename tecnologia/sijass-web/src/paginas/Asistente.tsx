import { useCallback, useState } from 'react';
import { useApp } from '../contexto';
import { useCarga } from '../hooks';
import { FOTOS } from '../lib/fotos';
import { SinPermiso } from '../ui';
import { Banda, Ic } from '../v3/base';
import { TituloVista } from './NavegacionPersonal';
import { BibliotecaAsistente, type DocumentoAsistente } from './BibliotecaAsistente';
import { ChatAsistente } from './ChatAsistente';

interface Documentos {
  corpus: 'ejemplo' | 'aprobado' | 'cargado';
  redaccionActiva?: boolean;
  puedeGestionar?: boolean;
  nombre: string;
  documentos: DocumentoAsistente[];
}

const SUGERIDAS_EJEMPLO = ['¿Cómo se mide el cloro residual con un comparador DPD?', '¿En qué me puedes ayudar?'];
const SUGERIDAS_PROPIAS = ['¿En qué me puedes ayudar?', '¿De qué trata el documento?'];

/**
 * Asistente de la JASS: una conversación (s2f) sobre los documentos de la biblioteca. Los datos van
 * con documento, versión y página; si el servidor usa un modelo de lenguaje, su explicación va
 * rotulada. No calcula dosis ni dictamina la calidad del agua.
 */
export function Asistente() {
  const { api } = useApp();
  const cargarDocumentos = useCallback(() => api.solicitar<Documentos>('GET', '/v1/asistente/documentos'), [api]);
  const documentos = useCarga(cargarDocumentos);
  /** Con documentos nuevos o quitados, la conversación anterior ya no vale. */
  const [vuelta, setVuelta] = useState(0);

  if (documentos.prohibido) return <SinPermiso />;
  const corpus = documentos.datos?.corpus;
  const docs = documentos.datos?.documentos ?? [];
  /** Quien gestiona ya ve sus documentos en la tarjeta de abajo: la foto no los repite. */
  const listaAbajo = corpus === 'cargado' && documentos.datos?.puedeGestionar === true;
  function alCambiarDocumentos() {
    setVuelta((v) => v + 1);
    void documentos.recargar();
  }
  return (
    <>
      <TituloVista titulo="Asistente documental" sub="Conversa y te ayudo con lo que dicen tus documentos" />
      {corpus === 'ejemplo' && <p className="alerta" role="note" data-testid="aviso-corpus-ejemplo"><Ic n="shield" />Documentos de EJEMPLO, no aprobados: no los uses como procedimiento.</p>}
      {corpus === 'cargado' && <p className="alerta nota-ia" role="note" data-testid="aviso-documentos-cargados"><Ic n="libro" />Respondo con los documentos que cargó tu JASS, sin revisión técnica: comprueba cada respuesta en las citas.</p>}
      {documentos.datos?.redaccionActiva && <p className="alerta nota-ia" role="note" data-testid="aviso-envio-ia"><Ic n="shield" />Lo que escribas se envía a Google (Gemini) para responderte. No escribas nombres, DNI ni otros datos personales.</p>}
      <div className="asis">
        <div className="asis-i">
          <ChatAsistente key={vuelta} sugerenciasIniciales={corpus === 'cargado' ? SUGERIDAS_PROPIAS : corpus === 'ejemplo' ? SUGERIDAS_EJEMPLO : []} />
        </div>
        <div className="asis-d">
          <Banda foto={FOTOS.humedal} sobre="Biblioteca" titulo={documentos.datos ? `${docs.length} ${docs.length === 1 ? 'documento' : 'documentos'}` : 'Documentos'}
            texto={documentos.datos ? <span data-testid="documentos" className="docs-v3">{listaAbajo ? 'Cargados por tu JASS: los ves abajo.' : docs.length ? docs.slice(0, 4).map((d) => <span key={d.id}>{d.titulo} · {d.estado === 'cargado' ? 'cargado el' : 'versión'} {d.version} · {d.paginas} {d.paginas === 1 ? 'página' : 'páginas'}</span>) : 'Todavía no hay documentos.'}{!listaAbajo && docs.length > 4 && <span>y {docs.length - 4} más</span>}</span> : 'Leyendo la biblioteca…'} />
          {documentos.datos?.puedeGestionar && <BibliotecaAsistente documentos={docs} alCambiar={alCambiarDocumentos} />}
        </div>
      </div>
    </>
  );
}
