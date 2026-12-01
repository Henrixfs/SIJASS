# Cambia el contenedor de la API de ESTA máquina a la imagen indicada y vuelve a la anterior si no
# responde. Lo ejecuta Systems Manager como parte del documento `sijass-desplegar` (ver README.md),
# que define antes de estas líneas:
#   ETIQUETA  identificador del commit (la imagen es $REGISTRO/sijass:$ETIQUETA)
#   MIGRAR    «si» aplica las migraciones de esa versión antes de cambiar; «no» para volver atrás
#   REGISTRO  registro de ECR
#   REGION    región de AWS
# No imprime ningún valor de configuración. Sin llaves dobles: Systems Manager las interpretaría.
set -eu

NOMBRE=sijass-api
ANTERIOR=sijass-api-anterior
ENTORNO=/etc/sijass/api.env
IMAGEN="$REGISTRO/sijass:$ETIQUETA"
IMAGEN_MIGRAR="$IMAGEN-migrar"
SALUD=http://127.0.0.1:3000/v1/salud
export HOME=/root

existe() { docker container inspect "$1" >/dev/null 2>&1; }

traer() {
  docker image inspect "$1" >/dev/null 2>&1 && return 0
  aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRO" >/dev/null
  docker pull --quiet "$1" >/dev/null
}

responde() {
  intentos=0
  while [ "$intentos" -lt 45 ]; do
    curl -fs -m 3 "$SALUD" >/dev/null 2>&1 && return 0
    intentos=$((intentos + 1))
    sleep 2
  done
  return 1
}

# La configuración (claves incluidas) se toma una sola vez del contenedor que ya está en marcha y
# queda en un archivo que solo lee root.
if [ ! -s "$ENTORNO" ]; then
  install -d -m 700 /etc/sijass
  (
    umask 077
    python3 - "$NOMBRE" >"$ENTORNO.nuevo" <<'PY'
import json, subprocess, sys

def inspeccionar(tipo, nombre):
    return json.loads(subprocess.check_output(['docker', tipo, 'inspect', nombre]))[0]

contenedor = inspeccionar('container', sys.argv[1])
base = set(inspeccionar('image', contenedor['Image'])['Config'].get('Env') or [])
print('\n'.join(v for v in contenedor['Config']['Env'] if v not in base))
PY
    grep -q '^DATABASE_URL=' "$ENTORNO.nuevo"
    grep -q '^JWT_SECRET=' "$ENTORNO.nuevo"
    mv "$ENTORNO.nuevo" "$ENTORNO"
  )
  echo "configuración guardada en $ENTORNO"
fi

traer "$IMAGEN"
if [ "$MIGRAR" = si ]; then
  traer "$IMAGEN_MIGRAR"
  docker run --rm --network host --env-file "$ENTORNO" "$IMAGEN_MIGRAR" >/tmp/sijass-migrar.log 2>&1 || {
    echo "fallaron las migraciones; no se cambió nada (detalle en /tmp/sijass-migrar.log)" >&2
    exit 1
  }
  echo "migraciones al día"
fi

if existe "$NOMBRE"; then
  if existe "$ANTERIOR"; then docker rm -f "$ANTERIOR" >/dev/null; fi
  docker stop "$NOMBRE" >/dev/null
  docker rename "$NOMBRE" "$ANTERIOR"
  docker update --restart=no "$ANTERIOR" >/dev/null
fi

if docker run -d --name "$NOMBRE" --network host --restart unless-stopped --env-file "$ENTORNO" "$IMAGEN" >/dev/null && responde; then
  echo "en marcha: sijass:$ETIQUETA"
  docker image prune -af >/dev/null
  exit 0
fi

echo "la versión $ETIQUETA no respondió; se vuelve a la anterior" >&2
docker rm -f "$NOMBRE" >/dev/null 2>&1 || true
if existe "$ANTERIOR"; then
  docker rename "$ANTERIOR" "$NOMBRE"
  docker update --restart=unless-stopped "$NOMBRE" >/dev/null
  docker start "$NOMBRE" >/dev/null
  if responde; then echo "versión anterior en marcha" >&2; else echo "ATENCIÓN: la versión anterior tampoco responde" >&2; fi
fi
exit 1
