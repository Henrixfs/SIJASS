# Despliegue continuo de la demo en AWS

La demo corre en dos máquinas EC2 (Amazon Linux 2023) detrás de un balanceador y de CloudFront; PostgreSQL está en un contenedor en una de ellas. Este directorio contiene el despliegue continuo desde GitHub. No incluye identificadores de la cuenta ni claves.

## Cómo funciona

```text
cambio en main → CI en verde → construir y subir las imágenes a ECR (etiqueta = commit)
→ por cada máquina: sacarla del balanceador, cambiar el contenedor, comprobar /v1/salud y devolverla
→ si una no responde, vuelve sola a la versión anterior y no se toca la siguiente
```

| Archivo | Qué es |
|---|---|
| [`desplegar.yml`](../../.github/workflows/desplegar.yml) | Flujo de GitHub; `ci.yml` lo llama solo con todas las comprobaciones en verde |
| [`desplegar.sh`](desplegar.sh) | Recorre las máquinas una por una |
| [`en-maquina.sh`](en-maquina.sh) | Lo que se ejecuta dentro de cada máquina |
| [`documento.py`](documento.py) | Convierte el guion anterior en el documento `sijass-desplegar` de Systems Manager |
| [`politicas.py`](politicas.py) | Genera los permisos de las máquinas y de GitHub |
| [`ecr-retencion.json`](ecr-retencion.json) | Conserva las 20 imágenes más recientes |

## Accesos

- **Sin claves guardadas en GitHub.** El flujo obtiene credenciales temporales por OIDC; AWS solo las entrega a la rama `main` de este repositorio.
- **Permisos de GitHub:** subir imágenes al repositorio `sijass`, ejecutar **solo** el documento `sijass-desplegar` en las dos máquinas y registrarlas o sacarlas del balanceador. No puede ejecutar órdenes libres ni borrar recursos.
- **Sin puerto SSH ni llaves.** Las máquinas se administran con AWS Systems Manager.
- **La configuración con claves** queda en `/etc/sijass/api.env` de cada máquina, legible solo por root; se tomó del contenedor que ya estaba en marcha.

## Preparación (una vez)

1. Rol de instancia con `AmazonSSMManagedInstanceCore` y la política `maquina.json`, asociado a las dos máquinas.
2. Repositorio ECR `sijass` con etiquetas inmutables y la regla de retención.
3. Proveedor OIDC `token.actions.githubusercontent.com` (audiencia `sts.amazonaws.com`) y un rol con la confianza `github-confianza.json` y la política `github.json`.
4. Documento de Systems Manager:

   ```bash
   python despliegue/aws/documento.py <cuenta> <región> > documento.json
   aws ssm create-document --name sijass-desplegar --document-type Command --document-format JSON --content file://documento.json
   ```

5. Grupo de destino del balanceador: espera al sacar una máquina 20 s; comprobación de salud cada 10 s, 2 aciertos.
6. En GitHub, secretos `AWS_ROL_DESPLIEGUE` y `AWS_GRUPO_DESTINO`; variables `AWS_REGION`, `AWS_MAQUINAS` (en orden: primero la máquina sin base de datos) y `DESPLIEGUE_ACTIVO=si`.

**Cambiar `en-maquina.sh` no actualiza AWS.** Un administrador debe publicar la versión nueva del documento (`aws ssm update-document … --document-version '$LATEST'` y después `aws ssm update-document-default-version`). Así GitHub no puede cambiar lo que se ejecuta como root.

## Operación

- **Apagar el despliegue** (por ejemplo, antes de detener las máquinas): `gh variable set DESPLIEGUE_ACTIVO --body no`.
- **Volver a una versión anterior:** en GitHub, *Actions → Desplegar → Run workflow* desde `main`, con los 12 primeros caracteres del commit. No ejecuta migraciones.
- **Entrar a una máquina desde la terminal:** instalar el [complemento de Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html) y ejecutar `aws ssm start-session --target <id-de-la-máquina>`.
- **Respaldo de la base:** en la máquina de la base, `docker exec sijass-db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'` hacia un archivo protegido.

## Límites

- Mientras se cambia la segunda máquina atiende una sola; entre ambos cambios pueden convivir las dos versiones durante unos segundos.
- Las migraciones se aplican antes de cambiar la primera máquina: **deben seguir funcionando con la versión anterior**. Volver atrás no las revierte.
- PostgreSQL sigue en una sola máquina, sin réplica ni respaldo automático. No termine esa instancia: su disco se borra con ella.
- Las dos máquinas, el balanceador y las imágenes generan costo mientras existan.
