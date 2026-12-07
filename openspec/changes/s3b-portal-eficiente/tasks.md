# Tasks

## 1. API

- [x] 1.1 `GET /v1/portal/resumen`, contrato OpenAPI y Postman; probar contenido igual a las tres rutas, permisos y aislamiento.
- [x] 1.2 Contexto de filas en una sentencia; probar con las baterías de aislamiento.
- [x] 1.3 Autorización en una consulta (memoria y PostgreSQL); probar cuenta desactivada, sin membresía, JASS suspendida y plataforma.
- [x] 1.4 `keepAliveTimeout` 65 s y `headersTimeout` 66 s; probar los valores.

## 2. Interfaz

- [x] 2.1 El portal usa el resumen (una solicitud); actualizar sus pruebas y las E2E sin cambiar la vista.

## 3. Evidencia

- [x] 3.1 Lint, compilación, unitarias con cobertura, integración, interfaz y E2E.
- [x] 3.2 Guion k6 del portal con el resumen; medir 2.000 usuarios en AWS con CPU por contenedor y comparar con la línea base. (2026-12-07: 419 visitas/s, p95 1,85 s, 0,001 % fallos; CPU por máquina en promedios de 5 min, no por contenedor: ver análisis §10.)
- [x] 3.3 Análisis de BD, matriz y validación OpenSpec.
