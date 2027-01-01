#!/usr/bin/env python3
"""Satélites de la NASA para el tablero (GIBS, público, sin clave): agua en superficie e inundación (VIIRS, compuesto
de 3 días) y humedad del suelo (SMAP nivel 4, superficie). Son ESTIMACIONES SATELITALES, no oficiales.

  * Agua: rojo = inundación (agua fuera de lo normal), celeste = agua habitual, amarillo = zona que se inunda seguido,
    gris = sin datos (nubes). Con nubes el satélite no ve el suelo: suele mostrar el agua 1 o 2 días después.
  * Suelo: contenido de agua de los primeros 5 cm (m3/m3), unos 3 días de demora. Suelo saturado = la lluvia escurre.

Una vez por día genera assets/nasa_agua.jpg, assets/nasa_suelo.jpg y data/nasa_mapas.json. Nunca falla con error.
"""
import datetime, io, json, os, re, sys, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RAIZ, 'tareas'))
from snih_lluvia import PUNTOS, AR  # noqa: E402

EXTRA = {'Itá Ibaté': (-27.43, -57.34), 'Paso de la Patria': (-27.32, -58.57), 'Corrientes': (-27.47, -58.83),
         'Empedrado': (-27.95, -58.80), 'Alvear': (-29.10, -56.55), 'Yapeyú': (-29.47, -56.82), 'Bonpland': (-29.82, -57.43),
         'San Cosme': (-27.37, -58.51), 'Lavalle': (-29.03, -59.18), 'Colonia Carlos Pellegrini': (-28.54, -57.17),
         'Paso Cerrito': (-27.93, -57.28), 'San Luis del Palmar': (-27.51, -58.55), 'Isla Apipé': (-27.50, -56.80),
         'Cruz de los Milagros': (-28.83, -59.00), 'Santa Lucía': (-28.99, -59.10), 'Yahapé': (-27.37, -57.65), 'Sauce': (-30.09, -58.79)}
# referencias para ubicarse en los recortes de radar (incluye localidades de Chaco y Paraguay frente a la costa)
REFS = {'Resistencia (Chaco)': (-27.451, -58.987), 'Barranqueras (Chaco)': (-27.484, -58.935), 'Puerto Vilelas (Chaco)': (-27.514, -58.940),
        'Riachuelo': (-27.579, -58.744), 'Santa Ana': (-27.457, -58.652), 'Ramada Paso': (-27.366, -58.291),
        'Paso de Patria (Paraguay)': (-27.293, -58.552), 'Ayolas (Paraguay)': (-27.394, -56.903), 'Puerto Lavalle': (-29.033, -59.180),
        'Isla Apipé': (-27.500, -56.800)}
WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi'
LAT0, LON0, LAT1, LON1 = -31.0, -60.0, -26.0, -55.0
N = 600
SAL = os.path.join(RAIZ, 'data', 'nasa_mapas.json')
LEYENDA = 'https://gibs.earthdata.nasa.gov/legends/SMAP_Analyzed_Soil_Moisture_H.png'


def bajar(u, t=60):
    return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'TableroCiudadano/1.0'}), timeout=t).read()


def mapa(capas, fecha, fmt='image/png', transp=True):
    from PIL import Image
    q = ('?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:4326&BBOX=%s,%s,%s,%s&WIDTH=%d&HEIGHT=%d&FORMAT=%s&LAYERS=%s'
         % (LAT0, LON0, LAT1, LON1, N, N, fmt, ','.join(capas)))
    if transp:
        q += '&TRANSPARENT=TRUE'
    if fecha:
        q += '&TIME=' + fecha
    return Image.open(io.BytesIO(bajar(WMS + q))).convert('RGBA')


def px(la, lo):
    return int((lo - LON0) / (LON1 - LON0) * N), int((LAT1 - la) / (LAT1 - LAT0) * N)


def ultima(capa, desde=0, hasta=6, prueba=None):
    """Fecha más reciente con datos visibles para la capa."""
    hoy = datetime.datetime.now(AR).date()
    for k in range(desde, hasta):
        f = (hoy - datetime.timedelta(days=k)).isoformat()
        try:
            im = mapa([capa], f)
        except Exception:
            continue
        if (prueba or (lambda i: any(p[3] > 0 for p in i.get_flattened_data())))(im):
            return f, im
    return None, None


def fondo():
    try:
        return mapa(['BlueMarble_ShadedRelief_Bathymetry'], None, 'image/jpeg', False)
    except Exception:
        from PIL import Image
        return Image.new('RGBA', (N, N), (235, 235, 235, 255))


ETIQ = ['Corrientes Capital', 'Goya', 'Esquina', 'Mercedes', 'Curuzú Cuatiá', 'Paso de los Libres', 'Monte Caseros',
        'Santo Tomé', 'Ituzaingó', 'Gobernador Virasoro', 'Bella Vista', 'Saladas']


def referencias(im):
    """Puntos y nombres de las principales localidades, para ubicarse en el mapa."""
    from PIL import ImageDraw, ImageFont
    d = ImageDraw.Draw(im)
    fu = None
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'):
        try:
            fu = ImageFont.truetype(f, 14); break
        except Exception:
            pass
    fu = fu or ImageFont.load_default()
    vg = set(vigilar())
    pts = []
    for loc in list(dict.fromkeys(sorted(vg) + ETIQ)):
        c = coord(loc)
        if not c:
            continue
        x, y = px(*c)
        nom = 'Capital' if loc == 'Corrientes Capital' else 'Virasoro' if loc == 'Gobernador Virasoro' else loc
        col = (255, 60, 60, 255) if loc in vg else (255, 255, 255, 255)
        if loc in vg:
            d.ellipse((x - 17, y - 17, x + 17, y + 17), outline=(255, 60, 60, 255), width=2)
        d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=col, outline=(0, 0, 0, 255))
        pts.append((x, y, nom, col))
    usadas = [(x - 5, y - 5, x + 5, y + 5) for x, y, _, _ in pts]
    choca = lambda b: any(not (b[2] < u[0] or b[0] > u[2] or b[3] < u[1] or b[1] > u[3]) for u in usadas)
    for x, y, nom, col in pts:
        w = int(d.textlength(nom, font=fu)) + 4
        for bx, by in ((x + 7, y - 8), (x - 7 - w, y - 8), (x - w // 2, y - 26), (x - w // 2, y + 8), (x + 7, y - 22), (x + 7, y + 6)):
            b = (bx, by, bx + w, by + 16)
            if b[0] >= 0 and b[2] <= im.size[0] and b[1] >= 0 and b[3] <= im.size[1] and not choca(b):
                break
        usadas.append(b)
        d.text((b[0], b[1]), nom, fill=col, font=fu, stroke_width=3, stroke_fill=(0, 0, 0, 255))
    return im


def coord(n):
    n = 'Corrientes Capital' if n == 'Corrientes' else n
    return PUNTOS.get(n) or PUNTOS.get(n + ' ') or EXTRA.get(n)


def vigilar():
    """Localidades que hay que mirar en el satélite: río sobre cota de evacuación o de alerta, o lluvia de 50 mm o más (Paraná y Uruguay)."""
    v = {}
    try:
        P = json.load(open(os.path.join(RAIZ, 'data', 'puertos.json'), encoding='utf-8'))
        for p in (P.get('puertos') or []) + (P.get('puertos_uruguay') or []):
            h, al, ev = p.get('altura'), p.get('alerta'), p.get('evacuacion')
            if h is None:
                continue
            n = 'Corrientes Capital' if p['puerto'] == 'Corrientes' else p['puerto']
            if ev is not None and h >= ev:
                v.setdefault(n, []).append('río %s m, sobre la cota de evacuación (%s m)' % (str(h).replace('.', ','), str(ev).replace('.', ',')))
            elif al is not None and h >= al:
                v.setdefault(n, []).append('río %s m, en alerta (%s m)' % (str(h).replace('.', ','), str(al).replace('.', ',')))
    except Exception as e:
        print('NASA vigilar ríos:', e, file=sys.stderr)
    try:
        L = json.load(open(os.path.join(RAIZ, 'data', 'lluvia.json'), encoding='utf-8'))
        mx = {}
        for e in L.get('estaciones', []):
            n = e['localidad'].split(' (')[0].strip()
            if e.get('total') is not None and not (e.get('referencia') or e.get('aproximado') or e.get('sospechosa')):
                mx[n] = max(mx.get(n, 0), e['total'])
            if (e.get('prensa') or {}).get('mm') is not None:
                mx[n] = max(mx.get(n, 0), e['prensa']['mm'])
        # últimos 3 días: suma de lo medido día por día y lo informado oficialmente (por ejemplo, el PRODEGO en Goya)
        import csv
        desde = (datetime.datetime.now(AR).date() - datetime.timedelta(days=2)).isoformat()
        tres = {}
        try:
            for r in csv.DictReader(open(os.path.join(RAIZ, 'data', 'registro', 'resumen_diario_lluvia.csv'), encoding='utf-8')):
                if r['fecha'] >= desde and r.get('llovido_mm'):
                    n0 = r['localidad'].split(' (')[0].strip()
                    tres[n0] = tres.get(n0, 0) + float(r['llovido_mm'])
        except Exception as e:
            print('NASA vigilar registro:', e, file=sys.stderr)
        try:
            for r in csv.DictReader(open(os.path.join(RAIZ, 'data', 'registro', 'lluvia_informada.csv'), encoding='utf-8')):
                if r['fecha'] >= desde and r.get('mm'):
                    tres[r['localidad']] = max(tres.get(r['localidad'], 0), float(r['mm']))
        except Exception as e:
            print('NASA vigilar informada:', e, file=sys.stderr)
        try:   # registro diario de lo medido por estaciones (incluye las del SMN, que no dan datos hora por hora)
            dv = json.load(open(os.path.join(RAIZ, 'data', 'fuentes', 'satelite_validacion.json'), encoding='utf-8')).get('dias', {})
            sv = {}
            for dia, locs in dv.items():
                if dia >= desde:
                    for n0, r in locs.items():
                        if r.get('medido') is not None:
                            sv[n0] = max(sv.get(n0, 0), r['medido'])   # cada registro es de 24 h corridas y se superponen: no se suman
            for n0, mm in sv.items():
                tres[n0] = max(tres.get(n0, 0), mm)
        except Exception as e:
            print('NASA vigilar validación:', e, file=sys.stderr)
        for n0, mm in mx.items():
            tres[n0] = max(tres.get(n0, 0), mm)
        for n0, mm in tres.items():
            if mm >= 50:
                v.setdefault(n0, []).append('lluvia de %s mm en los últimos 3 días' % str(round(mm)))
    except Exception as e:
        print('NASA vigilar lluvia:', e, file=sys.stderr)
    for n0, pe in evacuados().items():
        if pe >= 20:
            v.setdefault(n0, []).insert(0, '%d personas evacuadas o autoevacuadas' % pe)
    return {n: r for n, r in v.items() if coord(n)}


def evacuados():
    """Personas evacuadas y autoevacuadas por localidad, según el último dato de data/evac.json."""
    try:
        E = json.load(open(os.path.join(RAIZ, 'data', 'evac.json'), encoding='utf-8'))
    except Exception:
        return {}
    out = {}
    for x in E.get('situacion') or []:
        pe = x.get('personas') or ((x.get('evac') or 0) + (x.get('auto') or 0))
        if pe:
            out[x['n']] = int(pe)
    return out


def agua():
    hay = lambda i: sum(1 for p in i.get_flattened_data() if p[:3] in ((250, 30, 36), (50, 210, 245))) > 50
    """Agua (VIIRS, compuesto de 3 días) en MOSAICO: indicación del autor del 01/01/2027, "lo que está despejado, actualizarlo
    al máximo". En cada punto se usa la imagen despejada más reciente de los últimos 15 días; donde hoy hay nubes queda la última
    limpia. Así una zona despejada (por ejemplo Capital) se actualiza aunque el resto de la provincia siga nublado."""
    from PIL import Image
    hoy = datetime.datetime.now(AR).date()
    NUBE = (175, 175, 175)
    mos, dia_px, nube_px = None, None, None
    fechas = []
    # En esta capa, el suelo seco y despejado viene TRANSPARENTE y las nubes en gris: transparente cuenta como observado.
    # Se arranca por la imagen de ayer: la de hoy puede estar a medio procesar y su parte sin procesar también es transparente.
    # Para cada día, primero la imagen de 1 día (lo más nuevo de cada punto) y después la de 3 días (indicación del 01/01/2027).
    for k, capa_v in [(k, c) for k in range(1, 16) for c in ('VIIRS_Combined_Flood_1-Day', 'VIIRS_Combined_Flood_3-Day')]:
        f_ = (hoy - datetime.timedelta(days=k)).isoformat()
        try:
            im = mapa([capa_v], f_)
        except Exception:
            continue
        d = list(im.get_flattened_data())
        if not hay(im):   # sin agua visible: imagen vacía o no publicada todavía
            continue
        if mos is None:
            mos = [None] * len(d); dia_px = [None] * len(d); nube_px = [None] * len(d)
        usado = False
        for i, p in enumerate(d):
            if mos[i] is not None:
                continue
            if p[3] and p[:3] == NUBE:
                if nube_px[i] is None:
                    nube_px[i] = p
                continue
            mos[i] = p if p[3] else (0, 0, 0, 0); dia_px[i] = k; usado = True
        if usado and f_ not in fechas:
            fechas.append(f_)
        if all(x is not None for x in mos):
            break
    if mos is None:
        return None
    for i in range(len(mos)):
        if mos[i] is None:
            mos[i] = nube_px[i] or (0, 0, 0, 0)
    fl = Image.new('RGBA', (N, N)); fl.putdata(mos)
    f = fechas[0] if fechas else hoy.isoformat()
    f_vieja = fechas[-1] if fechas else f
    def fecha_zona(la, lo, r=17):
        x0, y0 = px(la, lo)
        ks = [dia_px[y * N + x] for x in range(x0 - r, x0 + r + 1) for y in range(y0 - r, y0 + r + 1)
              if 0 <= x < N and 0 <= y < N and dia_px[y * N + x] is not None]
        if not ks:
            return None
        ks.sort()
        return (hoy - datetime.timedelta(days=ks[len(ks) // 2])).isoformat()
    f0 = None
    img = fondo()
    capa = fl.copy()
    capa.putdata([(175, 175, 175, 70) if p[:3] == (175, 175, 175) and p[3] else p for p in fl.get_flattened_data()])
    img.alpha_composite(capa)
    franja(referencias(img), [((250, 30, 36), 'Inundación: agua donde normalmente no hay'), ((50, 210, 245), 'Agua habitual: ríos, lagunas y esteros'),
                              ((255, 255, 0), 'Zona que se inunda seguido'), ((175, 175, 175), 'Sin datos: nubes, el satélite no ve el suelo'),
                              (None, 'VIIRS (NASA), 3 días, 375 m. Mosaico: en cada zona, la imagen despejada más reciente.'),
                              (None, 'No ve anegamientos dentro de las ciudades: para eso, el radar.')]).save(os.path.join(RAIZ, 'assets', 'nasa_agua.jpg'), quality=82)
    datos = list(fl.get_flattened_data())
    roja = sum(1 for p in datos if p[:3] == (250, 30, 36))
    gris = sum(1 for p in datos if p[:3] == (175, 175, 175))
    km2 = round(roja * ((LON1 - LON0) / N * 111 * 0.88) * ((LAT1 - LAT0) / N * 111))
    locs = {}
    for loc, (la, lo) in PUNTOS.items():
        x0, y0 = px(la, lo)
        r = sum(1 for x in range(x0 - 11, x0 + 12) for y in range(y0 - 11, y0 + 12)
                if 0 <= x < N and 0 <= y < N and datos[y * N + x][:3] == (250, 30, 36))
        if r >= 5:
            locs[loc.strip()] = round(r * 0.76)   # km2 aproximados en un radio de unos 10 km
    vig = {}
    for nloc, motivos in vigilar().items():
        x0, y0 = px(*coord(nloc))
        cel = [datos[y * N + x][:3] for x in range(x0 - 17, x0 + 18) for y in range(y0 - 17, y0 + 18) if 0 <= x < N and 0 <= y < N]
        rojo, gr = sum(1 for c in cel if c == (250, 30, 36)), sum(1 for c in cel if c == (175, 175, 175))
        vig[nloc] = {'motivos': motivos, 'evacuados': evacuados().get(nloc, 0), 'km2_agua_fuera_de_lo_normal': round(rojo * 0.76), 'nubes_pct': round(100 * gr / max(1, len(cel))),
                     'fecha_imagen': fecha_zona(*coord(nloc)),
                     'lectura': ('se ve agua fuera de lo normal' if rojo >= 5 else 'las nubes no dejan ver el suelo' if gr > len(cel) * 0.5 else 'no se ve agua fuera de lo normal')}
    return {'fecha': f, 'vigilar': dict(sorted(vig.items(), key=lambda x: (-x[1]['evacuados'], -x[1]['km2_agua_fuera_de_lo_normal']))), 'km2_inundados': km2, 'sin_datos_pct': round(100 * gris / len(datos)),
            'localidades_km2': dict(sorted(locs.items(), key=lambda x: -x[1])), 'imagen': '/assets/nasa_agua.jpg',
            'nublado_desde': f0 if f0 and f0 != f else None, 'mosaico': True, 'fecha_mas_vieja': f_vieja,
            'fechas_por_localidad': {l.strip(): fecha_zona(la, lo) for l, (la, lo) in PUNTOS.items()}}


def escala():
    from PIL import Image
    lg = Image.open(io.BytesIO(bajar(LEYENDA))).convert('RGB')
    cols = [x for x in range(lg.size[0]) if lg.getpixel((x, 42)) not in ((255, 255, 255), (0, 0, 0))]
    a, b = cols[0], cols[-1]
    return [(lg.getpixel((x, 42)), 0.7 * (x - a) / (b - a)) for x in range(a, b + 1)]


def valor(rgb, esc):
    c, v = min(esc, key=lambda e: sum((p - q) ** 2 for p, q in zip(e[0], rgb)))
    return v if sum((p - q) ** 2 for p, q in zip(c, rgb)) < 900 else None


def suelo():
    f, sm = ultima('SMAP_L4_Analyzed_Surface_Soil_Moisture', 1, 8)
    if not f:
        return None
    esc = escala()
    img = fondo()
    img.alpha_composite(sm)
    franja(referencias(img), [((255, 220, 0), 'Suelo seco: absorbe la lluvia'), ((0, 170, 90), 'Suelo húmedo'),
                              ((0, 230, 230), 'Muy húmedo'), ((0, 0, 160), 'Saturado: la lluvia escurre y puede anegar'),
                              (None, 'Humedad de los primeros 5 cm, satélite SMAP (NASA), 3 días de demora.')]).save(os.path.join(RAIZ, 'assets', 'nasa_suelo.jpg'), quality=82)
    locs = {}
    for loc, (la, lo) in PUNTOS.items():
        x0, y0 = px(la, lo)
        vs = sorted(v for v in (valor(sm.getpixel((x, y))[:3], esc) for x in range(x0 - 6, x0 + 7, 3) for y in range(y0 - 6, y0 + 7, 3)
                                if 0 <= x < N and 0 <= y < N and sm.getpixel((x, y))[3] > 0) if v is not None)
        if vs:
            v = vs[len(vs) // 2]
            locs[loc.strip()] = {'m3m3': round(v, 2), 'estado': 'saturado' if v >= 0.40 else 'muy húmedo' if v >= 0.32 else 'húmedo' if v >= 0.22 else 'seco'}
    return {'fecha': f, 'localidades': dict(sorted(locs.items(), key=lambda x: -x[1]['m3m3'])), 'imagen': '/assets/nasa_suelo.jpg',
            'criterio': 'humedad de los primeros 5 cm: saturado desde 0,40 m3/m3, muy húmedo desde 0,32, húmedo desde 0,22'}


RADAR = 'OPERA_L3_Dynamic_Surface_Water_Extent-Sentinel-1'
AZUL, VERDE = (0, 0, 255), (0, 255, 0)
DLA, DLO = 0.07, 0.09   # medio alto y medio ancho del recorte de radar, en grados (unos 18 por 16 km)


def fuente(t):
    from PIL import ImageFont
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'):
        try:
            return ImageFont.truetype(f, t)
        except Exception:
            pass
    return ImageFont.load_default()


def franja(img, renglones):
    """Agrega abajo de la imagen una franja con lo que mide y cómo leerla: [(color o None, texto), ...]."""
    from PIL import Image, ImageDraw
    w = img.size[0]
    h = 14 + 22 * len(renglones)
    out = Image.new('RGB', (w, img.size[1] + h), (255, 255, 255))
    out.paste(img.convert('RGB'), (0, 0))
    d, fu = ImageDraw.Draw(out), fuente(14)
    for k, (c, t) in enumerate(renglones):
        y = img.size[1] + 8 + 22 * k
        x = 10
        if c:
            d.rectangle((10, y + 2, 24, y + 16), fill=c, outline=(90, 90, 90)); x = 32
        d.text((x, y), t, fill=(30, 30, 30), font=fu)
    return out


def zoom(cent, fecha, w=420, h=320):
    la, lo = cent
    from PIL import Image
    q = ('?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:4326&BBOX=%.4f,%.4f,%.4f,%.4f&WIDTH=%d&HEIGHT=%d&FORMAT=image/png&TRANSPARENT=TRUE&LAYERS=%s&TIME=%s'
         % (la - DLA, lo - DLO, la + DLA, lo + DLO, w, h, RADAR, fecha))
    return Image.open(io.BytesIO(bajar(WMS + q))).convert('RGBA')


def con_datos(im):
    return sum(1 for p in im.get_flattened_data() if p[3] > 0) > 0.6 * im.size[0] * im.size[1]


def radar_local(nloc, refs):
    """Radar (atraviesa las nubes, detalle de 30 m): última pasada contra una referencia de época seca.
    En rojo, el agua que hoy hay y en la referencia no había."""
    from PIL import Image, ImageDraw
    c = coord(nloc)
    hoy = datetime.datetime.now(AR).date()
    act = fa = None
    for k in range(0, 14):
        f = (hoy - datetime.timedelta(days=k)).isoformat()
        try:
            im = zoom(c, f)
        except Exception:
            continue
        if con_datos(im):
            act, fa = im, f
            break
    if not act:
        return None
    fr = refs.get(nloc)
    ref = None
    if fr:
        try:
            ref = zoom(c, fr)
        except Exception:
            ref = None
    if ref is None:
        for k in range(0, 40):
            f = (datetime.date(2025, 9, 30) - datetime.timedelta(days=k)).isoformat()
            try:
                im = zoom(c, f)
            except Exception:
                continue
            if con_datos(im):
                ref, fr = im, f
                break
    if ref is None:
        return None
    refs[nloc] = fr
    W, H = act.size
    A, R = act.load(), ref.load()
    pan_r = Image.new('RGB', (W, H), (245, 245, 240)); pan_a = Image.new('RGB', (W, H), (245, 245, 240))
    pr, pa = pan_r.load(), pan_a.load()
    nueva = 0
    for x in range(W):
        for y in range(H):
            r_ag = R[x, y][3] and R[x, y][:3] in (AZUL, VERDE)
            a_ag = A[x, y][3] and A[x, y][:3] in (AZUL, VERDE)
            if r_ag:
                pr[x, y] = (40, 110, 220)
            if a_ag and r_ag:
                pa[x, y] = (40, 110, 220)
            elif a_ag:
                pa[x, y] = (230, 30, 40); nueva += 1
    km2 = round(nueva * (2 * DLO / W * 111 * 0.887) * (2 * DLA / H * 111), 1)
    zon = {}
    nombres = [['al noroeste', 'al norte', 'al noreste'], ['al oeste', 'en el centro', 'al este'], ['al suroeste', 'al sur', 'al sureste']]
    for x in range(W):
        for y in range(H):
            if pa[x, y] == (230, 30, 40):
                k = nombres[min(2, 3 * y // H)][min(2, 3 * x // W)]
                zon[k] = zon.get(k, 0) + 1
    tot = sum(zon.values()) or 1
    donde = [k for k, v in sorted(zon.items(), key=lambda z: -z[1]) if v >= tot * 0.18][:3]
    lienzo = Image.new('RGB', (2 * W + 10, H + 28), (255, 255, 255))
    lienzo.paste(pan_r, (0, 28)); lienzo.paste(pan_a, (W + 10, 28))
    d, fu = ImageDraw.Draw(lienzo), fuente(15)
    d.text((6, 5), 'Época seca: %s' % '/'.join(reversed(fr.split('-'))), fill=(30, 30, 30), font=fu)
    d.text((W + 16, 5), 'Ahora: %s' % '/'.join(reversed(fa.split('-'))), fill=(30, 30, 30), font=fu)
    la0, lo0 = c
    cerca = {nloc: c}
    for nn in list(PUNTOS) + list(EXTRA) + list(REFS):
        cc = coord(nn.strip()) or REFS.get(nn)
        if cc and abs(cc[0] - la0) < DLA - 0.004 and abs(cc[1] - lo0) < DLO - 0.004:
            cerca.setdefault('Capital' if nn.strip() in ('Corrientes Capital', 'Corrientes') else nn.strip(), cc)
    fl = fuente(14)
    for off in (0, W + 10):
        for nn, (la, lo) in cerca.items():
            x = off + int((lo - (lo0 - DLO)) / (2 * DLO) * W)
            y = 28 + int(((la0 + DLA) - la) / (2 * DLA) * H)
            d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=(255, 255, 255), outline=(0, 0, 0), width=2)
            nom = 'Capital' if nn == 'Corrientes Capital' else nn
            tx = x + 8 if x - off < W - 170 else x - 8 - int(d.textlength(nom, font=fl))
            d.text((tx, y - 9), nom, fill=(20, 20, 20), font=fl, stroke_width=3, stroke_fill=(255, 255, 255))
    img = franja(lienzo, [((40, 110, 220), 'Agua habitual (ya estaba en la época seca)'),
                          ((230, 30, 40), 'Agua nueva: hoy hay agua donde en la época seca no había'),
                          (None, '%s y alrededores, unos 18 por 16 km.' % nloc),
                          (None, 'Radar Sentinel-1 (NASA OPERA): ve a través de las nubes, detalle de 30 m.')])
    slug = re.sub(r'[^a-z]+', '_', nloc.lower().translate(str.maketrans('áéíóúñ', 'aeioun'))).strip('_')
    img.save(os.path.join(RAIZ, 'assets', 'nasa_radar_%s.jpg' % slug), quality=82)
    return {'fecha': fa, 'referencia': fr, 'km2_agua_nueva': km2, 'donde': donde, 'rio': rio_en(nloc, fa), 'imagen': '/assets/nasa_radar_%s.jpg' % slug}


LST_LEY = 'https://gibs.earthdata.nasa.gov/legends/MODIS_Land_Surface_Temp_H.png'
# VIIRS es la fuente principal: validado en el terreno el 23/12/2026 (Avia Terai, Chaco): termómetro de suelo 51 °C,
# VIIRS NOAA-21 51,5 °C, NOAA-20 53 °C; MODIS Aqua dio 41 °C y se excluye de día. MODIS Terra queda de respaldo.
LST_DIA = ['VIIRS_NOAA21_Land_Surface_Temp_Day', 'VIIRS_NOAA20_Land_Surface_Temp_Day', 'MODIS_Terra_Land_Surface_Temp_Day']
LST_NOC = ['VIIRS_NOAA21_Land_Surface_Temp_Night', 'VIIRS_NOAA20_Land_Surface_Temp_Night', 'MODIS_Terra_Land_Surface_Temp_Night', 'MODIS_Aqua_Land_Surface_Temp_Night']



def radar_provincia():
    """Agua por radar (Sentinel-1, NASA OPERA, 30 m) en toda la provincia: mosaico con la pasada más reciente de cada
    punto en los últimos 12 días. El radar atraviesa las nubes: complementa a VIIRS cuando está nublado (01/01/2027).
    Rojo: agua donde a comienzos de octubre (época seca) no había. Azul: agua habitual. Gris: sin pasada en 12 días."""
    from PIL import Image
    hoy = datetime.datetime.now(AR).date()
    def mosaico(fechas):
        mos, dia = None, None
        for f_ in fechas:
            try:
                d = list(mapa([RADAR], f_).get_flattened_data())
            except Exception:
                continue
            if mos is None:
                mos, dia = [None] * len(d), [None] * len(d)
            for i, p in enumerate(d):
                if mos[i] is None and p[3]:
                    mos[i] = 2 if p[:3] == AZUL else (1 if p[:3] == VERDE else 0)   # 2 agua abierta, 1 vegetación anegada
                    dia[i] = f_
        return mos, dia
    ref_p = os.path.join(RAIZ, 'data', 'nasa_radar_prov_ref.json')
    try:
        ref = json.load(open(ref_p))['agua']
    except Exception:
        ref, _ = mosaico([(datetime.date(2026, 10, 12) - datetime.timedelta(days=k)).isoformat() for k in range(0, 18)])
        if ref is None:
            return None
        json.dump({'nota': 'Referencia de época seca (25/09 al 12/10/2026), radar Sentinel-1: 2 agua abierta, 1 vegetación anegada, 0 sin agua', 'agua': ref}, open(ref_p, 'w'))
    mos, dia = mosaico([(hoy - datetime.timedelta(days=k)).isoformat() for k in range(0, 13)])
    if mos is None:
        return None
    capa = Image.new('RGBA', (N, N)); px_ = []
    nueva = 0; cub = 0
    for i, v in enumerate(mos):
        if v is None:
            px_.append((150, 150, 150, 90)); continue
        cub += 1
        r0 = ref[i] or 0
        if v == 2 and r0 < 2:
            px_.append((235, 30, 40, 230)); nueva += 1
        elif v == 2:
            px_.append((40, 110, 230, 210))
        elif v == 1 and r0 == 0:
            px_.append((255, 160, 40, 150))
        else:
            px_.append((0, 0, 0, 0))
    capa.putdata(px_)
    img = fondo(); img.alpha_composite(capa)
    fs = sorted({x for x in dia if x})
    franja(referencias(img), [((235, 30, 40), 'Agua nueva: donde a comienzos de octubre no había'), ((40, 110, 230), 'Agua habitual: ríos, lagunas y esteros'),
                              ((255, 160, 40), 'Vegetación anegada o suelo muy mojado (nuevo)'),
                              ((150, 150, 150), 'Sin pasada del radar en los últimos 12 días'),
                              (None, 'Radar Sentinel-1 (NASA OPERA), 30 m: ve a través de las nubes. En cada zona, la pasada más reciente.')]).save(os.path.join(RAIZ, 'assets', 'nasa_radar_prov.jpg'), quality=82)
    km2 = round(nueva * ((LON1 - LON0) / N * 111 * 0.88) * ((LAT1 - LAT0) / N * 111))
    def fecha_zona(la, lo, r=12):
        x0, y0 = px(la, lo)
        v = sorted(dia[y * N + x] for x in range(x0 - r, x0 + r + 1) for y in range(y0 - r, y0 + r + 1) if 0 <= x < N and 0 <= y < N and dia[y * N + x])
        return v[len(v) // 2] if v else None
    return {'fecha': fs[-1] if fs else None, 'fecha_mas_vieja': fs[0] if fs else None, 'cobertura_pct': round(100 * cub / len(mos)),
            'km2_agua_nueva': km2, 'imagen': '/assets/nasa_radar_prov.jpg',
            'fechas_por_localidad': {l.strip(): fecha_zona(la, lo) for l, (la, lo) in PUNTOS.items()}}

def escala_lst():
    from PIL import Image
    lg = Image.open(io.BytesIO(bajar(LST_LEY))).convert('RGB')
    cols = [x for x in range(lg.size[0]) if lg.getpixel((x, 42)) not in ((255, 255, 255), (0, 0, 0))]
    a, b = cols[0], cols[-1]
    return [(lg.getpixel((x, 42)), 200 + 150 * (x - a) / (b - a) - 273.15) for x in range(a, b + 1)]


def compuesto(capas, dias=4, val=None):
    """Imagen con el dato más reciente de cada lugar en los últimos días (las nubes dejan huecos cada día).
    Con val: dentro de un mismo día, entre las pasadas VIIRS se toma la más caliente, porque las nubes finas
    bajan la lectura; MODIS solo se usa donde ese día no hay ninguna pasada VIIRS."""
    from PIL import Image
    hoy = datetime.datetime.now(AR).date()
    out = Image.new('RGBA', (N, N), (0, 0, 0, 0)); fecha = [[None] * N for _ in range(N)]
    falta = N * N
    for k in range(dias):
        f = (hoy - datetime.timedelta(days=k)).isoformat()
        ims = []
        for c in capas:
            try:
                ims.append((c, mapa([c], f).load()))
            except Exception:
                continue
        prim = [I for c, I in ims if 'VIIRS' in c] or []
        resp = [I for c, I in ims if 'VIIRS' not in c]
        O = out.load()
        for x in range(N):
            for y in range(N):
                if O[x, y][3]:
                    continue
                cand = [I[x, y] for I in prim if I[x, y][3]] or [I[x, y] for I in resp if I[x, y][3]][:1]
                if not cand:
                    continue
                if val and len(cand) > 1:
                    cv = [(val(p[:3]) or -99, p) for p in cand]
                    cand = [max(cv, key=lambda z: z[0])[1]]
                O[x, y] = cand[0]; fecha[y][x] = f; falta -= 1
        if falta < N * N * 0.03:
            return out, fecha
    return out, fecha


def calor():
    esc = escala_lst()
    res = {}
    for clave, capas in (('dia', LST_DIA), ('noche', LST_NOC)):
        cache = {}
        def val(rgb):
            if rgb not in cache:
                c, v = min(esc, key=lambda e: sum((p - q) ** 2 for p, q in zip(e[0], rgb)))
                cache[rgb] = v if sum((p - q) ** 2 for p, q in zip(c, rgb)) < 1200 else None
            return cache[rgb]
        im, fe = compuesto(capas, val=val)
        P = im.load()
        locs = {}
        for loc, (la, lo) in list(PUNTOS.items()) + [(k, v) for k, v in EXTRA.items() if k not in PUNTOS]:
            x0, y0 = px(la, lo)
            vs, fs = [], []
            for x in range(x0 - 6, x0 + 7, 2):
                for y in range(y0 - 6, y0 + 7, 2):
                    if 0 <= x < N and 0 <= y < N and P[x, y][3]:
                        v = val(P[x, y][:3])
                        lo_, hi_ = (18, 75) if clave == 'dia' else (14, 40)   # valores fuera de rango: bordes de nubes, se descartan
                        if v is not None and lo_ <= v <= hi_:
                            vs.append(v); fs.append(fe[y][x])
            if len(vs) >= 5:
                vs.sort()
                # De día se toma el percentil 75: el cuadro de ~11 km incluye ríos, lagunas y zonas inundadas,
                # mucho más frescos que el suelo, que bajaban el valor (validado en el terreno el 23/12/2026).
                q = 0.75 if clave == 'dia' else 0.5
                locs[loc.strip()] = {'c': round(vs[min(len(vs) - 1, int(len(vs) * q))]), 'fecha': max(fs)}
        if clave == 'dia':
            img = fondo(); img.alpha_composite(im)
            colde = lambda t: min(esc, key=lambda e: abs(e[1] - t))[0]
            leyenda = [(None, 'Temperatura de la superficie (suelo, techos y calles) a la siesta, en °C.'),
                       (colde(15), 'Unos 15 °C'), (colde(25), 'Unos 25 °C'), (colde(35), 'Unos 35 °C'),
                       (colde(45), 'Unos 45 °C'), (colde(55), 'Unos 55 °C o más'),
                       (None, 'No es la temperatura del aire: al sol, el suelo está 5 a 15 °C más caliente.'),
                       (None, 'Satélite VIIRS (NOAA y NASA), validado con termómetro de suelo. Sin color: nubes.')]
            fl = sorted({v['fecha'] for v in locs.values()})
            img = referencias(img)
            if fl:
                from PIL import ImageDraw
                dd = ImageDraw.Draw(img); f1 = fuente(22)
                rot = lambda f: '/'.join(reversed(f.split('-')[1:]))
                txt = 'DATO DEL %s' % rot(fl[-1]) if fl[0] == fl[-1] else 'DATOS DEL %s AL %s' % (rot(fl[0]), rot(fl[-1]))
                if fl[-1] < datetime.datetime.now(AR).date().isoformat():
                    txt += ', NO SON DE HOY'
                w = int(dd.textlength(txt, font=f1)) + 20
                dd.rectangle((8, 8, 8 + w, 44), fill=(200, 30, 30, 235))
                dd.text((18, 13), txt, fill=(255, 255, 255, 255), font=f1)
            franja(img, leyenda).save(os.path.join(RAIZ, 'assets', 'nasa_calor.jpg'), quality=82)
        fechas = sorted({v['fecha'] for v in locs.values()})
        res[clave] = {'localidades': dict(sorted(locs.items(), key=lambda z: -z[1]['c'])), 'desde': fechas[0] if fechas else None, 'hasta': fechas[-1] if fechas else None}
    res['imagen'] = '/assets/nasa_calor.jpg'
    res['fuente'] = 'VIIRS (NOAA y NASA), la pasada más caliente del día; MODIS de respaldo'
    return res


def lluvia_sat():
    """Imágenes de la lluvia estimada por satélite: CMORPH (NOAA, por localidad) e IMERG (NASA, mapa diario).
    Se toma el día de los últimos 3 con más lluvia estimada. Son estimaciones en revisión, no mediciones."""
    from PIL import ImageDraw
    try:
        C = json.load(open(os.path.join(RAIZ, 'data', 'fuentes', 'satelite_lluvia.json'), encoding='utf-8'))
    except Exception:
        C = {}
    hoy = datetime.datetime.now(AR).date()
    dias = [(hoy - datetime.timedelta(days=k)).isoformat() for k in range(3)]
    tot = {d: {} for d in dias}
    for loc, hs in C.items():
        if loc.startswith('_'):
            continue
        for h, v in hs.items():
            if h[:10] in tot:
                tot[h[:10]][loc] = tot[h[:10]].get(loc, 0) + sum(x or 0 for x in v.values())
    dia = max(dias, key=lambda d: sum(tot[d].values()))
    out = {'dia': dia}
    img = fondo(); d = ImageDraw.Draw(img); fu = fuente(13)
    def col(mm):
        return (60, 140, 255) if mm < 10 else (0, 200, 120) if mm < 25 else (255, 210, 0) if mm < 50 else (255, 120, 0) if mm < 80 else (230, 30, 40)
    top = sorted(tot[dia].items(), key=lambda z: -z[1])
    for loc, mm in top:
        c = coord(loc.strip())
        if not c or mm < 1:
            continue
        x, y = px(*c); r = 6 + min(18, mm / 5)
        d.ellipse((x - r, y - r, x + r, y + r), fill=col(mm) + (210,), outline=(0, 0, 0, 255))
        if mm >= 20 or loc.strip() in ETIQ:
            nom = 'Capital' if loc.strip() == 'Corrientes Capital' else loc.strip()
            d.text((x + r + 3, y - 8), '%s %d mm' % (nom, round(mm)), fill=(255, 255, 255, 255), font=fu, stroke_width=3, stroke_fill=(0, 0, 0, 255))
    franja(img, [(None, 'Lluvia estimada por satélite el %s, por localidad.' % '/'.join(reversed(dia.split('-')))),
                 ((60, 140, 255), 'Menos de 10 mm'), ((0, 200, 120), '10 a 25 mm'), ((255, 210, 0), '25 a 50 mm'), ((255, 120, 0), '50 a 80 mm'), ((230, 30, 40), 'Más de 80 mm'),
                 (None, 'Satélite CMORPH (NOAA), cada media hora. Estimación en revisión.')]).save(os.path.join(RAIZ, 'assets', 'sat_lluvia_cmorph.jpg'), quality=82)
    out['cmorph'] = {'imagen': '/assets/sat_lluvia_cmorph.jpg', 'mayores': [[k.strip(), round(v)] for k, v in top[:5]]}
    try:
        im = fondo()
        im.alpha_composite(mapa(['IMERG_Precipitation_Rate'], dia))
        franja(referencias(im), [(None, 'Lluvia estimada por satélite el %s (intensidad promedio del día).' % '/'.join(reversed(dia.split('-')))),
                                 (None, 'Más intenso el color, más lluvia. En análisis: se compara con las estaciones.'),
                                 (None, 'Satélite IMERG (NASA), cada media hora.')]).save(os.path.join(RAIZ, 'assets', 'sat_lluvia_imerg.jpg'), quality=82)
        out['imerg'] = {'imagen': '/assets/sat_lluvia_imerg.jpg'}
    except Exception as e:
        print('NASA IMERG imagen:', e, file=sys.stderr)
    return out


REG = os.path.join(RAIZ, 'data', 'registro')
CAMPOS = {
    'satelite_agua.csv': ['fecha_dato', 'localidad', 'motivos', 'km2_agua_fuera_de_lo_normal_15km', 'nubes_pct', 'provincia_km2', 'provincia_sin_datos_pct', 'satelite'],
    'satelite_radar.csv': ['fecha_pasada', 'localidad', 'fecha_referencia', 'km2_agua_nueva', 'donde', 'satelite'],
    'satelite_suelo.csv': ['fecha_dato', 'localidad', 'humedad_m3m3', 'estado', 'satelite'],
    'satelite_calor.csv': ['fecha_dato', 'momento', 'localidad', 'superficie_c', 'satelite'],
    'satelite_lluvia.csv': ['fecha', 'localidad', 'cmorph_mm', 'cmorph_horas', 'imerg_mm', 'medido_mm', 'satelite'],
}
CLAVES = {'satelite_agua.csv': 2, 'satelite_radar.csv': 2, 'satelite_suelo.csv': 2, 'satelite_calor.csv': 3, 'satelite_lluvia.csv': 2}


def anotar(nombre, filas):
    """Agrega filas nuevas al registro permanente (nunca borra; una fila por dato y localidad)."""
    import csv
    os.makedirs(REG, exist_ok=True)
    ruta = os.path.join(REG, nombre)
    nuevo = not os.path.exists(ruta)
    k = CLAVES[nombre]
    vistas = set()
    if not nuevo:
        for r in csv.reader(open(ruta, encoding='utf-8')):
            vistas.add(tuple(r[:k]))
    agregadas = 0
    with open(ruta, 'a', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh)
        if nuevo:
            w.writerow(CAMPOS[nombre])
        for f in filas:
            f = ['' if x is None else x for x in f]
            if tuple(str(x) for x in f[:k]) in vistas:
                continue
            vistas.add(tuple(str(x) for x in f[:k])); w.writerow(f); agregadas += 1
    return agregadas


def registrar(out):
    n = {}
    a = out.get('agua') or {}
    if a.get('fecha'):
        n['agua'] = anotar('satelite_agua.csv', [[a['fecha'], l, '; '.join(v['motivos']), v['km2_agua_fuera_de_lo_normal'], v['nubes_pct'], a.get('km2_inundados'), a.get('sin_datos_pct'), 'VIIRS 3 días (NASA/NOAA)']
                                                  for l, v in (a.get('vigilar') or {}).items()] + [[a['fecha'], 'PROVINCIA', '', a.get('km2_inundados'), a.get('sin_datos_pct'), a.get('km2_inundados'), a.get('sin_datos_pct'), 'VIIRS 3 días (NASA/NOAA)']])
    n['radar'] = anotar('satelite_radar.csv', [[r['fecha'], l, r['referencia'], r['km2_agua_nueva'], ' y '.join(r.get('donde') or []), 'Sentinel-1 (ESA, NASA OPERA)'] for l, r in (out.get('radar') or {}).items()])
    s = out.get('suelo') or {}
    if s.get('fecha'):
        n['suelo'] = anotar('satelite_suelo.csv', [[s['fecha'], l, v['m3m3'], v['estado'], 'SMAP L4 (NASA)'] for l, v in (s.get('localidades') or {}).items()])
    k = out.get('calor') or {}
    n['calor'] = anotar('satelite_calor.csv', [[v['fecha'], m, l, v['c'], 'VIIRS (NOAA/NASA), respaldo MODIS Terra'] for m in ('dia', 'noche') for l, v in ((k.get(m) or {}).get('localidades') or {}).items()])
    # lluvia por satélite, día completo y cerrado (ayer y anteriores): CMORPH, IMERG y lo medido por estaciones
    try:
        C = json.load(open(os.path.join(RAIZ, 'data', 'fuentes', 'satelite_lluvia.json'), encoding='utf-8'))
    except Exception:
        C = {}
    try:
        I = json.load(open(os.path.join(RAIZ, 'data', 'fuentes', 'imerg_lluvia.json'), encoding='utf-8'))
    except Exception:
        I = {}
    try:
        V = json.load(open(os.path.join(RAIZ, 'data', 'fuentes', 'satelite_validacion.json'), encoding='utf-8')).get('dias', {})
    except Exception:
        V = {}
    hoy = datetime.datetime.now(AR).date().isoformat()
    tot = {}
    for loc, hs in C.items():
        if loc.startswith('_'):
            continue
        for h, v in hs.items():
            if h[:10] < hoy:
                tot.setdefault((h[:10], loc), [0, 0])[0] += sum(x or 0 for x in v.values())
                tot[(h[:10], loc)][1] += 1
    filas = []
    for (d, loc), (mm, nh) in sorted(tot.items()):
        if nh < 12:
            continue
        hi = [x for h, x in (I.get(loc) or {}).items() if h.startswith(d)]
        med = ((V.get(d) or {}).get(loc) or {}).get('medido')
        filas.append([d, loc, round(mm, 1), nh, round(sum(hi), 1) if len(hi) >= 20 else '', med, 'CMORPH (NOAA), IMERG tardía (NASA), estaciones'])
    n['lluvia'] = anotar('satelite_lluvia.csv', filas)
    return n


def rio_en(nloc, fecha):
    """Altura del río en el puerto de la localidad el día de la pasada del radar y la última lectura (data/hist.json)."""
    try:
        H = json.load(open(os.path.join(RAIZ, 'data', 'hist.json'), encoding='utf-8'))
    except Exception:
        return None
    pto = {'Corrientes Capital': 'Corrientes', 'San Luis del Palmar': 'Corrientes', 'San Cosme': 'Paso de la Patria', 'Isla Apipé': 'Ituzaingó', 'Lavalle': 'Goya'}.get(nloc, nloc)
    for sr in H.get('series') or []:
        if sr.get('puerto') == pto and sr.get('lecturas'):
            L = sr['lecturas']
            d = [x for x in L if x[0][:10] == fecha]
            if not d:
                return None
            hp, hu = d[len(d) // 2][1], L[-1][1]
            return {'puerto': pto, 'altura_pasada': hp, 'altura_hoy': hu, 'lectura_hoy': L[-1][0][:16], 'diferencia': round(hu - hp, 2),
                    'alerta': sr.get('alerta'), 'evacuacion': sr.get('evacuacion')}
    return None


def main():
    try:
        prev = json.load(open(SAL, encoding='utf-8'))
    except Exception:
        prev = {}
    hoy = datetime.datetime.now(AR).strftime('%Y-%m-%d')
    if prev.get('revisado_dia') == hoy and datetime.datetime.now(AR).hour % 6:
        print('NASA mapas: ya revisado hoy'); return 0
    out = {'aviso': 'Estimaciones satelitales de la NASA (GIBS: VIIRS y SMAP). No son datos oficiales ni mediciones del tablero.',
           'revisado_dia': hoy, 'actualizado': datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')}
    for k, fn in (('agua', agua), ('radar_prov', radar_provincia), ('suelo', suelo), ('calor', calor), ('lluvia_sat', lluvia_sat)):
        try:
            out[k] = fn() or prev.get(k)
        except Exception as e:
            print('NASA %s: %s' % (k, e), file=sys.stderr)
            out[k] = prev.get(k)
    refs = dict(prev.get('radar_referencias') or {})
    rad = {}
    for nloc in list((out.get('agua') or {}).get('vigilar') or vigilar())[:22]:
        try:
            r = radar_local(nloc, refs)
            if r:
                rad[nloc] = r
        except Exception as e:
            print('NASA radar %s: %s' % (nloc, e), file=sys.stderr)
    out['radar'] = rad or prev.get('radar') or {}
    out['radar_referencias'] = refs
    try:
        out['registro_agregado'] = registrar(out)
    except Exception as e:
        print('NASA registro:', e, file=sys.stderr)
    json.dump(out, open(SAL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    a, s = out.get('agua') or {}, out.get('suelo') or {}
    print('NASA mapas: agua %s (%s km2), suelo %s (%d localidades)' % (a.get('fecha'), a.get('km2_inundados'), s.get('fecha'), len(s.get('localidades') or {})))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('NASA mapas: error inesperado', e)
        sys.exit(0)
