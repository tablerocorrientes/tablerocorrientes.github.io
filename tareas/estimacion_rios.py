"""Estimación propia del tablero: cuánto puede crecer el Paraná en Corrientes y el Uruguay en Paso de los Libres.

Lee el reporte diario del INA (caudal de Yacyretá, Itaipú, Iguazú; alturas de Puerto Pilcomayo, Santo Tomé,
Paso de los Libres y Corrientes), guarda la serie en data/registro/ina_caudales.csv y ajusta un patrón común
con las crecidas ya ocurridas:
  - Paraná: la altura en Corrientes sigue a la descarga de Yacyretá y al río Paraguay (Puerto Pilcomayo)
    con unos 6 días de demora.
  - Uruguay: Paso de los Libres sigue a Santo Tomé con unos 2 días de demora.
Escribe data/estimacion_rios.json. Es una estimación estadística, no un pronóstico oficial.
"""
import csv, datetime as dt, io, json, math, os, re, sys, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV = os.path.join(RAIZ, 'data', 'registro', 'ina_caudales.csv')
SAL = os.path.join(RAIZ, 'data', 'estimacion_rios.json')
COLS = ['fecha', 'itaipu', 'iguazu', 'confluencia', 'yac_afl', 'yac_efl', 'corrientes', 'pilcomayo', 'san_javier', 'santo_tome', 'paso_libres']
PAT = {'itaipu': r'Represa Itaip', 'iguazu': r'^\s*Andresito', 'confluencia': r'^\s*Confluencia', 'yac_afl': r'Yacyret. afluente',
       'yac_efl': r'Yacyret. efluente', 'corrientes': r'^\s*Corrientes\s+Paran', 'pilcomayo': r'Puerto Pilcomayo',
       'san_javier': r'^\s*San Javier\s+Uruguay', 'santo_tome': r'^\s*Santo Tom.\s+Uruguay', 'paso_libres': r'^\s*Paso de los Libres\s+Uruguay'}
URLS = ['https://alerta.ina.gob.ar/a5/diario/pdf/reporte_diario_{}.pdf', 'https://alerta.ina.gob.ar/ina/06-INFORMES/diario/pdf/reporte_diario_{}.pdf']
LAG_P, LAG_U = 6, 2


def num(v):
    return float(v.replace('.', '').replace(',', '.')) if ',' in v else float(v)


def leer_pdf(fecha):
    try:
        from pypdf import PdfReader
    except Exception:
        return None
    for u in URLS:
        try:
            with urllib.request.urlopen(urllib.request.Request(u.format(fecha), headers={'User-Agent': 'Mozilla/5.0'}), timeout=40) as r:
                b = r.read()
            t = '\n'.join(p.extract_text() or '' for p in PdfReader(io.BytesIO(b)).pages)
        except Exception:
            continue
        fila = {'fecha': str(fecha)}
        for l in t.splitlines():
            for k, p in PAT.items():
                if k in fila or not re.search(p, l):
                    continue
                m = re.search(r'(Paran\S*|Iguaz\S*|Uruguay|Paraguay)\s+([\d.,]+)', l)
                if m:
                    try:
                        fila[k] = num(m.group(2))
                    except ValueError:
                        pass
        return fila if len(fila) > 3 else None
    return None


def cargar():
    F = {}
    if os.path.exists(CSV):
        for r in csv.DictReader(open(CSV, encoding='utf-8')):
            F[r['fecha']] = {k: (float(v) if v not in ('', None) and k != 'fecha' else v) for k, v in r.items()}
    return F


def guardar(F):
    with open(CSV, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for d in sorted(F):
            w.writerow({k: F[d].get(k, '') for k in COLS})


def serie(F, k, dias):
    x = [F.get(str(d), {}).get(k) for d in dias]
    x = [v if isinstance(v, float) else None for v in x]
    idx = [i for i, v in enumerate(x) if v is not None]
    if len(idx) < 2:
        return None
    out = []
    for i in range(len(x)):
        if x[i] is not None:
            out.append(x[i]); continue
        a = max([j for j in idx if j < i], default=None); b = min([j for j in idx if j > i], default=None)
        if a is None: out.append(x[b])
        elif b is None: out.append(x[a])
        else: out.append(x[a] + (x[b] - x[a]) * (i - a) / (b - a))
    return out


def mco(X, y):
    """Mínimos cuadrados con ecuaciones normales (sin numpy)."""
    n = len(X[0]); A = [[sum(r[i] * r[j] for r in X) for j in range(n)] for i in range(n)]; c = [sum(r[i] * v for r, v in zip(X, y)) for i in range(n)]
    for i in range(n):
        p = max(range(i, n), key=lambda k: abs(A[k][i])); A[i], A[p] = A[p], A[i]; c[i], c[p] = c[p], c[i]
        for k in range(i + 1, n):
            f = A[k][i] / A[i][i]
            for j in range(i, n): A[k][j] -= f * A[i][j]
            c[k] -= f * c[i]
    b = [0.0] * n
    for i in reversed(range(n)):
        b[i] = (c[i] - sum(A[i][j] * b[j] for j in range(i + 1, n))) / A[i][i]
    return b


def rmse(e):
    return math.sqrt(sum(v * v for v in e) / len(e)) if e else None


def modelo(y, xs, lag, f, prueba=20):
    n = len(y); I = list(range(lag, n))
    fila = lambda i: [1.0] + [f(x[i - lag]) for x in xs]
    b = mco([fila(i) for i in I], [y[i] for i in I])
    err = [sum(bb * v for bb, v in zip(b, fila(i))) - y[i] for i in I]
    tr = [i for i in I if i < n - prueba]; val = None
    if len(tr) > 25:
        bt = mco([fila(i) for i in tr], [y[i] for i in tr])
        val = rmse([sum(bb * v for bb, v in zip(bt, fila(i))) - y[i] for i in I if i >= n - prueba])
    prono = [sum(bb * v for bb, v in zip(b, [1.0] + [f(x[n - 1 + k - lag]) for x in xs])) for k in range(1, lag + 1)]
    return b, rmse(err), val, prono


def main():
    F = cargar(); hoy = dt.date.today()
    for k in range(12, -1, -1):
        d = hoy - dt.timedelta(k)
        if str(d) in F and F[str(d)].get('yac_efl'):
            continue
        r = leer_pdf(d)
        if r:
            F[str(d)] = r
    if not F:
        print('estimacion_rios: sin datos'); return
    guardar(F)
    d0 = dt.date.fromisoformat(min(F)); d1 = dt.date.fromisoformat(max(F))
    dias = [d0 + dt.timedelta(i) for i in range((d1 - d0).days + 1)]
    S = {k: serie(F, k, dias) for k in COLS[1:]}
    out = {'actualizado': dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), 'datos_hasta': str(d1), 'dias_de_registro': len(dias),
           'aclaracion': 'Estimación estadística del tablero con el patrón de las crecidas de octubre y diciembre de 2026. No es un pronóstico oficial: el pronóstico oficial es el del INA.',
           'fuente_datos': 'Reporte hidrometeorológico diario del INA (caudal de Yacyretá, altura del río Paraguay en Puerto Pilcomayo, Santo Tomé y Paso de los Libres).'}
    try:
        P = json.load(open(os.path.join(RAIZ, 'data', 'puertos.json'), encoding='utf-8'))
        act = {p.get('puerto'): p.get('altura') for p in P.get('puertos', [])}
    except Exception:
        act = {}
    if S['corrientes'] and S['yac_efl'] and S['pilcomayo'] and len(dias) > 40:
        y = S['corrientes']; e = [v / 1000 for v in S['yac_efl']]; p = S['pilcomayo']
        b, er, val, pr = modelo(y, [e, [v + 1 for v in p]], LAG_P, math.log)
        marg = round(max(0.2, val or er, er), 2)
        fechas = [str(d1 + dt.timedelta(k)) for k in range(1, LAG_P + 1)]
        ip = max(range(len(pr)), key=lambda i: pr[i])
        cam = e[-1] - e[-4]
        out['parana'] = {'puerto': 'Corrientes', 'actual': act.get('Corrientes') or round(y[-1], 2), 'anticipacion_dias': LAG_P,
                         'pronostico': [{'fecha': f, 'h': round(v, 2)} for f, v in zip(fechas, pr)],
                         'pico': {'h': round(pr[ip], 2), 'fecha': fechas[ip], 'min': round(pr[ip] - marg, 2), 'max': round(pr[ip] + marg, 2)},
                         'margen_m': marg, 'error_validacion_m': round(val, 2) if val else None, 'error_ajuste_m': round(er, 2),
                         'insumos': {'yacyreta_efluente_m3s': int(S['yac_efl'][-1]), 'itaipu_m3s': int(S['itaipu'][-1]) if S['itaipu'] else None,
                                     'pilcomayo_m': round(p[-1], 2), 'cambio_yacyreta_3dias_m3s': int(cam * 1000)},
                         'regla': 'Con unos %d días de demora, cada 1.000 m³/s más que descarga Yacyretá suben el Paraná en Corrientes unos %d cm, y cada metro que sube el río Paraguay en Puerto Pilcomayo lo sube unos %d cm (a los caudales actuales).'
                                  % (LAG_P, round(100 * b[1] * math.log((e[-1] + 1) / e[-1])), round(100 * b[2] * math.log((p[-1] + 2) / (p[-1] + 1))))}
    if S['paso_libres'] and S['santo_tome'] and len(dias) > 40:
        y = S['paso_libres']; s = S['santo_tome']
        b, er, val, pr = modelo(y, [s], LAG_U, lambda v: v)
        marg = round(max(0.3, val or er, er), 2)
        fechas = [str(d1 + dt.timedelta(k)) for k in range(1, LAG_U + 1)]
        ip = max(range(len(pr)), key=lambda i: pr[i])
        out['uruguay'] = {'puerto': 'Paso de los Libres', 'actual': act.get('Paso de los Libres') or round(y[-1], 2), 'anticipacion_dias': LAG_U,
                          'pronostico': [{'fecha': f, 'h': round(v, 2)} for f, v in zip(fechas, pr)],
                          'pico': {'h': round(pr[ip], 2), 'fecha': fechas[ip], 'min': round(pr[ip] - marg, 2), 'max': round(pr[ip] + marg, 2)},
                          'margen_m': marg, 'error_validacion_m': round(val, 2) if val else None, 'insumos': {'santo_tome_m': round(s[-1], 2)},
                          'regla': 'Paso de los Libres repite lo que pasa en Santo Tomé unos %d días después: cada metro que sube Santo Tomé suma unos %d cm en Paso de los Libres.' % (LAG_U, round(100 * b[1]))}
    pa = out.get('parana')
    out['anuncio'] = bool(pa and pa['actual'] and (pa['pico']['h'] - float(pa['actual']) >= 0.10 or pa['pico']['h'] >= 7.0))
    json.dump(out, open(SAL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('estimacion_rios:', json.dumps({k: out.get(k, {}).get('pico') for k in ('parana', 'uruguay')}, ensure_ascii=False))


if __name__ == '__main__':
    main()
