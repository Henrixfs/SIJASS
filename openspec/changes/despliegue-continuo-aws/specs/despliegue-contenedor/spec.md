## ADDED Requirements

### Requirement: Despliegue continuo tras las comprobaciones
Un cambio que llega a `main` SHALL desplegarse en la demo solo si todas las comprobaciones de integración continua terminan bien. El despliegue SHALL actualizar una máquina cada vez, sin sacar del balanceador una máquina si no queda otra sana, y SHALL poder apagarse sin modificar el código.

#### Scenario: Una comprobación falla
- **WHEN** falla cualquier comprobación de un cambio en `main`
- **THEN** no se publica ni se despliega ninguna imagen

#### Scenario: La versión nueva no responde
- **WHEN** la sonda de salud no responde tras cambiar el contenedor de una máquina
- **THEN** esa máquina vuelve a la versión anterior, regresa al balanceador y no se toca la siguiente

### Requirement: Acceso de despliegue limitado y sin claves permanentes
El despliegue SHALL usar credenciales temporales concedidas solo a la rama `main` del repositorio, con permiso para publicar las imágenes, ejecutar únicamente la orden de despliegue en las máquinas de la demo y administrar su registro en el balanceador. Los valores de configuración con claves SHALL NOT salir de las máquinas ni aparecer en los registros.

#### Scenario: Otra rama o un cambio propuesto
- **WHEN** un flujo de otra rama o de un cambio propuesto pide las credenciales
- **THEN** AWS las niega
