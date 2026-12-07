# Rendimiento del portal

## Purpose

Que una visita al portal y cada solicitud autenticada cuesten lo mínimo necesario, sin perder seguridad.

## ADDED Requirements

### Requirement: Resumen del portal en una solicitud
El sistema SHALL ofrecer `GET /v1/portal/resumen` con el saldo, las cuotas y los pagos del propio asociado en una sola respuesta, con las mismas reglas de acceso y aislamiento que el resto del portal, y la interfaz SHALL usarla para mostrar el portal.

#### Scenario: Mismo contenido que las tres rutas
- **WHEN** un asociado pide el resumen
- **THEN** recibe exactamente el saldo, el periodo, las cuotas y los pagos que devuelven `saldo`, `cuotas` y `pagos`

#### Scenario: Sin perfil de asociado
- **WHEN** personal u operador piden el resumen
- **THEN** reciben `403`

#### Scenario: Una sola solicitud por visita
- **WHEN** el asociado abre el portal
- **THEN** la interfaz hace una sola solicitud de datos del portal

### Requirement: Contexto de filas en una sentencia
El sistema SHALL preparar el rol y la JASS de cada transacción con una sola sentencia, local a la transacción, y SHALL mantener el mismo aislamiento entre JASS.

#### Scenario: Aislamiento intacto
- **WHEN** una transacción fija la JASS A
- **THEN** no ve ni escribe filas de la JASS B, y al terminar la conexión vuelve a su rol normal

### Requirement: Autorización en una consulta
El sistema SHALL resolver cada solicitud autenticada con una sola consulta a la base que lea el usuario, su membresía activa y el estado de su JASS, y SHALL seguir rechazando al instante cuentas desactivadas, sin membresía activa o de una JASS suspendida.

#### Scenario: Cuenta desactivada
- **WHEN** se desactiva la cuenta de un asociado con sesión abierta
- **THEN** su siguiente solicitud se rechaza

### Requirement: Conexiones compatibles con el balanceador
El servidor HTTP SHALL mantener las conexiones inactivas más tiempo que el balanceador (65 s) para no cerrar una conexión que este reutiliza.

#### Scenario: Tiempos configurados
- **WHEN** la API arranca
- **THEN** `keepAliveTimeout` es 65 s y `headersTimeout` es mayor
