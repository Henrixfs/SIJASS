#!/usr/bin/env bash
# Réplica de lectura desechable de PostgreSQL para el desarrollo y la CI (s3a, ADR-021).
#
#   bash scripts/replica-lectura.sh <contenedor-principal> [puerto-anfitrion]   # crea la réplica
#   bash scripts/replica-lectura.sh --borrar                                    # la elimina
#
# Crea el contenedor `sijass-replica` en la misma red que la principal, copia la base con
# pg_basebackup (replicación física en streaming) y la publica en 127.0.0.1:<puerto> (5433 por
# defecto). Usa las credenciales desechables de desarrollo (sijass/sijass), nunca las de un
# despliegue. Después: DATABASE_URL_LECTURA=postgres://sijass:sijass@localhost:5433/sijass
set -euo pipefail

NOMBRE=sijass-replica
if [ "${1:-}" = --borrar ]; then
  docker rm -f "$NOMBRE" >/dev/null 2>&1 || true
  echo "Réplica eliminada."
  exit 0
fi
PRINCIPAL=${1:?Indique el contenedor de la base principal}
PUERTO=${2:-5433}
USUARIO=${PGUSER:-sijass}
CLAVE=${PGPASSWORD:-sijass}
BASE=${PGDATABASE:-sijass}

RED=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$PRINCIPAL" | awk '{print $1}')
IP=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$RED\").IPAddress}}" "$PRINCIPAL")
IMAGEN=$(docker inspect -f '{{.Config.Image}}' "$PRINCIPAL")
[ -n "$RED" ] && [ -n "$IP" ] || { echo "No se encontró la red de $PRINCIPAL" >&2; exit 1; }

# La principal debe aceptar conexiones de replicación desde su red (con clave).
docker exec "$PRINCIPAL" sh -c '
  f="$PGDATA/pg_hba.conf"
  grep -q "^host replication all all scram-sha-256" "$f" || echo "host replication all all scram-sha-256" >> "$f"'
docker exec -e PGPASSWORD="$CLAVE" "$PRINCIPAL" psql -q -U "$USUARIO" -d "$BASE" -c 'SELECT pg_reload_conf()' >/dev/null

docker rm -f "$NOMBRE" >/dev/null 2>&1 || true
docker run -d --name "$NOMBRE" --network "$RED" -p "127.0.0.1:$PUERTO:5432" \
  -e PGPASSWORD="$CLAVE" --user postgres --entrypoint bash "$IMAGEN" -c "
    pg_basebackup -h $IP -U $USUARIO -D /tmp/replica -R -X stream -c fast &&
    chmod 700 /tmp/replica &&
    exec postgres -D /tmp/replica -c listen_addresses='*' -c hot_standby=on" >/dev/null

for _ in $(seq 1 60); do
  if [ "$(docker exec -e PGPASSWORD="$CLAVE" "$NOMBRE" psql -At -h 127.0.0.1 -U "$USUARIO" -d "$BASE" -c 'SELECT pg_is_in_recovery()' 2>/dev/null)" = t ]; then
    echo "Réplica lista en 127.0.0.1:$PUERTO (solo lectura, en streaming desde $PRINCIPAL)."
    exit 0
  fi
  sleep 1
done
echo "La réplica no arrancó:" >&2
docker logs "$NOMBRE" >&2 || true
exit 1
