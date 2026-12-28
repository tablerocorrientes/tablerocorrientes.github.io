#!/usr/bin/env python3
"""Lluvia estimada por el satélite GPM IMERG de la NASA (corrida tardía, cada media hora, celdas de unos 10 km,
publicada con unas 14 horas de demora; la corrida temprana se descartó el 23/12/2026 porque en tormentas usa solo infrarrojo y duplica la lluvia). Necesita los secretos EARTHDATA_USER y EARTHDATA_PASS (cuenta Earthdata
con la aplicación "NASA GESDISC DATA ARCHIVE" autorizada).

Por la demora, no sirve para avisar mientras llueve: es lluvia ACUMULADA ESTIMADA (segundo paradigma) y se compara
con lo medido por las estaciones y con el satélite de la NOAA antes de decidir si se muestra. Solo baja un recorte
de la provincia (unos 2 KB por media hora). Nunca falla con error.

Salidas: data/fuentes/imerg_lluvia.json (mm por localidad y hora) y data/fuentes/imerg_validacion.json.
"""
import datetime, http.cookiejar, json, os, re, statistics, sys, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RAIZ, 'tareas'))
from snih_lluvia import PUNTOS, AR  # noqa: E402

DATA = os.path.join(RAIZ, 'data', 'fuentes')
SAL = os.path.join(DATA, 'imerg_lluvia.json')
VAL = os.path.join(DATA, 'imerg_validacion.json')
NOAA = os.path.join(DATA, 'satelite_validacion.json')
BASE = 'https://gpm1.gesdisc.eosdis.nasa.gov/opendap/GPM_L3/GPM_3IMERGHHL.07/'   # corrida tardía: más microondas, unas 14 h de demora
LON0, LON1, LAT0, LAT1 = 1195, 1250, 585, 640   # recorte: 60,5 a 55 O y 31,5 a 26 S (grilla de 0,1 grado)


def abridor(u, p):
    pm = urllib.request.HTTPPasswordMgrWithDefaultRealm()
    pm.add_password(None, 'https://urs.earthdata.nasa.gov', u, p)
    return urllib.request.build_opener(urllib.request.HTTPBasicAuthHandler(pm),
                                       urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def archivo(op, t, listados):
    """Nombre del archivo de la media hora que empieza en t (UTC): se busca en el listado del día (la versión cambia)."""
    d = BASE.replace('/opendap/', '/data/') + t.strftime('%Y/%j/')
    if d not in listados:
        listados[d] = op.open(urllib.request.Request(d, headers={'User-Agent': 'TableroCiudadano/1.0'}), timeout=40).read().decode('utf-8', 'ignore')
    lst = listados[d]
    m = re.search(r'(3B-HHR-L\.MS\.MRG\.3IMERG\.%s-S%s-E\d{6}\.\d{4}\.V\w+\.HDF5)' % (t.strftime('%Y%m%d'), t.strftime('%H%M%S')), lst)
    return (t.strftime('%Y/%j/') + m.group(1)) if m else None


def recorte(op, ruta):
    u = BASE + ruta + '.ascii?precipitation[0:0][%d:%d][%d:%d]' % (LON0, LON1, LAT0, LAT1)
    tx = op.open(urllib.request.Request(u, headers={'User-Agent': 'TableroCiudadano/1.0'}), timeout=60).read().decode('utf-8', 'ignore')
    g = {}
    for i, fila in re.findall(r'^[\w.]*\[0\]\[(\d+)\],\s*(.+)$', tx, flags=re.M):
        g[LON0 + int(i)] = [float(x) for x in fila.split(',')]
    return g


def main():
    usr, pwd = os.environ.get('EARTHDATA_USER', '').strip(), os.environ.get('EARTHDATA_PASS', '').strip()
    if not usr or not pwd:
        print('IMERG: faltan los secretos EARTHDATA_USER y EARTHDATA_PASS')
        return 0
    op = abridor(usr, pwd)
    try:
        C = json.load(open(SAL, encoding='utf-8'))
    except Exception:
        C = {}
    leidos = set(C.get('_leidos', []))
    nuevas = [l for l in PUNTOS if l.strip() not in C]   # localidades sumadas después: se rellenan con lo ya leído
    ahora = datetime.datetime.now(datetime.timezone.utc)
    t0 = ahora.replace(minute=0 if ahora.minute < 30 else 30, second=0, microsecond=0)
    nuevos, listados = 0, {}
    for k in range(26, 110):   # de 13 a 55 horas atrás, de a media hora (solo lo que falta)
        t = t0 - datetime.timedelta(minutes=30 * k)
        clave = t.strftime('%Y%m%d%H%M')
        if clave in leidos and not nuevas:
            continue
        solo = nuevas if clave in leidos else None
        try:
            ruta = archivo(op, t, listados)
            if not ruta:
                continue
            g = recorte(op, ruta)
        except Exception as e:
            print('IMERG %s: %s' % (clave, e), file=sys.stderr)
            if 'HTTP Error 401' in str(e) or 'HTTP Error 403' in str(e):
                print('IMERG: la NASA rechazó el usuario o falta autorizar "NASA GESDISC DATA ARCHIVE"')
                break
            continue
        if not g:
            continue
        hl = (t.astimezone(AR) + datetime.timedelta(minutes=30))
        hk = (hl.replace(minute=0) if hl.minute == 0 else hl.replace(minute=0) + datetime.timedelta(hours=1)).strftime('%Y-%m-%dT%H')
        for loc, (la, lo) in PUNTOS.items():
            if solo is not None and loc not in solo:
                continue
            i, j = int((lo + 180) / 0.1), int((la + 90) / 0.1)
            v = (g.get(i) or [None] * 99)[j - LAT0] if LAT0 <= j <= LAT1 else None
            if v is None or v < 0 or v > 150:
                continue
            C.setdefault(loc.strip(), {}).setdefault(hk, 0)
            C[loc.strip()][hk] = round(C[loc.strip()][hk] + v * 0.5, 2)   # mm/h durante media hora
        leidos.add(clave)
        nuevos += 1
    limite = (datetime.datetime.now(AR) - datetime.timedelta(days=3)).strftime('%Y-%m-%dT%H')
    for loc in [x for x in C if not x.startswith('_')]:
        C[loc] = {h: v for h, v in C[loc].items() if h >= limite}
    C['_leidos'] = sorted(leidos)[-300:]
    C['_aviso'] = 'Estimación satelital NASA GPM IMERG (corrida tardía), mm por hora local; no es una medición.'
    C['_actualizado'] = datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')
    json.dump(C, open(SAL, 'w', encoding='utf-8'), ensure_ascii=False)
    validar(C)
    print('IMERG: %d medias horas nuevas' % nuevos)
    try:
        temprana(op)
    except Exception as e:
        print('IMERG temprana:', e, file=sys.stderr)
    return 0


PRIORITARIAS = {'Corrientes Capital': (-27.47, -58.83), 'Paso de la Patria': (-27.317, -58.567),
                'Itatí': (-27.27, -58.24), 'San Luis del Palmar': (-27.508, -58.556)}
SAL_E = os.path.join(DATA, 'imerg_temprana.json')


def temprana(op):
    """Corrida RÁPIDA de IMERG (unas 4 horas de demora, menos precisa que la tardía), solo para las localidades
    prioritarias de la crecida: cubre las horas que la corrida tardía todavía no publicó. Guarda imerg_temprana.json."""
    global BASE
    base0 = BASE
    BASE = 'https://gpm1.gesdisc.eosdis.nasa.gov/opendap/GPM_L3/GPM_3IMERGHHE.07/'
    try:
        try:
            C = json.load(open(SAL_E, encoding='utf-8'))
        except Exception:
            C = {}
        leidos = set(C.get('_leidos', []))
        ahora = datetime.datetime.now(datetime.timezone.utc)
        t0 = ahora.replace(minute=0 if ahora.minute < 30 else 30, second=0, microsecond=0)
        listados, n = {}, 0
        for k in range(7, 34):   # de 3,5 a 17 horas atrás
            t = t0 - datetime.timedelta(minutes=30 * k)
            clave = t.strftime('%Y%m%d%H%M')
            if clave in leidos:
                continue
            try:
                d = BASE.replace('/opendap/', '/data/') + t.strftime('%Y/%j/')
                if d not in listados:
                    listados[d] = op.open(urllib.request.Request(d, headers={'User-Agent': 'TableroCiudadano/1.0'}), timeout=40).read().decode('utf-8', 'ignore')
                m = re.search(r'(3B-HHR-E\.MS\.MRG\.3IMERG\.%s-S%s-E\d{6}\.\d{4}\.V\w+\.HDF5)' % (t.strftime('%Y%m%d'), t.strftime('%H%M%S')), listados[d])
                if not m:
                    continue
                g = recorte(op, t.strftime('%Y/%j/') + m.group(1))
            except Exception as e:
                print('IMERG temprana %s: %s' % (clave, e), file=sys.stderr)
                continue
            if not g:
                continue
            hl = t.astimezone(AR) + datetime.timedelta(minutes=30)
            hk = (hl.replace(minute=0) if hl.minute == 0 else hl.replace(minute=0) + datetime.timedelta(hours=1)).strftime('%Y-%m-%dT%H')
            for loc, (la, lo) in PRIORITARIAS.items():
                i, j = int((lo + 180) / 0.1), int((la + 90) / 0.1)
                v = (g.get(i) or [None] * 99)[j - LAT0] if LAT0 <= j <= LAT1 else None
                if v is None or v < 0 or v > 150:
                    continue
                C.setdefault(loc, {}).setdefault(hk, 0)
                C[loc][hk] = round(C[loc][hk] + v * 0.5, 2)
            leidos.add(clave); n += 1
        limite = (datetime.datetime.now(AR) - datetime.timedelta(days=2)).strftime('%Y-%m-%dT%H')
        for loc in [x for x in C if not x.startswith('_')]:
            C[loc] = {h: v for h, v in C[loc].items() if h >= limite}
        C['_leidos'] = sorted(leidos)[-120:]
        C['_aviso'] = 'Estimación satelital NASA GPM IMERG, corrida rápida (unas 4 horas de demora), mm por hora local; no es una medición.'
        C['_actualizado'] = datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')
        json.dump(C, open(SAL_E, 'w', encoding='utf-8'), ensure_ascii=False)
        print('IMERG temprana: %d medias horas nuevas' % n)
    finally:
        BASE = base0


def validar(C):
    """Compara por día y localidad: medido por estaciones (del registro de la NOAA) contra NASA y NOAA."""
    try:
        N = json.load(open(NOAA, encoding='utf-8')).get('dias', {})
    except Exception:
        return
    out, err_n, err_i, seco_n, seco_i, tot = {}, [], [], [0, 0], [0, 0], 0
    for dia, locs in sorted(N.items()):
        for loc, r in locs.items():
            hs = C.get(loc) or {}
            horas = [h for h in hs if h.startswith(dia)]
            if len(horas) < 20:   # día incompleto en la NASA
                continue
            im = round(sum(hs[h] for h in horas), 1)
            med, sat = r.get('medido'), r.get('satelite')
            if med is None:
                continue
            out.setdefault(dia, {})[loc] = {'medido': med, 'nasa': im, 'noaa': sat}
            tot += 1
            if med >= 5:
                err_i.append(abs(im - med) / med)
                if sat is not None:
                    err_n.append(abs(sat - med) / med)
            elif med < 1:
                seco_i[1] += 1; seco_i[0] += im < 2
                if sat is not None:
                    seco_n[1] += 1; seco_n[0] += sat < 2
    res = {'comparaciones': tot,
           'nasa': {'error_mediano_pct': round(100 * statistics.median(err_i)) if err_i else None, 'casos_con_lluvia': len(err_i), 'aciertos_dia_seco': seco_i},
           'noaa': {'error_mediano_pct': round(100 * statistics.median(err_n)) if err_n else None, 'casos_con_lluvia': len(err_n), 'aciertos_dia_seco': seco_n},
           'umbral_confiable_pct': 30, 'dias': out,
           'actualizado': datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')}
    json.dump(res, open(VAL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


def diagnostico():
    """Revisión manual: coordenadas reales de las celdas y desglose del satélite (microondas, infrarrojo, sin calibrar,
    índice de calidad) en las horas fuertes del 22/12, más el total de la corrida tardía (más precisa) donde exista."""
    op = abridor(os.environ['EARTHDATA_USER'], os.environ['EARTHDATA_PASS'])
    lug = {k: PUNTOS[k] for k in ('Corrientes Capital', 'Ituzaingó', 'Mercedes', 'Monte Caseros', 'Goya') if k in PUNTOS}
    vs = ['precipitation', 'precipitationUncal', 'IRprecipitation', 'MWprecipitation', 'precipitationQualityIndex']
    tot = {}
    for prod, cod in (('E', 'GPM_3IMERGHHE.07'), ('L', 'GPM_3IMERGHHL.07')):
        base = BASE.replace('GPM_3IMERGHHE.07', cod)
        t = datetime.datetime(2026, 12, 22, 6, 0, tzinfo=datetime.timezone.utc)
        listados = {}
        while t < datetime.datetime(2026, 12, 23, 6, 0, tzinfo=datetime.timezone.utc):
            d = base.replace('/opendap/', '/data/') + t.strftime('%Y/%j/')
            try:
                if d not in listados:
                    listados[d] = op.open(d, timeout=40).read().decode('utf-8', 'ignore')
                m = re.search(r'(3B-HHR-%s\.MS\.MRG\.3IMERG\.%s-S%s-E\d{6}\.\d{4}\.V\w+\.HDF5)' % (prod, t.strftime('%Y%m%d'), t.strftime('%H%M%S')), listados[d])
                if m:
                    for loc, (la, lo) in lug.items():
                        i, j = int((lo + 180) / 0.1), int((la + 90) / 0.1)
                        sel = ','.join('%s[0:0][%d:%d][%d:%d]' % (v, i, i, j, j) for v in (vs if prod == 'E' and t.hour in (9, 12) else vs[:1]))
                        if prod == 'E' and t.hour == 9 and t.minute == 0:
                            sel += ',lat[%d:%d],lon[%d:%d]' % (j, j, i, i)
                        tx = op.open(base + t.strftime('%Y/%j/') + m.group(1) + '.ascii?' + sel, timeout=60).read().decode('utf-8', 'ignore')
                        nums = re.findall(r'^([\w.]+)(?:\[0\]\[0\])?,\s*(-?[\d.]+)', tx, flags=re.M)
                        val = dict((a.split('.')[-1], float(b)) for a, b in nums)
                        if len(sel.split(',')) > 1:
                            print(prod, t.strftime('%d %H:%M UTC'), loc, val)
                        p = val.get('precipitation')
                        if p is not None and p >= 0:
                            tot.setdefault(prod, {}).setdefault(loc, [0, 0])
                            tot[prod][loc][0] += p * 0.5; tot[prod][loc][1] += 1
            except Exception as e:
                print(prod, t, e)
            t += datetime.timedelta(minutes=30)
    for prod, d in tot.items():
        print('TOTAL', prod, {k: (round(v[0], 1), v[1]) for k, v in d.items()})


if __name__ == '__main__':
    if os.environ.get('IMERG_DIAG'):
        diagnostico(); sys.exit(0)
    try:
        sys.exit(main())
    except Exception as e:
        print('IMERG: error inesperado', e)
        sys.exit(0)
