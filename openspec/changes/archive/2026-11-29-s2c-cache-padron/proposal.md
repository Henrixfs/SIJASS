# Proposal

## Why

El listado del padrón (`GET /v1/asociados`) recalcula el saldo de todos los asociados en cada solicitud. Una medición local del 2026-11-29 (2.000 asociados, un proceso de la API, portal a 10 solicitudes por segundo) mostró que, con 5 lecturas continuas del padrón, el p95 del portal pasa de 98 ms a 1.181 ms, por encima de los 800 ms que ADR-016 fija para reevaluar la caché. Es una prueba de esfuerzo, no carga real de un piloto: demuestra un riesgo.

## What Changes

- Caché **opcional** de servidor, en Redis, solo para el listado del padrón. Sin `REDIS_URL` la API se comporta exactamente como antes.
- Invalidación por una **marca de versión por JASS** que PostgreSQL cambia, mediante disparadores, en la misma transacción que modifica `asociado`, `membresia`, `cuota` o `pago`.
- Una sola recomputación simultánea por clave dentro de cada proceso.
- Si Redis no responde, la API calcula el listado desde PostgreSQL.
- ADR-018, que sustituye la exclusión de caché de servidor de ADR-009 y ADR-016 **solo** para este listado.

Sin cambios en el contrato REST ni en la interfaz. Sin colas, sin sesiones ni autorización en Redis.

## Capabilities

### New Capabilities

- `cache-padron`: reutilización segura del listado del padrón, su invalidación, su aislamiento por JASS y su funcionamiento sin caché.

### Modified Capabilities

Ninguna: `cuotas-y-pagos`, `acceso-por-perfiles` y `aislamiento-multi-jass` conservan sus requisitos.

## Impact

Aplicación (caso de uso del listado), puertos, adaptadores de memoria y PostgreSQL, un adaptador de Redis, la migración aditiva `0007`, una dependencia nueva (`redis`), Docker Compose, CI y documentación. Aporta a C04, C08, C09 y C11, sin declarar criterios cumplidos antes de comprobar evidencia.
