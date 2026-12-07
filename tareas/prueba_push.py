"""Diagnóstico de envío de avisos: manda un aviso de prueba a las suscripciones que pidieron
"Prueba real desde el servidor" en las últimas 3 horas y muestra la respuesta del servicio de notificaciones.
No muestra datos personales: solo el servicio (Google, Mozilla, Apple) y el código de respuesta."""
import json, os, re, sys, time, importlib.util
from pywebpush import webpush, WebPushException
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('nt', os.path.join(RAIZ, 'tareas', 'notificar.py'))
nt = importlib.util.module_from_spec(spec); spec.loader.exec_module(nt)
fuente, vapid = os.environ.get('PUSH_FUENTE', '').strip(), os.environ.get('VAPID_PRIVADA', '').strip()
from py_vapid import Vapid
vapid = Vapid.from_pem(vapid.replace('\\n', '\n').encode('utf-8'))
subs = nt.leer_subs(fuente)
print('Suscripciones:', len(subs))
ahora = time.time() * 1000
for s in subs:
    m = re.search(r'prueba:(\d{13})', s.get('tipos') or '')
    serv = re.sub(r'^https://([^/]+)/.*$', r'\1', s.get('endpoint') or '')
    if not m or ahora - int(m.group(1)) > 3 * 3600 * 1000:
        continue
    try:
        r = webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}},
                    json.dumps({'titulo': '⚠️ Prueba con formato de alerta', 'cuerpo': 'Así se ve una alerta del SMN en tu celular (prueba, no hay alerta nueva). Enviado a las ' + nt.AHORA.strftime('%H:%M') + '.', 'url': nt.SITIO + '#capAle', 'tag': 'smn-prueba', 'grave': False}, ensure_ascii=False),
                    vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'}, ttl=6 * 3600, headers={'Urgency': 'high'}, timeout=20)
        print('Prueba', serv, 'respuesta', getattr(r, 'status_code', '?'), (getattr(r, 'text', '') or '')[:200], '| claves p256dh', len(s.get('p256dh') or ''), 'auth', len(s.get('auth') or ''))
    except WebPushException as e:
        rr = getattr(e, 'response', None)
        print('Prueba', serv, 'ERROR', getattr(rr, 'status_code', '?'), (getattr(rr, 'text', '') or str(e))[:300])
    except Exception as e:
        print('Prueba', serv, 'ERROR', str(e)[:300])
