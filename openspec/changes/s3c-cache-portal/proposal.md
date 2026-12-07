# Proposal

## Why

Tras `s3b` la demo de AWS atiende 419 visitas al portal por segundo con 2.000 usuarios y un p95 de 1,85 s. Cada visita todavía arma el estado de cuenta del asociado en la base (asociado, cuotas y pagos) aunque nada haya cambiado desde la visita anterior. Además, la caché del padrón (`s2c`, ADR-018) existe en el código pero nunca se ha activado en un despliegue: el criterio C11 sigue con evidencia solo local.

## What Changes

- El resumen del portal (`resumen`, `saldo`, `cuotas` y `pagos`) se reutiliza desde la caché opcional de Redis, con la misma técnica que el listado del padrón: la clave lleva la JASS, el asociado, el mes vigente y la marca de versión del padrón que PostgreSQL cambia con cada escritura. Nunca se borra nada; lo viejo deja de pedirse y vence a los 10 minutos.
- La reutilización del listado del padrón y la del portal comparten un único componente (lectura, cálculo compartido entre solicitudes simultáneas, validación de lo guardado).
- La demo de AWS usa un ElastiCache (un nodo `cache.t4g.micro`, cifrado en tránsito, con clave de acceso y accesible solo desde las dos máquinas) mediante `REDIS_URL`; la caché del padrón y la del portal quedan activas en el despliegue.

Sin cambios en la interfaz, en la autorización (sigue leyendo la base en cada solicitud), en el esquema de la base ni en las rutas.

## Capabilities

### New Capabilities

- `cache-portal`: reutilización del estado de cuenta del portal del asociado, fresca tras cualquier escritura y aislada por JASS y asociado.

### Modified Capabilities

Ninguna: `cache-padron`, `portal-asociado` y `rendimiento-portal` conservan sus requisitos.

## Impact

- Código: `aplicacion/padron` (componente común de reutilización, `ConsultarPortal`).
- Infraestructura de la demo: ElastiCache, grupo de seguridad y `REDIS_URL` en `/etc/sijass/api.env` de las dos máquinas (fuera del repositorio).
- Costo: alrededor de USD 0,5 al día mientras exista el ElastiCache.
