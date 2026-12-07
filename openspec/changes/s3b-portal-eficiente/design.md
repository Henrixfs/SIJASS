# Design

## Context

Véase proposal.md. Línea base: prueba k6 del 2026-12-03 tras s3a (2.000 usuarios, p95 de lecturas 2,9 s, ~702 sol/s de promedio).

## Goals / Non-Goals

**Goals:** menos trabajo por visita del portal y por transacción, con la misma seguridad y la misma interfaz.

**Non-Goals:** cachear la autorización o el estado de cuenta; bajar el costo de `scrypt`; más máquinas; cambiar la forma de las rutas existentes.

## Decisions

1. **`GET /v1/portal/resumen`** devuelve `{ asociado: { nombre, estado }, saldoCentimos, periodoActual, cuotas, pagos }`, la unión exacta de las tres respuestas actuales, con el mismo caso de uso (`ConsultarPortal`, que ya lee de la réplica). Las rutas `saldo`, `cuotas` y `pagos` se conservan para clientes existentes. Alternativa: cachear el estado de cuenta entre las tres llamadas (descartada: más estado y riesgo de saldo atrasado).
2. **Contexto de filas en una sentencia:** `SELECT set_config('role', 'sijass_app', true), set_config('app.jass_id', $1, true), set_config('app.sistema', $2, true)`. `set_config('role', …, true)` equivale a `SET LOCAL ROLE`: vence con la transacción. Las expresiones de un `SELECT` se evalúan en orden, de modo que las variables quedan fijadas igual que antes. Las pruebas de aislamiento existentes (memoria y PostgreSQL) son la red de seguridad.
3. **Autorización en una consulta:** puerto nuevo `usuarios.buscarParaAutorizar(id)` que devuelve el usuario, su membresía activa (o ninguna) y el estado de su JASS, con un `LEFT JOIN`. Misma lógica de decisión, mismas respuestas.
4. **Tiempos HTTP:** `keepAliveTimeout = 65 s`, `headersTimeout = 66 s` (debe ser mayor). El balanceador de AWS usa 60 s de inactividad.

## Risks / Trade-offs

- Un cliente antiguo que siga pidiendo tres rutas no gana nada → la interfaz propia ya usa la nueva.
- Conexiones abiertas más tiempo → pocas (las del balanceador), sin costo apreciable.
- La consulta única de autorización depende de que la membresía activa sea única por usuario → ya lo garantiza el índice `membresia_usuario_activa_key`.

## Migration Plan

Sin migraciones. Se despliega como cualquier versión; retirar es volver a la anterior. Criterio de aceptación: repetir la prueba de 2.000 usuarios con el guion actualizado y comparar con la línea base; registrar también la CPU por contenedor.
