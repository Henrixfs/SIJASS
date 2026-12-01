# Proposal

## Why

El asistente contesta preguntas sueltas con citas y, ante un saludo, responde que no viene al caso. El usuario probó la demo con su documento el 2026-11-30 y pidió que funcione como un **compañero** para quienes administran la JASS: que salude, ofrezca ayuda («¿quieres que te ayude con…?») y siga la conversación. Más adelante podría servir a los asociados.

## What Changes

- Modo conversación en la pestaña *Asistente* (chat): saludo, trato cercano, ofrecimiento de ayuda, preguntas sugeridas para tocar y memoria del hilo en el navegador.
- Ruta nueva `POST /v1/asistente/conversacion`; `POST /v1/asistente/consultas` no cambia.
- El modelo **razona sobre los documentos** (explica, aconseja, propone pasos) y su respuesta se rotula como IA con las páginas consultadas. Ya no se verifica frase por frase; se mantiene el rechazo y la retirada de dosis.
- Sin Gemini, o si falla, el chat sigue funcionando con mensajes fijos y la búsqueda local.

Fuera de alcance: asociados; guardar conversaciones en el servidor; respuestas en directo (*streaming*); acciones sobre datos de la JASS; dosis o tratamiento del agua (se siguen rechazando).

## Capabilities

### New Capabilities

- `conversacion-asistente`: diálogo con el asistente, sus garantías sobre lo que afirma y su pantalla.

### Modified Capabilities

Ninguna. Sobre `documentos-de-la-jass` (`s2e`) y la redacción verificada (`s2d`).

## Impact

Dominio y caso de uso nuevos del asistente, el adaptador de Gemini (una operación más), una ruta REST, contrato OpenAPI y la pantalla *Asistente*, que pasa a ser un chat. Los últimos turnos de la conversación, con los datos identificables ocultos, salen también hacia Google. Sin migraciones ni dependencias nuevas.
