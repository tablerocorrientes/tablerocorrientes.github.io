"""Archivo permanente de las imágenes de todos los satélites del tablero (GOES-19, Sentinel-1, NISAR, VIIRS agua y calor,
SMAP, CMORPH, IMERG). Cada noche arma un paquete del día y lo guarda en los "Releases" de GitHub (un release por mes),
que no suman peso al repositorio ni al sitio. Deja el índice en data/archivo_satelital.json.

Uso: python3 tareas/archivo_satelital.py [AAAA-MM-DD]  (por defecto, el día de hoy en hora de Argentina)."""
import glob, json, os, subprocess, sys, tarfile, tempfile
from datetime import datetime, timedelta, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = timezone(timedelta(hours=-3))
dia = sys.argv[1] if len(sys.argv) > 1 else datetime.now(ART).strftime('%Y-%m-%d')
d8 = dia.replace('-', '')
os.chdir(RAIZ)
grupos = {
    'goes19': sorted(glob.glob(f'assets/sat/archivo/{dia}/*.jpg')),
    'nasa_del_dia': sorted(glob.glob('assets/nasa_*.jpg') + glob.glob('assets/sat_lluvia_*.jpg')),
    'nisar': sorted(glob.glob(f'assets/nisar/*_{d8}_*.png')),
    'sentinel1': sorted(glob.glob(f'assets/nisar/s1_*_{dia}.png')),
    'datos': [f for f in ('data/nasa_mapas.json', 'data/nisar/resumen.json', 'data/nisar/sentinel_fechas.json', 'data/sat.json') if os.path.exists(f)],
}
if len(sys.argv) > 2 and sys.argv[2] == 'todo':  # primer paquete: toda la historia de NISAR y Sentinel-1
    grupos['nisar'] = sorted(glob.glob('assets/nisar/*.png'))
    grupos['sentinel1'] = []
n = sum(len(v) for v in grupos.values())
tmp = tempfile.mkdtemp(); nombre = f'satelites_{dia}.tar.gz'; ruta = os.path.join(tmp, nombre)
with tarfile.open(ruta, 'w:gz') as t:
    for g, fs in grupos.items():
        for f in fs:
            t.add(f, arcname=f'{dia}/{g}/{os.path.basename(f)}')
mb = os.path.getsize(ruta) / 1e6
tag = 'archivo-satelital-' + dia[:7]
env = dict(os.environ)
r = subprocess.run(['gh', 'release', 'view', tag], capture_output=True, env=env)
if r.returncode != 0:
    subprocess.run(['gh', 'release', 'create', tag, '--title', f'Archivo satelital {dia[:7]}', '--notes',
                    'Imágenes diarias de todos los satélites que sigue el Tablero Ciudadano de Corrientes (GOES-19, Sentinel-1, NISAR, '
                    'VIIRS, SMAP, CMORPH, IMERG). Un paquete por día. Estimaciones satelitales, no datos oficiales.', '--latest=false'],
                   check=True, env=env)
subprocess.run(['gh', 'release', 'upload', tag, ruta, '--clobber'], check=True, env=env)
idx_p = 'data/archivo_satelital.json'
try:
    idx = json.load(open(idx_p))
except Exception:
    idx = {'nota': 'Paquetes diarios en los Releases de GitHub del repositorio.', 'dias': {}}
idx['dias'][dia] = {'archivo': f'https://github.com/{os.environ.get("GITHUB_REPOSITORY", "tablerocorrientes/tablerocorrientes.github.io")}/releases/download/{tag}/{nombre}',
                    'imagenes': n, 'mb': round(mb, 1), 'por_satelite': {g: len(v) for g, v in grupos.items()}}
json.dump(idx, open(idx_p, 'w'), ensure_ascii=False, indent=1)
print('archivo', dia, n, 'imágenes', round(mb, 1), 'MB')
