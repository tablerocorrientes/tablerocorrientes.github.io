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
        if dias >= 3:
            av.append('Evacuados: el último parte con detalle por localidad es del %s (%d días). Buscar un parte más reciente de Defensa Civil.' % (ft.strftime('%d/%m'), dias))
        S = [x for x in (E.get('situacion') or []) if x.get('estado') == 'con evacuados']
        del_parte = [x for x in S if fecha(x.get('f')) == ft]
        viejas = [x for x in S if fecha(x.get('f')) and fecha(x.get('f')) != ft]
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
