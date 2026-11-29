# cache-padron Specification

## Purpose
Reutilizar el listado del padrón sin perder frescura, aislamiento ni disponibilidad.

## Requirements

### Requirement: Caché opcional
El sistema SHALL funcionar sin caché configurada y SHALL NOT exigir Redis para arrancar ni para responder.

#### Scenario: Sin configuración
- **WHEN** la API arranca sin `REDIS_URL`
- **THEN** el listado se calcula desde PostgreSQL en cada solicitud

#### Scenario: Caché caída
- **WHEN** la caché configurada no responde
- **THEN** el listado se entrega correcto desde PostgreSQL y la solicitud no falla

### Requirement: Reutilización
Con caché disponible, el sistema SHALL reutilizar el listado de una JASS mientras no cambien sus datos ni el mes vigente.

#### Scenario: Segunda lectura sin cambios
- **WHEN** personal autorizado pide el listado dos veces sin cambios intermedios
- **THEN** la segunda respuesta es igual a la primera sin volver a consultar asociados, cuotas ni pagos

#### Scenario: Cambio de mes
- **WHEN** comienza un nuevo mes en Lima sin ninguna escritura
- **THEN** el listado se recalcula con el nuevo periodo

#### Scenario: Lecturas simultáneas sin entrada guardada
- **WHEN** varias solicitudes de la misma JASS llegan a la vez y no hay entrada vigente
- **THEN** el proceso calcula el listado una sola vez y todas reciben ese resultado

### Requirement: Frescura tras una escritura
Una vez confirmada una escritura que afecta al listado, el sistema SHALL NOT entregar a solicitudes posteriores una versión anterior a ella.

#### Scenario: Pago y reversa
- **WHEN** se confirma un pago o su reversa
- **THEN** la siguiente lectura muestra el saldo actualizado

#### Scenario: Cambios del padrón y del acceso
- **WHEN** se registra o se da de baja un asociado, se generan cuotas, o se crea o desactiva un acceso
- **THEN** la siguiente lectura refleja el cambio

#### Scenario: Escritura revertida
- **WHEN** una transacción se revierte
- **THEN** la versión del padrón no cambia

### Requirement: Aislamiento y autorización
El sistema SHALL exigir el permiso antes de consultar la caché y SHALL separar las entradas por JASS.

#### Scenario: Otra JASS
- **WHEN** el personal de dos JASS pide su listado
- **THEN** cada una recibe solo sus asociados, también con entradas guardadas

#### Scenario: Sin permiso
- **WHEN** una cuenta sin permiso de lectura del padrón pide el listado con una entrada guardada
- **THEN** recibe acceso denegado y no se consulta la caché

### Requirement: Protección de lo guardado
Las entradas SHALL vencer en un plazo máximo de una hora, el sistema SHALL NOT registrar su contenido ni la dirección de la caché, y un contenido ilegible SHALL tratarse como ausente.

#### Scenario: Contenido dañado
- **WHEN** la entrada guardada no se puede interpretar
- **THEN** el listado se recalcula desde PostgreSQL
