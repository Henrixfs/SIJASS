# Design

## Context

Véase proposal.md. La API es un monolito modular (ADR-001) con PostgreSQL y seguridad por filas (migración `0005`): cada transacción baja al rol `sijass_app` y fija la JASS con `set_config(..., true)`. En la demo de AWS hay dos máquinas detrás de un balanceador: A (API + PostgreSQL) y B (API).

## Goals / Non-Goals

**Goals:** quitar de la base principal la lectura más frecuente (el portal del asociado), sin perder frescura para quien escribe, sin depender de la réplica para funcionar y midiendo antes y después con el mismo escenario.

**Non-Goals:** réplicas con conmutación automática de la principal (*failover*), particionado, *sharding*, RDS, PgBouncer, leer de la réplica la autorización, el padrón, la caja o los reportes.

## Decisions

1. **Replicación física en *streaming* de PostgreSQL** (réplica en espera activa, *hot standby*). Copia exacta de la principal, incluidos roles, políticas de seguridad por filas y migraciones; no admite escrituras. Alternativas: replicación lógica (se descarta: no copia roles ni esquema y exige publicar tabla por tabla); RDS con réplica (se descarta para la demo: costo adicional y migrar la base de la máquina A antes de la exposición).
2. **Solo el portal del asociado lee de la réplica.** Es la lectura más numerosa (un piloto tiene cientos de asociados y pocos operadores) y el asociado no escribe nada que luego lea en el portal, así que el retraso de la réplica (milisegundos) no se nota. La **autorización** de cada solicitud sigue en la principal: desactivar una cuenta o suspender una JASS debe surtir efecto de inmediato. El **personal** (padrón, caja, cobros) sigue en la principal: después de un cobro debe ver el saldo nuevo.
3. **Puerto opcional `unidadDeLectura`** en las dependencias de acceso. Los casos de uso que la usan lo hacen por una función `paraLeer(d)` que devuelve la unidad de lectura o, si no hay, la principal. Los demás casos no cambian.
4. **Transacción `READ ONLY`** en la unidad de lectura: aunque la réplica apunte por error a la principal, ningún caso de lectura puede escribir. Esto también permite probarlo en CI con una sola base.
5. **Respaldo en la principal:** si la réplica falla por conexión (códigos de clase `08`, `57P01`–`57P03`, errores de red) o por conflicto de recuperación (`40001`), la lectura se repite en la principal; es segura porque no escribe. Tras un fallo, la réplica se omite durante 15 s (cortocircuito) para no sumar esperas. Los errores de negocio y de permisos no se reintentan. El pool de la réplica tiene un límite de conexión de 2 s.
6. **`DB_POOL_MAX`** entero de 1 a 200 (por defecto 10), igual para los dos pools. Con dos API y réplica, 2 × 2 × N conexiones deben caber en `max_connections` (100 por defecto): se documenta usar como máximo 20 en la demo.
7. **Ningún error repite direcciones ni claves**; el aviso de respaldo se registra una vez por cortocircuito, sin datos de la solicitud.

## Risks / Trade-offs

- **Retraso de la réplica:** asíncrona; un pago confirmado puede tardar milisegundos en verse en el portal → aceptable para el asociado (no lo provocó él); el personal lee de la principal.
- **Réplica caída:** las lecturas vuelven solas a la principal → rendimiento como antes, sin errores.
- **Principal caída:** la réplica no la reemplaza (no hay *failover*); las escrituras fallan como hoy → límite conocido, documentado en ADR-021.
- **La autorización sigue cargando la principal** en cada solicitud → es el precio de revocar al instante.
- **Más conexiones** → limitadas por `DB_POOL_MAX`.

## Migration Plan

Sin migraciones. Activación: crear la réplica y definir `DATABASE_URL_LECTURA` en cada API. Retirada: quitar la variable (sin pérdida de datos). En la demo: réplica en la máquina B con usuario de replicación propio y acceso solo por la red privada; copia de seguridad de la base antes de tocar la configuración de la principal. Criterio de aceptación: repetir la prueba de 2.000 usuarios del portal y comparar p95, rendimiento y CPU de A y B con la línea base del 2026-12-03.
