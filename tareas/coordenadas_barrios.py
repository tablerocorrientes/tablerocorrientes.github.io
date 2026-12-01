"""Coordenadas aproximadas (punto central) de los barrios de Corrientes Capital y de las localidades de la provincia,
a partir de OpenStreetMap (Overpass y, para los que falten, Nominatim). Se usa para proponer el barrio más cercano
cuando un vecino comparte su ubicación al activar las alertas. Corre a pedido en GitHub (coordenadas.yml)."""
import json, time, unicodedata, re, urllib.request, urllib.parse

UA = {'User-Agent': 'TableroCiudadanoCorrientes/1.0 (https://tablerocorrientes.github.io)'}

def nrm(t):
    t = unicodedata.normalize('NFD', str(t)).encode('ascii', 'ignore').decode().lower()
    t = re.sub(r'\b(barrio|b°|bo|asentamiento|asent|viv|viviendas)\b\.?', ' ', t)
    return re.sub(r'[^a-z0-9]+', ' ', t).strip()

def overpass(q):
    for url in ('https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'):
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers=UA)
            return json.loads(urllib.request.urlopen(req, timeout=180).read())['elements']
        except Exception as e:
            print('Overpass', url, e)
    return []

def nominatim(q, caja):
    u = 'https://nominatim.openstreetmap.org/search?' + urllib.parse.urlencode({'q': q, 'format': 'json', 'limit': 1, 'countrycodes': 'ar', 'viewbox': caja, 'bounded': 1})
    try:
        r = json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30).read())
        time.sleep(1.1)
        return (round(float(r[0]['lat']), 5), round(float(r[0]['lon']), 5)) if r else None
    except Exception as e:
        print('Nominatim', q, e); time.sleep(2); return None

def centro(el):
    if 'lat' in el: return round(el['lat'], 5), round(el['lon'], 5)
    c = el.get('center') or {}
    return (round(c['lat'], 5), round(c['lon'], 5)) if c else None

lug = json.load(open('data/lugares.json', encoding='utf-8'))
salida = {'aviso': 'Coordenadas aproximadas (punto central) según OpenStreetMap. Referencia para proponer el barrio o la localidad más cercanos; no son límites oficiales.',
          'generado': time.strftime('%Y-%m-%d %H:%M'), 'barrios': {}, 'localidades': {}, 'sin_coordenadas': {'barrios': [], 'localidades': []}}

# barrios de la Capital
caja_cap = '-58.92,-27.40,-58.68,-27.60'
els = overpass('[out:json][timeout:150];(node["place"~"neighbourhood|suburb|quarter"](-27.60,-58.92,-27.40,-58.68);way["place"~"neighbourhood|suburb|quarter"](-27.60,-58.92,-27.40,-58.68);relation["place"~"neighbourhood|suburb|quarter"](-27.60,-58.92,-27.40,-58.68);relation["boundary"="administrative"]["admin_level"~"9|10"](-27.60,-58.92,-27.40,-58.68););out center tags;')
osm = {}
for e in els:
    n = (e.get('tags') or {}).get('name'); c = centro(e)
    if n and c: osm.setdefault(nrm(n), c)
print('OSM barrios:', len(osm))
for b in lug['barrios']:
    k = nrm(b); c = osm.get(k)
    if not c:
        cand = [v for kk, v in osm.items() if len(k) > 4 and (k in kk or kk in k)]
        c = cand[0] if cand else None
    if not c: c = nominatim('Barrio %s, Corrientes, Corrientes, Argentina' % b, caja_cap)
    if c: salida['barrios'][b] = c
    else: salida['sin_coordenadas']['barrios'].append(b)

# localidades de la provincia
caja_prov = '-60.0,-26.9,-55.5,-31.2'
els = overpass('[out:json][timeout:150];area["name"="Corrientes"]["admin_level"="4"]->.p;(node["place"~"city|town|village|hamlet"](area.p););out tags;')
osm = {}
for e in els:
    n = (e.get('tags') or {}).get('name'); c = centro(e)
    if n and c: osm.setdefault(nrm(n), c)
print('OSM localidades:', len(osm))
for l in lug['localidades']:
    c = osm.get(nrm(l)) or nominatim('%s, Corrientes, Argentina' % l, caja_prov)
    if c: salida['localidades'][l] = c
    else: salida['sin_coordenadas']['localidades'].append(l)

json.dump(salida, open('data/coordenadas_lugares.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('Barrios con coordenadas: %d de %d; localidades: %d de %d' % (len(salida['barrios']), len(lug['barrios']), len(salida['localidades']), len(lug['localidades'])))
