## ADDED Requirements

### Requirement: Consulta paginada del padrón
El sistema SHALL ofrecer al personal autorizado páginas de hasta 50 asociados de su JASS, con búsqueda por nombre o documento y filtros aplicados a todo el padrón. La respuesta SHALL incluir los contadores globales, el importe total pendiente y hasta cuatro cuotas recientes por fila. El historial completo se consulta al abrir la cuenta.

#### Scenario: Coincidencia fuera de la primera página
- **WHEN** se busca un asociado que no figuraba en la primera página
- **THEN** la API devuelve las coincidencias paginadas y conserva los totales globales
