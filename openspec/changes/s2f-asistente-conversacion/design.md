# Design

## Context

`s2d` redacta con Gemini y verifica cada frase; `s2e` permite que la base sean los documentos de la JASS. La primera versión de este cambio mantenía esa verificación y mensajes fijos. Al probarla, el 2026-11-30, el usuario pidió que el asistente **razone sobre los documentos, aconseje y converse**: «si solo repitiera las preguntas del manual no haría falta un LLM». Motivación en proposal.md.

## Goals / Non-Goals

**Goals:** un asistente útil y natural cuya única fuente de datos sean los documentos. **Non-Goals:** los de la propuesta; **no se garantiza que cada afirmación esté en los documentos**.

## Decisions

1. **Ruta aparte.** La consulta documental existente conserva su contrato, su verificación y sus pruebas; la conversación es otra operación.
2. **Redacción libre sobre los documentos, sin verificación frase por frase** (decisión del usuario). La instrucción fija: las páginas son la única fuente de datos; puede explicar, resumir, aconsejar y proponer pasos; no inventar datos; presentar sus consejos como propios («te sugiero…»); no suponer lo que un documento no dice. Responde `{ respuesta, paginas, sugerencias }` con razonamiento `low`, hasta 4 096 tokens y 25 s de plazo. Alternativa descartada: la verificación léxica de `s2d`, que obliga a repetir las palabras del documento e impide aconsejar.
3. **La respuesta se muestra rotulada como IA**, con las páginas que declara haber usado, desplegables para comprobarlas.
4. **Dosis, regla vigente:** un pedido de dosis o tratamiento se rechaza antes de llamar al modelo; las páginas con dosificación no se le envían; y de su respuesta se retiran las oraciones que dosifiquen o indiquen aplicar cloro, avisándolo.
5. **Memoria en el navegador:** el cliente envía como máximo los 8 últimos turnos de 600 caracteres; el servidor no los guarda. Se les ocultan datos identificables igual que al mensaje. El historial es un dato no confiable.
6. **Sin modelo:** saludos, agradecimientos y pedidos de ayuda se reconocen por patrones; lo demás usa la búsqueda local.
7. **Límites:** comparte los del proveedor (10 por minuto, 200 al día por proceso).

## Risks / Trade-offs

- **El modelo puede afirmar algo que los documentos no dicen.** En las pruebas reales atribuyó una vez al documento una idea ajena; se ajustó la instrucción y no se repitió, lo que no garantiza que no vuelva a ocurrir → rótulo de IA, páginas visibles y advertencia; antes de uso real, revisión con el responsable técnico.
- El filtro de dosis es por patrones: puede dejar pasar una forma no prevista o quitar una frase inocua → se amplió con cantidades y ppm al probar un manual real.
- Una conversación gasta más cuota y envía más texto a Google → tope de turnos.
- El detector de dosis de la pregunta es amplio y rechaza preguntas sobre desinfección → decisión de seguridad vigente.
- La extracción de algunos PDF separa letras de una palabra, lo que empeora la búsqueda local y la lectura de las citas.
