"""Ranking de crecidas por puerto: compara el máximo de la crecida actual (desde el 01/10/2026, datos de
Prefectura en data/registro/rios.csv y data/puertos.json) con los picos de otros Niños y crecidas
(data/nino.json, picos_por_puerto). Escribe data/cotas_ranking.json y agrega a
data/registro/cotas_superadas.csv cada marca histórica superada (nunca borra filas)."""
import csv, json, os, datetime
DESDE = '2026-10-01'
TZ = datetime.timezone(datetime.timedelta(hours=-3))
ahora = datetime.datetime.now(TZ)
N = json.load(open('data/nino.json', encoding='utf-8'))
PP = N.get('picos_por_puerto') or {}
mx = {}
def pon(p, h, f, rio=''):
    if h is None: return
    if p not in mx or h > mx[p]['h']: mx[p] = {'h': round(h, 2), 'fecha': f, 'rio': rio or mx.get(p, {}).get('rio', '')}
SER = {}
for r in csv.DictReader(open('data/registro/rios.csv', encoding='utf-8')):
    if r['fecha_hora'][:10] < DESDE: continue
    try: SER.setdefault(r['puerto'], []).append((r['fecha_hora'], float(r['altura_m']), r['rio']))
    except ValueError: pass
ULT = {}
VAL = {}
for p, L in SER.items():   # descarta lecturas aisladas (errores de carga): deben coincidir, ±40 cm, con la mediana de las vecinas
    L.sort()
    for i, (f, h, rio) in enumerate(L):
        V = sorted(x[1] for x in L[max(0, i - 3):i] + L[i + 1:i + 4])
        if V and abs(h - V[len(V) // 2]) > 0.4: continue
        pon(p, h, f[:10], rio); ULT[p] = h; VAL.setdefault(p, []).append((f, h))
P = json.load(open('data/puertos.json', encoding='utf-8'))
alt = {}
for lista, rio in ((P.get('puertos') or [], 'Paraná'), (P.get('puertos_uruguay') or [], 'Uruguay')):
    for x in lista:
        try: h = float(x.get('altura'))
        except (TypeError, ValueError): continue
        alt[x['puerto']] = {'h': h, 'alerta': x.get('alerta'), 'evacuacion': x.get('evacuacion'), 'rio': rio}
        if x['puerto'] not in ULT or abs(h - ULT[x['puerto']]) <= 0.4: pon(x['puerto'], h, ahora.strftime('%Y-%m-%d'), rio)
reg = 'data/registro/cotas_superadas.csv'
ya = set()
if os.path.exists(reg):
    for r in csv.DictReader(open(reg, encoding='utf-8')): ya.add((r['puerto'], r['marca_anio']))
nuevas = []
out = []
for p, m in sorted(mx.items(), key=lambda kv: (kv[0] != 'Corrientes', kv[1]['rio'] != 'Paraná', kv[0])):
    hist = sorted(PP.get(p, []), key=lambda x: -x['h'])
    filas = [{'evento': x['a'], 'h': x['h'], 'actual': False} for x in hist] + [{'evento': '2026-27 (actual)', 'h': m['h'], 'fecha': m['fecha'], 'actual': True}]
    filas.sort(key=lambda x: -x['h'])
    pos = [i for i, f in enumerate(filas) if f['actual']][0] + 1
    sup = [x for x in hist if m['h'] > x['h']]
    for x in sup:
        if (p, x['a']) not in ya:   # primera lectura válida que superó esa marca
            pri = next(((f, h) for f, h in VAL.get(p, []) if h > x['h']), (m['fecha'], m['h']))
            nuevas.append([p, m['rio'], x['a'], x['h'], pri[1], pri[0][:16].replace('T', ' '), ahora.strftime('%Y-%m-%d %H:%M')])
    rec = hist[0] if hist else None
    out.append({'puerto': p, 'rio': m['rio'], 'maximo_actual': m['h'], 'fecha_maximo': m['fecha'], 'altura_hoy': alt.get(p, {}).get('h'),
                'posicion': pos if hist else None, 'de': len(filas) if hist else None, 'ranking': filas if hist else [],
                'record': {'anio': rec['a'], 'h': rec['h']} if rec else None, 'falta_record_m': round(rec['h'] - m['h'], 2) if rec else None,
                'supero': [x['a'] for x in sup], 'evacuacion': alt.get(p, {}).get('evacuacion')})
if nuevas:
    nuevo = not os.path.exists(reg)
    with open(reg, 'a', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        if nuevo: w.writerow(['puerto', 'rio', 'marca_anio', 'marca_m', 'altura_que_la_supero_m', 'fecha_hora', 'registrado'])
        w.writerows(nuevas)
hechos = []
if os.path.exists(reg):
    hechos = list(csv.DictReader(open(reg, encoding='utf-8')))
json.dump({'actualizado': ahora.strftime('%d/%m/%Y, %H:%M h'), 'desde': DESDE, 'puertos': out, 'superadas': hechos,
           'fuente': N.get('picos_fuente', ''), 'nota': 'Máximo de la crecida actual según las lecturas de Prefectura desde el 01/10/2026. Los picos de otros años son los publicados; en los puertos sin dato histórico publicado solo se muestra el máximo actual.'},
          open('data/cotas_ranking.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(out), 'puertos;', len(nuevas), 'marcas nuevas superadas')
