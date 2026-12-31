"""Radar NISAR (NASA e ISRO, banda L) sobre las localidades ribereñas de Corrientes.

La banda L (24 cm) atraviesa el follaje: el agua debajo de los árboles y entre las casas devuelve un rebote doble
(muy brillante en HH), mientras que el agua abierta queda oscura. Sentinel-1 (banda C) no ve esa agua.
Datos abiertos del ASF DAAC; producto GCOV (geocodificado, 20 m). Necesita EARTHDATA_USER y EARTHDATA_PASS.

Para cada pasada descarga el archivo, recorta un cuadro de 8 km alrededor de cada localidad y guarda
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
    resumen = []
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
        resumen.append({'fecha': fecha, 'orbita': orb, 'recortes': n})
        print('  recortes', n, flush=True)
    os.makedirs(SAL, exist_ok=True)
    idx = sorted(x for x in os.listdir(SAL) if x.endswith('.npz'))
    json.dump({'archivos': idx}, open(f'{SAL}/indice.json', 'w'), ensure_ascii=False, indent=0)
    print(json.dumps(resumen))
    return 0


if __name__ == '__main__':
    sys.exit(main())
