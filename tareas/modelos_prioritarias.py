#!/usr/bin/env python3
"""Pronóstico de lluvia por varios modelos para las localidades más afectadas por la crecida.

Una sola consulta a Open-Meteo con seis modelos internacionales (GFS de Estados Unidos, ICON de Alemania, ECMWF europeo,
UKMO británico, Météo-France y GEM de Canadá) para Corrientes Capital, Paso de la Patria, Itatí y San Luis del Palmar.
Guarda, por localidad y día, los milímetros de cada modelo, la mediana, el rango (mínimo y máximo) y cuántos modelos
prevén lluvia de 10 mm o más. Sirve para saber cuánto coinciden los modelos: si todos dicen lo mismo, el pronóstico es
más firme; si difieren mucho, hay que decirlo. Escribe data/fuentes/modelos_prioritarias.json. Nunca falla con error.
"""
import datetime, json, os, statistics, sys, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAL = os.path.join(RAIZ, 'data', 'fuentes', 'modelos_prioritarias.json')
AR = datetime.timezone(datetime.timedelta(hours=-3))
LOC = {'Corrientes Capital': (-27.47, -58.83), 'Paso de la Patria': (-27.317, -58.567),
       'Itatí': (-27.27, -58.24), 'San Luis del Palmar': (-27.508, -58.556)}
MOD = {'gfs_seamless': 'GFS (EE. UU.)', 'icon_seamless': 'ICON (Alemania)', 'ecmwf_ifs025': 'ECMWF (Europa)',
       'ukmo_seamless': 'UKMO (Reino Unido)', 'meteofrance_seamless': 'Météo-France', 'gem_seamless': 'GEM (Canadá)'}


def main():
    u = ('https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&daily=precipitation_sum&models=%s'
         '&timezone=America%%2FArgentina%%2FBuenos_Aires&forecast_days=4') % (
        ','.join(str(v[0]) for v in LOC.values()), ','.join(str(v[1]) for v in LOC.values()), ','.join(MOD))
    try:
        r = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'TableroCiudadano/1.0'}), timeout=60))
    except Exception as e:
        print('modelos_prioritarias:', e); return 0
    if isinstance(r, dict):
        print('modelos_prioritarias:', r.get('reason')); return 0
    out = {'actualizado': datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h'), 'fuente': 'Open-Meteo, seis modelos internacionales',
           'aviso': 'Estimaciones de modelos, no son el pronóstico oficial del SMN.', 'modelos': MOD, 'localidades': {}}
    for (n, _), x in zip(LOC.items(), r):
        d = x.get('daily') or {}; dias = []
        for i, f in enumerate(d.get('time') or []):
            vals = {m: d.get('precipitation_sum_' + m, [None] * 9)[i] for m in MOD}
            v = [y for y in vals.values() if y is not None]
            if not v:
                continue
            dias.append({'fecha': f, 'por_modelo': vals, 'mediana': round(statistics.median(v), 1), 'min': round(min(v), 1),
                         'max': round(max(v), 1), 'modelos': len(v), 'con_10mm_o_mas': sum(1 for y in v if y >= 10)})
        out['localidades'][n] = dias
    json.dump(out, open(SAL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('modelos_prioritarias: %d localidades' % len(out['localidades']))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('modelos_prioritarias:', e); sys.exit(0)
