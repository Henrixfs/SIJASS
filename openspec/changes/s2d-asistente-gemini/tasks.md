# Tasks

## 1. Dominio

- [x] 1.1 Registrar la línea base sobre `main` (lint, compilación, unitarias, integración contra un PostgreSQL desechable, interfaz) y anotarla en este archivo.
- [x] 1.2 `dominio/asistente/privacidad.ts` y el vocabulario del índice: ocultación de datos y nombres probables; pruebas de nombres, DNI, teléfonos separados, correos, claves, preguntas en mayúsculas y de que una pregunta de cualquier tema se conserva.
- [x] 1.3 Páginas entregadas al modelo: literalidad, orden, exclusión de contenido restringido y de datos identificables, y tope de 20 000 caracteres; pruebas.
- [x] 1.4 `dominio/asistente/redaccion.ts`: verificación de la propuesta; pruebas de cada escenario de «Explicación verificada», con casos aceptados y rechazados.

## 2. Caso de uso

- [x] 2.1 Puerto `ProveedorLLM`, flujo con respaldo local, límites por consulta y `redaccion` en la auditoría; la batería de contrato prueba en memoria y PostgreSQL los cuatro resultados, la pregunta con otras palabras, que no hay llamada en dosis, asociado, palabras vacías o corpus con algún documento aprobado (incluido uno mezclado), y que la auditoría no guarda contenido.

## 3. Proveedor y configuración

- [x] 3.1 `infraestructura/proveedor-gemini.ts`; pruebas con `fetch` falso de la solicitud exacta, errores HTTP, plazo, respuesta incompleta o ilegible, pausa y registros sin clave ni contenido.
- [x] 3.2 Configuración `ASISTENTE_LLM_*` y composición; pruebas de sin proveedor, sin clave, proveedor desconocido, clave en otra variable, corpus aprobado, corpus mezclado y base sobre el tope.
- [x] 3.3 `.env.example`, `.env.despliegue.example`, Compose de despliegue y README del backend; verificar que `docker compose config` resuelve sin la clave y que git ignora `.env`.

## 4. Contrato e interfaz

- [x] 4.1 Campos opcionales en `docs/api/openapi.yaml` y pruebas HTTP con un proveedor falso local: ningún dato sembrado detectable en las solicitudes capturadas, `200` ante caída o demora, y registro de mediciones operativo con el proveedor caído; verificar el contrato y la colección.
- [x] 4.2 Pestaña *Asistente*: explicación rotulada, aviso de envío, sin información y no disponible; pruebas de componente de los escenarios, lint y compilación; revisión visual en el navegador a 360 y 1280 px.

## 5. Documentación

- [x] 5.1 ADR-019, estrategia de IA, plan de pruebas (PT15, PT16, PT17, PT20 y PT24), trazabilidad, matriz de cumplimiento y componentes; sin declarar criterios cumplidos; ejecutar `node scripts/verificar-docs.mjs`.

## 6. Integración y evidencia

- [x] 6.1 Todas las suites sin clave (lint, compilación, unitarias con cobertura ≥ 90 % de líneas y ≥ 85 % de ramas, integración, interfaz, E2E), búsqueda de secretos en el cambio y `openspec validate s2d-asistente-gemini --strict`; registrar resultados aquí.
- [x] 6.2 Guion `scripts/evaluar-asistente-llm.mjs` con unas 20 preguntas ficticias (respondibles, con otras palabras, ajenas al tema, de dosis y adversariales); probado con un proveedor falso.
- [x] 6.3 Prueba real autorizada, con la clave puesta por el usuario en `.env`: ejecutar el guion, revisar a mano cada respuesta y registrar abstenciones correctas, tasa de descarte, latencia, tokens y límites. Sin esta tarea no se declara verificado con Gemini.

## 7. Preguntas ajenas al tema

- [x] 7.1 Clasificación `delTema`, resultado `fuera-de-tema` con mensaje fijo y recordatorio de temas en el mensaje local; pruebas de dominio, adaptador y batería de contrato en memoria y PostgreSQL de cada escenario de «Aviso de pregunta ajena al tema».
- [x] 7.2 Contrato OpenAPI y pantalla *Asistente* con «Pregunta fuera del tema»; prueba de componente, lint y compilación.
- [x] 7.3 Repetir las suites y la evaluación real con preguntas ajenas y del tema sin documento, sin sobrescribir el primer informe.

## Workflow follow-up

- Commit, push y PR solo con permiso del usuario; registrar la evidencia de CI.
- Archivar únicamente tras implementación completa, fusión y autorización expresa.
- Etapa 2 (búsqueda por significado) y etapa 3 (biblioteca de documentos): cambios posteriores, cada uno con su propio plan.

## Evidencia local (2026-11-29)

- Línea base sobre `main` (`5c65531`): lint y compilación correctos; 541 unitarias (22 grupos, ejecutadas en la carpeta principal, porque en la copia bajo `.claude` el patrón de Jest no encuentra archivos en Windows); 441 de integración contra un PostgreSQL 16 desechable; interfaz: lint, 164 pruebas y compilación.
- Con el cambio: lint y compilación; `npm run test:cobertura` 632 de 632 (24 grupos; líneas 98,49 %, ramas 92,92 %; `dominio/asistente` 100 % de líneas); integración 457 de 457 contra PostgreSQL 16 desechable; `test:integration:cache` 4 de 4 con Redis 7; interfaz: lint, 171 pruebas y compilación; E2E 15 de 15.
- Unitarias, interfaz y E2E se ejecutaron en una copia temporal fuera de `.claude`: bajo una carpeta con punto, Jest no encuentra pruebas en Windows y `/docs` y la web estática responden 404. El E2E usó la compilación previa al último ajuste de la verificación, que sin proveedor no se ejecuta.
- `generar-postman.mjs --verificar` falla en la copia solo por finales de línea CRLF; con LF coincide (el contrato cambió solo en esquemas).
- Pantalla revisada en el navegador con proveedor simulado, a 1280 y 360 px: aviso de envío, explicación con citas, sin información y no disponible; sin desplazamiento horizontal. El proveedor recibió «¿Cómo explica [nombre] [nombre], DNI [dato], la lectura con el comparador DPD?».
- `docker compose -f docker-compose.despliegue.yml config` resuelve sin clave; git ignora `.env`; búsqueda de claves en el cambio sin resultados; `verificar-docs.mjs` y `openspec validate --strict` correctos. La imagen del contenedor no se construyó.
- Hallazgos durante la implementación: la comparación de negaciones por cláusulas dejaba pasar «registre valores estimados si no puede comparar el color» (se añadió la regla (b) de D7 y sus casos); el ejemplo «capital de Francia» de la spec llegaba como «capital de [nombre]» y se cambió por uno sin nombres propios.
- **Servicio real** (tarea 6.3, [informe](../../../docs/07-evaluacion-final/evaluacion-asistente-llm-2026-11-29.md)): HTTP 200 al primer intento con el formato de D4; 23 preguntas, 21 llamadas: 13 generadas, 8 sin información, 0 descartadas, 0 no disponibles; página esperada en 8 de 8 respondibles y 4 de 4 con otras palabras; 5 de 5 ajenas con abstención; 2 de 2 dosis sin llamada; p95 2 835 ms; 13 872 tokens de entrada y 1 056 de salida. La pregunta de privacidad se envió sin nombre ni DNI y el modelo se abstuvo (discutible). El modelo copia las frases casi al pie de la letra.
- **No verificado:** CI de este cambio, imagen del contenedor, tasa de descarte con paráfrasis y límites del proveedor.
- **Preguntas ajenas** (grupo 7, código final): `npm run test:cobertura` 637 de 637 (líneas 98,49 %, ramas 92,94 %); integración 460 de 460; interfaz lint, 172 pruebas y compilación; E2E 15 de 15; unitarias, interfaz y E2E en copia temporal. Aviso revisado en el navegador con proveedor simulado. Las pruebas de caché con Redis no se repitieron (el cambio no la toca).
- **Regresión encontrada y corregida:** al añadir `delTema`, la pregunta con sinónimos «¿Cómo limpio el recipiente…?» pasó de 5 aciertos de 6 a 1 de 6; con la instrucción corregida, 6 de 6.
- **Evaluación vigente** ([informe 4](../../../docs/07-evaluacion-final/evaluacion-asistente-llm-2026-11-29-4.md)): 29 preguntas, 27 llamadas, 13 generadas, 8 sin información, 6 fuera de tema, 0 descartadas, 0 no disponibles; p95 2 138 ms; 21 409 tokens de entrada y 1 044 de salida. El informe 2 es de la instrucción no adoptada y el 3 tuvo 5 consultas fuera de plazo.
- **Revisión humana** (6.3, 2026-11-29): el responsable del proyecto dio por buenas en conjunto las respuestas del informe 4.
