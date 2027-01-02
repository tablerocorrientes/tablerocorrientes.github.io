"""El camino del agua: cálculos del tablero para el gráfico interactivo de los ríos Paraná y Uruguay.
Para cada puerto, con las lecturas oficiales guardadas en data/hist.json:
1. demora medida entre puertos vecinos (el día en que más se parecen los cambios diarios);
2. comparación honesta de la proyección del tablero contra dos métodos simples ("igual que hoy" y "sigue al ritmo de 3 días");
3. fecha estimada en que bajaría de la evacuación, con rango, solo si el río ya baja;
4. altura deducida (no medida) cuando un puerto quedó sin lectura y su vecino sí tiene, solo si la prueba con el pasado da error chico.
Nada de esto es oficial: es inferencia estadística del tablero y se publica como tal."""
import json, os, datetime as dt
from zoneinfo import ZoneInfo
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AR = ZoneInfo('America/Argentina/Buenos_Aires')
def cargar(n):
    try: return json.load(open(os.path.join(RAIZ, 'data', n), encoding='utf-8'))
    except Exception: return {}
P, H, E = cargar('puertos.json'), cargar('hist.json'), cargar('escenarios_rio.json')
ORDEN = {'Paraná': ['Ituzaingó', 'Itá Ibaté', 'Itatí', 'Paso de la Patria', 'Corrientes', 'Empedrado', 'Bella Vista', 'Goya', 'Esquina'],
         'Uruguay': ['Garruchos', 'Santo Tomé', 'Alvear', 'La Cruz', 'Yapeyú', 'Paso de los Libres', 'Bonpland', 'Monte Caseros']}
ahora = dt.datetime.now(AR)

def diaria(rio, pu):
    s = next((x for x in H.get('series', []) if x.get('rio') == rio and x.get('puerto') == pu), None)
    por = {}
    for le in (s or {}).get('lecturas', []):
        if isinstance(le, list) and len(le) > 1 and isinstance(le[1], (int, float)):
            d = le[0][:10]
            if d not in por or le[0] > por[d][0]: por[d] = (le[0], le[1])
    return {d: v[1] for d, v in por.items()}

def cambios(ser):
    ds = sorted(ser); out = {}
    for a, b in zip(ds, ds[1:]):
        if (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days == 1: out[b] = ser[b] - ser[a]
    return out

def corr(x, y):
    n = len(x)
    if n < 8: return None
    mx, my = sum(x) / n, sum(y) / n
    sx = sum((a - mx) ** 2 for a in x) ** .5; sy = sum((b - my) ** 2 for b in y) ** .5
    return None if sx == 0 or sy == 0 else sum((a - mx) * (b - my) for a, b in zip(x, y)) / (sx * sy)

def demora(arriba, abajo):
    """Día de atraso (0 a 6) con el que los cambios del puerto de abajo más se parecen a los de arriba, últimos 90 días."""
    ca, cb = cambios(arriba), cambios(abajo); mejor = None
    for lag in range(0, 7):
        pares = [(ca[d], cb[(dt.date.fromisoformat(d) + dt.timedelta(days=lag)).isoformat()]) for d in ca
                 if (dt.date.fromisoformat(d) + dt.timedelta(days=lag)).isoformat() in cb]
        pares = pares[-90:]
        r = corr([p[0] for p in pares], [p[1] for p in pares])
        if r is not None and (mejor is None or r > mejor[1]): mejor = (lag, r, len(pares))
    return None if not mejor or mejor[1] < 0.3 else {'dias': mejor[0], 'parecido': round(mejor[1], 2), 'dias_comparados': mejor[2]}

import csv
REG = {}
try:
    for r in csv.DictReader(open(os.path.join(RAIZ, 'data', 'registro', 'escenarios_rio.csv'), encoding='utf-8')):
        if r['escenario'] == 'base': REG.setdefault(r['puerto'], []).append(r)
except Exception: pass

def justa(pu, ser):
    """Misma prueba para los tres: cada proyección base que el tablero registró, contra 'igual que hoy' y 'ritmo de 3 días'
    calculados el mismo día de emisión y para la misma fecha. Últimos 60 casos."""
    et, ep, er, ac = [], [], [], 0
    hoy = ahora.date().isoformat()
    for r in REG.get(pu, []):
        fo, em = r['fecha_objetivo'], r['emitido']
        if fo >= hoy or fo not in ser: continue
        d0 = dt.date.fromisoformat(em) - dt.timedelta(days=1); d0s = d0.isoformat(); d3 = (d0 - dt.timedelta(days=3)).isoformat()
        if d0s not in ser or d3 not in ser: continue
        n = (dt.date.fromisoformat(fo) - d0).days
        real = ser[fo]; est = float(r['h_estimada']); mg = max(float(r['margen_m'] or 0), 0.1)
        et.append(abs(est - real)); ep.append(abs(ser[d0s] - real)); er.append(abs(ser[d0s] + (ser[d0s] - ser[d3]) / 3 * n - real))
        ac += abs(est - real) <= mg
    et, ep, er = et[-60:], ep[-60:], er[-60:]
    if len(et) < 8: return {'casos': len(et)}
    m = lambda L: round(sum(L) / len(L) * 100)
    t, p_, q = m(et), m(ep), m(er)
    return {'casos': len(et), 'tablero_cm': t, 'igual_que_hoy_cm': p_, 'ritmo_3_dias_cm': q,
            'veredicto': 'gana' if t < min(p_, q) else ('empata' if t == min(p_, q) else 'pierde')}

def simples(ser, h):
    """Error medio (cm) a h días de 'igual que hoy' y de 'sigue al ritmo de los últimos 3 días', últimos 30 casos."""
    ds = sorted(ser); ep, et = [], []
    for d in ds:
        d0 = dt.date.fromisoformat(d); dh = (d0 + dt.timedelta(days=h)).isoformat(); d3 = (d0 - dt.timedelta(days=3)).isoformat()
        if dh in ser:
            ep.append(abs(ser[dh] - ser[d]))
            if d3 in ser: et.append(abs(ser[dh] - (ser[d] + (ser[d] - ser[d3]) / 3 * h)))
    ep, et = ep[-30:], et[-30:]
    f = lambda L: round(sum(L) / len(L) * 100) if len(L) >= 8 else None
    return {'igual_que_hoy_cm': f(ep), 'ritmo_3_dias_cm': f(et), 'casos': min(len(ep), len(et))}

def bajada(ser, evac):
    ds = sorted(ser)
    if len(ds) < 8: return None
    hoy = ds[-1]; h0 = ser[hoy]
    def ritmo(n):
        d = (dt.date.fromisoformat(hoy) - dt.timedelta(days=n)).isoformat()
        return (h0 - ser[d]) / n if d in ser else None
    r3, r7 = ritmo(3), ritmo(7)
    if h0 < evac: return {'estado': 'debajo', 'texto': 'Ya está por debajo de la evacuación.'}
    rs = [r for r in (r3, r7) if r is not None]
    if not rs or max(rs) >= -0.005:
        return {'estado': 'sin_bajante', 'texto': 'Todavía no baja de forma sostenida: no se puede estimar una fecha.'}
    rap, len_ = min(rs), max(rs)  # más rápido (más negativo) y más lento
    f = lambda r: None if r >= -0.005 else (dt.date.fromisoformat(hoy) + dt.timedelta(days=int((h0 - evac) / -r + 0.999)))
    a, b = f(rap), f(len_)
    if a and (a - dt.date.fromisoformat(hoy)).days > 120: return {'estado': 'lejos', 'texto': 'Al ritmo actual tardaría más de cuatro meses: no se da fecha.'}
    return {'estado': 'bajante', 'desde': a.isoformat() if a else None, 'hasta': b.isoformat() if b and (b - dt.date.fromisoformat(hoy)).days <= 120 else None,
            'ritmo_cm_dia': [round(rap * 100, 1), round(len_ * 100, 1)],
            'texto': 'Si sigue bajando al ritmo de los últimos 3 a 7 días. Es una cuenta simple, sin lluvia ni represas: todavía no tiene porcentaje de acierto probado.'}

def registro(s):
    try: return dt.datetime.strptime(s[:18], '%d/%m/%Y, %H:%M').replace(tzinfo=AR)
    except Exception: return None

def deducir(rio, pu, it, series, vecinos):
    """Si el puerto quedó sin lectura (más de 24 h) y un vecino tiene lectura más nueva, deduce la altura con la relación
    entre sus cambios diarios. Se prueba con el pasado: solo se publica si el error medio a 1 y 2 días es de 6 cm o menos."""
    r = registro(it.get('registro', ''))
    if not r or (ahora - r).total_seconds() < 12 * 3600: return None
    mejor = None
    for v in vecinos:
        vi = next((x for x in P.get('puertos' if rio == 'Paraná' else 'puertos_uruguay', []) if x['puerto'] == v), None)
        rv = registro((vi or {}).get('registro', ''))
        if not rv or rv <= r + dt.timedelta(hours=6): continue
        a, b = cambios(series[v]), cambios(series[pu]); com = sorted(set(a) & set(b))[-60:]
        if len(com) < 12: continue
        sxx = sum(a[d] ** 2 for d in com)
        if sxx == 0: continue
        k = sum(a[d] * b[d] for d in com) / sxx
        err = []
        for d in com[-30:]:
            d0 = dt.date.fromisoformat(d)
            for hh in (1, 2):
                dp, dv = (d0 - dt.timedelta(days=hh)).isoformat(), d
                if dp in series[pu] and dp in series[v] and dv in series[pu]:
                    err.append(abs(series[pu][dp] + k * (series[v][dv] - series[v][dp]) - series[pu][dv]))
        if len(err) < 10: continue
        mae = sum(err) / len(err)
        if mae <= 0.06 and (mejor is None or mae < mejor['error_cm'] / 100):
            dv_ult = vi['altura'] - (series[v].get(r.date().isoformat(), vi['altura']))
            mejor = {'altura': round(it['altura'] + k * dv_ult, 2), 'desde': v, 'relacion': round(k, 2), 'error_cm': round(mae * 100),
                     'hasta': vi['registro'], 'texto': f"Deducido, no medido: {pu} no publica lectura desde el {it['registro']}. "
                     f"Se calcula con el cambio de {v} desde entonces (relación {round(k, 2)}), con un error medio de {round(mae * 100)} cm al probarlo con el pasado."}
    return mejor

out = {'actualizado': ahora.strftime('%d/%m/%Y, %H:%M h'), 'nota': 'Inferencias estadísticas del Tablero Ciudadano con lecturas oficiales. No reemplazan los partes de Prefectura, el INA ni Defensa Civil.', 'rios': {}}
for rio, lista in ORDEN.items():
    clave = 'puertos' if rio == 'Paraná' else 'puertos_uruguay'
    series = {pu: diaria(rio, pu) for pu in lista}
    res = {}
    for i, pu in enumerate(lista):
        it = next((x for x in P.get(clave, []) if x['puerto'] == pu), None)
        if not it: continue
        ser = series[pu]; esc = ((E.get('puertos') or {}).get(pu) or {}) if rio == 'Paraná' else {}
        base = next((s for s in esc.get('escenarios', []) if s.get('id') == 'base'), None)
        h = len(base.get('pron', [])) if base and base.get('pron') else 3
        comp = justa(pu, ser) if rio == 'Paraná' else simples(ser, 3)
        vec = [lista[j] for j in (i - 1, i + 1) if 0 <= j < len(lista)]
        res[pu] = {'demora_desde_arriba': demora(series[lista[i - 1]], ser) if i > 0 else None, 'arriba': lista[i - 1] if i > 0 else None,
                   'comparacion': comp, 'bajada': bajada(ser, it['evacuacion']), 'deducido': deducir(rio, pu, it, series, vec)}
    out['rios'][rio] = res
json.dump(out, open(os.path.join(RAIZ, 'data', 'camino_agua.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('Camino del agua:', {r: len(v) for r, v in out['rios'].items()}, '| deducidos:', [p for r in out['rios'].values() for p, x in r.items() if x['deducido']])
