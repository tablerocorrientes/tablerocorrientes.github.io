#!/usr/bin/env python3
"""Lluvia estimada por el satélite GPM IMERG de la NASA (corrida temprana, cada media hora, celdas de unos 10 km,
publicada con unas 4 a 6 horas de demora). Necesita los secretos EARTHDATA_USER y EARTHDATA_PASS (cuenta Earthdata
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
BASE = 'https://gpm1.gesdisc.eosdis.nasa.gov/opendap/GPM_L3/GPM_3IMERGHHE.07/'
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
    m = re.search(r'(3B-HHR-E\.MS\.MRG\.3IMERG\.%s-S%s-E\d{6}\.\d{4}\.V\w+\.HDF5)' % (t.strftime('%Y%m%d'), t.strftime('%H%M%S')), lst)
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
    ahora = datetime.datetime.now(datetime.timezone.utc)
    t0 = ahora.replace(minute=0 if ahora.minute < 30 else 30, second=0, microsecond=0)
    nuevos, listados = 0, {}
    for k in range(8, 100):   # de 4 a 50 horas atrás, de a media hora (solo lo que falta)
        t = t0 - datetime.timedelta(minutes=30 * k)
        clave = t.strftime('%Y%m%d%H%M')
        if clave in leidos:
            continue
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
    C['_aviso'] = 'Estimación satelital NASA GPM IMERG (corrida temprana), mm por hora local; no es una medición.'
    C['_actualizado'] = datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')
    json.dump(C, open(SAL, 'w', encoding='utf-8'), ensure_ascii=False)
    validar(C)
    print('IMERG: %d medias horas nuevas' % nuevos)
    return 0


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


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('IMERG: error inesperado', e)
        sys.exit(0)
