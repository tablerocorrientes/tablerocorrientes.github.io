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
import hashlib, json, os, re, sys, urllib.request, urllib.parse
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ESTADO = os.path.join(RAIZ, 'data', 'notif_estado.json')
FEED = os.path.join(RAIZ, 'data', 'avisos_feed.json')   # canal de respaldo que lee el tablero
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


def _leer_feed():
    try:
        with open(FEED, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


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
DEPARTAMENTOS = ['Bella Vista', 'Berón de Astrada', 'Capital', 'Concepción', 'Curuzú Cuatiá', 'Empedrado', 'Esquina', 'General Alvear',
                 'General Paz', 'Goya', 'Itatí', 'Ituzaingó', 'Lavalle', 'Mburucuyá', 'Mercedes', 'Monte Caseros', 'Paso de los Libres', 'Saladas',
                 'San Cosme', 'San Luis del Palmar', 'San Martín', 'San Miguel', 'San Roque', 'Santo Tomé', 'Sauce']


def leer_coe():
    """Alertas "vigentes y por empezar" de la página del COE de Corrientes (data/fuentes/coe_inicio.txt), en el mismo
    formato que el canal CAP del SMN. Respaldo indispensable: el canal CAP a veces responde vacío aunque haya alertas."""
    try:
        txt = open(os.path.join(RAIZ, 'data', 'fuentes', 'coe_inicio.txt'), encoding='utf-8').read()
    except Exception:
        return []
    # el COE cambia los títulos ("Vigentes y por empezar", "Vigentes ahora", "Por empezar"): se toma todo hasta las anteriores
    m = re.search(r'(?:^|\n)(?:Vigentes|Por empezar)[^\n]*\n(.*?)(?:\nCanal oficial|\nRecibí las alertas|\nAnteriores|$)', txt, re.S)
    if not m:
        return []
    lineas = [x.strip() for x in m.group(1).split('\n') if x.strip()]
    out, i = [], 0

    def fecha(t):
        f = re.search(r'(\d{1,2})/(\d{1,2})\s*·\s*(\d{1,2}):(\d{2})', t)
        if not f:
            return None
        d, mes, h, mi = map(int, f.groups())
        anio = AHORA.year + (1 if mes < AHORA.month - 6 else 0) - (1 if mes > AHORA.month + 6 else 0)
        return datetime(anio, mes, d, h, mi, tzinfo=AHORA.tzinfo).isoformat()

    while i < len(lineas):
        cab = re.match(r'^(Alerta|Aviso)\b\s*(.*)$', lineas[i], re.I)
        if not cab:
            i += 1
            continue
        bloque = lineas[i + 1:i + 7]
        j = next((k for k, x in enumerate(bloque) if re.match(r'^(Alerta|Aviso)\b', x, re.I)), len(bloque))
        bloque = bloque[:j]
        resto = (cab.group(2) + ' ' + ' '.join(bloque)).lower()
        nivel = 'roja' if 'roja' in resto else 'naranja' if 'naranja' in resto else 'amarilla'
        corto = cab.group(1).lower() == 'aviso' or 'corto plazo' in resto
        desde = next((fecha(x) for x in bloque if re.match(r'^Emp(?:ie|e)z', x)), None)
        hasta = next((fecha(x) for x in bloque if re.match(r'^Termina', x)), None)
        datos = [x for x in bloque if not re.match(r'^(Emp(?:ie|e)z|Termina|En curso|Todavía|Vigente)', x)]
        fen = (datos[0] if datos else 'tormentas').lower()
        zonas = datos[1] if len(datos) > 1 else 'Toda la provincia'
        deps = list(DEPARTAMENTOS) if re.search(r'toda la provincia', zonas, re.I) else [z.strip() for z in re.split(r',| y ', zonas) if z.strip()]
        if desde and hasta:
            out.append({'tipo': 'aviso a muy corto plazo' if corto else 'alerta', 'nivel': nivel.replace('amarilla', 'amarillo').replace('roja', 'rojo'),
                        'fenomeno': fen, 'desde_iso': desde, 'hasta_iso': hasta, 'departamentos': deps, 'zonas': zonas, 'texto': '', 'origen': 'COE'})
        i += 1 + j
    return out



def coe_en_vivo():
    """Relee la página del COE en cada corrida (la lectura de fuentes es horaria) y actualiza data/fuentes/coe_inicio.txt,
    para que una alerta nueva, sobre todo una roja, se avise en minutos y no en una hora."""
    try:
        import html as _h
        with urllib.request.urlopen(urllib.request.Request('https://coe.corrientes.gob.ar/', headers={'User-Agent': 'Mozilla/5.0'}), timeout=20) as r:
            crudo = r.read().decode('utf-8', 'ignore')
        crudo = re.sub(r'<script.*?</script>|<style.*?</style>', '', crudo, flags=re.S)
        txt = _h.unescape(re.sub(r'<[^>]+>', '\n', crudo))
        txt = '\n'.join(x.strip() for x in txt.split('\n') if x.strip())
        txt = re.sub(r'\n(Empezó|Empieza|Empeza|Termina|Vigentes y por empezar|Vigentes ahora|Por empezar)\n', r'\n\1 ', txt)
        if not re.search(r'(?:^|\n)(?:Vigentes|Por empezar)', txt):
            return
        with open(os.path.join(RAIZ, 'data', 'fuentes', 'coe_inicio.txt'), 'w', encoding='utf-8') as f:
            f.write('Fuente: https://coe.corrientes.gob.ar/\nConsultado: %s h\n\n' % AHORA.strftime('%d/%m/%Y, %H:%M') + txt + '\n')
    except Exception as e:
        print('COE en vivo: sin respuesta', e)

def alertas_fuente():
    """Canal CAP del SMN más las alertas del COE que el canal CAP no trae (mismo nivel y fenómeno con horarios superpuestos)."""
    L0 = leer('data/fuentes/smn_alertas_local.json'); cap = L0.get('alertas') or []
    try:
        cap_fresco = (datetime.now(datetime.fromisoformat(L0['consultado_iso']).tzinfo) - datetime.fromisoformat(L0['consultado_iso'])).total_seconds() < 3 * 3600
    except Exception:
        cap_fresco = False
    todas = list(cap)
    for c in leer_coe():
        dc = {_ndep(x) for x in (c.get('departamentos') or [])}
        union = set()
        for a in cap:
            try:
                if (a.get('nivel') or '')[:4] == c['nivel'][:4] and (a.get('fenomeno') or '').lower()[:6] == c['fenomeno'][:6] and \
                        datetime.fromisoformat(a['desde_iso']) < datetime.fromisoformat(c['hasta_iso']) and datetime.fromisoformat(c['desde_iso']) < datetime.fromisoformat(a['hasta_iso']):
                    union |= {_ndep(x) for x in (a.get('departamentos') or [z.strip() for z in (a.get('zonas') or '').split(' - ') if z.strip()])}
            except Exception:
                continue
        # es la misma alerta si el canal del SMN ya cubre todos sus departamentos con el mismo nivel y horario
        dup = bool(dc) and dc <= union
        # el COE muestra como "roja" avisos que el SMN emite como naranja: si el SMN tiene un aviso con los mismos
        # departamentos y horario superpuesto, vale el nivel oficial del SMN y el del COE se descarta
        for a in cap:
            try:
                da = {_ndep(x) for x in (a.get('departamentos') or [])}
                if dc and dc <= da and datetime.fromisoformat(a['desde_iso']) < datetime.fromisoformat(c['hasta_iso']) and \
                        datetime.fromisoformat(c['desde_iso']) < datetime.fromisoformat(a['hasta_iso']):
                    dup = True
            except Exception:
                continue
        # el COE redondea los horarios y agrupa los avisos del SMN: si el canal del SMN está al día (consultado hace menos
        # de 3 horas) y ya tiene un aviso del mismo nivel y fenómeno en un horario que se pisa, el del COE es el mismo aviso
        if not dup and cap_fresco:
            for a in cap:
                try:
                    if (a.get('nivel') or '')[:4] == c['nivel'][:4] and (a.get('fenomeno') or '').lower()[:6] == c['fenomeno'][:6] and \
                            datetime.fromisoformat(a['desde_iso']) < datetime.fromisoformat(c['hasta_iso']) and datetime.fromisoformat(c['desde_iso']) < datetime.fromisoformat(a['hasta_iso']):
                        dup = True; break
                except Exception:
                    continue
        if not dup:
            todas.append(c)
    return todas


def _hasta_txt(a):
    """Hora de fin; si la alerta termina otro día, también el día."""
    try:
        if (a.get('hasta_iso') or '')[:10] != (a.get('desde_iso') or '')[:10]:
            return dia_txt(a.get('hasta_iso'))
    except Exception:
        pass
    return dia_txt(a.get('hasta_iso')).split(', ')[-1]


DIFUSION = 'Te llega por el Tablero Ciudadano de Corrientes: la información oficial tiene que llegar al ciudadano, sin que tenga que salir a buscarla.'
IMG = {k: SITIO.rstrip('/') + '/icons/' + v for k, v in (('naranja', 'alerta-naranja.png'), ('roja', 'alerta-roja.png'), ('urgente', 'urgente.png'))}


def fuente_txt(a):
    return 'Fuente oficial: ' + ('COE de la Provincia de Corrientes' if a.get('origen') == 'COE' else 'Servicio Meteorológico Nacional (SMN)') + '.'



def es_alarma(ev):
    """Nivel de alarma (corta) del aviso: 'roja' para alertas rojas, avisos a muy corto plazo rojos y pases a roja;
    'naranja' para avisos a muy corto plazo naranjas; None para el resto, que llega como notificación común."""
    m = ev.get('meta') or {}
    niv = (m.get('nivel') or '').lower()
    t = (ev.get('titulo') or '').lower()
    if niv.startswith('roj') or 'alerta roja' in t or 'aviso rojo' in t or 'a roja' in t:
        return 'roja'
    if m.get('corto') and niv.startswith('naranj'):
        return 'naranja'
    return None


def resumen_grupo(al):
    """Une varias alertas del mismo nivel y fenómeno en una sola frase, con el horario total y cuánto falta."""
    G = {}
    for e in al:
        m = e.get('meta') or {}
        k = (m.get('nivel') or '', m.get('fen') or 'tormentas', bool(m.get('corto')))
        if not m.get('desde'):
            G.setdefault(('', e['titulo'], False), []).append(e)
            continue
        G.setdefault(k, []).append(e)
    partes, titulos = [], []
    for (niv, fen, corto), es in sorted(G.items(), key=lambda x: -NIVEL_N.get(x[0][0], 0)):
        if not niv:
            partes += [es[0]['titulo'].replace('⚠️ ', '') + ': ' + es[0]['cuerpo'].split('. ')[0] + '.']
            continue
        d0 = min(datetime.fromisoformat(e['meta']['desde']) for e in es)
        d1 = max(datetime.fromisoformat(e['meta']['hasta']) for e in es)
        mf = int((d0 - AHORA).total_seconds() // 60)
        falta = ('comienza en %d h y %d min' % (mf // 60, mf % 60) if mf >= 60 else 'comienza en %d min' % mf) if mf > 0 else 'en curso'
        nom = ('aviso a muy corto plazo' if corto else 'alerta ' + niv) + ' por ' + fen
        titulos.append(('aviso' if corto else niv))
        dl = sorted({x for e in es for x in (e.get('deps') or [])})
        donde = (' en ' + ', '.join(dl[:8]) + (' y %d departamentos más' % (len(dl) - 8) if len(dl) > 8 else '')) if dl else ''
        partes.append('%s%s: %s, desde %s hasta %s.' % (nom[0].upper() + nom[1:], donde, falta, dia_txt(d0.isoformat()), dia_txt(d1.isoformat())))
    return (', '.join(dict.fromkeys(titulos)) or 'varias', ' '.join(partes))


def ev_alertas():
    out = []
    for a in alertas_fuente():
        try:
            if datetime.fromisoformat(a.get('hasta_iso')) < AHORA:
                continue
        except Exception:
            continue
        deps = a.get('departamentos') or [z.strip() for z in (a.get('zonas') or '').split(' - ') if z.strip()]
        if a.get('incluye_capital') and 'Capital' not in deps:
            deps = ['Capital'] + list(deps)   # la alerta alcanza a la Capital aunque la lista no la nombre
        nivel = (a.get('nivel') or '').replace('amarillo', 'amarilla').replace('rojo', 'roja')
        corto = 'corto plazo' in (a.get('tipo') or '')
        titulo = ('⛈️ Aviso a muy corto plazo por ' if corto else '⚠️ Alerta %s por ' % nivel) + (a.get('fenomeno') or 'tormentas')
        if nivel == 'roja' and corto:
            titulo = '🚨 ALERTA ROJA a muy corto plazo por ' + (a.get('fenomeno') or 'tormentas')
        rango = a.get('rango_mm')
        cuerpo = 'Desde %s hasta %s. %s: %s.' % (dia_txt(a.get('desde_iso')), _hasta_txt(a),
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
        # dos alertas del mismo nivel que empiezan y terminan en la misma hora pero con otros departamentos son avisos distintos
        clave_vieja = clave
        clave += '|' + hashlib.md5(','.join(sorted(_ndep(x) for x in deps)).encode('utf-8')).hexdigest()[:8] + '|' + (a.get('desde_iso') or '')[14:16]
        if nivel == 'roja' and not corto:
            titulo = '🚨 Alerta roja por ' + (a.get('fenomeno') or 'tormentas')
        try:
            _d0 = datetime.fromisoformat(a.get('desde_iso'))
            _mf = int((_d0 - AHORA).total_seconds() // 60)
            cuerpo = (('Comienza en %d h y %d min. ' % (_mf // 60, _mf % 60) if _mf >= 60 else 'Comienza en %d min. ' % _mf) if _mf > 0 else 'En curso. ') + cuerpo
        except Exception:
            pass
        cuerpo += ' ' + fuente_txt(a) + (' ' + DIFUSION if nivel in ('naranja', 'roja') else '')
        out.append({'clave': clave, 'clave_vieja': clave_vieja, 'orden': a.get('desde_iso') or '', 'tipo': 'alertas', 'deps': deps, 'titulo': titulo, 'cuerpo': cuerpo, 'grave': nivel == 'roja', 'a_todos': nivel == 'roja', 'imagen': IMG.get(nivel) if (nivel == 'roja' or not corto) else None,
                    'url': SITIO + '#capAle', 'tag': 'smn-' + clave[-11:], 'urgente': True, 'ttl': 6 * 3600,
                    'meta': {'nivel': nivel, 'fen': a.get('fenomeno') or 'tormentas', 'corto': corto, 'desde': a.get('desde_iso'),
                             'hasta': a.get('hasta_iso'), 'deps': deps, 'titulo': titulo, 'origen': a.get('origen') or 'SMN'}})
        # recordatorio al comenzar: desde una hora antes del inicio hasta una hora y media después
        try:
            ini = datetime.fromisoformat(a.get('desde_iso'))
        except Exception:
            ini = None
        if ini and ini - timedelta(minutes=60) <= AHORA <= ini + timedelta(minutes=90):
            out.append({'clave': 'inicio|' + clave, 'clave_vieja': 'inicio|' + clave_vieja, 'orden': a.get('desde_iso') or '', 'tipo': 'alertas', 'deps': deps,
                        'titulo': ('⏰ Comienza el aviso por ' if corto else '⏰ Comienza la alerta %s por ' % nivel) + (a.get('fenomeno') or 'tormentas'),
                        'cuerpo': 'Rige %s hasta %s. %s.' % ('desde las ' + ini.strftime('%H:%M') + ' h' if AHORA < ini else 'desde las ' + ini.strftime('%H:%M') + ' h (ya comenzó)',
                                                                 (_hasta_txt(a) if ',' in _hasta_txt(a) else 'las ' + _hasta_txt(a)), ', '.join(deps[:12]) + (' y otros' if len(deps) > 12 else '')),
                        'url': SITIO + '#capAle', 'tag': 'smn-ini-' + clave[-11:], 'urgente': True, 'ttl': 2 * 3600,
                        'imagen': IMG.get(nivel) if not corto else None})
            out[-1]['cuerpo'] += ' ' + fuente_txt(a)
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
        # solo se avisa el fin a las zonas que quedan sin ninguna alerta: si otra alerta sigue cubriendo la zona,
        # el aviso de "se levantó" confunde (la gente entiende que ya no hay peligro)
        cubiertas = set()
        for e2 in cur.values():
            try:
                if datetime.fromisoformat(e2['meta']['hasta']) > AHORA:
                    cubiertas |= set(e2['meta']['deps'])
            except Exception:
                pass
        libres = [d for d in (p.get('deps') or []) if d not in cubiertas]
        if not libres:
            continue
        p = dict(p, deps=libres)
        eventos.append({'clave': 'fin|' + kp, 'tipo': 'alertas', 'deps': p.get('deps') or [],
                        'titulo': '✅ Tu zona ya no tiene alerta: ' + ('terminó la ' if vencida else 'se levantó la ') + tit[0].lower() + tit[1:], 'solo_deps': bool(cubiertas),
                        'cuerpo': ('Finalizó a las %s h.' % datetime.fromisoformat(p['hasta']).strftime('%H:%M') if vencida else 'El SMN ya no la incluye entre sus alertas vigentes.') + ' Departamentos: %s. ' % deps_txt(p.get('deps') or []) + vigentes_txt([e['meta'] for e in cur.values()]),
                        'url': SITIO + '#capAle', 'tag': 'smn-fin-' + (p.get('desde') or '')[:13], 'urgente': False, 'ttl': 3 * 3600})
    for k, e in cur.items():
        nuevo_vig[k] = dict(e['meta'], faltas=0)
    estado['vig'] = nuevo_vig
    zd = estado.get('zona_dia') or {}
    for k in sorted(zd)[:-8]:
        zd.pop(k, None)
    return eventos, silenciar


def _cm(x):
    c = int(round(abs(x) * 100))
    return ('%s m' % fmt(c / 100.0)) if c >= 100 else '%d cm' % c


def ev_rio(estado):
    """Altura de los ríos por puerto, para la zona de cada suscriptor:
    - sube y supera la cota de alerta; sube y supera la cota de evacuación (urgente);
    - mientras sigue sobre la evacuación, un parte dos veces por día (mañana y tarde) con cuánto la supera;
    - avisos positivos al bajar: de evacuación a alerta, y de alerta a la normalidad (confirmados 5 cm por debajo).
    Solo con lecturas de Prefectura de menos de 36 horas."""
    out, niveles = [], estado.setdefault('rio', {})
    d = leer('data/puertos.json')
    for rio, lista in (('Paraná', d.get('puertos') or []), ('Uruguay', d.get('puertos_uruguay') or [])):
        for p in lista:
            nom, h, al, ev = p.get('puerto'), num(p.get('altura')), num(p.get('alerta')), num(p.get('evacuacion'))
            if not nom or h is None or al is None:
                continue
            try:
                m = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4})(?:,\s*(\d{1,2}):(\d{2}))?', p.get('registro') or '')
                treg = datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), int(m.group(4) or 12), int(m.group(5) or 0), tzinfo=AHORA.tzinfo)
                if (AHORA - treg).total_seconds() > 36 * 3600:
                    continue   # lectura vieja: no se avisa
            except Exception:
                continue
            nomv = 'Corrientes Capital' if nom == 'Corrientes' else nom
            var = num(p.get('variacion'))
            vtx = '' if var is None else (' (%s%s en el último parte)' % ('+' if var > 0 else '-' if var < 0 else '', _cm(var)) if abs(var) >= 0.01 else ' (estable)')
            reg = p.get('registro') or 'último parte'
            c = 2 if (ev is not None and h >= ev) else (1 if h >= al else 0)
            k = rio + '|' + nom
            dep = [PUERTO_DEP.get(nom, '')]
            antes = niveles.get(k)
            if antes is not None and c < antes:
                # bajada: se confirma recién 5 cm por debajo de la cota, para no avisar por oscilaciones
                cota_b = ev if antes == 2 else al
                if h > cota_b - 0.05:
                    continue
                niveles[k] = c
                if antes == 2 and c == 1:
                    tit, cue = '✅ %s en %s bajó de la cota de evacuación' % (rio, nomv), 'Altura: %s m%s, %s por debajo de la evacuación (%s m). Sigue sobre la cota de alerta (%s m): mantené la precaución. Registro de Prefectura: %s.' % (fmt(h), vtx, _cm(ev - h), fmt(ev), fmt(al), reg)
                else:
                    tit, cue = '✅ %s en %s volvió a la normalidad' % (rio, nomv), 'Altura: %s m%s, por debajo de la cota de alerta (%s m). Registro de Prefectura: %s.' % (fmt(h), vtx, fmt(al), reg)
                out.append({'clave': 'rio-baja|%s|%d|%s' % (k, c, AHORA.strftime('%Y%m%d%H')), 'tipo': 'rio', 'deps': dep, 'titulo': tit, 'cuerpo': cue,
                            'url': SITIO + '#capRio', 'tag': 'rio-' + nom, 'urgente': False, 'ttl': 12 * 3600})
                continue
            niveles[k] = c
            if antes is not None and c > antes:
                if c == 2:
                    tit, cue = '🚨 %s en %s superó la cota de evacuación' % (rio, nomv), 'Altura: %s m%s, %s sobre la evacuación (%s m). Si vivís en la zona costera, seguí las indicaciones de Defensa Civil. Emergencias: 103. Registro de Prefectura: %s.' % (fmt(h), vtx, _cm(h - ev), fmt(ev), reg)
                else:
                    tit, cue = '⚠️ %s en %s superó la cota de alerta' % (rio, nomv), 'Altura: %s m%s, %s sobre la alerta (%s m). Faltan %s para la evacuación (%s m). Registro de Prefectura: %s.' % (fmt(h), vtx, _cm(h - al), fmt(al), _cm(ev - h) if ev is not None else 's/d', fmt(ev) if ev is not None else 's/d', reg)
                out.append({'clave': 'rio|%s|%d|%s' % (k, c, AHORA.strftime('%Y%m%d')), 'tipo': 'rio', 'deps': dep, 'grave': c == 2, 'titulo': tit, 'cuerpo': cue,
                            'url': SITIO + '#capRio', 'tag': 'rio-' + nom, 'urgente': True, 'ttl': 12 * 3600})
                continue
            # hitos de Corrientes Capital (8 m y cada 25 cm más): aviso urgente a todos los suscriptos, sin importar su zona
            if nom == 'Corrientes' and rio == 'Paraná':
                hitos = [8.0, 8.25, 8.5, 8.75, 9.0, 9.25, 9.5]
                prev = estado.setdefault('rio_hito', {}).get(k, 0)
                cruz = [x for x in hitos if h >= x - 1e-9 and x > prev]
                if cruz:
                    x = max(cruz)
                    estado['rio_hito'][k] = x
                    extra = ' Es la primera vez desde 1998 que el río supera los 8 metros en la Capital (récord: 8,39 m en mayo de 1998).' if x == 8.0 else ''
                    out.append({'clave': 'rio-hito|%s|%s' % (k, fmt(x)), 'tipo': 'rio', 'deps': dep, 'a_todos': True, 'grave': True,
                                'titulo': '🚨 El Paraná en Corrientes Capital superó los %s m' % fmt(x),
                                'cuerpo': 'Altura: %s m%s, %s sobre la evacuación (%s m).%s Si vivís en la zona costera, seguí las indicaciones de Defensa Civil. Emergencias: 103. Registro de Prefectura: %s.' % (fmt(h), vtx, _cm(h - ev), fmt(ev), extra, reg),
                                'url': SITIO + '#capRio', 'tag': 'rio-hito-' + nom, 'urgente': True, 'ttl': 12 * 3600})
            # sigue sobre la evacuación: parte dos veces por día, a la mañana (desde las 9) y a la tarde (desde las 18)
            if c == 2 and antes == 2 and AHORA.hour >= 9:
                turno = 't' if AHORA.hour >= 18 else 'm'
                out.append({'clave': 'rio-ev|%s|%s|%s' % (k, AHORA.strftime('%Y%m%d'), turno), 'tipo': 'rio', 'deps': dep,
                            'titulo': '🌊 %s en %s sigue sobre la evacuación: %s m' % (rio, nomv, fmt(h)),
                            'cuerpo': 'La supera por %s (cota de evacuación: %s m)%s. Registro de Prefectura: %s. Seguí la altura en tiempo real en el tablero.' % (_cm(h - ev), fmt(ev), vtx, reg),
                            'url': SITIO + '#capRio', 'tag': 'rio-' + nom, 'urgente': False, 'ttl': 10 * 3600})
    return out


ALERTA_DEPS = set()


def _mm(x):
    t = ('%.1f' % (x or 0)).replace('.', ',')
    return t[:-2] if t.endswith(',0') else t


def ev_lluvia(estado=None):
    """Lluvia medida por las estaciones (SNIH), hora por hora, para la zona de cada suscriptor:
    - 'Lluvia intensa': la última hora cerrada llegó a 10 mm o más (o 25 mm en tres horas).
    - 'Sigue lloviendo fuerte': cada nueva hora con 10 mm o más dentro del mismo episodio, con el acumulado.
    - 'Lluvia intensa sostenida': dos horas seguidas con 20 mm o más (aviso grave).
    - Aviso positivo 'cede la lluvia': la primera hora con menos de 2 mm después de un episodio intenso.
    Solo usa la última hora cerrada y solo si tiene menos de tres horas de antigüedad."""
    estado = estado if estado is not None else {}
    epis = estado.setdefault('lluvia_epis', {})
    out, deps = [], deps_de_localidades()
    l = leer('data/lluvia.json')
    cols = l.get('columnas') or []
    if not cols:
        return out
    try:
        m = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4}),?\s*(\d{1,2}):(\d{2})', l.get('actualizado') or '')
        act = datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), int(m.group(4)), int(m.group(5)), tzinfo=AHORA.tzinfo)
        if (AHORA - act).total_seconds() > 3 * 3600:
            return out   # datos viejos: no se avisa nada
    except Exception:
        return out
    ult = len(cols) - 1
    if 'curso' in cols[ult]:
        ult -= 1
    if ult < 0:
        return out
    etiqueta = cols[ult]
    hora_txt = re.sub(r'^\d{1,2}/\d{1,2}\s+', '', etiqueta).replace(' h', '')
    marca = AHORA.strftime('%Y%m%d') + '-' + hora_txt
    for k in list(epis):   # episodios sin actividad en 8 horas se cierran
        try:
            if (AHORA - datetime.fromisoformat(epis[k].get('t'))).total_seconds() > 8 * 3600:
                del epis[k]
        except Exception:
            del epis[k]
    vistos = set()
    medidas = {e.get('localidad') for e in l.get('estaciones') or [] if not e.get('estimado_satelital') and len(e.get('valores') or []) > ult and (e.get('valores') or [])[ult] is not None}
    for e in l.get('estaciones') or []:
        if e.get('aproximado') or e.get('estimado_satelital') or e.get('sospechosa') or e.get('referencia') or e.get('prensa'):   # avisos de lluvia solo con medición propia
            continue   # copias aproximadas de otra localidad no generan avisos propios   # si hay medición real en la localidad, no se usa la estimación satelital
        v = e.get('valores') or []
        if len(v) <= ult or v[ult] is None:
            continue
        loc = re.sub(r'\s*\(.*\)$', '', e.get('localidad') or '').strip()
        if not loc or loc in vistos:
            continue   # una sola estación por localidad (la primera, la principal)
        vistos.add(loc)
        dep = deps.get(loc, '')
        h1 = num(v[ult]) or 0
        h0 = num(v[ult - 1]) if ult >= 1 else None
        h3 = sum(num(x) or 0 for x in v[max(0, ult - 2):ult + 1])
        est = e.get('estacion') or ''
        if e.get('estimado_satelital'):
            est = 'estimación satelital de la NOAA, no medición; dato a confirmar'
        elif e.get('fuente_respaldo'):
            est = est + ', ' + e['fuente_respaldo']
        ep = epis.get(loc)
        if h1 >= 10 or h3 >= 25:
            if ep and ep.get('marca') == marca:
                continue   # esta hora ya se avisó
            nuevo = not ep
            ep = ep or {'inicio': AHORA.isoformat(timespec='minutes'), 'acum': 0.0, 'n': 0}
            ep['acum'] = round((ep.get('acum') or 0) + h1, 1)
            ep['n'] = (ep.get('n') or 0) + 1
            ep['marca'] = marca
            ep['t'] = AHORA.isoformat(timespec='minutes')
            epis[loc] = ep
            mm = _mm(h1)
            if h1 >= 20 and h0 is not None and h0 >= 20:
                out.append({'clave': 'll-sost|%s|%s' % (loc, marca), 'tipo': 'lluvia', 'deps': [dep], 'grave': True,
                            'titulo': '🚨 Lluvia intensa sostenida en %s: posible anegamiento' % loc,
                            'cuerpo': 'Dos horas seguidas con más de 20 mm: %s mm y %s mm (estación %s, SNIH). Acumulado del episodio: %s mm. Evitá circular por calles anegadas y quedate en un lugar seguro. Emergencias: 103.'
                                      % (_mm(h0), mm, est, _mm(ep['acum'])),
                            'url': SITIO + '#blkMed', 'tag': 'll-' + loc, 'urgente': True, 'ttl': 3 * 3600})
            elif nuevo:
                out.append({'clave': 'll|%s|%s' % (loc, marca), 'tipo': 'lluvia', 'deps': [dep], 'grave': h1 >= 20,
                            'titulo': '🌧️ Lluvia intensa en %s ahora' % loc,
                            'cuerpo': '%s mm en la hora de las %s h y %s mm en las últimas tres horas, según la estación %s (SNIH). Evitá circular por calles anegadas. Emergencias: 103.'
                                      % (mm, hora_txt, _mm(h3), est),
                            'url': SITIO + '#blkMed', 'tag': 'll-' + loc, 'urgente': True, 'ttl': 3 * 3600})
            else:
                out.append({'clave': 'll-sigue|%s|%s' % (loc, marca), 'tipo': 'lluvia', 'deps': [dep], 'grave': h1 >= 20,
                            'titulo': '🌧️ Sigue lloviendo fuerte en %s' % loc,
                            'cuerpo': '+%s mm en la hora de las %s h. Acumulado desde que empezó la lluvia intensa: %s mm (estación %s, SNIH). La lluvia sigue en aumento: evitá circular y revisá los desagües de tu casa.'
                                      % (mm, hora_txt, _mm(ep['acum']), est),
                            'url': SITIO + '#blkMed', 'tag': 'll-' + loc, 'urgente': True, 'ttl': 2 * 3600})
        elif ep and ep.get('marca') != marca and h1 < 2:
            out.append({'clave': 'll-cede|%s|%s' % (loc, marca), 'tipo': 'lluvia', 'deps': [dep],
                        'titulo': '✅ Cede la lluvia en %s' % loc,
                        'cuerpo': 'En la hora de las %s h cayeron %s mm. Acumulado del episodio de lluvia intensa: %s mm (estación %s, SNIH). Puede quedar agua acumulada en las calles: circulá con precaución.'
                                  % (hora_txt, _mm(h1), fmt((ep.get('acum') or 0) + h1).replace(',00', ''), est),
                        'url': SITIO + '#blkMed', 'tag': 'll-' + loc, 'urgente': False, 'ttl': 3 * 3600})
            del epis[loc]
    return out


def ev_synop():
    """Lluvia, plan C: partes SYNOP del SMN (acumulados de 3 o 6 horas) para las zonas sin estación horaria que informe:
    Goya (estación de Reconquista, enfrente), Ituzaingó, Paso de los Libres y Monte Caseros. Avisa con 20 mm o más."""
    out, deps = [], deps_de_localidades()
    S = (leer('data/lluvia_synop.json') or {}).get('estaciones') or {}
    LOC = {'87270': 'Goya', '87173': 'Ituzaingó', '87289': 'Paso de los Libres', '87393': 'Monte Caseros'}
    for cod, loc in LOC.items():
        u = (S.get(cod) or {}).get('ultimo_acumulado') or {}
        mm = num(u.get('mm')) or 0
        try:
            t = datetime.fromisoformat(str(u.get('hora')))
            if t.tzinfo is None:
                t = t.replace(tzinfo=AHORA.tzinfo)
        except Exception:
            continue
        if mm < 20 or (AHORA - t).total_seconds() > 4 * 3600:
            continue
        out.append({'clave': 'synop|%s|%s' % (cod, t.strftime('%Y%m%d%H')), 'tipo': 'lluvia', 'deps': [deps.get(loc, loc)], 'grave': mm >= 50,
                    'titulo': '🌧️ Lluvia fuerte en %s' % loc,
                    'cuerpo': '%s mm en las %s horas previas a las %s h, según la estación del SMN %s. Evitá circular por calles anegadas. Emergencias: 103.'
                              % (_mm(mm), u.get('periodo_h') or 6, t.strftime('%H'), (S.get(cod) or {}).get('estacion', '')),
                    'url': SITIO + '#blkMed', 'tag': 'll-' + loc, 'urgente': True, 'ttl': 4 * 3600})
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


# ---------- riesgo de anegamiento por lluvia (mismo modelo que el simulador por barrio) ----------
CAPD, C0, UMBRAL, AHOGADO = 65, 0.80, 5.00, 7.02
CALIB = {'Centro': {'conc': 5, 'kc': 0.15, 'rb': 0.10, 'H': 6.36}}
SECTOR_NOM = {'CEN': 'Centro', 'RIB': 'zona ribereña', 'NOR': 'zona norte', 'SUR': 'zona sur'}
NIVEL_TXT = ['sin anegamiento', 'agua en la calle', 'calle anegada', 'el agua puede entrar a las casas bajas']
TEL_CAP = 'Defensa Civil 103 · Emergencias 911 · Municipalidad 147 · WhatsApp municipal 3794 341768'
TEL_PROV = 'Defensa Civil 103 · Emergencias 911 · Bomberos 100'


def _factor(h):
    if h <= UMBRAL:
        return 1
    if h >= AHOGADO:
        return 0.05
    return 1 - 0.95 * ((h - UMBRAL) / (AHOGADO - UMBRAL)) ** 0.7


def simular_sector(sec, lluvia, H, barrio=None):
    """Agua máxima en la calzada (cm) para un sector, con calzada pavimentada. lluvia: mm por hora."""
    f = (1 - 0.5 * (1 - _factor(H))) if sec == 'SUR' else _factor(H)
    rf = sec == 'RIB' and H >= AHOGADO
    cap = 0 if rf else CAPD * C0 * f
    back = CAPD * C0 * 0.05 if rf else 0
    capb, conc = cap, 1
    cb = CALIB.get(barrio or '')
    if cb:
        gk = min(1, max(0, (H - UMBRAL) / (cb['H'] - UMBRAL)))
        conc = cb['conc']
        cap = cap * (1 - (1 - cb['kc']) * gk)
        back = max(back, CAPD * C0 * cb['rb'] * gk)
    S = mx = 0
    rh = 0
    for r in lluvia:
        if r > 0.05:
            rh += 1
        C = min(0.9, C0 + 0.02 * max(0, rh - 1))
        S = max(0, S + C * r * conc + (back if r > 0.05 else 0) - (cap if r > 0.05 else capb))
        mx = max(mx, S)
    return mx / 10


def nivel_cm(cm):
    return 3 if cm >= 15 else 2 if cm >= 5 else 1 if cm >= 1 else 0


def ev_riesgo_aneg(estado):
    """Aviso de riesgo de anegamiento por lluvia antes de una alerta: por sector (y por barrio, si el vecino lo eligió) en la Capital,
    y por zonas que ya se anegaron con lluvias parecidas en el resto de la provincia. Se envía desde 6 horas antes del inicio."""
    out = []
    P = leer('data/pron.json')
    R = (P.get('riesgo_horario') or {}).get('ciudades') or {}
    H = None
    for pu in leer('data/puertos.json').get('puertos') or []:
        if pu.get('puerto') == 'Corrientes':
            H = num(pu.get('altura'))
    H = H or 5.0
    zr = leer('data/zonas_rio.json').get('lluvia') or {}
    regs = leer('data/anegamientos_lluvia.json').get('registros') or []
    B = leer('data/barrios.json').get('barrios') or []
    grupos = {}
    for a in leer('data/fuentes/smn_alertas_local.json').get('alertas') or []:
        try:
            d, f = datetime.fromisoformat(a['desde_iso']), datetime.fromisoformat(a['hasta_iso'])
        except Exception:
            continue
        if f < AHORA or d - AHORA > timedelta(hours=6) or not a.get('rango_mm'):
            continue
        for dep in a.get('departamentos') or []:
            g = grupos.setdefault(dep, {'mm': 0, 'd': d, 'f': f})
            if a['rango_mm'][1] > g['mm']:
                g.update(mm=a['rango_mm'][1], d=d, f=f)
    for dep, g in grupos.items():
        mm, d, f = g['mm'], g['d'], g['f']
        franja = '%s a %s h' % (d.strftime('%H'), (f + timedelta(minutes=1)).strftime('%H'))
        if dep == 'Capital':
            # lluvia de la alerta repartida según la forma horaria de los modelos dentro de la franja
            c = R.get('Corrientes Capital') or {}
            forma = []
            for i, hh in enumerate(c.get('horas') or []):
                t = datetime.fromisoformat(hh + ':00').replace(tzinfo=ART)
                if d <= t <= f:
                    forma.append(max(0.1, c['lluvia_prom'][i] or 0))
            if not forma:
                forma = [1] * max(1, int((f - d).total_seconds() // 3600))
            tot = sum(forma)
            lluvia = [x * mm / tot for x in forma]
            # la alerta habla de lluvia intensa en cortos períodos: también se evalúa una tormenta concentrada
            # (60 % de la lluvia en la hora de mayor intensidad prevista) y se toma el peor de los dos casos
            pico = forma.index(max(forma))
            conc = [mm * 0.4 / max(1, len(forma) - 1)] * len(forma)
            conc[pico] = mm * 0.6
            sect = {k: max(nivel_cm(simular_sector(k, lluvia, H)), nivel_cm(simular_sector(k, conc, H))) for k in SECTOR_NOM}
            cen = max(nivel_cm(simular_sector('CEN', lluvia, H, 'Centro')), nivel_cm(simular_sector('CEN', conc, H, 'Centro')))
            sect['CEN'] = max(sect['CEN'], cen)
            if max(sect.values()) < 1:
                continue
            orden = sorted(sect, key=lambda k: -sect[k])
            resumen = '; '.join('%s: %s' % (SECTOR_NOM[k], NIVEL_TXT[sect[k]]) for k in orden if sect[k] >= 1)
            clave = 'riesgo|Capital|%s|%s' % (d.strftime('%Y%m%d%H'), ''.join(str(sect[k]) for k in sorted(sect)))
            grave = max(sect.values()) >= 2
            out.append({'clave': clave, 'tipo': 'aneg', 'deps': ['Capital'], 'grave': grave, 'por_barrio': True,
                        'sectores': sect, 'mm': mm, 'franja': franja, 'lluvia': lluvia, 'conc': conc, 'H': H,
                        'titulo': '%s Riesgo de anegamiento en Corrientes Capital, de %s' % ('🚨' if grave else '🏘️', franja),
                        'cuerpo': 'Según el simulador del tablero, si caen los %d mm de la alerta: %s. %s.' % (mm, resumen, TEL_CAP),
                        'url': SITIO + 'barrio/', 'tag': 'riesgo-cap', 'urgente': True, 'ttl': 8 * 3600})
        else:
            zonas = []
            for loc, evs in zr.items():
                if loc == 'Corrientes':
                    continue
                if PUERTO_DEP.get(loc, loc) != dep and loc != dep:
                    continue
                for e in evs:
                    if num(e.get('mm')) is not None and num(e.get('mm')) <= mm * 1.5:
                        zonas += e.get('zonas') or []
            for r in regs:
                if (deps_de_localidades().get(r.get('localidad') or '') == dep) and r.get('zona'):
                    zonas.append(r['zona'].split(',')[0])
            zonas = list(dict.fromkeys(zonas))[:6]
            if not zonas or mm < 40:
                continue
            out.append({'clave': 'riesgo|%s|%s' % (dep, d.strftime('%Y%m%d%H')), 'tipo': 'aneg', 'deps': [dep], 'grave': mm >= 70,
                        'titulo': '🏘️ Zonas que podrían anegarse en %s, de %s' % (dep, franja),
                        'cuerpo': 'Con hasta %d mm de lluvia ya se anegaron: %s. %s.' % (mm, ', '.join(zonas), TEL_PROV),
                        'url': SITIO + 'provincia/', 'tag': 'riesgo-' + dep, 'urgente': True, 'ttl': 8 * 3600})
    return out


def personalizar(ev, s, B):
    """Versión por barrio del aviso de riesgo de la Capital, para quien eligió su barrio."""
    bar = (s.get('barrio') or '').strip()
    if not ev.get('por_barrio') or not bar:
        return ev
    import unicodedata
    nb = lambda t: unicodedata.normalize('NFKD', str(t)).encode('ascii', 'ignore').decode().lower().strip()
    fila = next((b for b in B if nb(b[0]) == nb(bar)), None)
    if not fila:
        return ev  # barrio desconocido: recibe el aviso de toda la Capital
    sec = fila[1]
    n = max(nivel_cm(simular_sector(sec, ev['lluvia'], ev['H'], bar)), nivel_cm(simular_sector(sec, ev['conc'], ev['H'], bar)))
    e = dict(ev)
    e['titulo'] = '%s %s: %s, de %s' % ('🚨' if n >= 2 else '🏘️', bar, NIVEL_TXT[n].capitalize() if n else 'atención a la tormenta', ev['franja'])
    est = NIVEL_TXT[n] if n else 'sin anegamiento generalizado, aunque en una tormenta muy concentrada pueden anegarse las partes bajas'
    resto = ev['cuerpo'].split(': ', 1)[1].split(TEL_CAP)[0].strip().rstrip('.') if ': ' in ev['cuerpo'] else ''
    e['cuerpo'] = 'Según el simulador, si caen los %d mm de la alerta, en tu barrio (%s): %s.%s%s %s.' % (
        ev['mm'], SECTOR_NOM.get(sec, sec), est, (' ' + fila[3]) if fila[3] else '', (' En toda la Capital: ' + resto + '.') if resto else '', TEL_CAP)
    e['grave'] = n >= 2
    return e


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


def completar_planilla(fuente, estado):
    """Carga en la planilla de reportes (columnas M y N, solo si están vacías) lo que la tarea A dejó en
    data/planilla_pendiente.json. Lo ya enviado se recuerda en el estado para no repetirlo."""
    try:
        pend = leer('data/planilla_pendiente.json').get('pendientes') or []
    except Exception:
        return
    hechos = estado.setdefault('planilla', {})
    items = []
    for it in pend:
        k = '%s|%s|%s' % (it.get('id', ''), it.get('publicado', ''), it.get('ubicacion', ''))
        if it.get('id') and (it.get('publicado') or it.get('ubicacion')) and k not in hechos:
            items.append((k, it))
    if not items:
        return
    base, _, qs = fuente.partition('?')
    clave = urllib.parse.parse_qs(qs).get('clave', [''])[0]
    cuerpo = json.dumps({'accion': 'completar', 'clave': clave,
                         'items': [{'id': it['id'], 'publicado': it.get('publicado', ''), 'ubicacion': it.get('ubicacion', '')} for _, it in items]}).encode('utf-8')
    try:
        with urllib.request.urlopen(urllib.request.Request(base, data=cuerpo, headers={'Content-Type': 'text/plain'}), timeout=60) as r:
            d = json.loads(r.read().decode('utf-8'))
    except Exception as e:
        print('Planilla: no se pudo completar:', e)
        return
    if not d.get('ok'):
        print('Planilla:', d.get('error'))
        return
    for (k, it), r in zip(items, d.get('resultado') or []):
        hechos[k] = AHORA.strftime('%Y-%m-%d %H:%M') + ' ' + json.dumps({x: r[x] for x in r if x != 'id'}, ensure_ascii=False)
    print('Planilla de reportes:', '; '.join('%s %s' % (r.get('id'), {x: r[x] for x in r if x != 'id'}) for r in d.get('resultado') or []))


def informe_usuarios(fuente, estado):
    """Una vez por día, desde las 8 h: pide al programa de recepción el informe de usuarios (sin identificadores),
    que además lo envía por correo al autor, y guarda el resumen en data/registro/usuarios.json."""
    hoy = AHORA.strftime('%Y-%m-%d')
    if AHORA.hour < 8 or estado.get('informe_usuarios') == hoy:
        return
    # si el programa de recepción falla, se reintenta como mucho una vez por hora
    if estado.get('informe_intento') == AHORA.strftime('%Y-%m-%d %H'):
        return
    estado['informe_intento'] = AHORA.strftime('%Y-%m-%d %H')
    base, _, qs = fuente.partition('?')
    clave = urllib.parse.parse_qs(qs).get('clave', [''])[0]
    try:
        with urllib.request.urlopen(urllib.request.Request(base, data=json.dumps({'accion': 'informe', 'clave': clave, 'correo': True}).encode('utf-8'),
                                                           headers={'Content-Type': 'text/plain'}), timeout=90) as r:
            d = json.loads(r.read().decode('utf-8'))
    except Exception as e:
        print('Informe de usuarios: sin respuesta:', e)
        return
    if not d.get('ok'):
        print('Informe de usuarios:', d.get('error'))
        return
    ruta = 'data/registro/usuarios.json'
    try:
        prev = leer(ruta)
    except Exception:
        prev = {}
    hist = [h for h in (prev.get('historial') or []) if h.get('fecha') != hoy]
    I, S = d.get('instalaciones') or {}, d.get('suscripciones_alertas') or {}
    hist.append({'fecha': hoy, 'dispositivos': I.get('total'), 'instalados': I.get('instalados'), 'solo_navegador': I.get('solo_navegador'), 'aperturas_totales': I.get('aperturas_totales'), 'instalaciones_con_alertas': I.get('con_alertas'),
                 'instalaciones_sin_alertas': I.get('sin_alertas'), 'dispositivos_con_alertas': S.get('total')})
    salida = {'aviso': 'Resumen diario de usuarios del Tablero Ciudadano, sin datos personales ni identificadores. '
                       'Lo genera el ciclo de GitHub a partir de la planilla privada; el detalle por dispositivo queda solo en la planilla.',
              'generado': d.get('generado'), 'instalaciones': I, 'dispositivos_con_alertas': S, 'historial': hist[-365:]}
    with open(ruta, 'w', encoding='utf-8') as f:
        json.dump(salida, f, ensure_ascii=False, indent=1)
    estado['informe_usuarios'] = hoy
    print('Informe de usuarios: %s instalaciones, %s con alertas; correo enviado.' % (I.get('total'), I.get('con_alertas')))



# ---------- resumen diario del tiempo (días sin alerta para la zona del suscriptor) ----------
DEP_CIUDAD = {'Capital': 'Corrientes Capital', 'San Cosme': 'Corrientes Capital', 'Itatí': 'Corrientes Capital', 'Berón de Astrada': 'Corrientes Capital',
              'General Paz': 'Corrientes Capital', 'San Luis del Palmar': 'Corrientes Capital', 'Empedrado': 'Corrientes Capital',
              'Goya': 'Goya', 'Lavalle': 'Goya', 'Esquina': 'Esquina', 'Bella Vista': 'Bella Vista', 'San Roque': 'Bella Vista',
              'Saladas': 'Saladas', 'Mburucuyá': 'Saladas', 'Concepción': 'Saladas', 'San Miguel': 'Ituzaingó', 'Ituzaingó': 'Ituzaingó',
              'Mercedes': 'Mercedes', 'Curuzú Cuatiá': 'Curuzú Cuatiá', 'Sauce': 'Curuzú Cuatiá', 'Paso de los Libres': 'Paso de los Libres',
              'San Martín': 'Paso de los Libres', 'Santo Tomé': 'Santo Tomé', 'General Alvear': 'Santo Tomé', 'Monte Caseros': 'Monte Caseros'}
CIUDAD_PUERTO = {'Corrientes Capital': ('Paraná', 'Corrientes'), 'Goya': ('Paraná', 'Goya'), 'Esquina': ('Paraná', 'Esquina'),
                 'Bella Vista': ('Paraná', 'Bella Vista'), 'Ituzaingó': ('Paraná', 'Ituzaingó'), 'Santo Tomé': ('Uruguay', 'Santo Tomé'),
                 'Gobernador Virasoro': ('Uruguay', 'Santo Tomé'), 'Paso de los Libres': ('Uruguay', 'Paso de los Libres'),
                 'Monte Caseros': ('Uruguay', 'Monte Caseros')}
DIAS_SEM = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom']


def _cielo_lluvia(res, mm, prob):
    res = res or 'Variable'
    llueve = bool(re.search(r'(?i)lluv|llovizn|torment|chaparr', res))
    if mm is None or (mm < 0.5 and (prob or 0) < 40):
        return ('Mayormente nublado' if llueve else res) + ', sin lluvia prevista'
    if mm < 1:
        q = 'menos de 1 mm'
    else:
        q = 'unos %d mm' % round(mm)
    return (res if llueve else res + ', con lluvia') + ' (%s)' % q


NIVEL_RANGO = {'roja': 3, 'naranja': 2, 'amarilla': 1}


def vigentes_txt(metas, ahora=None):
    """Resumen corto de las alertas que siguen vigentes, con la Capital siempre explícita."""
    ahora = ahora or AHORA
    vivos = []
    for m in metas:
        try:
            if datetime.fromisoformat(m['hasta']) <= ahora:
                continue
        except Exception:
            pass
        vivos.append(m)
    if not vivos:
        return 'No queda ninguna alerta vigente en la provincia.'
    cap = [m for m in vivos if 'Capital' in (m.get('deps') or [])]
    partes = []
    if cap:
        m = max(cap, key=lambda x: NIVEL_RANGO.get(x.get('nivel'), 0))
        cuando_d = lambda t: ('las %d h' % t.hour) + ('' if t.date() == ahora.date() else ' del %s %d/%d' % (DIAS_SEM[t.weekday()], t.day, t.month))
        try:
            d0, h = datetime.fromisoformat(m['desde']), datetime.fromisoformat(m['hasta'])
            if d0 > ahora:
                partes.append('en Capital está prevista la alerta %s desde %s hasta %s' % (m.get('nivel'), cuando_d(d0), cuando_d(h)))
            else:
                partes.append('en Capital sigue la alerta %s hasta %s' % (m.get('nivel'), cuando_d(h)))
        except Exception:
            partes.append('en Capital rige la alerta %s' % m.get('nivel'))
    else:
        partes.append('Capital ya no tiene alerta')
    otros = {}
    for m in vivos:
        for d in (m.get('deps') or []):
            if d != 'Capital':
                otros.setdefault(m.get('nivel'), set()).add(d)
    for niv in ('roja', 'naranja', 'amarilla'):
        if otros.get(niv):
            L = sorted(otros[niv]); partes.append('alerta %s en %s' % (niv, ', '.join(L[:4]) + (' y %d departamentos más' % (len(L) - 4) if len(L) > 4 else '')))
    return 'Siguen vigentes o previstas: ' + '; '.join(partes) + '.'


def franja_lluvia(ciudad, dia):
    """Franja horaria de lluvia prevista para ese día (desde ahora si es hoy), según los modelos hora por hora."""
    P = leer('data/pron.json') or {}
    serie = []
    C = ((P.get('riesgo_horario') or {}).get('ciudades') or {}).get(ciudad)
    if C and C.get('horas'):
        for i, h in enumerate(C['horas']):
            try:
                t = datetime.fromisoformat(h + ':00:00-03:00')
            except Exception:
                continue
            serie.append((t, (C.get('lluvia_max') or [0])[i] or 0))
    elif ciudad == 'Corrientes Capital' and P.get('horario_capital'):
        for f, L in P['horario_capital'].items():
            for i, v in enumerate(L or []):
                serie.append((datetime.fromisoformat('%sT%02d:00:00-03:00' % (f, i)), v or 0))
    h0 = AHORA.replace(minute=0, second=0, microsecond=0)
    serie = sorted((t, v) for t, v in serie if t.date() == dia and t >= h0)
    if not serie:
        return None
    i0 = i1 = None
    for i, (t, v) in enumerate(serie):
        if v >= 0.5:
            if i0 is None:
                i0 = i
            i1 = i
        elif i0 is not None and i - i1 > 2:
            break
    if i0 is None:
        return 'sin lluvia prevista' + (' en lo que queda del día' if dia == AHORA.date() else '')
    a, b = serie[i0][0], serie[i1][0] + timedelta(hours=1)
    pk = max(serie[i0:i1 + 1], key=lambda x: x[1])
    txt = ('lluvia ahora y hasta las %d h' % (b.hour or 24)) if a <= h0 else ('lluvia de %d a %d h' % (a.hour, b.hour or 24))
    if pk[1] >= 2:
        txt += ', lo más intenso cerca de las %d h' % pk[0].hour
    return txt


def texto_hoy(ciudad, con_rio=True):
    P = leer('data/pron.json')
    h = (((P.get('extendido') or {}).get('ciudades') or {}).get(ciudad) or {}).get('hoy') or {}
    if h.get('fecha') != AHORA.strftime('%Y-%m-%d'):
        return None
    mm = (((P.get('ciudades') or {}).get(ciudad) or {}).get('hoy') or {}).get('mm')
    if mm is None:
        mm = h.get('mm')
    partes = ['%s, de %s a %s °C' % (_cielo_lluvia(h.get('resumen'), mm, h.get('prob')), h.get('tmin'), h.get('tmax'))]
    if (h.get('rafaga') or 0) >= 50:
        partes.append('ráfagas de hasta %s km/h' % h['rafaga'])
    txt = ', '.join(partes) + '.'
    act = (((P.get('extendido') or {}).get('ciudades') or {}).get(ciudad) or {}).get('actual') or {}
    if act.get('temp') is not None:
        txt = 'Ahora %s °C. ' % act['temp'] + txt
    if con_rio and ciudad in CIUDAD_PUERTO:
        rio, pu = CIUDAD_PUERTO[ciudad]
        d = leer('data/puertos.json')
        lista = d.get('puertos') if rio == 'Paraná' else d.get('puertos_uruguay')
        p = next((x for x in (lista or []) if x.get('puerto') == pu), None)
        alt, var, al = num((p or {}).get('altura')), num((p or {}).get('variacion')), num((p or {}).get('alerta'))
        if alt is not None:
            ten = 'estable' if var is None or abs(var) < 0.015 else ('en crecida, %s cm' % ('+%d' % round(var * 100)) if var > 0 else 'en bajante, %d cm' % round(var * 100))
            txt += ' %s en %s: %s m, %s%s.' % (rio, pu, fmt(alt), ten, ', sobre la cota de alerta' if al is not None and alt >= al else '')
    return txt


def _alertas_de(alertas, deps, dia):
    """Alertas del SMN que rigen ese día para los departamentos del suscriptor (todos = cualquier departamento)."""
    out = []
    for e in alertas:
        m = e.get('meta')
        if not m or m.get('corto'):
            continue
        try:
            if not (datetime.fromisoformat(m['desde']).date() <= dia <= datetime.fromisoformat(m['hasta']).date()):
                continue
        except Exception:
            pass
        if 'todos' in deps or set(deps) & set(m.get('deps') or []):
            try:
                h = datetime.fromisoformat(m['hasta'])
                hasta = ('hasta las %d h' % h.hour) if h.date() == dia else ('hasta el %s %d/%d a las %d h' % (DIAS_SEM[h.weekday()], h.day, h.month, h.hour))
                d0 = datetime.fromisoformat(m['desde'])
                if d0.date() == dia and d0 > AHORA:
                    hasta = ('de %d a %d h' % (d0.hour, h.hour)) if h.date() == dia else ('desde las %d h ' % d0.hour + hasta)
            except Exception:
                hasta = ''
            out.append((({'roja': 3, 'naranja': 2, 'amarilla': 1}).get(m['nivel'], 0), m['fen'].lower(), m.get('hasta') or '', 'alerta %s por %s %s' % (m['nivel'], m['fen'].lower(), hasta)))
    if not out:
        return []
    top = max(x[0] for x in out)   # solo el nivel más alto, y la de mayor duración por fenómeno
    res = {}
    for r, fen, h, t in out:
        if r == top and (fen not in res or h > res[fen][0]):
            res[fen] = (h, t.strip())
    return [v[1] for v in res.values()]


def texto_dia(ciudad, fecha_iso):
    """Pronóstico de un día futuro (mañana) para una ciudad."""
    P = leer('data/pron.json')
    e = (((P.get('extendido') or {}).get('ciudades') or {}).get(ciudad) or {})
    d = next((x for x in (e.get('dias') or []) if x.get('fecha') == fecha_iso), None)
    if not d:
        return None
    t = '%s, de %s a %s °C.' % (_cielo_lluvia(d.get('resumen'), d.get('mm'), d.get('prob')), d.get('tmin'), d.get('tmax'))
    return t


def texto_rio(ciudad):
    if ciudad not in CIUDAD_PUERTO:
        return ''
    rio, pu = CIUDAD_PUERTO[ciudad]
    d = leer('data/puertos.json')
    lista = d.get('puertos') if rio == 'Paraná' else d.get('puertos_uruguay')
    p = next((x for x in (lista or []) if x.get('puerto') == pu), None)
    alt, var, al = num((p or {}).get('altura')), num((p or {}).get('variacion')), num((p or {}).get('alerta'))
    if alt is None:
        return ''
    ten = 'estable' if var is None or abs(var) < 0.015 else ('en crecida, %s cm' % ('+%d' % round(var * 100)) if var > 0 else 'en bajante, %d cm' % round(var * 100))
    return ' %s en %s: %s m, %s%s.' % (rio, pu, fmt(alt), ten, ', sobre la cota de alerta' if al is not None and alt >= al else '')


def resumen_diario(estado, subs, vapid, alertas, cuenta):
    """Dos avisos por día a todos los dispositivos, haya alerta o no: a la mañana (lunes a viernes a las 9, sábados y
    domingos a las 11) el tiempo de hoy,
    y a la noche (desde las 19) el pronóstico de mañana; siempre con la altura del río y las alertas vigentes."""
    hoy = AHORA.strftime('%Y-%m-%d')
    if AHORA.hour >= 19 and estado.get('diario_noche') != hoy:
        turno = 'noche'
    elif (9 if AHORA.weekday() < 5 else 11) <= AHORA.hour < 19 and estado.get('diario') != hoy:   # lunes a viernes 9 h, fines de semana 11 h
        turno = 'manana'
    else:
        return
    from pywebpush import webpush
    P = leer('data/pron.json')
    ex = ((P.get('extendido') or {}).get('ciudades') or {})
    if not any(((v or {}).get('hoy') or {}).get('fecha') == hoy for v in ex.values()):
        return  # todavía no hay pronóstico de hoy: se intenta en el próximo ciclo
    man = AHORA.date() + timedelta(days=1)
    dia_obj = AHORA.date() if turno == 'manana' else man
    man_iso = man.strftime('%Y-%m-%d')
    fecha = '%s %d/%d' % (DIAS_SEM[dia_obj.weekday()], dia_obj.day, dia_obj.month)
    # resumen provincial (para quienes eligieron toda la provincia)
    if turno == 'manana':
        hs = [(c, v['hoy'], ((P.get('ciudades') or {}).get(c) or {}).get('hoy', {}).get('mm') or v['hoy'].get('mm') or 0) for c, v in ex.items() if ((v or {}).get('hoy') or {}).get('fecha') == hoy]
    else:
        hs = []
        for c, v in ex.items():
            d = next((x for x in ((v or {}).get('dias') or []) if x.get('fecha') == man_iso), None)
            if d:
                hs.append((c, d, d.get('mm') or 0))
    tmx = [x.get('tmax') for _, x, _ in hs if x.get('tmax') is not None]
    conll = sorted([(c, mm) for c, _, mm in hs if mm >= 1], key=lambda t: -t[1])
    prov = ('Máximas de %s a %s °C. ' % (min(tmx), max(tmx))) if tmx else ''
    prov += ('Lluvia prevista en %d de %d ciudades, la mayor en %s (unos %s mm). ' % (len(conll), len(hs), conll[0][0], int(round(conll[0][1])))) if conll else 'Sin lluvias importantes previstas. '
    rio_cap = texto_rio('Corrientes Capital')
    enviados_d = 0
    metas_dia = []
    for e in alertas:
        m = e.get('meta')
        if not m or m.get('corto'):
            continue
        try:
            if datetime.fromisoformat(m['desde']).date() <= dia_obj <= datetime.fromisoformat(m['hasta']).date():
                metas_dia.append(m)
        except Exception:
            metas_dia.append(m)
    # lluvia por horario: Capital siempre, y las otras ciudades con lluvia ese día
    fr_cap = franja_lluvia('Corrientes Capital', dia_obj)
    otras = []
    for c in ex:
        if c == 'Corrientes Capital':
            continue
        f = franja_lluvia(c, dia_obj)
        if f and not f.startswith('sin'):
            otras.append('%s (%s)' % (c, f.replace('lluvia ', '').split(',')[0]))
    cuando = 'hoy' if turno == 'manana' else 'mañana'
    for s in subs:
        tipos = [t.strip() for t in (s.get('tipos') or '').split(',') if t.strip()]
        if not set(tipos) & {'alertas', 'lluvia', 'pron', 'rio', 'aneg'}:
            continue
        deps = [x.strip() for x in (s.get('deptos') or 'todos').split(',') if x.strip()]
        todos = 'todos' in deps
        mias = metas_dia if todos else [m for m in metas_dia if set(deps) & set(m.get('deps') or [])]
        top = max([NIVEL_RANGO.get(m.get('nivel'), 0) for m in mias] or [0])
        niv = {3: 'roja', 2: 'naranja', 1: 'amarilla'}.get(top)
        ico = {3: '🔴', 2: '🟠', 1: '⚠️'}.get(top, '🌤️' if turno == 'manana' else '🌙')
        if todos:
            lin_al = ('⚠️ ' + vigentes_txt(mias).replace('Siguen vigentes o previstas: ', 'Alertas: ') + ' ') if mias else 'Sin alertas oficiales en la provincia para %s. ' % cuando
            if not mias and turno == 'manana':
                prox = [e['meta'] for e in alertas if e.get('meta') and not e['meta'].get('corto')]
                if prox:
                    lin_al += vigentes_txt(prox).replace('Siguen vigentes o previstas: ', 'Próximas alertas: ') + ' '
            llu = '☔ Capital: %s.' % (fr_cap or 'sin datos de lluvia por horario')
            if otras:
                llu += ' También %s en %s.' % ('llueve' if turno == 'manana' else 'lloverá', '; '.join(otras[:4]) + ('; y otras' if len(otras) > 4 else ''))
            base = (texto_hoy('Corrientes Capital', False) if turno == 'manana' else texto_dia('Corrientes Capital', man_iso)) or prov
            titulo = ico + (' Hoy en Corrientes, %s' if turno == 'manana' else ' Mañana en Corrientes, %s') % fecha + (' (alerta %s)' % niv if niv else '')
            cuerpo = lin_al + llu + ' Capital: ' + base + ' ' + rio_cap.strip()
        else:
            ciudad = DEP_CIUDAD.get(deps[0]) or 'Corrientes Capital'
            al = _alertas_de(alertas, deps, dia_obj)
            lin_al = ('⚠️ Rige ' + '; '.join(al) + '. ') if al else 'Sin alertas oficiales para %s. ' % cuando
            if not al and turno == 'manana':
                al2 = _alertas_de(alertas, deps, man)
                if al2:
                    lin_al += 'Mañana: ' + '; '.join(al2) + '. '
            fr = franja_lluvia(ciudad, dia_obj)
            llu = ('☔ %s: %s.' % (cuando.capitalize(), fr)) if fr else ''
            t = texto_hoy(ciudad, True) if turno == 'manana' else ((texto_dia(ciudad, man_iso) or '') + texto_rio(ciudad))
            titulo = ico + (' Hoy en %s, %s' if turno == 'manana' else ' Mañana en %s, %s') % (ciudad, fecha) + (' (alerta %s)' % niv if niv else '')
            cuerpo = lin_al + llu + ' ' + (t or prov)
        datos = {'titulo': titulo, 'cuerpo': (cuerpo.strip() + ' Gráfico de lluvia hora por hora en el tablero.')[:480], 'url': SITIO + '#blkMed', 'tag': 'diario-' + turno, 'renotificar': False, 'envio': (estado.get('_envio') or '') + '|d'}
        if niv in ('naranja', 'roja'):
            datos['imagen'] = IMG[niv]
            datos['renotificar'] = True
        try:
            webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}},
                    json.dumps(datos, ensure_ascii=False),
                    vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'}, ttl=10 * 3600, headers={'Urgency': 'high'}, timeout=20)
            enviados_d += 1
        except Exception as e:
            print('Resumen diario fallido:', str(e)[:120])
    if turno == 'manana':
        estado['diario'] = hoy
    else:
        estado['diario_noche'] = hoy
    cuenta['Resumen diario del tiempo' + (' (noche)' if turno == 'noche' else '')] = enviados_d


CIUDAD_DEPS = {}
for _d, _c in DEP_CIUDAD.items():
    CIUDAD_DEPS.setdefault(_c, []).append(_d)


def ev_peor_hora(alertas, estado=None):
    """Aviso URGENTE (vibración fuerte, imagen y se queda en pantalla) antes de la hora más intensa de la tormenta,
    según los modelos (riesgo_horario), mientras rige una alerta (amarilla, naranja o roja) para esa zona.
    - Por departamento: uno por ciudad y por alerta, entre 90 y 30 minutos antes del pico ("en una hora se prevé
      la lluvia más intensa en tu zona"); se repite si el nuevo pico es al menos un 50 % más fuerte que el ya
      avisado, o si los modelos corrieron el pico dos horas o más (aviso de actualización).
    - Para quienes siguen toda la provincia: un único aviso que agrupa las ciudades con pico en las próximas 3 horas,
      como máximo uno cada 3 horas."""
    estado = estado if estado is not None else {}
    hechos = estado.setdefault('peor_hechos', {})
    for k in list(hechos):   # se olvidan las alertas ya vencidas
        try:
            if datetime.fromisoformat(k.split('|')[-1] + ':00:00-03:00') < AHORA - timedelta(hours=6):
                del hechos[k]
        except Exception:
            del hechos[k]
    R = (leer('data/pron.json') or {}).get('riesgo_horario') or {}
    out, proximos = [], []
    for ciudad, C in (R.get('ciudades') or {}).items():
        deps = CIUDAD_DEPS.get(ciudad) or []
        vig = []
        for e in alertas:
            m = e.get('meta')
            if not m or m.get('corto') or m.get('nivel') not in ('amarilla', 'naranja', 'roja') or not set(deps) & set(m.get('deps') or []):
                continue
            try:
                vig.append((datetime.fromisoformat(m['desde']), datetime.fromisoformat(m['hasta']), m))
            except Exception:
                continue
        if not vig:
            continue
        H = []
        for i, h in enumerate(C.get('horas') or []):
            try:
                t = datetime.fromisoformat(h + ':00:00-03:00')
            except Exception:
                continue
            if t >= AHORA and any(a <= t <= b for a, b, _ in vig):
                H.append((t, (C.get('lluvia_max') or [0])[i] or 0, (C.get('rafaga_max') or [0])[i] or 0))
        if not H:
            continue
        pk = max(H, key=lambda x: (x[1], x[2]))
        m = max(vig, key=lambda v: NIVEL_N.get(v[2]['nivel'], 0))[2]
        umbral = 1 if m.get('nivel') in ('naranja', 'roja') else 5   # con alerta naranja o roja se avisa aunque los modelos subestimen la lluvia
        if pk[1] < umbral and pk[2] < 60:
            continue  # los modelos no muestran un pico marcado
        falta = (pk[0] - AHORA).total_seconds() / 60
        if 30 <= falta <= 180:
            proximos.append((ciudad, pk, m))
        if not (30 <= falta <= 90):
            continue
        clave_al = '%s|%s|%s|%s' % (ciudad, m['nivel'], m.get('desde', '')[:13], m.get('hasta', '')[:13])
        previo = hechos.get(clave_al)
        if isinstance(previo, (int, float)):
            previo = {'mm': previo, 't': ''}
        corrido = False
        if previo is not None:
            try:
                corrido = abs((pk[0] - datetime.fromisoformat(previo.get('t'))).total_seconds()) >= 2 * 3600
            except Exception:
                corrido = False
            if pk[1] < 1.5 * max(previo.get('mm') or 0, 0.1) and not corrido:
                continue  # ya se avisó lo peor de esta alerta en esta ciudad
        det = []
        if pk[1] >= 5:
            det.append('lluvia de hasta %s mm en una hora' % str(round(pk[1], 1)).replace('.', ',').replace(',0', ''))
        if pk[2] >= 40:
            det.append('ráfagas de %d km/h' % pk[2])
        fm = int(round(falta / 10.0) * 10)
        en = 'una hora' if 50 <= fm <= 70 else ('%d minutos' % fm if fm < 60 else '1 h y %d min' % (fm - 60))
        cuerpo = ('Actualización: los modelos corrieron el horario. ' if corrido else '') + 'En %s, cerca de las %d h, se prevé la lluvia más intensa en tu zona' % (en, pk[0].hour)
        cuerpo += (' (' + ', '.join(det) + ')' if det else '') + '. Si podés, quedate en tu casa o resguardate antes de esa hora; no circules por calles anegadas. Emergencias: 103.'
        cuerpo += ' Rige alerta %s, fuente oficial: %s. Horario estimado con los modelos GFS, ICON y ECMWF. %s' % (m['nivel'], 'COE de la Provincia de Corrientes' if m.get('origen') == 'COE' else 'SMN', DIFUSION)
        hechos[clave_al] = {'mm': pk[1], 't': pk[0].isoformat()}
        out.append({'clave': 'peor|%s|%s' % (ciudad, pk[0].strftime('%Y%m%d%H')), 'tipo': 'alertas', 'deps': deps, 'grave': True, 'solo_deps': True,
                    'titulo': ('🔴 URGENTE' if m['nivel'] != 'amarilla' else '⚠️ CUIDADO') + ': en %s, lo más intenso de la lluvia en %s' % (en, ciudad), 'cuerpo': cuerpo,
                    'url': SITIO + '#capAle', 'tag': 'peor-' + ciudad, 'urgente': True, 'ttl': 2 * 3600, 'imagen': IMG['urgente']})
    # cuando ya pasó el horario más intenso avisado: se informa si la alerta sigue o si el peligro pasó
    for k, v in list(hechos.items()):
        try:
            ciudad, nivel, _d, hasta = k.split('|')
            tp = datetime.fromisoformat(v.get('t'))
        except Exception:
            continue
        if v.get('paso') or not (tp + timedelta(minutes=60) <= AHORA <= tp + timedelta(hours=4)):
            continue
        v['paso'] = True
        try:
            fin = datetime.fromisoformat(hasta + ':00:00-03:00')
        except Exception:
            fin = None
        sigue = fin and fin > AHORA + timedelta(minutes=30)
        # nunca se da por pasado el peligro si en la zona rige (o empieza en las próximas 3 horas) cualquier otra alerta o aviso
        dz = {_ndep(x) for x in (CIUDAD_DEPS.get(ciudad) or [])}
        otras = []
        for e in alertas:
            mm = e.get('meta') or {}
            try:
                d0 = datetime.fromisoformat(mm.get('desde')); d1 = datetime.fromisoformat(mm.get('hasta'))
            except Exception:
                continue
            if d1 > AHORA and d0 <= AHORA + timedelta(hours=3) and dz & {_ndep(x) for x in (mm.get('deps') or [])}:
                otras.append((NIVEL_N.get(mm.get('nivel'), 0), d1, mm.get('nivel')))
        if otras:
            sigue = True
            nv = max(otras)[2]; fin = max(o[1] for o in otras); nivel = nv
        cuerpo = 'Pasó el horario de lluvia más intensa previsto para %s (cerca de las %d h). ' % (ciudad, tp.hour)
        cuerpo += ('La alerta %s sigue vigente hasta las %d h: puede volver a llover fuerte, seguí atento.' % (nivel, fin.hour) if sigue else 'La alerta ya no rige para tu zona. Si hay calles anegadas, no circules por ellas.')
        out.append({'clave': 'peorpaso|%s|%s' % (ciudad, tp.strftime('%Y%m%d%H')), 'tipo': 'alertas', 'deps': CIUDAD_DEPS.get(ciudad) or [], 'grave': False, 'solo_deps': True,
                    'titulo': ('🟠 Sigue la alerta en ' if sigue else '✅ Pasó lo más intenso en ') + ciudad, 'cuerpo': cuerpo + ' Fuente oficial: SMN.',
                    'url': SITIO + '#capAle', 'tag': 'peorpaso-' + ciudad, 'urgente': False, 'ttl': 3 * 3600})
    # aviso agrupado para quienes siguen toda la provincia
    ult = estado.get('peor_todos')
    try:
        reciente = ult and (AHORA - datetime.fromisoformat(ult)).total_seconds() < 3 * 3600
    except Exception:
        reciente = False
    if proximos and not reciente:
        proximos.sort(key=lambda x: x[1][0])
        a, b = proximos[0][1][0], proximos[-1][1][0]
        nombres = [c for c, _, _ in proximos]
        lista = ', '.join(nombres[:-1]) + ' y ' + nombres[-1] if len(nombres) > 1 else nombres[0]
        franja = ('cerca de las %d h' % a.hour) if a == b else ('entre las %d y las %d h' % (a.hour, b.hour))
        estado['peor_todos'] = AHORA.isoformat(timespec='minutes')
        roja = any(m['nivel'] == 'roja' for _, _, m in proximos)
        naranja = any(m['nivel'] == 'naranja' for _, _, m in proximos)
        out.append({'clave': 'peor-todos|%s' % AHORA.strftime('%Y%m%d%H'), 'tipo': 'alertas', 'deps': [], 'grave': True, 'solo_todos': True,
                    'titulo': ('🔴 URGENTE' if (roja or naranja) else '⚠️ CUIDADO') + ': se acerca lo más intenso de la lluvia en ' + (nombres[0] if len(nombres) == 1 else '%d ciudades' % len(nombres)),
                    'cuerpo': 'Lo más intenso se espera %s en %s. Rige alerta %s, fuente oficial: SMN y COE de Corrientes. Horario estimado con los modelos GFS, ICON y ECMWF. %s' % (franja, lista, 'roja' if roja else 'naranja' if naranja else 'amarilla', DIFUSION),
                    'url': SITIO + '#capAle', 'tag': 'peor-todos', 'urgente': True, 'ttl': 3 * 3600, 'imagen': IMG['urgente']})
    return out



# ---------- Vecino 24: estado público de los reclamos (sin datos personales) ----------
ESTADOS_PUBLICOS = ('reclamo presentado', 'canalizado', 'sin respuesta', 'respondido', 'resuelto')


def _vapid(privada):
    from py_vapid import Vapid
    return Vapid.from_pem(privada.replace('\\n', '\n').encode('utf-8'))


def sincronizar_reclamos(fuente, privada=None):
    base, _, qs = fuente.partition('?')
    qs = '&'.join(x for x in qs.split('&') if x and not x.startswith('accion='))
    u = base + '?' + (qs + '&' if qs else '') + 'accion=reclamos'
    try:
        d = json.load(urllib.request.urlopen(u, timeout=60))
    except Exception as e:
        print('Reclamos: sin respuesta de la planilla (%s)' % str(e)[:100])
        return
    if not d.get('ok'):
        print('Reclamos: la planilla no devolvió datos (%s); falta actualizar el programa de recepción' % d.get('error'))
        return
    if 'reclamos' not in d:
        print('Reclamos: la planilla respondió sin la lista de reclamos')
        return
    import base64
    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    except Exception:
        AESGCM = None

    def cifrar(caso, obj):
        # cifrado con una clave que sale del número del caso: solo quien tiene el número lo puede leer
        if not AESGCM:
            return None
        det = json.dumps(obj, ensure_ascii=False).encode()
        clave = hashlib.sha256(('v24|' + caso).encode()).digest()
        iv = hashlib.sha256(b'iv|' + caso.encode() + det).digest()[:12]
        return base64.b64encode(iv + AESGCM(clave).encrypt(iv, det, None)).decode()

    def hk_(i):
        return hashlib.sha256(i.encode()).hexdigest()[:24]

    # Vecino 24 es de asesoramiento: el caso termina en "Asesorado"; los estados viejos de seguimiento se muestran como asesorado
    def norm(e):
        e = (e or 'Recibido').strip() or 'Recibido'
        return 'Asesorado' if re.search(r'presentad|canalizad|respondid|resuelt|sin respuesta', e, re.I) else e

    filas = [r for r in (d.get('reclamos') or []) if r.get('id')]
    todos = {}
    for r in filas:
        if re.search(r'-c\d+$', r['id']):
            continue
        lugar = re.split(r';', r.get('lugar') or '')[0].strip()
        reg = {'recibido': (r.get('recibido') or '')[:10], 'estado': norm(r.get('estado')), 'nota': r.get('nota') or '', 'consultas': 1, 'cons': []}
        if r.get('op'):
            reg['op'] = 1
        c = cifrar(r['id'], {'tipo': r.get('tipo'), 'lugar': lugar, 'desc': r.get('desc') or '', 'hecho': r.get('hecho') or '', 'fotos': r.get('fotos') or 0})
        if c:
            reg['d'] = c
        todos[hk_(r['id'])] = reg
    for r in filas:
        m = re.match(r'^(.*)-c(\d+)$', r['id'])
        if not m or hk_(m.group(1)) not in todos:
            continue
        p = todos[hk_(m.group(1))]
        x = {'n': int(m.group(2)), 'recibido': (r.get('recibido') or '')[:10], 'estado': norm(r.get('estado')), 'nota': r.get('nota') or ''}
        if r.get('op'):
            x['op'] = 1
        c = cifrar(m.group(1), {'desc': re.sub(r'^Consulta \d+ de \d+ sobre el caso N° [\d-]+: ', '', r.get('desc') or ''), 'fotos': r.get('fotos') or 0})
        if c:
            x['d'] = c
        p['cons'].append(x)
        p['cons'].sort(key=lambda z: z['n'])
        p['consultas'] = 1 + len(p['cons'])
    out = {'actualizado': AHORA.strftime('%d/%m/%Y, %H:%M h'), 'aviso': 'Estado de las consultas de Vecino 24: cada caso se consulta solo con su número; sin datos personales.',
           'maximo': 3, 'reclamos': todos}
    previo = leer('data/registro/reclamos.json')
    pr = previo.get('reclamos') or {}

    def est_prev(i):
        m = re.match(r'^(.*)-c(\d+)$', i)
        base = m.group(1) if m else i
        q = pr.get(hk_(base)) or pr.get(base) or {}
        if not m:
            return q.get('estado') and norm(q.get('estado'))
        return next((z.get('estado') for z in q.get('cons') or [] if z.get('n') == int(m.group(2))), None)

    def est_nuevo(i):
        m = re.match(r'^(.*)-c(\d+)$', i)
        q = todos.get(hk_(m.group(1) if m else i)) or {}
        if not m:
            return q.get('estado')
        return next((z.get('estado') for z in q.get('cons') or [] if z.get('n') == int(m.group(2))), None)

    cambios = []
    for r in filas:
        a, n = est_prev(r['id']), est_nuevo(r['id'])
        if a and n and a != n and r.get('push'):
            cambios.append((r, {'estado': n, 'nota': next((z.get('nota') for z in [todos.get(hk_(r['id']))] if z), ''), 'tipo': r.get('tipo'), 'lugar': re.split(r';', r.get('lugar') or '')[0].strip()}))
    if cambios and privada:
        try:
            from pywebpush import webpush
            subs = {x['endpoint']: x for x in leer_subs(fuente)}
            for r, x in cambios:
                sb = subs.get(r['push'])
                if not sb:
                    continue
                caso = re.sub(r'-c\d+$', '', r['id'])
                if x['estado'].lower().startswith('asesorad'):
                    cuerpo = 'Su consulta (%s, %s) ya tiene respuesta: le enviamos el asesoramiento por el medio que eligió.' % (x['tipo'], x['lugar'])
                else:
                    cuerpo = 'Su consulta (%s, %s) ahora está: %s.' % (x['tipo'], x['lugar'], x['estado'])
                if x.get('nota'):
                    cuerpo += ' ' + x['nota'][:160]
                webpush({'endpoint': sb['endpoint'], 'keys': {'p256dh': sb.get('p256dh'), 'auth': sb.get('auth')}},
                        json.dumps({'titulo': '🔔 Vecino 24: novedad en su caso N° ' + caso, 'cuerpo': cuerpo, 'url': SITIO + 'reclamo/?n=' + caso, 'tag': 'reclamo-' + caso}, ensure_ascii=False),
                        vapid_private_key=_vapid(privada), vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'}, ttl=24 * 3600, headers={'Urgency': 'high'}, timeout=20)
                print('Reclamos: aviso al celular del autor del reclamo %s (%s)' % (r['id'], x['estado']))
        except Exception as e:
            print('Reclamos: aviso al autor fallido', str(e)[:120])
    if {k: v for k, v in previo.items() if k != 'actualizado'} != {k: v for k, v in out.items() if k != 'actualizado'}:
        os.makedirs('data/registro', exist_ok=True)
        with open('data/registro/reclamos.json', 'w', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        print('Reclamos: %d casos, %d consultas adicionales' % (len(todos), sum(len(v['cons']) for v in todos.values())))


REENVIO_MIN, REENVIO_MAX = 15, 3   # minutos entre intentos y cantidad máxima de reenvíos por celular


def leer_acuses_dev(fuente):
    """Confirmaciones de recepción por celular (identificador anónimo). Devuelve None si no se pudieron leer."""
    import urllib.parse
    base, _, qs = fuente.partition('?')
    clave = urllib.parse.parse_qs(qs).get('clave', [''])[0]
    try:
        with urllib.request.urlopen(base + '?accion=acuses&clave=' + urllib.parse.quote(clave), timeout=60) as r:
            d = json.loads(r.read().decode('utf-8'))
    except Exception as e:
        print('Reenvío: no se pudieron leer los acuses (%s)' % str(e)[:100])
        return None
    return d.get('dev') if isinstance(d.get('dev'), dict) else None


def reenviar(estado, subs, vapid, fuente, webpush):
    """Reenvía las alertas a los celulares que no confirmaron la recepción: hasta 3 veces a los que ya confirmaron
    alguna vez (tienen la versión con acuse) y una sola vez a los demás, que quizá no pueden confirmar."""
    pend = estado.get('pend') or {}
    dev = leer_acuses_dev(fuente)
    if dev is None:
        return 0
    conf = set(estado.get('dev_ack') or [])
    for lst in dev.values():
        conf.update(lst)
    estado['dev_ack'] = sorted(conf)[-2000:]
    if not pend:
        return 0
    por_hash = {hashlib.sha256((x.get('endpoint') or '').encode()).hexdigest()[:16]: x for x in subs}
    n = 0
    for env in list(pend):
        p = pend[env]
        ok = set(dev.get(env) or [])
        vence = datetime.fromisoformat(p['vence'])
        for hk in list(p['items']):
            it = p['items'][hk]
            if hk in ok or hk not in por_hash or it.get('n', 0) >= it.get('max', REENVIO_MAX) or AHORA >= vence:
                del p['items'][hk]
                continue
            ult = datetime.fromisoformat(it.get('ult') or p['hora'])
            if (AHORA - ult).total_seconds() < REENVIO_MIN * 60:
                continue
            s = por_hash[hk]
            datos = dict(it['d'], reenvio=it.get('n', 0) + 1)
            try:
                webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}}, json.dumps(datos, ensure_ascii=False),
                        vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'},
                        ttl=max(60, int((vence - AHORA).total_seconds())), headers={'Urgency': 'high'}, timeout=20)
                n += 1
            except Exception as e:
                print('Reenvío fallido:', str(e)[:120])
            it['n'] = it.get('n', 0) + 1
            it['ult'] = AHORA.isoformat(timespec='minutes')
        if not p['items']:
            del pend[env]
    estado['pend'] = pend
    if n:
        print('Reenvío automático: %d avisos a celulares que no confirmaron' % n)
    return n



VIENTO_DEP = {'Corrientes Capital': 'Capital', 'Gobernador Virasoro': 'Santo Tomé'}
def ev_viento():
    """Tormentas con viento (estimación propia, data/viento_tormenta.json), con los textos aprobados el 25/12/2026.
    Nivel 1: 50 % o más de ráfagas de 65 km/h en 24 h, a la zona. Nivel 2: salto de rayos a menos de 50 km, alerta
    temprana a la zona. Nivel 3: salto de rayos y chance alta de viento muy fuerte (30 % o más de 90 km/h, o 60 % o
    más de 65 km/h), alerta temprana excepcional a todos. Como máximo un aviso por nivel y ciudad cada 6 horas.
    Todo lo que se genera queda registrado en data/registro/viento_avisos.csv."""
    out = []
    v = leer('data/viento_tormenta.json') or {}
    try:
        act = datetime.strptime(v.get('actualizado', ''), '%d/%m/%Y, %H:%M h').replace(tzinfo=ART)
    except Exception:
        return out
    if (AHORA - act).total_seconds() > 90 * 60:
        return out
    franja = AHORA.strftime('%Y%m%d') + '-%d' % (AHORA.hour // 6)
    for c, x in (v.get('ciudades') or {}).items():
        dep = VIENTO_DEP.get(c, c)
        p = x.get('prob_combinada') or 0; p65 = x.get('p65_24h') or 0; p90 = x.get('p90_24h') or 0
        r = x.get('rayos') or {}; salto = r.get('nivel') == 'salto' and v.get('rayos_ok')
        h1 = (AHORA + timedelta(minutes=10)).strftime('%H:%M'); h2 = (AHORA + timedelta(minutes=40)).strftime('%H:%M')
        if salto and (p90 >= 30 or p65 >= 60):
            out.append({'clave': 'viento3|%s|%s' % (c, franja), 'tipo': 'alertas', 'deps': [dep], 'a_todos': True, 'grave': True, 'urgente': True,
                        'titulo': '🚨 Alerta temprana excepcional: viento muy fuerte posible en %s' % c,
                        'cuerpo': 'Tormenta en rápida intensificación a menos de 50 km de %s, con chance alta de ráfagas de 90 km/h o más en los próximos 10 a 40 minutos (entre las %s y las %s h). Refugiate bajo techo ahora, lejos de ventanas, árboles y cables. Estimación del Tablero Ciudadano, no oficial. Seguí las indicaciones del SMN y Defensa Civil.' % (c, h1, h2),
                        'url': SITIO + '#blkPrn', 'tag': 'viento3-' + c, 'ttl': 3600, '_nivel': 3, '_p': p, '_r': r.get('nivel')})
        elif salto:
            out.append({'clave': 'viento2|%s|%s' % (c, franja), 'tipo': 'alertas', 'deps': [dep], 'grave': True, 'urgente': True,
                        'titulo': '⚡ Alerta temprana: tormenta intensificándose cerca de %s' % c,
                        'cuerpo': 'El satélite GOES-19 detectó un aumento brusco de rayos a menos de 50 km. Puede haber viento fuerte o granizo en los próximos 10 a 40 minutos (entre las %s y las %s h). Buscá refugio bajo techo y alejate de árboles y cables. Estimación del tablero, no oficial.' % (h1, h2),
                        'url': SITIO + '#blkPrn', 'tag': 'viento2-' + c, 'ttl': 3600, '_nivel': 2, '_p': p, '_r': r.get('nivel')})
        if p >= 50:
            out.append({'clave': 'viento1|%s|%s' % (c, franja), 'tipo': 'alertas', 'deps': [dep], 'grave': False,
                        'titulo': '🌪️ Posible tormenta con viento fuerte en %s' % c,
                        'cuerpo': 'Hay %d %% de chance de ráfagas de 65 km/h o más en las próximas 24 horas (estimación del Tablero Ciudadano, no oficial). Asegurá objetos sueltos y seguí las alertas del SMN.' % p,
                        'url': SITIO + '#blkPrn', 'tag': 'viento1-' + c, 'ttl': 6 * 3600, '_nivel': 1, '_p': p, '_r': r.get('nivel')})
    # registro de todo lo generado (una fila por clave)
    try:
        f = 'data/registro/viento_avisos.csv'
        ya = set()
        if os.path.exists(f):
            ya = {l.split(',')[1] for l in open(f, encoding='utf-8').read().splitlines()[1:] if ',' in l}
        nuevo = not os.path.exists(f)
        with open(f, 'a', encoding='utf-8') as fh:
            if nuevo:
                fh.write('generado,clave,ciudad,nivel,prob_combinada,p65_24h,p90_24h,rayos,a_todos\n')
            for e in out:
                if e['clave'] not in ya:
                    c = e['clave'].split('|')[1]; x = (v.get('ciudades') or {}).get(c, {})
                    fh.write('%s,%s,%s,%d,%s,%s,%s,%s,%s\n' % (AHORA.isoformat(timespec='minutes'), e['clave'], c, e['_nivel'], e['_p'], x.get('p65_24h'), x.get('p90_24h'), e['_r'] or '', 'si' if e.get('a_todos') else 'no'))
    except Exception as ex:
        print('viento: no se pudo registrar', ex)
    for e in out:
        for k in ('_nivel', '_p', '_r'):
            e.pop(k, None)
    return out

def ev_manual():
    """Avisos que el autor pide enviar a mano: data/avisos_manuales.json, lista "avisos" con id, titulo, cuerpo,
    deps (lista de departamentos o "todos") y vence (ISO). Cada uno se envía una sola vez."""
    out = []
    for a in (leer('data/avisos_manuales.json') or {}).get('avisos') or []:
        try:
            if a.get('vence') and datetime.fromisoformat(a['vence']) < AHORA:
                continue
        except Exception:
            continue
        todos = a.get('deps') == 'todos'
        out.append({'clave': 'manual|%s' % a.get('id'), 'tipo': 'alertas', 'deps': [] if todos else list(a.get('deps') or []),
                    'a_todos': todos, 'zona_sin_tipo': not todos, 'grave': True, 'urgente': True,
                    'titulo': a.get('titulo', ''), 'cuerpo': a.get('cuerpo', ''), 'url': a.get('url') or SITIO,
                    'tag': 'manual-%s' % a.get('id'), 'ttl': 6 * 3600})
    return out

def corresponde(sub, ev):
    if ev.get('a_todos'):
        return True   # aviso excepcional para todos los suscriptos (hito del río en la Capital)
    if ev.get('zona_sin_tipo'):
        deps = {_ndep(x) for x in (sub.get('deptos') or 'todos').split(',') if x.strip()}
        return 'todos' in deps or any(d and _ndep(d) in deps for d in ev['deps'])
    tipos = [t.strip() for t in (sub.get('tipos') or '').split(',') if t.strip()]
    if ev['tipo'] not in tipos:
        return False
    deps = {_ndep(x) for x in (sub.get('deptos') or 'todos').split(',') if x.strip()}
    if ev.get('solo_todos'):
        return 'todos' in deps
    if ev.get('solo_deps') and 'todos' in deps:
        return False   # quien sigue toda la provincia recibe el aviso urgente agrupado
    return 'todos' in deps or any(d and _ndep(d) in deps for d in ev['deps'])


def _ndep(x):
    """Nombre de departamento normalizado (sin tildes ni mayúsculas; 'Corrientes Capital' y 'Corrientes' = Capital),
    para que una diferencia de escritura nunca deje a nadie sin el aviso de su zona."""
    import unicodedata
    t = unicodedata.normalize('NFD', str(x or '')).encode('ascii', 'ignore').decode().lower().strip()
    t = re.sub(r'^(departamento|depto\.?)\s+', '', t)
    if t in ('corrientes capital', 'corrientes', 'capital', 'ciudad de corrientes'):
        return 'capital'
    return 'todos' if t in ('todos', 'toda la provincia') else t


def main():
    coe_en_vivo()
    fuente, privada = os.environ.get('PUSH_FUENTE', '').strip(), os.environ.get('VAPID_PRIVADA', '').strip()
    if not fuente or not privada:
        print('Notificaciones: faltan los secretos PUSH_FUENTE o VAPID_PRIVADA; no se hace nada.')
        return
    try:
        sincronizar_reclamos(fuente, privada)
    except Exception as e:
        print('Reclamos: error', str(e)[:150])
    estado = leer('data/notif_estado.json')
    try:
        with open(RESPALDO, encoding='utf-8') as f:
            r = json.load(f)
        estado.setdefault('enviados', {}).update(r.get('enviados') or {})
        estado.setdefault('rio', {}).update(r.get('rio') or {})
        estado['conocidas'] = sorted(set(estado.get('conocidas') or []) | set(r.get('conocidas') or []))
        if r.get('vig') is not None:
            estado['vig'] = r['vig']
        estado.setdefault('planilla', {}).update(r.get('planilla') or {})
        if r.get('diario', '') > estado.get('diario', ''):
            estado['diario'] = r['diario']
        if r.get('diario_noche', '') > estado.get('diario_noche', ''):
            estado['diario_noche'] = r['diario_noche']
        if r.get('informe_usuarios', '') > estado.get('informe_usuarios', ''):
            estado['informe_usuarios'] = r['informe_usuarios']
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
    completar_planilla(fuente, estado)
    informe_usuarios(fuente, estado)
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
    eventos = alertas + cambios + ev_peor_hora(alertas, estado) + ev_rio(estado) + ev_lluvia(estado) + ev_synop() + ev_pron(estado) + ev_riesgo_aneg(estado) + ev_aneg() + ev_manual() + ev_viento()
    # paso a las claves nuevas: de las alertas que compartían la clave vieja, la que se avisó fue la que empezaba antes
    grupos = {}
    for e in eventos:
        cv = e.get('clave_vieja')
        if cv and cv in enviados and e['clave'] not in enviados:
            grupos.setdefault(cv, []).append(e)
    for cv, L in grupos.items():
        L.sort(key=lambda e: (e.get('orden') or '', e['clave']))
        if not any(x['clave'] in enviados for x in eventos if x.get('clave_vieja') == cv):
            enviados[L[0]['clave']] = enviados[cv]
    nuevos = [e for e in eventos if e['clave'] not in enviados]
    if primera:
        # primera corrida: se toma la situación actual como punto de partida, salvo las alertas del SMN vigentes
        for e in nuevos:
            if e['tipo'] != 'alertas':
                enviados[e['clave']] = AHORA.isoformat(timespec='minutes')
        nuevos = [e for e in nuevos if e['tipo'] == 'alertas']
    nuevos = nuevos[:MAX_AVISOS]
    # cambios menores de alerta (alertas amarillas nuevas, horarios, alertas que terminan en otras zonas) se agrupan
    # hasta 30 minutos en un solo aviso; lo importante sale siempre al instante: naranja o roja, subas de nivel,
    # comienzo de naranja o roja, lo peor de la tormenta, lluvia medida, río y anegamientos.
    def _inmediato(e):
        if e.get('tipo') != 'alertas' or e.get('grave') or str(e.get('clave', '')).startswith('peor'):
            return True
        if ((e.get('meta') or {}).get('nivel')) in ('naranja', 'roja'):
            return True
        t = e.get('titulo') or ''
        return any(x in t for x in ('⬆️', '🚨', 'alerta naranja', 'alerta roja', 'Alerta naranja', 'Alerta roja'))
    cola = estado.setdefault('cola_menor', [])
    ahora_iso = AHORA.isoformat(timespec='minutes')
    inm = [e for e in nuevos if _inmediato(e)]
    for e in nuevos:
        if not _inmediato(e):
            cola.append(dict(e, _t=ahora_iso))
            enviados[e['clave']] = ahora_iso
    try:
        vieja = cola and (AHORA - datetime.fromisoformat(min(x['_t'] for x in cola))).total_seconds() >= 30 * 60
    except Exception:
        vieja = True
    if cola and (inm or vieja):
        nuevos = inm + [{k: v for k, v in x.items() if k != '_t'} for x in cola]
        estado['cola_menor'] = []
        print('Avisos agrupados: %d cambios menores de alerta en un solo envío' % len(cola))
    else:
        nuevos = inm
        if cola:
            print('En espera para agrupar: %d cambios menores de alerta' % len(cola))
    resumen = []
    if True:
        from pywebpush import webpush, WebPushException
        from py_vapid import Vapid
        vapid = Vapid.from_pem(privada.replace('\\n', '\n').encode('utf-8'))
        try:
            subs = leer_subs(fuente)
        except Exception as e:
            print('ALARMA: no se pudieron leer las suscripciones:', e)
            subs = None
        # registro para el control horario (tareas/control_avisos.py): si la lectura falla, avisa por correo
        if isinstance(subs, list) and subs:
            estado['subs_ok'] = AHORA.isoformat(timespec='minutes')
            estado['subs_n'] = len(subs)
            estado.pop('subs_error', None)
        else:
            estado['subs_error'] = {'fecha': AHORA.isoformat(timespec='minutes'), 'detalle': 'lectura vacía o fallida (%s)' % type(subs).__name__}
            print('ALARMA: la lista de suscripciones llegó vacía o no se pudo leer')
        if subs is not None:
            muertas, cuenta = set(), {}
            ENVIO = AHORA.strftime('%Y%m%d%H%M')   # identifica los avisos de esta vuelta para el acuse de recibo
            try:
                reenviar(estado, subs, vapid, fuente, webpush)
            except Exception as e:
                print('Reenvío: error', str(e)[:200])
            DEV_ACK = set(estado.get('dev_ack') or [])
            PEND = estado.setdefault('pend', {})
            por_envio = {}
            # prueba real pedida desde el celular ("Prueba real desde el servidor"): llega por el mismo camino que las alertas
            pruebas = estado.setdefault('pruebas', {})
            for s_ in subs:
                mp = re.search(r'prueba:(\d{13})', s_.get('tipos') or '')
                if not mp:
                    continue
                ts = int(mp.group(1))
                hk = hashlib.sha256((s_.get('endpoint') or '').encode()).hexdigest()[:16]
                if pruebas.get(hk) == ts or AHORA.timestamp() * 1000 - ts > 3 * 3600 * 1000:
                    continue
                pruebas[hk] = ts
                try:
                    pedida = datetime.fromtimestamp(ts / 1000, AHORA.tzinfo).strftime('%H:%M')
                    webpush({'endpoint': s_['endpoint'], 'keys': {'p256dh': s_.get('p256dh'), 'auth': s_.get('auth')}},
                            json.dumps({'titulo': '✅ Prueba recibida', 'cuerpo': 'Tu celular recibe los avisos del Tablero Ciudadano. Pediste la prueba a las %s y salió del servidor a las %s.' % (pedida, AHORA.strftime('%H:%M')), 'url': SITIO, 'tag': 'tc-prueba-real', 'envio': ENVIO + '|p'}, ensure_ascii=False),
                            vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'}, ttl=3600, headers={'Urgency': 'high'}, timeout=20)
                    cuenta['Prueba pedida desde el celular'] = cuenta.get('Prueba pedida desde el celular', 0) + 1
                except Exception as e:
                    print('Prueba real fallida:', str(e)[:120])
            if len(pruebas) > 300:
                estado['pruebas'] = dict(list(pruebas.items())[-300:])
            BAR = leer('data/barrios.json').get('barrios') or []
            ORDEN = {'roja': 0, 'naranja': 1, 'amarilla': 2}

            def paquetes(s):
                mios = [personalizar(ev, s, BAR) for ev in nuevos if corresponde(s, ev)]
                al = [ev for ev in mios if ev['tipo'] == 'alertas']
                otros = [ev for ev in mios if ev['tipo'] != 'alertas']
                if len(al) > 1:
                    al.sort(key=lambda e: min([ORDEN[n] for n in ORDEN if n in e['titulo']] or [3]))
                    otros.insert(0, {'titulo': ('🚨' if any(e.get('grave') for e in al) else '⚠️') + ' Alertas para tu zona: ' + resumen_grupo(al)[0],
                                     'cuerpo': resumen_grupo(al)[1][:480] +
                                               ' Fuente oficial: SMN' + (' y COE Corrientes' if any('COE' in e['cuerpo'] for e in al) else '') + '.' + (' ' + DIFUSION if any(e.get('imagen') for e in al) else ''),
                                     'url': SITIO + '#capAle', 'tag': 'smn-grupo-' + ENVIO, 'urgente': True, 'ttl': 6 * 3600, 'grupo': al, 'grave': any(e.get('grave') for e in al),
                                     'imagen': next((e.get('imagen') for e in al if e.get('imagen') and 'roja' in e['imagen']), None) or next((e.get('imagen') for e in al if e.get('imagen')), None)})
                else:
                    otros = al + otros
                return otros

            conocidas = set(estado.get('conocidas') or [])
            vigentes = [e for e in alertas if e.get('meta')]
            for s in subs:
                hh = hashlib.sha1((s.get('endpoint') or '').encode()).hexdigest()[:16]
                if hh in conocidas:
                    continue
                conocidas.add(hh)
                mias = [e for e in vigentes if corresponde(s, e)]
                if mias:
                    titulo = '⚠️ Alertas oficiales para tu zona (%d)' % len(mias)
                    cuerpo = ' '.join('%s: %s' % (e['titulo'].replace('⚠️ ', '').replace('⛈️ ', ''), e['cuerpo'].split('. ')[0]) + '.' for e in mias)[:400]
                else:
                    # bienvenida también sin alertas: el vecino confirma que las notificaciones le llegan
                    dz = (s.get('deptos') or 'todos')
                    zona = 'toda la provincia de Corrientes' if dz == 'todos' else ('el barrio %s, Corrientes Capital' % s['barrio'] if s.get('barrio') else 'el departamento ' + dz)
                    titulo = '🔔 Alertas activadas'
                    cuerpo = 'Te vamos a avisar acá sobre %s. Por ahora no hay alertas oficiales (SMN y COE) vigentes ni previstas para tu zona.' % zona
                try:
                    webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}},
                            json.dumps({'titulo': titulo, 'cuerpo': cuerpo, 'url': SITIO + '#capAle', 'tag': 'smn-bienvenida', 'renotificar': False}, ensure_ascii=False),
                            vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'}, ttl=6 * 3600, headers={'Urgency': 'high'}, timeout=20)
                    cuenta['bienvenida'] = cuenta.get('bienvenida', 0) + 1
                except Exception as e:
                    print('Bienvenida fallida:', str(e)[:120])
            estado['conocidas'] = sorted(conocidas)
            for s in subs:
                for ev in paquetes(s):
                    hk = hashlib.sha256((s.get('endpoint') or '').encode()).hexdigest()[:16]
                    tag_u = (ev.get('tag') or 'tc') + '-' + hashlib.sha1((ev['titulo'] + ev['cuerpo']).encode()).hexdigest()[:6]
                    base_d = {'titulo': ev['titulo'], 'cuerpo': ev['cuerpo'], 'url': ev['url'], 'tag': tag_u, 'grave': bool(ev.get('grave')), 'envio': ENVIO + '|a', 'dev': hk}
                    if ev.get('imagen'):
                        base_d['imagen'] = ev['imagen']
                    niv_al = [es_alarma(e) for e in (ev.get('grupo') or [ev])]
                    if 'roja' in niv_al:
                        base_d['alarma'] = 'roja'
                    elif 'naranja' in niv_al:
                        base_d['alarma'] = 'naranja'
                    datos = json.dumps(base_d, ensure_ascii=False)
                    try:
                        webpush({'endpoint': s['endpoint'], 'keys': {'p256dh': s.get('p256dh'), 'auth': s.get('auth')}}, datos,
                                vapid_private_key=vapid, vapid_claims={'sub': 'mailto:tablerocorrientes@gmail.com'},
                                ttl=ev['ttl'], headers={'Urgency': 'high'}, timeout=20)
                        for e in ev.get('grupo') or [ev]:
                            cuenta[e['titulo']] = cuenta.get(e['titulo'], 0) + 1
                        zd = estado.setdefault('zona_dia', {}).setdefault(AHORA.strftime('%Y-%m-%d'), {})
                        zk = (s.get('deptos') or 'todos')[:40]
                        zd[zk] = zd.get(zk, 0) + 1
                        por_envio[ENVIO + '|a'] = por_envio.get(ENVIO + '|a', 0) + 1
                        if ev.get('urgente'):   # alertas: se reenvían si el celular no confirma (1 vez a los que nunca confirmaron, 3 a los que sí)
                            pe = PEND.setdefault(ENVIO + '|a', {'hora': AHORA.isoformat(timespec='minutes'), 'vence': (AHORA + timedelta(seconds=ev['ttl'])).isoformat(timespec='minutes'), 'items': {}})
                            pe['vence'] = min(pe['vence'], (AHORA + timedelta(seconds=ev['ttl'])).isoformat(timespec='minutes'))
                            pe['items'].setdefault(hk, {'d': base_d, 'max': REENVIO_MAX if hk in DEV_ACK else 1})
                    except WebPushException as e:
                        cod = getattr(getattr(e, 'response', None), 'status_code', None)
                        if cod in (404, 410):
                            muertas.add(s.get('endpoint'))
                            break
                        print('Envío fallido (%s): %s' % (cod, str(e)[:120]))
                    except Exception as e:
                        print('Envío fallido:', str(e)[:120])
            try:
                estado['_envio'] = ENVIO
                resumen_diario(estado, subs, vapid, alertas, cuenta)
                if cuenta.get('Resumen diario del tiempo') or cuenta.get('Resumen diario del tiempo (noche)'):
                    por_envio[ENVIO + '|d'] = cuenta.get('Resumen diario del tiempo') or cuenta.get('Resumen diario del tiempo (noche)')
                estado.pop('_envio', None)
            except Exception as e:
                print('Resumen diario: error', str(e)[:200])
            for ev in nuevos:
                enviados[ev['clave']] = AHORA.isoformat(timespec='minutes')
            # segundo canal, sin depender de Google: el tablero abierto (o en segundo plano) lee este archivo cada pocos
            # minutos y muestra él mismo las alertas que no le llegaron por notificación push
            try:
                feed = [x for x in (_leer_feed().get('avisos') or []) if (AHORA - datetime.fromisoformat(x['t'])).total_seconds() < 48 * 3600]
                ya = {x['id'] for x in feed}
                for ev in nuevos:
                    if ev.get('tipo') != 'alertas' or ev['clave'] in ya:
                        continue
                    feed.insert(0, {'id': ev['clave'], 't': AHORA.isoformat(timespec='minutes'), 'titulo': ev['titulo'], 'cuerpo': ev['cuerpo'], 'url': ev.get('url') or SITIO,
                                    'tag': ev.get('tag') or '', 'deps': ev.get('deps') or [], 'grave': bool(ev.get('grave')), 'imagen': ev.get('imagen'), 'vence': (AHORA + timedelta(seconds=ev.get('ttl') or 6 * 3600)).isoformat(timespec='minutes')})
                json.dump({'actualizado': AHORA.isoformat(timespec='minutes'), 'avisos': feed[:40]}, open(FEED, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
            except Exception as e:
                print('Canal de respaldo: error', str(e)[:200])
            if por_envio:
                env = estado.setdefault('envios', {})
                for k, n in por_envio.items():
                    env[k] = {'hora': AHORA.isoformat(timespec='minutes'), 'dispositivos': n}
                estado['envios'] = dict(sorted(env.items())[-60:])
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
