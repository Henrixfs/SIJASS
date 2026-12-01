"""Genera el documento de Systems Manager `sijass-desplegar` a partir de `en-maquina.sh`.

Uso:  python despliegue/aws/documento.py <cuenta-de-aws> <region>  >  documento.json
"""
import json
import pathlib
import re
import sys

cuenta, region = sys.argv[1], sys.argv[2]
if not re.fullmatch(r'\d{12}', cuenta) or not re.fullmatch(r'[a-z]{2}-[a-z]+-\d', region):
    raise SystemExit('uso: documento.py <cuenta de 12 dígitos> <región>')

guion = pathlib.Path(__file__).with_name('en-maquina.sh').read_text(encoding='utf-8').splitlines()
if any('{{' in linea for linea in guion):
    raise SystemExit('en-maquina.sh no puede llevar llaves dobles')

documento = {
    'schemaVersion': '2.2',
    'description': 'Despliega una imagen de SIJASS en la maquina y vuelve a la anterior si no responde',
    'parameters': {
        'etiqueta': {'type': 'String', 'allowedPattern': '^[0-9a-f]{7,40}$', 'description': 'Commit de la imagen'},
        'migrar': {'type': 'String', 'allowedValues': ['si', 'no'], 'default': 'si'},
    },
    'mainSteps': [{
        'action': 'aws:runShellScript',
        'name': 'desplegar',
        'inputs': {
            'timeoutSeconds': '600',
            'runCommand': [
                "ETIQUETA='{{ etiqueta }}'",
                "MIGRAR='{{ migrar }}'",
                f"REGISTRO='{cuenta}.dkr.ecr.{region}.amazonaws.com'",
                f"REGION='{region}'",
                *guion,
            ],
        },
    }],
}
sys.stdout.write(json.dumps(documento, ensure_ascii=True, indent=2) + '\n')
