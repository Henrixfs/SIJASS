# Design

## Context

`ConsultarPortal` arma el estado de cuenta en la réplica (`s3a`): busca el asociado, sus cuotas y sus pagos, y calcula saldo y vistas. El resultado depende solo de esas filas y del mes vigente (`periodoActual`); ninguna vista depende del día. La migración `0007` mantiene una marca de versión por JASS que los disparadores cambian con cualquier escritura en `asociado`, `membresia`, `cuota` y `pago` (una reversa actualiza el pago).

## Goals / Non-Goals

**Goals:** reutilizar el estado de cuenta del portal sin que un asociado vea nunca un dato anterior a su última escritura confirmada; activar la caché en la demo de AWS.

**Non-Goals:** cachear la autorización, el ingreso o las consultas del personal distintas del listado; invalidar por asociado (la marca es por JASS); alta disponibilidad de Redis.

## Decisions

### D1. Misma marca que el padrón
La clave es `sijass:portal:f1:{jass}:{asociado}:{periodo}:{marca}`. Primero se lee la marca y después los datos, así que lo guardado bajo una marca nunca es más antiguo que ella. Una escritura en la JASS cambia la marca y vuelve a calcular el portal de sus asociados: costo aceptable (en la prueba de carga no hay escrituras; en una JASS real, pocas por día) a cambio de no necesitar disparadores nuevos ni migraciones.
**Alternativa descartada:** marca por asociado; exige una migración y disparadores nuevos para ganar poco.

### D2. Marca y datos en la unidad de lectura
La marca se lee en la misma unidad que el cálculo (réplica con respaldo en la principal). Si la réplica va atrasada, la marca también: el portal muestra lo mismo que mostraría sin caché.

### D3. Vencimiento de 10 minutos
La marca y el mes ya garantizan la frescura; el vencimiento solo limita la memoria usada por asociados que no vuelven.

### D4. Un componente común
`ReutilizacionEnCache<T>` reúne lo que el padrón ya hacía: leer, validar la forma de lo guardado, calcular una sola vez por clave entre solicitudes simultáneas, guardar con vencimiento y no fallar nunca por la caché. El padrón y el portal solo aportan su clave, su vencimiento y su validación.

### D5. Defensa adicional
Aunque la clave ya lleva el asociado, el portal descarta lo guardado si el asociado del resultado no es el del actor.

### D6. ElastiCache en la demo
Un nodo `cache.t4g.micro` (Valkey) en la VPC de la demo, cifrado en tránsito (`rediss://`), sin acceso público, con entrada al puerto 6379 solo desde el grupo de seguridad de las máquinas y con clave de acceso (AUTH), como pide el README para Redis fuera de desarrollo. La clave se genera al crearlo y se escribe solo en `/etc/sijass/api.env` de las máquinas, sin mostrarla. Se borra cuando termine la demostración.

## Risks / Trade-offs

- La prueba k6 favorece a la caché: cada usuario recarga su portal cada 1–3 s sin escrituras, así que casi todo se sirve desde Redis. Una familia real visita el portal pocas veces al mes. La medición se informa con esta advertencia.
- Redis añade un viaje de red por visita; con Redis caído, cada orden espera como máximo 250 ms y la solicitud sigue sin caché.
- Una escritura invalida el portal de toda la JASS (D1).
