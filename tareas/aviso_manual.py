"""Aviso manual a todas las suscripciones (lo dispara el autor desde la automatización "Aviso manual").
Uso: TITULO, CUERPO, TAG y URL por variables de entorno. Muestra cuántos aceptó el servicio de notificaciones."""
import json, os, importlib.util
from pywebpush import webpush, WebPushException
from py_vapid import Vapid
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('nt', os.path.join(RAIZ, 'tareas', 'notificar.py'))
nt = importlib.util.module_from_spec(spec); spec.loader.exec_module(nt)
vapid = Vapid.from_pem(os.environ['VAPID_PRIVADA'].strip().replace('\\n', '\n').encode('utf-8'))
subs = nt.leer_subs(os.environ['PUSH_FUENTE'].strip())
envio = nt.AHORA.strftime('%Y%m%d%H%M') + '|m'
datos = json.dumps({'titulo': os.environ['TITULO'], 'cuerpo': os.environ['CUERPO'], 'url': os.environ.get('URL') or nt.SITIO + '#capAle',
                    'tag': os.environ.get('TAG') or 'aviso-manual', 'grave': False, 'envio': envio}, ensure_ascii=False)
ok, fallas = 0, {}
for s in subs:
    try:
        webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}}, datos,
                vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'}, ttl=12 * 3600, headers={'Urgency': 'high'}, timeout=20)
        ok += 1
    except WebPushException as e:
        c = getattr(getattr(e, 'response', None), 'status_code', None); fallas[c] = fallas.get(c, 0) + 1
    except Exception as e:
        fallas['otro'] = fallas.get('otro', 0) + 1
print('Aviso manual %s: %d de %d aceptados; fallas: %s' % (envio, ok, len(subs), fallas or 'ninguna'))
