## Why

Con la demo desplegada en AWS, el Resumen y «Cuotas y pagos» tardaban en abrir y algunos cobros no se podían registrar.

- Las dos pantallas pedían el padrón y después un estado de cuenta por asociado (2 001 solicitudes con 2 000 asociados), y las repetían al cambiar de pantalla o registrar un pago. El servidor respondía rápido: el tiempo se iba en la cantidad de solicitudes.
- El cajón de cobro, abierto antes de que llegaran los datos, quedaba sin persona elegida y con el botón apagado. Si fallaba la lectura de las cuotas no mostraba el error. Mostraba a todos los deudores sin buscador.

El cambio `paginar-padron` resuelve lo mismo en «Asociados»; este lo completa.

## What Changes

- La API entrega las cifras de la caja ya sumadas (`GET /v1/caja/resumen`) y los pagos por páginas (`GET /v1/pagos`).
- El Resumen y «Cuotas y pagos» usan esas dos consultas.
- El cajón de cobro busca por nombre o DNI, muestra pocas personas, dice a quién se cobra, informa los errores con reintento y vuelve a leer la cuenta si el servidor rechaza el pago.
- El estado de cuenta lee solo las membresías de su asociado.

## Capabilities

### Modified Capabilities

- `cuotas-y-pagos`: resumen de caja, lista paginada de pagos y reglas del cobro en pantalla.

## Impact

API (dos rutas nuevas, sin migraciones ni dependencias nuevas), contrato OpenAPI y colección Postman, interfaz de Consejo y Tesorería. Las rutas anteriores no cambian.
