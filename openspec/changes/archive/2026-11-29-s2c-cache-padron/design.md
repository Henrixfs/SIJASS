# Design

## Context

`ListarAsociados` hace cuatro consultas por JASS y calcula los saldos en memoria. El saldo depende de los datos y del **mes vigente** en Lima. La autorización lee la membresía en cada solicitud y así debe seguir. Véase proposal.md.

## Goals / Non-Goals

**Goals:** bajar el costo de repetir el listado sin mostrar nunca un saldo atrasado, sin mezclar JASS y sin que Redis sea necesario para funcionar.

**Non-Goals:** cachear autorización, sesiones, portal, estado de cuenta, pagos o idempotencia; colas; mover el límite de intentos a Redis; paginar el padrón; cambiar el contrato REST.

## Decisions

1. **Caché por consulta previa (*cache-aside*) dentro del caso de uso**, después de exigir el permiso. Puerto `CacheTexto` en el dominio; adaptador Redis en infraestructura. Alternativa: caché HTTP o en el controlador; se descarta porque quedaría antes de la autorización o fuera de la aplicación.
2. **Marca de versión en PostgreSQL** (`version_padron`, un UUID por JASS). Un disparador de restricción **diferido** en `asociado`, `membresia`, `cuota` y `pago` la cambia al confirmar, en la misma transacción. Así ningún camino de escritura puede olvidar la invalidación y el cambio y la marca se ven a la vez. Alternativas: borrar claves desde la aplicación (se descarta: un camino olvidado o un fallo de Redis tras confirmar dejaría un saldo viejo); solo tiempo de vida (se descarta: saldo atrasado tras un pago); contador entero (se descarta: al restaurar un respaldo o revertir la migración repetiría números ya usados).
3. **Diferido hasta confirmar** para que el bloqueo de la fila de versión se tome al final de la transacción: las escrituras de una JASS se ordenan solo en ese instante y no se crean ciclos de bloqueo con las filas que cada operación ya tiene.
4. La función del disparador es `SECURITY DEFINER` y la aplicación solo puede **leer** `version_padron`, con seguridad por filas por JASS.
5. **Clave** `sijass:padron:f1:<jass>:<periodo>:<marca>`. `f1` es la versión del formato guardado; se incrementa si cambia la forma del listado. El mes en la clave cubre el cambio de saldo sin escrituras.
6. **Orden de lectura:** primero la marca, después los datos. Lo guardado bajo una marca nunca es más antiguo que ella.
7. **Una sola recomputación por clave** en cada proceso: las solicitudes simultáneas esperan la misma promesa.
8. **Opcional y tolerante a fallos:** sin `REDIS_URL` no se consulta la marca ni se usa caché. El adaptador no lanza: sin conexión responde de inmediato y cada orden tiene un límite de 250 ms. La API arranca aunque Redis esté caído y la sonda de salud no depende de él.
9. **Datos personales:** el listado contiene nombres, DNI y saldos. Redis exige clave fuera del desarrollo, no se publica a Internet, no guarda en disco, limita su memoria (`allkeys-lru`) y cada entrada vence en una hora. No se registran direcciones ni contenido.

## Risks / Trade-offs

- Cada lectura con caché hace una consulta pequeña más (la marca) → es el precio de no servir datos atrasados.
- En un fallo de caché se suma el costo de serializar y guardar → medir antes y después.
- Con muchas escrituras la tasa de aciertos baja → medir también con pagos simultáneos.
- Una tabla nueva que afecte al listado necesitaría su disparador → queda anotado en ADR-018 y cubierto por pruebas de cada camino actual.
- La recomputación única es por proceso → con varias instancias, cada una calcula como máximo una vez por clave.
- Paginar o calcular saldos en SQL podría reducir el costo sin Redis → alternativa vigente, no excluida por este cambio.

## Migration Plan

Migración `0007` aditiva y reversible; rellena la marca de las JASS existentes. Activación: definir `REDIS_URL`. Retirada: quitar `REDIS_URL` (sin pérdida de datos). Criterio de aceptación: en el escenario de 5 lectores, p95 del portal menor de 800 ms y ninguna prueba de frescura fallida; si no se cumple, no se activa.
