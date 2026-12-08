# Análisis de la base de datos y de la estrategia de caché — SIJASS

**Estado:** análisis **medido en local** el 2026-11-25 (criterios C09 y C11; actividad 5 del Sprint 2). **No** es una medición del despliegue: no existe despliegue. Las cifras salen de PostgreSQL 16 y de la API en contenedores en una sola máquina de desarrollo (AMD Ryzen 7 5700U, 16 hilos, 14 GB de RAM, Docker Desktop con 16 CPU y 7 GB), con una JASS de carga de **2.000 asociados**, 6.000 cuotas y 666 pagos.

## 1. Datos y método

| Tabla | Filas | Tabla | Filas |
|---|---|---|---|
| `jass` | 1 | `cuota` | 6.000 |
| `usuario` | 2.001 | `pago` | 666 |
| `asociado` | 2.000 | `membresia` | 2.001 |

- La base se crea con las migraciones y se siembra con [`sembrar-carga.mjs`](../../tecnologia/siJASS-clean-architecture/scripts/sembrar-carga.mjs).
- Los planes se obtienen con `EXPLAIN (ANALYZE, BUFFERS)` ejecutado **con el rol de la aplicación** (`sijass_app`) y la JASS fijada, igual que hace la API en cada transacción, de modo que incluyen el costo de la seguridad por filas. Guion: [`analisis-bd.sql`](../../tecnologia/carga/analisis-bd.sql); salida completa: [`explain-2026-11-25.txt`](carga/explain-2026-11-25.txt).

## 2. Consultas de la ruta caliente

| Consulta (quién la usa) | Plan observado | Tiempo de ejecución |
|---|---|---|
| Usuario por DNI (inicio de sesión) | `Index Scan` en `usuario_documento_key` | 0,91 ms |
| Membresía activa del usuario (guardia, **en cada solicitud**) | `Index Scan` en `membresia_usuario_activa_key` (índice parcial) | 0,04 ms |
| Cuotas del asociado (portal) | `Index Scan` en `cuota_jass_asociado_idx (jass_id, asociado_id, periodo)` | 0,05 ms |
| Pagos del asociado (portal) | `Nested Loop`: índice de cuotas y `pago_jass_cuota_idx (jass_id, cuota_id)` | 0,12 ms |
| Padrón de la JASS (2.000 filas) | `Seq Scan` con filtro por JASS y ordenación en memoria (283 kB) | 2,84 ms |

- **Todas las consultas por clave usan índice** y los índices están encabezados por `jass_id`, como pide el diseño multi-JASS: la misma estructura sirve para el aislamiento y para el rendimiento.
- **La seguridad por filas no cuesta de forma apreciable:** aparece como un filtro o un `One-Time Filter` en el plan, con decenas de microsegundos. El aislamiento comprobado en la misma sesión: con otra JASS fijada la misma consulta devuelve **0** filas, con la propia **3**.
- El `Seq Scan` del padrón es correcto: la consulta devuelve toda la JASS (2.000 filas) y el planificador no gana nada con un índice.

## 3. Hallazgo: consultas por asociado en el padrón (corregido)

El listado del padrón calculaba el saldo de cada asociado con dos consultas por asociado (cuotas y pagos): el patrón «N + 1».

| | Consultas por solicitud | `GET /v1/asociados` con 2.000 asociados (mediana de 5) | Tamaño de la respuesta |
|---|---|---|---|
| Antes | 2 × N + 2 (≈ 4.000) | **13.703 ms** | 318.908 bytes |
| Después | 4 (una por tabla, por JASS) | **243 ms** | 318.908 bytes |

- **Corrección:** `listarPorJass` en los repositorios de cuotas y pagos (puerto, memoria y PostgreSQL) y el cálculo de saldos en memoria en [`ListarAsociados`](../../tecnologia/siJASS-clean-architecture/src/aplicacion/padron/padron.ts). Mejora de unas **56 veces** con la misma respuesta.
- **Garantía de equivalencia:** una prueba de contrato, sobre memoria y PostgreSQL, comprueba que el saldo del listado coincide con el del estado de cuenta individual de cada asociado ([`casos-padron.ts`](../../tecnologia/siJASS-clean-architecture/src/pruebas/contrato/casos-padron.ts)).
- El hallazgo salió de este análisis, no de una prueba funcional: con 20 asociados (el tamaño de las pruebas) el defecto no se nota. Una JASS de 500 familias habría esperado cerca de 3,4 s.

## 4. Conexiones y transacciones

- Pool de **10 conexiones** por proceso (`composicion.ts`). Cada lectura del portal usa **dos transacciones** (autorización y consulta) y, con la seguridad por filas, fija el rol y la JASS en cada una.
- Durante la rampa de carga (§7), observado con `docker stats` a unos 250 usuarios virtuales: la API a ~207 % de CPU y PostgreSQL a ~121 %. **Ninguna solicitud falló** hasta 2.000 usuarios; la latencia crece por cola. El límite parece estar en la CPU de un solo proceso Node.js y en el pool, no en las consultas (todas rápidas) [observación, no diagnóstico por perfilado].
- Candidatos a medir **antes** de afirmar mejoras: varias réplicas de la API detrás de un balanceador, reducir las consultas de autorización por solicitud, y el tamaño del pool.

## 5. Estrategia de caché (decisión: ADR-016)

| Nivel | Qué se cachea | Estado |
|---|---|---|
| Archivos estáticos de la interfaz | `/assets/*` con hash: `public, max-age=31536000, immutable` y `ETag` (304); `index.html`: `no-cache` | **Implementado y probado** (`s1e`) |
| Datos de referencia | `GET /v1/mediciones/catalogo` (métodos y unidad, iguales para todos): `private, max-age=300` con `ETag` | **Implementado y probado** (Sprint 2): el encabezado se fija tras autorizar, así que un 401 o un 403 siguen en `no-store`; `Vary: Authorization` |
| Respuestas con datos de personas | Saldos, cuotas, pagos, padrón, equipo: `Cache-Control: no-store` | **Decisión deliberada**: son datos personales y financieros; no deben quedar en el disco de un teléfono compartido |
| Caché de servidor (Redis) | Listado del padrón y estado de cuenta del portal, con `REDIS_URL` | **Opcional, implementada y medida en local** (`s2c`, ADR-018; §8); portal en `s3c` (ADR-022; §11) |

**Por qué no había caché de datos en el servidor (Sprint 2).** ADR-018 resuelve los puntos 2 y 3 solo para el padrón; el 1 sigue vigente:
1. La autorización lee la membresía **en cada solicitud** para que una desactivación o un restablecimiento de clave surtan efecto al instante (especificación `acceso-por-documento`). Una caché de esa lectura lo rompería.
2. Los saldos cambian con cada pago: una caché con tiempo de vida mostraría un saldo equivocado a la familia justo después de pagar.
3. Una caché en la memoria del proceso no es coherente entre réplicas, y Redis añade un componente que ADR-009 excluye mientras no haya una necesidad medida.
4. La necesidad real es baja: con 14 ms de mediana en lecturas a carga ligera, las consultas ya son rápidas. El cuello de botella medido es la CPU de un proceso, no la base de datos.

**Cuándo se reevaluaría** (criterios medibles): si con la carga real del piloto el p95 de lectura supera 800 ms, o si un reporte nuevo repite un cálculo caro. El primer candidato sería agregar una **caché de lectura por JASS con invalidación al confirmar cada transacción de esa JASS** (válida con una sola réplica), y solo después una caché compartida.

**Reevaluación (2026-11-29):** una prueba de esfuerzo local superó los 800 ms en el portal con 5 lecturas continuas del padrón. No es carga de un piloto, así que el criterio no se cumple en sentido estricto; aun así se implementó la caché del padrón de forma opcional (ADR-018, §8), con la invalidación hecha en la base para que sirva también con varias réplicas.

## 6. Crecimiento de la base de datos (propuesta, no implementada)

- **Hoy:** una sola instancia de PostgreSQL; claves e índices encabezados por `jass_id`; migraciones reversibles; respaldo **sin definir** (depende del servidor, ver [despliegue](../08-despliegue/despliegue-y-bloqueos.md)).
- **Siguiente paso medible:** `pg_stat_statements` en el piloto para ver las consultas reales; revisar el crecimiento de `evento_auditoria` (solo inserciones) y `pago`.
- **Si crece:** réplica de lectura (**implementada para el portal**, §9); particionado de `evento_auditoria` por fecha y, solo si una JASS gigante lo justifica, de `pago` por `jass_id`. El diseño ya aísla por `jass_id`, así que extraer una JASS a otra base sería un cambio de conexión, no de esquema.

## 7. Carga progresiva hasta 2.000 usuarios (local)

Resultado completo en [`carga/`](carga/) (archivo `local-2026-11-26-02-17-32.json`) y lectura en la [matriz de cumplimiento](matriz-cumplimiento.md#pruebas-de-carga-tras-s2a-resultado-local-2026-11-25) y en la [validación de atributos de calidad](validacion-atributos-de-calidad.md). Es una cifra **local**: no representa el despliegue.

## 8. Caché del listado del padrón (ADR-018)

**Medición local del 2026-11-29**, el mismo escenario con y sin caché, cada uno sobre una base recién sembrada con 2.000 asociados. Salida completa: [`carga/cache-padron-2026-11-29.txt`](carga/cache-padron-2026-11-29.txt); guion: [`medir-cache-padron.mjs`](../../tecnologia/carga/medir-cache-padron.mjs). Una «lectura continua» pide el padrón sin pausa, mientras el portal recibe 10 solicitudes por segundo.

| Lecturas continuas del padrón | Portal p95 sin caché | Portal p95 con caché | Padrón (mediana) sin → con | Padrones por segundo sin → con |
|---|---|---|---|---|
| 0 | 73 ms | 67 ms | — | — |
| 1 | 256 ms | 98 ms | 242 → 63 ms | 4,1 → 15,2 |
| 2 | 399 ms | 94 ms | 381 → 67 ms | 5,1 → 29,0 |
| 5 | **864 ms** | **124 ms** | 862 → 78 ms | 5,8 → 61,6 |
| 10 | 1.831 ms | 176 ms | 1.742 → 118 ms | 6,0 → 82,2 |
| 20 | 3.405 ms | 314 ms | 3.350 → 226 ms | 6,6 → 86,4 |
| 5, con pagos | 957 ms | 220 ms | 926 → 75 ms | 5,5 → 53,5 |

- **Criterio de aceptación cumplido en local:** con 5 lecturas continuas, el p95 del portal queda por debajo de 800 ms.
- **Frescura:** en el último escenario se registró cerca de un pago por segundo y se pidió el listado justo después de cada uno: **0 listados atrasados** de 25 con caché (13 sin ella; el que escribe espera cada listado y por eso paga menos). Con caché hubo 25 fallos de caché, uno por pago, y 585 aciertos. No hubo errores en ningún escenario.
- **Límites:** una sola corrida por escenario, en una máquina de desarrollo que comparte generador de carga, API y bases; es una prueba de esfuerzo, no carga de un piloto; con una sola réplica; los aciertos cuentan consultas a Redis, no solicitudes (las simultáneas comparten una). Otra corrida previa sin caché del mismo día dio 1.181 ms con 5 lecturas: las cifras varían entre corridas.
- **Costo de escritura:** 2.000 cuotas insertadas una a una en una transacción tardaron 5.892 ms con el disparador y 5.865 ms sin él (medianas de 5, alternadas): la diferencia queda dentro de la variación entre corridas.
- **No medido:** escrituras concurrentes de una misma JASS bajo carga real, varias réplicas, un despliegue, ni la alternativa de paginar o calcular saldos en SQL.
- **Verificación (local):** lint; 541 pruebas unitarias (núcleo: 98,35 % de líneas y 92,27 % de ramas); 441 de integración (434 antes del cambio, en la misma máquina); 4 con Redis real, incluida su caída y recuperación; 15 de extremo a extremo en navegador con la caché activa.
- **Verificación (CI, 2026-11-29):** 14 de 14 comprobaciones en verde en el [PR #18](https://github.com/Henrixfs/SIJASS/pull/18), commit `940481d` (ejecuciones [46251638487](https://github.com/Henrixfs/SIJASS/actions/runs/46251638487) y [46251658728](https://github.com/Henrixfs/SIJASS/actions/runs/46251658728)): 541 unitarias en Node.js 22, 24 y 26; 441 de integración; 4 con Redis real; 15 en navegador; imagen del contenedor y documentación. En CI las pruebas en navegador y la imagen corren **sin caché**; la medición de rendimiento es solo local.

## 9. Réplica de lectura (ADR-021)

**Problema medido (2026-12-03, AWS, antes del cambio).** k6 desde la PC del equipo contra la demo (CloudFront → balanceador → dos máquinas `c7i-flex.large`), 2.000 usuarios del portal en escalones de 500, 1.000, 1.500 y 2.000 (60 s cada uno), cada usuario con su propia cuenta, ingresa y lee saldo, cuotas y pagos con pausas de 1 a 3 s. Resultados en `resultados-carga/20261203-124913-portal-2000u/` (fuera del repositorio):

| | 100 usuarios | 2.000 usuarios |
|---|---|---|
| Solicitudes | 7.933 | 109.253 |
| Fallos | 0,3 % | 0,01 % |
| p95 de las lecturas | 421 ms | **6,6 s** |
| Respuesta medida por el balanceador (p95, minuto más cargado) | 0,13 s | 7,2 s |
| CPU de la máquina A (API + PostgreSQL), promedio de 5 min | — | 70 % (pico 91 %) |
| CPU de la máquina B (solo API) | — | 26 % (pico 34 %) |

El rendimiento se estancó en unas 450 solicitudes por segundo desde los 1.000 usuarios y la demora se produjo dentro de las máquinas. La B estaba ociosa porque sus consultas también iban a la base de la A.

**Cambio.** El portal lee de una réplica en la máquina B; las escrituras, la autorización y el personal siguen en la A; pools de 20 conexiones (`DB_POOL_MAX=20`). Diseño completo en `openspec/changes/s3a-replica-lectura/`. Desplegado el 2026-12-03 ([PR #24](https://github.com/Henrixfs/SIJASS/pull/24), versión `a0ab9b2`).

**Después (2026-12-03, mismo guion, mismas cuentas, mismos escalones).** Resultados en `resultados-carga/20261203-190048-portal-2000u/` (fuera del repositorio).

| Medida (2.000 usuarios, prueba completa) | Antes | Después | Cambio |
|---|---|---|---|
| Solicitudes atendidas | 109.253 | **193.953** | +78 % |
| Solicitudes por segundo (promedio) | 391 | **702** | +80 % |
| Rendimiento máximo (balanceador, por minuto) | ~28.000 (~465/s) | **~55.600 (~926/s)** | ×2 |
| Fallos | 0,01 % | 0,01 % | igual |
| Mediana de las lecturas | 1,13 s | **0,43 s** | −62 % |
| p95 de las lecturas | 6,6 s | **2,9 s** | −56 % |
| p95 del ingreso | 9,1 s | 7,2 s | −21 % |
| CPU de A, promedio de 5 min (pico) | 70 % (91 %) | 55 % (95 %) | |
| CPU de B, promedio de 5 min (pico) | 26 % (34 %) | **50 % (94 %)** | la B ya trabaja |

| Escalón (p95 medido por el balanceador, por minuto) | Antes | Después |
|---|---|---|
| ~500 usuarios | 0,75 s | **0,51 s** |
| ~1.000 usuarios | 2,9 s | **1,3 s** |
| ~1.500 usuarios | 4,4 s | **2,3 s** |
| ~2.000 usuarios | 6,6 s | 6,0 s |

- **Lectura:** la réplica duplicó lo que el sistema atiende y repartió la carga entre las dos máquinas; con el doble de solicitudes, la espera típica bajó a menos de la mitad. Hasta unos 500 usuarios simultáneos la meta de 800 ms se cumple; con 2.000 no.
- **Nuevo límite:** con 2.000 usuarios las **dos** máquinas llegan a picos de ~95 % de CPU. El cuello ya no es la base sino el cómputo de las API (incluido `scrypt` en cada ingreso). El siguiente paso es añadir réplicas de la API (escalamiento horizontal), no más bases.
- **Límites de la medición:** una corrida por escenario; k6 desde una PC en el Perú (la red añade unos 150 ms); la CPU de EC2 es promedio de 5 minutos con monitoreo básico; los minutos del balanceador no coinciden exactamente con los escalones (las dos corridas empezaron en segundos distintos del minuto).

## 10. Portal eficiente (s3b)

**Problema encontrado (revisión del código, 2026-12-07).** Con la réplica, el límite pasó a ser la CPU de las dos API. La causa estaba en el trabajo repetido por solicitud, no en la base:

| Hallazgo | Antes | Después |
|---|---|---|
| Una visita al portal | 3 solicitudes (`saldo`, `cuotas`, `pagos`); **cada una** autoriza y arma el estado de cuenta completo (≈48 sentencias SQL) | 1 solicitud `GET /v1/portal/resumen` (≈8 sentencias) |
| Contexto de seguridad por filas en cada transacción | 3 sentencias (`SET LOCAL ROLE` y dos `set_config`) | 1 sentencia con tres `set_config(…, true)` |
| Autorización de cada solicitud | 3 consultas (cuenta, membresía activa, JASS) | 1 consulta con `LEFT JOIN`; sigue leyendo la base en cada solicitud, así que una baja o una suspensión se aplica al instante |
| Conexiones ociosas | Node las cerraba a los 5 s y el balanceador las reutiliza hasta 60 s: causa probable de los pocos 502 | `keepAliveTimeout` 65 s y `headersTimeout` 66 s |

**No se cambió:** el costo de `scrypt` en el ingreso (bajarlo debilita las contraseñas) ni la autorización en caché (retrasaría las bajas). Las rutas `saldo`, `cuotas` y `pagos` siguen disponibles. La interfaz se ve igual: solo cambia la llamada.

**Pruebas (local).** Compilación y lint; 701 pruebas unitarias; 494 de integración contra PostgreSQL 16 (incluidas las de aislamiento por filas y una nueva de autorización: cuenta desactivada, plataforma, JASS suspendida); 5 contra una réplica real y 4 con Redis; 183 de la interfaz.

**Medición en AWS (2026-12-07, versión `58f7206`).** Mismo guion y escalones que §9 (500, 1.000, 1.500 y 2.000 usuarios, 60 s cada uno, cuentas propias, pausas de 1 a 3 s); cada visita al portal es ahora una solicitud `resumen`, como en la interfaz. Resultados en `resultados-carga/20261207-163814-portal-2000u/` (fuera del repositorio). Una visita trae lo mismo que antes las tres lecturas, por eso se comparan visitas y no solicitudes.

| Medida (2.000 usuarios, prueba completa) | Sin réplica (§9) | Con réplica (§9) | **Con s3b** |
|---|---|---|---|
| Visitas al portal atendidas | 35.752 | 63.982 | **112.622** |
| Visitas por segundo (promedio) | 128 | 231 | **419** (×1,8) |
| Fallos | 0,01 % | 0,01 % | **0,001 %** (1 de 114.622) |
| Mediana de la lectura | 1,13 s | 0,43 s | **0,27 s** |
| p95 de la lectura | 6,6 s | 2,9 s | **1,85 s** |
| p99 de la lectura | 10,2 s | 6,8 s | **4,1 s** |
| p95 del ingreso | 9,1 s | 7,2 s | **2,0 s** |
| CPU de A, promedio de 5 min (máximo) | 70 % (91 %) | 55 % (95 %) | **46 % (65 %)** |
| CPU de B, promedio de 5 min (máximo) | 26 % (34 %) | 50 % (94 %) | **44 % (63 %)** |

| Minuto (balanceador) | Solicitudes | p95 de respuesta del servidor |
|---|---|---|
| Primer escalón (~500 usuarios, parcial) | 3.474 | 0,46 s |
| ~500 → 1.000 usuarios | 15.963 | 0,67 s |
| ~1.000 → 1.500 usuarios | 27.096 | 1,03 s |
| ~1.500 → 2.000 usuarios | 36.493 | 1,70 s |

- **Lectura:** con el mismo equipo, el sistema atiende 1,8 veces más visitas que con la réplica sola (3,3 veces más que sin ella), con menos de la mitad de espera en el ingreso y sin 502 (cero errores 5XX del balanceador). Las dos máquinas ya no se saturan: el pico de CPU bajó de ~95 % a ~65 %, así que queda margen.
- **Meta de 800 ms:** el p95 completo (1,85 s) aún la supera; según el balanceador, el servidor responde por debajo de 0,8 s hasta ~1.000 usuarios simultáneos (antes ~500). El resto de la espera es red (k6 desde el Perú hacia São Paulo, ~150 ms) y la cola en los minutos de 2.000.
- **Límites:** una sola corrida; CPU de EC2 en promedios de 5 minutos (monitoreo básico); no se midió la CPU por contenedor; los minutos del balanceador no coinciden exactamente con los escalones y el último minuto de CloudWatch quedó incompleto, por eso no se cita.

## 11. Caché del portal y ElastiCache (s3c, ADR-022)

**Cambio.** El estado de cuenta del portal se reutiliza desde Redis con la misma marca de versión que el listado del padrón (§8): la clave lleva la JASS, el asociado, el mes y la marca, que PostgreSQL cambia con cualquier pago, reversa, cuota, alta o baja. Una visita con caché hace la autorización (igual que antes), una consulta pequeña para la marca y una lectura de Redis, en lugar de armar el estado de cuenta (~8 sentencias). La autorización sigue sin caché.

**Pruebas (local).** 9 pruebas nuevas en memoria (reutilización, visitas simultáneas, pago y reversa, cuotas nuevas, baja, cambio de mes, aislamiento por asociado, permiso, entrada dañada o ajena, caché caída) y 2 con PostgreSQL y Redis reales (entrada de 10 minutos por asociado y pago visible en la visita siguiente). Dos mutaciones del código (clave sin marca y sin comprobar el asociado) hacen fallar las pruebas.

**Advertencia sobre la medición.** En la prueba k6 cada usuario recarga su portal cada 1–3 s y nadie escribe, así que casi todas las visitas salen de Redis. Una familia real entra pocas veces al mes y cualquier cobro en su JASS vuelve a calcular el portal: en uso real la tasa de aciertos será baja. La cifra de AWS mide el techo de la caché, no el beneficio esperado en un piloto.

**Despliegue (2026-12-07, versión `3310974`).** ElastiCache `sijass-demo-cache`: Valkey 9.1, un nodo `cache.t4g.micro`, cifrado en tránsito y en reposo, clave de acceso guardada como parámetro cifrado y escrita solo en `/etc/sijass/api.env` de las dos máquinas, sin acceso público y con el puerto 6379 abierto solo al grupo de seguridad de la aplicación. Las dos API conectan (PING por TLS con clave) y la caché del padrón y la del portal quedan activas.

**Medición en AWS (mismo guion de 2.000 usuarios que §10).** Resultados en `resultados-carga/20261207-192147-portal-2000u/` (fuera del repositorio).

| Medida (2.000 usuarios) | s3b, sin caché (§10) | **s3c, con ElastiCache** |
|---|---|---|
| Aciertos de la caché (ElastiCache) | — | **103.524 aciertos y 1.999 fallos (98 %)**: un fallo por usuario, su primera visita |
| Visitas por segundo (k6) | 419 | 377 |
| p95 de la lectura (k6, desde el Perú) | 1,85 s | 2,49 s |
| Fallos | 0,001 % | 0,005 % (5 de 107.521) |
| p95 de respuesta del servidor por minuto (balanceador) | 0,46 / 0,67 / 1,03 / 1,70 s | 0,27 / 0,81 / 1,07 / 1,72 s |
| Mediana de respuesta del servidor (balanceador) | 20–35 ms | 16–34 ms |
| Solicitudes en el minuto más cargado | 36.493 | 36.348 |
| CPU máxima de A / B (EC2, 5 min) | 65 % / 63 % | 61 % / 49 % |
| CPU del motor de ElastiCache (máximo) | — | 3 % |

- **Lectura:** la caché funciona (98 % de aciertos, el motor casi ocioso) y quita trabajo a las máquinas, pero **no mejora la latencia**: medida en el servidor, la respuesta es prácticamente la misma escalón por escalón. Tras `s3b` armar el estado de cuenta ya costaba poco (~8 sentencias en la réplica); con caché se cambian por una consulta de la marca, un viaje a Redis por TLS y la validación de lo guardado. La cola de 1,7 s con 2.000 usuarios no está en la lectura de datos: la causa probable es lo que se repite en cada solicitud o se acumula en cada escalón (verificación del token, autorización en la principal y los 500 ingresos con `scrypt` que llegan juntos al subir de escalón), no medido por separado.
- **Diferencia en k6:** el p95 visto desde el Perú empeoró (2,49 s frente a 1,85 s) aunque el servidor respondió igual; la diferencia está fuera de AWS (red doméstica y CloudFront) y entra en la variación entre corridas. Con una sola corrida por escenario no se puede afirmar que la caché empeore.
- **Conclusión:** la caché se conserva por lo que sí aporta (C11 con evidencia en un despliegue, menos carga sobre la réplica y la CPU) y porque no empeora el servidor, pero no es la palanca para la meta de 800 ms con 2.000 usuarios; esa pasa por más instancias de la API o por aliviar los ingresos simultáneos. Recordatorio: la prueba favorece a la caché; en uso real la tasa de aciertos será mucho menor.
- **Costo:** alrededor de USD 0,5 al día mientras exista el ElastiCache; se borra tras la exposición (quitar `REDIS_URL`, eliminar el grupo de replicación, el grupo de subredes, el grupo de seguridad y el parámetro).

## 12. Un proceso por CPU y autorización en una sentencia (s3d)

**Diagnóstico (con los datos de §11).** Con 2.000 usuarios la mediana de respuesta del servidor fue de 16–34 ms, pero el p95 llegó a 1,7 s: las solicitudes no tardan en atenderse, **esperan turno**. La máquina B quedó en 49 % de CPU con dos vCPU, es decir, un núcleo lleno: Node ejecuta el código de un proceso en un solo hilo, así que cada API usaba la mitad de su máquina. La base, la réplica, el ElastiCache (3 %) y la memoria (3,1 GB libres) tenían holgura. Además, cada visita con caché hacía 9 viajes a la base o a Redis, 4 de ellos solo para autorizar (inicio de transacción, rol, contexto y consulta).

**Cambio.**
- **Un proceso por CPU** (`API_PROCESOS`, por defecto 1; `auto` usa una por CPU): con el módulo `cluster` de Node, varios procesos comparten el puerto; el principal solo supervisa (reemplaza el que cae, detiene todo si uno no logra arrancar o si caen más de 5 en un minuto y reenvía el apagado). Cada proceso tiene sus propios pools, así que `DB_POOL_MAX` se reparte.
- **Autorización en una sentencia** (excepción a ADR-017): de 4 viajes a 1 por solicitud autenticada.

**Pruebas (local).** Unitarias de configuración y del supervisor (arranque, reemplazo, arranque fallido, apagado, caídas repetidas); integración que compara la sentencia nueva con la lectura en transacción, comprueba que la conexión no queda con rol ni contexto y que una suspensión o una baja se rechazan en la solicitud siguiente; toda la integración usa la sentencia nueva. Con la API real y `API_PROCESOS=2`, al matar un proceso se arrancó otro sin cortar el servicio.

**Despliegue (2026-12-07, antes de fusionar).** A pedido del usuario se midió antes del commit: imagen construida desde la rama (etiqueta de prueba `00005d3d0001`) y desplegada con el mismo guion máquina por máquina; `API_PROCESOS=2` y `DB_POOL_MAX=10` en `/etc/sijass/api.env` de las dos máquinas (copia previa en `api.env.antes-s3d`). Cada máquina quedó con un proceso principal y dos de trabajo, sana en el balanceador. ElastiCache y réplica, como en §11.

**Medición en AWS (mismo guion de 2.000 usuarios que §10 y §11).** Resultados en `resultados-carga/20261207-212210-portal-2000u/` (fuera del repositorio).

| Medida (2.000 usuarios) | s3b (§10) | s3c (§11) | **s3d** |
|---|---|---|---|
| Visitas por segundo (k6) | 419 | 377 | **427** |
| Mediana / p95 de la lectura (k6, desde el Perú) | — / 1,85 s | 0,32 / 2,49 s | **0,21 / 1,56 s** |
| Fallos | 0,001 % | 0,005 % | **0 %** (0 de 120.943) |
| p95 del servidor por minuto (balanceador; 500 → 2.000 usuarios) | 0,46 / 0,67 / 1,03 / 1,70 s | 0,27 / 0,81 / 1,07 / 1,72 s | **0,30 / 0,42 / 0,75 / 1,61 s** |
| Mediana del servidor (balanceador) | 20–35 ms | 16–34 ms | **13–15 ms** |
| Solicitudes en el minuto más cargado | 36.493 | 36.348 | **41.136** |
| CPU máxima de A / B (EC2, 5 min) | 65 % / 63 % | 61 % / 49 % | 60 % / 55 % |
| CPU del contenedor de la API (pico, cada 8 s) | — | — | **177 %** de 200 % |

- **Lectura:** la API ya usa los dos núcleos (picos de 160–177 % frente al techo anterior de 100 %). Con 1.000 y 1.500 usuarios el p95 del servidor baja a 0,42 y 0,75 s: **la meta de 800 ms se cumple hasta 1.500 usuarios** (antes, hasta ~1.000). Más rendimiento (+13 % sobre s3c) y ningún fallo.
- **Lo que queda con 2.000:** la CPU por contenedor muestra el patrón. En los ~20 s siguientes a cada subida de escalón la máquina llega al 100 % (0 % ocioso), y entre escalones la API baja al 30–60 %. Esos picos son los 500 ingresos nuevos que llegan juntos, cada uno con `scrypt` (p95 del ingreso 2,2 s). La cola de 1,6 s del último minuto sale de esa ráfaga, no de la lectura del portal. La base principal (máx. 42 %) y la réplica (máx. 27 %) tienen holgura.
- **Conclusión:** el cuello de botella diagnosticado (un núcleo por API) queda resuelto. El siguiente límite es el costo de la ráfaga de ingresos, que en la prueba es artificial (500 inicios de sesión en el mismo instante). Las palancas son una tercera máquina o espaciar los ingresos del guion; bajar el costo de `scrypt` se descarta porque debilita las contraseñas.

## Flags

**Red Flags:** ninguna.

**Yellow Flags:**
- Las cifras son de una máquina de desarrollo con la herramienta de carga, la API y PostgreSQL compartiendo recursos.
- El respaldo, la réplica y el particionado son propuestas; no hay medición de crecimiento real.
- El inicio de sesión (`scrypt`) concentra el costo en ráfagas: ver la validación de atributos de calidad.
