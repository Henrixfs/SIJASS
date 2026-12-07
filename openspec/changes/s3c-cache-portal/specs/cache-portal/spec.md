# Caché del portal

## Purpose

Reutilizar el estado de cuenta del portal del asociado sin perder frescura, aislamiento ni autorización.

## ADDED Requirements

### Requirement: Reutilización del portal
Con la caché configurada, el sistema SHALL reutilizar el estado de cuenta del portal de un asociado mientras no cambie nada de lo que se calcula ni el mes vigente; sin caché configurada SHALL calcularlo siempre y SHALL NOT consultar la marca de versión.

#### Scenario: Segunda visita sin cambios
- **WHEN** un asociado consulta su portal dos veces sin escrituras de por medio
- **THEN** recibe lo mismo y el estado de cuenta se calcula una sola vez

#### Scenario: Visitas simultáneas
- **WHEN** llegan varias consultas del mismo asociado a la vez y no hay nada guardado
- **THEN** el estado de cuenta se calcula una sola vez para todas

### Requirement: Frescura del portal
El portal SHALL reflejar en la consulta siguiente cualquier pago, reversa, generación de cuotas o baja confirmados, y el cambio de mes, aunque haya una entrada guardada.

#### Scenario: Pago y reversa
- **WHEN** el personal registra un pago del asociado y luego lo revierte
- **THEN** el portal muestra el pago y el saldo nuevo, y después el pago revertido y el saldo anterior

#### Scenario: Cambio de mes
- **WHEN** empieza un mes nuevo sin escrituras
- **THEN** el portal vuelve a calcular el saldo con el periodo nuevo

### Requirement: Aislamiento del portal en caché
Cada entrada SHALL pertenecer a una sola JASS y a un solo asociado; un asociado SHALL recibir solo su estado de cuenta y SHALL validarse el permiso antes de tocar la caché.

#### Scenario: Dos asociados
- **WHEN** dos asociados de la misma JASS consultan su portal con entradas guardadas
- **THEN** cada uno recibe solo lo suyo

#### Scenario: Sin perfil de asociado
- **WHEN** personal u operador piden el portal
- **THEN** se deniega sin leer la caché

### Requirement: Caché que falla o miente
Un fallo de la caché, o una entrada dañada o con otra forma, SHALL NOT hacer fallar ni alterar la respuesta: el sistema SHALL calcular desde la base.

#### Scenario: Entrada dañada
- **WHEN** lo guardado no es un estado de cuenta válido o es de otro asociado
- **THEN** se ignora y se calcula desde la base
