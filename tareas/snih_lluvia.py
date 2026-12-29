# Lluvia medida del SNIH para el Tablero Ciudadano de Corrientes.
# Script del autor del tablero, usado por las tareas A, B y C (Texto W2, puntos 1 b, 2 y 3).
# Uso:  python3 /tmp/sitio/tareas/snih_lluvia.py [--solo-condicion]
# Hace consultas de solo lectura al SNIH (datos públicos oficiales) y escribe
# data/lluvia.json y data/obs.json. No hace commit: eso lo hace la tarea.
# --solo-condicion: solo informa si hay lluvia en curso (0,5 mm o más en 3 horas), sin escribir.
# Imprime al final una línea JSON con el resumen. Código de salida 2 si el SNIH no respondió.
import json, re, sys, datetime, urllib.request, os

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(RAIZ, 'data')
URL = 'https://snih.hidricosargentina.gob.ar/MuestraDatos.aspx/LeerUltimosRegistros'
AR = datetime.timezone(datetime.timedelta(hours=-3))
ICAA, C13805 = 283906, 13805


def consulta(est, d1, d2):
    body = ('{fechaDesde: "%s" , fechaHasta: "%s" , estacion:"%s", codigo:"20" }' % (d1, d2, est)).encode()
    req = urllib.request.Request(URL, data=body, headers={'Content-Type': 'application/json; charset=utf-8'})
    j = json.load(urllib.request.urlopen(req, timeout=40))
    out = {}
    for m in (j.get('d') or {}).get('Mediciones') or []:
        ms = int(re.search(r'-?\d+', m['FechaHora']).group())
        v = [x['Valor'] for x in m['Mediciones'] if x['Codigo'] == 20]
        if v and v[0] is not None:
            h = datetime.datetime.fromtimestamp(ms / 1000, AR).replace(minute=0, second=0, microsecond=0)
            out[h] = out.get(h, 0) + v[0]
    return out


def num(v):
    return ('%g' % v).replace('.', ',')


def guardar(nombre, obj):
    with open(os.path.join(DATA, nombre), 'w', encoding='utf-8') as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)



SIGA = 'https://siga.inta.gob.ar/U0K386s4tagzibpP.php?param_type=%s&param_value=%s'


def siga_base():
    """El INTA cambia cada tanto el nombre del archivo de su servicio de datos: se lee el nombre vigente de su propio
    script (js/urlserver.js), así el tablero sigue funcionando sin intervención."""
    global SIGA
    import urllib.request
    try:
        req = urllib.request.Request('https://siga.inta.gob.ar/js/urlserver.js', headers={'User-Agent': 'Mozilla/5.0 (TableroCiudadano/1.0)'})
        js = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'ignore')
        m = re.search(r"([A-Za-z0-9]{10,}\.php)\?param_type=estacionautomatica", js)
        if m:
            SIGA = 'https://siga.inta.gob.ar/' + m.group(1) + '?param_type=%s&param_value=%s'
    except Exception as ex:
        print('SIGA: no se pudo leer el nombre del servicio:', ex, file=sys.stderr)
    return SIGA


def _nrm(t):
    import unicodedata
    return ''.join(c for c in unicodedata.normalize('NFD', str(t or '').lower()) if unicodedata.category(c) != 'Mn').replace('  ', ' ').strip()


def siga_respaldo(L, horas, cercanas=False):
    """Plan B de la lluvia: estaciones automáticas del INTA (SIGA) para las estaciones que el SNIH no publica.
    El SIGA da los últimos registros cada 10 minutos; se suman por hora (la hora HH reúne lo caído hasta HH:00)
    y se guardan en data/fuentes/siga_lluvia.json (el SIGA rotula sus horas con 'Z', pero son hora de Argentina) para ir completando las 24 horas aunque cada consulta traiga solo dos.
    Solo completa horas sin dato del SNIH; nunca reemplaza un dato del SNIH."""
    import urllib.request
    cache_p = os.path.join(DATA, 'fuentes', 'siga_lluvia.json')
    try:
        cache = json.load(open(cache_p, encoding='utf-8'))
    except Exception:
        cache = {}
    try:
        siga_base()
        req = urllib.request.Request(SIGA % ('estacionautomatica', ''), headers={'User-Agent': 'Mozilla/5.0 (TableroCiudadano/1.0)'})
        with urllib.request.urlopen(req, timeout=30) as r:
            todas = json.load(r)
    except Exception as ex:
        print('SIGA sin respuesta:', ex, file=sys.stderr)
        return []
    por_nombre = {_nrm(x.get('nombre')): x for x in todas if x.get('provincia') == 'Corrientes'}
    # Localidades sin dato: si hay una estación del SIGA (INTA o Ministerio de Producción) que publique a menos de 25 km
    # (40 km en las ciudades con radio ampliado), se usa esa, indicando su nombre. Así, si una estación nueva empieza a
    # publicar, el tablero la toma sola.
    try:
        if not cercanas:
            raise StopIteration   # las estaciones cercanas del INTA se usan recién en el paso 5 (después del SNIH cercano)
        import math
        C = dict(json.load(open(os.path.join(DATA, 'coordenadas_lugares.json'), encoding='utf-8')).get('localidades') or {})
        for k, v in PUNTOS.items():
            C.setdefault(k.strip(), list(v))
        vivas = []
        for x in todas:
            u = str(x.get('ultimoRegistro') or '')[:16]
            try:
                t = datetime.datetime.fromisoformat(u).replace(tzinfo=AR)
                if (datetime.datetime.now(AR) - t).total_seconds() < 6 * 3600:
                    vivas.append((float(x['latitud']), float(x['longitud']), x))
            except Exception:
                pass
        for e in L['estaciones']:
            if _nrm(e.get('estacion')) in por_nombre or any(v is not None for v in (e.get('valores') or [])[-8:]) or (e.get('smn') and e.get('total') is not None):
                continue
            p0 = C.get(e.get('localidad'))
            if not p0:
                continue
            best = None
            for la, lo, x in vivas:
                d = 6371 * 2 * math.asin(math.sqrt(math.sin(math.radians(la - p0[0]) / 2) ** 2 + math.cos(math.radians(p0[0])) * math.cos(math.radians(la)) * math.sin(math.radians(lo - p0[1]) / 2) ** 2))
                if d <= LIMITE_KM.get(e.get('localidad'), 25) and (best is None or d < best[0]):
                    best = (d, x)
            if best:
                por_nombre[_nrm(e.get('estacion'))] = best[1]
                e['siga_cercana'] = {'nombre': best[1].get('nombre'), 'km': round(best[0])}
    except StopIteration:
        pass
    except Exception as ex:
        print('SIGA cercanas:', ex, file=sys.stderr)
    ahora = datetime.datetime.now(AR)
    usadas = []
    for e in L['estaciones']:
        x = por_nombre.get(_nrm(e.get('estacion')))
        if not x or not x.get('ultimoRegistro'):
            continue
        vals = e.get('valores') or [None] * len(horas)
        if all(v is not None for v in vals[-4:-1]):
            continue   # el SNIH ya informa esta estación
        try:
            req = urllib.request.Request(SIGA % ('datohorario', x['id']), headers={'User-Agent': 'Mozilla/5.0 (TableroCiudadano/1.0)'})
            with urllib.request.urlopen(req, timeout=30) as r:
                regs = json.load(r)
        except Exception:
            continue
        c = cache.setdefault(str(x['id']), {})
        for g in regs:
            try:
                t = datetime.datetime.fromisoformat(str(g['fecha']).split('[')[0].replace('Z', '')).replace(tzinfo=AR)   # el SIGA marca 'Z' pero publica la hora local
            except Exception:
                continue
            if g.get('precipitacion') is None:
                continue
            hb = (t.replace(minute=0, second=0, microsecond=0) + datetime.timedelta(hours=1 if (t.minute or t.second) else 0)).strftime('%Y-%m-%dT%H')
            c.setdefault(hb, {})[t.strftime('%H:%M')] = float(g['precipitacion'])
        for k in list(c):
            if k < (ahora - datetime.timedelta(hours=30)).strftime('%Y-%m-%dT%H'):
                del c[k]
        nuevo = list(vals)
        for i, h in enumerate(horas):
            k = h.strftime('%Y-%m-%dT%H')
            if nuevo[i] is None and k in c:
                nuevo[i] = round(sum(c[k].values()), 2)
        if nuevo != vals:
            e['valores'] = nuevo
            comp = [v for v in nuevo[:24] if v is not None]
            e['total'] = round(sum(comp), 2) if comp else None
            idx = [i for i, v in enumerate(nuevo) if v is not None]
            e['ultimo'] = ('%s mm a las %02d h' % (num(nuevo[idx[-1]]), horas[idx[-1]].hour)) if idx else e.get('ultimo')
            e['fuente_respaldo'] = 'INTA, estaciones automáticas (SIGA)'
            if e.get('siga_cercana'):
                sc = e['siga_cercana']
                e['aproximado'] = {'de': 'estación INTA ' + str(sc['nombre']).strip(), 'km': sc['km']}
                e['ultimo'] = '≈ ' + e['ultimo'] + ' (aproximado, según estación INTA %s, a %d km)' % (str(sc['nombre']).strip(), sc['km'])
                e['fuente_respaldo'] = 'Dato aproximado: estación INTA %s (%d km)' % (str(sc['nombre']).strip(), sc['km'])
            usadas.append(e['localidad'])
    try:
        json.dump(cache, open(cache_p, 'w', encoding='utf-8'), ensure_ascii=False)
    except Exception:
        pass
    print('Lluvia, plan B (INTA SIGA):', ', '.join(usadas) or 'sin datos nuevos', file=sys.stderr)
    return usadas


SAT_VERSION = 2   # v2: aplica scale_factor del archivo
CMORPH = 'https://ftp.cpc.ncep.noaa.gov/precip/CMORPH2/CMORPH2NRT/DATA/%Y/%Y%m/%Y%m%d/CMORPH2_0.25deg-30min_%Y%m%d%H%M.RT.nc'
PUNTOS = {'Goya': (-29.14, -59.26), 'Esquina': (-30.01, -59.53), 'Curuzú Cuatiá': (-29.79, -58.05), 'Santo Tomé': (-28.55, -56.04),
          'Monte Caseros': (-30.25, -57.64), 'Paso de los Libres': (-29.71, -57.09), 'Ituzaingó': (-27.59, -56.69), 'Itatí': (-27.27, -58.24),
          'Mercedes': (-29.18, -58.08), 'Bella Vista': (-28.51, -59.04), 'San Roque': (-28.57, -58.71), 'Santa Rosa': (-28.27, -58.12),
          'La Cruz': (-29.17, -56.64), 'La Palmira': (-27.33, -58.05), 'Herlitzka': (-27.57, -58.26), 'Estación Torrent': (-28.83, -56.47),
          'Pueblo Libertador': (-30.22, -59.39), 'Caá Catí': (-27.75, -57.62), 'San Isidro': (-29.50, -59.32), 'Portal Galarza': (-28.10, -56.70),
          'Corrientes Capital': (-27.47, -58.83), 'Saladas': (-28.25, -58.62), 'Santo Tomé ': (-28.55, -56.04),
          'Mburucuyá': (-28.05, -58.23), 'Garruchos': (-28.17, -55.65), 'Gobernador Virasoro': (-28.05, -56.02),
          # estaciones hidrométricas del SNIH (coordenadas oficiales del SNIH), para cubrir con satélite cuando no transmiten
          'Paso de la Patria': (-27.317, -58.567), 'San Luis del Palmar': (-27.508, -58.556),
          'Caá Caraí': (-27.82, -56.26), 'Los Laureles': (-29.76, -59.22), 'Paso Ledesma': (-29.85, -57.67),
          'Paso Lucero': (-28.99, -58.56), 'Paso Mesa': (-28.92, -57.24), 'Paso Cerrito': (-29.03, -58.79),
          'San Roquito': (-29.30, -57.57), 'Colonia Carlos Pellegrini': (-28.54, -57.17)}


def satelite_respaldo(L, horas):
    """Plan C de la lluvia: estimación satelital de la NOAA (CMORPH2, cada 30 minutos, celdas de unos 25 km, con una
    hora de demora aproximada) para las localidades cuya estación no publica en el SNIH ni en el INTA.
    Es una ESTIMACIÓN, no una medición: se marca así en el tablero y en los avisos. Solo completa horas sin dato."""
    try:
        import h5py, io, urllib.request
    except ImportError:
        print('Satélite: falta h5py', file=sys.stderr)
        return []
    cache_p = os.path.join(DATA, 'fuentes', 'satelite_lluvia.json')
    try:
        cache = json.load(open(cache_p, encoding='utf-8'))
    except Exception:
        cache = {}
    if cache.get('_version') != SAT_VERSION:
        cache = {'_version': SAT_VERSION}   # descarta lo calculado con la versión anterior
    ahora = datetime.datetime.now(datetime.timezone.utc)
    t0 = ahora.replace(minute=0 if ahora.minute < 30 else 30, second=0, microsecond=0)
    for k in range(2, 50):   # las últimas 24 horas, de a media hora (solo baja lo que falta)
        t = t0 - datetime.timedelta(minutes=30 * k)
        clave = t.strftime('%Y%m%d%H%M')
        if clave in cache.get('_leidos', []):
            continue
        try:
            with urllib.request.urlopen(urllib.request.Request(t.strftime(CMORPH), headers={'User-Agent': 'TableroCiudadano/1.0'}), timeout=20) as r:
                f = h5py.File(io.BytesIO(r.read()), 'r')
        except Exception:
            continue
        var = f['cmorph']
        esc = float(var.attrs.get('scale_factor', [1.0])[0]) if 'scale_factor' in var.attrs else 1.0
        off = float(var.attrs.get('add_offset', [0.0])[0]) if 'add_offset' in var.attrs else 0.0
        lat, lon, cm = f['lat'][:], f['lon'][:], var[0]
        for loc, (la, lo) in PUNTOS.items():
            i = int(round((la - lat[0]) / (lat[1] - lat[0])))
            j = int(round(((lo + 360) % 360 - lon[0]) / (lon[1] - lon[0])))
            raw = int(cm[i, j])
            if raw < 0:
                continue   # sin dato (-999)
            v = raw * esc + off   # el archivo guarda enteros: hay que aplicar el factor de escala (0,01) para obtener mm/h
            if not (0 <= v <= 120):
                continue   # valor físicamente imposible: se descarta
            hl = (t.astimezone(AR) + datetime.timedelta(minutes=30)).replace(minute=0)   # la media hora termina dentro de la hora HH
            hk = (hl if (t.astimezone(AR) + datetime.timedelta(minutes=30)).minute == 0 else hl + datetime.timedelta(hours=1)).strftime('%Y-%m-%dT%H')
            cache.setdefault(loc.strip(), {}).setdefault(hk, {})[clave] = round(v * 0.5, 2)
        cache.setdefault('_leidos', []).append(clave)
    cache['_leidos'] = cache.get('_leidos', [])[-200:]
    limite = (datetime.datetime.now(AR) - datetime.timedelta(hours=30)).strftime('%Y-%m-%dT%H')
    for loc in [k for k in cache if not k.startswith('_')]:
        for hk in list(cache[loc]):
            if hk < limite:
                del cache[loc][hk]
    usadas = []
    for e in L['estaciones']:
        if e.get('estimado_satelital') and e.get('sat_version') != SAT_VERSION:
            e['valores'] = [None] * len(horas); e['total'] = None; e.pop('estimado_satelital', None); e.pop('fuente_respaldo', None)
        if e.get('aproximado') and e.get('sat_version') != SAT_VERSION:
            e['valores'] = [None] * len(horas); e['total'] = None; e.pop('aproximado', None); e.pop('fuente_respaldo', None)
    for e in L['estaciones']:
        loc = e.get('localidad')
        c = cache.get(loc)
        if not c:
            continue
        vals = e.get('valores') or [None] * len(horas)
        if any(v is not None for v in vals[-7:-1]) and not e.get('estimado_satelital'):
            continue   # la estación mide: no se usa la estimación
        nuevo = list(vals)
        for i, h in enumerate(horas):
            k = h.strftime('%Y-%m-%dT%H')
            if nuevo[i] is None and k in c and len(c[k]) == 2:
                nuevo[i] = round(sum(c[k].values()), 1)
        if nuevo != vals:
            e['valores'] = nuevo
            comp = [v for v in nuevo[:24] if v is not None]
            e['total'] = round(sum(comp), 1) if comp else None
            idx = [i for i, v in enumerate(nuevo) if v is not None]
            e['ultimo'] = ('%s mm a las %02d h (estimación satelital)' % (num(nuevo[idx[-1]]), horas[idx[-1]].hour)) if idx else e.get('ultimo')
            e['estimado_satelital'] = True
            e['sat_version'] = SAT_VERSION
            e['fuente_respaldo'] = 'Estimación satelital de la NOAA (CMORPH2), no es una medición'
            usadas.append(loc)
    try:
        json.dump(cache, open(cache_p, 'w', encoding='utf-8'), ensure_ascii=False)
    except Exception:
        pass
    print('Lluvia, plan C (satélite NOAA):', ', '.join(sorted(set(usadas))) or 'sin datos nuevos', file=sys.stderr)
    return usadas



PRIORITARIAS_SIN_ESTACION = ['Paso de la Patria', 'San Luis del Palmar']   # las más afectadas por la crecida (28/12/2026)
LIMITE_KM = {'Gobernador Virasoro': 40, 'San Roque': 40, 'Paso de la Patria': 35, 'San Luis del Palmar': 35}   # ciudades importantes sin estación: radio ampliado, siempre marcado con ≈


def cercana_respaldo(L, horas):
    """Plan D de la lluvia: si una localidad no tiene ningún dato (ni estación, ni INTA, ni satélite), toma el de la
    localidad con dato más cercana, hasta 25 km, y lo marca como APROXIMADO (≈), indicando de dónde sale y a qué distancia."""
    import math
    try:
        C = dict(json.load(open(os.path.join(DATA, 'coordenadas_lugares.json'), encoding='utf-8')).get('localidades') or {})
    except Exception:
        C = {}
    for k, v in PUNTOS.items():
        C.setdefault(k.strip(), list(v))
    def km(a, b):
        return 6371 * 2 * math.asin(math.sqrt(math.sin(math.radians(b[0] - a[0]) / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2))
    def reciente(e):
        v = e.get('valores') or []
        return any(x is not None for x in v[-8:])
    for e in L['estaciones']:   # se recalcula siempre desde cero
        if e.get('aproximado'):
            e['valores'] = [None] * len(horas); e['total'] = None; e['ultimo'] = 'sin datos'
            for k in ('aproximado', 'fuente_respaldo', 'sat_version', 'siga_cercana'): e.pop(k, None)
    fuentes = [e for e in L['estaciones'] if reciente(e) and not e.get('aproximado') and not e.get('estimado_satelital') and not e.get('fuente_respaldo') and C.get(e.get('localidad'))]   # paso 4: solo estaciones del SNIH (la fuente más confiable)
    usadas = []
    for e in L['estaciones']:
        loc = e.get('localidad')
        if (reciente(e) and not e.get('aproximado')) or e.get('smn') and e.get('total') is not None and not e.get('aproximado'):
            continue
        if loc not in C or any(f.get('localidad') == loc for f in fuentes):
            continue
        cand = sorted(((km(C[loc], C[f['localidad']]), f) for f in fuentes), key=lambda x: (x[0], bool(x[1].get('estimado_satelital'))))
        if not cand or cand[0][0] > LIMITE_KM.get(loc, 25):
            continue
        d, f = cand[0]
        e['valores'] = list(f.get('valores') or [None] * len(horas))
        comp = [x for x in e['valores'][:24] if x is not None]
        e['total'] = round(sum(comp), 1) if comp else None
        idx = [i for i, x in enumerate(e['valores']) if x is not None]
        e['aproximado'] = {'de': f.get('localidad'), 'km': round(d)}
        e['sat_version'] = SAT_VERSION
        e['ultimo'] = ('≈ %s mm a las %02d h (aproximado, según %s, a %d km)' % (num(e['valores'][idx[-1]]), horas[idx[-1]].hour, f.get('localidad'), round(d))) if idx else e.get('ultimo')
        e['fuente_respaldo'] = 'Dato aproximado: lluvia de %s, la localidad con dato más cercana (%d km)' % (f.get('localidad'), round(d))
        usadas.append(loc)
    print('Lluvia, plan D (localidad más cercana):', ', '.join(usadas) or 'no hizo falta', file=sys.stderr)
    return usadas



def acumular_synop(partes, ahora, horas=24):
    """Suma la lluvia de los partes SYNOP de las últimas `horas` sin repetir ni superponer períodos:
    cada parte cubre las horas previas a su hora; se recorre del más reciente al más viejo y solo se suma
    un parte si termina antes o justo donde empieza lo ya cubierto. Devuelve (mm, horas cubiertas, hora del último parte)."""
    vistos = {}
    for x in partes or []:
        vistos[(x.get('hora'), x.get('periodo_h'))] = x
    ps = sorted(vistos.values(), key=lambda x: (x.get('hora') or '', x.get('periodo_h') or 0), reverse=True)
    cubierto, mm, hs, fin = None, 0.0, 0, None
    for x in ps:
        try:
            t = datetime.datetime.fromisoformat(x['hora']).replace(tzinfo=AR)
            ph = int(x.get('periodo_h') or 0)
        except Exception:
            continue
        if ph <= 0 or (ahora - t).total_seconds() > (horas + 6) * 3600:
            continue
        if cubierto is not None and t > cubierto:
            continue   # se superpone con un parte ya sumado
        if hs + ph > horas:
            break
        mm += float(x.get('mm') or 0); hs += ph; cubierto = t - datetime.timedelta(hours=ph); fin = fin or t
        if hs >= horas:
            break
    return round(mm, 1), hs, fin


def smn_respaldo(L):
    """Localidades sin estación del SNIH/INTA que publique, pero con estación oficial del SMN (partes SYNOP cada 6 o 24 h):
    se informa la lluvia oficial de las últimas 24 horas según esos partes (no hay dato hora por hora)."""
    try:
        S = json.load(open(os.path.join(DATA, 'lluvia_synop.json'), encoding='utf-8')).get('estaciones') or {}
    except Exception:
        return []
    ahora = datetime.datetime.now(AR)
    usadas = []
    for cod, st in S.items():
        loc = st.get('localidad')
        mm, hs, hasta = acumular_synop(st.get('partes'), ahora)
        if not hs:
            continue
        for e in L['estaciones']:
            if e.get('localidad') != loc:
                continue
            e['smn'] = {'mm': round(mm, 1), 'horas': hs, 'hasta': hasta.strftime('%d/%m %H h'), 'estacion': st.get('estacion')}
            if not any(v is not None for v in (e.get('valores') or [])[-8:]) or e.get('aproximado'):
                e['total'] = round(mm, 1)
                e['ultimo'] = '%s mm en %d h hasta las %s (parte oficial del SMN, %s)' % (num(round(mm, 1)), hs, hasta.strftime('%H h del %d/%m'), st.get('estacion'))
                e['fuente_respaldo'] = 'Servicio Meteorológico Nacional, parte oficial de %s' % st.get('estacion')
                e.pop('aproximado', None)
                usadas.append(loc)
    print('Lluvia, plan C (partes oficiales del SMN):', ', '.join(sorted(set(usadas))) or 'no hizo falta', file=sys.stderr)
    return usadas


SYNOP_COORD = {'87166': (-27.45, -58.76), '87155': (-27.45, -59.05), '87173': (-27.56, -56.70), '87178': (-27.39, -55.97),
               '87270': (-29.21, -59.70), '87289': (-29.69, -57.15), '87393': (-30.27, -57.65)}


def smn_cercana(L):
    """Paso 6: localidades todavía sin dato toman, como aproximado (≈), la lluvia de 24 h del parte oficial del SMN
    de la estación más cercana, dentro del mismo radio (25 km, o 40 km en las ciudades con radio ampliado)."""
    import math
    try:
        S = json.load(open(os.path.join(DATA, 'lluvia_synop.json'), encoding='utf-8')).get('estaciones') or {}
        C = dict(json.load(open(os.path.join(DATA, 'coordenadas_lugares.json'), encoding='utf-8')).get('localidades') or {})
    except Exception:
        return []
    for k, v in PUNTOS.items():
        C.setdefault(k.strip(), list(v))
    tmp = {'estaciones': [{'localidad': '__' + cod} for cod in S]}
    S2 = {cod: dict(st, localidad='__' + cod) for cod, st in S.items()}
    json_tmp = os.path.join(DATA, 'fuentes', '_synop_tmp.json')
    usadas = []
    tot = {}
    ahora = datetime.datetime.now(AR)
    for cod, st in S.items():
        mm, hs, _fin = acumular_synop(st.get('partes'), ahora)
        if hs and cod in SYNOP_COORD:
            tot[cod] = (round(mm, 1), hs, st.get('estacion'))
    for e in L['estaciones']:
        if any(v is not None for v in (e.get('valores') or [])[-8:]) or e.get('total') is not None:
            continue
        p0 = C.get(e.get('localidad'))
        if not p0:
            continue
        best = None
        for cod, (mm, hs, nom) in tot.items():
            la, lo = SYNOP_COORD[cod]
            d = 6371 * 2 * math.asin(math.sqrt(math.sin(math.radians(la - p0[0]) / 2) ** 2 + math.cos(math.radians(p0[0])) * math.cos(math.radians(la)) * math.sin(math.radians(lo - p0[1]) / 2) ** 2))
            if d <= LIMITE_KM.get(e.get('localidad'), 25) and (best is None or d < best[0]):
                best = (d, mm, hs, nom)
        if best:
            d, mm, hs, nom = best
            e['total'] = mm
            e['aproximado'] = {'de': 'SMN ' + str(nom), 'km': round(d)}
            e['ultimo'] = '≈ %s mm en %d h (aproximado, según el parte oficial del SMN de %s, a %d km)' % (num(mm), hs, nom, round(d))
            e['fuente_respaldo'] = 'Dato aproximado: parte oficial del SMN de %s (%d km)' % (nom, round(d))
            usadas.append(e.get('localidad'))
    print('Lluvia, paso 6 (SMN cercano):', ', '.join(usadas) or 'no hizo falta', file=sys.stderr)
    return usadas


RANGOS_SAT = [(5, 'entre 0 y 5'), (20, 'entre 5 y 20'), (50, 'entre 20 y 50'), (100, 'entre 50 y 100'), (10 ** 9, 'más de 100')]


VALID_P = os.path.join(DATA, 'fuentes', 'satelite_validacion.json')

def _coords():
    try:
        C = dict(json.load(open(os.path.join(DATA, 'coordenadas_lugares.json'), encoding='utf-8')).get('localidades') or {})
    except Exception:
        C = {}
    for k, v in PUNTOS.items():
        C.setdefault(k.strip(), list(v))
    return C

def ampliar_puntos(L):
    """Suma al satélite las localidades CON estación, para poder comparar lo que estima con lo que se mide."""
    C = _coords()
    for e in L['estaciones']:
        loc = e.get('localidad')
        if loc and loc not in PUNTOS and C.get(loc):
            PUNTOS[loc] = tuple(C[loc])

def _medida(e):
    f = str(e.get('fuente_respaldo') or '')
    return (e.get('total') is not None and not e.get('aproximado') and not e.get('estimado_satelital')
            and (not f or 'INTA' in f or 'Meteorol' in f))

def validacion():
    try:
        return json.load(open(VALID_P, encoding='utf-8'))
    except Exception:
        return {}

def validar_satelite(L):
    """Compara cada día la lluvia de 24 h estimada por el satélite con la MEDIDA por las estaciones oficiales, y también
    con la aproximación por proximidad (la estación medida más cercana). Con al menos 6 días-localidad con lluvia
    (5 mm o más) en las últimas dos semanas, el satélite pasa a ser fuente confiable si su error mediano es de 30 % o
    menos; y se usa antes que la proximidad si además erra menos que ella."""
    import math, statistics
    try:
        cache = json.load(open(os.path.join(DATA, 'fuentes', 'satelite_lluvia.json'), encoding='utf-8'))
    except Exception:
        return {}
    C = _coords()
    km = lambda a, b: 6371 * 2 * math.asin(math.sqrt(math.sin(math.radians(b[0] - a[0]) / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2))
    ahora = datetime.datetime.now(AR)
    corte = (ahora - datetime.timedelta(hours=24)).strftime('%Y-%m-%dT%H')
    def sat24(loc):
        c = cache.get(loc) or {}
        med = [mm for hk, d in c.items() if hk > corte for mm in d.values()]
        return round(sum(med), 1) if len(med) >= 36 else None
    med = {}   # si una localidad tiene varias estaciones, vale la de mayor total (una estación trabada en cero no la tapa)
    for e in L['estaciones']:
        if _medida(e) and not e.get('sospechosa') and not e.get('referencia') and C.get(e.get('localidad')):
            med[e['localidad']] = max(med.get(e['localidad'], 0), e['total'])
    V = validacion()
    dia = ahora.strftime('%Y-%m-%d')
    hoy = {}
    for loc, est in med.items():
        sat = sat24(loc)
        if sat is None:
            continue
        cand = sorted((km(C[loc], C[o]), o) for o in med if o != loc and km(C[loc], C[o]) <= 40)
        prox = [med[cand[0][1]], cand[0][1], round(cand[0][0])] if cand else None
        hoy[loc] = {'medido': est, 'satelite': sat, 'proximidad': prox}
    if hoy:
        V.setdefault('dias', {})[dia] = hoy
    V['dias'] = {k: v for k, v in sorted(V.get('dias', {}).items())[-30:]}
    desde = (ahora - datetime.timedelta(days=14)).strftime('%Y-%m-%d')
    es, ep, seco, nseco = [], [], 0, 0
    for d, locs in V['dias'].items():
        if d < desde:
            continue
        for loc, r in locs.items():
            m, s_ = r['medido'], r['satelite']
            if max(m, s_) >= 5:
                es.append(abs(s_ - m) / max(m, 5))
            elif m < 1:
                nseco += 1; seco += 1 if s_ < 2 else 0
            p = (r.get('proximidad') or [None])[0]
            if p is not None and max(m, p) >= 5:
                ep.append(abs(p - m) / max(m, 5))
    ms = round(statistics.median(es), 2) if es else None
    mp = round(statistics.median(ep), 2) if ep else None
    conf = len(es) >= 6 and ms is not None and ms <= 0.30
    V['resumen'] = {'pares_con_lluvia': len(es), 'error_satelite_mediana': ms, 'error_proximidad_mediana': mp,
                    'aciertos_en_seco': '%d de %d' % (seco, nseco), 'confiable': conf,
                    'antes_que_proximidad': bool(conf and (mp is None or ms <= mp)),
                    'criterio': 'confiable con 6 o más casos con lluvia en 14 días y error mediano de 30 % o menos',
                    'actualizado': ahora.strftime('%d/%m/%Y, %H:%M h')}
    try:
        json.dump(V, open(VALID_P, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except Exception:
        pass
    print('Satélite NOAA, validación contra estaciones:', json.dumps(V['resumen'], ensure_ascii=False), file=sys.stderr)
    return V['resumen']

def satelite_rango(L, horas):
    """Paso 7 (provisorio): localidades que siguen sin ningún dato reciben la estimación satelital de la NOAA (CMORPH2)
    de las últimas 24 horas, expresada SOLO como rango (0 a 5, 5 a 20, 20 a 50, 50 a 100, más de 100 mm), porque el
    satélite puede errar mucho en tormentas localizadas. No llena el dato hora por hora, no dispara avisos ni entra al
    registro de aciertos. Se exige al menos 18 de las 24 horas cubiertas por el satélite."""
    import copy
    try:
        satelite_respaldo(copy.deepcopy(L), horas)   # solo para actualizar la memoria de archivos satelitales
        cache = json.load(open(os.path.join(DATA, 'fuentes', 'satelite_lluvia.json'), encoding='utf-8'))
    except Exception as ex:
        print('Satélite (rango):', ex, file=sys.stderr)
        return []
    corte = (datetime.datetime.now(AR) - datetime.timedelta(hours=24)).strftime('%Y-%m-%dT%H')
    usadas = []
    for e in L['estaciones']:
        e.pop('sat_rango', None)
        if any(v is not None for v in (e.get('valores') or [])[-8:]) or e.get('total') is not None:
            continue
        c = cache.get(e.get('localidad')) or {}
        medias = [mm for hk, d in c.items() if hk > corte for mm in d.values()]
        if len(medias) < 36:
            continue
        mm = sum(medias)
        if (validacion().get('resumen') or {}).get('confiable'):
            e['sat_rango'] = {'mm': round(mm, 1), 'rango': num(round(mm, 1)), 'horas': len(medias) // 2, 'validado': True}
            e['total'] = round(mm, 1)
            e['estimado_satelital'] = True
            e['fuente_respaldo'] = 'Estimación satelital de la NOAA (CMORPH2), validada contra las estaciones oficiales; no es una medición'
            e['ultimo'] = '≈ %s mm en 24 h (satélite NOAA, validado)' % num(round(mm, 1))
            usadas.append(e.get('localidad'))
            continue
        rg = next(t for lim, t in RANGOS_SAT if mm < lim)
        e['sat_rango'] = {'mm': round(mm, 1), 'rango': rg, 'horas': len(medias) // 2}
        e['ultimo'] = 'estimación satelital: %s mm en 24 h (NOAA, no es medición)' % rg
        usadas.append(e.get('localidad'))
    print('Lluvia, paso 7 (satélite, en rangos):', ', '.join(usadas) or 'sin datos del satélite', file=sys.stderr)
    return usadas

def factor_nasa():
    """Factor de corrección del satélite NASA (IMERG): suma de lo medido sobre suma de lo estimado, en los casos en que
    estación y satélite superan 10 mm. Con menos de 5 casos se usa 1,15 (lo observado el 25 y 26/12/2026). Acotado entre 0,7 y 1,6."""
    try:
        D = json.load(open(os.path.join(DATA, 'fuentes', 'imerg_validacion.json'), encoding='utf-8')).get('dias') or {}
        P = [(v['medido'], v['nasa']) for d in D.values() for v in d.values()
             if v.get('medido') is not None and v.get('nasa') is not None and v['medido'] >= 10 and v['nasa'] >= 10]
        if len(P) >= 5:
            return round(max(0.7, min(1.6, sum(m for m, n in P) / sum(n for m, n in P))), 2), len(P)
    except Exception:
        pass
    return 1.15, 0

def nasa_factor(L):
    """Paso 8: localidades sin ninguna medición (ni propia, ni del SMN, ni cercana) reciben la lluvia de las últimas 24 horas
    disponibles del satélite NASA IMERG (publicado con unas 14 horas de demora), multiplicada por el factor de corrección.
    Se informa como estimación aproximada, con su período; no llena el dato hora por hora ni dispara avisos."""
    try:
        I = json.load(open(os.path.join(DATA, 'fuentes', 'imerg_lluvia.json'), encoding='utf-8'))
    except Exception:
        return []
    k, n = factor_nasa()
    try:
        IE = {x: y for x, y in json.load(open(os.path.join(DATA, 'fuentes', 'imerg_temprana.json'), encoding='utf-8')).items() if not x.startswith('_')}
    except Exception:
        IE = {}
    # si el satélite NASA ya erra menos que la estación cercana (con 6 o más casos con lluvia), donde solo hay una
    # referencia cercana se muestran las dos estimaciones; la cercana sigue primero, el satélite se suma como segunda
    mejor = False
    try:
        VN = json.load(open(os.path.join(DATA, 'fuentes', 'imerg_validacion.json'), encoding='utf-8')).get('nasa') or {}
        ep = (validacion().get('resumen') or {}).get('error_proximidad_mediana')
        mejor = (VN.get('casos_con_lluvia') or 0) >= 6 and ep is not None and VN.get('error_mediano_pct') is not None and VN['error_mediano_pct'] <= ep * 100
    except Exception:
        pass
    usadas = []
    for e in L['estaciones']:
        e.pop('sat_nasa', None)
        ref = e.get('aproximado') or str(e.get('ultimo', '')).startswith(('≈', 'Sin estación'))
        if e.get('total') is not None and not (mejor and ref):
            continue
        if e.get('total') is None and any(v is not None for v in (e.get('valores') or [])[-8:]):
            continue
        c = dict(I.get(e.get('localidad')) or {})
        rap = 0
        if e.get('localidad') in IE:   # localidades prioritarias: se suman las horas de la corrida rápida (unas 4 h de demora)
            ult = max(c) if c else ''
            for h, x in IE[e['localidad']].items():
                if h > ult:
                    c[h] = x; rap += 1
        if not c:
            continue
        hs = sorted(c)
        fin = datetime.datetime.strptime(hs[-1], '%Y-%m-%dT%H')
        ini = (fin - datetime.timedelta(hours=23)).strftime('%Y-%m-%dT%H')
        v = [c[h] for h in hs if h >= ini]
        if len(v) < 20:
            continue
        mm = round(sum(v) * k, 1)
        txt = '%s mm' % num(mm) if mm >= 0.5 else 'sin lluvia'
        e['sat_nasa'] = {'mm': mm, 'mm_sin_corregir': round(sum(v), 1), 'factor': k, 'casos_factor': n,
                         'desde': (fin - datetime.timedelta(hours=23)).strftime('%d/%m %H h'), 'hasta': fin.strftime('%d/%m %H h')}
        st = '≈ %s en 24 h hasta las %02d h del %s (satélite NASA corregido ×%s%s, estimación, no es medición)' % (
            txt, fin.hour, fin.strftime('%d/%m'), num(k), ', las últimas %d h con la corrida rápida' % rap if rap else '')
        if e.get('total') is not None:   # hay referencia cercana: se suman las dos estimaciones
            e['sat_nasa']['segunda'] = True
            e['ultimo'] = '%s. Segunda estimación, satélite NASA: %s' % (str(e.get('ultimo', '')).rstrip('. '), st)
        else:
            e['ultimo'] = st
        usadas.append(e.get('localidad'))
    print('Lluvia, paso 8 (satélite NASA ×%s%s):' % (k, ', también como segunda estimación' if mejor else ''), ', '.join(usadas) or 'sin datos', file=sys.stderr)
    return usadas

def ajuste_local(L):
    """Paso 9 (28/12/2026): en las localidades sin estación propia, el satélite NOAA (CMORPH, unas 2 h de demora) se corrige
    con la estación vecina del mismo día: factor = lo medido en la estación / lo que el satélite estimó sobre esa estación
    (si la estación o el satélite sobre ella marcan 2 mm o más y está a 35 km o menos; acotado entre 0,2 y 6). Es el método de los productos que
    combinan satélite y estaciones (CHIRPS, MSWEP). Se informa como estimación con rango (NOAA ajustado y NASA corregido),
    nunca reemplaza la medición, y se guarda en data/registro/lluvia_ajustada.csv para verificarlo."""
    try:
        C = json.load(open(os.path.join(DATA, 'fuentes', 'satelite_lluvia.json'), encoding='utf-8'))
    except Exception:
        return []
    def sat24(loc):
        hs = sorted(h for h in (C.get(loc) or {}) if not h.startswith('_'))
        if len(hs) < 12:   # localidades recién sumadas: alcanza con 12 horas
            return None, None
        return round(sum(sum(x or 0 for x in C[loc][h].values()) for h in hs[-24:]), 1), hs[-1]
    med = {}
    for e in L['estaciones']:
        if e.get('codigo') is not None and e.get('total') is not None and not e.get('aproximado'):
            n = re.sub(r'\s*\(.*$', '', str(e['localidad']))
            med.setdefault(n, []).append(e['total'])
    hechos, filas = [], []
    hoy = datetime.datetime.now(AR)
    for e in L['estaciones']:
        e.pop('sat_ajustado', None)
        r = e.get('referencia') or {}
        loc = re.sub(r'\s*\(.*$', '', str(e.get('localidad')))
        if not r or loc in med:
            continue
        ref = re.sub(r'\s*\(.*$', '', str(r.get('estacion') or ''))
        refloc = next((k for k in med if k == ref or k.startswith(ref) or ref.startswith(k)), None)
        if not refloc or (r.get('km') or 99) > 35:
            continue
        mr = sum(med[refloc]) / len(med[refloc])
        sl, hl = sat24(loc)
        sr, _ = sat24(refloc)
        if sl is None or sr is None or sr < 0.5 or (mr < 2 and sr < 2):   # sin lluvia relevante ni medida ni vista: no hay nada que corregir
            continue
        f = max(0.2, min(6.0, mr / sr))
        mm = round(sl * f, 1)
        vals = [mm] + ([e['sat_nasa']['mm']] if e.get('sat_nasa') else [])
        e['sat_ajustado'] = {'mm': mm, 'rango': [min(vals), max(vals)], 'noaa_mm': sl, 'factor_dia': round(f, 2), 'estacion': refloc,
                             'estacion_medido': round(mr, 1), 'estacion_satelite': sr}
        e['ultimo'] = '%s. Estimación ajustada: ≈ %s mm (satélite NOAA %s mm, corregido ×%s con lo que midió hoy %s: %s mm donde el satélite vio %s; %s), no es medición' % (
            str(e.get('ultimo', '')).rstrip('. '), num(mm), num(sl), num(round(f, 2)), refloc, num(round(mr, 1)), num(sr),
            'rango %s a %s mm con el satélite NASA' % (num(min(vals)), num(max(vals))) if len(vals) > 1 else 'sin dato NASA para el mismo período')
        hechos.append(loc)
        filas.append([hoy.strftime('%Y-%m-%d'), hoy.strftime('%H:%M'), loc, sl, refloc, r.get('km'), round(mr, 1), sr, round(f, 2), mm,
                      e['sat_nasa']['mm'] if e.get('sat_nasa') else ''])
    if filas:   # una fila por localidad y día (la última corrida del día reemplaza a las anteriores del mismo día)
        import csv
        reg = os.path.join(DATA, 'registro', 'lluvia_ajustada.csv')
        cab = ['fecha', 'hora', 'localidad', 'noaa_mm', 'estacion_vecina', 'km', 'estacion_medido_mm', 'estacion_satelite_mm', 'factor_dia', 'mm_ajustado', 'nasa_corregido_mm']
        prev = list(csv.reader(open(reg, encoding='utf-8')))[1:] if os.path.exists(reg) else []
        claves = {(f[0], f[2]) for f in filas}
        prev = [x for x in prev if (x[0], x[2]) not in claves]
        with open(reg, 'w', newline='', encoding='utf-8') as fh:
            w = csv.writer(fh); w.writerow(cab); w.writerows(prev + filas)
    print('Lluvia, paso 9 (satélite ajustado con la estación vecina):', ', '.join(hechos) or 'sin casos', file=sys.stderr)
    return hechos

def main():
    solo = '--solo-condicion' in sys.argv
    ahora = datetime.datetime.now(AR)
    ts = ahora.strftime('%d/%m/%Y, %H:%M h')
    ult = ahora.replace(minute=0, second=0, microsecond=0)
    horas = [ult - datetime.timedelta(hours=23 - i) for i in range(24)] + [ult + datetime.timedelta(hours=1)]
    L = json.load(open(os.path.join(DATA, 'lluvia.json'), encoding='utf-8'))
    ampliar_puntos(L)   # el satélite también lee las localidades con estación, para validarse contra ellas
    d1 = (ahora - datetime.timedelta(days=1)).strftime('%Y-%m-%d')
    d2 = (ahora + datetime.timedelta(days=1)).strftime('%Y-%m-%d')
    series, fallas = {}, []
    for e in L['estaciones']:
        if e.get('codigo') is None:   # filas sin estación propia (localidades prioritarias): no se consultan
            continue
        try:
            series[e['codigo']] = consulta(e['codigo'], d1, d2)
        except Exception as ex:
            fallas.append('%s: %s' % (e['codigo'], ex))
    if not series:
        if not solo:
            L['consultado'] = ts
            L['consulta_resultado'] = 'SNIH sin respuesta'
            guardar('lluvia.json', L)
        print(json.dumps({'resultado': 'SNIH sin respuesta', 'error': fallas[:2]}, ensure_ascii=False))
        sys.exit(2)
    lluvia3 = []
    for e in L['estaciones']:
        m = series.get(e.get('codigo'))
        if m is None:
            continue
        s3 = sum(v for h, v in m.items() if ult - datetime.timedelta(hours=2) <= h <= ult + datetime.timedelta(hours=1))
        if s3 >= 0.5:
            lluvia3.append({'localidad': e['localidad'], 'estacion': e['estacion'], 'mm_3h': round(s3, 2)})
    if solo:
        print(json.dumps({'resultado': 'consulta ok', 'lluvia_en_curso': bool(lluvia3), 'estaciones': lluvia3}, ensure_ascii=False))
        return
    # Punto 2: lluvia de la provincia
    def lab(i, h):
        s = ('%s %02d h' % (h.strftime('%d/%m'), h.hour)) if (i == 0 or h.hour == 0) else '%02d h' % h.hour
        return s + (' (en curso)' if i == 24 else '')
    viejo = json.dumps(L['estaciones'], sort_keys=True)
    L['columnas'] = [lab(i, h) for i, h in enumerate(horas)]
    for e in L['estaciones']:
        m = series.get(e.get('codigo'))
        if m is None:
            continue  # sin respuesta para esa estación: se conservan sus datos anteriores
        vals = [(round(m[h], 2) if h in m else None) for h in horas]
        e['valores'] = vals
        comp = [v for v in vals[:24] if v is not None]
        e['total'] = round(sum(comp), 2) if comp else None
        idx = [i for i, v in enumerate(vals) if v is not None]
        e['ultimo'] = ('%s mm a las %02d h' % (num(vals[idx[-1]]), horas[idx[-1]].hour)) if idx else 'sin datos en las últimas 24 horas'
    siga_respaldo(L, horas)
    # satelite_respaldo(L, horas)   # DESACTIVADO 20/12/2026: la estimación satelital subestima mucho la lluvia real (ej. Caá Catí 18/12: 4 mm satélite frente a 65 mm medidos). Solo estaciones oficiales.
    for e in L['estaciones']:
        if e.get('estimado_satelital'):
            e['valores'] = [None] * len(horas); e['total'] = None; e['ultimo'] = 'sin datos'
            for k in ('estimado_satelital', 'fuente_respaldo', 'sat_version'): e.pop(k, None)
    # Orden de fuentes por localidad: 1) SNIH propio, 2) INTA propio, 3) SMN propio,
    # 4) SNIH más cercano, 5) INTA más cercano, 6) SMN más cercano (los tres últimos como aproximado ≈, hasta 25 km;
    # 40 km en Virasoro y San Roque), 7) satélite NASA corregido por el factor (última opción), 8) sin datos.
    # Localidades prioritarias de la crecida sin estación propia: se agregan como fila para que reciban, en orden,
    # la estación cercana (marcada ≈ con su distancia) y, si no hay, el satélite NASA corregido.
    for loc in PRIORITARIAS_SIN_ESTACION:
        if not any((e.get('localidad') or '').startswith(loc) for e in L['estaciones']):
            L['estaciones'].append({'localidad': loc, 'estacion': 'Sin estación propia', 'valores': [None] * len(horas),
                                    'total': None, 'ultimo': 'sin datos', 'prioritaria': True})
    smn_respaldo(L)
    # el satélite nunca va antes que una estación cercana: siempre es la última opción (decisión del 27/12/2026)
    cercana_respaldo(L, horas)
    siga_respaldo(L, horas, cercanas=True)
    smn_cercana(L)
    satelite_rango(L, horas)
    nasa_factor(L)   # paso 8: donde no hay ninguna medición, satélite NASA con factor de corrección
    try:
        ajuste_local(L)   # paso 9: satélite NOAA corregido con la estación vecina del mismo día
    except Exception as ex:
        print('Lluvia, paso 9: error', ex, file=sys.stderr)
    validar_satelite(L)   # paso 7 provisorio; cuando se sume el satélite de la NASA, este pasa a ser el paso 8
    # en cada localidad: (1) la estación que mide de verdad va primero, y entre dos que miden, la que más registró;
    # (2) una estación que marca 0 en todas las horas mientras otra de la misma localidad midió 10 mm o más queda como posible falla;
    # (3) la cercanía no se presenta como la lluvia de la localidad, sino como referencia de otra estación con su distancia
    def _medida_real(e):
        return e.get('total') is not None and not e.get('aproximado') and not e.get('estimado_satelital') and not str(e.get('ultimo', '')).startswith(('≈', 'estimación', 'Sin estación'))
    grupos = {}
    for e in L['estaciones']:
        e.pop('secundaria', None)
        if _medida_real(e):
            grupos.setdefault(e.get('localidad'), []).append(e)
    for loc, es in grupos.items():
        mx = max(float(x.get('total') or 0) for x in es)
        for x in es:
            vs = [v for v in (x.get('valores') or []) if v is not None]
            if len(es) > 1 and mx >= 10 and float(x.get('total') or 0) == 0 and vs and all(float(v) == 0 for v in vs):
                x['sospechosa'] = True
                if 'posible falla' not in str(x.get('ultimo', '')):
                    x['ultimo'] = str(x.get('ultimo', '')) + ' (marca 0 mientras otra estación de la localidad midió %s mm: posible falla)' % ('%g' % mx).replace('.', ',')
        es.sort(key=lambda x: (0 if not x.get('sospechosa') else 1, -float(x.get('total') or 0)))
        for x in es[1:]:
            x['secundaria'] = True
    reales = set(grupos)
    alerta_tormenta = False
    try:
        pr = json.load(open(os.path.join(DATA, 'pron.json'), encoding='utf-8'))
        ahora_ = datetime.datetime.now(AR)
        alerta_tormenta = any('torment' in str(a.get('fenomeno', '')).lower() and datetime.datetime.fromisoformat(a.get('hasta_iso')) > ahora_ for a in (pr.get('smn') or []) if a.get('hasta_iso'))
    except Exception:
        pass
    for e in L['estaciones']:
        if e.get('localidad') in reales and not _medida_real(e):
            e['secundaria'] = True
        if e.get('aproximado'):
            m = re.match(r'≈\s*(.+?) \(aproximado, según (.+?), a (\d+) km\)', str(e.get('ultimo', '')))
            if m:
                tt = ('%g' % float(e['total'])).replace('.', ',') + ' mm en 24 h; ' if e.get('total') is not None else ''
                e['ultimo'] = 'Sin estación propia. En %s, a %s km: %s%s (referencia, no es medición en la localidad)%s' % (
                    m.group(2), m.group(3), tt, m.group(1), '; con tormentas, la lluvia puede ser muy distinta a pocos kilómetros' if alerta_tormenta else '')
                e['referencia'] = {'estacion': m.group(2), 'km': int(m.group(3))}
    # paso intermedio: lluvia informada por medios y municipios (últimas 24 h) para localidades sin medición propia
    try:
        PR = json.load(open(os.path.join(DATA, 'fuentes', 'lluvia_prensa.json'), encoding='utf-8')).get('localidades') or {}
    except Exception:
        PR = {}
    for e in L['estaciones']:
        p = PR.get(e.get('localidad'))
        if not p or e.get('localidad') in reales or e.get('secundaria'):
            continue
        try:
            if (datetime.datetime.now(AR) - datetime.datetime.fromisoformat(p['hora'])).total_seconds() > 26 * 3600:
                continue
        except Exception:
            continue
        r = p.get('rango') or [p['mm'], p['mm']]
        cant = ('%g' % r[0]).replace('.', ',') + (' a ' + ('%g' % r[1]).replace('.', ',') if r[1] != r[0] else '') + ' mm'
        ref = (' ' + e['ultimo']) if e.get('referencia') else ''
        e['prensa'] = {'mm': p['mm'], 'medios': p.get('medios'), 'hora': p['hora'], 'enlace': (p.get('notas') or [{}])[0].get('enlace')}
        if p.get('oficial'):
            e['prensa'].update({'oficial': True, 'hasta': p.get('hasta'), 'serie': p.get('serie')})
            e['ultimo'] = 'Parte oficial: %s hasta las %s h según %s (publicado a las %s h). Dato municipal, no es una medición del tablero.%s' % (
                cant, p.get('hasta'), ' y '.join(p.get('medios') or []), p['hora'][11:16], ref)
            continue
        e['ultimo'] = 'Informado: %s según %s (%s h). No es una medición del tablero.%s' % (cant, ' y '.join(p.get('medios') or ['la prensa']), p['hora'][11:16], ref)
    L['estaciones'].sort(key=lambda e: 1 if e.get('secundaria') else 0)
    nuevos = json.dumps(L['estaciones'], sort_keys=True) != viejo
    h0, h23 = horas[0], horas[23]
    L['nota'] = ('Ventana de 24 horas completas, de %02d h del %s a %02d h del %s (hora de Argentina), más la hora en curso '
                 'como última columna, con los datos recibidos hasta el momento. El total suma solo las 24 horas completas. '
                 'Las horas sin transmisión figuran como null, no como cero.') % (h0.hour, h0.strftime('%d/%m'), h23.hour, h23.strftime('%d/%m'))
    if nuevos:
        L['actualizado'] = ts
    L['consultado'] = ts
    L['consulta_resultado'] = 'datos nuevos' if nuevos else 'sin cambios'
    guardar('lluvia.json', L)
    # Punto 3: lluvia observada en la Capital (indicador compuesto)
    O = json.load(open(os.path.join(DATA, 'obs.json'), encoding='utf-8'))
    dia = ahora.date()
    I, C = series.get(ICAA, {}), series.get(C13805, {})
    ri, rc, reg, cob = {}, {}, {}, {}
    for hh in range(24):
        h = datetime.datetime(dia.year, dia.month, dia.day, hh, tzinfo=AR)
        a, b = I.get(h), C.get(h)
        if a is not None:
            ri[str(hh)] = round(a, 2)
        if b is not None:
            rc[str(hh)] = round(b, 2)
        if a is None and b is None:
            continue
        if a is not None and b is not None:
            reg[str(hh)] = round(max(a, b), 2)
        else:
            reg[str(hh)] = round(a if a is not None else b, 2)
            cob[str(hh)] = 'solo ICAA' if a is not None else 'solo Corrientes 13805'
    uh = max(int(k) for k in reg) if reg else None
    mm = reg[str(uh)] if uh is not None else None
    est = None if mm is None else ('seca' if mm <= 0 else 'llovizna' if mm < 0.5 else 'debil' if mm <= 2.5 else 'moderada' if mm <= 10 else 'fuerte')
    O.update({'dia': dia.isoformat(), 'registros': reg, 'registros_icaa': ri, 'registros_13805': rc, 'cobertura': cob,
              'indicador': 'compuesto: máximo horario de ICAA y Corrientes 13805', 'ultima_hora': uh, 'mm': mm,
              'estado': est, 'ts': int(ahora.timestamp() * 1000),
              'fuente': 'SNIH, indicador compuesto (máximo horario de ICAA y Corrientes 13805)'})
    guardar('obs.json', O)
    con = [e for e in L['estaciones'] if e.get('total') is not None]
    top = max(con, key=lambda e: e['total']) if con else None
    print(json.dumps({'resultado': L['consulta_resultado'], 'estaciones_ok': len(series), 'estaciones_sin_respuesta': len(fallas),
                      'lluvia_en_curso': bool(lluvia3), 'estaciones_lluvia_3h': lluvia3,
                      'capital_ultima_hora': uh, 'icaa_mm': ri.get(str(uh)) if uh is not None else None,
                      'c13805_mm': rc.get(str(uh)) if uh is not None else None, 'estado': est,
                      'max_24h': {'localidad': top['localidad'], 'estacion': top['estacion'], 'total': top['total']} if top else None},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
