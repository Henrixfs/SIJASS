# Tasks

## 1. Persistencia

- [x] 1.1 Migración `0007` aditiva y reversible con la marca de versión por JASS y sus disparadores; probar aplicar, revertir y reaplicar.
- [x] 1.2 Leer la marca en los adaptadores de memoria y PostgreSQL; probar con la batería de contrato cada camino de escritura, la lectura sin cambios y la transacción revertida.

## 2. Caché

- [x] 2.1 Puerto de caché y uso en el listado con recomputación única; probar reutilización, cambio de mes, simultaneidad, permisos, aislamiento y contenido dañado.
- [x] 2.2 Adaptador Redis tolerante a fallos y configuración `REDIS_URL`; probar sin conexión, orden lenta y dirección inválida.

## 3. Entorno

- [x] 3.1 Redis opcional en los Compose de desarrollo y despliegue, y paso de CI con Redis real; probar de extremo a extremo con Redis activo y detenido.

## 4. Evidencia

- [x] 4.1 Ejecutar lint, compilación, unitarias con cobertura e integración completa; registrar resultados.
- [x] 4.2 Medir antes y después con el mismo escenario, incluyendo pagos simultáneos; registrar resultados y límites.
- [x] 4.3 Registrar ADR-018 y actualizar análisis de caché, modelo C4, trazabilidad, plan de pruebas, matriz de cumplimiento y guías; ejecutar el verificador documental y la validación estricta de OpenSpec.

## Workflow follow-up

- Archivar únicamente tras implementación completa, validación y autorización expresa.

## Evidencia local (2026-11-29)

- Línea base sobre `main`: lint y compilación correctos, 522 unitarias y 434 de integración.
- Con el cambio: lint y compilación; `npm run test:cobertura` 541 de 541; integración 441 de 441; `npm run test:integration:cache` 4 de 4 con Redis 7; E2E 15 de 15 con `REDIS_URL`; migración `0007` aplicada, revertida y reaplicada.
- Medición antes y después y costo de escritura: `docs/07-evaluacion-final/analisis-bd-y-cache.md`, §8.
- Verificador documental y `openspec validate s2c-cache-padron --strict`: correctos.
- Compose de despliegue: Redis del perfil `cache` arranca con clave como usuario `redis`, rechaza órdenes sin autenticar y no arranca sin clave. La imagen de la API no se reconstruyó.
- `generar-postman.mjs --verificar` falla en esta máquina solo por los finales de línea CRLF de la copia de trabajo (no se modificó el contrato); en CI pasa.

## Evidencia de CI (2026-11-29)

- [PR #18](https://github.com/Henrixfs/SIJASS/pull/18), commit `940481d`: 14 de 14 comprobaciones en verde (ejecuciones [46251638487](https://github.com/Henrixfs/SIJASS/actions/runs/46251638487) y [46251658728](https://github.com/Henrixfs/SIJASS/actions/runs/46251658728)).
- 541 unitarias en Node.js 22, 24 y 26; 441 de integración y 4 de `test:integration:cache` sin omisiones; 15 E2E; imagen del contenedor y documentación.
- No cubierto por CI: E2E e imagen con la caché activa, el perfil `cache` del Compose de despliegue y la medición de rendimiento.
