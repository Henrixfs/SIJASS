# Proposal

## Why

Con la réplica de lectura (s3a) la demo de AWS atiende ~926 solicitudes por segundo, pero con 2.000 usuarios del portal el p95 sigue en 2,9 s y las dos máquinas llegan a ~95 % de CPU. La revisión del código del 2026-12-07 encontró trabajo repetido en el camino del portal:

1. La pantalla del portal pide `/v1/portal/saldo`, `/cuotas` y `/pagos` a la vez, y **las tres rutas calculan el estado de cuenta completo**: cada visita autoriza tres veces y arma tres veces lo mismo (≈48 sentencias SQL donde bastan ≈8).
2. Cada transacción envía `BEGIN`, `SET LOCAL ROLE` y dos `set_config` por separado: 4 viajes a la base antes de la primera consulta útil, en **todas** las transacciones.
3. La autorización de cada solicitud hace tres consultas seguidas (usuario, membresía, JASS).
4. Node cierra las conexiones inactivas a los 5 s y el balanceador de AWS las reutiliza hasta 60 s: aparecen 502 sueltos.

## What Changes

- Ruta nueva `GET /v1/portal/resumen` con saldo, cuotas y pagos en una sola respuesta; la interfaz del portal la usa en lugar de las tres. Las tres rutas anteriores se conservan sin cambios.
- La seguridad por filas se prepara en **una sola sentencia** (`set_config('role', …)` y las variables de la JASS), con la misma semántica local a la transacción.
- La autorización lee usuario, membresía activa y estado de la JASS en **una sola consulta**; sigue leyendo la base en cada solicitud.
- El servidor HTTP mantiene las conexiones inactivas 65 s (más que el balanceador) y espera cabeceras 66 s.
- El guion k6 del portal imita a la página: ingreso y una lectura del resumen por vuelta.

Sin cambios visibles en la interfaz, sin migraciones, sin tocar los parámetros de `scrypt` ni cachear la autorización.

## Capabilities

### New Capabilities

- `rendimiento-portal`: resumen del portal en una solicitud, costo fijo por transacción y por autorización, y conexiones compatibles con el balanceador.

### Modified Capabilities

- `pruebas-de-carga`: el escenario del portal consulta `portal/resumen`, como la interfaz.

`portal-asociado`, `acceso-por-perfiles` y `aislamiento-multi-jass` conservan sus requisitos.

## Impact

API (controlador del portal, guardia, casos de autorización, repositorios PostgreSQL y de memoria, unidades de trabajo), contrato OpenAPI y colección Postman, pantalla del portal, guiones de carga y documentación. Aporta a C08, C09 y C13.
