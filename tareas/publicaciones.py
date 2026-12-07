"""Publicaciones del autor: copia al sitio (data/publicaciones.json) las publicaciones de Facebook e Instagram que el
autor carga en la pestaña "Publicaciones" de la planilla o desde su panel. Solo las marcadas para mostrar."""
import json, os, urllib.request
from datetime import datetime, timedelta, timezone
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cfg = json.load(open(os.path.join(RAIZ, 'data', 'config.json'), encoding='utf-8'))
url = (cfg.get('reportes_url') or '').strip()
if not url:
    raise SystemExit('Publicaciones: sin dirección del programa de recepción')
try:
    with urllib.request.urlopen(url + '?accion=publicaciones', timeout=60) as r:
        d = json.loads(r.read().decode('utf-8'))
except Exception as e:
    raise SystemExit('Publicaciones: sin respuesta (%s)' % str(e)[:100])
if 'publicaciones' not in d:
    raise SystemExit('Publicaciones: el programa de recepción todavía no las publica')
# solo publicaciones con enlace a Facebook o Instagram, sin repetir el mismo enlace
_vistos, _lista = set(), []
for _p in d['publicaciones']:
    _e = (_p.get('enlace') or '').strip()
    if 'facebook.com' not in _e and 'instagram.com' not in _e and 'fb.watch' not in _e:
        continue
    if _e in _vistos:
        continue
    _vistos.add(_e); _lista.append(_p)
d['publicaciones'] = _lista
ruta = os.path.join(RAIZ, 'data', 'publicaciones.json')
try:
    previo = json.load(open(ruta, encoding='utf-8')).get('publicaciones')
except Exception:
    previo = None
if previo == d['publicaciones']:
    print('Publicaciones: sin cambios (%d)' % len(previo))
else:
    ahora = datetime.now(timezone(timedelta(hours=-3)))
    json.dump({'actualizado': ahora.strftime('%d/%m/%Y, %H:%M h'), 'publicaciones': d['publicaciones']}, open(ruta, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Publicaciones: %d publicadas' % len(d['publicaciones']))
