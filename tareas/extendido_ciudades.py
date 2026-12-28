# Pronóstico extendido informativo (7 días) para las ciudades de referencia del Tablero Ciudadano.
# Lo ejecuta la automatización "Pronóstico extendido (2 veces por día)" del repositorio.
# Fuente: modelo Open-Meteo (estimación de modelo, NO es el pronóstico oficial del SMN).
# Corrientes Capital conserva el pronóstico del SMN que cargan las tareas A y B, salvo que esté vencido.
# Solo modifica data/pron.json -> "extendido"."ciudades" (y "actualizado" de "extendido"). No hace commit.
import json, os, datetime, urllib.request, time

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRON = os.path.join(RAIZ, 'data', 'pron.json')
AR = datetime.timezone(datetime.timedelta(hours=-3))
CIUDADES = {
    'Corrientes Capital': (-27.47, -58.83), 'Goya': (-29.14, -59.26), 'Esquina': (-30.01, -59.53),
    'Bella Vista': (-28.51, -59.04), 'Mercedes': (-29.18, -58.08), 'Curuzú Cuatiá': (-29.79, -58.05),
    'Paso de los Libres': (-29.71, -57.09), 'Santo Tomé': (-28.55, -56.04), 'Gobernador Virasoro': (-28.05, -56.03),
    'Ituzaingó': (-27.59, -56.69), 'Monte Caseros': (-30.25, -57.64), 'Saladas': (-28.25, -58.62),
    # localidades más afectadas por la crecida (28/12/2026)
    'Paso de la Patria': (-27.317, -58.567), 'Itatí': (-27.27, -58.24), 'San Luis del Palmar': (-27.508, -58.556)}
WMO = {0: 'Despejado', 1: 'Mayormente despejado', 2: 'Parcialmente nublado', 3: 'Nublado', 45: 'Niebla', 48: 'Niebla',
       51: 'Llovizna débil', 53: 'Llovizna', 55: 'Llovizna intensa', 61: 'Lluvia débil', 63: 'Lluvia', 65: 'Lluvia fuerte',
       80: 'Chaparrones', 81: 'Chaparrones', 82: 'Chaparrones fuertes', 95: 'Tormentas', 96: 'Tormentas fuertes', 99: 'Tormentas fuertes'}  # el código de granizo de los modelos no es confiable: el granizo lo anuncia el SMN

def resumen_dia(code, mm, prob):
    """Descripción del día a partir del código del modelo, corregida con la lluvia y la probabilidad: el código
    de llovizna (51-57) se usa en modelos para cualquier lluvia leve y confundía ("llovizna intensa" con 2 mm)."""
    t = WMO.get(code, 'Variable')
    try:
        mm = float(mm or 0); prob = float(prob or 0)
    except Exception:
        return t
    if code in (51, 53, 55, 56, 57):
        if mm < 1:
            return 'Lloviznas aisladas' if prob >= 30 else 'Nublado'
        return 'Lluvias débiles' if mm < 5 else 'Lluvias'
    return t


def bajar(lat, lon):
    u = ('https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&timezone=America%%2FArgentina%%2FBuenos_Aires'
         '&forecast_days=8&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_gusts_10m_max&hourly=weather_code,precipitation&current=temperature_2m,weather_code') % (lat, lon)
    for i in range(3):
        try:
            j = json.load(urllib.request.urlopen(u, timeout=30))
            d = j['daily']
            d['_horas'] = j.get('hourly') or {}
            c = j.get('current') or {}
            if c.get('temperature_2m') is not None:
                d['_actual'] = {'temp': round(c['temperature_2m']), 'hora': str(c.get('time', ''))[-5:], 'resumen': ('Nublado, con posibles lloviznas' if c.get('weather_code') in (51, 53, 55, 56, 57) else WMO.get(c.get('weather_code'), ''))}
            return d
        except Exception:
            time.sleep(5 * (i + 1))
    return None

def r(x):
    return None if x is None else int(round(x))

def dia_hoy(d):
    # pronóstico de HOY (para el resumen diario del tablero y el aviso diario al celular)
    try:
        i = d['time'].index(hoy)
    except (ValueError, KeyError):
        return None
    g = (d.get('wind_gusts_10m_max') or [None] * len(d['time']))[i]
    cod, mmr = d['weather_code'][i], d['precipitation_sum'][i]
    try:   # lo que resta del día: a la noche no tiene sentido anunciar la tormenta que ya pasó o que no llegó
        Hh = d.get('_horas') or {}; ah = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).strftime('%Y-%m-%dT%H')
        idx = [k for k, t in enumerate(Hh.get('time', [])) if t.startswith(hoy) and t[:13] >= ah]
        if idx and len(idx) < 18:
            cod = max(Hh['weather_code'][k] for k in idx if Hh['weather_code'][k] is not None); mmr = sum((Hh['precipitation'][k] or 0) for k in idx)
    except Exception:
        pass
    return {'fecha': hoy, 'resumen': resumen_dia(cod, mmr, d['precipitation_probability_max'][i]), 'prob': r(d['precipitation_probability_max'][i]),
            'mm': None if d['precipitation_sum'][i] is None else round(d['precipitation_sum'][i], 1),
            'tmin': r(d['temperature_2m_min'][i]), 'tmax': r(d['temperature_2m_max'][i]), 'rafaga': r(g), 'emision': sello}

ahora = datetime.datetime.now(AR)
hoy = ahora.strftime('%Y-%m-%d')
sello = ahora.strftime('%d/%m/%Y, %H:%M h')
p = json.load(open(PRON, encoding='utf-8'))
ext = p.setdefault('extendido', {})
ext.setdefault('aviso', 'Pronóstico extendido informativo. No se usa en los cálculos del simulador.')
cs = ext.setdefault('ciudades', {})
hechas = 0
for c, (lat, lon) in CIUDADES.items():
    prev = cs.get(c) or {}
    oficial = 'Servicio Meteorológico' in str(prev.get('fuente', ''))
    vigente = any(d.get('fecha', '') > hoy for d in prev.get('dias', []))
    if oficial and vigente:
        # se conserva el pronóstico oficial; solo se completan temperaturas faltantes con el modelo
        d = bajar(lat, lon)
        if d:
            h = dia_hoy(d)
            if h:
                prev['hoy'] = h
            if d.get('_actual'):
                prev['actual'] = d['_actual']
            idx = {f: i for i, f in enumerate(d['time'])}
            for x in prev['dias']:
                i = idx.get(x.get('fecha'))
                if i is not None:
                    if x.get('tmax') is None: x['tmax'] = r(d['temperature_2m_max'][i]); x['tmax_fuente'] = 'modelo'
                    if x.get('tmin') is None: x['tmin'] = r(d['temperature_2m_min'][i]); x['tmin_fuente'] = 'modelo'
        continue
    d = bajar(lat, lon)
    if not d:
        continue
    dias = []
    for i, f in enumerate(d['time']):
        if f <= hoy:
            continue
        dias.append({'fecha': f, 'resumen': resumen_dia(d['weather_code'][i], d['precipitation_sum'][i], d['precipitation_probability_max'][i]),
                     'prob': r(d['precipitation_probability_max'][i]), 'mm': None if d['precipitation_sum'][i] is None else round(d['precipitation_sum'][i], 1),
                     'tmin': r(d['temperature_2m_min'][i]), 'tmax': r(d['temperature_2m_max'][i])})
    cs[c] = {'fuente': 'Modelo Open-Meteo (estimación de modelo, no es el pronóstico oficial del SMN)',
             'url': 'https://open-meteo.com', 'emision': sello, 'dias': dias[:7], 'hoy': dia_hoy(d), 'actual': d.get('_actual')}
    hechas += 1
# Todas las demás localidades de la provincia (para el video y la tabla del clima): mismo modelo, pedidas de a 25
try:
    LOC = json.load(open(os.path.join(RAIZ, 'data', 'coordenadas_lugares.json'), encoding='utf-8')).get('localidades') or {}
except Exception:
    LOC = {}
otras = [(k, v) for k, v in sorted(LOC.items()) if k not in CIUDADES and isinstance(v, (list, tuple)) and len(v) >= 2]
lo = ext.setdefault('localidades', {})
for k0 in range(0, len(otras), 25):
    grupo = otras[k0:k0 + 25]
    u = ('https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&timezone=America%%2FArgentina%%2FBuenos_Aires'
         '&forecast_days=4&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum') % (
        ','.join(str(v[0]) for _, v in grupo), ','.join(str(v[1]) for _, v in grupo))
    try:
        res = json.load(urllib.request.urlopen(u, timeout=60))
    except Exception as e:
        print('localidades: error', e)
        continue
    if isinstance(res, dict):
        res = [res]
    for (nom, _), j in zip(grupo, res):
        d = j.get('daily') or {}
        dias = []
        for i, f in enumerate(d.get('time') or []):
            if f <= hoy:
                continue
            dias.append({'fecha': f, 'resumen': resumen_dia(d['weather_code'][i], d['precipitation_sum'][i], d['precipitation_probability_max'][i]),
                         'prob': r(d['precipitation_probability_max'][i]), 'mm': None if d['precipitation_sum'][i] is None else round(d['precipitation_sum'][i], 1),
                         'tmin': r(d['temperature_2m_min'][i]), 'tmax': r(d['temperature_2m_max'][i])})
        if dias:
            lo[nom] = {'fuente': 'Modelo Open-Meteo (estimación de modelo, no es el pronóstico oficial del SMN)', 'emision': sello, 'dias': dias[:3]}
    time.sleep(2)
ext['actualizado'] = sello
json.dump(p, open(PRON, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({'ciudades_actualizadas': hechas, 'hora': sello}, ensure_ascii=False))
