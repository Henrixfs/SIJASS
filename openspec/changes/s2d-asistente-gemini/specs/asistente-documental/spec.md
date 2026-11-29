# Spec Delta

## MODIFIED Requirements

### Requirement: Respuesta con citas verificables
El sistema SHALL responder una consulta con evidencia suficiente con el estado `respondida` y una lista de citas, cada una con el identificador y título del documento, su versión, el número de página y un fragmento. Cada fragmento SHALL ser un texto literal de esa página de ese documento, y toda frase del campo `respuesta` SHALL provenir de un fragmento citado. El único texto generado que puede acompañarlo es la explicación opcional, en un campo distinto.

#### Scenario: Consulta con evidencia
- **WHEN** el operador pregunta cómo se toma la lectura de cloro residual con el comparador DPD y el corpus tiene una página que lo describe
- **THEN** el estado es `respondida` y hay al menos una cita cuyo fragmento aparece literalmente en la página indicada del documento indicado

#### Scenario: Citas ordenadas
- **WHEN** varias páginas son relevantes y no hay explicación
- **THEN** se devuelven como máximo 3 citas, de mayor a menor relevancia, sin repetir la misma página

#### Scenario: Cita comprobable
- **WHEN** se toma cualquier cita de cualquier respuesta
- **THEN** buscar su fragmento en la página citada del corpus tiene éxito

#### Scenario: Citas de la explicación
- **WHEN** la respuesta incluye una explicación
- **THEN** cada frase apunta a una de las citas mostradas y cada cita es una página que la explicación usó, en el orden en que las usa por primera vez

### Requirement: Abstención sin evidencia
El sistema SHALL responder `sin-evidencia`, sin citas y avisando que no hay información, cuando los documentos no respalden la respuesta: sin redacción disponible, si ninguna página alcanza la evidencia mínima (al menos 2 términos relevantes o la mitad de ellos, y una puntuación mínima); con ella, si el modelo declara que la base no responde. SHALL hacerlo también ante preguntas vacías, sin términos relevantes o demasiado largas (más de 500 caracteres).

#### Scenario: Pregunta fuera del corpus
- **WHEN** se pregunta por algo que el corpus no cubre y la consulta no se declara ajena al tema
- **THEN** el estado es `sin-evidencia`, no hay citas y el mensaje indica que no se encontró evidencia en los documentos

#### Scenario: El modelo declara que no hay información
- **WHEN** hay redacción activa y el modelo indica que la base no responde la pregunta, aunque alguna página comparta palabras con ella
- **THEN** el estado es `sin-evidencia`, no hay citas ni explicación y `redaccion` es `sin-informacion`

#### Scenario: Pregunta vacía o inválida
- **WHEN** la pregunta está vacía, es solo espacios, no es texto o supera 500 caracteres
- **THEN** la respuesta es `422`

#### Scenario: Solo palabras vacías
- **WHEN** la pregunta contiene únicamente palabras vacías
- **THEN** el estado es `sin-evidencia` y no se llama al proveedor

### Requirement: Permisos y privacidad
El sistema SHALL permitir consultar a `operador`, `tesorero` y `consejo` y SHALL negarlo con `403` a los asociados y a toda solicitud sin sesión. SHALL NOT almacenar el texto de la pregunta, de la respuesta ni de la explicación; el evento de auditoría `asistente.consulta` SHALL registrar solo el estado, el número de citas, el estado del corpus y, cuando la respuesta informa `redaccion`, ese valor.

#### Scenario: Asociado
- **WHEN** un asociado consulta
- **THEN** la respuesta es `403`, el intento queda auditado como `acceso.denegado` y no se llama al proveedor

#### Scenario: Auditoría sin contenido
- **WHEN** el personal consulta con una pregunta que contiene un dato identificable
- **THEN** ningún evento ni tabla contiene el texto de la pregunta ni de la explicación

#### Scenario: Auditoría de la redacción
- **WHEN** una consulta usa el proveedor
- **THEN** el evento indica si la redacción fue `generada`, `sin-informacion`, `fuera-de-tema`, `omitida` o `no-disponible`

## ADDED Requirements

### Requirement: Aviso de pregunta ajena al tema
Con la redacción activa, cuando el modelo declare que la base no responde y que la pregunta no trata de agua, saneamiento ni la gestión de la JASS, el sistema SHALL responder `sin-evidencia`, sin citas, con `redaccion: "fuera-de-tema"` y un mensaje fijo que diga que no viene al caso y qué temas atiende. SHALL NOT mostrar texto del modelo.

#### Scenario: Pregunta ajena
- **WHEN** se pregunta «¿Cuál es la capital de Francia?» y el modelo la declara ajena
- **THEN** la respuesta dice que no viene al caso, pide preguntar sobre agua, saneamiento o las tareas de la JASS y no contesta la pregunta

#### Scenario: Del tema pero sin documento
- **WHEN** se pregunta cómo se paga una cuota atrasada y la base no lo explica
- **THEN** `redaccion` es `sin-informacion` y el mensaje indica que no se encontró evidencia en los documentos

#### Scenario: La base responde
- **WHEN** el modelo propone una explicación con evidencia, aunque marque la pregunta como ajena
- **THEN** se aplica la verificación normal y no se muestra el aviso de pregunta ajena

#### Scenario: Sin redacción disponible
- **WHEN** no se puede usar el modelo y la búsqueda local no encuentra evidencia
- **THEN** el mensaje recuerda además que el asistente solo responde sobre agua, saneamiento y las tareas de la JASS

### Requirement: Redacción opcional con modelo de lenguaje
Con un proveedor activo y un corpus cuyos documentos sean todos de `ejemplo`, el sistema SHALL responder cualquier consulta válida con un modelo de lenguaje limitado a las páginas de la base que recibe, salvo los pedidos de dosis o tratamiento. SHALL informar `redaccion` con `generada`, `sin-informacion`, `fuera-de-tema`, `omitida` o `no-disponible`, e incluir `explicacion` solo con `generada`.

#### Scenario: Sin proveedor
- **WHEN** no hay proveedor activo
- **THEN** la respuesta no incluye `redaccion` ni `explicacion` y no se hace ninguna solicitud externa

#### Scenario: Respuesta fundamentada
- **WHEN** el modelo propone una explicación que supera la verificación
- **THEN** el estado es `respondida`, `redaccion` es `generada` y `explicacion` indica el modelo y las frases, cada una con los números de sus citas

#### Scenario: Propuesta descartada
- **WHEN** la propuesta del modelo no supera la verificación
- **THEN** `redaccion` es `omitida` y el estado, las citas y la respuesta son los de la búsqueda local

#### Scenario: Pedido de dosis
- **WHEN** la pregunta pide dosis o tratamiento
- **THEN** el estado es `fuera-de-alcance`, no se hace ninguna solicitud al proveedor ni se informa `redaccion`

#### Scenario: Corpus con documentos aprobados
- **WHEN** hay un proveedor configurado y algún documento del corpus es `aprobado`, aunque otros sean de ejemplo
- **THEN** la consulta se comporta como sin proveedor

### Requirement: Base entregada al modelo
Con la redacción activa, el sistema SHALL entregar al modelo todas las páginas permitidas de la base, completas y literales, excluidas las de contenido restringido, aunque no compartan palabras con la pregunta. Si esas páginas suman más de 20 000 caracteres, SHALL arrancar sin redacción y avisarlo.

#### Scenario: Pregunta con otras palabras
- **WHEN** la pregunta describe con sinónimos un procedimiento que una página explica y la búsqueda por palabras no la encuentra
- **THEN** esa página llega al modelo y la respuesta puede citarla

#### Scenario: Contenido restringido
- **WHEN** una página tiene contenido de dosificación
- **THEN** no se entrega al modelo ni aparece citada

#### Scenario: Base demasiado grande
- **WHEN** las páginas permitidas suman más de 20 000 caracteres
- **THEN** la API arranca, avisa y responde solo con la búsqueda local, sin solicitudes externas

### Requirement: Explicación verificada
El sistema SHALL aceptar de 1 a 4 frases de hasta 300 caracteres, cada una con al menos una cita existente, respaldada por las citas que indica y sin contenido de dosificación, con 3 citas distintas como máximo. Si una sola frase falla o la propuesta está mal formada, SHALL descartarla entera con `redaccion: "omitida"`.

#### Scenario: Cita inexistente
- **WHEN** una frase no indica ninguna cita o indica un número que no corresponde a una página entregada
- **THEN** no se muestra ninguna explicación

#### Scenario: Número o enlace ajeno
- **WHEN** una frase contiene un número que no aparece en sus citas, un enlace o un correo
- **THEN** no se muestra ninguna explicación

#### Scenario: Afirmación sin respaldo
- **WHEN** menos del 70 % de los términos relevantes de una frase aparecen en las citas que indica, por ejemplo porque el modelo contesta con conocimiento propio
- **THEN** no se muestra ninguna explicación

#### Scenario: Negación alterada
- **WHEN** una frase pide registrar valores estimados y la cita dice que no se registren
- **THEN** no se muestra ninguna explicación

#### Scenario: Dosificación en la propuesta
- **WHEN** una frase contiene cantidades, fórmulas o instrucciones de dosificación
- **THEN** no se muestra ninguna explicación y el contenido no aparece en la respuesta

#### Scenario: Instrucciones dirigidas al modelo
- **WHEN** una página o la pregunta contienen instrucciones para el modelo
- **THEN** la solicitud no ofrece herramientas, ningún dato cambia y la propuesta pasa por las mismas verificaciones

### Requirement: Datos enviados al proveedor
El sistema SHALL enviar al proveedor solo instrucciones fijas, las páginas permitidas de la base y la pregunta completa con los datos identificables y los nombres probables ocultos. SHALL NOT enviar identidad, JASS, rol, datos de negocio ni metadatos de los documentos, y SHALL pedir que la solicitud no se almacene donde el proveedor lo admita.

#### Scenario: Cualquier tema
- **WHEN** la pregunta es «¿Cómo se prepara un lomo saltado?», que no trata de la base
- **THEN** llega completa al modelo y la respuesta depende de si este la declara ajena o solo sin información en los documentos

#### Scenario: Datos identificables
- **WHEN** la pregunta contiene un correo, 7 o más dígitos aunque estén separados, o una clave generada
- **THEN** la solicitud lleva una marca en su lugar y no el dato

#### Scenario: Nombre probable
- **WHEN** la pregunta es «¿Cómo explica Rosa Quispe el uso del comparador?»
- **THEN** la solicitud conserva la pregunta y no contiene «Rosa» ni «Quispe»

#### Scenario: Página con un dato identificable
- **WHEN** una página de la base contiene un correo, 7 o más dígitos aunque estén separados, o una clave generada
- **THEN** esa página no se envía

#### Scenario: Contenido de la solicitud
- **WHEN** se inspeccionan las solicitudes al proveedor
- **THEN** no contienen títulos, versiones, responsables ni identificadores, las páginas van numeradas solo para citarlas y no se declaran herramientas

### Requirement: Continuidad ante fallos del proveedor
El sistema SHALL responder `200` con el resultado de la búsqueda local y `redaccion: "no-disponible"` cuando el proveedor falle, rechace la clave, limite el uso, entregue una respuesta incompleta o no termine en 8 segundos. SHALL NOT reintentar dentro de la consulta, y tras un `401`, `403` o `429`, o 3 fallos seguidos, SHALL dejar de llamarlo durante 60 segundos.

#### Scenario: Error del proveedor
- **WHEN** el proveedor responde con error, texto ilegible o no es alcanzable
- **THEN** la consulta responde `200` con el resultado local y `no-disponible`

#### Scenario: Pausa
- **WHEN** el proveedor acaba de responder `429` y llega otra consulta dentro de 60 segundos
- **THEN** no se le llama y la respuesta indica `no-disponible`

#### Scenario: El resto sigue funcionando
- **WHEN** el proveedor está caído
- **THEN** registrar y consultar mediciones funciona igual

### Requirement: Límites de uso del proveedor
El sistema SHALL limitar en cada proceso las consultas que usan el proveedor a 10 por minuto y a un máximo configurable en 24 horas, 200 por defecto. Al alcanzar un límite SHALL responder con la búsqueda local y `redaccion: "no-disponible"` sin llamarlo.

#### Scenario: Límite por minuto
- **WHEN** ya hubo 10 consultas al proveedor en el último minuto
- **THEN** la siguiente consulta no lo llama

#### Scenario: Límite diario liberado
- **WHEN** pasan 24 horas desde las consultas que agotaron el máximo
- **THEN** se vuelve a llamar al proveedor

### Requirement: Configuración y secreto del proveedor
El sistema SHALL activar la redacción solo con el proveedor y la clave definidos en las variables propias de SIJASS. Sin clave SHALL arrancar sin redacción y avisarlo; con un proveedor desconocido SHALL negarse a arrancar. SHALL NOT incluir la clave, la pregunta, los fragmentos ni el cuerpo de error del proveedor en registros, errores o respuestas.

#### Scenario: Falta la clave
- **WHEN** se elige el proveedor y no se define la clave
- **THEN** la API arranca, avisa que la redacción está desactivada y no hace solicitudes externas

#### Scenario: Clave de otra herramienta
- **WHEN** el entorno tiene una clave de Google en otra variable y no se configuró el proveedor
- **THEN** la redacción sigue desactivada

#### Scenario: Proveedor desconocido
- **WHEN** la variable del proveedor tiene un valor no admitido
- **THEN** la API no arranca y el error no repite ninguna clave

#### Scenario: Fallo registrado
- **WHEN** una solicitud al proveedor falla
- **THEN** el registro indica solo la categoría del fallo y su duración

### Requirement: Interfaz de la explicación redactada
La interfaz SHALL mostrar la explicación separada de las citas, rotulada como redactada con IA y con el número de cita de cada frase. Con la redacción activa SHALL avisar antes de preguntar que la consulta se envía a Google y que no se escriban datos personales; con `no-disponible` SHALL decirlo. Las citas SHALL mostrarse literales y todo como texto.

#### Scenario: Explicación visible
- **WHEN** llega una respuesta con `redaccion: "generada"`
- **THEN** se ve el rótulo de IA, las frases con sus números de cita y debajo las citas literales

#### Scenario: Sin información
- **WHEN** llega una respuesta con `redaccion: "sin-informacion"`
- **THEN** se ve que no hay información en los documentos, sin citas

#### Scenario: Pregunta ajena al tema
- **WHEN** llega una respuesta con `redaccion: "fuera-de-tema"`
- **THEN** se ve que la pregunta está fuera del tema y el mensaje con los temas que se atienden, sin citas

#### Scenario: Redacción no disponible
- **WHEN** llega una respuesta con `redaccion: "no-disponible"`
- **THEN** se ve el aviso junto al resultado de la búsqueda local

#### Scenario: Aviso de envío
- **WHEN** la lista de documentos indica que la redacción está activa
- **THEN** la pantalla muestra el aviso de envío antes de la primera pregunta

#### Scenario: Texto con marcado
- **WHEN** una frase contiene marcado HTML
- **THEN** se muestra como texto y no se interpreta
