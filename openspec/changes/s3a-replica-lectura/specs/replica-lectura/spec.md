# Réplica de lectura

## Purpose

Repartir las lecturas del portal del asociado hacia una réplica de PostgreSQL sin perder frescura, seguridad ni disponibilidad.

## ADDED Requirements

### Requirement: Réplica opcional
El sistema SHALL funcionar sin réplica configurada y SHALL NOT exigirla para arrancar ni para responder.

#### Scenario: Sin configuración
- **WHEN** la API arranca sin `DATABASE_URL_LECTURA`
- **THEN** todas las consultas, incluidas las del portal, van a la base principal

#### Scenario: Dirección inválida
- **WHEN** `DATABASE_URL_LECTURA` no es una dirección `postgres://` o `postgresql://`
- **THEN** la API no arranca y el error no repite la dirección

### Requirement: Lecturas del portal en la réplica
Con réplica configurada, el sistema SHALL leer el saldo, las cuotas y los pagos del portal del asociado desde la réplica, en una transacción de solo lectura con la misma seguridad por filas que la principal.

#### Scenario: Portal con réplica
- **WHEN** un asociado consulta su saldo, sus cuotas o sus pagos
- **THEN** la consulta se ejecuta en la réplica y devuelve solo datos de su JASS y de su cuenta

#### Scenario: Solo lectura
- **WHEN** un caso de uso que lee de la réplica intentara escribir
- **THEN** la base lo rechaza y no se modifica ningún dato

### Requirement: Escrituras y autorización en la principal
El sistema SHALL ejecutar en la base principal toda escritura, la autorización de cada solicitud y las consultas del personal.

#### Scenario: Cuenta desactivada
- **WHEN** se desactiva una cuenta o se suspende una JASS
- **THEN** la siguiente solicitud de esa cuenta se rechaza aunque la réplica aún no tenga el cambio

#### Scenario: Personal tras un cobro
- **WHEN** el personal registra un pago y vuelve a consultar el padrón o el estado de cuenta
- **THEN** ve el saldo actualizado

### Requirement: Respaldo en la principal
Si la réplica no responde o cancela la consulta, el sistema SHALL repetir la lectura en la base principal y SHALL NOT fallar la solicitud por esa causa.

#### Scenario: Réplica caída
- **WHEN** la réplica no acepta conexiones
- **THEN** el portal responde correctamente desde la principal

#### Scenario: Cortocircuito
- **WHEN** la réplica acaba de fallar
- **THEN** durante un intervalo breve las lecturas van directo a la principal, sin esperar a la réplica, y después se vuelve a probar

#### Scenario: Error de negocio
- **WHEN** la lectura en la réplica falla por un permiso o un recurso ajeno
- **THEN** el error se entrega tal cual y la lectura no se repite en la principal

### Requirement: Tamaño de los pools
El sistema SHALL permitir fijar el número máximo de conexiones con `DB_POOL_MAX` y SHALL usar 10 si no se define.

#### Scenario: Valor fuera de rango
- **WHEN** `DB_POOL_MAX` no es un entero de 1 a 200
- **THEN** la API no arranca
