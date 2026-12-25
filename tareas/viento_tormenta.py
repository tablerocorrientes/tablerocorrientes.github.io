#!/usr/bin/env python3
"""Tormentas con viento: probabilidad por zona, con su error medido.

1) Próximas 24 h: ensambles de modelos (GFS y ECMWF, 82 escenarios, vía Open-Meteo): porcentaje de escenarios
   con ráfagas de 65 km/h o más, y de 90 km/h o más.
2) Ahora mismo: rayos del sensor GLM del satélite GOES-19 en los últimos 30 minutos, a 50 km de cada ciudad,
   con detección de "salto de rayos" (aumento brusco, método de dos desvíos), que suele anticipar viento fuerte
   o granizo entre 10 y 40 minutos.
3) Verificación: cada pronóstico se guarda y, pasado el plazo, se compara con la ráfaga máxima medida por el SMN
   en los aeropuertos (partes METAR, archivo de la Universidad Estatal de Iowa). Se publica el error (Brier)
   y los aciertos, falsas alarmas y sorpresas.
Escribe data/viento_tormenta.json y data/registro/viento_pronosticos.csv. Nunca falla con error.
"""
import json, os, re, io, sys, csv, math, statistics, urllib.request, urllib.parse
import concurrent.futures as cf
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3)); UTC = timezone.utc
SAL = 'data/viento_tormenta.json'; REG = 'data/registro/viento_pronosticos.csv'
UA = {'User-Agent': 'tablerocorrientes.github.io (tablerocorrientes@gmail.com)'}
CIU = {'Corrientes Capital': (-27.47, -58.83, 'SARC'), 'Goya': (-29.14, -59.26, None), 'Esquina': (-30.01, -59.53, None),
       'Bella Vista': (-28.51, -59.04, None), 'Saladas': (-28.25, -58.62, None), 'Mercedes': (-29.18, -58.08, None),
       'Curuzú Cuatiá': (-29.79, -58.05, None), 'Paso de los Libres': (-29.71, -57.09, 'SARL'), 'Santo Tomé': (-28.55, -56.04, None),
       'Gobernador Virasoro': (-28.05, -56.02, None), 'Ituzaingó': (-27.59, -56.69, None), 'Monte Caseros': (-30.25, -57.64, 'SARM')}
U1, U2 = 65, 90

def get(u, t=40):
    with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=t) as r:
        return r.read()

def km(a, b, c, d):
    r = math.radians
    return 6371 * math.acos(max(-1, min(1, math.sin(r(a)) * math.sin(r(c)) + math.cos(r(a)) * math.cos(r(c)) * math.cos(r(b - d)))))

def ensamble(ahora):
    out = {}
    for c, (la, lo, _) in CIU.items():
        mx = []
        for m in ('gfs025', 'ecmwf_ifs025'):
            try:
                j = json.loads(get('https://ensemble-api.open-meteo.com/v1/ensemble?latitude=%.2f&longitude=%.2f&hourly=wind_gusts_10m&models=%s&forecast_days=3&timezone=UTC' % (la, lo, m)))
                h = j['hourly']; T = [datetime.fromisoformat(t).replace(tzinfo=UTC) for t in h['time']]
                idx = [i for i, t in enumerate(T) if ahora <= t < ahora + timedelta(hours=24)]
                for k, v in h.items():
                    if k.startswith('wind_gusts_10m'):
                        vv = [v[i] for i in idx if v[i] is not None]
                        if vv:
                            mx.append(max(vv))
            except Exception:
                pass
        if mx:
            out[c] = {'escenarios': len(mx), 'p65': round(100 * sum(1 for x in mx if x >= U1) / len(mx)),
                      'p90': round(100 * sum(1 for x in mx if x >= U2) / len(mx)), 'mediana_kmh': round(statistics.median(mx))}
    return out

B = 'https://noaa-goes19.s3.amazonaws.com/'
def rayos(ahora):
    ks = []
    for dt in (ahora - timedelta(hours=1), ahora):
        try:
            x = get(B + '?list-type=2&prefix=' + 'GLM-L2-LCFA/%d/%03d/%02d/' % (dt.year, dt.timetuple().tm_yday, dt.hour), 30).decode()
            ks += re.findall(r'<Key>([^<]+)</Key>', x)
        except Exception:
            pass
    def t0(k):
        g = re.search(r'_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})', k).groups()
        return datetime(int(g[0]), 1, 1, int(g[2]), int(g[3]), int(g[4]), tzinfo=UTC) + timedelta(days=int(g[1]) - 1)
    ks = [k for k in ks if ahora - timedelta(minutes=32) <= t0(k) <= ahora]
    if not ks:
        return None
    import h5py
    def proc(k):
        try:
            f = h5py.File(io.BytesIO(get(B + k, 60)), 'r')
            def sc(n):
                v = f[n][:].astype(float); a = f[n].attrs
                return v * a.get('scale_factor', [1])[0] + a.get('add_offset', [0])[0]
            la, lo = sc('flash_lat'), sc('flash_lon')
            r = {}
            for c, (py, px, _) in CIU.items():
                r[c] = int(sum(1 for y, x in zip(la, lo) if abs(y - py) < 0.6 and abs(x - px) < 0.6 and km(y, x, py, px) <= 50))
            return t0(k), r
        except Exception:
            return None
    res = []
    with cf.ThreadPoolExecutor(12) as ex:
        for r in ex.map(proc, ks):
            if r:
                res.append(r)
    out = {}
    for c in CIU:
        M = {}
        for t, r in res:
            b = int((ahora - t).total_seconds() // 120)
            M[b] = M.get(b, 0) + r[c]
        R = [M.get(b, 0) / 2 for b in range(15, -1, -1)]  # tasa por minuto, de lo más viejo a lo más nuevo
        salto = False; D = [R[i] - R[i - 1] for i in range(1, len(R))]
        for i in range(6, len(D)):
            sd = statistics.pstdev(D[i - 6:i - 1]) if len(D[i - 6:i - 1]) > 1 else 0
            if R[i + 1] >= 10 and sd > 0 and D[i] > 2 * sd and i >= len(D) - 5:
                salto = True
        tot = int(sum(M.values()))
        nivel = 'salto' if salto else ('activa' if R[-1] + R[-2] >= 4 else ('cerca' if tot > 0 else 'sin'))
        out[c] = {'rayos_30min': tot, 'tasa_min': round(R[-1], 1), 'nivel': nivel}
    return {'archivos': len(res), 'ciudades': out}

def combinar(e, r):
    p = (e or {}).get('p65')
    if r:
        n = r['nivel']
        if n == 'salto':
            p = max(p or 0, 70)
        elif n == 'activa':
            p = max(p or 0, 45)
        elif n == 'cerca':
            p = max(p or 0, 20)
    return p

def metar(desde, hasta):
    est = [c[2] for c in CIU.values() if c[2]]
    q = '&'.join('station=' + s for s in est)
    u = ('https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?%s&data=gust&data=sknt&year1=%d&month1=%d&day1=%d&year2=%d&month2=%d&day2=%d&tz=Etc/UTC&format=onlycomma&missing=M&report_type=3&report_type=4'
         % (q, desde.year, desde.month, desde.day, hasta.year, hasta.month, hasta.day))
    obs = {}
    try:
        for row in csv.DictReader(io.StringIO(get(u, 60).decode())):
            t = datetime.strptime(row['valid'], '%Y-%m-%d %H:%M').replace(tzinfo=UTC)
            g = row.get('gust'); s = row.get('sknt')
            v = max([float(x) for x in (g, s) if x not in (None, '', 'M')] or [0]) * 1.852
            obs.setdefault(row['station'], []).append((t, v))
    except Exception:
        pass
    return obs

def main():
    ahora = datetime.now(UTC).replace(second=0, microsecond=0)
    E = ensamble(ahora); R = rayos(ahora)
    ciudades = {}
    for c in CIU:
        e = E.get(c); r = (R or {}).get('ciudades', {}).get(c)
        ciudades[c] = {'p65_24h': e and e['p65'], 'p90_24h': e and e['p90'], 'mediana_kmh': e and e['mediana_kmh'],
                       'escenarios': e and e['escenarios'], 'rayos': r, 'prob_combinada': combinar(e, r)}
    # registro de pronósticos (uno por hora y ciudad con aeropuerto, para verificar)
    os.makedirs('data/registro', exist_ok=True)
    nuevo = not os.path.exists(REG)
    filas = list(csv.DictReader(open(REG))) if not nuevo else []
    hora = ahora.strftime('%Y-%m-%dT%H:00Z')
    with open(REG, 'a', newline='') as f:
        w = csv.writer(f)
        if nuevo:
            w.writerow(['emitido_utc', 'ciudad', 'estacion', 'p65_24h', 'prob_combinada', 'nivel_rayos'])
        for c, (la, lo, est) in CIU.items():
            if est and ciudades[c]['prob_combinada'] is not None and not any(x['emitido_utc'] == hora and x['ciudad'] == c for x in filas):
                w.writerow([hora, c, est, ciudades[c]['p65_24h'], ciudades[c]['prob_combinada'], (ciudades[c]['rayos'] or {}).get('nivel', '')])
    # verificación de los pronósticos cuyo plazo de 24 h ya venció (hasta 30 días atrás)
    filas = list(csv.DictReader(open(REG)))
    venc = [x for x in filas if ahora - timedelta(days=30) <= datetime.strptime(x['emitido_utc'], '%Y-%m-%dT%H:00Z').replace(tzinfo=UTC) <= ahora - timedelta(hours=24)]
    ver = {'n': 0}
    if venc:
        t0 = min(datetime.strptime(x['emitido_utc'], '%Y-%m-%dT%H:00Z').replace(tzinfo=UTC) for x in venc)
        O = metar(t0, ahora)
        br = []; ac = fa = so = cn = 0
        for x in venc:
            t = datetime.strptime(x['emitido_utc'], '%Y-%m-%dT%H:00Z').replace(tzinfo=UTC)
            vs = [v for (tt, v) in O.get(x['estacion'], []) if t <= tt < t + timedelta(hours=24)]
            if len(vs) < 6:
                continue
            ocu = 1 if max(vs) >= U1 else 0; p = float(x['prob_combinada'] or 0) / 100
            br.append((p - ocu) ** 2)
            if p >= 0.5 and ocu: ac += 1
            elif p >= 0.5: fa += 1
            elif ocu: so += 1
            else: cn += 1
        if br:
            ver = {'n': len(br), 'brier': round(sum(br) / len(br), 3), 'aciertos': ac, 'falsas_alarmas': fa, 'sorpresas': so, 'sin_evento_bien': cn,
                   'nota': 'Brier: 0 es perfecto; 0,25 equivale a decir siempre 50 %. Evento: ráfaga de 65 km/h o más medida por el SMN en el aeropuerto dentro de las 24 h.'}
    caso = {'fecha': '9/12/2026', 'titulo': 'Reconstrucción: la tormenta del 8 y 9 de diciembre',
            'puntos': ['El SMN tenía alerta naranja por tormentas para la Capital desde las 18 h del 8/12, unas 21 horas antes de lo peor.',
                       'Paso de los Libres: el satélite GOES-19 registró un salto de rayos a las 15:20 h del 9/12; la ráfaga de 113 km/h (61 nudos) llegó a las 16 h. El aviso por rayos daba 40 minutos de anticipación.',
                       'Capital: ráfaga de 67 km/h a las 15:05 h, con pocos rayos cerca (23 en dos horas a 50 km). El frente de ráfagas llegó antes que la tormenta: los rayos solos no alcanzaban; el aviso tenía que venir de los modelos y del avance del frente.',
                       'Resistencia: turbonada con ráfaga de 65 km/h a las 15 h.'],
            'fuentes': 'Rayos: GLM del GOES-19 (NOAA). Ráfagas: partes METAR del SMN (archivo de la Universidad Estatal de Iowa). Alertas: SMN.'}
    json.dump({'actualizado': datetime.now(ART).strftime('%d/%m/%Y, %H:%M h'), 'umbral_kmh': U1, 'ciudades': ciudades,
               'rayos_ok': R is not None, 'ensamble_ok': bool(E), 'verificacion': ver, 'caso': caso,
               'fuente': 'Probabilidad: ensambles GFS (NOAA) y ECMWF vía Open-Meteo. Rayos: sensor GLM del satélite GOES-19 (NOAA). Verificación: ráfagas medidas por el SMN. Estimación propia, no oficial: las alertas oficiales son las del SMN.'},
              open(SAL, 'w'), ensure_ascii=False, indent=1)
    print(SAL, 'ensamble', len(E), 'rayos', R and R['archivos'], 'verif', ver.get('n'))

if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('viento_tormenta: error', e, file=sys.stderr)
