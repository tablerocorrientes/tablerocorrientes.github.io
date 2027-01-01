"""Detección satelital de posibles microbasurales en Corrientes Capital (candidatos), indicación del autor del 01/01/2027.

Cuando llega una imagen nueva y despejada de Sentinel-2 (10 m) sobre la ciudad, se compara con la mediana de las tres
imágenes despejadas anteriores. Un punto es candidato si antes tenía vegetación (terreno baldío, banquina, borde de camino)
y ahora quedó como suelo desnudo o material claro: el NDVI cae y el índice de suelo desnudo (BSI) sube. Se excluyen el río,
las islas y 300 m de costa (la crecida deja barro que parece suelo desnudo). Se agrupan los
puntos vecinos y se guardan las manchas de 300 a 6.000 m² (de 3 a 60 píxeles).

IMPORTANTE: un candidato NO prueba que haya basura. También puede ser una obra, un desmonte, una quema o un campo arado.
Por eso cada candidato queda en estado "candidato" hasta que un vecino lo confirma por Vecino 24 o se verifica en el lugar.
Los microbasurales de pocas bolsas quedan por debajo del detalle de cualquier satélite gratuito.

Estados: candidato -> confirmado por vecinos | descartado -> reclamado a la Municipalidad -> retirado.
Registro: data/microbasurales.json (nunca se borra un candidato; solo cambia su estado). Fotos: assets/microbasurales/.
Uso: python3 tareas/microbasurales.py"""
import json, math, os, sys
from datetime import datetime, timedelta, timezone
import numpy as np, rasterio, requests
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds
from scipy import ndimage

os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
STAC = 'https://earth-search.aws.element84.com/v1/search'
LA0, LO0, LA1, LO1 = -27.535, -58.885, -27.415, -58.715   # Corrientes Capital y su periferia
RES = 10
REG = 'data/microbasurales.json'
FOT = 'assets/microbasurales'
CENTROS = [(-27.4704, -58.8012), (-27.5043, -58.7879), (-27.49505, -58.73984)]   # centros de transferencia, ya seguidos aparte
VALIDO = {4, 5, 7}   # SCL: vegetación, suelo desnudo, sin clasificar (las nubes, sombras, agua y sin dato quedan afuera)
R = 6378137


def merc(la, lo):
    return R * math.radians(lo), R * math.log(math.tan(math.pi / 4 + math.radians(la) / 2))


X0, Y0 = merc(LA0, LO0)
X1, Y1 = merc(LA1, LO1)
ESC = math.cos(math.radians((LA0 + LA1) / 2))          # metros de Mercator a metros reales
W = int((X1 - X0) * ESC / RES); H = int((Y1 - Y0) * ESC / RES)


def leer(url, rs=Resampling.bilinear, bandas=1, caja=None, px=None):
    x0, y0, x1, y1 = caja or (X0, Y0, X1, Y1)
    shape = (bandas, px or H, px or W) if bandas > 1 else (px or H, px or W)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='60', GDAL_HTTP_MAX_RETRY='3'):
        with rasterio.open(url) as d, WarpedVRT(d, crs='EPSG:3857', resampling=rs) as v:
            return v.read(list(range(1, bandas + 1)) if bandas > 1 else 1, out_shape=shape, resampling=rs,
                          window=from_bounds(x0, y0, x1, y1, v.transform)).astype(float)


def zona_urbana():
    """Corrientes Capital y su periferia: zona construida (Landsat, NASA) más 1 km alrededor. Deja afuera islas y humedales."""
    import io
    sys.path.insert(0, os.path.join(os.getcwd(), 'tareas'))
    import nasa_mapas as NM
    q = ('?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:3857&BBOX=%.1f,%.1f,%.1f,%.1f&WIDTH=%d&HEIGHT=%d'
         '&FORMAT=image/png&TRANSPARENT=TRUE&LAYERS=Landsat_Human_Built-up_And_Settlement_Extent' % (X0, Y0, X1, Y1, W, H))
    a = np.array(Image.open(io.BytesIO(NM.bajar(NM.WMS.replace('epsg4326', 'epsg3857') + q))).convert('RGB'))
    u = (a[..., 0] == 217) & (a[..., 1] == 95) & (a[..., 2] == 2)
    return ndimage.binary_dilation(u, iterations=100) if u.any() else np.ones((H, W), bool)


def escenas(dias=120):
    fin = datetime.now(timezone.utc)
    r = requests.post(STAC, json={'collections': ['sentinel-2-l2a'], 'bbox': [LO0, LA0, LO1, LA1],
                                  'datetime': f'{fin - timedelta(days=dias):%Y-%m-%dT00:00:00Z}/{fin:%Y-%m-%dT%H:%M:%SZ}',
                                  'query': {'eo:cloud_cover': {'lt': 60}}, 'limit': 100}, timeout=90)
    r.raise_for_status()
    fs = sorted(r.json()['features'], key=lambda f: f['properties']['datetime'])
    uno = {}
    for f in fs:   # una escena por día (si hay dos cuadros, la de menos nubes)
        d = f['properties']['datetime'][:10]
        if d not in uno or f['properties']['eo:cloud_cover'] < uno[d]['properties']['eo:cloud_cover']:
            uno[d] = f
    return [uno[d] for d in sorted(uno)]


def indices(f):
    a = f['assets']
    red, nir, swir, blue = leer(a['red']['href']), leer(a['nir']['href']), leer(a['swir16']['href']), leer(a['blue']['href'])
    scl = leer(a['scl']['href'], Resampling.nearest)
    ok = np.isin(scl, list(VALIDO)) & (blue < 1400)   # el SCL a veces deja pasar nubes finas: se excluye lo muy brillante en azul
    with np.errstate(divide='ignore', invalid='ignore'):
        ndvi = (nir - red) / (nir + red)
        bsi = ((swir + red) - (nir + blue)) / ((swir + red) + (nir + blue))
    return ndvi, bsi, ok, (scl == 6)


def foto(f, la, lo, ruta, m=250, px=240):
    x, y = merc(la, lo); q = m / ESC
    rgb = leer(f['assets']['visual']['href'], bandas=3, caja=(x - q, y - q, x + q, y + q), px=px)
    im = Image.fromarray(np.clip(np.moveaxis(rgb, 0, -1) * 1.25, 0, 255).astype('uint8')).resize((480, 480), Image.BICUBIC)
    d = ImageDraw.Draw(im); c = 240; r = 60
    d.ellipse([c - r, c - r, c + r, c + r], outline=(255, 40, 40), width=4)
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    im.save(ruta, quality=88)


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111000, (a[1] - b[1]) * 111000 * ESC)


def main():
    try:
        reg = json.load(open(REG))
    except Exception:
        reg = {'nota': ('Posibles microbasurales detectados por satélite (Sentinel-2, 10 m) en Corrientes Capital. Un candidato muestra un '
                        'cambio del terreno (vegetación que pasó a suelo desnudo o material claro) y NO prueba por sí solo que haya residuos: '
                        'se confirma con los vecinos (Vecino 24) o en el lugar. Estimación propia, no oficial.'),
               'estados_posibles': ['candidato', 'confirmado por vecinos', 'descartado', 'reclamado a la Municipalidad', 'retirado'],
               'procesadas': [], 'descartadas': [], 'candidatos': []}
    hechas = set(reg['procesadas']) | {d['id'] for d in reg['descartadas']}
    todas = escenas()
    zona = zona_urbana()
    print('zona urbana y periurbana: %d %% del recuadro' % round(100 * zona.mean()))
    validas = []   # escenas despejadas sobre la ciudad, en orden (se vuelven a leer de la nube, no se guardan)
    nuevos = 0
    for f in todas:
        try:
            nd, bs, ok, agua = indices(f)
        except Exception as e:
            print('  no se pudo leer', f['id'], e); continue
        if ok.mean() < 0.7:
            if f['id'] not in hechas:
                reg['descartadas'].append({'id': f['id'], 'fecha': f['properties']['datetime'][:10], 'motivo': 'nubes sobre la ciudad (%d %% útil)' % round(100 * ok.mean())})
            continue
        if f['id'] not in hechas and len(validas) >= 3 and not primera_vez_omitida(reg, f, todas):
            base = validas[-3:]
            with np.errstate(invalid='ignore'):
                nd_b = np.nanmedian(np.stack([b[1] for b in base]), axis=0)
                bs_b = np.nanmedian(np.stack([b[2] for b in base]), axis=0)
            ok_b = np.logical_and.reduce([b[3] for b in base])
            # Se excluye el río, las islas y las costas que la crecida cubrió: 300 m alrededor de cualquier agua de estas imágenes
            agua_u = agua | np.logical_or.reduce([b[4] for b in base])
            lejos = ~ndimage.binary_dilation(agua_u, iterations=30)
            tierra = lejos & zona
            lt, _ = ndimage.label(tierra)
            cxm, cym = merc(-27.47, -58.83)
            ci, cj = int((Y1 - cym) * ESC / RES), int((cxm - X0) * ESC / RES)
            k0 = lt[ci, cj] if lt[ci, cj] else np.bincount(lt[max(ci-40,0):ci+40, max(cj-40,0):cj+40].ravel())[1:].argmax() + 1
            tierra = lt == k0   # solo la costa correntina: quedan afuera la otra orilla (Chaco) y las islas
            comun = ok & ok_b & tierra
            # Bruma o humedad en toda la escena: si la vegetación de toda la ciudad cambió mucho, la imagen no es comparable
            delta = float(np.nanmedian((nd - nd_b)[comun])) if comun.any() else 1
            if abs(delta) > 0.06:
                reg['descartadas'].append({'id': f['id'], 'fecha': f['properties']['datetime'][:10], 'motivo': 'bruma o cambio general de la escena (%.2f)' % delta})
                hechas.add(f['id'])
                validas.append((f, nd, bs, ok, agua)); validas = validas[-4:]
                continue
            # Candidato: antes con vegetación y ahora suelo desnudo o material claro (no pasto seco)
            m = comun & (nd_b > 0.35) & (nd < 0.22) & (nd < nd_b - 0.25) & (bs > bs_b + 0.10) & (bs > 0.0)
            lab, n = ndimage.label(m)
            tam = ndimage.sum(m, lab, range(1, n + 1))
            cand = []
            for k, t in enumerate(tam, start=1):
                if 3 <= t <= 60:
                    yy, xx = np.where(lab == k)
                    cy, cx = yy.mean(), xx.mean()
                    yM = Y1 - (cy + .5) * RES / ESC; xM = X0 + (cx + .5) * RES / ESC
                    la = math.degrees(2 * math.atan(math.exp(yM / R)) - math.pi / 2); lo = math.degrees(xM / R)
                    if any(dist((la, lo), c) < 350 for c in CENTROS):
                        continue
                    caida = float(np.nanmean(nd_b[lab == k] - nd[lab == k]))
                    cand.append((t * caida, int(t), la, lo, float(np.nanmean(nd_b[lab == k])), float(np.nanmean(nd[lab == k]))))
            cand.sort(reverse=True)
            fecha = f['properties']['datetime'][:10]
            for _, t, la, lo, n0, n1 in cand[:8]:   # como máximo 8 por imagen, los de cambio más fuerte
                cerca = [c for c in reg['candidatos'] if dist((la, lo), (c['lat'], c['lon'])) < 60]
                if cerca:
                    c = cerca[0]; c['visto_de_nuevo'] = fecha; c['veces'] = c.get('veces', 1) + 1
                    continue
                nid = 'MB-%04d' % (max([int(x['id'][3:]) for x in reg['candidatos'] if x['id'][3:].isdigit()] + [0]) + 1)
                try:
                    foto(base[-1][0], la, lo, f'{FOT}/{nid}_antes.jpg')
                    foto(f, la, lo, f'{FOT}/{nid}_despues.jpg')
                except Exception as e:
                    print('  foto', nid, e); continue
                reg['candidatos'].append({
                    'id': nid, 'fecha_deteccion': datetime.now(timezone(timedelta(hours=-3))).strftime('%Y-%m-%d'),
                    'fecha_imagen': fecha, 'fecha_antes': base[-1][0]['properties']['datetime'][:10],
                    'lat': round(la, 5), 'lon': round(lo, 5), 'area_m2': t * RES * RES,
                    'vegetacion_antes': round(n0, 2), 'vegetacion_despues': round(n1, 2),
                    'estado': 'candidato', 'historial': [{'fecha': fecha, 'estado': 'candidato', 'nota': 'detectado por satélite'}],
                    'confirmaciones': 0, 'veces': 1,
                    'fotos': {'antes': f'/{FOT}/{nid}_antes.jpg', 'despues': f'/{FOT}/{nid}_despues.jpg'},
                    'mapa': f'https://www.google.com/maps?q={la:.5f},{lo:.5f}'})
                nuevos += 1
                print('  candidato', nid, fecha, t * 100, 'm2', round(la, 5), round(lo, 5), flush=True)
        if f['id'] not in hechas:
            reg['procesadas'].append(f['id'])
        validas.append((f, nd, bs, ok, agua))
        validas = validas[-4:]
    reg['actualizado'] = datetime.now(timezone(timedelta(hours=-3))).strftime('%d/%m/%Y, %H:%M h')
    reg['ultima_imagen'] = validas[-1][0]['properties']['datetime'][:10] if validas else None
    os.makedirs('data', exist_ok=True)
    json.dump(reg, open(REG, 'w'), ensure_ascii=False, indent=1)
    print('Microbasurales: %d candidatos nuevos, %d en total; última imagen útil %s' % (nuevos, len(reg['candidatos']), reg['ultima_imagen']))


def primera_vez_omitida(reg, f, todas):
    """En la primera corrida solo se analiza la imagen despejada más reciente (no toda la historia)."""
    if reg['candidatos'] or reg.get('iniciado'):
        return False
    ult = [x for x in todas][-1]['properties']['datetime'][:10]
    if f['properties']['datetime'][:10] < (datetime.strptime(ult, '%Y-%m-%d') - timedelta(days=12)).strftime('%Y-%m-%d'):
        return True
    reg['iniciado'] = True
    return False


if __name__ == '__main__':
    main()
