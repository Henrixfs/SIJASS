## Decisiones

- **D1. Systems Manager en lugar de SSH.** No abre puertos ni requiere repartir llaves, y deja registro de cada orden.
- **D2. Documento propio.** GitHub solo puede ejecutar `sijass-desplegar`, con una etiqueta que debe ser un identificador de commit. Con el documento genérico de órdenes tendría control total de las máquinas.
- **D3. ECR en lugar de GHCR.** Las máquinas descargan con su rol de AWS; no hace falta guardar un testigo de GitHub en ellas.
- **D4. Máquina por máquina.** Se despliega primero la que no tiene la base de datos y nunca se saca una si la otra no está sana.
- **D5. Despliegue automático**, sin aprobación manual, por decisión del responsable del proyecto. La variable `DESPLIEGUE_ACTIVO` permite apagarlo.
- **D6. El flujo es parte de `ci.yml`** (`needs` de todas las comprobaciones), así un cambio que no las pasa no se despliega aunque `main` no esté protegida.

## Alternativas descartadas

- Acceso por SSH desde GitHub: exige abrir el puerto 22 a las direcciones de GitHub y guardar una llave privada.
- Claves de AWS como secretos de GitHub: son permanentes.
- Servicios administrados (ECS, App Runner): obligan a rehacer la demo y a separar la base de datos.
