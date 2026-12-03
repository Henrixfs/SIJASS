# Proposal

## Why

La prueba de carga del 2026-12-03 contra la demo de AWS (k6, 2.000 usuarios del portal que ingresan y leen saldo, cuotas y pagos) terminó con 0,01 % de fallos, pero con p95 de 6,6 s en las lecturas, frente a la meta de 800 ms. El balanceador midió hasta 6,7 s dentro de las máquinas y el rendimiento se estancó en unas 450 solicitudes por segundo desde los 1.000 usuarios. La máquina A, que tiene la API y la única base PostgreSQL, llegó al 70 % de CPU de promedio (picos de 91 %), mientras la B, que solo tiene la API, se quedó en 26 %. Cada API, además, usa un pool fijo de 10 conexiones. La base de datos es el punto que no escala: todo, lecturas y escrituras, pasa por una sola instancia.

## What Changes

- **Réplica de lectura opcional** (`DATABASE_URL_LECTURA`): las consultas del portal del asociado (saldo, cuotas y pagos), que son las más numerosas, se leen de una réplica de PostgreSQL en transacciones de **solo lectura**. Sin la variable, la API se comporta exactamente como antes.
- **Respaldo automático:** si la réplica no responde o cancela una consulta, la misma lectura se repite en la base principal y la solicitud no falla; la réplica se deja de usar unos segundos antes de volver a probarla.
- **Tamaño del pool configurable** (`DB_POOL_MAX`, por defecto 10) para la base principal y para la réplica.
- Todo lo que escribe, la autorización de cada solicitud y las pantallas del personal (padrón, caja, cobros) siguen en la base principal: nunca se muestra un dato anterior a una escritura propia ni se acepta una cuenta recién desactivada.
- ADR-021 y un Compose con réplica real para desarrollo y pruebas.

Sin cambios en el contrato REST, la interfaz, las migraciones ni los datos.

## Capabilities

### New Capabilities

- `replica-lectura`: reparto de las lecturas del portal hacia una réplica, su respaldo en la base principal y el tamaño configurable de los pools.

### Modified Capabilities

Ninguna: `portal-asociado`, `acceso-por-perfiles` y `aislamiento-multi-jass` conservan sus requisitos (la seguridad por filas se aplica igual en la réplica).

## Impact

Configuración y composición de la API, unidad de trabajo de acceso, el caso de uso del portal, Docker Compose, CI, el despliegue de la demo en AWS (un PostgreSQL réplica en la máquina B) y documentación. Aporta a C08, C09 y C13, sin declarar criterios cumplidos antes de medir.
