"""Calibración de la lluvia estimada por satélite (CMORPH e IMERG) contra las estaciones oficiales.

Lee data/registro/satelite_lluvia.csv (una fila por día y localidad) y escribe
data/fuentes/calibracion_lluvia.json con:
  - el factor de corrección de cada fuente (lluvia medida / lluvia estimada), general, por zona y por intensidad;
  - una estimación combinada de las dos fuentes, con pesos según su error;
  - el error típico antes y después de corregir, evaluado dejando afuera cada día (sin hacer trampa);
  - si cada corrección está activa (hacen falta al menos MIN_PARES comparaciones);
  - la estimación corregida del último día para las localidades sin estación.
Donde hay estación, siempre manda la estación: esto es solo para los lugares sin pluviómetro.
"""
import csv, json, os, sys, datetime, statistics as st

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RAIZ, 'tareas'))
REG = os.path.join(RAIZ, 'data', 'registro', 'satelite_lluvia.csv')
OUT = os.path.join(RAIZ, 'data', 'fuentes', 'calibracion_lluvia.json')
DIAS = 30          # ventana de calibración
MIN_PARES = 15     # comparaciones mínimas para activar una corrección
MIN_ZONA = 8       # comparaciones mínimas para usar el factor de una zona
MIN_MM = 5         # solo se comparan días con lluvia apreciable (medida o estimada)

try:
    from nasa_mapas import coord
except Exception:
    coord = lambda n: None


def zona(loc):
    c = coord(loc)
    if not c:
        return 'centro'
    la, lo = c
    if lo > -57.9:
        return 'uruguay'
    if la > -28.0 or lo < -58.55:
        return 'parana'
    return 'centro'


def num(x):
    try:
        return float(x)
    except Exception:
        return None


def leer():
    if not os.path.exists(REG):
        return []
    hoy = datetime.date.today()
    filas = []
    for r in csv.DictReader(open(REG, encoding='utf-8')):
        try:
            f = datetime.date.fromisoformat(r['fecha'])
        except Exception:
            continue
        if (hoy - f).days > DIAS:
            continue
        h = num(r.get('cmorph_horas'))
        filas.append({'fecha': r['fecha'], 'loc': r['localidad'], 'zona': zona(r['localidad']),
                      'cmorph': num(r.get('cmorph_mm')) if (h is None or h >= 12) else None,
                      'imerg': None,   # 28/12/2026: el IMERG del mapa diario sobreestima (factor 0,55 frente a 1,17 punto por punto); se calibra con imerg_validacion.json
                      'medido': num(r.get('medido_mm'))})
    return filas


def factor(pares):
    s = sum(p[0] for p in pares)
    return sum(p[1] for p in pares) / s if s > 0 else None


def err_med(pares, f=1.0):
    e = [abs(p[0] * f - p[1]) / max(p[1], MIN_MM) for p in pares]
    return round(100 * st.median(e)) if e else None


def pares_de(filas, k):
    return [(r[k], r['medido'], r) for r in filas if r[k] is not None and r['medido'] is not None
            and max(r[k], r['medido']) >= MIN_MM]


def corrector(filas, k):
    """Factor general, por zona y por intensidad, y su error evaluado dejando afuera cada día."""
    P = pares_de(filas, k)
    res = {'pares': len(P), 'activo': len(P) >= MIN_PARES}
    if not P:
        return res, (lambda r: None)
    fg = factor(P)
    fz = {}
    for z in ('parana', 'centro', 'uruguay'):
        Pz = [p for p in P if p[2]['zona'] == z]
        if len(Pz) >= MIN_ZONA:
            fz[z] = factor(Pz)
    fi = {}
    for nom, cond in (('debil', lambda v: v < 20), ('fuerte', lambda v: v >= 20)):
        Pi = [p for p in P if cond(p[0])]
        if len(Pi) >= MIN_ZONA:
            fi[nom] = factor(Pi)

    def aplica(r, fg=fg, fz=fz, fi=fi):
        v = r.get(k)
        if v is None:
            return None
        f = fz.get(r['zona'], fg)
        if fi:
            fint = fi.get('fuerte' if v >= 20 else 'debil')
            if fint and fg:
                f = f * fint / fg          # ajuste por intensidad relativo al general
        return v * f

    # error dejando afuera cada día: el factor se calcula sin ese día y se prueba en él
    e_ant, e_des = [], []
    for d in sorted({p[2]['fecha'] for p in P}):
        tr = [p for p in P if p[2]['fecha'] != d]; te = [p for p in P if p[2]['fecha'] == d]
        f = factor(tr) if len(tr) >= 3 else None
        for p in te:
            e_ant.append(abs(p[0] - p[1]) / max(p[1], MIN_MM))
            if f:
                e_des.append(abs(p[0] * f - p[1]) / max(p[1], MIN_MM))
    res.update({'factor_general': round(fg, 3) if fg else None,
                'factor_zona': {z: round(v, 3) for z, v in fz.items()},
                'factor_intensidad': {z: round(v, 3) for z, v in fi.items()},
                'error_sin_corregir_pct': round(100 * st.median(e_ant)) if e_ant else None,
                'error_corregido_pct': round(100 * st.median(e_des)) if e_des else None,
                'mejora': bool(e_ant and e_des and st.median(e_des) < st.median(e_ant))})
    return res, aplica


def main():
    filas = leer()
    out = {'actualizado': datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).strftime('%Y-%m-%d %H:%M'),
           'ventana_dias': DIAS, 'minimo_pares': MIN_PARES,
           'nota': 'Factor = lluvia medida por estaciones / lluvia estimada por satélite. Solo se aplica en localidades sin estación.'}
    rc, fc = corrector(filas, 'cmorph')
    ri, fi = corrector(filas, 'imerg')
    out['cmorph'] = rc; out['imerg'] = ri

    # Combinada: promedio de las dos corregidas, con pesos inversos a su error (el "patrón común").
    ec = (rc.get('error_corregido_pct') or rc.get('error_sin_corregir_pct') or 100) / 100
    ei = (ri.get('error_corregido_pct') or ri.get('error_sin_corregir_pct') or 100) / 100
    wc, wi = 1 / max(ec, .05) ** 2, 1 / max(ei, .05) ** 2

    def comb(r):
        a, b = fc(r), fi(r)
        if a is None and b is None:
            return None
        if a is None:
            return b
        if b is None:
            return a
        return (a * wc + b * wi) / (wc + wi)
    PC = [(comb(r), r['medido']) for r in filas if r['medido'] is not None and comb(r) is not None
          and max(comb(r), r['medido']) >= MIN_MM]
    ambos = [r for r in filas if r['cmorph'] is not None and r['imerg'] is not None and r['medido'] is not None]
    out['combinada'] = {'pares': len(PC), 'pares_con_ambas': len(ambos),
                        'peso_cmorph': round(wc / (wc + wi), 2), 'peso_imerg': round(wi / (wc + wi), 2),
                        'error_pct': err_med(PC) if PC else None,
                        'activo': rc.get('activo') and ri.get('activo') and len(PC) >= MIN_PARES}
    # cuál usar: la de menor error entre las activas
    cand = []
    for nom, r in (('cmorph', rc), ('imerg', ri)):
        if r.get('activo') and r.get('error_corregido_pct') is not None:
            cand.append((r['error_corregido_pct'], nom))
    if out['combinada']['activo'] and out['combinada']['error_pct'] is not None:
        cand.append((out['combinada']['error_pct'], 'combinada'))
    out['en_uso'] = min(cand)[1] if cand else None
    out['estado'] = ('Corrección activa: %s, con un error típico del %d %%.' % (out['en_uso'], min(cand)[0])) if cand else \
        'Juntando datos: hacen falta al menos %d comparaciones por fuente (CMORPH %d, IMERG %d).' % (MIN_PARES, rc['pares'], ri['pares'])

    # Estimación corregida del último día, solo donde no hay estación
    if filas:
        ud = max(r['fecha'] for r in filas)
        est = {}
        for r in filas:
            if r['fecha'] != ud or r['medido'] is not None:
                continue
            v = {'cmorph': fc(r) if rc.get('activo') else None, 'imerg': fi(r) if ri.get('activo') else None,
                 'combinada': comb(r) if out['combinada']['activo'] else None}.get(out['en_uso']) if out['en_uso'] else None
            est[r['loc']] = {'cmorph_mm': r['cmorph'], 'imerg_mm': r['imerg'], 'corregida_mm': round(v, 1) if v is not None else None}
        out['ultimo_dia'] = ud
        out['sin_estacion'] = est
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    # Historial: una fila por día con la evolución de los factores y errores (se reemplaza la fila del mismo día)
    H = os.path.join(RAIZ, 'data', 'registro', 'calibracion_lluvia.csv')
    cab = ['fecha', 'fuente', 'pares', 'factor_general', 'factor_parana', 'factor_centro', 'factor_uruguay',
           'factor_debil', 'factor_fuerte', 'error_sin_corregir_pct', 'error_corregido_pct', 'activo', 'en_uso']
    dia = out['actualizado'][:10]
    viejas = [r for r in csv.DictReader(open(H, encoding='utf-8'))] if os.path.exists(H) else []
    viejas = [r for r in viejas if r['fecha'] != dia]
    for fu, r in (('cmorph', rc), ('imerg', ri)):
        fz, fi_ = r.get('factor_zona', {}), r.get('factor_intensidad', {})
        viejas.append({'fecha': dia, 'fuente': fu, 'pares': r.get('pares'), 'factor_general': r.get('factor_general'),
                       'factor_parana': fz.get('parana'), 'factor_centro': fz.get('centro'), 'factor_uruguay': fz.get('uruguay'),
                       'factor_debil': fi_.get('debil'), 'factor_fuerte': fi_.get('fuerte'),
                       'error_sin_corregir_pct': r.get('error_sin_corregir_pct'), 'error_corregido_pct': r.get('error_corregido_pct'),
                       'activo': r.get('activo'), 'en_uso': out['en_uso'] == fu})
    c = out['combinada']
    viejas.append({'fecha': dia, 'fuente': 'combinada', 'pares': c['pares'], 'error_corregido_pct': c['error_pct'],
                   'activo': c['activo'], 'en_uso': out['en_uso'] == 'combinada'})
    w = csv.DictWriter(open(H, 'w', encoding='utf-8', newline=''), fieldnames=cab); w.writeheader(); w.writerows(viejas)
    print(out['estado'])


if __name__ == '__main__':
    main()
