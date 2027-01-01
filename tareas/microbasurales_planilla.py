"""Microbasurales, cambios del autor desde la pestaña "Microbasurales" de la planilla (ABM).
Altas: filas cargadas a mano (ID MB-Mnn, con ubicación). Modificaciones: estado y reclamo. Bajas: estado "descartado".
Nunca se borra un caso. Solo se aplica el estado de la planilla cuando el autor lo cambió (distinto del último leído)."""
import json, os, re, urllib.request
from datetime import datetime, timedelta, timezone
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REG = os.path.join(RAIZ, 'data', 'microbasurales.json')
cfg = json.load(open(os.path.join(RAIZ, 'data', 'config.json'), encoding='utf-8'))
url = (cfg.get('reportes_url') or '').strip()
try:
    with urllib.request.urlopen(url + '?accion=microbasurales', timeout=60) as r:
        d = json.loads(r.read().decode('utf-8'))
except Exception as e:
    raise SystemExit('Microbasurales planilla: sin respuesta (%s)' % str(e)[:100])
if 'filas' not in d:
    raise SystemExit('Microbasurales planilla: el programa de recepción todavía no la publica')
reg = json.load(open(REG, encoding='utf-8'))
EST = reg.get('estados_posibles') or []
hoy = datetime.now(timezone(timedelta(hours=-3))).strftime('%Y-%m-%d')
por_id = {c['id']: c for c in reg['candidatos']}
cambios = 0
def coords(t):
    n = re.findall(r'-\d{1,2}\.\d+', t or '')
    if len(n) >= 2:
        la, lo = float(n[0]), float(n[1])
        if -28.5 < la < -26.5 and -60 < lo < -57.5:
            return round(la, 5), round(lo, 5)
    return None
for f in d['filas']:
    i = (f.get('id') or '').strip(); es = (f.get('estado') or '').strip()
    if not i or es not in EST:
        continue
    rec = (f.get('reclamo') or '').strip()[:200]; ref = (f.get('referencia') or '').strip()[:200]
    c = por_id.get(i)
    if c is None:
        if not i.startswith('MB-M'):
            continue
        p = coords(f.get('ubicacion'))
        if not p:
            continue
        c = {'id': i, 'manual': True, 'fecha_deteccion': hoy, 'fecha_imagen': hoy, 'lat': p[0], 'lon': p[1],
             'estado': es, 'estado_planilla': es, 'historial': [{'fecha': hoy, 'estado': es, 'nota': 'cargado por el autor'}],
             'confirmaciones': 0, 'veces': 1, 'fotos': None, 'referencia': ref,
             'mapa': 'https://www.google.com/maps?q=%s,%s' % p}
        reg['candidatos'].append(c); por_id[i] = c; cambios += 1
    elif 'estado_planilla' not in c:
        c['estado_planilla'] = es; cambios += 1
    elif es != c.get('estado_planilla'):
        if es != c['estado']:
            c['estado'] = es; c['historial'].append({'fecha': hoy, 'estado': es, 'nota': 'cambio del autor'})
        c['estado_planilla'] = es; cambios += 1
    if c.get('reclamo', '') != rec:
        c['reclamo'] = rec; cambios += 1
    if c.get('manual') and ref and c.get('referencia') != ref:
        c['referencia'] = ref; cambios += 1
if cambios:
    json.dump(reg, open(REG, 'w'), ensure_ascii=False, indent=1)
print('Microbasurales planilla: %d cambios' % cambios)
