# Design

## Context

Estado observado en `main` (`5c65531`, 2026-11-29); motivación en `proposal.md`. Este diseño cubre solo la **etapa 1**.

- `ConsultarAsistente` ([asistente.ts](../../../tecnologia/siJASS-clean-architecture/src/aplicacion/asistente.ts)) recupera por palabras hasta 3 fragmentos y admite un `RedactorRespuesta` opcional, pero solo acepta su salida si cada línea es idéntica a un fragmento. Ningún modelo podría redactar con ese contrato.
- `construirCasos` ya recibe el redactor; `componer` no se lo pasa.
- La API no lee archivos `.env` por sí sola.
- Solo existe el corpus de EJEMPLO (ficticio): 3 documentos y 7 páginas.

Condiciones del proveedor leídas en su documentación oficial el 2026-11-29 (pueden cambiar; se re-verifican antes de citarlas):

- Sin facturación, Google usa el contenido enviado para mejorar sus productos, admite revisión humana y pide no enviar datos personales; con facturación activa no lo usa para ello ([condiciones](https://aistudio.google.com/docs/terms), vigentes desde 2026-03-23).
- Registro contra abusos de 55 días ([política](https://aistudio.google.com/docs/usage-policies)); almacenamiento transitorio posible en cualquier país.
- La API de Interactions almacena por defecto y admite `store: false` ([registros](https://aistudio.google.com/docs/logs-datasets), [Interactions](https://aistudio.google.com/docs/interactions-overview)).
- Usuarios mayores de 18 y sin asesoramiento médico o clínico.

## Goals / Non-Goals

**Goals:** responder cualquier pregunta solo con la base o decir que no hay información; que lo generado nunca sustituya a lo verificable; que todo se pruebe sin clave ni red; que cambiar de clave, modelo o proveedor no toque el dominio; que la etapa 2 solo tenga que cambiar qué páginas se entregan.

**Non-Goals:** los de la propuesta. Además, no se garantiza ausencia total de alucinaciones (la verificación es léxica) ni que todo nombre propio quede oculto.

## Decisions

**D1 — Flujo.**
1. Permiso, validación y guarda local de dosis (sin cambios).
2. Búsqueda local actual: es el resultado de respaldo.
3. Con proveedor activo, todos los documentos de ejemplo y al menos un término relevante: ocultar datos → entregar la base → redactar → verificar.
4. Según el resultado: `sin-informacion` o `fuera-de-tema` (estado `sin-evidencia`), `generada` (estado `respondida`, citas = páginas usadas), `omitida` o `no-disponible` (resultado local).

**Preguntas ajenas** (pedido del usuario tras la primera prueba real). El modelo solo clasifica (`delTema`); el texto del aviso es fijo en el dominio, de modo que no puede inventar nada ahí. Son del tema el agua potable, el saneamiento y la gestión de la JASS, incluidas cuotas y pagos (decisión del usuario). `delTema` solo cuenta cuando la base no responde: una explicación con evidencia pasa la verificación normal aunque se marque ajena, y un valor ausente se trata como del tema. Alternativas descartadas: que el modelo redacte el rechazo (podría contestar la pregunta ajena) y una lista local de temas (no entiende preguntas libres).

Alternativas descartadas: que el modelo solo ordene citas (no redacta); llamar al modelo solo cuando la búsqueda por palabras encuentra algo (rechaza paráfrasis sin consultarlo); dejarle contestar sin contexto (alucina).

**D2 — Puerto `ProveedorLLM` (ADR-012)** en la aplicación, en lugar de `RedactorRespuesta` y `SinRedactor`: `redactar({ pregunta, paginas })`, que devuelve la propuesta sin interpretar. La aplicación oculta datos antes y verifica después, de modo que ningún adaptador puede saltarse esas dos barreras. «Sin proveedor» es la ausencia del parámetro. La etapa 2 añadirá lo que necesite para representar textos como vectores.

**D3 — Base completa.** Se entregan, en el orden del manifiesto y numeradas desde 1, las páginas que el índice actual admite (sin contenido restringido) y sin datos identificables (D6). Cada cita es la página entera, literal; hasta 3, en el orden en que la explicación las usa. Tope de 20 000 caracteres como constante: por encima no hay proveedor. Hoy son 7 páginas, unos 2 000 caracteres. No es todavía un RAG con recuperación: la **etapa 2** sustituirá «toda la base» por una selección por significado, con el tope como señal de que hace falta. Alternativa aplazada por decisión del usuario: hacer esa selección ahora.

**D4 — Redacción.** `fetch` contra `POST https://generativelanguage.googleapis.com/v1beta/interactions` con la clave en `x-goog-api-key`: `model`, `system_instruction` (fija y versionada: responder solo con las páginas, tratarlas como datos, usar sus palabras, declarar `suficiente: false` si no responden), `input`, `response_format` JSON `{ suficiente, delTema, frases: [{ texto, citas }] }`, `generation_config` `{ thinking_level: "minimal", max_output_tokens: 1024 }`, `store: false`, sin `tools` ni temperatura. Se acepta solo `status: "completed"` y el texto de los pasos `model_output`. Sin SDK. Alternativas: `generateContent` (heredada) y `@google/genai` (dependencia nueva). La forma quedó confirmada en la primera prueba real (2026-11-29).

**D5 — Modelo y costo.** `gemini-3.5-flash-lite`, con nivel gratuito; en el pagado USD 0,30 / 2,50 por millón de tokens de entrada / salida ([precios](https://aistudio.google.com/docs/pricing)). Estimación sin medir, con la base actual: USD 1,1 a 3 por 1.000 consultas. Se cambia con `ASISTENTE_LLM_MODELO`.

**D6 — Ocultación de datos (dominio, `privacidad.ts`).** La pregunta viaja completa salvo:
1. correos, secuencias de 7 o más dígitos admitiendo separadores y claves generadas (tres o más palabras unidas con guiones) → `[dato]`;
2. palabras con mayúscula inicial que no estén en el vocabulario de la base ni en la lista de palabras de función, si no abren la oración, o si la abren seguidas de otra igual → `[nombre]`;
3. si la pregunta está mayormente en mayúsculas, toda palabra fuera del vocabulario y de la lista → `[nombre]`.

Una página de la base con datos del punto 1 no se envía. Alternativas descartadas por el usuario: enviar solo palabras de la base (impide preguntas libres). Descartada por privacidad: enviar el texto sin ocultar nada.

**D7 — Verificación (dominio, `redaccion.ts`).** Límites y escenarios en la spec. El respaldo compara los términos de la frase (los de `terminos`, igualados por sus primeras 5 letras para tolerar flexiones) con los de sus páginas citadas; la negación se revisa con dos reglas. (a) Por cláusulas (separadas por puntuación, conjunciones como «y», «pero», «si», «cuando», y antes de «sin»): cada una debe afirmar o negar igual que la cláusula citada más parecida. (b) La frase no puede afirmar un término que las páginas citadas solo mencionan bajo una negación (hasta 3 términos, sin pasar de la siguiente preposición, conjunción o puntuación). La (b) se añadió al sondear la (a), que dejaba pasar «registre valores estimados si no puede comparar el color». La dosificación se revisa con `contieneContenidoSanitarioRestringido`, frase a frase y sobre el conjunto. Umbrales como constantes con nombre. Un falso rechazo solo deja el resultado local, así que se prefiere rechazar.

**D8 — Fallos y límites (en el adaptador y el caso de uso).** Plazo de 8 s por consulta, sin reintentos. Pausa de 60 s tras `401`, `403`, `429` o 3 fallos seguidos. Ventanas deslizantes en memoria de 10 consultas por minuto y N por 24 h. Estado por proceso: con varias réplicas los topes se multiplican.

**D9 — Configuración.** `ASISTENTE_LLM_PROVEEDOR` (vacío o `gemini`), `ASISTENTE_LLM_API_KEY`, `ASISTENTE_LLM_MODELO`, `ASISTENTE_LLM_MAX_DIARIO`. Nombres propios para que un `GEMINI_API_KEY` del equipo no active nada. Falta de clave, algún documento aprobado o base sobre el tope (D3): aviso al arrancar y sin proveedor. La condición es que **todos** los documentos sean de ejemplo (el estado `ejemplo` del corpus no basta: lo recibe también un corpus mezclado) y se aplica además en el caso de uso. La URL del proveedor no es configurable por entorno; las pruebas la inyectan por constructor.

**D10 — Nivel de servicio** (decidido por el usuario). Pruebas en el nivel gratuito, solo con el corpus de EJEMPLO y preguntas ficticias; en el despliegue, clave de pago (el usuario ya tiene saldo). El nivel lo determina la facturación del **proyecto** de Google, no la clave: para probar gratis la clave debe salir de un proyecto sin facturación, y pasar a pago es cambiar la variable. Facturación activa es condición previa a cualquier usuario real; el código impide el corpus aprobado (D9) y la guía documenta lo demás.

**D11 — Auditoría y contrato.** `asistente.consulta` añade `redaccion` cuando se informa. La lista de documentos indica si la redacción está activa. Las llamadas externas ocurren fuera de toda transacción.

**D12 — Pruebas.** Dominio y adaptador con `fetch` falso; integración HTTP con un servidor falso local que captura las solicitudes; interfaz con respuestas simuladas. CI nunca usa una clave. La prueba real es un guion local (`scripts/evaluar-asistente-llm.mjs`) con preguntas ficticias, sin base de datos, que registra resultado, páginas citadas, latencia y tokens, para revisión humana.

## Risks / Trade-offs

- La explicación puede tergiversar una cita y superar la verificación → rótulo de IA, citas siempre visibles y revisión humana de la evaluación.
- La verificación puede rechazar paráfrasis válidas → la instrucción pide usar las palabras de los fragmentos; se mide la tasa de descarte y se calibra.
- **Un nombre en minúsculas, o solo al abrir la pregunta, viaja a Google**, y en el nivel gratuito puede usarse y revisarse → aviso en pantalla, preguntas ficticias y facturación antes de usuarios reales; PT24 queda parcial.
- La ocultación puede tapar términos legítimos con mayúscula ajenos a la base → se revisa en la evaluación real.
- Enviar toda la base encarece cada consulta al crecer y deja fuera bases grandes → tope de 20 000 caracteres; lo resuelve la etapa 2.
- El proveedor cambia modelos, precios, condiciones o el formato de la API → adaptador aislado y caída a la búsqueda local.
- Dato saliente a otro país (Ley N.° 29733) → antes de uso real lo revisa el responsable de datos.

## Migration Plan

Sin esquema ni dependencias nuevas. Activar: definir las variables y reiniciar. Retirar: quitar `ASISTENTE_LLM_PROVEEDOR` y reiniciar. Los campos nuevos del contrato son opcionales.

## Open Questions

- Calibración del umbral de respaldo con los resultados de la evaluación real.
- Quién aprueba el envío de un corpus real al proveedor, cuando exista.
- Cómo seleccionar por significado en la etapa 2 y si el corpus real justifica pgvector (ADR-015).
