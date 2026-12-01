#!/usr/bin/env python3
"""Notificaciones automáticas del Tablero Ciudadano a los dispositivos suscriptos (Web Push).

Corre en el ciclo continuo de GitHub, después de actualizar los datos. Detecta hechos nuevos y avisa
solo a quienes eligieron ese tipo de aviso y ese departamento:
  alertas  alertas y avisos a muy corto plazo del SMN (canal oficial CAP), por departamento;
  rio      un puerto del Paraná o del Uruguay supera la cota de alerta o la de evacuación;
  lluvia   lluvia intensa medida por una estación (20 mm o más en una hora, o 40 mm o más en tres horas);
  aneg     anegamientos nuevos registrados en el tablero (por lluvia o por el río).

Las suscripciones se guardan en la planilla privada del autor (Google Apps Script, Recepcion_Reportes_AppsScript.gs)
y se leen con la clave del secreto PUSH_FUENTE. Las notificaciones se firman con la clave privada VAPID
(secreto VAPID_PRIVADA). Sin esos secretos, la tarea no hace nada.
El registro de lo ya avisado queda en data/notif_estado.json, para no repetir avisos.
"""
import json, os, re, sys, urllib.request, urllib.parse
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ESTADO = os.path.join(RAIZ, 'data', 'notif_estado.json')
RESPALDO = '/tmp/notif_estado.json'          # protege contra avisos repetidos si el push del ciclo se reintenta
SITIO = 'https://tablerocorrientes.github.io/'
MAX_AVISOS = 6                                # tope de avisos nuevos por corrida
AHORA = datetime.now(ART)
PUERTO_DEP = {'Corrientes': 'Capital', 'Paso de la Patria': 'San Cosme', 'Itá Ibaté': 'General Paz', 'Itatí': 'Itatí',
              'Ituzaingó': 'Ituzaingó', 'Empedrado': 'Empedrado', 'Bella Vista': 'Bella Vista', 'Goya': 'Goya',
              'Esquina': 'Esquina', 'Lavalle': 'Lavalle', 'Garruchos': 'Santo Tomé', 'Santo Tomé': 'Santo Tomé',
              'Alvear': 'General Alvear', 'La Cruz': 'San Martín', 'Yapeyú': 'San Martín',
              'Paso de los Libres': 'Paso de los Libres', 'Bonpland': 'Paso de los Libres', 'Monte Caseros': 'Monte Caseros'}
DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']


def leer(rel, defecto=None):
    try:
        with open(os.path.join(RAIZ, rel), encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {} if defecto is None else defecto


def num(x):
    try:
        return float(str(x).replace(',', '.'))
    except Exception:
        return None


def fmt(v):
    return ('%.2f' % v).replace('.', ',')


def dia_txt(iso):
    try:
        d = datetime.fromisoformat(iso).astimezone(ART)
    except Exception:
        return ''
    hoy = AHORA.date()
    q = 'hoy' if d.date() == hoy else ('mañana' if d.date() == hoy + timedelta(days=1) else DIAS[d.weekday()])
    return '%s %s, %s h' % (q, d.strftime('%d/%m'), d.strftime('%H:%M'))


def deps_de_localidades():
    m = {}
    for l in leer('data/prov.json').get('localidades') or []:
        if l.get('n') and l.get('dep'):
            m[l['n']] = l['dep']
            if l.get('ref'):
                m.setdefault(l['ref'], l['dep'])
    return m


# ---------- hechos ----------
def ev_alertas():
    out = []
    for a in leer('data/fuentes/smn_alertas_local.json').get('alertas') or []:
        try:
            if datetime.fromisoformat(a.get('hasta_iso')) < AHORA:
                continue
        except Exception:
            continue
        deps = a.get('departamentos') or [z.strip() for z in (a.get('zonas') or '').split(' - ') if z.strip()]
        nivel = (a.get('nivel') or '').replace('amarillo', 'amarilla').replace('rojo', 'roja')
        corto = 'corto plazo' in (a.get('tipo') or '')
        titulo = ('⛈️ Aviso a muy corto plazo por ' if corto else '⚠️ Alerta %s por ' % nivel) + (a.get('fenomeno') or 'tormentas')
        rango = a.get('rango_mm')
        cuerpo = 'Desde %s hasta %s. %s: %s.' % (dia_txt(a.get('desde_iso')), dia_txt(a.get('hasta_iso')).split(', ')[-1],
                                                'Departamento' if len(deps) == 1 else 'Departamentos', ', '.join(deps[:12]) + (' y otros' if len(deps) > 12 else ''))
        mr = re.search(r'r[áa]fagas?[^.]{0,20}?(?:de )?hasta (\d{2,3})\s*km', a.get('texto') or '', re.I)
        extra = []
        if mr:
            extra.append('ráfagas de hasta %s km/h' % mr.group(1))
        if rango and len(rango) == 2:
            extra.append('%s a %s mm de lluvia' % tuple(rango))
        if re.search(r'granizo', a.get('texto') or '', re.I):
            extra.append('posible granizo')
        if extra:
            cuerpo = cuerpo.replace('Desde ', '', 1)
            cuerpo = extra[0][0].upper() + extra[0][1:] + (', ' + ', '.join(extra[1:]) if len(extra) > 1 else '') + '. Desde ' + cuerpo
        clave = 'smn|%s|%s|%s|%s|%s' % (a.get('tipo'), nivel, a.get('fenomeno'), (a.get('desde_iso') or '')[:13], (a.get('hasta_iso') or '')[:13])
        if nivel == 'roja' and not corto:
            titulo = '🚨 Alerta roja por ' + (a.get('fenomeno') or 'tormentas')
        out.append({'clave': clave, 'tipo': 'alertas', 'deps': deps, 'titulo': titulo, 'cuerpo': cuerpo, 'grave': nivel == 'roja' and not corto,
                    'url': SITIO + '#capAle', 'tag': 'smn-' + (a.get('desde_iso') or '')[:10], 'urgente': True, 'ttl': 6 * 3600,
                    'meta': {'nivel': nivel, 'fen': a.get('fenomeno') or 'tormentas', 'corto': corto, 'desde': a.get('desde_iso'),
                             'hasta': a.get('hasta_iso'), 'deps': deps, 'titulo': titulo}})
        # recordatorio al comenzar: desde una hora antes del inicio hasta una hora y media después
        try:
            ini = datetime.fromisoformat(a.get('desde_iso'))
        except Exception:
            ini = None
        if ini and ini - timedelta(minutes=60) <= AHORA <= ini + timedelta(minutes=90):
            out.append({'clave': 'inicio|' + clave, 'tipo': 'alertas', 'deps': deps,
                        'titulo': ('⏰ Comienza el aviso por ' if corto else '⏰ Comienza la alerta %s por ' % nivel) + (a.get('fenomeno') or 'tormentas'),
                        'cuerpo': 'Rige %s hasta las %s. %s.' % ('desde las ' + ini.strftime('%H:%M') + ' h' if AHORA < ini else 'desde las ' + ini.strftime('%H:%M') + ' h (ya comenzó)',
                                                                 dia_txt(a.get('hasta_iso')).split(', ')[-1], ', '.join(deps[:12]) + (' y otros' if len(deps) > 12 else '')),
                        'url': SITIO + '#capAle', 'tag': 'smn-ini-' + (a.get('desde_iso') or '')[:13], 'urgente': True, 'ttl': 2 * 3600})
    return out


NIVEL_N = {'amarilla': 1, 'naranja': 2, 'roja': 3}


def _solapa(a, b):
    try:
        return datetime.fromisoformat(a['desde']) < datetime.fromisoformat(b['hasta']) and datetime.fromisoformat(b['desde']) < datetime.fromisoformat(a['hasta'])
    except Exception:
        return False


def ev_cambios(estado, actuales):
    """Cambios de nivel y fin de las alertas del SMN, comparando con la lectura anterior.
    Devuelve (eventos, claves_a_silenciar). Una alerta que desaparece del canal antes de su hora de fin solo se da por
    levantada si falta en dos lecturas seguidas del SMN, porque a veces una parte del canal no responde."""
    smn = leer('data/fuentes/smn_alertas_local.json')
    consulta = smn.get('consultado_iso') or ''
    try:
        fresca = AHORA - datetime.fromisoformat(consulta) < timedelta(minutes=50)
    except Exception:
        fresca = False
    prev = estado.get('vig') or {}
    cur = {e['clave']: e for e in actuales if e.get('meta')}
    eventos, silenciar, usados = [], set(), set()
    deps_txt = lambda d: ', '.join(d[:12]) + (' y otros' if len(d) > 12 else '')
    for k, e in cur.items():
        if k in prev:
            continue
        m = e['meta']
        for kp, p in prev.items():
            if kp in cur or kp in usados or p.get('fen') != m['fen'] or p.get('corto') != m['corto']:
                continue
            if not _solapa(p, m) or not (set(p.get('deps') or []) & set(m['deps'])):
                continue
            usados.add(kp)
            if p.get('nivel') == m['nivel']:
                silenciar.add(k)            # la misma alerta, con horario o zonas corregidos: no se repite el aviso
            else:
                sube = NIVEL_N.get(m['nivel'], 0) > NIVEL_N.get(p.get('nivel'), 0)
                silenciar.add(k)
                grave = sube and m['nivel'] in ('naranja', 'roja')
                eventos.append({'clave': 'cambio|' + k, 'tipo': 'alertas', 'deps': sorted(set(m['deps']) | set(p.get('deps') or [])), 'grave': grave,
                                'titulo': '%s La alerta por %s %s de %s a %s' % ('🚨' if grave else ('⬆️' if sube else '⬇️'), m['fen'], 'subió' if sube else 'bajó', p.get('nivel'), m['nivel']),
                                'cuerpo': e['cuerpo'], 'url': SITIO + '#capAle', 'tag': 'smn-' + (m['desde'] or '')[:10], 'urgente': True, 'ttl': 6 * 3600})
            break
    nuevo_vig = {}
    for kp, p in prev.items():
        if kp in cur or kp in usados:
            continue
        try:
            vencida = AHORA >= datetime.fromisoformat(p['hasta']) - timedelta(minutes=10)
            empezo = AHORA >= datetime.fromisoformat(p['desde'])
        except Exception:
            vencida, empezo = True, True
        if not vencida:
            if not fresca:
                nuevo_vig[kp] = p
                continue
            if p.get('falta_en') != consulta:
                p['faltas'] = p.get('faltas', 0) + 1
                p['falta_en'] = consulta
            if p['faltas'] < 2:
                nuevo_vig[kp] = p
                continue
        tit = (p.get('titulo') or 'Alerta').replace('⚠️ ', '').replace('⛈️ ', '')
        if vencida and not empezo:
            continue
        eventos.append({'clave': 'fin|' + kp, 'tipo': 'alertas', 'deps': p.get('deps') or [],
                        'titulo': ('✅ Terminó: ' if vencida else '✅ Se levantó: ') + tit[0].lower() + tit[1:],
                        'cuerpo': ('Finalizó a las %s h.' % datetime.fromisoformat(p['hasta']).strftime('%H:%M') if vencida else 'El SMN ya no la incluye entre sus alertas vigentes.') + ' Departamentos: %s.' % deps_txt(p.get('deps') or []),
                        'url': SITIO + '#capAle', 'tag': 'smn-fin-' + (p.get('desde') or '')[:13], 'urgente': False, 'ttl': 3 * 3600})
    for k, e in cur.items():
        nuevo_vig[k] = dict(e['meta'], faltas=0)
    estado['vig'] = nuevo_vig
    return eventos, silenciar


def ev_rio(estado):
    out, niveles = [], estado.setdefault('rio', {})
    d = leer('data/puertos.json')
    for rio, lista in (('Paraná', d.get('puertos') or []), ('Uruguay', d.get('puertos_uruguay') or [])):
        for p in lista:
            nom, h, al, ev = p.get('puerto'), num(p.get('altura')), num(p.get('alerta')), num(p.get('evacuacion'))
            if not nom or h is None or al is None:
                continue
            c = 2 if (ev is not None and h >= ev) else (1 if h >= al else 0)
            k = rio + '|' + nom
            antes = niveles.get(k)
            if antes is not None and c < antes:
                # bajada: se confirma recién 5 cm por debajo de la cota, para no avisar por oscilaciones
                cota_b = ev if antes == 2 else al
                if h > cota_b - 0.05:
                    continue
                niveles[k] = c
                nomb = 'evacuación' if antes == 2 else 'alerta'
                out.append({'clave': 'rio-baja|%s|%d|%s' % (k, c, AHORA.strftime('%Y%m%d%H')), 'tipo': 'rio', 'deps': [PUERTO_DEP.get(nom, '')],
                            'titulo': '🌊 %s en %s bajó de la cota de %s' % (rio, nom, nomb),
                            'cuerpo': 'Altura: %s m (cota de %s: %s m). Registro: %s.' % (fmt(h), nomb, fmt(cota_b), p.get('registro') or 'último parte'),
                            'url': SITIO + '#capRio', 'tag': 'rio-' + nom, 'urgente': False, 'ttl': 12 * 3600})
                continue
            niveles[k] = c
            if antes is None or c <= antes:
                continue
            cota = 'evacuación' if c == 2 else 'alerta'
            out.append({'clave': 'rio|%s|%d|%s' % (k, c, AHORA.strftime('%Y%m%d')), 'tipo': 'rio', 'deps': [PUERTO_DEP.get(nom, '')],
                        'titulo': '🌊 %s en %s superó la cota de %s' % (rio, nom, cota),
                        'cuerpo': 'Altura: %s m (cota de %s: %s m). Registro: %s.' % (fmt(h), cota, fmt(ev if c == 2 else al), p.get('registro') or 'último parte'),
                        'url': SITIO + '#capRio', 'tag': 'rio-' + nom, 'urgente': True, 'ttl': 12 * 3600})
    return out


ALERTA_DEPS = set()


def ev_lluvia():
    out, deps = [], deps_de_localidades()
    l = leer('data/lluvia.json')
    cols = l.get('columnas') or []
    if not cols:
        return out
    ult = len(cols) - 1
    if 'curso' in cols[ult]:
        ult -= 1
    etiqueta = cols[ult] if ult >= 0 else ''
    dia = AHORA.strftime('%Y%m%d')
    for e in l.get('estaciones') or []:
        v = e.get('valores') or []
        if len(v) <= ult or ult < 0:
            continue
        h1 = num(v[ult]) or 0
        h3 = sum(num(x) or 0 for x in v[max(0, ult - 2):ult + 1])
        loc = re.sub(r'\s*\(.*\)$', '', e.get('localidad') or '').strip()
        en_alerta = deps.get(loc, '') in ALERTA_DEPS
        if h1 < (10 if en_alerta else 20) and h3 < (25 if en_alerta else 40):
            continue
        bloque = AHORA.hour // 6
        h0 = num(v[ult - 1]) if ult >= 1 else None
        if h1 >= 20 and h0 is not None and h0 >= 20:
            # lluvia intensa sostenida: dos horas seguidas con 20 mm o más
            out.append({'clave': 'll-sost|%s|%s|%d' % (loc, dia, bloque), 'tipo': 'lluvia', 'deps': [deps.get(loc, '')], 'grave': True,
                        'titulo': '🚨 Lluvia intensa sostenida en %s: posible anegamiento' % loc,
                        'cuerpo': 'Dos horas seguidas con más de 20 mm: %s mm y %s mm (estación %s, SNIH). Evitá circular por calles anegadas. Emergencias: 103.'
                                  % (fmt(h0).replace(',00', ''), fmt(h1).replace(',00', ''), e.get('estacion') or ''),
                        'url': SITIO + '#blkMed', 'tag': 'll-' + loc, 'urgente': True, 'ttl': 3 * 3600})
            continue
        out.append({'clave': 'll|%s|%s|%d' % (loc, dia, bloque), 'tipo': 'lluvia', 'deps': [deps.get(loc, '')],
                    'titulo': '🌧️ Lluvia intensa en %s' % loc,
                    'cuerpo': '%s mm en la hora de las %s h y %s mm en las últimas tres horas, según la estación %s (SNIH).'
                              % (fmt(h1).replace(',00', ''), etiqueta.split(' ')[-2] if ' ' in etiqueta else etiqueta, fmt(h3).replace(',00', ''), e.get('estacion') or ''),
                    'url': SITIO + '#blkMed', 'tag': 'll-' + loc, 'urgente': True, 'ttl': 3 * 3600})
    return out


def ev_pron(estado):
    """Subida del pronóstico de lluvia de hoy en una ciudad: avisa al pasar de 20 mm y de 50 mm."""
    nuevo = 'pron' not in estado
    out, niv = [], estado.setdefault('pron', {})
    deps = deps_de_localidades()
    dia = AHORA.strftime('%Y%m%d')
    for ciu, c in (leer('data/pron.json').get('ciudades') or {}).items():
        mm = num((c.get('hoy') or {}).get('mm'))
        if mm is None:
            continue
        cl = 2 if mm >= 50 else (1 if mm >= 20 else 0)
        k = ciu + '|' + dia
        antes = niv.get(k, 0)
        niv[k] = max(antes, cl)
        if cl <= antes or nuevo:
            continue
        out.append({'clave': 'pron|%s|%d' % (k, cl), 'tipo': 'lluvia', 'deps': [deps.get(ciu, 'Capital' if 'Capital' in ciu else ciu)], 'grave': cl == 2,
                    'titulo': '%s Subió el pronóstico de lluvia para %s' % ('🚨' if cl == 2 else '📈', ciu),
                    'cuerpo': 'Ahora se esperan %s mm para hoy. Seguí la lluvia hora por hora en el tablero.' % fmt(mm).replace(',00', ''),
                    'url': SITIO + '#blkPrn', 'tag': 'pron-' + ciu, 'urgente': cl == 2, 'ttl': 6 * 3600})
    for k in list(niv):
        if not k.endswith(dia):
            del niv[k]
    return out


def ev_aneg():
    out, deps = [], deps_de_localidades()
    limite = (AHORA - timedelta(days=2)).date()
    for r in leer('data/anegamientos_lluvia.json').get('registros') or []:
        try:
            f = datetime.strptime(r.get('fecha') or '', '%Y-%m-%d').date()
        except Exception:
            continue
        if f < limite:
            continue
        loc = r.get('localidad') or ''
        desc = (r.get('descripcion') or '').strip()
        out.append({'clave': 'an|%s|%s|%s|%s' % (r.get('fecha'), r.get('hora'), loc, (r.get('zona') or '')[:40]), 'tipo': 'aneg',
                    'deps': [deps.get(loc, '')], 'titulo': '🏘️ Anegamiento en %s' % ((r.get('zona') or loc).split(',')[0]),
                    'cuerpo': (loc + ': ' if loc else '') + (desc[:160] + ('…' if len(desc) > 160 else '')),
                    'url': SITIO + '#zonasAneg', 'tag': 'an-' + loc, 'urgente': False, 'ttl': 12 * 3600})
    for z in leer('data/puertos.json').get('zonas_actuales') or []:
        try:
            f = datetime.strptime(z.get('fecha') or '', '%d/%m/%Y').date()
        except Exception:
            continue
        if f < limite:
            continue
        nom = z.get('puerto') or ''
        txt = (z.get('texto') or '').strip()
        out.append({'clave': 'zr|%s|%s|%s' % (nom, z.get('fecha'), txt[:40]), 'tipo': 'aneg', 'deps': [PUERTO_DEP.get(nom, '')],
                    'titulo': '🏘️ Zonas anegadas en %s' % nom, 'cuerpo': txt[:180] + ('…' if len(txt) > 180 else ''),
                    'url': SITIO + '#zonasAneg', 'tag': 'zr-' + nom, 'urgente': False, 'ttl': 12 * 3600})
    return out


# ---------- envío ----------
def leer_subs(fuente):
    u = fuente + ('&' if '?' in fuente else '?') + 'accion=suscripciones'
    with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'TableroCiudadano'}), timeout=60) as r:
        d = json.loads(r.read().decode('utf-8'))
    if not d.get('ok'):
        raise RuntimeError('fuente de suscripciones: ' + str(d.get('error')))
    return d.get('subs') or []


def informar_bajas(fuente, endpoints):
    if not endpoints:
        return
    base, _, qs = fuente.partition('?')
    clave = urllib.parse.parse_qs(qs).get('clave', [''])[0]
    cuerpo = json.dumps({'accion': 'baja', 'clave': clave, 'endpoints': endpoints}).encode('utf-8')
    try:
        urllib.request.urlopen(urllib.request.Request(base, data=cuerpo, headers={'Content-Type': 'text/plain'}), timeout=60).read()
    except Exception as e:
        print('No se pudieron informar las bajas:', e)


def corresponde(sub, ev):
    tipos = [t.strip() for t in (sub.get('tipos') or '').split(',') if t.strip()]
    if ev['tipo'] not in tipos:
        return False
    deps = [x.strip() for x in (sub.get('deptos') or 'todos').split(',') if x.strip()]
    return 'todos' in deps or any(d and d in deps for d in ev['deps'])


def main():
    fuente, privada = os.environ.get('PUSH_FUENTE', '').strip(), os.environ.get('VAPID_PRIVADA', '').strip()
    if not fuente or not privada:
        print('Notificaciones: faltan los secretos PUSH_FUENTE o VAPID_PRIVADA; no se hace nada.')
        return
    estado = leer('data/notif_estado.json')
    try:
        with open(RESPALDO, encoding='utf-8') as f:
            r = json.load(f)
        estado.setdefault('enviados', {}).update(r.get('enviados') or {})
        estado.setdefault('rio', {}).update(r.get('rio') or {})
        estado['conocidas'] = sorted(set(estado.get('conocidas') or []) | set(r.get('conocidas') or []))
        if r.get('vig') is not None:
            estado['vig'] = r['vig']
    except Exception:
        pass
    primera = not estado.get('enviados') and not estado.get('rio')
    estado.setdefault('vig', {})
    enviados = estado.setdefault('enviados', {})
    # compatibilidad con el formato anterior de claves del SMN (incluía los departamentos)
    for k in list(enviados):
        q = k.split('|')
        if q[0] == 'smn' and len(q) == 6 and not re.match(r'\d{4}-', q[5]):
            enviados.setdefault('smn-viejo|' + '|'.join(q[1:5]), enviados[k])
    alertas = ev_alertas()
    for e in alertas:
        if e.get('meta'):
            q = e['clave'].split('|')
            if 'smn-viejo|' + '|'.join(q[1:5]) in enviados:
                enviados.setdefault(e['clave'], AHORA.isoformat(timespec='minutes'))
    cambios, silenciar = ev_cambios(estado, alertas)
    for e in alertas:
        m = e.get('meta')
        try:
            if m and datetime.fromisoformat(m['desde']) <= AHORA + timedelta(hours=1):
                ALERTA_DEPS.update(m['deps'])
        except Exception:
            pass
    for k in silenciar:
        enviados.setdefault(k, AHORA.isoformat(timespec='minutes'))
    eventos = alertas + cambios + ev_rio(estado) + ev_lluvia() + ev_pron(estado) + ev_aneg()
    nuevos = [e for e in eventos if e['clave'] not in enviados]
    if primera:
        # primera corrida: se toma la situación actual como punto de partida, salvo las alertas del SMN vigentes
        for e in nuevos:
            if e['tipo'] != 'alertas':
                enviados[e['clave']] = AHORA.isoformat(timespec='minutes')
        nuevos = [e for e in nuevos if e['tipo'] == 'alertas']
    nuevos = nuevos[:MAX_AVISOS]
    resumen = []
    if True:
        from pywebpush import webpush, WebPushException
        from py_vapid import Vapid
        vapid = Vapid.from_pem(privada.replace('\\n', '\n').encode('utf-8'))
        try:
            subs = leer_subs(fuente)
        except Exception as e:
            print('No se pudieron leer las suscripciones:', e)
            subs = None
        if subs is not None:
            muertas, cuenta = set(), {}
            ORDEN = {'roja': 0, 'naranja': 1, 'amarilla': 2}

            def paquetes(s):
                mios = [ev for ev in nuevos if corresponde(s, ev)]
                al = [ev for ev in mios if ev['tipo'] == 'alertas']
                otros = [ev for ev in mios if ev['tipo'] != 'alertas']
                if len(al) > 1:
                    al.sort(key=lambda e: min([ORDEN[n] for n in ORDEN if n in e['titulo']] or [3]))
                    otros.insert(0, {'titulo': ('🚨' if any(e.get('grave') for e in al) else '⚠️') + ' %d alertas del SMN para su zona' % len(al),
                                     'cuerpo': ' '.join('%s: %s' % (e['titulo'].replace('⚠️ ', '').replace('⛈️ ', ''), e['cuerpo'].split('. ')[0]) + '.' for e in al)[:400],
                                     'url': SITIO + '#capAle', 'tag': 'smn-grupo', 'urgente': True, 'ttl': 6 * 3600, 'grupo': al, 'grave': any(e.get('grave') for e in al)})
                else:
                    otros = al + otros
                return otros

            import hashlib
            conocidas = set(estado.get('conocidas') or [])
            vigentes = [e for e in alertas if e.get('meta')]
            for s in subs:
                hh = hashlib.sha1((s.get('endpoint') or '').encode()).hexdigest()[:16]
                if hh in conocidas:
                    continue
                conocidas.add(hh)
                mias = [e for e in vigentes if corresponde(s, e)]
                if not mias:
                    continue
                cuerpo = ' '.join('%s: %s' % (e['titulo'].replace('⚠️ ', '').replace('⛈️ ', ''), e['cuerpo'].split('. ')[0]) + '.' for e in mias)[:400]
                try:
                    webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}},
                            json.dumps({'titulo': '⚠️ Alertas vigentes para su zona (%d)' % len(mias), 'cuerpo': cuerpo, 'url': SITIO + '#capAle', 'tag': 'smn-bienvenida'}, ensure_ascii=False),
                            vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'}, ttl=6 * 3600, headers={'Urgency': 'high'}, timeout=20)
                    cuenta['bienvenida con alertas vigentes'] = cuenta.get('bienvenida con alertas vigentes', 0) + 1
                except Exception as e:
                    print('Bienvenida fallida:', str(e)[:120])
            estado['conocidas'] = sorted(conocidas)
            for s in subs:
                for ev in paquetes(s):
                    datos = json.dumps({'titulo': ev['titulo'], 'cuerpo': ev['cuerpo'], 'url': ev['url'], 'tag': ev['tag'], 'grave': bool(ev.get('grave'))}, ensure_ascii=False)
                    try:
                        webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}}, datos,
                                vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'},
                                ttl=ev['ttl'], headers={'Urgency': 'high' if ev['urgente'] else 'normal'}, timeout=20)
                        for e in ev.get('grupo') or [ev]:
                            cuenta[e['titulo']] = cuenta.get(e['titulo'], 0) + 1
                    except WebPushException as e:
                        cod = getattr(getattr(e, 'response', None), 'status_code', None)
                        if cod in (404, 410):
                            muertas.add(s.get('endpoint'))
                            break
                        print('Envío fallido (%s): %s' % (cod, str(e)[:120]))
                    except Exception as e:
                        print('Envío fallido:', str(e)[:120])
            for ev in nuevos:
                enviados[ev['clave']] = AHORA.isoformat(timespec='minutes')
            resumen = ['%s: %d dispositivos' % (t, n) for t, n in cuenta.items()] or (['%d hechos nuevos, ningún dispositivo suscripto para esas zonas' % len(nuevos)] if nuevos else [])
            informar_bajas(fuente, sorted(muertas))
            if muertas:
                resumen.append('suscripciones vencidas borradas: %d' % len(muertas))
    # limpieza: claves de más de 15 días
    lim = (AHORA - timedelta(days=15)).isoformat()
    estado['enviados'] = {k: v for k, v in enviados.items() if v >= lim}
    estado['actualizado'] = AHORA.strftime('%d/%m/%Y, %H:%M h')
    if resumen:
        estado['ultimo_envio'] = {'fecha': estado['actualizado'], 'detalle': resumen}
    for ruta in (ESTADO, RESPALDO):
        with open(ruta, 'w', encoding='utf-8') as f:
            json.dump(estado, f, ensure_ascii=False, indent=1)
    print('Notificaciones:', '; '.join(resumen) if resumen else 'sin hechos nuevos para avisar')


if __name__ == '__main__':
    main()
