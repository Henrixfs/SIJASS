# Design

## Context

Con la caché (`s3c`) una visita al portal hace la autorización (transacción en la principal, 4 viajes), la marca de versión (transacción en la réplica, 4 viajes) y un `GET` a Redis. Node procesa cada respuesta de la base y de Redis en su único hilo; con 2.000 usuarios ese hilo se llena antes que la máquina.

## Goals / Non-Goals

**Goals:** usar las 2 CPU de cada máquina; quitar viajes a la base en la autorización sin cachearla.

**Non-Goals:** más máquinas o Auto Scaling; cambiar `scrypt`; mover los límites en memoria a Redis.

## Decisions

### D1. `cluster` dentro del mismo contenedor
`API_PROCESOS` (entero de 1 a 32 o `auto` = CPU disponibles; por defecto 1). Con más de 1, el proceso principal no conecta a la base ni a Redis: solo arranca los procesos de trabajo, que comparten el puerto (reparto del sistema operativo). Así el despliegue no cambia: mismo contenedor, mismo puerto, misma salud del balanceador.
**Alternativas:** dos contenedores por máquina en puertos distintos (exige cambiar el balanceador y `en-maquina.sh`); máquinas más grandes (más costo sin usar lo que ya hay).

### D2. Supervisión
- Un proceso que cae **después** de escuchar se reemplaza.
- Si uno cae **antes** de escuchar (configuración inválida, base inalcanzable), el principal detiene a los demás y sale con código 1: el contenedor queda como hoy ante un arranque fallido y el despliegue lo detecta.
- `SIGTERM`/`SIGINT` al principal se reenvían a cada proceso, que cierra como hoy; el principal sale cuando terminan todos.

### D3. Autorización en una sentencia
La lectura de cuenta, membresía activa y estado de la JASS se envía con `pool.query`, sin `BEGIN`, sin `SET LOCAL ROLE` y sin contexto: 1 viaje. Corre con el usuario de la conexión (propietario de las tablas), que no está sujeto a la seguridad por filas (no se usa `FORCE`). Es **equivalente** a la consulta en modo sistema que se hacía antes: en ese modo la política de `membresia` ya deja ver todas las filas, y `usuario` y `jass` no tienen políticas. La consulta filtra por el identificador del token y devuelve solo esa cuenta.
**Excepción a ADR-017:** es la única sentencia de la API fuera del rol `sijass_app`; queda en un solo lugar con su prueba.
**Alternativas:** caché de la autorización (descartada: una baja debe surtir efecto al instante); función `SECURITY DEFINER` (mismo efecto con más piezas); *pipelining* (exige cambiar de cliente de PostgreSQL).

### D4. Conexiones
Cada proceso tiene sus pools; en la demo `DB_POOL_MAX=10` × 2 procesos = 20 por máquina y base, igual que hoy.

## Risks / Trade-offs

- Límites en memoria (intentos de ingreso por origen, topes del asistente) se cuentan por proceso: con 2 procesos y 2 máquinas, hasta 4 veces el límite. Ya eran por máquina y, detrás de CloudFront, el «origen» no identifica al usuario. El bloqueo por cuenta está en la base y no cambia.
- En la máquina A, los dos procesos compiten por CPU con PostgreSQL principal.
- La coalescencia de cálculos de la caché es por proceso: con 2 procesos puede haber hasta 2 cálculos simultáneos de la misma clave.
