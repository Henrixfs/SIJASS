# Documentos de la JASS

## Purpose

Permitir que cada JASS use sus propios documentos como única base del asistente, sin mezclar organizaciones ni enviar lo que no deba salir.

## ADDED Requirements

### Requirement: Carga de documentos
El sistema SHALL permitir al Consejo cargar un documento PDF con texto o TXT de hasta 5 MiB y 200 páginas, con un título de 1 a 150 caracteres y la confirmación de que es público, no tiene datos personales y se enviará al proveedor del modelo.

#### Scenario: Carga válida
- **WHEN** el Consejo carga un PDF con texto, con título y confirmación
- **THEN** se guarda el texto por página para su JASS, se registra un evento de auditoría sin el contenido y la respuesta informa cuántas páginas se usarán

#### Scenario: Sin confirmación
- **WHEN** la carga llega sin la confirmación
- **THEN** se responde 422 y no se guarda nada

#### Scenario: Formato o contenido no admitido
- **WHEN** el cuerpo no es PDF ni TXT, el PDF no se puede leer o no tiene texto
- **THEN** se rechaza con un motivo claro y no se guarda nada

#### Scenario: Sin permiso
- **WHEN** Tesorería, Operación o un asociado intentan cargar o eliminar
- **THEN** reciben acceso denegado y nada cambia

#### Scenario: Repetido
- **WHEN** se carga otra vez el mismo archivo en la misma JASS
- **THEN** se responde 409 y no se duplica

### Requirement: Límites de la biblioteca
El sistema SHALL aceptar como máximo 20 documentos y 200 000 caracteres utilizables por JASS, y SHALL rechazar un documento sin ninguna página utilizable.

#### Scenario: Tope superado
- **WHEN** una carga haría superar alguno de los topes
- **THEN** se rechaza y la biblioteca no cambia

### Requirement: Páginas utilizables
Para un documento cargado, el sistema SHALL NOT usar ni enviar páginas con contenido de dosificación, correos, DNI de 8 dígitos o celulares, y SHALL informar cuántas excluyó.

#### Scenario: Página con DNI
- **WHEN** un documento tiene una página con un DNI y otra sin él
- **THEN** solo la segunda llega al asistente y la lista indica una página excluida

#### Scenario: Referencias y fechas
- **WHEN** una página cita una norma como «D.S. 007-2021» o una fecha
- **THEN** la página se usa

### Requirement: Base del asistente por JASS
Si la JASS tiene documentos cargados, el asistente SHALL responder solo con ellos y SHALL identificarlos como cargados sin revisión técnica; si no tiene ninguno, SHALL usar el corpus configurado como antes.

#### Scenario: Con documentos propios
- **WHEN** una JASS con documentos pregunta algo que ellos responden
- **THEN** la respuesta cita solo páginas de sus documentos y no del corpus de ejemplo

#### Scenario: Sin información
- **WHEN** la pregunta no está en sus documentos
- **THEN** el asistente declara que no hay información, sin inventarla

#### Scenario: Otra JASS
- **WHEN** otra JASS consulta o pide eliminar un documento ajeno
- **THEN** no lo ve ni se envía al proveedor, y la eliminación se deniega

### Requirement: Eliminación de documentos
El sistema SHALL permitir al Consejo eliminar un documento de su JASS y auditarlo.

#### Scenario: Eliminar el último
- **WHEN** el Consejo elimina su único documento
- **THEN** el asistente vuelve al corpus configurado

### Requirement: Pantalla de documentos
La pestaña *Asistente* SHALL mostrar la biblioteca vigente; solo al Consejo SHALL ofrecer cargar, con la confirmación visible, y eliminar.

#### Scenario: Consejo carga desde la pantalla
- **WHEN** el Consejo elige un archivo, marca la confirmación y lo sube
- **THEN** aparece en la biblioteca con sus páginas usadas y excluidas

#### Scenario: Otro rol
- **WHEN** Operación abre la pestaña
- **THEN** ve la lista y no ve los controles de carga ni de eliminación
