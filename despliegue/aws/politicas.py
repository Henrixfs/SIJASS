"""Genera las políticas de IAM del despliegue continuo.

Uso:  python despliegue/aws/politicas.py <salida> <cuenta> <región> <prefijo-de-identidad> <arn-grupo-destino> <id-máquina>...

El prefijo de identidad es el que GitHub pone en sus credenciales temporales; no siempre es
`repo:dueño/nombre`. Se consulta con:
  gh api repos/<dueño>/<nombre>/actions/oidc/customization/sub --jq .sub_claim_prefix

Escribe en la carpeta <salida>:
  maquina.json           lo que cada máquina puede hacer: descargar las imágenes de SIJASS
  github-confianza.json  quién puede usar el rol de GitHub: solo la rama main de ese repositorio
  github.json            lo que GitHub puede hacer: subir imágenes y desplegarlas en esas máquinas
"""
import json
import pathlib
import sys

salida, cuenta, region, prefijo, grupo, *maquinas = sys.argv[1:]
if not maquinas or not prefijo.startswith('repo:'):
    raise SystemExit('indique el prefijo de identidad (empieza por repo:) y al menos una máquina')
ecr = f'arn:aws:ecr:{region}:{cuenta}:repository/sijass'
token = {'Effect': 'Allow', 'Action': 'ecr:GetAuthorizationToken', 'Resource': '*'}
descargar = ['ecr:BatchCheckLayerAvailability', 'ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer']
subir = ['ecr:CompleteLayerUpload', 'ecr:DescribeImages', 'ecr:InitiateLayerUpload', 'ecr:PutImage', 'ecr:UploadLayerPart']


def politica(*sentencias):
    return {'Version': '2012-10-17', 'Statement': list(sentencias)}


documentos = {
    'maquina.json': politica(token, {'Effect': 'Allow', 'Action': descargar, 'Resource': ecr}),
    'github-confianza.json': politica({
        'Effect': 'Allow',
        'Principal': {'Federated': f'arn:aws:iam::{cuenta}:oidc-provider/token.actions.githubusercontent.com'},
        'Action': 'sts:AssumeRoleWithWebIdentity',
        'Condition': {'StringEquals': {
            'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
            'token.actions.githubusercontent.com:sub': f'{prefijo}:ref:refs/heads/main',
        }},
    }),
    'github.json': politica(
        token,
        {'Effect': 'Allow', 'Action': descargar + subir, 'Resource': ecr},
        {'Effect': 'Allow', 'Action': 'ssm:SendCommand', 'Resource': [
            f'arn:aws:ssm:{region}:{cuenta}:document/sijass-desplegar',
            *[f'arn:aws:ec2:{region}:{cuenta}:instance/{m}' for m in maquinas],
        ]},
        {'Effect': 'Allow', 'Action': 'ssm:GetCommandInvocation', 'Resource': '*'},
        {'Effect': 'Allow', 'Action': ['elasticloadbalancing:DeregisterTargets', 'elasticloadbalancing:RegisterTargets'], 'Resource': grupo},
        {'Effect': 'Allow', 'Action': 'elasticloadbalancing:DescribeTargetHealth', 'Resource': '*'},
    ),
}
carpeta = pathlib.Path(salida)
carpeta.mkdir(parents=True, exist_ok=True)
for nombre, documento in documentos.items():
    (carpeta / nombre).write_text(json.dumps(documento, indent=2) + '\n', encoding='utf-8')
print(' '.join(documentos))
