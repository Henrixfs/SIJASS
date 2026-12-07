## MODIFIED Requirements

### Requirement: Escenario del portal con rampa gradual
El repositorio SHALL incluir un escenario k6 versionado que, con cuentas de asociado ya sembradas, inicie sesión una vez por usuario virtual y consulte repetidamente `portal/resumen` (lo mismo que pide la interfaz al mostrar el portal) con tiempo de pensamiento, aumentando la carga por etapas hasta una meta configurable (2.000 usuarios virtuales concurrentes por defecto), con una etapa de mantenimiento y otra de descenso.

#### Scenario: Etapas
- **WHEN** se lista el escenario
- **THEN** tiene al menos cuatro etapas de subida crecientes antes de la meta, una de mantenimiento y una de descenso

#### Scenario: Cuentas suficientes
- **WHEN** la meta es 2.000 usuarios virtuales
- **THEN** existen 2.000 cuentas distintas y cada usuario virtual usa la suya

#### Scenario: Misma carga que la interfaz
- **WHEN** un usuario virtual ve su portal
- **THEN** hace una sola lectura, `portal/resumen`, como la interfaz
