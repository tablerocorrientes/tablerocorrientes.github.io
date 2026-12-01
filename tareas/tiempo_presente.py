#!/usr/bin/env python3
"""Tiempo presente en los aeropuertos de Corrientes y alrededores (partes METAR oficiales del SMN, cada 30 a 60 minutos).

Indica si está lloviendo ahora, con qué intensidad, si hay tormenta, el viento y las ráfagas, aunque las estaciones de lluvia
del SNIH todavía no hayan publicado la hora en curso. Escribe data/tiempo_presente.json. Nunca falla con error.
"""
import json, re, sys, urllib.request
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
AER = {'SARC': 'Corrientes Capital', 'SATG': 'Goya', 'SARL': 'Paso de los Libres', 'SARM': 'Monte Caseros', 'SATU': 'Curuzú Cuatiá',
       'SATK': 'Ituzaingó', 'SARE': 'Resistencia (frente a la Capital)', 'SARP': 'Posadas (frente a Ituzaingó)'}
FEN = [('TSRA', 'tormenta con lluvia'), ('TSGR', 'tormenta con granizo'), ('GR', 'granizo'), ('TS', 'tormenta'), ('SHRA', 'chaparrones'),
       ('RA', 'lluvia'), ('DZ', 'llovizna'), ('BR', 'neblina'), ('FG', 'niebla')]


def describir(m):
    g = m.split()
    out = {'texto_original': m}
    for t in g:
        w = re.match(r'(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT$', t)
        if w:
            out['viento_kmh'] = round(int(w.group(2)) * 1.852)
            if w.group(3):
                out['rafagas_kmh'] = round(int(w.group(3)) * 1.852)
    fen = None
    for t in g:
        mm = re.match(r'^(\+|-|VC)?(TS|SH)?(RA|DZ|GR|GS)?(BR|FG)?$', t)
        if not mm or not any(mm.groups()[1:]) or t in ('BR',) and fen:
            continue
        intens = {'+': 'fuerte', '-': 'débil', 'VC': 'en las cercanías'}.get(mm.group(1) or '', 'moderada')
        cod = (mm.group(2) or '') + (mm.group(3) or '') + (mm.group(4) or '')
        nom = next((n for k, n in FEN if cod.startswith(k)), None)
        if nom:
            fen = nom + ('' if nom in ('neblina', 'niebla', 'tormenta') else ' ' + intens)
            out['lloviendo'] = cod.endswith(('RA', 'DZ', 'GR', 'GS')) or 'RA' in cod
            out['tormenta'] = 'TS' in cod
            break
    out['estado'] = fen or 'sin precipitación'
    if 'lloviendo' not in out:
        out['lloviendo'] = False
    return out


def main():
    u = 'https://aviationweather.gov/api/data/metar?ids=%s&hours=3' % ','.join(AER)
    try:
        txt = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'TableroCiudadanoCorrientes/1.0'}), timeout=40).read().decode('utf-8', 'replace')
    except Exception as e:
        print('Tiempo presente: sin respuesta (%s)' % e); return
    est = {}
    hoy = datetime.now(timezone.utc)
    for linea in txt.splitlines():
        g = linea.split()
        if len(g) < 3 or g[0] not in ('METAR', 'SPECI'):
            continue
        icao, t = g[1], g[2]
        if icao not in AER or not re.match(r'\d{6}Z', t):
            continue
        d = hoy.replace(day=int(t[:2]), hour=int(t[2:4]), minute=int(t[4:6]), second=0, microsecond=0)
        if d > hoy + timedelta(hours=1):
            d = (d - timedelta(days=28))
        prev = est.get(icao)
        if prev and prev['_t'] >= d:
            continue
        x = describir(' '.join(g[3:]))
        x.update({'_t': d, 'lugar': AER[icao], 'aeropuerto': icao, 'hora': d.astimezone(ART).strftime('%H:%M'), 'hora_iso': d.astimezone(ART).isoformat(timespec='minutes')})
        est[icao] = x
    for v in est.values():
        v.pop('_t', None)
    json.dump({'actualizado': datetime.now(ART).strftime('%d/%m/%Y, %H:%M h'), 'fuente': 'Partes METAR oficiales de los aeropuertos (SMN), difundidos por aviationweather.gov (NOAA)',
               'aeropuertos': est}, open('data/tiempo_presente.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Tiempo presente: ' + '; '.join('%s %s (%s)' % (v['lugar'].split(' (')[0], v['estado'], v['hora']) for v in est.values()))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('Tiempo presente: error inesperado (%s)' % e)
    sys.exit(0)
