#!/usr/bin/env python3
"""Horario probable de la lluvia más intensa y de las ráfagas más fuertes, por ciudad.

Fuente: Open-Meteo, modelos GFS (NOAA), ICON (DWD) y ECMWF IFS, lluvia y ráfagas hora por hora
para las próximas 48 horas. Se guarda en data/pron.json, clave "riesgo_horario", para que el cartel
de alerta muestre en qué horario se espera lo peor. Es una estimación de modelos: las ráfagas de
una tormenta fuerte suelen superar lo que calculan; el valor de referencia es el de la alerta del SMN.
Lo llama tareas/pronostico_modelos.py al comenzar. No hace commit.
"""
import json, os, time, urllib.request
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRON = os.path.join(RAIZ, 'data', 'pron.json')
CIUDADES = {
    'Corrientes Capital': (-27.47, -58.83), 'Goya': (-29.14, -59.26), 'Esquina': (-30.01, -59.53),
    'Bella Vista': (-28.51, -59.04), 'Mercedes': (-29.18, -58.08), 'Curuzú Cuatiá': (-29.79, -58.05),
    'Paso de los Libres': (-29.71, -57.09), 'Santo Tomé': (-28.55, -56.04), 'Gobernador Virasoro': (-28.05, -56.03),
    'Ituzaingó': (-27.59, -56.69), 'Monte Caseros': (-30.25, -57.64), 'Saladas': (-28.25, -58.62),
    'Paso de la Patria': (-27.32, -58.57), 'Itatí': (-27.27, -58.24), 'San Luis del Palmar': (-27.51, -58.55),
    'Empedrado': (-27.95, -58.81), 'Isla Apipé': (-27.50, -56.90)}
MODELOS = {'gfs_seamless': 'GFS', 'icon_seamless': 'ICON', 'ecmwf_ifs025': 'ECMWF'}


def bajar(lat, lon):
    u = ('https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&hourly=precipitation,wind_gusts_10m'
         '&forecast_days=3&timezone=America%%2FArgentina%%2FBuenos_Aires&models=%s') % (lat, lon, ','.join(MODELOS))
    for i in range(2):
        try:
            return json.load(urllib.request.urlopen(u, timeout=40))['hourly']
        except Exception as e:
            print('aviso: Open-Meteo riesgo horario (%s)' % e)
            time.sleep(6)
    return None


def calcular():
    ahora = datetime.now(ART).replace(minute=0, second=0, microsecond=0)
    out = {'actualizado': datetime.now(ART).strftime('%d/%m/%Y, %H:%M h'), 'modelos': list(MODELOS.values()),
           'fuente': 'Open-Meteo: modelos GFS (NOAA), ICON (DWD) y ECMWF; estimación de modelos, no es el pronóstico oficial del SMN',
           'ciudades': {}}
    for nom, (la, lo) in CIUDADES.items():
        h = bajar(la, lo)
        if not h:
            continue
        horas, llmax, llprom, rafmax, nmod = [], [], [], [], []
        for i, t in enumerate(h.get('time') or []):
            try:
                tt = datetime.fromisoformat(t).replace(tzinfo=ART)
            except Exception:
                continue
            if tt < ahora - timedelta(hours=1) or tt > ahora + timedelta(hours=48):
                continue
            ll = [h.get('precipitation_' + m, [None] * (i + 1))[i] for m in MODELOS]
            rf = [h.get('wind_gusts_10m_' + m, [None] * (i + 1))[i] for m in MODELOS]
            ll = [x for x in ll if x is not None]
            rf = [x for x in rf if x is not None]
            horas.append(tt.strftime('%Y-%m-%dT%H'))
            llmax.append(round(max(ll), 1) if ll else None)
            llprom.append(round(sum(ll) / len(ll), 1) if ll else None)
            rafmax.append(round(max(rf)) if rf else None)
            nmod.append(sum(1 for x in ll if x >= 2))
        out['ciudades'][nom] = {'horas': horas, 'lluvia_max': llmax, 'lluvia_prom': llprom, 'rafaga_max': rafmax, 'modelos_con_lluvia': nmod}
        time.sleep(0.5)
    return out


def main():
    r = calcular()
    if not r['ciudades']:
        print('riesgo horario: sin datos de los modelos')
        return
    try:
        p = json.load(open(PRON, encoding='utf-8'))
    except Exception:
        return
    p['riesgo_horario'] = r
    with open(PRON, 'w', encoding='utf-8') as f:
        json.dump(p, f, ensure_ascii=False, indent=1)
    print('riesgo horario: %d ciudades' % len(r['ciudades']))


if __name__ == '__main__':
    main()
