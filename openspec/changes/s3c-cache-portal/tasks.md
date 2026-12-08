# Tasks

## 1. Código

- [x] 1.1 `ReutilizacionEnCache<T>` común; el listado del padrón la usa sin cambiar su comportamiento ni sus pruebas.
- [x] 1.2 `ConsultarPortal` reutiliza el estado de cuenta con clave JASS, asociado, mes y marca, y vencimiento de 10 minutos.
- [x] 1.3 Pruebas en memoria: reutilización, simultáneas, pago y reversa, cuotas nuevas, baja, cambio de mes, aislamiento, permiso, entrada dañada o ajena, caché caída.
- [x] 1.4 Pruebas con PostgreSQL y Redis reales: reutilización con vencimiento, pago visible, Redis caído.

## 2. Demo en AWS

- [x] 2.1 ElastiCache `cache.t4g.micro` con cifrado en tránsito, clave de acceso y acceso solo desde las máquinas; `REDIS_URL` en las dos sin mostrar la clave.
- [x] 2.2 Desplegar y comprobar que el padrón y el portal reutilizan desde ElastiCache.

## 3. Evidencia

- [x] 3.1 Lint, compilación, unitarias con cobertura, integración (incluidas réplica y caché) e interfaz.
- [x] 3.2 Medir 2.000 usuarios del portal en AWS y documentar con la advertencia de la tasa de aciertos.
- [x] 3.3 ADR, análisis de BD, matriz y validación OpenSpec.
