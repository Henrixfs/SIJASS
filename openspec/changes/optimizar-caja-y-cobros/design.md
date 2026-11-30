## Decisiones

- **D1. Sumar en la capa de aplicación.** `ConsultarResumenDeCaja` y `ListarPagos` leen asociados, cuotas y pagos de la JASS (tres consultas) y usan las mismas funciones del dominio que el estado de cuenta (`pendienteDeCuota`, `saldoAsociado`). Así las cifras no pueden contradecir las reglas ya probadas y no hace falta escribirlas otra vez en SQL.
- **D2. Límite conocido.** El servidor sigue leyendo todos los registros de la JASS en cada consulta; la paginación no es en SQL. Es suficiente para el volumen de la demo (ver las mediciones en `tasks.md`). Si el historial crece, el siguiente paso es sumar y paginar en la base.
- **D3. Rutas nuevas, contratos anteriores intactos.** `GET /v1/asociados` sin parámetros se conserva para otros clientes.
- **D4. Cobro sin ambigüedad.** La búsqueda usa `GET /v1/asociados?filtro=deuda` con seis resultados. Sin búsqueda se propone a la primera persona; con una búsqueda de un solo resultado se la elige; con varios, no se puede cobrar hasta elegir. La pantalla escribe el nombre y el DNI de la cuenta leída, que es la que se cobra.
- **D5. Cuenta releída tras un rechazo.** Ante `409` o `422` se vuelve a leer la cuenta; si la cuota elegida dejó de estar pendiente, no se pasa sola a otra.

## Alternativas descartadas

- Agrandar las instancias: el servidor no estaba saturado.
- Guardar las cifras en caché: añade invalidación y no reduce las solicitudes del navegador.
