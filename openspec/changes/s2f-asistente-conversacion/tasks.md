# Tasks

- [x] 1. Dominio de la conversación: validación, depuración de dosis, saludos y plantillas; pruebas.
- [x] 2. Caso de uso y auditoría; batería en memoria y PostgreSQL con proveedor falso.
- [x] 3. Operación de conversación en el adaptador de Gemini; pruebas con `fetch` falso.
- [x] 4. Ruta HTTP, contrato OpenAPI y colección; pruebas.
- [x] 5. Pantalla de chat; pruebas de componente, lint y compilación.
- [x] 6. Todas las suites y E2E; revisión en navegador.
- [x] 7. Prueba con Gemini real autorizada por el usuario, revisando cada respuesta.
- [x] 8. Documentación, verificador documental y validación estricta.

## Workflow follow-up

- Commit, push, PR, fusión y archivado solo con permiso del usuario.

## Evidencia local (2026-11-30)

- Lint y compilación; unitarias del servidor 686 de 686 (núcleo: 98,67 % de líneas y 93,33 % de ramas); integración 489 de 489 contra PostgreSQL 16 en Docker.
- Interfaz: lint, 183 pruebas y compilación; E2E 16 de 16 y pantallas 23 de 23. Tras el último ajuste de estilos se repitieron interfaz, E2E del asistente y pantallas, y se capturó la demo a 1366 y 390 px sin desborde ni errores de consola (el primer ajuste desbordaba el móvil y se corrigió).
- **Gemini real** (`gemini-3.5-flash-lite`, autorizado por el usuario, con su documento público de 26 páginas, 19 utilizables): saludo, ayuda, consejos, seguimiento, cronograma, algo que no está, tema ajeno y dosis; respuestas en 1,3 a 4,1 s. Los pasos de limpieza de la captación coinciden con la página citada.
- **Hallazgos corregidos:** una tabla de fórmulas de cloración del documento no se excluía (ahora sí, ver `s2e`); el modelo saludaba en cada respuesta; una vez atribuyó al documento ideas que no tiene («voluntariamente», «faenas», «sensibilización»); las viñetas en la misma línea hacían que verbos se ocultaran como nombres.
- **Riesgo que queda:** sin verificación frase por frase, el modelo puede volver a afirmar algo que el documento no dice. La muestra es pequeña y de un solo documento. Sin CI.
