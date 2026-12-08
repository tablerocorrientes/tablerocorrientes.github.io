"""Control horario de las notificaciones del Tablero Ciudadano.

Lo ejecuta la automatización "Control de avisos" (.github/workflows/control-avisos.yml) cada hora y en cada cambio
del código de avisos. Si encuentra un problema termina con error: GitHub manda entonces un correo de alarma a la
cuenta del tablero. Comprueba:
  1. que el código de avisos lea bien la lista de suscripciones (prueba con respuestas simuladas, sin red);
  2. que el ciclo continuo esté vivo (estado de avisos actualizado hace menos de 60 minutos);
  3. que la última lectura real de suscripciones haya sido correcta y reciente (menos de 60 minutos);
  4. que, después de las 9 h, haya salido el resumen diario del tiempo.
Uso: python3 tareas/control_avisos.py [--solo-prueba]
"""
import importlib.util
import io
import json
import os
import sys
from datetime import datetime, timedelta, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = timezone(timedelta(hours=-3))
problemas = []


def prueba_codigo():
    """Carga notificar.py y prueba leer_subs con las respuestas que da la planilla."""
    spec = importlib.util.spec_from_file_location('notificar', os.path.join(RAIZ, 'tareas', 'notificar.py'))
    nt = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(nt)
    casos = [
        ({'ok': True, 'subs': [{'endpoint': 'https://x/1', 'deptos': 'todos', 'tipos': 'alertas'}]}, 1),
        ({'ok': True, 'subs': [{'endpoint': 'https://x/%d' % i} for i in range(5)]}, 5),
    ]
    original = nt.urllib.request.urlopen
    try:
        for respuesta, esperado in casos:
            nt.urllib.request.urlopen = lambda *a, **k: _Resp(respuesta)
            r = nt.leer_subs('https://ejemplo/exec?clave=x')
            if not isinstance(r, list) or len(r) != esperado:
                problemas.append('El código de avisos (tareas/notificar.py, leer_subs) no devuelve la lista de suscripciones: devolvió %r con una respuesta válida de la planilla. Ningún celular recibiría avisos.' % (r if not isinstance(r, list) else len(r)))
                return
        nt.urllib.request.urlopen = lambda *a, **k: _Resp({'ok': False, 'error': 'clave'})
        try:
            nt.leer_subs('https://ejemplo/exec?clave=x')
            problemas.append('leer_subs no informa el error cuando la planilla rechaza la clave.')
        except Exception:
            pass
    finally:
        nt.urllib.request.urlopen = original
    # reenvío automático: reenvía solo a los celulares que no confirmaron, sin repetir a los que sí
    try:
        import hashlib as _h
        from datetime import timedelta as _td
        subs_r = [{'endpoint': 'https://x/a'}, {'endpoint': 'https://x/b'}]
        ha, hb = [_h.sha256(x['endpoint'].encode()).hexdigest()[:16] for x in subs_r]
        hace = (nt.AHORA - _td(minutes=20)).isoformat(timespec='minutes')
        est = {'dev_ack': [ha, hb], 'pend': {'E|a': {'hora': hace, 'vence': (nt.AHORA + _td(hours=2)).isoformat(timespec='minutes'),
               'items': {ha: {'d': {'titulo': 't', 'envio': 'E|a', 'dev': ha}}, hb: {'d': {'titulo': 't', 'envio': 'E|a', 'dev': hb}, 'max': 1}}}}}
        enviados_r = []
        nt.urllib.request.urlopen = lambda *a, **k: _Resp({'ok': True, 'acuses': {'E|a': 1}, 'dev': {'E|a': [ha]}})
        n = nt.reenviar(est, subs_r, None, 'https://ejemplo/exec?clave=x', lambda sub, datos, **k: enviados_r.append((sub['endpoint'], json.loads(datos))))
        if n != 1 or len(enviados_r) != 1 or enviados_r[0][0] != 'https://x/b' or enviados_r[0][1].get('reenvio') != 1:
            problemas.append('El reenvío automático no funciona como se espera (reenviados: %r).' % enviados_r)
        n2 = nt.reenviar(est, subs_r, None, 'https://ejemplo/exec?clave=x', lambda sub, datos, **k: enviados_r.append(1))
        if n2 != 0:
            problemas.append('El reenvío automático repite antes de los %d minutos.' % nt.REENVIO_MIN)
    except Exception as e:
        problemas.append('Prueba del reenvío automático: error %s' % str(e)[:200])
    finally:
        nt.urllib.request.urlopen = original
    # las alertas del COE deben leerse aunque el canal CAP del SMN venga vacío
    muestra = ('Vigentes y por empezar 2\nAlerta Amarilla\nTodavía no empezó\nTormentas\nGeneral Alvear, Santo Tomé\n'
               'Empieza domingo 6/12 · 14:00 h\nTermina lunes 7/12 · 20:00 h\nAlerta Naranja\nEn curso\nTormentas\nToda la provincia\n'
               'Empezó domingo 6/12 · 00:00 h\nTermina domingo 6/12 · 19:00 h\nCanal oficial\n')
    orig_open = nt.open if hasattr(nt, 'open') else None
    nt.open = lambda *a, **k: io.StringIO(muestra)
    try:
        r = nt.leer_coe()
    finally:
        if orig_open:
            nt.open = orig_open
        else:
            del nt.open
    nt.open = lambda *a, **k: io.StringIO(muestra.replace('Vigentes y por empezar 2', 'Vigentes ahora 1').replace('Alerta Naranja', 'Por empezar 1\nAlerta Naranja'))
    try:
        r2 = nt.leer_coe()
    finally:
        del nt.open
    if len(r2) != 2:
        problemas.append('La lectura de alertas del COE no reconoce otros títulos de la página ("Vigentes ahora", "Por empezar").')
    if len(r) != 2 or not all(x.get('desde_iso') and x.get('hasta_iso') for x in r) or len(r[1]['departamentos']) < 20 or r[1]['nivel'] != 'naranja':
        problemas.append('La lectura de alertas del COE (leer_coe) no interpreta bien la página: %r' % [(x.get('nivel'), x.get('desde_iso'), x.get('hasta_iso')) for x in r])
    for f in ('resumen_diario', 'texto_hoy', 'sincronizar_reclamos', 'leer_subs'):
        if not callable(getattr(nt, f, None)):
            problemas.append('Falta la función %s en tareas/notificar.py.' % f)


class _Resp(io.BytesIO):
    def __init__(self, obj):
        super().__init__(json.dumps(obj).encode())

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def prueba_completa():
    """Ejecuta todo el envío de avisos (main) con la red simulada, para detectar errores como el del 07/12/2026."""
    import subprocess, tempfile
    guion = r'''
import importlib.util, io, json, os, sys
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import serialization
os.environ['PUSH_FUENTE'] = 'https://ejemplo/exec?clave=x'
os.environ['VAPID_PRIVADA'] = ec.generate_private_key(ec.SECP256R1()).private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
spec = importlib.util.spec_from_file_location('nt', sys.argv[1]); nt = importlib.util.module_from_spec(spec); spec.loader.exec_module(nt)
class R(io.BytesIO):
    def __enter__(s): return s
    def __exit__(s, *a): return False
def falso(req, *a, **k):
    u = req if isinstance(req, str) else req.full_url
    if 'accion=reclamos' in u: return R(json.dumps({'ok': True, 'reclamos': []}).encode())
    return R(json.dumps({'ok': True, 'subs': [{'endpoint': 'https://fcm.googleapis.com/x', 'p256dh': 'x', 'auth': 'x', 'deptos': 'todos', 'tipos': 'alertas,prueba:%d' % int(nt.AHORA.timestamp() * 1000)}]}).encode())
nt.urllib.request.urlopen = falso
nt.informar_bajas = lambda *a: None
nt.ESTADO = sys.argv[2]; nt.RESPALDO = sys.argv[2] + '.2'; nt.FEED = sys.argv[2] + '.feed'
nt.main()
print('MAIN_OK')
'''
    with tempfile.TemporaryDirectory() as tmp:
        g = os.path.join(tmp, 'g.py')
        open(g, 'w').write(guion)
        r = subprocess.run([sys.executable, g, os.path.join(RAIZ, 'tareas', 'notificar.py'), os.path.join(tmp, 'estado.json')], cwd=tmp, capture_output=True, text=True, timeout=240)
    if 'MAIN_OK' not in r.stdout:
        problemas.append('El envío completo de avisos (tareas/notificar.py) se interrumpe con un error: ' + (r.stderr.strip().splitlines() or ['sin detalle'])[-1][:300])


def control_estado():
    ahora = datetime.now(ART)
    try:
        e = json.load(open(os.path.join(RAIZ, 'data', 'notif_estado.json'), encoding='utf-8'))
    except Exception as x:
        problemas.append('No se pudo leer data/notif_estado.json: %s' % x)
        return
    try:
        act = datetime.strptime(e.get('actualizado', ''), '%d/%m/%Y, %H:%M h').replace(tzinfo=ART)
        if ahora - act > timedelta(minutes=60):
            problemas.append('El ciclo de avisos no corre desde el %s (más de 60 minutos). Revisar la automatización "Ciclo continuo".' % e.get('actualizado'))
    except Exception:
        problemas.append('El estado de avisos no tiene una fecha de actualización válida.')
    ok = e.get('subs_ok')
    if e.get('subs_error'):
        problemas.append('La última lectura de suscripciones falló (%s). Los avisos no se están enviando.' % json.dumps(e['subs_error'], ensure_ascii=False))
    elif ok:
        if ahora - datetime.fromisoformat(ok) > timedelta(minutes=60):
            problemas.append('No hay una lectura correcta de suscripciones desde %s.' % ok)
    else:
        problemas.append('El estado de avisos no registra lecturas de suscripciones (campo subs_ok).')
    if ahora.hour >= (10 if ahora.weekday() < 5 else 12) and e.get('diario') != ahora.strftime('%Y-%m-%d'):
        problemas.append('Hoy no salió el resumen diario del tiempo (último: %s).' % e.get('diario'))
    if ahora.hour >= 21 and e.get('diario_noche') != ahora.strftime('%Y-%m-%d'):
        problemas.append('Hoy no salió el aviso de la noche con el pronóstico de mañana (último: %s).' % e.get('diario_noche'))


ACUSE_DESDE = '2026-12-08T13:00-03:00'   # desde aquí todos los celulares activos tienen la versión que confirma la recepción


def control_acuses():
    """Compara los avisos enviados con las confirmaciones de recepción de los celulares."""
    fuente = os.environ.get('PUSH_FUENTE', '').strip()
    if not fuente:
        return
    import urllib.request, urllib.parse
    base, _, qs = fuente.partition('?')
    clave = urllib.parse.parse_qs(qs).get('clave', [''])[0]
    try:
        with urllib.request.urlopen(base + '?accion=acuses&clave=' + urllib.parse.quote(clave), timeout=60) as r:
            d = json.loads(r.read().decode('utf-8'))
    except Exception as x:
        print('Acuses: no se pudieron leer (%s)' % x)
        return
    if 'acuses' not in d:
        print('Acuses: el programa de recepción todavía no los registra (falta instalar la versión 19)')
        return
    ac = d['acuses']
    e = json.load(open(os.path.join(RAIZ, 'data', 'notif_estado.json'), encoding='utf-8'))
    ahora = datetime.now(ART)
    desde = datetime.fromisoformat(ACUSE_DESDE)
    for k, v in sorted((e.get('envios') or {}).items()):
        try:
            h = datetime.fromisoformat(v['hora'])
        except Exception:
            continue
        if h < desde or not (timedelta(minutes=30) < ahora - h < timedelta(hours=24)) or v.get('dispositivos', 0) < 5 or k.endswith('|p'):
            continue
        rec = ac.get(k, 0)
        print('Acuse %s: enviados %s, confirmados %s' % (k, v.get('dispositivos'), rec))
        if rec == 0:
            problemas.append('Los avisos enviados el %s a %s dispositivos no fueron confirmados por ningún celular: Google los aceptó pero no llegaron.' % (h.strftime('%d/%m %H:%M'), v.get('dispositivos')))


if __name__ == '__main__':
    prueba_codigo()
    prueba_completa()
    if '--solo-prueba' not in sys.argv:
        control_estado()
        control_acuses()
    if problemas:
        print('ALARMA EN LAS NOTIFICACIONES DEL TABLERO CIUDADANO:')
        for p in problemas:
            print(' - ' + p)
        sys.exit(1)
    print('Notificaciones en orden.')
