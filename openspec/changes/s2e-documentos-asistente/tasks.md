# Tasks

## 1. Persistencia y dominio

- [x] 1.1 Migración `0008` y repositorios de memoria y PostgreSQL; probar aplicar, revertir, reaplicar y aislamiento por filas.
- [x] 1.2 Dominio: paginado de texto, páginas utilizables, límites y estado `cargado`; pruebas.

## 2. Casos de uso y API

- [x] 2.1 Extractor de PDF y TXT; pruebas con documentos generados, dañados y sin texto.
- [x] 2.2 Cargar, listar y eliminar con permisos, confirmación, topes y auditoría; batería en memoria y PostgreSQL.
- [x] 2.3 Asistente con la base de la JASS y respaldo al corpus; pruebas con proveedor falso de qué páginas salen.
- [x] 2.4 Rutas HTTP, contrato OpenAPI y colección; pruebas de 401, 403, 409, 413, 415 y 422.

## 3. Interfaz

- [x] 3.1 Biblioteca con carga, confirmación y eliminación; pruebas de componente, lint y compilación.

## 4. Evidencia

- [x] 4.1 Todas las suites locales y E2E del flujo de carga; registrar resultados aquí.
- [x] 4.2 Revisión en navegador; ADR-020, plan de pruebas, matriz y guías; verificador documental y validación estricta.
- [x] 4.3 Prueba con Gemini real, solo con autorización del usuario (hecha por la conversación de `s2f`, con un documento público suyo en lugar de uno ficticio).

## Workflow follow-up

- Commit, push, PR, fusión y archivado solo con permiso del usuario.

## Evidencia local (2026-11-30)

Base: `main` en `c2b1609`, en una copia de trabajo aparte. Base de datos: **PostgreSQL 18** desechable (CI usa 16; Docker no arrancaba en la máquina).

- Lint y compilación correctos; unitarias 665 de 665 (cobertura del núcleo: 98,6 % de líneas y 93,0 % de ramas, medida antes de actualizar la prueba que cuenta las rutas).
- Integración 478 de 478; migración `0008` aplicada, revertida y reaplicada.
- Interfaz: lint, 183 pruebas y compilación; E2E 16 de 16 (incluida la carga de un PDF) y pruebas de pantallas 23 de 23. Tras el último ajuste del panel «Biblioteca» se repitieron interfaz, el E2E del asistente (3 de 3) y las pantallas.
- Revisión en navegador a 1366 px y 375 px: sin desplazamiento horizontal ni errores en consola.
- `verificar-docs.mjs` y `openspec validate s2e-documentos-asistente --strict` correctos.
- **No verificado:** Gemini real con documentos cargados (tarea 4.3: calidad de las respuestas, demora y descarte con PDF reales), documentos reales grandes, CI e imagen del contenedor.
- **Posterior (2026-11-30):** al probar un manual real, la página con fórmulas de cloración no se excluía; se añadió la detección de cantidades y ppm.
