# Tasks

## 1. Código

- [x] 1.1 `API_PROCESOS` en la configuración (entero de 1 a 32 o `auto`; por defecto 1) con pruebas.
- [x] 1.2 Supervisor de procesos (`api/procesos.ts`) con pruebas: arranque, reemplazo, arranque fallido, apagado.
- [x] 1.3 `main.ts` usa el supervisor cuando hay más de un proceso.
- [x] 1.4 Autorización en una sentencia (`LecturaAutorizacion` en PostgreSQL); las pruebas de integración la usan; prueba de igualdad con la lectura en transacción.

## 2. Demo en AWS

- [x] 2.1 `API_PROCESOS=2` y `DB_POOL_MAX=10` en las dos máquinas; desplegar y comprobar dos procesos sanos.
- [x] 2.2 Medir 2.000 usuarios con CPU por contenedor y comparar con `s3c`.

## 3. Evidencia

- [x] 3.1 Lint, compilación, unitarias con cobertura, integración (réplica y caché incluidas) e interfaz.
- [x] 3.2 ADR-017 (excepción), análisis de BD, matriz y validación OpenSpec.
- [ ] 3.3 Archivar `s3b-portal-eficiente` antes que este cambio: crea la especificación `rendimiento-portal` que este modifica.
