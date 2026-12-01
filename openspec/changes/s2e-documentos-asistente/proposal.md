# Proposal

## Why

El asistente con Gemini (`s2d-asistente-gemini`) solo responde sobre un corpus fijo de EJEMPLO: la JASS no puede usar sus propios documentos. El usuario pidió el 2026-11-30, para la demo, **subir documentos como base de conocimiento** desde la pantalla y que el asistente responda **exclusivamente** con ellos, dejando el RAG con vectores para más adelante.

## What Changes

- El Consejo sube documentos **PDF con texto o TXT** de su JASS desde la pestaña *Asistente*, los ve y los elimina. Se guarda el texto por página, no el archivo.
- Si la JASS tiene documentos propios, el asistente usa **solo** esos; si no tiene, sigue usando el corpus de EJEMPLO como hasta ahora.
- Con Gemini activo, el modelo recibe las páginas utilizables de esos documentos con la instrucción fija existente (responder solo con ellas); la verificación contra las citas no cambia.
- Antes de subir, quien sube **confirma** que el documento es público, sin datos personales, y que se enviará a Google. Además, no se envían las páginas con correos, DNI o celulares, ni las de dosificación.
- Tope por JASS: 20 documentos y 200 000 caracteres utilizables; archivo de hasta 5 MiB y 200 páginas.
- ADR-020: base completa en el contexto, sin vectores.

Fuera de alcance: búsqueda por significado y pgvector (RAG completo); PDF escaneados (OCR); Word u otros formatos; aprobación técnica de documentos; versiones; acceso de asociados; despliegue.

## Capabilities

### New Capabilities

- `documentos-de-la-jass`: carga, listado y eliminación de documentos propios y su uso por el asistente.

### Modified Capabilities

Ninguna en las especificaciones vigentes. La regla de `s2d-asistente-gemini` (aún sin archivar) de enviar al proveedor solo documentos de EJEMPLO se amplía aquí a los documentos que la JASS sube y confirma como públicos; la del corpus de archivo no cambia.

## Impact

Dominio y casos de uso del asistente, puertos y adaptadores de memoria y PostgreSQL, migración aditiva `0008`, una dependencia nueva (`unpdf`), tres operaciones REST (una ampliada y dos nuevas), pantalla *Asistente*, contrato OpenAPI y documentación. **Salen hacia Google las páginas de documentos reales** subidos por la JASS. Aporta a C02, C04, C05 y C07, sin declarar criterios cumplidos antes de comprobar evidencia.
