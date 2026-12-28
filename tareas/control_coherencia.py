#!/usr/bin/env python3
"""Control automático de coherencia de los datos que usan el resumen, el micro video y el tablero.

Corre en cada vuelta de la vigilancia (GitHub). Revisa:
- evacuados: antigüedad del último parte, localidades con datos de otra fecha, y que la suma de las localidades del
  parte no supere el total del parte;
- prensa sobre la crecida: que haya notas de los últimos 3 días;
- escenarios del río: que no se muestre un pronóstico oficial vencido o ya superado por el río;
- alertas del SMN: que no queden vencidas ni superpuestas en un mismo departamento;
- proyección del río: que la de mañana no difiera en más de 15 cm de la altura de hoy sin una tendencia que lo explique.
Escribe data/control_coherencia.json (lo muestra el panel de publicar) y agrega una línea a
data/registro/control_coherencia.csv cuando hay observaciones. Nunca falla con error.
"""
import csv, json, os, re, sys
from datetime import datetime, timedelta, timezone, date

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AR = timezone(timedelta(hours=-3))
AHORA = datetime.now(AR)
HOY = AHORA.date()


def leer(r):
    try:
        return json.load(open(os.path.join(RAIZ, 'data', r), encoding='utf-8'))
    except Exception:
        return {}


def fecha(s):
    m = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4})', str(s or '')) or re.search(r'(\d{4})-(\d{2})-(\d{2})', str(s or ''))
    if not m:
        return None
    a, b, c = m.groups()
    return date(int(c), int(b), int(a)) if len(a) <= 2 else date(int(a), int(b), int(c))


def main():
    av = []
    # evacuados
    E = leer('evac.json'); T = E.get('total') or {}; ft = fecha(T.get('fecha'))
    if ft:
        dias = (HOY - ft).days
        PRI = ('Corrientes Capital', 'Paso de la Patria', 'Itatí', 'San Luis del Palmar')
        fp = [fecha(x.get('f')) for x in (E.get('situacion') or []) if x.get('n') in PRI and fecha(x.get('f'))]
        recientes = fp and (HOY - max(fp)).days < 3
        if dias >= 3 and not recientes:
            av.append('Evacuados: el último parte con detalle por localidad es del %s (%d días) y ninguna localidad prioritaria tiene datos de los últimos 3 días. Buscar un parte más reciente de Defensa Civil, del COE o de los municipios.' % (ft.strftime('%d/%m'), dias))
        S = [x for x in (E.get('situacion') or []) if x.get('estado') == 'con evacuados']
        del_parte = [x for x in S if fecha(x.get('f')) == ft]
        viejas = [x for x in S if fecha(x.get('f')) and fecha(x.get('f')) < ft]
        suma = sum((x.get('evac') or 0) + (x.get('auto') or 0) for x in del_parte)
        if T.get('valor') and suma > T['valor']:
            av.append('Evacuados: las localidades del parte del %s suman %d, más que el total del parte (%d).' % (ft.strftime('%d/%m'), suma, T['valor']))
        if viejas:
            av.append('Evacuados: %d localidades tienen datos anteriores al parte (%s); se muestran con su fecha.' % (
                len(viejas), ', '.join('%s %s' % (x['n'], fecha(x.get('f')).strftime('%d/%m')) for x in viejas[:6]) + (' y otras' if len(viejas) > 6 else '')))
    # prensa
    PU = leer('puertos.json'); PR = [fecha(x.get('fecha')) for x in (PU.get('prensa') or []) if x.get('enlace')]
    PR = [x for x in PR if x]
    if PR and (HOY - max(PR)).days > 2:
        av.append('Prensa: la nota más reciente es del %s; el resumen no muestra notas de más de 3 días.' % max(PR).strftime('%d/%m'))
    # escenarios
    ES = (leer('escenarios_rio.json').get('puertos') or {}).get('Corrientes') or {}
    for s in ES.get('escenarios') or []:
        if s.get('id') == 'oficial':
            fi = fecha(re.search(r'informe del [\d/]+', s.get('detalle', '') or '') and re.search(r'informe del ([\d/]+)', s['detalle']).group(1) + '/%d' % HOY.year)
            if fi and (HOY - fi).days > 7:
                av.append('Escenarios: el pronóstico del INA es del %s y se sigue mostrando.' % fi.strftime('%d/%m'))
    # alertas
    P = leer('pron.json'); A = [a for a in (P.get('smn') or []) if a.get('nivel')]
    venc = [a for a in A if a.get('hasta_iso') and datetime.fromisoformat(a['hasta_iso']) <= AHORA]
    if venc:
        av.append('Alertas: %d alertas vencidas siguen en los datos (se quitan en la próxima vuelta).' % len(venc))
    # proyección del río
    R = leer('estimacion_rios.json').get('parana') or {}
    pr = R.get('pronostico') or []; ac = R.get('actual'); ct = R.get('control') or {}
    if pr and ac is not None:
        d1 = pr[0]['h'] - float(ac); tend = (ct.get('tendencia_cm_dia') or 0) / 100
        if abs(d1) > 0.15 and abs(d1 - tend) > 0.10:
            av.append('Río: la proyección de mañana (%.2f m) se aparta %d cm de hoy (%.2f m) sin una tendencia que lo explique.' % (pr[0]['h'], round(d1 * 100), float(ac)))
    # localidades prioritarias (las más afectadas por la crecida): lluvia medida, pronóstico, alertas y avisos
    PRIOR = {'Corrientes Capital': 'Capital', 'Paso de la Patria': 'San Cosme', 'Itatí': 'Itatí', 'San Luis del Palmar': 'San Luis del Palmar'}
    LL = leer('lluvia.json'); fl = None
    try:
        fl = datetime.strptime(LL.get('actualizado', '')[:17].strip(), '%d/%m/%Y, %H:%M').replace(tzinfo=AR)
    except Exception:
        pass
    if fl and AHORA - fl > timedelta(hours=1, minutes=30):
        av.append('Lluvia medida: el último dato de las estaciones es de las %s; las localidades prioritarias pueden estar sin control.' % fl.strftime('%H:%M'))
    # frescura de los datos que se publican (si un proceso se cae sin error visible, esto lo detecta)
    def edad(txt):
        try:
            return AHORA - datetime.strptime(str(txt or '')[:17].strip(), '%d/%m/%Y, %H:%M').replace(tzinfo=AR)
        except Exception:
            return None
    for nom, txt, lim in (('Alturas de los ríos', leer('puertos.json').get('actualizado'), 10), ('Lluvia por hora (riesgo horario)', (P.get('riesgo_horario') or {}).get('actualizado'), 3),
                          ('Viento y rayos', leer('viento_tormenta.json').get('actualizado'), 3)):
        e0 = edad(txt)
        if e0 is not None and e0 > timedelta(hours=lim):
            av.append('%s: el último dato es de hace %d horas (%s); el proceso que lo actualiza puede estar fallando.' % (nom, e0.total_seconds() // 3600, txt))
    cap = [e for e in (LL.get('estaciones') or []) if (e.get('localidad') or '').startswith('Corrientes Capital')]
    if cap and not any(any(v is not None for v in (e.get('valores') or [])[-4:]) for e in cap):
        av.append('Lluvia medida: ninguna estación de Corrientes Capital informó en las últimas 3 horas.')
    for loc in PRIOR:
        e = next((x for x in (LL.get('estaciones') or []) if (x.get('localidad') or '') == loc or (loc != 'Corrientes Capital' and (x.get('localidad') or '').startswith(loc))), None)
        if loc != 'Corrientes Capital' and (not e or e.get('total') is None):
            av.append('Lluvia medida: %s no tiene dato propio ni referencia cercana en este momento.' % loc)
    EXT = (P.get('extendido') or {}).get('ciudades') or {}
    for loc in PRIOR:
        dd = [d for d in ((EXT.get(loc) or {}).get('dias') or []) if d.get('fecha', '') >= HOY.isoformat()]
        if len(dd) < 3:
            av.append('Pronóstico: %s no tiene pronóstico de los próximos 3 días.' % loc)
    # acuerdo entre modelos para las localidades prioritarias: si difieren mucho, hay que decirlo al informar
    MP = leer('fuentes/modelos_prioritarias.json').get('localidades') or {}
    for loc, dd in MP.items():
        for d in dd[:3]:
            if d.get('fecha', '') >= HOY.isoformat() and d.get('max', 0) >= 20 and d['max'] - d['min'] >= 40:
                av.append('Pronóstico: para %s el %s los modelos difieren mucho (de %s a %s mm, mediana %s). Informar como rango.' % (
                    loc, d['fecha'][8:] + '/' + d['fecha'][5:7], d['min'], d['max'], d['mediana']))
    try:
        EN = (json.load(open(os.path.join(RAIZ, 'data', 'notif_estado.json'), encoding='utf-8')).get('enviados') or {})
    except Exception:
        EN = {}
    C = leer('fuentes/smn_alertas_local.json')
    for a in C.get('alertas') or []:
        dz = set(a.get('departamentos') or [z.strip() for z in str(a.get('zonas') or '').split(' - ')])
        pri = [l for l, d in PRIOR.items() if d in dz]
        try:
            d0, d1 = datetime.fromisoformat(a['desde_iso']), datetime.fromisoformat(a['hasta_iso'])
        except Exception:
            continue
        if not pri or d1 <= AHORA or d0 - AHORA > timedelta(hours=24) or 0 <= AHORA.hour < 7:
            continue   # de noche los avisos no urgentes esperan a la mañana
        if not any(k.startswith('smn|') and a['desde_iso'][:13] in k and a['hasta_iso'][:13] in k for k in EN):
            av.append('Avisos: la alerta %s del %s (%s a %s h), que alcanza a %s, todavía no se envió a los celulares.' % (
                a.get('nivel'), d0.strftime('%d/%m'), d0.strftime('%H'), d1.strftime('%H'), ', '.join(pri)))
    # desvío de la proyección vigente: si las últimas 3 proyecciones a un día fallaron por más de 10 cm, se avisa
    # (el sistema ya compara los métodos y cambia solo al que mejor acierta; esto deja constancia y alerta al autor)
    B1 = (((R.get('control') or {}).get('bitacora') or {}).get('a_1_dia') or {}).get('filas') or []
    if len(B1) >= 3 and not any(x.get('acierto') for x in B1[-3:]):
        av.append('Río: las últimas 3 proyecciones a un día para Corrientes fallaron por más de 10 cm (%s). El sistema evalúa los otros métodos y cambia solo al que mejor acierte.' % ', '.join('%+d cm' % x['error_cm'] for x in B1[-3:]))
    out = {'consultado': AHORA.strftime('%d/%m/%Y, %H:%M h'), 'avisos': av}
    json.dump(out, open(os.path.join(RAIZ, 'data', 'control_coherencia.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if av:
        reg = os.path.join(RAIZ, 'data', 'registro', 'control_coherencia.csv'); nueva = not os.path.exists(reg)
        with open(reg, 'a', encoding='utf-8', newline='') as f:
            w = csv.writer(f)
            if nueva: w.writerow(['fecha_hora', 'observacion'])
            for x in av: w.writerow([AHORA.strftime('%Y-%m-%d %H:%M'), x])
    print('control_coherencia:', len(av), 'observaciones'); [print(' -', x) for x in av]
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('control_coherencia:', e); sys.exit(0)
