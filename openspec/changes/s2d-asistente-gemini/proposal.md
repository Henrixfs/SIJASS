# Proposal

## Why

El asistente documental busca por palabras y responde solo con fragmentos literales: rechaza preguntas cubiertas por los documentos si usan otras palabras, y no es la «respuesta generada a partir de fragmentos recuperados» que pide RF13. El usuario eligió **Gemini** y pidió el 2026-11-29 un asistente que reciba cualquier pregunta, responda solo con la base de conocimiento y diga que no hay información cuando no la haya, para evitar alucinaciones. Pidió entregarlo **por etapas**; este cambio es la **etapa 1**.

## What Changes

- Respuesta opcional con Gemini: el modelo recibe las páginas permitidas de la base, redacta **solo** a partir de ellas y declara cuando no responden la pregunta.
- Cualquier pregunta llega al modelo, salvo los pedidos de dosis o tratamiento, que se siguen rechazando localmente. Antes de enviarla se ocultan datos identificables y nombres probables.
- Cada frase generada se verifica contra sus citas; las citas literales se muestran siempre y la explicación se rotula como IA.
- Solo si todos los documentos son de **EJEMPLO** y la base es pequeña; sin proveedor, o sin clave, el comportamiento es el actual.
- Caída controlada a la búsqueda local (8 s, sin reintentos, pausa tras rechazos) y límites de uso por proceso.
- La auditoría `asistente.consulta` añade el resultado de la redacción, sin contenido.
- Configuración por variables `ASISTENTE_LLM_*`; la clave la pone el usuario y no se versiona.
- ADR-019: Gemini llamado desde NestJS; desvío provisional de ADR-007.

Etapas posteriores, en cambios aparte: **2**, búsqueda por significado para elegir qué partes de la base recibe el modelo (RAG completo); **3**, pantalla para subir y aprobar documentos.

Fuera de alcance: las etapas 2 y 3; servicio FastAPI y pgvector; corpus aprobado; cálculo de dosis; conversación con historial; streaming; herramientas, búsqueda web o archivos del proveedor; acceso de asociados; otros proveedores; despliegue.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `asistente-documental`: admite una respuesta generada y verificada sobre la base, abstención decidida también por el modelo, y define qué datos salen hacia el proveedor, cómo se comporta ante fallos y qué registra la auditoría.

## Impact

Dominio y caso de uso del asistente, un adaptador HTTP nuevo (sin dependencias nuevas), configuración y composición de la API, contrato OpenAPI (campos opcionales, compatible), pestaña *Asistente*, archivos de entorno de ejemplo, Compose de despliegue y documentación. Sin migraciones. Un servicio externo nuevo que recibe fuera del Perú las páginas de la base y las preguntas; un nombre no detectado podría viajar con ellas. Aporta a C02, C04, C05 y C07, sin declarar criterios cumplidos antes de comprobar evidencia.
