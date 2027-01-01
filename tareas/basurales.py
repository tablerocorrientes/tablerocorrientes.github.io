"""Seguimiento satelital de los tres centros de transferencia de residuos de Corrientes Capital.
Registra cada imagen nueva sin nubes sobre el lugar: Sentinel-2 (Copernicus, 10 m) y CBERS-4A WPM (INPE, 2 m).
Además controla si Esri publicó una versión nueva de su archivo de alta resolución (Wayback); en ese caso solo la anota.
Se muestra en Satélites, ficha Basurales (index.html). Muestra cambios del terreno, no identifica residuos por sí solo.
Guarda recortes en assets/basurales/<lugar>/ y el índice en data/basurales.json.

Uso: python3 tareas/basurales.py [días hacia atrás, por defecto 45]"""
import json, math, os, sys, time
from datetime import datetime, timedelta, timezone
import numpy as np, rasterio, requests
from PIL import Image
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds

os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIAS = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1] else 45
LUGARES = {  # nombre, lat, lon, medio lado en metros (Sentinel-2, CBERS)
    'rizzuto': ('Calle Rizzuto, barrio Hipódromo', -27.4704, -58.8012, 600, 170),
    'pirayui': ('Milán y Suecia, barrio Pirayuí', -27.5043, -58.7879, 600, 170),
    'sapucay': ('Ruta 5, km 4, barrio Sapucay', -27.49505, -58.73984, 600, 170),
}
IDX = 'data/basurales.json'
try:
    idx = json.load(open(IDX))
except FileNotFoundError:
    idx = {'nota': 'Registro satelital de los centros de transferencia. Muestra cambios del terreno; no identifica residuos por sí solo.',
           'imagenes': [], 'descartadas': [], 'esri_wayback': {}}
vistos = {(i['lugar'], i['id']) for i in idx['imagenes'] + idx['descartadas']}
fin = datetime.now(timezone.utc)
RANGO = f"{fin - timedelta(days=DIAS):%Y-%m-%dT00:00:00Z}/{fin:%Y-%m-%dT%H:%M:%SZ}"
errores = []


def escribir():
    idx['imagenes'].sort(key=lambda i: (i['lugar'], i['fecha'], i['satelite']))
    os.makedirs('data', exist_ok=True)
    with open(IDX + '.tmp', 'w') as a:
        json.dump(idx, a, ensure_ascii=False, indent=1)
    os.replace(IDX + '.tmp', IDX)


def buscar(url, col, la, lo):
    r = requests.post(url, json={'collections': [col], 'intersects': {'type': 'Point', 'coordinates': [lo, la]},
                                 'datetime': RANGO, 'limit': 100}, timeout=90)
    r.raise_for_status()
    return r.json()['features']


def leer(url, la, lo, m, px, rs, bandas=1):
    R = 6378137; q = m / math.cos(math.radians(la))
    x = R * math.radians(lo); y = R * math.log(math.tan(math.pi / 4 + math.radians(la) / 2))
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='60', GDAL_HTTP_MAX_RETRY='3'):
        with rasterio.open(url) as d, WarpedVRT(d, crs='EPSG:3857', resampling=rs) as v:
            n = (bandas, px, px) if bandas > 1 else (px, px)
            return v.read(list(range(1, bandas + 1)) if bandas > 1 else 1, out_shape=n, resampling=rs,
                          window=from_bounds(x - q, y - q, x + q, y + q, v.transform)).astype(float)


def realce(c, lo, hi):
    return np.clip((c - lo) / max(hi - lo, 1), 0, 1) ** .85 * 255


def guardar(k, f, sat, arr, res, extra):
    dia = f['properties']['datetime'][:10]
    ruta = f'assets/basurales/{k}/{k}_{sat}_{dia}.jpg'
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    Image.fromarray(arr.astype('uint8')).save(ruta, quality=93)
    idx['imagenes'].append({'lugar': k, 'nombre': LUGARES[k][0], 'fecha': dia, 'satelite': sat, 'resolucion_m': res,
                            'id': f['id'], 'archivo': ruta, 'registrada': f'{fin:%Y-%m-%dT%H:%MZ}', **extra})
    escribir()
    print('nueva', ruta, flush=True)


def descartar(k, f, sat, motivo):
    idx['descartadas'].append({'lugar': k, 'fecha': f['properties']['datetime'][:10], 'satelite': sat, 'id': f['id'], 'motivo': motivo})


def sentinel(k):
    _, la, lo, m, _ = LUGARES[k]; dias = {(i['lugar'], i['fecha']) for i in idx['imagenes'] if i['satelite'] == 'sentinel2'}
    for f in buscar('https://earth-search.aws.element84.com/v1/search', 'sentinel-2-l2a', la, lo):
        if (k, f['id']) in vistos or (k, f['properties']['datetime'][:10]) in dias:
            continue
        try:
            # nubes, sombras o sin dato SOBRE EL LUGAR (capa de clasificación), no en toda la escena
            scl = leer(f['assets']['scl']['href'], la, lo, m, 60, Resampling.nearest)
            mal = float(np.isin(scl, (0, 1, 3, 8, 9, 10)).mean())
            if mal > .10:
                descartar(k, f, 'sentinel2', f'nubes, sombra o sin dato en {mal:.0%} del recorte'); continue
            a = leer(f['assets']['visual']['href'], la, lo, m, 720, Resampling.bilinear, 3).transpose(1, 2, 0)
            lo_, hi = np.percentile(a, [1, 99.5])
            guardar(k, f, 'sentinel2', realce(a, lo_, hi), 10, {'nubes_pct': round(mal * 100, 1), 'credito': 'Copernicus Sentinel-2 modificado'})
            dias.add((k, f['properties']['datetime'][:10]))
        except Exception as e:
            errores.append(f'sentinel2 {k} {f["id"]}: {str(e)[:120]}')


def cbers(k, col):
    _, la, lo, _, m = LUGARES[k]
    for f in buscar('https://data.inpe.br/bdc/stac/v1/search', col, la, lo):
        if (k, f['id']) in vistos:
            continue
        try:
            A = f['assets']
            pan = leer(A['BAND0']['href'], la, lo, m, 800, Resampling.cubic)
            if (pan <= 0).mean() > .05:
                descartar(k, f, 'cbers4a', 'sin dato sobre el lugar'); continue
            rgb = [leer(A[f'BAND{b}']['href'], la, lo, m, 800, Resampling.bilinear) for b in (3, 2, 1)]
            i1 = np.mean(rgb, 0); i2 = (pan - pan.mean()) / max(pan.std(), 1) * i1.std() + i1.mean()
            g = np.clip(i2 / np.maximum(i1, 1), .3, 3)
            arr = np.stack([realce(c * g, *np.percentile(c * g, [1, 99.3])) for c in rgb], -1)
            # CBERS no trae máscara de nubes: se guarda y se avisa
            guardar(k, f, 'cbers4a', arr, 2, {'nubes_pct': None, 'nubes_escena_pct': f['properties'].get('eo:cloud_cover'),
                                              'revisar_nubes': True, 'credito': 'CBERS-4A WPM, INPE, color procesado'})
        except Exception as e:
            errores.append(f'cbers4a {k} {f["id"]}: {str(e)[:120]}')


def intentar(n, fn, *a):
    t = time.time()
    try:
        fn(*a); print(f'{n}: {time.time() - t:.0f} s', flush=True); return True
    except Exception as e:
        errores.append(f'{n}: {str(e)[:120]}'); return False


def wayback():
    c = requests.get('https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json', timeout=60).json()
    k = max(c, key=lambda i: c[i]['itemTitle'])
    w = idx['esri_wayback']
    if w.get('version') == k and w.get('fecha_imagen'):
        return
    fechas = {}
    for n, (_, la, lo, _, _) in LUGARES.items():
        a = None
        for capa in (4, 5, 4):  # la capa 5 a veces no responde
            try:
                r = requests.get(c[k]['metadataLayerUrl'] + f'/{capa}/query', timeout=40, params={
                    'geometry': f'{lo},{la}', 'geometryType': 'esriGeometryPoint', 'inSR': 4326, 'outFields': 'SRC_DATE,SRC_RES,SRC_DESC',
                    'returnGeometry': 'false', 'f': 'json'}).json()
                if r.get('features'):
                    a = r['features'][0]['attributes']; break
            except (requests.RequestException, ValueError):
                continue
        if not a:
            raise RuntimeError(f'sin respuesta para {n}')
        fechas[n] = {'fecha': str(a['SRC_DATE']), 'satelite': a['SRC_DESC'], 'resolucion_m': a['SRC_RES']}
    if w.get('fecha_imagen') and w['fecha_imagen'] != fechas:
        print('ATENCIÓN: Esri cambió la imagen de alta resolución de alguno de los lugares')
        w.setdefault('anteriores', []).append({'version': w['version'], 'fecha_imagen': w['fecha_imagen']})
    w.update(version=k, titulo=c[k]['itemTitle'], fecha_imagen=fechas)


bien = {}
bien['sentinel2'] = all([intentar(f'busqueda sentinel2 {k}', sentinel, k) for k in LUGARES])
COL = os.environ.get('CBERS_COL', 'CB4A-WPM-L4-DN-1').split()
bien['cbers4a'] = all([intentar(f'busqueda cbers4a {k} {c}', cbers, k, c) for c in COL for k in LUGARES])
bien['esri_wayback'] = intentar('esri wayback', wayback)
idx['ultima_revision'] = f'{fin:%Y-%m-%dT%H:%MZ}'; idx['consulta_correcta'] = bien; idx['errores'] = errores
escribir()
print(len(idx['imagenes']), 'registradas,', len(idx['descartadas']), 'descartadas'); print('\n'.join(errores))
if not any(bien.values()):
    sys.exit(1)
