#!/usr/bin/env python3
"""Temperatura de ahora en las 12 ciudades del tablero, priorizando datos oficiales.

1) Oficial: archivo de tiempo presente de los datos abiertos del SMN (tiepre) y partes METAR de los aeropuertos
   (data/tiempo_presente.json); se toma la observación más reciente de cada estación.
2) Ciudades sin estación del SMN: la estación oficial más cercana, con su distancia.
3) Estimación externa de referencia: MET Norway (Instituto Meteorológico de Noruega) y, si hay clave
   (secreto GOOGLE_WEATHER_KEY), el servicio de clima de Google.
Acumula las lecturas del día para la máxima y la mínima medidas. Escribe data/temp_actual.json. Nunca falla con error.
"""
import json, os, re, sys, math, urllib.request, urllib.parse
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
UA = {'User-Agent': 'tablerocorrientes.github.io (tablerocorrientes@gmail.com)'}
SAL = 'data/temp_actual.json'
# estaciones del SMN: nombre en tiepre, coordenadas, código METAR del aeropuerto
EST = {'Corrientes': (-27.45, -58.76, 'SARC'), 'Ituzaingó': (-27.59, -56.70, None), 'Mercedes': (-29.22, -58.08, None),
       'Monte Caseros': (-30.27, -57.65, 'SARM'), 'Paso De Los Libres': (-29.69, -57.15, 'SARL'), 'Resistencia': (-27.45, -59.05, 'SARE'),
       'Posadas': (-27.39, -55.97, 'SARP'), 'Reconquista': (-29.18, -59.70, None)}
NOM = {'Corrientes': 'Corrientes Aero', 'Paso De Los Libres': 'Paso de los Libres Aero', 'Monte Caseros': 'Monte Caseros Aero',
       'Mercedes': 'Mercedes Aero', 'Resistencia': 'Resistencia Aero', 'Posadas': 'Posadas Aero', 'Reconquista': 'Reconquista Aero', 'Ituzaingó': 'Ituzaingó'}
CIU = {'Corrientes Capital': (-27.47, -58.83, 'Corrientes'), 'Goya': (-29.14, -59.26, None), 'Esquina': (-30.01, -59.53, None),
       'Bella Vista': (-28.51, -59.04, None), 'Saladas': (-28.25, -58.62, None), 'Mercedes': (-29.18, -58.08, 'Mercedes'),
       'Curuzú Cuatiá': (-29.79, -58.05, None), 'Paso de los Libres': (-29.71, -57.09, 'Paso De Los Libres'),
       'Santo Tomé': (-28.55, -56.04, None), 'Gobernador Virasoro': (-28.05, -56.02, None), 'Ituzaingó': (-27.59, -56.69, 'Ituzaingó'),
       'Monte Caseros': (-30.25, -57.64, 'Monte Caseros')}

def km(a, b):
    r = math.radians
    return 6371 * math.acos(min(1, math.sin(r(a[0])) * math.sin(r(b[0])) + math.cos(r(a[0])) * math.cos(r(b[0])) * math.cos(r(a[1] - b[1]))))

def get(url, t=25, hd=UA):
    with urllib.request.urlopen(urllib.request.Request(url, headers=hd), timeout=t) as r:
        return r.read()

def relevo(url):
    base = os.environ.get('SMN_RELEVO', '').strip()
    if not base:
        return None
    try:
        j = json.loads(get(base + ('&' if '?' in base else '?') + 'u=' + urllib.parse.quote(url, safe=''), 70).decode('utf-8', 'replace'))
        return j.get('texto') or None
    except Exception:
        return None

MES = {m: i + 1 for i, m in enumerate(['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'])}

def tiepre(ahora):
    for d in (ahora, ahora - timedelta(days=1)):
        url = 'https://ssl.smn.gob.ar/dpd/descarga_opendata.php?file=observaciones/tiepre' + d.strftime('%Y%m%d') + '.txt'
        txt = None
        try:
            b = get(url)
            txt = b.decode('latin-1')
            if 'no existe' in txt[:200]:
                txt = None
        except Exception:
            pass
        txt = txt or relevo(url)
        if txt and ';' in txt:
            return txt
    return ''

def num(x):
    try:
        return float(str(x).strip().replace(',', '.'))
    except Exception:
        return None

def main():
    ahora = datetime.now(ART)
    obs = {}
    for l in tiepre(ahora).splitlines():
        p = [x.strip() for x in l.split(';')]
        if len(p) < 9 or p[0] not in EST:
            continue
        m = re.match(r'(\d+)-(\w+)-(\d{4})', p[1]); hm = re.match(r'(\d+):(\d+)', p[2])
        if not (m and hm and m.group(2).lower() in MES):
            continue
        t = num(p[5])
        if t is None:
            continue
        f = datetime(int(m.group(3)), MES[m.group(2).lower()], int(m.group(1)), int(hm.group(1)), int(hm.group(2)), tzinfo=ART)
        obs[p[0]] = {'temp': t, 'hora_iso': f.isoformat(), 'st': num(p[6]), 'st_hora': f.isoformat()[11:16], 'cielo': p[3], 'hum': num(p[7]), 'fuente': 'SMN, datos abiertos (tiempo presente)'}
    try:
        tp = json.load(open('data/tiempo_presente.json'))['aeropuertos']
    except Exception:
        tp = {}
    for e, (_, _, cod) in EST.items():
        m = tp.get(cod) if cod else None
        q = m and re.search(r'\s(M?\d{1,2})/(M?\d{1,2})(\s|$)', ' ' + m.get('texto_original', '') + ' ')
        if not q or not m.get('hora_iso'):
            continue
        try:
            f = datetime.fromisoformat(m['hora_iso']).astimezone(ART)
        except Exception:
            continue
        if e not in obs or f > datetime.fromisoformat(obs[e]['hora_iso']):
            v = float(q.group(1).replace('M', '-'))
            prev = obs.get(e, {})
            obs[e] = {'temp': v, 'hora_iso': f.isoformat(), 'st': prev.get('st'), 'st_hora': prev.get('st_hora'), 'cielo': prev.get('cielo'), 'hum': prev.get('hum'),
                      'fuente': 'SMN, parte del aeropuerto (METAR ' + cod + ')'}
    # acumulado del día para máxima y mínima medidas
    try:
        ant = json.load(open(SAL))
    except Exception:
        ant = {}
    dia = ahora.strftime('%Y-%m-%d')
    hist = ant.get('lecturas', {}) if ant.get('dia') == dia else {}
    for e, o in obs.items():
        if o['hora_iso'][:10] != dia:
            continue
        L = hist.setdefault(e, [])
        k = o['hora_iso'][11:16]
        if not any(x[0] == k for x in L):
            L.append([k, o['temp']])
        L.sort()
    # estimaciones externas
    gk = os.environ.get('GOOGLE_WEATHER_KEY', '').strip()
    out = {}
    for c, (la, lo, propia) in CIU.items():
        fresca = lambda e: (ahora - datetime.fromisoformat(obs[e]['hora_iso'])).total_seconds() < 3 * 3600
        cand = sorted(((km((la, lo), EST[e][:2]) + (0 if fresca(e) else 1000), e) for e in obs), key=lambda x: x[0])
        e = propia if propia in obs else (cand[0][1] if cand else None)
        r = {'propia': bool(propia and propia in obs)}
        if e:
            o = obs[e]; L = hist.get(e, [])
            r.update({'estacion': NOM.get(e, e), 'distancia_km': round(km((la, lo), EST[e][:2])), 'temp': o['temp'], 'hora': o['hora_iso'][11:16],
                      'hora_iso': o['hora_iso'], 'st': o['st'], 'st_hora': o.get('st_hora'), 'cielo': o['cielo'], 'hum': o['hum'], 'fuente': o['fuente']})
            if L:
                r['max_med'] = max(x[1] for x in L); r['min_med'] = min(x[1] for x in L); r['lecturas_hoy'] = len(L)
        ext = {}
        try:
            j = json.loads(get('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=%.2f&lon=%.2f' % (la, lo), 20))
            ts = j['properties']['timeseries']
            u = min(ts, key=lambda x: abs(datetime.fromisoformat(x['time'].replace('Z', '+00:00')) - ahora))
            ext['metno'] = round(u['data']['instant']['details']['air_temperature'], 1)
        except Exception:
            pass
        if gk:
            try:
                j = json.loads(get('https://weather.googleapis.com/v1/currentConditions:lookup?key=%s&location.latitude=%.3f&location.longitude=%.3f' % (gk, la, lo), 20))
                ext['google'] = round(j['temperature']['degrees'], 1)
                if j.get('feelsLikeTemperature'):
                    ext['google_st'] = round(j['feelsLikeTemperature']['degrees'], 1)
            except Exception:
                pass
        if ext:
            r['externa'] = ext
        out[c] = r
    json.dump({'actualizado': ahora.strftime('%d/%m/%Y, %H:%M h'), 'dia': dia,
               'fuente': 'Oficial: SMN (datos abiertos, tiempo presente) y partes METAR de los aeropuertos. Referencia externa: MET Norway' + (' y Google' if gk else '') + ' (estimaciones de modelo, no oficiales).',
               'ciudades': out, 'lecturas': hist}, open(SAL, 'w'), ensure_ascii=False, indent=1)
    print(SAL, len(obs), 'estaciones oficiales')

if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('temp_actual: error', e, file=sys.stderr)
