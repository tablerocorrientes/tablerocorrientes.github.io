"""Radar NISAR (NASA e ISRO, banda L) sobre las localidades ribereñas de Corrientes.

La banda L (24 cm) atraviesa el follaje: el agua debajo de los árboles y entre las casas devuelve un rebote doble
(muy brillante en HH), mientras que el agua abierta queda oscura. Sentinel-1 (banda C) no ve esa agua.
Datos abiertos del ASF DAAC; producto GCOV (geocodificado, 20 m). Necesita EARTHDATA_USER y EARTHDATA_PASS.

Corre sola todos los días (vigila si hay pasada nueva; hay una cada 6 días, con dos órbitas). Para cada pasada descarga el archivo, recorta un cuadro de 8 km alrededor de cada localidad y guarda
HH y HV en dB (data/nisar/<localidad>_<fecha>_<orbita>.npz). Borra el archivo grande al terminar.
"""
import csv, io, json, os, subprocess, sys, tempfile, urllib.request
import numpy as np

LUG = {
    'paso_de_la_patria': (-27.316, -58.572),
    'itati': (-27.270, -58.243),
    'corrientes_capital': (-27.470, -58.830),
    'san_luis_del_palmar': (-27.508, -58.556),
    'empedrado': (-27.951, -58.806),
}
MEDIO = 4000  # metros a cada lado
API = 'https://api.daac.asf.alaska.edu/services/search/param'
SAL = 'data/nisar'
FOT = 'assets/nisar'
REF = {'A': '20261004', 'D': '20260930'}  # pasadas de referencia en época seca (río a 4,1 m)
NOMBRE = {'paso_de_la_patria': 'Paso de la Patria', 'itati': 'Itatí', 'corrientes_capital': 'Corrientes Capital',
          'san_luis_del_palmar': 'San Luis del Palmar', 'empedrado': 'Empedrado'}


def suave(a, k=5):
    """Promedio móvil k x k en potencia lineal, devuelto en dB (reduce el moteado del radar)."""
    p = np.nan_to_num(10 ** (a.astype('float64') / 10), nan=0.0)
    c = np.pad(p, k // 2, mode='edge').cumsum(0).cumsum(1)
    c = np.pad(c, ((1, 0), (1, 0)))
    s = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    with np.errstate(divide='ignore'):
        return 10 * np.log10(s / (k * k))


def analizar(nom, fecha, orb):
    """Compara con la referencia seca. Señal de agua: HH sube 2 dB o más (moderada) o 3 dB o más (fuerte)
    respecto de la época seca, corregido por el cambio medio del campo. Devuelve porcentajes y guarda la foto."""
    from PIL import Image
    r = f'{SAL}/{nom}_{REF[orb]}_{orb}.npz'
    a = f'{SAL}/{nom}_{fecha}_{orb}.npz'
    m = f'{SAL}/mascara_{nom}.npz'
    if not (os.path.exists(r) and os.path.exists(a) and os.path.exists(m)):
        return None
    U = np.load(m)['urbano']; P = np.load(m)['pueblo']
    L0 = suave(np.load(r)['HH']); L1 = suave(np.load(a)['HH'])
    if L0.shape != P.shape or L1.shape != P.shape:
        return None
    off = np.nanmedian((L1 - L0)[~U]); d = L1 - L0 - off
    g = (np.clip((L1 + 24) / 22, 0, 1) * 255).astype('uint8')
    rgb = np.dstack([g, g, g])
    rgb[(d >= 2) & (d < 3) & P] = (255, 150, 40)
    rgb[(d >= 3) & P] = (255, 40, 40)
    bd = P.copy()
    for _ in range(2):
        bd = bd | np.roll(bd, 1, 0) | np.roll(bd, -1, 0) | np.roll(bd, 1, 1) | np.roll(bd, -1, 1)
    rgb[bd & ~P] = (255, 230, 0)
    os.makedirs(FOT, exist_ok=True)
    Image.fromarray(rgb).resize((800, 800), Image.NEAREST).save(f'{FOT}/{nom}_{fecha}_{orb}.png', optimize=True)
    caja = capa_geo(nom, fecha, orb, np.load(a)['x'], np.load(a)['y'], int(np.load(a)['epsg']), d, P, bd)
    return {'localidad': NOMBRE[nom], 'fecha': f'{fecha[:4]}-{fecha[4:6]}-{fecha[6:]}', 'orbita': orb,
            'senal_fuerte_pct': round(float(100 * (d >= 3)[P].mean()), 1),
            'senal_moderada_pct': round(float(100 * (d >= 2)[P].mean()), 1),
            'pueblo_km2': round(float(P.sum() * 0.0004), 1), 'foto': f'{FOT}/{nom}_{fecha}_{orb}.png',
            'capa': f'{FOT}/capa_{nom}_{fecha}_{orb}.png', 'caja': caja}


def capa_geo(nom, fecha, orb, x, y, epsg, d, P, bd):
    """Capa transparente en latitud y longitud (para el mapa): señal fuerte, moderada y contorno del pueblo.
    Devuelve la caja [sur, oeste, norte, este]."""
    from PIL import Image
    from pyproj import Transformer
    tr = Transformer.from_crs(epsg, 4326, always_xy=True)
    lo, la = tr.transform([x[0], x[-1], x[0], x[-1]], [y[0], y[0], y[-1], y[-1]])
    S, N_, O, E = min(la), max(la), min(lo), max(lo)
    n = 600
    LO, LA = np.meshgrid(np.linspace(O, E, n), np.linspace(N_, S, n))
    X, Y = Transformer.from_crs(4326, epsg, always_xy=True).transform(LO, LA)
    dx = x[1] - x[0]; dy = y[1] - y[0]
    j = np.round((X - x[0]) / dx).astype(int); i = np.round((Y - y[0]) / dy).astype(int)
    ok = (i >= 0) & (i < len(y)) & (j >= 0) & (j < len(x))
    i = np.clip(i, 0, len(y) - 1); j = np.clip(j, 0, len(x) - 1)
    out = np.zeros((n, n, 4), 'uint8')
    dd = d[i, j]; pp = P[i, j] & ok; bb = bd[i, j] & ~P[i, j] & ok
    out[(dd >= 2) & (dd < 3) & pp] = (255, 150, 40, 220)
    out[(dd >= 3) & pp] = (230, 20, 30, 235)
    out[bb] = (255, 230, 0, 255)
    Image.fromarray(out, 'RGBA').save(f'{FOT}/capa_{nom}_{fecha}_{orb}.png', optimize=True)
    return [round(S, 5), round(O, 5), round(N_, 5), round(E, 5)]


def fechas_sentinel():
    """Días con pasada de Sentinel-1 (agua, NASA OPERA) sobre cada localidad, para el mapa. Solo consulta días nuevos."""
    import datetime
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from PIL import Image
    import nasa_mapas as NM
    ruta = f'{SAL}/sentinel_fechas.json'
    try:
        F = json.load(open(ruta))
    except Exception:
        F = {}
    hoy = datetime.date.today()
    for nom, (la, lo) in LUG.items():
        k = NOMBRE[nom]; L = F.setdefault(k, {'fechas': [], 'revisado': '2026-09-25'})
        dd = datetime.date.fromisoformat(L['revisado']) + datetime.timedelta(days=1)
        while dd <= hoy:
            q = ('?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:4326&BBOX=%.4f,%.4f,%.4f,%.4f&WIDTH=90&HEIGHT=70'
                 '&FORMAT=image/png&TRANSPARENT=TRUE&LAYERS=%s&TIME=%s' % (la - 0.04, lo - 0.05, la + 0.04, lo + 0.05, NM.RADAR, dd.isoformat()))
            try:
                A = np.array(Image.open(io.BytesIO(NM.bajar(NM.WMS + q))).convert('RGBA'))[..., 3]
                if (A > 0).mean() > 0.3:
                    L['fechas'].append(dd.isoformat())
                if dd < hoy - datetime.timedelta(days=3):
                    L['revisado'] = dd.isoformat()
            except Exception:
                break
            dd += datetime.timedelta(days=1)
        L['fechas'] = sorted(set(L['fechas']))
    json.dump(F, open(ruta, 'w'), ensure_ascii=False, indent=0)


def resumen():
    filas = []
    for fn in sorted(os.listdir(SAL)):
        if fn.endswith('.npz') and not fn.startswith('mascara_'):
            nom, fecha, orb = fn[:-4].rsplit('_', 2)
            if fecha == REF.get(orb):
                continue
            r = analizar(nom, fecha, orb)
            if r:
                filas.append(r)
    filas.sort(key=lambda f: (f['localidad'], f['fecha']))
    ctl = {(f['fecha'], f['orbita']): f['senal_moderada_pct'] for f in filas if f['localidad'] == 'Corrientes Capital'}
    for f in filas:  # si el control sin desborde marca más de 3 %, la pasada está alterada (lluvia, suelo mojado)
        c = ctl.get((f['fecha'], f['orbita']))
        f['control_capital_pct'] = c
        f['confiable'] = c is not None and c <= 3
    json.dump({'actualizado': __import__('datetime').datetime.utcnow().strftime('%Y-%m-%dT%H:%MZ'),
               'fuente': 'NISAR (NASA-ISRO), radar banda L, producto GCOV de 20 m, ASF DAAC. Cálculo no oficial del Tablero Ciudadano.',
               'metodo': 'Aumento de la retrodispersión HH respecto de una pasada seca de la misma órbita (4/10/2026 o 30/9/2026), corregido por el cambio medio fuera de la zona urbana. Es un mínimo: el radar solo marca agua donde se produce doble rebote.',
               'control': 'Corrientes Capital, sin desborde, sirve de control de falsas alarmas.',
               'pasadas': filas}, open(f'{SAL}/resumen.json', 'w'), ensure_ascii=False, indent=1)
    return filas


def pasadas():
    q = API + '?platform=NISAR&intersectsWith=POINT(-58.57%20-27.31)&start=2026-09-25&output=csv&maxResults=500'
    txt = urllib.request.urlopen(q, timeout=60).read().decode()
    out = []
    for r in csv.DictReader(io.StringIO(txt)):
        u = r['URL']
        if 'GCOV' in u and u.endswith('.h5') and '_DHDH_' in u:
            n = u.split('/')[-1]
            p = n.split('_')
            out.append((p[11][:8], p[6], u))  # fecha, A/D, url
    pedidas = os.environ.get('NISAR_FECHAS', '').split()
    m = {}
    for f_, o_, u_ in sorted(set(out)):
        if (f_, o_) not in m or 'PROVISIONAL' in m[(f_, o_)]:
            m[(f_, o_)] = u_
    out = [(k[0], k[1], v) for k, v in sorted(m.items())]
    if pedidas:
        out = [o for o in out if o[0] in pedidas]
    return out


def bajar(url, dest, netrc):
    c = os.path.join(os.path.dirname(netrc), 'cookies')
    r = subprocess.run(['curl', '-sS', '-L', '-f', '--netrc-file', netrc, '-b', c, '-c', c, '-o', dest, url])
    return r.returncode == 0


def recortar(h5, fecha, orb):
    import h5py
    from pyproj import Transformer
    f = h5py.File(h5, 'r')
    g = None
    for k in ('/science/LSAR/GCOV/grids/frequencyA',):
        if k in f:
            g = f[k]
    if g is None:
        f.visit(lambda n: print('  ', n) if n.count('/') < 6 else None)
        return 0
    x = g['xCoordinates'][:]; y = g['yCoordinates'][:]
    epsg = int(g['projection'][()]) if 'projection' in g else 32721
    tr = Transformer.from_crs(4326, epsg, always_xy=True)
    n = 0
    for nom, (la, lo) in LUG.items():
        cx, cy = tr.transform(lo, la)
        ix = np.where((x > cx - MEDIO) & (x < cx + MEDIO))[0]
        iy = np.where((y > cy - MEDIO) & (y < cy + MEDIO))[0]
        if len(ix) < 50 or len(iy) < 50:
            continue
        sl = (slice(iy[0], iy[-1] + 1), slice(ix[0], ix[-1] + 1))
        d = {}
        for pol in ('HHHH', 'HVHV'):
            if pol in g:
                a = g[pol][sl].astype('float32')
                with np.errstate(divide='ignore', invalid='ignore'):
                    d[pol[:2]] = (10 * np.log10(a)).astype('float16')
        if not d or np.isfinite(d['HH']).mean() < 0.5:
            continue
        os.makedirs(SAL, exist_ok=True)
        np.savez_compressed(f'{SAL}/{nom}_{fecha}_{orb}.npz', x=x[ix], y=y[iy], epsg=epsg, **d)
        n += 1
    f.close()
    return n


def main():
    usr, pwd = os.environ.get('EARTHDATA_USER', '').strip(), os.environ.get('EARTHDATA_PASS', '').strip()
    if not usr or not pwd:
        print('NISAR: faltan los secretos EARTHDATA_USER y EARTHDATA_PASS')
        return 1
    tmp = tempfile.mkdtemp()
    netrc = os.path.join(tmp, 'netrc')
    with open(netrc, 'w') as fh:
        fh.write(f'machine urs.earthdata.nasa.gov login {usr} password {pwd}\n')
    os.chmod(netrc, 0o600)
    hechas = set(os.listdir(SAL)) if os.path.isdir(SAL) else set()
    hechas_hoy = []
    for fecha, orb, url in pasadas():
        if any(h.endswith(f'_{fecha}_{orb}.npz') for h in hechas):
            continue
        h5 = os.path.join(tmp, 'g.h5')
        print('NISAR', fecha, orb, flush=True)
        if not bajar(url, h5, netrc):
            print('  no se pudo bajar'); continue
        try:
            n = recortar(h5, fecha, orb)
        except Exception as e:
            print('  error', e); n = 0
        os.remove(h5)
        hechas_hoy.append({'fecha': fecha, 'orbita': orb, 'recortes': n})
        print('  recortes', n, flush=True)
    os.makedirs(SAL, exist_ok=True)
    idx = sorted(x for x in os.listdir(SAL) if x.endswith('.npz') and not x.startswith('mascara_'))
    json.dump({'archivos': idx}, open(f'{SAL}/indice.json', 'w'), ensure_ascii=False, indent=0)
    print(json.dumps(hechas_hoy))
    filas = resumen()
    print('fotos', len(filas))
    try:
        fechas_sentinel()
    except Exception as e:
        print('fechas Sentinel-1:', e)
    return 0


if __name__ == '__main__':
    sys.exit(main())
