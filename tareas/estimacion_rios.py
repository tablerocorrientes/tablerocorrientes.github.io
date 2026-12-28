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


ONS_CSV = os.path.join(RAIZ, 'data', 'registro', 'ons_represas.csv')
ONS_URL = 'https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/dados_hidrologicos_di/DADOS_HIDROLOGICOS_RES_{}.csv'
ONS_DAMS = {'ITAIPU': 'itaipu', 'BAIXO IGUACU': 'baixo_iguacu', 'PORTO PRIMAVERA': 'porto_primavera', 'FOZ CHAPECO': 'foz_chapeco', 'ITÃ': 'ita'}
ONS_COLS = ['fecha'] + list(ONS_DAMS.values())
LAG_B = 8


def ons():
    """Descarga diaria de las represas de Brasil (ONS, datos abiertos): caudal que sale de cada represa."""
    F = {}
    if os.path.exists(ONS_CSV):
        for r in csv.DictReader(open(ONS_CSV, encoding='utf-8')):
            F[r['fecha']] = r
    hoy = dt.date.today()
    if F and max(F) >= str(hoy - dt.timedelta(1)):
        return F
    for anio in sorted({hoy.year, (hoy - dt.timedelta(20)).year}):
        try:
            with urllib.request.urlopen(urllib.request.Request(ONS_URL.format(anio), headers={'User-Agent': 'Mozilla/5.0'}), timeout=120) as r:
                txt = r.read().decode('latin-1')
        except Exception as e:
            print('ONS sin respuesta', e, file=sys.stderr); continue
        for r in csv.DictReader(io.StringIO(txt), delimiter=';'):
            k = ONS_DAMS.get((r.get('nom_reservatorio') or '').strip())
            if not k or not r.get('val_vazaodefluente'):
                continue
            d = r['din_instante'][:10]
            if d < '2026-09-01':
                continue
            F.setdefault(d, {'fecha': d})[k] = r['val_vazaodefluente']
    with open(ONS_CSV, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=ONS_COLS); w.writeheader()
        for d in sorted(F):
            w.writerow({k: F[d].get(k, '') for k in ONS_COLS})
    return F



def todos_los_puertos(F, B, hoy):
    """Estimación por puerto: para cada puerto prueba como 'motor' la descarga de Yacyretá, la de Itaipú más el Iguazú,
    Santo Tomé o Foz do Chapecó, con distintas demoras, y se queda con la combinación que mejor estimó los últimos 15 días."""
    R = {}
    for r in csv.DictReader(open(os.path.join(RAIZ, 'data', 'registro', 'rios.csv'), encoding='utf-8')):
        try: R.setdefault((r['rio'], r['puerto']), {})[r['fecha_hora'][:10]] = float(r['altura_m'])
        except (ValueError, KeyError): pass
    try:
        P = json.load(open(os.path.join(RAIZ, 'data', 'puertos.json'), encoding='utf-8'))
    except Exception:
        P = {}
    meta = {}
    for rio, L in (('Paraná', P.get('puertos', [])), ('Uruguay', P.get('puertos_uruguay', []))):
        for p in L:
            meta[(rio, p.get('puerto'))] = p
    d0 = dt.date(2026, 9, 1); dN = hoy + dt.timedelta(12)
    dias = [d0 + dt.timedelta(i) for i in range((dN - d0).days + 1)]
    def mot(dic, k, esc=1.0):
        pts = {d: float(v[k]) / esc for d, v in dic.items() if v.get(k) not in (None, '')}
        if not pts: return None, None
        ult = max(pts)
        return serie({d: {'x': v} for d, v in pts.items()}, 'x', [x for x in dias if str(x) <= ult]), dt.date.fromisoformat(ult)
    Fin = {d: v for d, v in F.items()}
    motores = {}
    m, u = mot(Fin, 'yac_efl', 1000); motores['Yacyretá'] = (m, u, math.log)
    if B:
        Bu = {d: {'u': float(v['itaipu']) + float(v['baixo_iguacu'])} for d, v in B.items() if v.get('itaipu') and v.get('baixo_iguacu')}
        m, u = mot(Bu, 'u', 1000); motores['Itaipú e Iguazú'] = (m, u, math.log)
        m, u = mot(B, 'foz_chapeco', 1000); motores['Foz do Chapecó'] = (m, u, lambda v: v)
    m, u = mot(Fin, 'santo_tome'); motores['Santo Tomé'] = (m, u, lambda v: v)
    pil, upil = mot(Fin, 'pilcomayo')
    cand = {'Paraná': ['Yacyretá', 'Itaipú e Iguazú'], 'Uruguay': ['Santo Tomé', 'Foz do Chapecó']}
    out = {'parana': [], 'uruguay': []}
    for (rio, pto), obs in R.items():
        if rio not in cand or len(obs) < 30: continue
        dd = [d for d in dias if str(d) in obs]
        mejor = None
        for nm in cand[rio]:
            ms, ult, fx = motores.get(nm, (None, None, None))
            if not ms or (nm == 'Santo Tomé' and pto == 'Santo Tomé'): continue
            for L in range(0, 13):
                pts = [d for d in dd if 0 <= (d - d0).days - L < len(ms)]
                if len(pts) < 30: continue
                usaP = rio == 'Paraná' and pil and pto not in ('Ituzaingó', 'Itá Ibaté', 'Itatí')
                def fila(d, ms=ms, fx=fx, L=L, usaP=usaP):
                    k = (d - d0).days - L
                    v = [1.0, fx(ms[k])]
                    if usaP: v.append(math.log(pil[min(k, len(pil) - 1)] + 1))
                    return v
                try:
                    corte = sorted(pts)[-15]
                    tr = [d for d in pts if d < corte]; te = [d for d in pts if d >= corte]
                    bt = mco([fila(d) for d in tr], [obs[str(d)] for d in tr])
                    val = rmse([sum(a * b for a, b in zip(bt, fila(d))) - obs[str(d)] for d in te])
                    b = mco([fila(d) for d in pts], [obs[str(d)] for d in pts])
                    er = rmse([sum(a * x for a, x in zip(b, fila(d))) - obs[str(d)] for d in pts])
                except Exception:
                    continue
                pen = val + 0.01 * (12 - L)  # a igual error, se prefiere más anticipación
                if mejor is None or pen < mejor[0]:
                    mejor = (pen, nm, L, b, val, er, fila, ult)
        if not mejor: continue
        _, nm, L, b, val, er, fila, ult = mejor
        fin = ult + dt.timedelta(L)
        ultobs = dt.date.fromisoformat(max(obs))
        # corrección por el desvío actual: el modelo arranca desde la altura real de hoy
        res = [obs[str(x)] - sum(a * v for a, v in zip(b, fila(x))) for x in sorted(dd)[-2:] if 0 <= (x - d0).days - L < len(motores[nm][0])]
        sesgo = sum(res) / len(res) if res else 0.0
        pr = []
        d = ultobs + dt.timedelta(1)
        # Se parte de la altura real de hoy y se suma solo el cambio que indica el modelo (no su nivel), y el cambio diario
        # se limita a lo que el río hizo de verdad en las últimas dos semanas: el Paraná no baja ni sube 15 cm de un día para otro.
        def crudo(x): return sum(a * v for a, v in zip(b, fila(x)))
        okhoy = 0 <= (ultobs - d0).days - L < len(motores[nm][0])
        hprev = obs[str(ultobs)]
        ds = sorted(x for x in dd if str(x) in obs)[-15:]
        cam = sorted(abs(obs[str(ds[i])] - obs[str(ds[i - 1])]) for i in range(1, len(ds)) if (ds[i] - ds[i - 1]).days == 1) or [0.03]
        vmax = max(0.03, min(0.10, 2 * cam[len(cam) // 2] + 0.02))  # dos veces el cambio diario típico (mediana), más 2 cm
        d3 = ultobs - dt.timedelta(3)
        tend = (obs[str(ultobs)] - obs[str(d3)]) / 3.0 if str(d3) in obs else 0.0
        while d <= fin and (d - d0).days - L < len(motores[nm][0]):
            h = (obs[str(ultobs)] + crudo(d) - crudo(ultobs)) if okhoy else crudo(d) + sesgo * 0.75 ** (d - ultobs).days
            # los primeros días pesa más la tendencia real (el río tiene inercia); desde el tercero manda el modelo
            k = (d - ultobs).days; w = min(1.0, k / 3.0)
            h = w * h + (1 - w) * (obs[str(ultobs)] + tend * k)
            h = max(hprev - vmax, min(hprev + vmax, h))
            pr.append((str(d), h)); hprev = h; d += dt.timedelta(1)
        me = meta.get((rio, pto), {})
        act = me.get('altura', obs[max(obs)])
        marg = round(max(0.2, val, er), 2)
        it = {'puerto': pto, 'actual': act, 'alerta': me.get('alerta'), 'evacuacion': me.get('evacuacion'), 'motor': nm, 'demora_dias': L,
              'margen_m': marg, 'confiable': bool(val <= 0.6), 'pronostico': [{'fecha': f, 'h': round(h, 2)} for f, h in pr]}
        if pr:
            ip = max(range(len(pr)), key=lambda i: pr[i][1]); hu = pr[-1][1]
            it['max'] = {'h': round(pr[ip][1], 2), 'fecha': pr[ip][0]}
            it['ultimo'] = {'h': round(hu, 2), 'fecha': pr[-1][0]}
            it['tendencia'] = 'sube' if hu - act > 0.1 else 'baja' if hu - act < -0.1 else 'estable'
        out['parana' if rio == 'Paraná' else 'uruguay'].append(it)
    hechos = {(('Paraná' if k == 'parana' else 'Uruguay'), x['puerto']) for k in out for x in out[k]}
    for (rio, pto), me in meta.items():
        if (rio, pto) not in hechos and pto:
            out['parana' if rio == 'Paraná' else 'uruguay'].append({'puerto': pto, 'actual': me.get('altura'), 'alerta': me.get('alerta'), 'evacuacion': me.get('evacuacion'), 'pronostico': [], 'confiable': False, 'motivo': 'Todavía no hay suficientes días registrados para estimar este puerto.'})
    orden = {'Paraná': ['Ituzaingó', 'Itá Ibaté', 'Itatí', 'Paso de la Patria', 'Corrientes', 'Empedrado', 'Bella Vista', 'Goya', 'Esquina'],
             'Uruguay': ['Garruchos', 'Santo Tomé', 'Alvear', 'La Cruz', 'Yapeyú', 'Paso de los Libres', 'Bonpland', 'Monte Caseros']}
    for k, rio in (('parana', 'Paraná'), ('uruguay', 'Uruguay')):
        out[k].sort(key=lambda x: orden[rio].index(x['puerto']) if x['puerto'] in orden[rio] else 99)
    return out

def serie_obs(puerto):
    import csv
    v = {}
    try:
        for x in csv.DictReader(open(os.path.join(RAIZ, 'data', 'registro', 'rios.csv'), encoding='utf-8')):
            if (x.get('puerto') or '').strip() == puerto and x.get('altura_m'):
                v[x['fecha_hora'][:10]] = float(x['altura_m'])
    except Exception:
        pass
    return v

def _tend(v, f, n):
    """Cambio diario promedio de los n días anteriores a la fecha f (inclusive)."""
    d = dt.date.fromisoformat(f); a = str(d - dt.timedelta(n))
    return (v[f] - v[a]) / n if a in v else None

def mejor_tendencia(puerto, dias=30):
    """Prueba automática: con lo que el río hizo de verdad en los últimos 30 días, se ensaya cada forma de prolongar la
    tendencia (ventana de 2, 3 o 5 días; que se apague rápido, despacio o nada; o directamente sin cambio) y se elige la
    que menos se equivocó a 1 a 6 días. Así la proyección sube si el río sube y baja si baja, sin ajustes a mano."""
    v = serie_obs(puerto); fs = sorted(v)
    mejor = (None, 3, 0.88)
    if len(fs) < 15: return mejor[1], mejor[2], None
    for n in (2, 3, 5):
        for dec in (0.0, 0.5, 0.75, 0.88, 1.0):
            err = []
            for f in fs[-dias:]:
                t = _tend(v, f, n)
                if t is None: continue
                h = v[f]; d0 = dt.date.fromisoformat(f)
                for k in range(1, 7):
                    h += t * dec ** (k - 1) if dec > 0 else 0.0
                    o = v.get(str(d0 + dt.timedelta(k)))
                    if o is not None: err.append(abs(h - o))
            if len(err) >= 20:
                e = sum(err) / len(err)
                if mejor[0] is None or e < mejor[0]: mejor = (e, n, dec)
    return mejor[1], mejor[2], (round(mejor[0], 3) if mejor[0] is not None else None)

ARCH = os.path.join(RAIZ, 'data', 'registro', 'proyecciones_tablero.csv')
METODO_DESDE = '2026-12-27'   # fecha en que se ajustó el método de proyección; la bitácora pública muestra el método vigente

def archivar(puerto, variantes):
    """Guarda las proyecciones del día (una fila por emisión, puerto, variante y fecha), para medir después cuál acertó."""
    import csv
    hoy = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).date().isoformat()
    filas = []
    try:
        filas = [r for r in csv.DictReader(open(ARCH, encoding='utf-8')) if not (r['emision'] == hoy and r['puerto'] == puerto)]
    except Exception:
        pass
    for var, (F, H) in variantes.items():
        for f, h in zip(F, H):
            filas.append({'emision': hoy, 'puerto': puerto, 'variante': var, 'fecha': f, 'h': '%.2f' % h})
    filas = [r for r in filas if r['emision'] >= str(dt.date.fromisoformat(hoy) - dt.timedelta(60))]
    with open(ARCH, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=['emision', 'puerto', 'variante', 'fecha', 'h']); w.writeheader(); w.writerows(filas)

def aciertos(puerto):
    """Error medio real de cada variante archivada (proyección contra la altura que después midió la Prefectura)."""
    import csv
    v = serie_obs(puerto); E = {}
    lim = str(dt.date.today() - dt.timedelta(14))
    try:
        for r in csv.DictReader(open(ARCH, encoding='utf-8')):
            if r['puerto'] == puerto and r['fecha'] in v and r['fecha'] > r['emision'] and r['emision'] >= lim:
                k_ = (dt.date.fromisoformat(r['fecha']) - dt.date.fromisoformat(r['emision'])).days
                if k_ <= 3:   # se evalúa a 1, 2 y 3 días, en las emisiones de los últimos 14 días
                    E.setdefault(r['variante'], []).append(abs(float(r['h']) - v[r['fecha']]))
    except Exception:
        pass
    return {k: (round(sum(x) / len(x), 3), len(x)) for k, x in E.items()}

CTRL = os.path.join(RAIZ, 'data', 'registro', 'control_proyecciones.csv')

def verificar(puerto):
    """Control automático: cruza cada proyección archivada con la altura que después midió la Prefectura.
    Deja el registro completo en data/registro/control_proyecciones.csv (emisión, fecha, días de anticipación,
    proyectado, real, error) y devuelve el sesgo medio por anticipación (proyectado menos real) de las últimas
    10 emisiones de la proyección publicada, para corregirla."""
    import csv
    v = serie_obs(puerto); filas = []; S = {}; ult = None
    try:
        for r in csv.DictReader(open(ARCH, encoding='utf-8')):
            if r['puerto'] != puerto or r['fecha'] not in v or r['fecha'] <= r['emision']: continue
            k = (dt.date.fromisoformat(r['fecha']) - dt.date.fromisoformat(r['emision'])).days
            e = float(r['h']) - v[r['fecha']]
            filas.append({'emision': r['emision'], 'puerto': puerto, 'variante': r['variante'], 'fecha': r['fecha'], 'anticipacion_dias': k,
                          'proyectado': r['h'], 'real': '%.2f' % v[r['fecha']], 'error_m': '%.2f' % e})
            if r['variante'] == 'publicada':
                S.setdefault(k, []).append((r['emision'], e))
            if r['variante'] in ('publicada', 'anterior'):
                if k == 1 and (ult is None or r['fecha'] > ult['fecha']): ult = {'fecha': r['fecha'], 'proyectado': float(r['h']), 'real': v[r['fecha']], 'error_cm': round(e * 100)}
    except Exception:
        pass
    try:
        otras = [r for r in csv.DictReader(open(CTRL, encoding='utf-8')) if r['puerto'] != puerto]
    except Exception:
        otras = []
    with open(CTRL, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=['emision', 'puerto', 'variante', 'fecha', 'anticipacion_dias', 'proyectado', 'real', 'error_m'])
        w.writeheader(); w.writerows(otras + sorted(filas, key=lambda x: (x['emision'], x['variante'], x['fecha'])))
    # bitácora pública del método vigente (desde METODO_DESDE): para cada fecha, lo que el tablero había proyectado 1 y 3 días antes y lo que midió la Prefectura
    BIT = {}
    for k_ in (1, 3):
        por = {}
        for r in filas:
            if r['anticipacion_dias'] != k_ or r['variante'] != 'publicada' or r['emision'] < METODO_DESDE: continue
            q = por.get(r['fecha'])
            if q is None or (r['variante'], r['emision']) > (q['variante'], q['emision']): por[r['fecha']] = r
        F = []
        for f in sorted(por):
            r = por[f]; e = float(r['proyectado']) - float(r['real'])
            F.append({'fecha': f, 'emitida': r['emision'], 'proyectado': float(r['proyectado']), 'real': float(r['real']),
                      'error_cm': round(e * 100), 'error_pct': round(abs(e) / float(r['real']) * 100, 1), 'acierto': round(abs(e) * 100) <= 10})
        if F:
            n = len(F); ac = sum(1 for x in F if x['acierto'])
            BIT['a_%d_dia%s' % (k_, 's' if k_ > 1 else '')] = {'casos': n, 'aciertos': ac, 'pct_aciertos': round(100 * ac / n),
                'error_medio_cm': round(sum(abs(x['error_cm']) for x in F) / n), 'error_medio_pct': round(sum(x['error_pct'] for x in F) / n, 1),
                'criterio': 'acierto: diferencia de 10 cm o menos con la altura medida por la Prefectura', 'metodo_desde': METODO_DESDE, 'filas': F[-14:]}
    if puerto == 'Corrientes':
        try:
            with open(os.path.join(RAIZ, 'data', 'registro', 'bitacora_proyecciones.csv'), 'w', encoding='utf-8', newline='') as fh:
                w = csv.writer(fh); w.writerow(['fecha', 'anticipacion_dias', 'proyectado_el', 'proyectado_m', 'medido_m', 'error_cm', 'error_pct', 'acierto_10cm'])
                for kk, B in BIT.items():
                    for x in B['filas']:
                        w.writerow([x['fecha'], kk[2], x['emitida'], '%.2f' % x['proyectado'], '%.2f' % x['real'], x['error_cm'], x['error_pct'], 'sí' if x['acierto'] else 'no'])
        except Exception as ex:
            print('bitácora:', ex, file=sys.stderr)
    verificar.bitacora = BIT
    sesgo, resumen = {}, {}
    for k, L in S.items():
        L = sorted(L)[-10:]; es = [e for _, e in L]
        resumen[k] = {'casos': len(es), 'error_medio_cm': round(100 * sum(abs(e) for e in es) / len(es)), 'sesgo_cm': round(100 * sum(es) / len(es))}
        if len(es) >= 5: sesgo[k] = sum(es) / len(es)
    return sesgo, resumen, ult

def suav(fechas, pr, actual, vmax=0.06, puerto=None, info=None):
    """Ancla la proyección a la altura real de hoy y la arma automáticamente:
    1) la tendencia real del río, con la forma de prolongarla que mejor acertó en los últimos 30 días (puede ser subir,
       bajar o quedarse); 2) el cambio día a día del modelo (no su nivel); 3) la mezcla entre ambos: el primer día manda la
       tendencia y desde el quinto el modelo, salvo que el registro de aciertos muestre que la tendencia sola erró menos,
       y entonces manda la tendencia. Se limita el cambio diario a un valor realista. Solo fechas futuras."""
    if actual is None or not fechas: return fechas, pr
    hoy = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).date().isoformat()
    n, dec, err = mejor_tendencia(puerto) if puerto else (3, 0.88, None)
    v = serie_obs(puerto) if puerto else {}
    tend = (_tend(v, max(v), n) if v else None) or 0.0
    tend = max(-vmax, min(vmax, tend))
    ac = aciertos(puerto) if puerto else {}
    # MÉTODOS CANDIDATOS: todos se calculan y se archivan en cada vuelta; se publica el que menos se equivocó
    # en lo ya comprobado (verificación dinámica). Si el vigente se desvía, el sistema cambia solo al mejor.
    def armar(modo):
        F, H, hp, k, vp = [], [], float(actual), 0, None
        for f, x in zip(fechas, pr):
            if f <= hoy:
                vp = x; continue
            k += 1
            dm = (x - vp) if vp is not None else 0.0
            w = {'mezcla': min(1.0, (k - 1) / 4.0), 'tendencia': 0.0, 'modelo': 1.0, 'persistencia': 0.0}[modo]
            t = 0.0 if modo == 'persistencia' else (tend * dec ** (k - 1) if dec > 0 else 0.0)
            h = max(hp - vmax, min(hp + vmax, hp + w * dm + (1 - w) * t))
            F.append(f); H.append(h); hp = h; vp = x
        return F, H
    CAND = {m: armar(m) for m in ('mezcla', 'tendencia', 'modelo', 'persistencia')}
    evalua = {m: ac[m] for m in CAND if ac.get(m) and ac[m][1] >= 8}   # (error medio, casos), últimas emisiones
    vigente = 'mezcla'
    try:
        vigente = json.load(open(os.path.join(RAIZ, 'data', 'estimacion_rios.json'), encoding='utf-8')).get('metodos', {}).get(puerto or '', {}).get('vigente', 'mezcla')
    except Exception:
        pass
    elegido = vigente if vigente in CAND else 'mezcla'
    if evalua:
        mejor = min(evalua, key=lambda m: evalua[m][0])
        # se cambia solo si el otro método acertó claramente mejor (2 cm o más de diferencia), para no saltar de un lado a otro
        if mejor != elegido and (elegido not in evalua or evalua[elegido][0] - evalua[mejor][0] >= 0.02):
            try:
                import csv as _csv
                reg = os.path.join(RAIZ, 'data', 'registro', 'cambios_metodo.csv'); nueva = not os.path.exists(reg)
                with open(reg, 'a', encoding='utf-8', newline='') as fh:
                    w_ = _csv.writer(fh)
                    if nueva: w_.writerow(['fecha', 'puerto', 'metodo_anterior', 'metodo_nuevo', 'error_anterior_cm', 'error_nuevo_cm', 'casos'])
                    w_.writerow([hoy, puerto, elegido, mejor, round(100 * evalua.get(elegido, (0,))[0]) if elegido in evalua else '', round(100 * evalua[mejor][0]), evalua[mejor][1]])
            except Exception:
                pass
            elegido = mejor
    pub = CAND[elegido]
    sesgo, resumen, ult = verificar(puerto) if puerto else ({}, {}, None)
    if sesgo:   # si viene errando siempre para el mismo lado, se corrige la mitad de ese desvío (con 5 o más casos)
        cs, c = [], 0.0
        for i in range(len(pub[1])):
            c = sesgo.get(i + 1, c); cs.append(c)
        pub = (pub[0], [h - 0.5 * x for h, x in zip(pub[1], cs)])
    if puerto:
        try:
            var = dict(CAND); var['publicada'] = pub
            archivar(puerto, var)
        except Exception as ex:
            print('archivo de proyecciones:', ex, file=sys.stderr)
    suav.metodos = getattr(suav, 'metodos', {})
    if puerto:
        suav.metodos[puerto] = {'vigente': elegido, 'comparacion': {m: {'error_medio_cm': round(100 * e), 'casos': c} for m, (e, c) in ac.items() if m in CAND or m == 'publicada'}}
    solo_tend = elegido == 'tendencia'
    if info is not None:
        info.update({'metodo': {'mezcla': 'tendencia real y modelo', 'tendencia': 'solo tendencia', 'modelo': 'solo modelo', 'persistencia': 'sin cambio (persistencia)'}[elegido], 'metodo_id': elegido,
                     'tendencia_cm_dia': round(tend * 100, 1), 'ventana_dias': n, 'apagado': dec, 'error_prueba_30d_m': err,
                     'aciertos_registrados': {k: {'error_m': e, 'casos': c} for k, (e, c) in ac.items()},
                     'por_anticipacion': {str(k): r for k, r in sorted(resumen.items())}, 'ultima_verificacion': ult,
                     'bitacora': getattr(verificar, 'bitacora', {}),
                     'correccion_sesgo_cm': {str(k): round(-50 * x) for k, x in sorted(sesgo.items())}})
    return pub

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
    # Si el INA no publicó (fines de semana, feriados), se completan los días que faltan con el parte de Yacyretá:
    # caudal afluente informado por la Entidad, como aproximación de lo que suelta la represa. No se guarda en el CSV del INA.
    eby_usado = None
    try:
        EB = json.load(open(os.path.join(RAIZ, 'data', 'eby.json'), encoding='utf-8')).get('partes', {})
        ult_ina = max(F)
        for f in sorted(EB):
            o = EB[f]; f2 = str(dt.date.fromisoformat(f) + dt.timedelta(1))
            for fe, q in ((f, o.get('afluente_hoy_m3s')), (f2, o.get('afluente_manana_m3s'))):
                if q and fe > ult_ina and fe not in F:
                    F[fe] = {'fecha': fe, 'yac_efl': float(q), 'yac_afl': float(q)}; eby_usado = f
    except Exception:
        pass
    # Río Paraguay: si el INA no publicó, se completa con Asunción (DMH de Paraguay, publica todos los días).
    # Puerto Pilcomayo (INA) y Asunción (DMH) están enfrentados; se usa la diferencia media de los días en común.
    dmh_usado = None
    try:
        A = json.load(open(os.path.join(RAIZ, 'data', 'dmh_paraguay.json'), encoding='utf-8'))['estaciones']['Asunción']['serie']
        com = [f for f in A if isinstance(F.get(f, {}).get('pilcomayo'), float)]
        if len(com) >= 3:
            com = sorted(com)[-7:]; off = sum(F[f]['pilcomayo'] - A[f] for f in com) / len(com)
            upil = max(com)
            for f in sorted(A):
                if f > upil and not isinstance(F.get(f, {}).get('pilcomayo'), float):
                    F.setdefault(f, {'fecha': f})['pilcomayo'] = round(A[f] + off, 2); dmh_usado = f
    except Exception:
        pass
    d0 = dt.date.fromisoformat(min(F)); d1 = dt.date.fromisoformat(max(F))
    dias = [d0 + dt.timedelta(i) for i in range((d1 - d0).days + 1)]
    S = {k: serie(F, k, dias) for k in COLS[1:]}
    out = {'actualizado': dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), 'datos_hasta': str(d1), 'dias_de_registro': len(dias),
           'yacyreta_parte_eby': eby_usado, 'paraguay_dmh_hasta': dmh_usado,
           'aclaracion': 'Estimación estadística del tablero con el patrón de las crecidas de octubre y diciembre de 2026. No es un pronóstico oficial: el pronóstico oficial es el del INA.',
           'fuente_datos': 'Reporte hidrometeorológico diario del INA (caudal de Yacyretá, altura del río Paraguay en Puerto Pilcomayo, Santo Tomé y Paso de los Libres).'}
    try:
        P = json.load(open(os.path.join(RAIZ, 'data', 'puertos.json'), encoding='utf-8'))
        act = {p.get('puerto'): p.get('altura') for p in P.get('puertos', []) + P.get('puertos_uruguay', [])}
    except Exception:
        act = {}
    if S['corrientes'] and S['yac_efl'] and S['pilcomayo'] and len(dias) > 40:
        y = S['corrientes']; e = [v / 1000 for v in S['yac_efl']]; p = S['pilcomayo']
        b, er, val, pr = modelo(y, [e, [v + 1 for v in p]], LAG_P, math.log)
        marg = round(max(0.2, val or er, er), 2)
        fechas = [str(d1 + dt.timedelta(k)) for k in range(1, LAG_P + 1)]
        INFO_C = {}; fechas, pr = suav(fechas, pr, act.get('Corrientes'), puerto='Corrientes', info=INFO_C)
        if not pr: fechas, pr = [str(d1)], [act.get('Corrientes') or y[-1]]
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
        INFO_U = {}; fechas, pr = suav(fechas, pr, act.get('Paso de los Libres'), puerto='Paso de los Libres', info=INFO_U)
    if S['paso_libres'] and S['santo_tome'] and len(dias) > 40 and pr:
        ip = max(range(len(pr)), key=lambda i: pr[i])
        out['uruguay'] = {'puerto': 'Paso de los Libres', 'actual': act.get('Paso de los Libres') or round(y[-1], 2), 'anticipacion_dias': LAG_U,
                          'pronostico': [{'fecha': f, 'h': round(v, 2)} for f, v in zip(fechas, pr)],
                          'pico': {'h': round(pr[ip], 2), 'fecha': fechas[ip], 'min': round(pr[ip] - marg, 2), 'max': round(pr[ip] + marg, 2)},
                          'margen_m': marg, 'error_validacion_m': round(val, 2) if val else None, 'insumos': {'santo_tome_m': round(s[-1], 2)},
                          'regla': 'Paso de los Libres repite lo que pasa en Santo Tomé unos %d días después: cada metro que sube Santo Tomé suma unos %d cm en Paso de los Libres.' % (LAG_U, round(100 * b[1]))}
    # Represas de Brasil: más anticipación (unos 8 días a Corrientes; unos 4 a 6 días en el Uruguay)
    try:
        B = ons()
    except Exception as e:
        B = {}; print('ONS', e, file=sys.stderr)
    if B and out.get('parana'):
        db = sorted(d for d in B if B[d].get('itaipu') and B[d].get('baixo_iguacu'))
        if db:
            dd1 = dt.date.fromisoformat(db[-1])
            dias2 = [d0 + dt.timedelta(i) for i in range((max(d1, dd1) - d0).days + 1)]
            U = serie({d: {'u': float(B[d]['itaipu']) + float(B[d]['baixo_iguacu'])} for d in db}, 'u', dias2)
            S2 = {k: serie(F, k, dias2) for k in ('corrientes', 'pilcomayo')}
            n_obs = (d1 - d0).days + 1
            if U and S2['corrientes'] and len(dias2) > 40:
                y = S2['corrientes'][:n_obs]; u = [v / 1000 for v in U]; p = [v + 1 for v in S2['pilcomayo']]
                # ajuste con los días observados en Corrientes; pronóstico desde el último dato de las represas
                n2 = (dd1 - d0).days + 1
                I = list(range(LAG_B, n_obs))
                fila = lambda i: [1.0, math.log(u[i - LAG_B]), math.log(p[min(i - LAG_B, len(p) - 1)])]
                b = mco([fila(i) for i in I], [y[i] for i in I])
                er = rmse([sum(x * v for x, v in zip(b, fila(i))) - y[i] for i in I])
                tr = [i for i in I if i < n_obs - 20]; val = None
                if len(tr) > 25:
                    bt = mco([fila(i) for i in tr], [y[i] for i in tr])
                    val = rmse([sum(x * v for x, v in zip(bt, fila(i))) - y[i] for i in I if i >= n_obs - 20])
                pr = []
                for k in range(n_obs, n2 + LAG_B):
                    pr.append((str(d0 + dt.timedelta(k)), sum(x * v for x, v in zip(b, fila(k)))))
                pr = [(f, h) for f, h in pr if f > str(d1 + dt.timedelta(LAG_P))] or pr[-2:]
                ut = u[n2 - 1]; u3 = u[n2 - 4] if n2 >= 4 else ut
                hist = sorted(v for v in u[:n2])
                p90 = hist[int(0.9 * (len(hist) - 1))]
                out['parana']['brasil'] = {
                    'pronostico': [{'fecha': f, 'h': round(h, 2)} for f, h in pr], 'margen_m': round(max(0.25, val or er, er), 2),
                    'error_validacion_m': round(val, 2) if val else None, 'anticipacion_dias': LAG_B, 'datos_hasta': db[-1],
                    'itaipu_m3s': int(float(B[db[-1]]['itaipu'])), 'baixo_iguacu_m3s': int(float(B[db[-1]]['baixo_iguacu'])),
                    'cambio_3dias_pct': round(100 * (ut - u3) / u3) if u3 else 0,
                    'aviso_temprano': bool(ut >= p90 or (u3 and (ut - u3) / u3 >= 0.15)),
                    'regla': 'Lo que sale de Itaipú y del Iguazú (represa Baixo Iguaçu) llega a Yacyretá en 1 a 3 días y a Corrientes en unos %d días.' % LAG_B}
    if B and out.get('uruguay'):
        db = sorted(d for d in B if B[d].get('foz_chapeco'))
        if db:
            v = [float(B[d]['foz_chapeco']) for d in db]; ult = v[-1]; mx3 = max(v[-3:])
            p90 = sorted(v)[int(0.9 * (len(v) - 1))]
            out['uruguay']['brasil'] = {'foz_chapeco_m3s': int(ult), 'max_3dias_m3s': int(mx3), 'datos_hasta': db[-1], 'umbral_m3s': int(p90),
                                        'aviso_temprano': bool(mx3 >= p90),
                                        'regla': 'Lo que sale de la represa Foz do Chapecó (Brasil) llega a Santo Tomé en unos 4 días y a Paso de los Libres en unos 6. La relación es más débil que en el Paraná porque en el Uruguay pesan mucho las lluvias del tramo medio.'}
    try:
        out['metodos'] = getattr(suav, 'metodos', {})
        if out.get('parana'): out['parana']['control'] = INFO_C
        if out.get('uruguay'): out['uruguay']['control'] = INFO_U
    except NameError:
        pass
    try:
        out['puertos'] = todos_los_puertos(F, B, dt.date.today())
        # Corrientes está aguas abajo de la confluencia: si el modelo principal (Yacyretá más el río Paraguay) llega más lejos
        # que el modelo del puerto, se usa el principal, porque incluye el agua que baja por el Paraguay.
        try:
            pp = out.get('parana') or {}
            for q in out['puertos'].get('parana', []):
                if q.get('puerto') == 'Corrientes' and len(pp.get('pronostico') or []) > len(q.get('pronostico') or []):
                    q['pronostico'] = pp['pronostico']; q['motor'] = 'Yacyretá y río Paraguay'; q['max'] = max(pp['pronostico'], key=lambda z: z['h']); q['ultimo'] = pp['pronostico'][-1]
        except Exception:
            pass
        # Puertos del Paraná sin proyección vigente (el INA no publica los fines de semana y la demora del modelo ya pasó):
        # Paso de la Patria, a 30 km aguas arriba de Corrientes, sigue los mismos cambios que Corrientes; los demás,
        # su tendencia real de los últimos 3 días, que se va apagando. Se marcan como de menor confianza.
        try:
            pp = out.get('parana') or {}; cpr = pp.get('pronostico') or []; ca = pp.get('actual')
            for q in out['puertos'].get('parana', []):
                if q.get('pronostico') or q.get('actual') is None:
                    continue
                a0 = float(q['actual'])
                if q.get('puerto') == 'Paso de la Patria' and cpr and ca is not None:
                    q['pronostico'] = [{'fecha': z['fecha'], 'h': round(a0 + z['h'] - float(ca), 2)} for z in cpr]
                    q['motor'] = 'mismos cambios que Corrientes'
                elif q.get('puerto') in ('Ituzaingó', 'Itá Ibaté', 'Itatí'):
                    hoy = dt.date.today(); fs = [str(hoy + dt.timedelta(k)) for k in range(0, 5)]
                    f2, h2 = suav(fs, [a0] * len(fs), a0, puerto=q['puerto'])
                    q['pronostico'] = [{'fecha': f, 'h': round(h, 2)} for f, h in zip(f2, h2)]
                    q['motor'] = 'tendencia de los últimos días'
                else:
                    continue
                q['confiable'] = False; q['margen_m'] = max(q.get('margen_m') or 0.2, 0.3)
                if q['pronostico']:
                    q['max'] = max(q['pronostico'], key=lambda z: z['h']); q['ultimo'] = q['pronostico'][-1]
                    hu = q['ultimo']['h']; q['tendencia'] = 'sube' if hu - a0 > 0.1 else 'baja' if hu - a0 < -0.1 else 'estable'
        except Exception as ex:
            print('puertos sin proyección', ex, file=sys.stderr)
    except Exception as e:
        print('puertos', e, file=sys.stderr)
    pa = out.get('parana')
    out['anuncio'] = bool(pa and pa['actual'] and (pa['pico']['h'] - float(pa['actual']) >= 0.10 or pa['pico']['h'] >= 7.0))
    json.dump(out, open(SAL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('estimacion_rios:', json.dumps({k: out.get(k, {}).get('pico') for k in ('parana', 'uruguay')}, ensure_ascii=False))


if __name__ == '__main__':
    main()
