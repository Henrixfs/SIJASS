## MODIFIED Requirements

### Requirement: Autorización en una consulta
La autorización de cada solicitud SHALL leer la cuenta, su membresía activa y el estado de la JASS en una sola sentencia, sin transacción explícita, y SHALL seguir leyendo la base en cada solicitud, sin caché.

#### Scenario: Cuenta desactivada
- **WHEN** se desactiva una cuenta con un token aún vigente
- **THEN** su siguiente solicitud se rechaza

#### Scenario: JASS suspendida
- **WHEN** se suspende la JASS de la cuenta
- **THEN** la siguiente solicitud responde que la JASS está suspendida

#### Scenario: Mismo resultado que la consulta en transacción
- **WHEN** se autoriza una cuenta activa, una desactivada, una de plataforma o una de una JASS suspendida
- **THEN** el resultado es igual al de la lectura dentro de la unidad de trabajo

## ADDED Requirements

### Requirement: Un proceso por CPU
La API SHALL poder arrancar varios procesos que compartan el puerto (`API_PROCESOS`, por defecto 1). El proceso principal SHALL reemplazar a un proceso que cae después de escuchar, SHALL detener todo y salir con error si un proceso no logra arrancar, y SHALL reenviar el apagado a todos.

#### Scenario: Caída después de arrancar
- **WHEN** un proceso que ya escuchaba termina inesperadamente
- **THEN** el principal arranca otro

#### Scenario: Arranque fallido
- **WHEN** un proceso termina antes de escuchar
- **THEN** el principal detiene a los demás y sale con código 1

#### Scenario: Apagado
- **WHEN** el principal recibe `SIGTERM`
- **THEN** lo reenvía a cada proceso y sale con código 0 cuando terminan todos
