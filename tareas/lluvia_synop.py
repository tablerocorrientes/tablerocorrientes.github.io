#!/usr/bin/env python3
"""Lluvia de las estaciones del SMN (partes SYNOP oficiales) en Corrientes y alrededores, como respaldo del SNIH.

Lee los partes SYNOP del bloque 87 (Argentina) publicados por Ogimet para las últimas 30 horas y extrae los grupos de
precipitación (6RRRtR de la sección 1 y de la sección 333, y 7R24R24R24R24 de la sección 333). Escribe
data/lluvia_synop.json con, para cada estación, los acumulados informados (período en horas y milímetros), la lluvia
de hoy desde las 9 h UTC del día anterior según el parte de las 12 UTC, y la última observación. Nunca falla con error.
"""
import json, sys, urllib.request
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
EST = {'87166': ('Corrientes Capital', 'Corrientes Aero (SMN)'), '87173': ('Ituzaingó', 'Ituzaingó (SMN)'),
       '87289': ('Paso de los Libres', 'Paso de los Libres Aero (SMN)'), '87393': ('Monte Caseros', 'Monte Caseros Aero (SMN)'),
       '87286': ('Curuzú Cuatiá', 'Curuzú Cuatiá Aero (SMN)'), '87171': ('General Paz', 'General Paz (SMN)'),
       '87270': ('Reconquista (Santa Fe), frente a Goya', 'Reconquista Aero (SMN)'), '87155': ('Resistencia (Chaco), frente a la Capital', 'Resistencia Aero (SMN)'),
       '87178': ('Posadas (Misiones), frente a Ituzaingó', 'Posadas Aero (SMN)')}
TR = {'1': 6, '2': 12, '3': 18, '4': 24, '5': 1, '6': 2, '7': 3, '8': 9, '9': 15}


def rrr(v):
    if not v.isdigit():
        return None
    n = int(v)
    if n <= 988:
        return float(n)
    if n == 990:
        return 0.0
    if 991 <= n <= 999:
        return (n - 990) / 10.0
    return None


def decodificar(texto, hora_utc=0):
    g = texto.replace('=', '').split()
    if len(g) < 4 or g[0] != 'AAXX':
        return []
    out = []
    ir = g[3][0] if len(g) > 3 and g[3] else '/'
    sec = 1
    i = 5  # después de AAXX YYGGi IIiii iRiXhVV Nddff
    while i < len(g):
        t = g[i]
        if t == '333':
            sec = 3
        elif t in ('555', '444', '222'):
            break
        elif sec == 1 and len(t) == 5 and t[0] == '6' and ir in '12':
            mm = rrr(t[1:4])
            if mm is not None and t[4] in TR:
                out.append((TR[t[4]], mm))
        elif sec == 3 and len(t) == 5 and t[0] == '6':
            mm = rrr(t[1:4])
            if mm is not None and t[4] in TR:
                out.append((TR[t[4]], mm))
        elif sec == 3 and len(t) == 5 and t[0] == '7' and t[1:].isdigit():
            n = int(t[1:])
            if n <= 9998:
                out.append((24, n / 10.0))
        i += 1
    if not out and ir == '3':
        out.append((6 if hora_utc % 6 == 0 else 3 if hora_utc % 3 == 0 else 1, 0.0))  # iR = 3: no hubo precipitación en el período
    return out


def main():
    ahora = datetime.now(timezone.utc)
    ini = (ahora - timedelta(hours=30)).strftime('%Y%m%d%H00')
    u = 'https://www.ogimet.com/cgi-bin/getsynop?block=87&begin=%s&end=%s' % (ini, ahora.strftime('%Y%m%d%H00'))
    try:
        txt = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'TableroCiudadanoCorrientes/1.0'}), timeout=60).read().decode('utf-8', 'replace')
    except Exception as e:
        print('SYNOP: sin respuesta (%s), sin cambios' % e); return
    est = {}
    for linea in txt.splitlines():
        p = linea.split(',', 6)
        if len(p) < 7 or p[0] not in EST:
            continue
        t = datetime(int(p[1]), int(p[2]), int(p[3]), int(p[4]), int(p[5]), tzinfo=timezone.utc)
        e = est.setdefault(p[0], {'localidad': EST[p[0]][0], 'estacion': EST[p[0]][1], 'partes': []})
        for per, mm in decodificar(p[6], t.hour):
            e['partes'].append({'hora': t.astimezone(ART).strftime('%Y-%m-%dT%H:%M'), 'periodo_h': per, 'mm': mm})
        e['ultimo_parte'] = t.astimezone(ART).strftime('%d/%m %H:%M h')
    for e in est.values():   # cada parte una sola vez (Ogimet repite renglones)
        e['partes'] = sorted({(x['hora'], x['periodo_h']): x for x in e['partes']}.values(), key=lambda x: x['hora'])
    hoy0 = datetime.now(ART).replace(hour=0, minute=0, second=0, microsecond=0)
    for e in est.values():
        # lluvia de hoy: suma de los acumulados que terminan hoy y no se superponen (de más reciente a más viejo)
        ps = sorted({(x['hora'], x['periodo_h']): x for x in e['partes']}.values(), key=lambda x: x['hora'], reverse=True)
        cubierto, total, fin = None, 0.0, None
        for x in ps:
            h = datetime.fromisoformat(x['hora']).replace(tzinfo=ART)
            desde = h - timedelta(hours=x['periodo_h'])
            if h <= hoy0:
                break
            if cubierto is None or h <= cubierto:
                inicio = max(desde, hoy0)
                frac = (h - inicio).total_seconds() / (x['periodo_h'] * 3600)
                total += x['mm'] * frac
                cubierto = desde
                fin = fin or h
        e['hoy_mm'] = round(total, 1) if fin else None
        e['hoy_hasta'] = fin.strftime('%H:%M h') if fin else None
        e['ultimo_acumulado'] = ps[0] if ps else None
    json.dump({'actualizado': datetime.now(ART).strftime('%d/%m/%Y, %H:%M h'), 'fuente': 'Servicio Meteorológico Nacional, partes SYNOP oficiales (difundidos por Ogimet). Acumulados de 1 a 24 horas según cada parte.',
               'estaciones': est}, open('data/lluvia_synop.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('SYNOP: %d estaciones; %s' % (len(est), ', '.join('%s %s mm' % (v['localidad'].split(' (')[0], v.get('hoy_mm')) for v in est.values())))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('SYNOP: error inesperado (%s)' % e)
    sys.exit(0)
