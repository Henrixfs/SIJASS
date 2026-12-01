#!/usr/bin/env bash
# Despliega una imagen en las máquinas, una por una: saca cada una del balanceador, le pide a
# Systems Manager que cambie la versión y la devuelve cuando responde. Si una falla, esa máquina
# queda en la versión anterior y no se toca la siguiente.
#
# Variables: ETIQUETA (commit de la imagen), GRUPO_DESTINO (ARN), MAQUINAS (identificadores separados
# por espacios) y, opcional, MIGRAR (si | no). Región y credenciales, las de la AWS CLI.
set -euo pipefail
: "${ETIQUETA:?}" "${GRUPO_DESTINO:?}" "${MAQUINAS:?}"
MIGRAR="${MIGRAR:-si}"
export AWS_PAGER=""

# Máquinas sanas en el balanceador sin contar la indicada.
otras_sanas() {
  aws elbv2 describe-target-health --target-group-arn "$GRUPO_DESTINO" \
    --query "length(TargetHealthDescriptions[?Target.Id!='$1' && TargetHealth.State=='healthy'])" --output text
}

cambiar_version() {
  local maquina=$1 orden estado _
  orden=$(aws ssm send-command --document-name sijass-desplegar --instance-ids "$maquina" \
    --parameters "etiqueta=$ETIQUETA,migrar=$MIGRAR" --query Command.CommandId --output text) || return 1
  for _ in $(seq 1 140); do
    sleep 5
    estado=$(aws ssm get-command-invocation --command-id "$orden" --instance-id "$maquina" --query Status --output text 2>/dev/null) || continue
    case "$estado" in Pending | InProgress | Delayed) continue ;; esac
    aws ssm get-command-invocation --command-id "$orden" --instance-id "$maquina" \
      --query '[StandardOutputContent, StandardErrorContent]' --output text || true
    [ "$estado" = Success ]
    return
  done
  echo "La orden no terminó a tiempo." >&2
  return 1
}

numero=0
for maquina in $MAQUINAS; do
  numero=$((numero + 1))
  echo "== Máquina $numero: sacando del balanceador"
  if [ "$(otras_sanas "$maquina")" -lt 1 ]; then
    echo "No hay otra máquina sana: esta no se toca." >&2
    exit 1
  fi
  aws elbv2 deregister-targets --target-group-arn "$GRUPO_DESTINO" --targets "Id=$maquina"
  resultado=0
  aws elbv2 wait target-deregistered --target-group-arn "$GRUPO_DESTINO" --targets "Id=$maquina" || resultado=$?
  if [ "$resultado" -eq 0 ]; then
    echo "== Máquina $numero: cambiando a $ETIQUETA"
    cambiar_version "$maquina" || resultado=$?
  fi
  # Se devuelve siempre: si el cambio falló, la máquina volvió sola a la versión anterior.
  aws elbv2 register-targets --target-group-arn "$GRUPO_DESTINO" --targets "Id=$maquina"
  aws elbv2 wait target-in-service --target-group-arn "$GRUPO_DESTINO" --targets "Id=$maquina"
  if [ "$resultado" -ne 0 ]; then
    echo "El despliegue falló en la máquina $numero; no se continúa." >&2
    exit 1
  fi
  echo "== Máquina $numero: en servicio"
done
echo "Despliegue de $ETIQUETA completo."
