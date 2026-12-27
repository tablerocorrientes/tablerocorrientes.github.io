#!/usr/bin/env python3
"""Total provincial de evacuados, automático y sin intervención de las tareas de Claude.

Defensa Civil de Corrientes no publica un parte propio: el total llega a través de la prensa. Este script busca
las notas de las últimas 48 horas, toma el número de "personas evacuadas y autoevacuadas" de la provincia de
Corrientes y, si es un informe más nuevo que el publicado en data/evac.json, lo actualiza (total, serie y fuente).

Solo acepta cifras oficiales: el número tiene que estar atribuido a Defensa Civil de Corrientes, su director o el
COE provincial, y ser razonable frente al anterior (entre 70 % y 300 %), salvo que lo publiquen dos medios o más.
Las cifras redondas y las dichas por funcionarios políticos (gobernador, ministros, intendentes) sin atribuirlas a
Defensa Civil (por ejemplo, las "unas 2.000 personas" del gobernador) son declaraciones a verificar: no reemplazan
el total con detalle por localidad, se guardan aparte en total.declaracion, con fecha y fuente.
Descarta las notas del Chaco y de otras provincias. No hace commit.
"""
import json, os, re, sys, unicodedata
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import eby_auto as E   # reutiliza la búsqueda de noticias (Bing y Google Noticias)

P = os.path.join(E.RAIZ, 'data', 'evac.json')
CONSULTAS = ['Corrientes evacuados autoevacuados Defensa Civil', 'Corrientes evacuados crecida Paraná provincia',
             'Lovinson evacuados Corrientes']
NUM = re.compile(r'(\d{1,2}(?:[.\s]\d{3})|\d{3,5})\s+(?:los\s+|las\s+)?(?:personas\s+)?(?:entre\s+)?(?:evacuad|autoevacuad|desplazad|afectad)', re.I)


def norm(s):
    return unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()


def candidatos():
    E.CONSULTAS = CONSULTAS
    E.ES_EBY = re.compile(r'corrientes', re.I)
    E.ES_INFORME = re.compile(r'evacuad|autoevacuad', re.I)
    out = []
    for n in E.notas():
        t = n['titulo'] + ' . ' + n['desc']
        tn = norm(t)
        if 'chaco' in norm(n['titulo']) or 'formosa' in norm(n['titulo']) or 'misiones' in norm(n['titulo']):
            continue   # nota de otra provincia
        if not re.search(r'provincia|municipios|toda corrientes|en corrientes', tn):
            continue   # sin señal de que sea el total provincial
        for m in NUM.finditer(t):
            v = int(re.sub(r'\D', '', m.group(1)))
            ctx = norm(t[max(0, m.start() - 120): m.end() + 120])
            if v < 100 or v > 50000:
                continue
            if re.search(r'capital|itati|paso de la patria|ituzaingo|goya|san luis|chaco|resistencia|familias', ctx) and 'provincia' not in ctx:
                continue   # número de una localidad, no del total provincial
            out.append({'v': v, 'medio': n['medio'] or n['fuente'], 'enlace': n['enlace'], 'fecha': n['fecha'],
                        # cifra redonda o dicha por un funcionario político (gobernador, ministro, intendente) sin atribuirla a
                        # Defensa Civil: es una declaración a verificar, nunca reemplaza un total oficial
                        'gob': v % 500 == 0 or (bool(re.search(r'gobernador|valdes|ministr|intendente|vicegobernador|karina|milei', ctx)) and not re.search(r'defensa civil|lovinson|lovison|coe\b', ctx)),
                        'quien': 'el gobernador' if re.search(r'gobernador|valdes', ctx + ' ' + tn) else 'la prensa',
                        'dc': bool(re.search(r'defensa civil|lovinson|lovison|coe\b', ctx + ' ' + tn))})
    return out


def declaracion(D, tot, L):
    if not L:
        return
    v0 = tot.get('valor') or 0
    L = [x for x in L if not v0 or 0.5 * v0 <= x['v'] <= 3 * v0]   # descarta cifras de otra zona o de otro tipo
    if not L:
        return
    L = sorted(L, key=lambda x: (x['fecha'], x['quien'] == 'el gobernador'), reverse=True)
    x = L[0]; fs = x['fecha'].strftime('%d/%m/%Y'); ant = tot.get('declaracion') or {}
    if ant.get('fecha') == fs:
        return
    tot['declaracion'] = {'fecha': fs, 'valor': x['v'], 'quien': x['quien'], 'medio': x['medio'], 'enlace': x['enlace']}
    D['total'] = tot
    json.dump(D, open(P, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('evacuados: cifra redonda del gobernador guardada aparte (%d, %s)' % (x['v'], fs))


def main():
    try:
        D = json.load(open(P, encoding='utf-8'))
    except Exception as e:
        print('evacuados: no se pudo leer evac.json', e); return
    tot = D.get('total') or {}
    try:
        f_act = datetime.strptime(tot.get('fecha', '01/01/2000'), '%d/%m/%Y').replace(tzinfo=E.ART)
    except Exception:
        f_act = datetime(2000, 1, 1, tzinfo=E.ART)
    v_act = tot.get('valor') or 0
    C = [c for c in candidatos() if c['fecha'].date() >= f_act.date() and c['v'] != v_act]
    if not C:
        print('evacuados: sin un total provincial nuevo en la prensa'); return
    declaracion(D, tot, [c for c in C if c['gob']])
    C = [c for c in C if not c['gob']]
    por = {}
    for c in C:
        por.setdefault(c['v'], []).append(c)
    elegido = None
    for v, L in sorted(por.items(), key=lambda kv: max(x['fecha'] for x in kv[1]), reverse=True):
        medios = {norm(x['medio']) for x in L}
        # solo fuentes oficiales: el número tiene que estar atribuido a Defensa Civil, su director o el COE; que varios
        # medios repitan una cifra sin esa atribución no la vuelve oficial
        dc = any(x['dc'] for x in L)
        if dc and (len(medios) >= 2 or not v_act or 0.7 * v_act <= v <= 3 * v_act):
            elegido = (v, sorted(L, key=lambda x: x['fecha'], reverse=True)); break
    if not elegido:
        print('evacuados: candidatos sin confirmar', {v: len(L) for v, L in por.items()}); return
    v, L = elegido
    f = L[0]['fecha']
    if f.date() < f_act.date() or (f.date() == f_act.date() and v < v_act and len({norm(x['medio']) for x in L}) < 2):
        print('evacuados: el candidato no es más nuevo que el publicado'); return
    medios = []
    for x in L:
        if x['medio'] not in medios:
            medios.append(x['medio'])
    fs = f.strftime('%d/%m/%Y')
    D['total'] = {'fecha': fs, 'valor': v,
                  'texto': '%s personas evacuadas y autoevacuadas en la provincia, según Defensa Civil de Corrientes (%s), dato difundido por %s'
                           % (format(v, ',').replace(',', '.'), f.strftime('%d/%m'), ', '.join(medios[:3])),
                  'enlace': L[0]['enlace'], 'automatico': True}
    serie = [x for x in D.get('serie', []) if x.get('f') != f.strftime('%d/%m')]
    serie.append({'f': f.strftime('%d/%m'), 'v': v})
    D['serie'] = serie
    prev = '%s (%s personas)' % (tot.get('fecha', ''), format(v_act, ',').replace(',', '.')) if v_act else ''
    D['fuente'] = ('Defensa Civil de Corrientes. Último informe: %s (%s personas evacuadas y autoevacuadas), difundido por %s. '
                   'Informe anterior: %s. Historial completo en la tabla de localidades.') % (fs, format(v, ',').replace(',', '.'), ', '.join(medios[:3]), prev)
    D['actualizado'] = datetime.now(E.ART).strftime('%d/%m/%Y, %H:%M h')
    json.dump(D, open(P, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('evacuados: nuevo total provincial %d (%s), fuentes: %s' % (v, fs, ', '.join(medios)))


def lluvia_candidatos():
    """Evacuados por LLUVIA (temporal, tormenta, anegamientos): el código no puede atribuir con seguridad cifras a
    localidades y barrios, así que solo junta las notas candidatas de las últimas 48 horas en
    data/fuentes/evacuados_lluvia.json, para que las tareas D y A las lean, las verifiquen y las carguen por
    localidad y zona con "causa": "lluvia" (o "río y lluvia")."""
    E.CONSULTAS = ['Corrientes evacuados lluvia', 'Corrientes familias evacuadas temporal', 'Corrientes anegamientos evacuados tormenta',
                   'Corrientes familias asistidas lluvia Defensa Civil']
    E.ES_EBY = re.compile(r'corrientes', re.I)
    E.ES_INFORME = re.compile(r'evacuad|asistid|anegad|inundad', re.I)
    out, vistos = [], set()
    for n in E.notas():
        t = n['titulo'] + ' . ' + n['desc']
        tn = norm(t)
        if not re.search(r'lluvia|temporal|tormenta|precipitac|agua caida|chaparr', tn):
            continue
        if re.search(r'chaco|formosa|misiones|entre rios|santa fe', norm(n['titulo'])):
            continue
        k = n['enlace'].split('?')[0]
        if k in vistos:
            continue
        vistos.add(k)
        nums = sorted({int(re.sub(r'\D', '', m.group(1))) for m in re.finditer(r'(\d{1,2}(?:[.\s]\d{3})|\d{1,5})\s+(?:las\s+|los\s+)?(?:personas|familias|vecinos|evacuad|autoevacuad)', t, re.I)})
        out.append({'fecha': n['fecha'].strftime('%d/%m/%Y, %H:%M h'), 'medio': n['medio'], 'titulo': n['titulo'], 'enlace': n['enlace'], 'cifras': nums, 'extracto': n['desc'][:400]})
    D = {'actualizado': datetime.now(E.ART).strftime('%d/%m/%Y, %H:%M h'), 'nota': 'Notas candidatas sobre evacuados o asistidos por lluvia, sin verificar. Las tareas D y A las verifican y cargan por localidad y zona.', 'notas': out}
    try:
        json.dump(D, open(os.path.join(E.RAIZ, 'data', 'fuentes', 'evacuados_lluvia.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except Exception as e:
        print('evacuados por lluvia: no se pudo guardar', e)
    print('evacuados por lluvia: %d notas candidatas' % len(out))


if __name__ == '__main__':
    main()
    try:
        lluvia_candidatos()
    except Exception as e:
        print('evacuados por lluvia: error', e)
