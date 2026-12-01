## 1. Cuenta de AWS

- [x] 1.1 Copia del disco de la máquina de la base y respaldo de PostgreSQL (2026-11-29): 1 JASS, 2 000 asociados, 6 000 cuotas y 666 pagos ficticios.
- [x] 1.2 Rol de instancia para Systems Manager y descarga de imágenes; las dos máquinas en línea.
- [x] 1.3 Registro de imágenes, rol de GitHub por OIDC, documento `sijass-desplegar` y tiempos del balanceador. La simulación de políticas permite lo necesario y niega órdenes libres, borrar máquinas y crear usuarios.

## 2. Primer despliegue

- [x] 2.1 `c2b1609` desplegada con `desplegar.sh` en las dos máquinas (53 s y 21 s, con las imágenes construidas en cada una); ambas sanas.

## 3. Flujo de GitHub

- [x] 3.1 `desplegar.yml`, llamado por `ci.yml`, y secretos y variables del repositorio.
- [ ] 3.2 Primera ejecución completa tras fusionar en `main`.
- [ ] 3.3 Ensayo de vuelta atrás desde GitHub.
