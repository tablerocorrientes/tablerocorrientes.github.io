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
         'San Cosme': (-27.37, -58.51), 'Lavalle': (-29.03, -59.18)}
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
    for loc in list(dict.fromkeys(ETIQ + sorted(vg))):
        c = coord(loc)
        if not c:
            continue
        x, y = px(*c)
        nom = 'Capital' if loc == 'Corrientes Capital' else 'Virasoro' if loc == 'Gobernador Virasoro' else loc
        col = (255, 60, 60, 255) if loc in vg else (255, 255, 255, 255)
        if loc in vg:
            d.ellipse((x - 17, y - 17, x + 17, y + 17), outline=(255, 60, 60, 255), width=2)
        d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=col, outline=(0, 0, 0, 255))
        d.text((x + 7, y - 8), nom, fill=col, font=fu, stroke_width=3, stroke_fill=(0, 0, 0, 255))
    return im


def coord(n):
    n = 'Corrientes Capital' if n == 'Corrientes' else n
    return PUNTOS.get(n) or PUNTOS.get(n + ' ') or EXTRA.get(n)


def vigilar():
    """Localidades que hay que mirar en el satélite: río sobre cota de evacuación o de alerta, o lluvia de 100 mm o más."""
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
        for n, mm in mx.items():
            if mm >= 100:
                v.setdefault(n, []).append('lluvia de %s mm' % str(round(mm)).replace('.', ','))
    except Exception as e:
        print('NASA vigilar lluvia:', e, file=sys.stderr)
    return {n: r for n, r in v.items() if coord(n)}


def agua():
    f, fl = ultima('VIIRS_Combined_Flood_3-Day', 0, 5,
                   lambda i: sum(1 for p in i.get_flattened_data() if p[:3] in ((250, 30, 36), (50, 210, 245))) > 50)
    if not f:
        return None
    img = fondo()
    capa = fl.copy()
    capa.putdata([(175, 175, 175, 70) if p[:3] == (175, 175, 175) and p[3] else p for p in fl.get_flattened_data()])
    img.alpha_composite(capa)
    referencias(img).convert('RGB').save(os.path.join(RAIZ, 'assets', 'nasa_agua.jpg'), quality=82)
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
        vig[nloc] = {'motivos': motivos, 'km2_agua_fuera_de_lo_normal': round(rojo * 0.76), 'nubes_pct': round(100 * gr / max(1, len(cel))),
                     'lectura': ('se ve agua fuera de lo normal' if rojo >= 5 else 'las nubes no dejan ver el suelo' if gr > len(cel) * 0.5 else 'no se ve agua fuera de lo normal')}
    return {'fecha': f, 'vigilar': dict(sorted(vig.items(), key=lambda x: -x[1]['km2_agua_fuera_de_lo_normal'])), 'km2_inundados': km2, 'sin_datos_pct': round(100 * gris / len(datos)),
            'localidades_km2': dict(sorted(locs.items(), key=lambda x: -x[1])), 'imagen': '/assets/nasa_agua.jpg'}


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
    referencias(img).convert('RGB').save(os.path.join(RAIZ, 'assets', 'nasa_suelo.jpg'), quality=82)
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
    for k, fn in (('agua', agua), ('suelo', suelo)):
        try:
            out[k] = fn() or prev.get(k)
        except Exception as e:
            print('NASA %s: %s' % (k, e), file=sys.stderr)
            out[k] = prev.get(k)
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
