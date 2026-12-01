# Despliegue de SIJASS: qué está listo y qué falta

**Estado:** el contenedor y su verificación están **listos y probados en local y en CI**. Desde el 2026-11-29 existe una **demo en AWS** con datos ficticios, sin dominio propio (§0). Este documento nombra, para cada tarea que depende de un servicio externo, **qué servicio, qué acceso o qué dato se necesita**. Ninguna evidencia de despliegue se simula: la columna «despliegue» de la [matriz de cumplimiento](../07-evaluacion-final/matriz-cumplimiento.md) dice «sin medir» mientras no se mida contra el despliegue.

## 0. Demo en AWS (2026-11-29)

Dos máquinas detrás de un balanceador y de CloudFront (HTTPS con el dominio de CloudFront), con PostgreSQL en un contenedor en una de ellas. El mismo día se desplegó la versión `c2b1609` máquina por máquina con [`despliegue/aws`](../../despliegue/aws/README.md), y ambas quedaron sanas en el balanceador. El despliegue automático desde GitHub está preparado; **su primera ejecución completa está pendiente**. La tabla de abajo describe lo que sigue faltando para un despliegue definitivo.

## 1. Lo que ya funciona

| Pieza | Dónde | Cómo se comprobó |
|---|---|---|
| Imagen multietapa (API + interfaz), usuario no root, sin secretos ni pruebas | [`Dockerfile`](../../Dockerfile) | Local y job `Imagen del contenedor` del CI |
| PostgreSQL + migraciones + API con un comando | [`docker-compose.despliegue.yml`](../../docker-compose.despliegue.yml) | Local y CI |
| Sonda `GET /v1/salud` | `tecnologia/siJASS-clean-architecture/src/api` | Pruebas de integración (incluida la base caída: `503` sin detalles) |
| Caché estática: `/assets/*` inmutable con `ETag`, `index.html` y rutas de la interfaz con `no-cache`, `/v1/*` con `no-store` | `src/api/aplicacion.ts` | Pruebas HTTP y `scripts/verificar-despliegue.mjs` |
| Caché **opcional** del listado del padrón en Redis (ADR-018): perfil `cache`, con clave obligatoria (`SIJASS_REDIS_CLAVE`), `REDIS_URL`, sin puerto publicado ni escritura en disco. Requiere la migración `0007` | [`docker-compose.despliegue.yml`](../../docker-compose.despliegue.yml) y [`.env.despliegue.example`](../../.env.despliegue.example) | Local: arranque con clave y rechazo sin ella; **no desplegado** |
| Verificación del despliegue (DNS, TLS, HSTS, redirección, cabeceras, caché, salud) | [`scripts/verificar-despliegue.mjs`](../../scripts/verificar-despliegue.mjs) | Local y CI; DNS, TLS, HSTS y redirección salen como **no aplicable** sin dominio |
| Contrato OpenAPI de las 35 operaciones (24 hasta `s1e`; las nuevas son de acceso, equipo y plataforma de `s2a`), con prueba de coherencia | [`docs/api/openapi.yaml`](../api/openapi.yaml) | `npm test` |
| Escenario de carga k6 con rampa gradual hasta 2.000 usuarios | [`tecnologia/carga/`](../../tecnologia/carga/) | Humo y rampa **locales** (ver §4) |
| Publicación manual de la imagen en GHCR | [`publicar-imagen.yml`](../../.github/workflows/publicar-imagen.yml) | **No ejecutado** (requiere autorización) |
| Despliegue continuo en la demo de AWS, con vuelta atrás | [`desplegar.yml`](../../.github/workflows/desplegar.yml), [`despliegue/aws`](../../despliegue/aws/README.md) | Guiones ejecutados a mano contra las dos máquinas; flujo de GitHub **pendiente de su primera ejecución** |
| Proxy HTTPS (Caddy) preparado | [`Caddyfile`](../../Caddyfile), perfil `https` del compose | **No verificado**: necesita un dominio |

Ejecución local de la pila:

```bash
cp .env.despliegue.example .env.despliegue        # complete JWT_SECRET y SIJASS_DB_CLAVE (no se versiona)
docker compose -f docker-compose.despliegue.yml --env-file .env.despliegue up -d --build
node scripts/verificar-despliegue.mjs http://127.0.0.1:3000
```

## 2. Lo que falta y qué se necesita exactamente

| # | Tarea (criterio) | Qué falta | Qué necesito de usted |
|---|---|---|---|
| 1 | Dominio y DNS (**C10**) | Un nombre de dominio o subdominio y el DNS configurado | **El dominio o subdominio elegido** (por ejemplo `sijass.<su-dominio>`) y **acceso al panel de DNS** del proveedor, o que usted cree los registros `A`/`AAAA` hacia la IP del servidor. Decisión de costo frente a RC03 |
| 2 | Hosting | Un servidor donde ejecutar los contenedores | **Un servidor Linux con Docker** (punto de partida a medir: 2 vCPU y 4 GB de RAM), con los puertos 80 y 443 abiertos y **acceso por SSH con clave**; indique el proveedor y la región (la latencia hacia Ayacucho importa) |
| 3 | HTTPS (**C10**) | Certificado y redirección verificados en un dominio real | Los puntos 1 y 2, y un **correo de contacto** para el certificado de Let's Encrypt. Con eso: `docker compose --profile https up -d` y `verificar-despliegue.mjs https://<dominio>` |
| 4 | CDN (**C10**, **C11**) | Una CDN delante del dominio | **El proveedor de CDN y su cuenta** (por ejemplo Cloudflare) y delegar el DNS o crear el `CNAME`. Reglas necesarias: cachear `/assets/*` (la API ya envía `immutable` y `ETag`) y **no** cachear `/v1/*` ni `index.html` |
| 5 | CD (**C12**) | Despliegue automático a un servidor | El destino del punto 2 y, como secretos de GitHub, `DEPLOY_HOST`, `DEPLOY_USER` y `DEPLOY_SSH_KEY`. Además, **su autorización explícita** para ejecutar `publicar-imagen.yml` (publicar en GHCR es una acción hacia afuera) |
| 6 | Carga contra el despliegue (**C13**) | Medir el servicio real | La **URL del despliegue**, **autorización explícita** para generar hasta 2.000 usuarios virtuales contra él, una **ventana de tiempo** acordada y un entorno equivalente al de producción (no el de desarrollo) |
| 7 | Respaldo y restauración | Política de respaldos de PostgreSQL | Dónde se guardan, con qué frecuencia y quién restaura |
| 8 | Asistente documental (**s1d**, **s2d**) | Corpus aprobado; proveedor elegido (Gemini, ADR-019) solo con documentos de ejemplo | El **corpus aprobado** (documento, versión, páginas y responsable de aprobación), para usar Gemini en un despliegue, una **clave de un proyecto con facturación activa** y la revisión de privacidad (Ley N.° 29733), y el **protocolo validado y casos de referencia revisados** si se desea cálculo de dosis |
| 9 | Primer arranque de accesos (**s2a**) | Crear la cuenta de plataforma y las JASS en el servidor | Con el despliegue en marcha: `crear-plataforma` (y `crear-jass` si no se usa la pantalla `/plataforma`) dentro del contenedor de la API, con `SIJASS_CLAVE_INICIAL` en el entorno, y `TRUST_PROXY=1` si se usa el perfil `https` y el puerto 3000 no se publica. Los pasos están en la [guía de operación](guia-operacion-acceso.md); **la ejecución de esos comandos dentro de la imagen no se ha verificado** |

## 3. Cómo se completa la evidencia cuando existan esos insumos

1. Desplegar con el compose y el perfil `https`.
2. `node scripts/verificar-despliegue.mjs https://<dominio>`: ahora DNS, TLS, HSTS y redirección se comprueban de verdad.
3. Ejecutar el escenario k6 contra el servicio y registrarlo con `ENTORNO=despliegue` (ver §4).
4. Rellenar la columna «despliegue» de la matriz con enlaces a esas ejecuciones, y solo entonces considerar C10, C11 y C13 para pasar de estado.

## 4. Pruebas de carga: cómo leer los resultados

Cada ejecución se guarda con `tecnologia/carga/registrar.mjs` en `docs/07-evaluacion-final/carga/`, con su **entorno** (`local`, `ci` o `despliegue`), fecha, versión, máquina y la advertencia correspondiente. Una cifra `local` **no** es capacidad del despliegue: el generador de carga, la API y la base comparten la misma máquina de desarrollo. Los resultados y su lectura están en la [matriz de cumplimiento](../07-evaluacion-final/matriz-cumplimiento.md#35-aporte-de-s1e).
