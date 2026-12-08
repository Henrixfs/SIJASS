# Proposal

## Why

La medición de `s3c` (2026-12-07) mostró que la caché acierta el 98 % pero el servidor responde igual: mediana de 16–34 ms y p95 de 1,7 s con 2.000 usuarios. Esa forma (mediana baja, cola alta) es una **cola de espera**. Cada máquina de la demo (`c7i-flex.large`) tiene 2 CPU, pero la API corre en **un solo proceso Node**, que ejecuta su código en un hilo: la máquina B, cuya base casi no trabaja con la caché, llegó al 49 % de CPU, es decir, una CPU llena y la otra libre. Además, cada solicitud autenticada abre una transacción solo para autorizar: 4 viajes a la base principal (`BEGIN`, contexto, consulta, `COMMIT`) que consumen CPU de ese mismo hilo.

## What Changes

- La API puede arrancar **un proceso por CPU** con el módulo `cluster` de Node (`API_PROCESOS`: un entero o `auto`; por defecto 1, como hoy). Un proceso principal reparte el puerto, reemplaza a un proceso que cae después de arrancar, detiene todo si uno no logra arrancar y reenvía el apagado.
- La **autorización** de cada solicitud lee cuenta, membresía activa y estado de la JASS en **una sola sentencia sin transacción** (1 viaje en lugar de 4). Sigue leyendo la base en cada solicitud.
- En la demo: `API_PROCESOS=2` y `DB_POOL_MAX=10` por proceso, para que el total de conexiones no cambie.

Sin cambios en la interfaz, el esquema, las rutas ni `scrypt`.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `rendimiento-portal`: la autorización pasa de «una consulta» a «una sentencia sin transacción» y se añade el uso de todas las CPU de la máquina.

## Impact

- Código: `api/main.ts`, `api/config.ts`, `api/procesos.ts` (nuevo), `aplicacion/acceso` (autorización), `infraestructura/postgres` (lectura de autorización).
- Límites en memoria (intentos de ingreso por origen, topes del asistente) pasan a contarse por proceso.
- ADR-017: excepción documentada para la sentencia de autorización.
