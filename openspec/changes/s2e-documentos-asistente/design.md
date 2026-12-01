# Design

## Context

`main` (`c2b1609`) ya envía a Gemini todas las páginas permitidas del corpus, con instrucción fija y verificación (`s2d`). El corpus sale de un `manifiesto.json` y solo se envía si todos sus documentos son de EJEMPLO, hasta 20 000 caracteres. Motivación en proposal.md.

## Goals / Non-Goals

**Goals:** que la JASS pruebe el asistente con sus documentos; aislamiento por JASS; que se vea qué páginas se usan; no cambiar el comportamiento de quien no sube nada.

**Non-Goals:** los de la propuesta. No se garantiza ausencia de alucinaciones ni se detecta todo dato personal.

## Decisions

1. **Sin vectores:** toda la base utilizable va en el contexto del modelo. Alternativa: RAG con pgvector (ADR-015); aplazada por plazo, a pedido del usuario.
2. **Solo texto en PostgreSQL** (`documento_asistente`, páginas en JSON), con seguridad por filas por JASS. No se guarda el archivo: menos datos y funciona con varias instancias de la API. La aplicación puede borrar filas de esta tabla; el borrado queda auditado.
3. **Extracción con `unpdf`** (pdf.js empaquetado, sin dependencias), tras un puerto `ExtractorTexto`; la versión empaquetada no evalúa código del documento. Alternativas: `pdfjs-dist` (mucho más pesada y con binario opcional); enviar el PDF a Gemini (perdería las citas verificables).
4. **Páginas:** las del PDF, conservando su número; un TXT se parte en bloques de hasta 2 500 caracteres por párrafos, o por saltos de página. Se eliminan caracteres de control y se unen espacios.
5. **Cuerpo binario** (`application/pdf` o `text/plain`) con `titulo` y `confirmacion=publico` en la consulta, igual que la foto de un reporte: sin `multipart` ni dependencia nueva.
6. **Una base u otra, nunca mezcladas:** con documentos propios se usan solo ellos. Su estado es `cargado` («sin revisión técnica»), distinto de `ejemplo` y `aprobado`; el manifiesto no admite `cargado`.
7. **Qué páginas se usan** en un documento `cargado`: se excluyen las de dosificación (la regla vigente y, además, concentraciones en ppm o cantidades de producto en páginas que tratan de cloro, halladas al probar un manual real) y las que tienen correo, 8 dígitos seguidos (DNI) o celular de 9 dígitos. La regla estricta del corpus de archivo (7 o más dígitos separados) excluiría normas y fechas («007-2021»). Un documento sin ninguna página utilizable se rechaza. La respuesta de la carga y la lista informan cuántas se usan.
8. **Confirmación explícita** en cada carga: sin ella la API rechaza. Es la salvaguarda de que se envían a Google documentos reales; no sustituye la facturación activa (nivel de pago) antes de usuarios reales (`s2d`, D10).
9. **Topes:** 20 documentos y 200 000 caracteres utilizables por JASS, comprobados dentro de la transacción de carga con un bloqueo por JASS. El plazo de la llamada pasa a 25 s cuando la base supera 20 000 caracteres; si no, sigue en 8 s.
10. **Permisos:** `asistente.documentos.gestionar` solo para el Consejo; todo el personal consulta y ve la lista.

## Risks / Trade-offs

- Documentos reales salen del país hacia Google; en el nivel gratuito pueden usarse y revisarse → confirmación en pantalla, exclusión de páginas con datos y advertencia en la guía.
- Un nombre propio dentro de un documento no se detecta y viaja → queda declarado; lo cubre la confirmación.
- Enviar toda la base encarece y retrasa cada consulta → topes y medición; el RAG queda para después.
- Un PDF malicioso o enorme ocupa el proceso al extraerse → tamaño y páginas limitados y solo el Consejo sube.
- Muchas páginas de un manual de cloración quedan excluidas → se informa en la carga.

## Migration Plan

Migración `0008` aditiva y reversible (revertir borra los documentos cargados). Retirada: eliminar los documentos devuelve el corpus de EJEMPLO.
