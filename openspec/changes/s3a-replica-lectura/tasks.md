# Tasks

## 1. Configuración

- [x] 1.1 Leer `DATABASE_URL_LECTURA` y `DB_POOL_MAX` con validación y errores sin valores; probar ausencia, valores válidos e inválidos.

## 2. Lectura en la réplica

- [x] 2.1 Unidad de trabajo de acceso con transacción de solo lectura; probar que una escritura se rechaza.
- [x] 2.2 Unidad de lectura con respaldo en la principal y cortocircuito; probar conexión rechazada, conflicto de recuperación, error de negocio y vuelta a la réplica.
- [x] 2.3 Puerto opcional `unidadDeLectura` y uso en el portal; probar que sin réplica nada cambia y que la autorización y el personal siguen en la principal.
- [x] 2.4 Composición: segundo pool, tamaño configurable y cierre ordenado.

## 3. Entorno

- [x] 3.1 Compose de desarrollo con réplica real y paso de CI que ejecuta la integración del portal contra una réplica de solo lectura.
- [x] 3.2 Réplica en la máquina B de la demo de AWS, por la red privada, con copia de seguridad previa; definir `DATABASE_URL_LECTURA` y `DB_POOL_MAX` en ambas API.

## 4. Evidencia

- [ ] 4.1 Lint, compilación, unitarias con cobertura e integración completa.
- [x] 4.2 Repetir la prueba k6 de 2.000 usuarios del portal y comparar con la línea base del 2026-12-03 (p95, rendimiento, CPU de A y B).
- [x] 4.3 ADR-021, análisis de BD, matriz de cumplimiento (C08, C09, C13) y guía de despliegue; verificador documental y `openspec validate s3a-replica-lectura --strict`.

## Workflow follow-up

- Archivar únicamente tras implementación completa, validación y autorización expresa.

## Evidencia local (2026-12-03)

- Línea base sobre `main` (`d19d766`, CI 46580565863): 686 unitarias y 489 de integración.
- Con el cambio: lint correcto; `npm run test:cobertura` 699 de 699 (núcleo 98,69 % de líneas y 93,4 % de ramas; `lectura-con-respaldo.ts` al 100 %); integración 493 de 493; `npm run test:integration:replica` 5 de 5 contra una réplica en streaming creada con `scripts/replica-lectura.sh` (PostgreSQL 16 en Docker).
- Verificador documental y `openspec validate s3a-replica-lectura --strict`: correctos.

## Demo de AWS (2026-12-03, tarea 3.2)

- Copia previa de la base: `/var/backups/sijass/antes-replica-20261203T1817Z.dump` en la máquina A (21 tablas con datos).
- Réplica `sijass-db-replica` en la máquina B, en streaming desde la A (`pg_stat_replication`: `streaming`, `async`, retraso de 2 ms); ranura `sijass_b` con tope de 1 GB.
- Las dos API alcanzan la réplica por la red privada con su usuario (`pg_is_in_recovery() = t`); `DATABASE_URL_LECTURA` y `DB_POOL_MAX=20` en `/etc/sijass/api.env` de ambas. Surte efecto con la primera versión desplegada que incluya este cambio.

## Evidencia de CI y medición (2026-12-03)

- [PR #24](https://github.com/Henrixfs/SIJASS/pull/24), commit `f0a9b02`: 14 comprobaciones en verde; en el job de integración, 493 de 493, 4 con Redis y **5 de 5 contra una réplica real** creada con `scripts/replica-lectura.sh`.
- Fusión `a0ab9b2`; el CI de `main` (ejecución 47229072551) desplegó en las dos máquinas, que arrancan con «lecturas del portal en la réplica» y pools de 20.
- k6, 2.000 usuarios del portal: solicitudes por segundo 391 → 702; p95 de lecturas 6,6 → 2,9 s; mediana 1,13 → 0,43 s; fallos 0,01 % en ambas; CPU de B 26 → 50 % (picos de ~95 % en las dos). Detalle en `docs/07-evaluacion-final/analisis-bd-y-cache.md` §9.
