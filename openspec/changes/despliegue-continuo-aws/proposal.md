## Why

La demo en AWS se levantó a mano y no había forma de actualizarla: las máquinas no tenían acceso de administración y un cambio fusionado no llegaba a ellas.

## What Changes

- Al llegar un cambio a `main` con todas las comprobaciones en verde, GitHub publica las imágenes y las despliega en las dos máquinas, una por una.
- Cada máquina vuelve sola a la versión anterior si la nueva no responde.
- Acceso sin claves guardadas (OIDC) y con permisos limitados; administración con Systems Manager, sin SSH.

## Capabilities

### Modified Capabilities

- `despliegue-contenedor`: despliegue continuo con vuelta atrás.

## Impact

`.github/workflows`, `despliegue/aws` y recursos de la cuenta de AWS (roles, registro de imágenes, documento de Systems Manager y tiempos del balanceador). No cambia el código de la aplicación.
