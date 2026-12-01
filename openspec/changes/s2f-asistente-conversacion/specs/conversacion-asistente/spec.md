# Conversación con el asistente

## Purpose

Que quienes administran la JASS conversen con un asistente cercano que razona sobre sus documentos, aconseja y ofrece ayuda.

## ADDED Requirements

### Requirement: Conversación
El sistema SHALL permitir al personal enviar un mensaje con los turnos anteriores y SHALL responder con un mensaje, las páginas en que se apoya y hasta tres preguntas sugeridas.

#### Scenario: Seguimiento
- **WHEN** la persona envía un mensaje que depende de un turno anterior
- **THEN** el modelo recibe los últimos turnos junto con el mensaje

#### Scenario: Sin permiso o mensaje inválido
- **WHEN** un asociado intenta conversar, o el mensaje está vacío o supera 500 caracteres
- **THEN** se deniega con 403 o se rechaza con 422 sin llamar al modelo

### Requirement: Respuestas razonadas sobre los documentos
Con el modelo activo, el sistema SHALL entregarle las páginas utilizables como única fuente de datos y permitirle explicar, resumir, aconsejar y proponer pasos. La respuesta SHALL mostrarse rotulada como generada por IA con las páginas que declare, ignorando las que no existan.

#### Scenario: Pedido de consejos
- **WHEN** la persona pide consejos sobre un tema de sus documentos
- **THEN** recibe una respuesta redactada, rotulada como IA, con las páginas consultadas para comprobarla

#### Scenario: Respuesta ilegible
- **WHEN** el modelo devuelve algo sin la forma esperada
- **THEN** se contesta con la búsqueda local y se avisa que la redacción no está disponible

### Requirement: Dosis y tratamiento
El sistema SHALL NOT llamar al modelo ante un pedido de dosis o tratamiento, y SHALL retirar de la respuesta del modelo las oraciones con dosificación o instrucciones de aplicar cloro, avisando que se omitieron.

#### Scenario: Pregunta de dosis
- **WHEN** el mensaje pide cuánto cloro agregar
- **THEN** se rechaza con amabilidad y sin cantidades

#### Scenario: Dosis en la respuesta
- **WHEN** la respuesta del modelo incluye una cantidad de cloro
- **THEN** esa oración no se muestra y se avisa

### Requirement: Privacidad y registro
El sistema SHALL ocultar los datos identificables del mensaje y de los turnos antes de enviarlos, SHALL NOT guardar la conversación y SHALL auditar solo el tipo de respuesta y conteos.

#### Scenario: Turno anterior con DNI
- **WHEN** un turno anterior contiene un DNI
- **THEN** el modelo recibe una marca en su lugar y la auditoría no guarda texto

### Requirement: Disponibilidad sin modelo
Sin proveedor o ante su fallo, la conversación SHALL seguir respondiendo con mensajes fijos y la búsqueda local.

#### Scenario: Proveedor caído
- **WHEN** el proveedor no responde
- **THEN** se contesta con la búsqueda local y se avisa que la redacción no está disponible

### Requirement: Pantalla de conversación
La pestaña *Asistente* SHALL presentar la conversación como un chat con saludo inicial, sugerencias que se envían al tocarlas y una forma de empezar de nuevo, mostrando todo como texto.

#### Scenario: Tocar una sugerencia
- **WHEN** la persona toca una pregunta sugerida
- **THEN** se envía como su mensaje y la respuesta aparece debajo
