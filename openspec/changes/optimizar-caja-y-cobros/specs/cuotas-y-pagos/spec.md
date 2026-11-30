## ADDED Requirements

### Requirement: Resumen de la caja calculado por el sistema
El sistema SHALL entregar al personal autorizado, en una sola consulta y solo con datos de su JASS, lo emitido, cobrado y pendiente, la cobranza de los últimos cuatro periodos, el importe de la cuota vigente, cuántos asociados activos deben, los dos mayores saldos y los tres últimos pagos vigentes. Un pago revertido SHALL NOT contar como cobrado. Las pantallas SHALL NOT pedir un estado de cuenta por asociado para mostrar estas cifras.

#### Scenario: Cifras con un pago parcial y uno revertido
- **WHEN** el personal consulta el resumen tras un pago completo, uno parcial y uno revertido
- **THEN** lo cobrado suma solo los pagos vigentes y lo pendiente es lo emitido menos lo cobrado

#### Scenario: Perfil sin permiso
- **WHEN** Operación o un asociado pide el resumen
- **THEN** el sistema responde acceso denegado sin datos

### Requirement: Lista paginada de pagos
El sistema SHALL ofrecer al personal autorizado los pagos de su JASS, vigentes y revertidos, del más reciente al más antiguo, en páginas de hasta 50 con el nombre del asociado, el periodo y los totales.

#### Scenario: Página fuera de rango
- **WHEN** se pide una página posterior a la última
- **THEN** el sistema devuelve la última página

#### Scenario: Límite inválido
- **WHEN** se piden más de 50 pagos por página
- **THEN** el sistema rechaza la consulta como dato inválido

### Requirement: Cobro a la persona correcta
La pantalla de cobro SHALL permitir encontrar por nombre o DNI a cualquier asociado con saldo, SHALL mostrar el nombre y el DNI de quien se va a cobrar y SHALL impedir registrar el pago mientras no haya una persona determinada. Si no puede leer las cuotas SHALL informarlo y permitir reintentar.

#### Scenario: Abierta antes de tener la lista
- **WHEN** el personal abre el cobro sin elegir a nadie
- **THEN** al llegar la lista queda elegida la primera persona y se puede registrar el pago

#### Scenario: Búsqueda con varios resultados
- **WHEN** la búsqueda devuelve varias personas y la elegida no está entre ellas
- **THEN** no se puede registrar el pago hasta elegir una

#### Scenario: La cuota ya se pagó
- **WHEN** el sistema rechaza el pago porque la cuota dejó de estar pendiente
- **THEN** la pantalla vuelve a leer la cuenta, muestra el motivo y no pasa sola a cobrar otra cuota
