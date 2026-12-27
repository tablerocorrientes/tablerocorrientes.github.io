#!/usr/bin/env python3
"""Prensa automática del Tablero Ciudadano, sin intervención de las tareas de Claude.

Busca en Google Noticias (canal RSS público) las notas de las últimas 48 horas sobre la crecida, la lluvia,
los evacuados, Yacyretá y Defensa Civil en Corrientes, y las agrega al principio de "prensa" de
data/puertos.json con {"fecha", "medio", "titulo", "enlace", "breve", "auto": true}. Usa solo el título y el
medio (no copia el texto de las notas). No repite notas ya cargadas y conserva las 60 más recientes.
No hace commit.
"""
import datetime, email.utils, json, os, re, sys, time, unicodedata, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(RAIZ, 'data', 'puertos.json')
CONSULTAS = ['crecida río Paraná Corrientes', 'evacuados Corrientes', 'anegamiento lluvia Corrientes',
             'Defensa Civil Corrientes', 'Yacyretá caudal', 'Yacyretá alerta hidrológico', 'Entidad Binacional Yacyretá río Paraná', 'río Uruguay crecida Corrientes', 'El Niño Corrientes lluvias']
TEMA = re.compile(r'evacu|crecid|rio parana|rio uruguay|anega|inund|lluvia|tormenta|temporal|defensa civil|caudal|hidrolog|repunte|el nino|alerta|desborde|sudestada|altura del rio|repunte|bajante|autoevacu', re.I)
LUGAR = re.compile(r'corrientes|yacyret|ayolas|itati|goya|esquina|bella vista|paso de la patria|empedrado|san cosme|ituzaingo|santo tome|paso de los libres|monte caseros|apipe|lavalle|saladas|alvear|la cruz|yapeyu|riachuelo|santa ana', re.I)
FORANEO = re.compile(r'tijuana|baja california|rosarito|ensenada|malibu|california|mexico|miami|florida|resaca|oceano|playas? de|madrid|valencia|chile|peru|colombia|venezuela', re.I)
FUERA = re.compile(r'momarandu com|futbol|torneo|clasific|velez|boca|river|basquet|horoscopo|receta|novela|farandula', re.I)

MEDIOS = {'noticiero9.com.ar': 'Noticiero 9', 'actualidadparana.com.ar': 'Actualidad Paraná', 'infogoya.com': 'Info Goya',
          'diarioya.ar': 'Diario Ya', 'abc.com.py': 'ABC Color', 'elheraldo.com.ar': 'El Heraldo', 'chacodiapordia.com': 'Chaco Día por Día'}


def nombre_medio(m):
    """Convierte un medio que llega como dirección web (www.ejemplo.com.ar) en un nombre legible."""
    m = (m or '').strip()
    d = re.sub(r'^https?://', '', m.lower()).split('/')[0]
    d = re.sub(r'^www\.', '', d)
    if d in MEDIOS:
        return MEDIOS[d]
    if m.isupper() and '.' in m and d.replace('.', '').replace('-', '').isalnum():
        return MEDIOS.get(d, d.split('.')[0].capitalize())
    if re.match(r'^(https?://|www\.)', m.lower()) or re.fullmatch(r'[a-z0-9.-]+\.(com|ar|net|org|py|info|news)(\.[a-z]{2})?', m.lower()):
        return MEDIOS.get(d, d.split('.')[0].capitalize())
    return m


def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9 ]', '', s)


def rss(q):
    u = 'https://news.google.com/rss/search?q=' + urllib.parse.quote(q + ' when:2d') + '&hl=es-419&gl=AR&ceid=AR:es-419'
    for i in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30).read()
        except Exception as e:
            err = e
            time.sleep(5 * (i + 1))
    raise err


def main():
    try:
        D = json.load(open(P, encoding='utf-8'))
    except Exception as e:
        print('prensa: no se pudo leer puertos.json (%s)' % e)
        return 0
    prensa = D.get('prensa') or []
    corregidas = 0
    for x in prensa:
        if x.get('auto') and nombre_medio(x.get('medio')) != x.get('medio'):
            x['medio'] = nombre_medio(x.get('medio')); corregidas += 1
    antes = len(prensa)
    prensa[:] = [x for x in prensa if not FORANEO.search(norm(x.get('titulo', '')))]
    D['prensa'] = prensa
    corregidas += antes - len(prensa)
    vistos = {norm(x.get('titulo', ''))[:70] for x in prensa} | {x.get('enlace') for x in prensa}
    ahora = datetime.now(ART)
    nuevas = []
    for q in CONSULTAS:
        try:
            r = ET.fromstring(rss(q))
        except Exception as e:
            print('prensa: consulta "%s" sin respuesta (%s)' % (q, e))
            continue
        for it in r.iter('item'):
            titulo = (it.findtext('title') or '').strip()
            medio_crudo = (it.findtext('source') or '').strip()
            medio = nombre_medio(medio_crudo)
            for mm in (medio_crudo, medio):
                if mm and titulo.endswith(' - ' + mm):
                    titulo = titulo[:-len(' - ' + mm)].strip()
            enlace = (it.findtext('link') or '').strip()
            try:
                f = email.utils.parsedate_to_datetime(it.findtext('pubDate')).astimezone(ART)
            except Exception:
                continue
            if ahora - f > timedelta(hours=48):
                continue
            t = norm(titulo + ' ' + medio)
            tt = norm(titulo)
            lug = LUGAR.search(re.sub(r'corrientes', '', tt)) or re.search(r'\bCorrientes\b', titulo)
            if not TEMA.search(tt) or not lug or FORANEO.search(tt) or FUERA.search(tt) or (re.search(r'brasil|rio grande do sul|santa fe|entre rios|chaco', tt) and 'corrientes' not in tt):
                continue
            k = norm(titulo)[:70]
            if k in vistos or enlace in vistos:
                continue
            vistos.add(k); vistos.add(enlace)
            nuevas.append({'fecha': f.strftime('%d/%m/%Y'), 'medio': medio or 'Prensa', 'titulo': titulo, 'enlace': enlace,
                           'breve': titulo if len(titulo) <= 200 else titulo[:197] + '...', 'auto': True, '_t': f.isoformat()})
    if not nuevas:
        if corregidas:
            with open(P, 'w', encoding='utf-8') as fo:
                json.dump(D, fo, ensure_ascii=False, indent=1)
        print('prensa: sin notas nuevas en 48 horas' + (', %d nombres de medios corregidos' % corregidas if corregidas else ''))
        return 0
    nuevas.sort(key=lambda x: x['_t'], reverse=True)
    # Reemplaza la redireccion de Google Noticias por la direccion real de la nota (si falla, conserva la original).
    try:
        from googlenewsdecoder import gnewsdecoder
    except Exception:
        gnewsdecoder = None
    if gnewsdecoder:
        for x in nuevas[:40]:
            if 'news.google.com' in x['enlace']:
                try:
                    r = gnewsdecoder(x['enlace'], interval=1)
                    if r.get('success') and str(r.get('decoded_url', '')).startswith('http'):
                        x['enlace'] = r['decoded_url']
                except Exception:
                    pass
    for x in nuevas:
        x.pop('_t', None)
    hoy_ = ahora.date().isoformat()   # no usar datetime.date.today(): 'datetime' es la clase, no el módulo
    dest = [x for x in prensa if x.get('destacada') and (x.get('hasta') or '9') >= hoy_]
    resto = [x for x in (nuevas + prensa) if x not in dest]
    D['prensa'] = dest + resto[:60 - len(dest)]
    D['prensa_actualizada'] = ahora.strftime('%d/%m/%Y, %H:%M h')
    with open(P, 'w', encoding='utf-8') as fo:
        json.dump(D, fo, ensure_ascii=False, indent=1)
    print('prensa: %d notas nuevas (%s)' % (len(nuevas), ', '.join(sorted({x['medio'] for x in nuevas}))[:200]))
    return 0


if __name__ == '__main__':
    sys.exit(main())
