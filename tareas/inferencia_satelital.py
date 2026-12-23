#!/usr/bin/env python3
"""Hechos para las inferencias del tablero a partir del registro de los satélites (data/registro/satelite_*.csv).

No inventa conclusiones: calcula tendencias y comparaciones con los números del registro y las deja en
data/inferencia_satelital.json para que la Tarea A las use en data/inferencias.json (tema "🛰️ Satélites"
o "🌎 El Niño"). Corre en GitHub una vez por día, después de nasa_mapas.py. Nunca falla con error.
"""
import csv, datetime, json, os, statistics, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REG = os.path.join(RAIZ, 'data', 'registro')
SAL = os.path.join(RAIZ, 'data', 'inferencia_satelital.json')
AR = datetime.timezone(datetime.timedelta(hours=-3))


def leer(n):
    try:
        return list(csv.DictReader(open(os.path.join(REG, n), encoding='utf-8')))
    except Exception:
        return []


def num(x):
    try:
        return float(x)
    except Exception:
        return None


def fd(f):
    return '/'.join(reversed(f.split('-')[1:])) if f else ''


def main():
    H = []
    # 1) agua nueva por radar: cambio entre las dos últimas pasadas de cada localidad
    R = {}
    for r in leer('satelite_radar.csv'):
        R.setdefault(r['localidad'], []).append(r)
    for loc, rs in R.items():
        rs.sort(key=lambda r: r['fecha_pasada'])
        u = rs[-1]
        if len(rs) >= 2:
            a, b = num(rs[-2]['km2_agua_nueva']), num(u['km2_agua_nueva'])
            if a is not None and b is not None and abs(b - a) >= 3:
                H.append({'tema': 'agua', 'localidad': loc, 'dato': b, 'cambio': round(b - a, 1),
                          'texto': '%s: el agua nueva pasó de %s a %s km² entre las pasadas del radar del %s y del %s (%s).' % (
                              loc, str(a).replace('.', ','), str(b).replace('.', ','), fd(rs[-2]['fecha_pasada']), fd(u['fecha_pasada']), 'crece' if b > a else 'baja'),
                          'base': 'Sentinel-1 (ESA, NASA OPERA), data/registro/satelite_radar.csv'})
        elif num(u['km2_agua_nueva']) and num(u['km2_agua_nueva']) >= 20:
            H.append({'tema': 'agua', 'localidad': loc, 'dato': num(u['km2_agua_nueva']),
                      'texto': '%s: unos %s km² de agua nueva respecto de la época seca, radar del %s%s.' % (
                          loc, u['km2_agua_nueva'].replace('.', ','), fd(u['fecha_pasada']), (', sobre todo ' + u['donde']) if u.get('donde') else ''),
                      'base': 'Sentinel-1 (ESA, NASA OPERA), data/registro/satelite_radar.csv'})
    # 2) agua fuera de lo normal en la provincia: tendencia
    P = sorted([r for r in leer('satelite_agua.csv') if r['localidad'] == 'PROVINCIA'], key=lambda r: r['fecha_dato'])
    if P:
        u = P[-1]
        t = 'Agua fuera de lo normal en la provincia: unos %s km² al %s (%s %% sin datos por nubes).' % (u['provincia_km2'], fd(u['fecha_dato']), u['provincia_sin_datos_pct'])
        if len(P) >= 2 and num(P[-2]['provincia_km2']) and num(u['provincia_km2']) and num(u['provincia_sin_datos_pct']) is not None and num(u['provincia_sin_datos_pct']) < 50:
            t += ' El dato anterior (%s) era de %s km².' % (fd(P[-2]['fecha_dato']), P[-2]['provincia_km2'])
        H.append({'tema': 'el_nino', 'localidad': 'Provincia', 'dato': num(u['provincia_km2']), 'texto': t,
                  'base': 'VIIRS 3 días (NASA/NOAA), data/registro/satelite_agua.csv'})
    # 3) suelo saturado: cuántas localidades, y cambio contra el dato de una semana antes
    S = {}
    for r in leer('satelite_suelo.csv'):
        S.setdefault(r['fecha_dato'], {})[r['localidad']] = r
    if S:
        fs = sorted(S)
        sat = sorted(k for k, v in S[fs[-1]].items() if v['estado'] == 'saturado' and k != 'Portal Galarza')
        t = 'Suelo saturado al %s en %d localidades%s.' % (fd(fs[-1]), len(sat), (': ' + ', '.join(sat[:8])) if sat else '')
        prev = [f for f in fs if f <= (datetime.date.fromisoformat(fs[-1]) - datetime.timedelta(days=6)).isoformat()]
        if prev:
            n0 = sum(1 for k, v in S[prev[-1]].items() if v['estado'] == 'saturado' and k != 'Portal Galarza')
            t += ' Una semana antes (%s) eran %d.' % (fd(prev[-1]), n0)
        H.append({'tema': 'suelo', 'localidad': 'Provincia', 'dato': len(sat), 'texto': t,
                  'base': 'SMAP L4 (NASA), data/registro/satelite_suelo.csv'})
    # 4) calor de la superficie: lo más caliente del último dato y noches que no enfrían
    K = leer('satelite_calor.csv')
    if K:
        dia = [r for r in K if r['momento'] == 'dia']
        if dia:
            fm = max(r['fecha_dato'] for r in dia)
            top = sorted([r for r in dia if r['fecha_dato'] == fm], key=lambda r: -num(r['superficie_c']))[:4]
            if top:
                H.append({'tema': 'calor', 'localidad': 'Provincia', 'dato': num(top[0]['superficie_c']),
                          'texto': 'Superficie más caliente a la siesta del %s: %s. Es la temperatura del suelo y los techos, no la del aire.' % (
                              fd(fm), ', '.join('%s %s °C' % (r['localidad'], r['superficie_c']) for r in top)),
                          'base': 'MODIS y VIIRS (NASA/NOAA), data/registro/satelite_calor.csv'})
        noc = [r for r in K if r['momento'] == 'noche' and num(r['superficie_c']) is not None and num(r['superficie_c']) >= 25]
        if noc:
            fm = max(r['fecha_dato'] for r in noc)
            ls = sorted({r['localidad'] for r in noc if r['fecha_dato'] == fm})
            H.append({'tema': 'calor', 'localidad': 'Provincia', 'dato': len(ls),
                      'texto': 'Madrugada del %s con la superficie a 25 °C o más en %s: la noche casi no enfría.' % (fd(fm), ', '.join(ls[:6])),
                      'base': 'MODIS y VIIRS (NASA/NOAA), data/registro/satelite_calor.csv'})
    # 5) lluvia por satélite contra lo medido (solo días y localidades con estación)
    L = [r for r in leer('satelite_lluvia.csv') if num(r.get('medido_mm')) is not None and num(r['medido_mm']) >= 5]
    if len(L) >= 4:
        def err(c):
            v = [abs(num(r[c]) - num(r['medido_mm'])) / num(r['medido_mm']) for r in L if num(r.get(c)) is not None]
            return (round(100 * statistics.median(v)), len(v)) if v else (None, 0)
        ec, ei = err('cmorph_mm'), err('imerg_mm')
        H.append({'tema': 'lluvia', 'localidad': 'Provincia', 'dato': ec[0],
                  'texto': 'Lluvia por satélite contra estaciones (%d casos con lluvia): CMORPH se desvía en la mediana %s %%, IMERG %s %%. Mientras superen el 30 %%, se muestran solo como rango o en análisis.' % (
                      len(L), ec[0] if ec[0] is not None else 'sin datos', ei[0] if ei[0] is not None else 'sin datos'),
                  'base': 'CMORPH (NOAA), IMERG (NASA) y estaciones, data/registro/satelite_lluvia.csv'})
    out = {'actualizado': datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h'),
           'aviso': 'Hechos calculados del registro satelital; son estimaciones, no datos oficiales. La Tarea A los usa para las inferencias.',
           'hechos': H}
    json.dump(out, open(SAL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Inferencia satelital: %d hechos' % len(H))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('Inferencia satelital: error', e)
        sys.exit(0)
