# Prototipo TypeScript de dominio — SIJASS

**Estado:** prototipo. Demuestra, con pruebas reproducibles, (1) el registro **manual** e **idempotente** de mediciones de cloro residual con persistencia en PostgreSQL y (2), desde `s1b-acceso-cuotas-pagos`, el acceso por perfiles (personal de la JASS y asociado), el padrón, las cuotas, los pagos con reversa y el portal del asociado detrás de una API NestJS, bajo Clean Architecture. **No** es una aplicación SIJASS operable: no está desplegada, no tiene OpenAPI, PWA, sincronización ni asistente RAG, y la evidencia de `s1b` es la de CI del [PR #9](https://github.com/Henrixfs/SIJASS/pull/9) ([ejecución](https://github.com/Henrixfs/SIJASS/actions/runs/44635444554)) más la local.

## Estructura

```text
tecnologia/siJASS-clean-architecture/
├── package.json                      # ESM; scripts build, lint, test (Jest), test:cobertura, test:nativo, test:integration, api, crear-jass, crear-plataforma, sembrar-demo, migrar y migrar:revertir
├── jest.config.mjs                   # Jest en modo ESM con ts-jest; alcance y umbrales de cobertura
├── package-lock.json                 # Instalación reproducible con npm ci
├── docker-compose.yml                # PostgreSQL 16 desechable para el desarrollo local
├── .env.example                      # DATABASE_URL de ejemplo (credenciales desechables)
├── eslint.config.mjs                 # ESLint (reglas recommended) sobre src/
├── tsconfig.json                     # ES2022, NodeNext, strict; compila src/ en dist/
├── migraciones/
│   ├── 0001_esquema-mediciones.sql   # jass, reservorio, metodo_medicion, medicion, operacion_idempotente (up y down)
│   ├── 0002_acceso-padron-pagos.sql  # usuario, membresia, sesion, asociado, cuota, pago, reversa_pago, evento_auditoria (up y down)
│   ├── 0003_reservorios-unicos.sql   # nombre de reservorio único por JASS (s1c)
│   ├── 0004_acceso-por-documento.sql # DNI, clave generada, estado y ubicación de la JASS, perfil de plataforma (s2a)
│   └── 0005_seguridad-por-filas.sql  # rol sijass_app y políticas RLS por JASS (s2a)
├── scripts/
│   └── exigir-database-url.mjs       # Falla con un mensaje claro si falta DATABASE_URL
└── src/
    ├── dominio/                      # Sin red ni base de datos
    │   ├── medicion.ts               #   Medicion inmutable y crearMedicion (reglas RF07)
    │   ├── catalogo.ts               #   Métodos (provisional) y unidad mg/L
    │   ├── instante.ts               #   Validación estricta de instantes ISO 8601, normalizados a UTC
    │   ├── errores.ts                #   ErrorDominio, ErrorValidacion y ErrorMedicionDuplicada
    │   ├── contenido-canonico.ts     #   Contenido canónico del comando (base del hash)
    │   └── puertos.ts                #   Puertos: repositorios, UnidadDeTrabajo, Reloj y GeneradorIds
    ├── aplicacion/
    │   ├── acceso/ y padron/         #   Casos de uso de sesión, padrón, cuotas, pagos y portal (s1b)
    │   ├── registrar-medicion.ts     #   RegistrarMedicion: accepted, duplicate, conflict o rejected
    │   └── hash-operacion.ts         #   SHA-256 del contenido canónico
    ├── api/                          # NestJS 12 (capa de interfaz): guardia, filtro de errores, controladores, composición y órdenes CLI
    ├── infraestructura/
    │   ├── memoria.ts                #   Implementación en memoria (mutex y copia por transacción)
    │   ├── memoria-acceso.ts         #   Ídem para acceso, padrón, pagos y auditoría (s1b)
    │   ├── seguridad/                #   Contraseñas scrypt y tokens HS256 (s1b)
    │   ├── sistema.ts                #   RelojSistema y GeneradorIdsAleatorio
    │   └── postgres/                 #   Implementación PostgreSQL (pg, READ COMMITTED)
    └── pruebas/
        ├── unitarias/                #   npm test (sin base de datos)
        ├── contrato/                 #   Baterías comunes a ambas implementaciones (no son *.test)
        ├── integracion/              #   npm run test:integration (exige PostgreSQL)
        └── dobles.ts                 #   RelojFijo y GeneradorIdsSecuencial
```

## API, órdenes y pruebas de `s1b-acceso-cuotas-pagos`

```bash
export DATABASE_URL=postgres://sijass:sijass@127.0.0.1:5432/sijass   # ver «Pruebas de integración»
export JWT_SECRET="<al menos 32 bytes aleatorios>"                   # la API no arranca sin él
npm run migrar && npm run build
SIJASS_CLAVE_INICIAL='<contraseña>' npm run crear-jass -- "JASS Ejemplo" 23456789 "Nombre del Consejo"   # desde s2a: DNI y nombre, no correo
npm run api                                                          # http://localhost:3000 (PORT, CORS_ORIGIN, WEB_DIR opcionales)
SIJASS_PERMITIR_DEMO=1 SIJASS_CLAVE_DEMO='<contraseña>' npm run sembrar-demo   # solo desarrollo
```

- Rutas (`/v1`): `auth/login|refresh|logout`, `yo`, `asociados` (+ `:id/baja`, `:id/acceso`, `:id/estado-de-cuenta`), `cuotas/generar`, `pagos` (+ `:id`, `:id/reversa`, con `Idempotency-Key`) y `portal/resumen|saldo|cuotas|pagos` (`resumen` reúne las otras tres en una solicitud, `s3b`). El contrato OpenAPI llega en `s1e`.
- Decisiones: contraseñas `scrypt` (N=2^15), JWT HS256 de 15 min sin JASS ni rol, refresco opaco rotativo guardado como SHA-256, JASS/perfil/rol leídos de la membresía **en cada solicitud**, `403` idéntico para recurso ajeno e inexistente y auditado, importes en céntimos, pagos con bloqueo de la cuota.
- Pruebas (verificadas en local el 2026-11-19): `npm test` pasa 256 pruebas unitarias; `npm run test:integration` pasa 215 (esquema `0002`, baterías compartidas con la memoria, concurrencia en 10 rondas, API HTTP, matriz de aislamiento, seguridad). La interfaz está en [`../sijass-web`](../sijass-web/README.md) y el E2E en [`../e2e`](../e2e/README.md).
- Limitaciones de `s1b` (las de contraseña y correo las supera `s2a`, abajo): una membresía activa por cuenta; sin cambio ni recuperación de contraseña; sin correcciones de mediciones ni reservorios por HTTP (`s1c`); `medicion.registrado_por` aún sin clave foránea a `usuario`; el listado de asociados calcula el saldo de cada uno con consultas por asociado (aceptable para el tamaño de una JASS; se medirá en `s1e`).

## Pruebas con Jest, cobertura, Swagger y Postman (Sprint 2)

```bash
npm test                  # Jest (ESM + ts-jest): 470 pruebas unitarias y baterías de contrato sobre memoria
npm run test:cobertura    # lo mismo con reporte en cobertura/ (HTML y lcov) y umbrales mínimos
npm run test:nativo       # las mismas pruebas con el ejecutor nativo de Node.js (comprobación cruzada)
npm run test:integration  # PostgreSQL y HTTP, con el ejecutor nativo (un proceso por archivo)
```

- **Un solo código de pruebas, dos ejecutores:** todas las pruebas importan [`src/pruebas/marco.ts`](src/pruebas/marco.ts), que usa Jest cuando corre bajo Jest y el ejecutor nativo en la integración. Las baterías de contrato (`src/pruebas/contrato/`) se ejecutan así sobre la memoria (Jest) y sobre PostgreSQL (nativo) sin duplicarse.
- **Cobertura (2026-11-26):** el núcleo del negocio (dominio, aplicación, adaptadores de memoria y de seguridad) alcanza 98,1 % de líneas, 92,3 % de ramas y 98,0 % de funciones, con umbrales de 90/85/90 que hacen fallar `npm run test:cobertura` si bajan. Quedan fuera de esa medida los archivos que solo declaran tipos y los adaptadores de PostgreSQL y HTTP, que se verifican con las 364 pruebas de integración (cobertura nativa de la integración: 96,6 % de líneas y 88,9 % de ramas sobre el JavaScript compilado).
- **Swagger UI:** con la API en marcha, `http://localhost:3000/docs` muestra el contrato [`docs/api/openapi.yaml`](../../docs/api/openapi.yaml) (Swagger UI autoalojado, sin cargar scripts de terceros). `OPENAPI_FILE` cambia el archivo; si no existe, `/docs` no se monta.
- **Postman:** [`docs/api/sijass.postman_collection.json`](../../docs/api/sijass.postman_collection.json) se genera desde el contrato (`node scripts/generar-postman.mjs`; `--verificar` falla si está desactualizada y corre en CI). Se ejecuta con Newman: `npx newman run docs/api/sijass.postman_collection.json --env-var baseUrl=http://localhost:3000 --env-var documento=<DNI> --env-var clave=<clave>`.

## Acceso por DNI y varias JASS (`s2a-acceso-dni-multi-jass`)

Verificado en local el 2026-11-25 (456 pruebas unitarias y 364 de integración sobre una base limpia). La operación paso a paso está en la [guía de operación](../../docs/08-despliegue/guia-operacion-acceso.md); el contrato, en [`openapi.yaml`](../../docs/api/openapi.yaml).

```bash
SIJASS_CLAVE_INICIAL='<contraseña>' npm run crear-plataforma -- 12345678 "Nombre del responsable"   # primera cuenta de plataforma
SIJASS_CLAVE_INICIAL='<contraseña>' npm run crear-jass -- "JASS Ejemplo" 23456789 "Nombre del Consejo"
npm run asignar-documento -- consejo@ejemplo.pe 23456789 "Nombre"                                   # cuenta anterior a s2a
```

- **Ingreso:** `POST /v1/auth/login` con `documento` (8 dígitos), `contrasena` y `tipo` opcional (`asociado` o `administrador`, solo una pista). Con las credenciales correctas y el tipo equivocado responde `409 tipo-de-acceso-distinto` con el `tipoReal` y **sin tokens**.
- **Claves:** las genera el servidor (tres palabras de una lista de 2.310, con `crypto.randomInt`), se devuelven una sola vez y se almacenan solo derivadas con `scrypt`. Se comparan sin distinguir mayúsculas, tildes ni separadores únicamente mientras sean las generadas; la clave elegida por la persona (10 a 128 caracteres) se compara exacta. Personal, Consejo y plataforma deben cambiarla en el primer ingreso: la guardia responde `403 cambio-de-clave-pendiente` salvo para `cambiar-contrasena`, `yo` y `logout`.
- **Rutas nuevas:** `POST /v1/auth/cambiar-contrasena`, `GET|POST /v1/equipo` (+ `:id/restablecer-clave` y `:id/desactivar`), `GET|POST /v1/plataforma/jass` (+ `:id/suspender`, `:id/reactivar` y `:id/consejo/restablecer-clave`), `POST /v1/asociados/:id/acceso/restablecer`, y `GET /v1/yo` ampliado con nombre, DNI enmascarado y nombre de la JASS.
- **Límites:** cuenta bloqueada 15 minutos tras 5 intentos fallidos; 50 intentos **fallidos** por origen en 15 minutos (en memoria; con proxy, `TRUST_PROXY=1`). JASS suspendida: `403 jass-suspendida`.
- **Plataforma:** membresía con perfil `plataforma` y `jass_id` nulo. Administra JASS pero no puede leer padrón, cuotas, pagos ni mediciones (`403`).
- **Aislamiento en la base:** la migración `0005` crea el rol `sijass_app` y políticas de seguridad por filas; cada transacción hace `SET LOCAL ROLE sijass_app` y fija `app.jass_id` (o `app.sistema`, solo para operaciones de sistema acotadas). Una transacción de negocio sin JASS no ve filas.
- **Limitaciones:** sin recuperación autónoma de clave; el límite por origen vive en memoria de un solo proceso; una persona, una membresía activa; no se pasó a CI.

## Caché del listado del padrón (`s2c-cache-padron`, opcional)

Sin `REDIS_URL` la API funciona como siempre. Con ella, `GET /v1/asociados` reutiliza el listado de cada JASS y el portal (`/v1/portal/*`) el estado de cuenta de cada asociado, hasta que cambien los datos de la JASS o el mes (ADR-018, ADR-022).

```bash
docker compose --profile cache up -d --wait          # PostgreSQL y Redis (puerto 6380)
export REDIS_URL=redis://127.0.0.1:6380              # PowerShell: $env:REDIS_URL = "redis://127.0.0.1:6380"
npm run migrar && npm run build && npm run api       # la migración 0007 es necesaria
npm run test:integration:cache                       # exige DATABASE_URL y REDIS_URL
docker compose --profile cache down                  # apaga también Redis
```

- La marca de versión (`version_padron`) la cambian disparadores de PostgreSQL: ningún camino de escritura tiene que acordarse de invalidar. **Una tabla nueva que afecte al listado necesita su disparador.**
- Si Redis no responde, cada orden se abandona a los 250 ms y el listado se calcula desde la base; el registro muestra un solo aviso, sin la dirección ni la clave.
- Si cambia la forma del listado (`ResumenAsociado`), incremente `FORMATO` en [`listado-en-cache.ts`](src/aplicacion/padron/listado-en-cache.ts).
- Redis guarda nombres, DNI y saldos: fuera de la máquina de desarrollo use clave, no publique el puerto y no lo guarde en disco (así lo hace el [Compose de despliegue](../../docker-compose.despliegue.yml) con `--profile cache`).

## Réplica de lectura (`s3a-replica-lectura`, opcional)

Sin `DATABASE_URL_LECTURA` la API funciona como siempre. Con ella, el portal del asociado (saldo, cuotas y pagos) se lee de una réplica de PostgreSQL en transacciones de solo lectura (ADR-021); todo lo demás sigue en `DATABASE_URL`. `DB_POOL_MAX` fija las conexiones de cada pool (por defecto 10, de 1 a 200).

`API_PROCESOS` (`s3d`, opcional) arranca varios procesos de la API en el mismo puerto para usar todas las CPU (por defecto 1; de 1 a 32, o `auto` para uno por CPU). Cada proceso abre sus propios pools: con `API_PROCESOS=2`, `DB_POOL_MAX=10` equivale a las 20 conexiones de un solo proceso.

```bash
docker compose up -d --wait
npm run migrar
bash scripts/replica-lectura.sh sijass-clean-architecture-postgres-1 5434   # réplica en streaming en 127.0.0.1:5434
export DATABASE_URL_LECTURA=postgres://sijass:sijass@localhost:5434/sijass
npm run test:integration:replica                                             # exige DATABASE_URL y DATABASE_URL_LECTURA
bash scripts/replica-lectura.sh --borrar
```

- Si la réplica no responde (conexión, apagado o conflicto de recuperación), la lectura se repite en la principal y la réplica se omite 15 s; el registro muestra un aviso sin la dirección.
- Solo deben leer de la réplica los casos que toleran unos milisegundos de retraso y no releen una escritura propia: se eligen con `paraLeer(d)` en la capa de aplicación.
- El guion añade a la base principal de desarrollo una regla de replicación en `pg_hba.conf`; usa solo las credenciales desechables (`sijass`/`sijass`).

## Asistente documental (`s1d-asistente-tecnico`)

`POST /v1/asistente/consultas` y `GET /v1/asistente/documentos`. Recuperación léxica y extractiva sobre un corpus validado; responde con citas (documento, versión, página, fragmento literal), se abstiene sin evidencia y rechaza como fuera de alcance todo pedido de dosis o tratamiento. **El corpus incluido (`corpus-ejemplo/`) es ficticio y está rotulado `EJEMPLO`.** Para incorporar el corpus aprobado: un directorio con `manifiesto.json` (ver la especificación) y `ASISTENTE_CORPUS_DIR=<ruta>`; un manifiesto inválido impide arrancar. Local (`s1d`): 393 unitarias, 264 de integración.

### Conversación (`s2f-asistente-conversacion`)

La pestaña *Asistente* es un chat sobre `POST /v1/asistente/conversacion` (`{ mensaje, historial }`). Saluda, ofrece ayuda, sugiere preguntas y sigue el hilo con los 8 últimos turnos, que envía el navegador y **no se guardan**.

- El modelo **razona sobre los documentos**: explica, aconseja y propone pasos. **No se verifica frase por frase**: puede equivocarse o añadir algo que los documentos no dicen. La respuesta se rotula como IA y muestra las páginas consultadas.
- Un pedido de dosis o tratamiento se rechaza antes de llamar al modelo, y de la respuesta se quitan las oraciones que dosifiquen o indiquen aplicar cloro.
- Sin Gemini, o si falla, saluda con textos fijos y usa la búsqueda local.
- Consume los mismos topes del proveedor (10 por minuto y 200 al día). `POST /v1/asistente/consultas` no cambia.

### Documentos propios de la JASS (`s2e-documentos-asistente`, ADR-020)

El **Consejo** sube desde la pestaña *Asistente* un PDF **con texto** o un `.txt`. Mientras la JASS tenga documentos propios, el asistente responde **solo** con ellos; al eliminarlos vuelve el corpus de ejemplo. Requiere la migración `0008` (`npm run migrar`). Sin vectores ni búsqueda por significado: con Gemini activo, viajan al modelo **todas** las páginas utilizables.

- `POST /v1/asistente/documentos?titulo=…&confirmacion=publico` (cuerpo `application/pdf` o `text/plain`) y `DELETE /v1/asistente/documentos/{id}`.
- Topes: 5 MiB y 200 páginas por archivo; 20 documentos y 200 000 caracteres utilizables por JASS. Se guarda solo el texto, no el archivo.
- **No se usan** las páginas con correos, DNI, celulares o dosificación; la carga informa cuántas. La detección es por patrones y **no reconoce nombres de personas**.
- **Privacidad:** el texto sale hacia Google en cada consulta. Con una clave sin facturación, Google puede usarlo y revisarlo: suba solo documentos públicos.
- Los PDF escaneados como imagen no se pueden leer.

### Respuesta redactada con Gemini (`s2d-asistente-gemini`, opcional, ADR-019)

Sin configurar nada, el asistente funciona como se describe arriba. Con un proveedor activo, Gemini recibe las páginas permitidas de la base y la pregunta, y redacta una explicación que el código verifica frase por frase contra sus citas; si no supera la verificación se descarta, y si el modelo declara que la base no responde, el asistente dice que no hay información. Si además declara que la pregunta no trata de agua, saneamiento ni la gestión de la JASS (cuotas y pagos incluidos), responde con un aviso **fijo** de que no viene al caso; del modelo solo se usa esa clasificación.

| Variable | Valor |
|---|---|
| `ASISTENTE_LLM_PROVEEDOR` | vacío (por defecto) o `gemini`; otro valor impide arrancar |
| `ASISTENTE_LLM_API_KEY` | la clave; sin ella la API arranca, avisa y no usa IA |
| `ASISTENTE_LLM_MODELO` | `gemini-3.5-flash-lite` por defecto |
| `ASISTENTE_LLM_MAX_DIARIO` | consultas con IA en 24 horas; 200 por defecto (además, 10 por minuto) |

Escriba las variables en `.env` (ignorado por git) y arranque con `node --env-file=.env dist/api/main.js`. Cambiar la clave es editar el archivo y reiniciar. Un `GEMINI_API_KEY` del equipo no activa nada.

- **Solo documentos de EJEMPLO** y hasta 20 000 caracteres: con algún documento aprobado, o por encima del tope, no se usa IA.
- **Qué sale hacia Google:** una instrucción fija, las páginas permitidas numeradas y la pregunta con correos, números largos, claves y nombres probables ocultos. No salen usuario, JASS, rol, títulos ni responsables. **Un nombre en minúsculas, o solo al abrir la pregunta, puede viajar.**
- **Nivel gratuito o de pago:** lo determina la facturación del proyecto de Google de la clave, no la clave. Sin facturación, Google puede usar y revisar lo enviado: use solo preguntas ficticias. Active la facturación antes de que haya usuarios reales.
- Se pide `store: false`. Un fallo, un rechazo o más de 8 s dejan la respuesta con citas y el aviso de que la IA no está disponible. El registro solo anota la categoría del fallo y su duración.
- Evaluación con la clave (manual, nunca en CI): `npm run build && node --env-file=.env scripts/evaluar-asistente-llm.mjs`; con `--simulado` no llama a Google.

## Qué demuestra

- Separación en capas `dominio`, `aplicacion` e `infraestructura`; el dominio no importa `pg` ni `node:crypto`.
- Registro **manual** de mediciones con JASS, autor, método, unidad (`mg/L`), hora de toma y hora de recepción del servidor. Rechaza valores negativos o no finitos, unidades y métodos desconocidos, fechas imposibles o sin zona horaria, y campos que el cliente no puede fijar (`jassId`, autor, estado, revisión).
- Idempotencia transaccional (ADR-005): la reserva de `(jassId, operationId)` con su hash de contenido y la escritura de la medición ocurren en una sola transacción. Un reenvío da `duplicate` con el resultado original; el mismo `operationId` con otro contenido da `conflict`; un rechazo no deja rastro.
- Una **única batería de contrato** que pasa contra la implementación en memoria y contra PostgreSQL, incluida la reversión ante un fallo (PT11) y 10 envíos concurrentes en 10 rondas contra la base real.
- Un esquema que impone en la base las mismas invariantes que el dominio (valores no finitos, unidad, método, reservorio de la misma JASS, duplicados).

## Ejecución

Desde esta carpeta, con Node.js 22 o superior.

**Pruebas unitarias** (no requieren base de datos):

```bash
npm ci
npm run lint
npm test
```

`npm test` compila con `tsc` y ejecuta las pruebas unitarias y la batería de contrato en memoria con `node:test`.

**Pruebas de integración** (requieren PostgreSQL y Docker):

```bash
docker compose up -d --wait
export DATABASE_URL=postgres://sijass:sijass@127.0.0.1:5432/sijass   # bash
npm run migrar
npm run test:integration
docker compose down -v                                               # al terminar
```

En PowerShell, la variable se define con `$env:DATABASE_URL = "postgres://sijass:sijass@127.0.0.1:5432/sijass"`. Las credenciales son desechables y solo existen en el contenedor local.

Si el puerto 5432 ya lo usa otro PostgreSQL (por ejemplo, un servicio instalado en Windows), arranca el contenedor con otro puerto y usa el mismo en la URL:

```bash
SIJASS_PG_PUERTO=5433 docker compose up -d --wait
export DATABASE_URL=postgres://sijass:sijass@127.0.0.1:5433/sijass
```

(PowerShell: `$env:SIJASS_PG_PUERTO = "5433"` antes de `docker compose up`.) `npm run migrar:revertir` deshace la migración. Sin `DATABASE_URL`, `npm run test:integration` termina con código 1 y un mensaje que lo indica: las pruebas de integración nunca se omiten en silencio.

**Resultado verificado el 2026-11-16** (cambio `s1a-dominio-medicion`), sobre el commit `e79b29a` en el [PR #5](https://github.com/Henrixfs/SIJASS/pull/5):

- En GitHub Actions ([ejecución 43899642952](https://github.com/Henrixfs/SIJASS/actions/runs/43899642952)): `prototipo` (Node.js 20 y 22), `documentacion` e `integracion` en verde. `integracion` aplica la migración, la revierte, la vuelve a aplicar y pasa 52 pruebas contra PostgreSQL 16.
- En local (Node.js 24 y PostgreSQL 16 en Docker): `npm test` pasa 73 pruebas y `npm run test:integration` pasa 52, en tres ejecuciones consecutivas sin fallos intermitentes.
- Escenario negativo en CI: una rama temporal sin la restricción `medicion_unidad_check` puso en rojo solo el job `integracion` ([ejecución 43900014936](https://github.com/Henrixfs/SIJASS/actions/runs/43900014936)).

Esto respalda el dominio de medición, la idempotencia y la persistencia del prototipo. No valida PWA, API, autenticación, sincronización ni RAG.

## Deuda resuelta

| Deuda | Estado |
|---|---|
| DT01 — falta `@types/node` | Resuelta por `s0-saneamiento-prototipo`: `@types/node@^20` declarado (hoy `^22`, desde `retirar-node-20`) |
| DT02 — sin `package-lock.json` | Resuelta por `s0-saneamiento-prototipo`: lockfile versionado; `npm ci` funciona |
| DT03 — `Medicion` con campos del diseño por IA | Resuelta por `s1a-dominio-medicion`: modelo manual sin `cloroMgL`, `confianza`, `confirmada` ni `modeloId` |
| DT04 — sin JASS, método, unidad, autor ni hora de toma | Resuelta por `s1a-dominio-medicion`: todos los campos y sus invariantes, con clave `(jassId, id)` |
| DT05 — idempotencia sin transacción ni hash | Resuelta por `s1a-dominio-medicion`: reserva con hash y escritura en una sola unidad de trabajo, probada en PostgreSQL |
| DT06 — duplicado como `Error` genérico | Resuelta por `s1a-dominio-medicion`: `ErrorMedicionDuplicada` en el puerto y una batería común a ambas implementaciones |
| DT07 — sin CI ni lint | Resuelta por `s0-saneamiento-prototipo`: ESLint y GitHub Actions; `s1a-dominio-medicion` añade el job `integracion` |

## Limitaciones

- **Sin** corrección ni anulación de mediciones (RF08: `RevisionMedicion`, `revisionBase`) ni advertencias determinísticas (RF15).
- **Sin** auditoría: no se escribe `evento_auditoria` en la transacción ni se registran los rechazos (RNF05). `registrado_por` no tiene clave foránea porque aún no existe la tabla `usuario`.
- **Sin** usuarios, autenticación, API HTTP ni lotes de sincronización: el `ContextoActor` lo construyen las pruebas. `SincronizarOperacion` no está separado de `RegistrarMedicion`.
- **Sin** tabla de evidencia: `evidencia_id` se valida como UUID pero no tiene clave foránea.
- El **catálogo de métodos** (`comparador-dpd`, `colorimetro`) es **provisional** hasta conocer los métodos de las JASS piloto.
- Se conserva el **instante** de `tomadaEn` (UTC), no el desplazamiento horario declarado.
- El esquema es el de este cambio, no una estrategia de crecimiento, respaldo ni particionado.
- `npm audit` informa 9 vulnerabilidades moderadas solo en dependencias de desarrollo (8 de `typescript-eslint` y 1 de `node-pg-migrate` a través de `glob`); las dependencias de ejecución tienen 0.

No implementa PWA, IndexedDB, sincronización ni RAG; la API y la interfaz de `s1b` cubren solo acceso, padrón, cuotas y pagos. Las deudas se describen en el [alcance y hoja de ruta](../../docs/00-alcance-y-roadmap.md#6-deuda-técnica-conocida).

## Migración prevista

1. ~~Corregir DT01 y DT02 e incorporar CI con build, pruebas y lint.~~ Hecho en `s0-saneamiento-prototipo`.
2. ~~Rediseñar `Medicion` según el [diseño interno](../../docs/03-diseno-de-software/diseno-interno/diseno-interno-de-modulos.md) e integrar la idempotencia y la persistencia en PostgreSQL (PT01–PT04, PT11, PT12).~~ Hecho en `s1a-dominio-medicion`.
3. `s1b-acceso-cuotas-pagos`: acceso por perfiles (personal de la JASS y asociado), cuotas, pagos y portal del asociado; clave foránea `registrado_por → usuario`. Después, `s1c` integra reservorios y mediciones con la interfaz y `s1d` el asistente técnico. RF08 y RF15 y la auditoría de rechazos se asignan al planificar esos cambios.
4. Pruebas de correcciones y pertenencia a JASS entre usuarios (PT09, PT10).
5. Diseñar el contrato OpenAPI y probar los escenarios entre JASS (PT13, PT25).

**No hacer:** añadir un predictor ONNX «de demostración» que devuelva concentraciones DPD sin dataset de referencia ni evaluación independiente.
