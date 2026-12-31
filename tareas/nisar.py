"""Radar NISAR (NASA e ISRO, banda L) sobre las localidades ribereñas de Corrientes.

La banda L (24 cm) atraviesa el follaje: el agua debajo de los árboles y entre las casas devuelve un rebote doble
(muy brillante en HH), mientras que el agua abierta queda oscura. Sentinel-1 (banda C) no ve esa agua.
Datos abiertos del ASF DAAC; producto GCOV (geocodificado, 20 m). Necesita EARTHDATA_USER y EARTHDATA_PASS.

Corre sola todos los días (vigila si hay pasada nueva; hay una cada 6 días, con dos órbitas). Para cada pasada descarga el archivo, recorta un cuadro de 8 km alrededor de cada localidad y guarda
HH y HV en dB (data/nisar/<localidad>_<fecha>_<orbita>.npz). Borra el archivo grande al terminar.
"""
import csv, io, json, os, subprocess, sys, tempfile, urllib.request
import numpy as np

LUG = {  # localidades con evacuados o cerca de la cota de evacuación (31/12/2026); Corrientes Capital es además el control
    'paso_de_la_patria': (-27.316, -58.572), 'itati': (-27.270, -58.243), 'corrientes_capital': (-27.470, -58.830),
    'san_luis_del_palmar': (-27.508, -58.556), 'empedrado': (-27.951, -58.806), 'isla_apipe': (-27.500, -56.800),
    'ituzaingo': (-27.590, -56.690), 'ita_ibate': (-27.430, -57.340), 'yahape': (-27.370, -57.650),
    'bella_vista': (-28.510, -59.040), 'santa_lucia': (-28.990, -59.100), 'goya': (-29.140, -59.260),
    'esquina': (-30.010, -59.530), 'paso_de_los_libres': (-29.710, -57.090), 'monte_caseros': (-30.250, -57.640),
}
MEDIO = 4000  # metros a cada lado
API = 'https://api.daac.asf.alaska.edu/services/search/param'
SAL = 'data/nisar'
FOT = 'assets/nisar'
REF = {'A': '20261004', 'D': '20260930'}  # pasadas de referencia en época seca (río a 4,1 m)
NOMBRE = {'paso_de_la_patria': 'Paso de la Patria', 'itati': 'Itatí', 'corrientes_capital': 'Corrientes Capital',
          'san_luis_del_palmar': 'San Luis del Palmar', 'empedrado': 'Empedrado', 'isla_apipe': 'Isla Apipé',
          'ituzaingo': 'Ituzaingó', 'ita_ibate': 'Itá Ibaté', 'yahape': 'Yahapé', 'bella_vista': 'Bella Vista',
          'santa_lucia': 'Santa Lucía', 'goya': 'Goya', 'esquina': 'Esquina', 'paso_de_los_libres': 'Paso de los Libres',
          'monte_caseros': 'Monte Caseros'}


def referencia(nom, orb):
    """Pasada seca de referencia: la primera disponible de esa localidad y órbita (fines de septiembre o comienzos de octubre)."""
    if nom in ('paso_de_la_patria', 'itati', 'corrientes_capital', 'san_luis_del_palmar', 'empedrado') and orb in REF:
        return REF[orb]
    fs = sorted(f[:-4].rsplit('_', 2)[1] for f in os.listdir(SAL) if f.startswith(nom + '_') and f.endswith(f'_{orb}.npz') and not f.startswith('mascara_'))
    return fs[0] if fs else None


def mascara(nom, x, y, epsg):
    """Zona urbana (Landsat, NASA) en la grilla del radar, y el pueblo: la mancha urbana que contiene el centro de la localidad."""
    from PIL import Image
    from pyproj import Transformer
    from scipy.ndimage import binary_closing, label
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import nasa_mapas as NM
    X, Y = np.meshgrid(x, y)
    lo, la = Transformer.from_crs(epsg, 4326, always_xy=True).transform(X, Y)
    b = (la.min(), lo.min(), la.max(), lo.max()); n = 1000
    q = ('?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:4326&BBOX=%.5f,%.5f,%.5f,%.5f&WIDTH=%d&HEIGHT=%d'
         '&FORMAT=image/png&TRANSPARENT=TRUE&LAYERS=Landsat_Human_Built-up_And_Settlement_Extent' % (b + (n, n)))
    im = np.array(Image.open(io.BytesIO(NM.bajar(NM.WMS + q))).convert('RGB'))
    cx = np.clip(((lo - b[1]) / (b[3] - b[1]) * (n - 1)).round().astype(int), 0, n - 1)
    cy = np.clip(((b[2] - la) / (b[2] - b[0]) * (n - 1)).round().astype(int), 0, n - 1)
    p = im[cy, cx]; U = (p[..., 0] == 217) & (p[..., 1] == 95) & (p[..., 2] == 2)
    la0, lo0 = LUG[nom]
    tx, ty = Transformer.from_crs(4326, epsg, always_xy=True).transform(lo0, la0)
    i = int(np.argmin(abs(y - ty))); j = int(np.argmin(abs(x - tx)))
    L, _ = label(binary_closing(U, iterations=3))
    k = L[max(i - 15, 0):i + 15, max(j - 15, 0):j + 15]
    P = (L == np.bincount(k[k > 0]).argmax()) & U if (k > 0).any() else U
    np.savez_compressed(f'{SAL}/mascara_{nom}.npz', urbano=U, pueblo=P)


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
    rf = referencia(nom, orb)
    if not rf or rf == fecha:
        return None
    r = f'{SAL}/{nom}_{rf}_{orb}.npz'
    a = f'{SAL}/{nom}_{fecha}_{orb}.npz'
    m = f'{SAL}/mascara_{nom}.npz'
    if not (os.path.exists(r) and os.path.exists(a)):
        return None
    if not os.path.exists(m):
        try:
            z = np.load(a); mascara(nom, z['x'], z['y'], int(z['epsg']))
        except Exception as e:
            print('  máscara', nom, e); return None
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
    """Sentinel-1 (agua, NASA OPERA) sobre cada localidad, para el mapa: guarda una capa transparente por pasada
    (azul: agua habitual, celeste: agua nueva respecto de la primera pasada seca). Solo consulta días nuevos."""
    import datetime
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from PIL import Image
    import nasa_mapas as NM
    ruta = f'{SAL}/sentinel_fechas.json'
    try:
        F = json.load(open(ruta))
    except Exception:
        F = {}
    if F.get('_version') != 3:
        F = {'_version': 3}
    hoy = datetime.date.today(); W_, H_ = 500, 400; DLA, DLO = 0.04, 0.05
    os.makedirs(FOT, exist_ok=True)
    for nom, (la, lo) in LUG.items():
        k = NOMBRE[nom]
        L = F.setdefault(k, {'fechas': [], 'revisado': '2026-09-24', 'caja': [la - DLA, lo - DLO, la + DLA, lo + DLO], 'ref': None})
        dd = datetime.date.fromisoformat(L['revisado']) + datetime.timedelta(days=1)
        ref = None
        if L['ref']:
            try:
                ref = np.load(f'{SAL}/s1ref_{nom}.npy')
            except Exception:
                ref = None
        while dd <= hoy:
            q = ('?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:4326&BBOX=%.4f,%.4f,%.4f,%.4f&WIDTH=%d&HEIGHT=%d'
                 '&FORMAT=image/png&TRANSPARENT=TRUE&LAYERS=%s&TIME=%s' % (la - DLA, lo - DLO, la + DLA, lo + DLO, W_, H_, NM.RADAR, dd.isoformat()))
            try:
                a = np.array(Image.open(io.BytesIO(NM.bajar(NM.WMS + q))).convert('RGBA'))
            except Exception:
                break
            A = a[..., 3] > 0
            if A.mean() > 0.12:
                w = A & (((a[..., 0] == 0) & (a[..., 1] == 0) & (a[..., 2] == 255)) | ((a[..., 0] == 0) & (a[..., 1] == 255) & (a[..., 2] == 0)))
                if ref is None and dd <= datetime.date(2026, 10, 12):
                    ref = w; np.save(f'{SAL}/s1ref_{nom}.npy', w); L['ref'] = dd.isoformat()
                o = np.zeros((H_, W_, 4), 'uint8'); o[~A] = (90, 90, 90, 110)  # gris: esa pasada no cubrió la zona
                if ref is not None:
                    o[w & ref] = (30, 100, 230, 150); o[w & ~ref] = (0, 220, 255, 230)
                else:
                    o[w] = (30, 100, 230, 150)
                Image.fromarray(o, 'RGBA').save(f'{FOT}/s1_{nom}_{dd.isoformat()}.png', optimize=True)
                L['fechas'].append(dd.isoformat()); L.setdefault('cobertura', {})[dd.isoformat()] = round(float(A.mean()), 2)
            if dd < hoy - datetime.timedelta(days=3):
                L['revisado'] = dd.isoformat()
            dd += datetime.timedelta(days=1)
        L['fechas'] = sorted(set(L['fechas']))
    json.dump(F, open(ruta, 'w'), ensure_ascii=False, indent=0)


def resumen():
    filas = []
    for fn in sorted(os.listdir(SAL)):
        if fn.endswith('.npz') and not fn.startswith('mascara_'):
            nom, fecha, orb = fn[:-4].rsplit('_', 2)
            r = analizar(nom, fecha, orb)
            if r:
                filas.append(r)
    filas.sort(key=lambda f: (f['localidad'], f['fecha']))
    ctl = {(f['fecha'], f['orbita']): f['senal_moderada_pct'] for f in filas if f['localidad'] == 'Corrientes Capital'}
    for f in filas:  # si el control sin desborde marca más de 3 %, la pasada está alterada (lluvia, suelo mojado)
        c = ctl.get((f['fecha'], f['orbita']))
        f['control_capital_pct'] = c
        f['confiable'] = c is None or c <= 3  # sin control (pasada que no cubre Capital): se publica igual, aclarado
        f['referencia'] = referencia([k for k, v in NOMBRE.items() if v == f['localidad']][0], f['orbita'])
    json.dump({'actualizado': __import__('datetime').datetime.utcnow().strftime('%Y-%m-%dT%H:%MZ'),
               'fuente': 'NISAR (NASA-ISRO), radar banda L, producto GCOV de 20 m, ASF DAAC. Cálculo no oficial del Tablero Ciudadano.',
               'metodo': 'Aumento de la retrodispersión HH respecto de una pasada seca de la misma órbita (4/10/2026 o 30/9/2026), corregido por el cambio medio fuera de la zona urbana. Es un mínimo: el radar solo marca agua donde se produce doble rebote.',
               'control': 'Corrientes Capital, sin desborde, sirve de control de falsas alarmas.',
               'pasadas': filas}, open(f'{SAL}/resumen.json', 'w'), ensure_ascii=False, indent=1)
    return filas


def pasadas():
    """Pasadas NISAR GCOV doble polarización sobre cada localidad. Devuelve (fecha, órbita, url, localidades que cubre)."""
    m = {}
    for nom, (la, lo) in LUG.items():
        q = API + f'?platform=NISAR&intersectsWith=POINT({lo}%20{la})&start=2026-09-20&output=csv&maxResults=500'
        try:
            txt = urllib.request.urlopen(q, timeout=90).read().decode()
        except Exception as e:
            print('  búsqueda', nom, e); continue
        for r in csv.DictReader(io.StringIO(txt)):
            u = r['URL']
            if not ('GCOV' in u and u.endswith('.h5') and '_DHDH_' in u):
                continue
            pz = u.split('/')[-1].split('_')
            k = (pz[11][:8], pz[6], pz[5], pz[7])  # fecha, órbita, trayectoria, cuadro
            if k not in m:
                m[k] = [u, set()]
            elif 'PROVISIONAL' in m[k][0] and 'PROVISIONAL' not in u:
                m[k][0] = u
            m[k][1].add(nom)
    pedidas = os.environ.get('NISAR_FECHAS', '').split()
    out = [(k[0], k[1], v[0], sorted(v[1])) for k, v in sorted(m.items())]
    if pedidas:
        out = [o for o in out if o[0] in pedidas]
    return out


def bajar(url, dest, netrc):
    c = os.path.join(os.path.dirname(netrc), 'cookies')
    r = subprocess.run(['curl', '-sS', '-L', '-f', '--netrc-file', netrc, '-b', c, '-c', c, '-o', dest, url])
    return r.returncode == 0


def recortar(h5, fecha, orb, noms=None):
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
        if noms is not None and nom not in noms:
            continue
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
    for fecha, orb, url, noms in pasadas():
        noms = [n for n in noms if f'{n}_{fecha}_{orb}.npz' not in hechas]
        if not noms:
            continue
        h5 = os.path.join(tmp, 'g.h5')
        print('NISAR', fecha, orb, flush=True)
        if not bajar(url, h5, netrc):
            print('  no se pudo bajar'); continue
        try:
            n = recortar(h5, fecha, orb, noms)
            hechas |= {f'{x}_{fecha}_{orb}.npz' for x in noms}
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
