"""Lluvia informada por la prensa y los municipios, para localidades sin estación propia que publique datos.

Busca en Google News (últimas 24 horas) titulares que digan cuánto llovió en la localidad
("Goya registró 90 mm", "85 milímetros de lluvia acumulada en Goya") y descarta pronósticos.
Guarda data/fuentes/lluvia_prensa.json; snih_lluvia.py lo usa como paso intermedio entre la
medición propia y la referencia por cercanía, siempre con el nombre del medio.
"""
import datetime, email.utils, html, json, os, re, sys, urllib.error, urllib.parse, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAL = os.path.join(RAIZ, 'data', 'fuentes', 'lluvia_prensa.json')
AR = datetime.timezone(datetime.timedelta(hours=-3))
# localidades importantes sin estación propia que publique (se pueden sumar más)
LOCALIDADES = {
    'Goya': ['Goya'], 'Itatí': ['Itatí', 'Itati'], 'Gobernador Virasoro': ['Virasoro'], 'San Roque': ['San Roque'],
    'Esquina': ['Esquina'], 'Sauce': ['Sauce'], 'Saladas': ['Saladas'], 'Lavalle': ['Lavalle'], 'Santa Rosa': ['Santa Rosa'],
    'Empedrado': ['Empedrado'], 'Concepción': ['Concepción'], 'San Luis del Palmar': ['San Luis del Palmar'],
    'Paso de la Patria': ['Paso de la Patria'], 'Alvear': ['Alvear'], 'Yapeyú': ['Yapeyú'], 'Perugorría': ['Perugorría'],
}
PASADO = re.compile(r'registr|cayeron|cay[oó]|llovi[oó]|llovieron|acumul|ca[ií]da de|se midieron|marc[oó]|dej[oó]', re.I)
FUTURO = re.compile(r'prev[eé]n|pron[oó]stic|se esperan|podr[ií]an|alerta (amarilla|naranja|roja) por|hasta \d+ ?mm de lluvia en las pr', re.I)
MM = re.compile(r'(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:mm\b|mil[ií]metros)', re.I)


def buscar(nombre):
    q = '"%s" (milímetros OR mm OR PRODEGO) lluvia when:1d' % nombre
    u = 'https://news.google.com/rss/search?q=' + urllib.parse.quote(q) + '&hl=es-419&gl=AR&ceid=AR:es-419'
    t = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=25).read().decode('utf-8', 'ignore')
    out = []
    for it in re.findall(r'<item>(.*?)</item>', t, flags=re.S):
        tit = html.unescape(re.sub(r'<[^>]+>', '', (re.search(r'<title>(.*?)</title>', it, re.S) or [None, ''])[1]))
        src = html.unescape((re.search(r'<source[^>]*>(.*?)</source>', it, re.S) or [None, ''])[1]).strip()
        lnk = (re.search(r'<link>(.*?)</link>', it, re.S) or [None, ''])[1].strip()
        pub = (re.search(r'<pubDate>(.*?)</pubDate>', it, re.S) or [None, ''])[1]
        try:
            f = email.utils.parsedate_to_datetime(pub).astimezone(AR)
        except Exception:
            continue
        out.append((tit, src, lnk, f))
    return out


def leer(u):
    """Lectura directa; si el sitio rechaza a GitHub, se pide por el relevo de Google (secreto SMN_RELEVO)."""
    try:
        return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=25).read().decode('utf-8', 'ignore')
    except urllib.error.HTTPError as e:
        cuerpo = e.read().decode('utf-8', 'ignore')   # algunos sitios municipales responden 404 con la página completa
        if len(cuerpo) > 2000:
            return cuerpo
        raise
    except Exception:
        base = os.environ.get('SMN_RELEVO', '').strip()
        if not base:
            raise
        q = base + ('&' if '?' in base else '?') + 'u=' + urllib.parse.quote(u, safe='')
        j = json.loads(urllib.request.urlopen(q, timeout=90).read().decode('utf-8', 'ignore'))
        if not j.get('texto'):
            raise RuntimeError(j.get('error') or 'relevo sin texto')
        return j['texto']


def goya_oficial(ahora):
    """Parte oficial de lluvia de la Municipalidad de Goya (registros pluviométricos del PRODEGO), leído directo de goya.gob.ar."""
    ua = {'User-Agent': 'Mozilla/5.0'}
    x = leer('https://goya.gob.ar/rss.xml')
    mejores = []
    cand = []   # (título, enlace, fecha): del RSS y de la página de noticias, porque el RSS solo trae las últimas notas
    for it in re.findall(r'<item>(.*?)</item>', x, flags=re.S):
        tit = html.unescape(re.sub(r'<[^>]+>', '', (re.search(r'<title>(.*?)</title>', it, re.S) or [None, ''])[1]))
        lnk = html.unescape((re.search(r'<link>(.*?)</link>', it, re.S) or [None, ''])[1].strip())
        try:
            f = email.utils.parsedate_to_datetime((re.search(r'<pubDate>(.*?)</pubDate>', it, re.S) or [None, ''])[1]).astimezone(AR)
        except Exception:
            f = None
        cand.append((tit, lnk, f))
    try:
        pn = leer('https://goya.gob.ar/?q=novedades') + leer('https://goya.gob.ar/?q=novedades&page=1')
        for h in sorted(set(re.findall(r'href="(?:https?://(?:www\.)?goya\.gob\.ar)?(/\?q=content/[^"]+)"', pn))):
            u = 'https://goya.gob.ar' + html.unescape(h)
            if u not in [c[1] for c in cand]:
                cand.append((h.split('/')[-1].replace('-', ' '), u, None))
    except Exception:
        pass
    for tit, lnk, f in cand:
        if not re.search(r'precipitac|lluvia|pluviom|prodego', tit, re.I):
            continue
        s = leer(lnk)
        if f is None:
            m0 = re.search(r'published_time" content="([^"]+)"', s)
            if not m0:
                continue
            f = datetime.datetime.fromisoformat(m0.group(1)).astimezone(AR)
        if (ahora - f).total_seconds() > 26 * 3600:
            continue
        s = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', s, flags=re.S)
        t = html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', s)))
        t = t[t.find('Contenido principal'):] if 'Contenido principal' in t else t
        if not re.search(r'PRODEGO|pluviom', t, re.I) or FUTURO.search(tit):
            continue
        serie = [(h, float(v.replace(',', '.'))) for h, v in re.findall(r'(\d{1,2}:\d{2})\s*hs?\.?\s*:?\s*(\d{1,3}(?:[.,]\d)?)\s*mm', t, re.I)]
        m = re.search(r'hasta las (\d{1,2}:\d{2})\s*hs?\.?[^0-9]{0,40}?(\d{1,3}(?:[.,]\d)?)\s*(?:mm|mil)', t, re.I)
        if m:
            serie.append((m.group(1), float(m.group(2).replace(',', '.'))))
        tot = re.search(r'acumulado total:?\s*(\d{1,3}(?:[.,]\d)?)', t, re.I)
        if tot and not serie:
            serie.append((f.strftime('%H:%M'), float(tot.group(1).replace(',', '.'))))
        serie = [(h, v) for h, v in serie if 0 < v <= 400]
        if serie:
            h, v = max(serie, key=lambda z: z[1])
            mejores.append({'mm': v, 'hasta': h.zfill(5), 'serie': [{'hora': a.zfill(5), 'mm': b} for a, b in serie],
                            'medio': 'Municipalidad de Goya (PRODEGO)', 'titulo': tit[:160], 'enlace': lnk, 'hora': f.isoformat(timespec='minutes')})
    if not mejores:
        return None
    mejores.sort(key=lambda z: z['hora'], reverse=True)
    b = mejores[0]
    return {'mm': b['mm'], 'rango': [b['mm'], b['mm']], 'medios': [b['medio']], 'notas': [b], 'hora': b['hora'],
            'oficial': True, 'hasta': b['hasta'], 'serie': b['serie']}


def main():
    ahora = datetime.datetime.now(AR)
    global ALT
    ALT = {}
    try:
        _P = json.load(open(os.path.join(RAIZ, 'data', 'puertos.json'), encoding='utf-8'))
        for _x in (_P.get('puertos') or []) + (_P.get('puertos_uruguay') or []):
            if _x.get('altura') is not None:
                ALT[_x['puerto']] = float(_x['altura'])
    except Exception:
        pass
    res = {}
    for loc, nombres in LOCALIDADES.items():
        hall = []
        for nm in nombres[:1]:
            try:
                items = buscar(nm)
            except Exception as e:
                print('prensa: sin respuesta para', nm, e, file=sys.stderr)
                continue
            for tit, src, lnk, f in items:
                if (ahora - f).total_seconds() > 26 * 3600:
                    continue
                titulo = re.sub(r'\s+-\s+[^-]+$', '', tit)   # sin el nombre del medio al final
                medio_local = any(n.lower().replace('í', 'i') in (src + ' ' + lnk).lower() for n in nombres)   # p. ej. infogoya.com
                # el título debe nombrar la localidad (un medio local también publica lluvias de otros pueblos, p. ej. Mocoretá en infogoya)
                if not any(re.search(r'\b' + re.escape(n) + r'\b', titulo, re.I) for n in nombres):
                    continue
                # nota vieja recirculada: si cita la altura del río y no coincide (±30 cm) con la de hoy, se descarta
                mr = re.search(r'(\d{1,2}[.,]\d{1,2})\s*m(?:etros)?\b', titulo)
                if mr and loc in ALT:
                    try:
                        if abs(float(mr.group(1).replace(',', '.')) - ALT[loc]) > 0.3:
                            continue
                    except ValueError:
                        pass
                if FUTURO.search(titulo) or not PASADO.search(titulo):
                    continue
                m = MM.search(titulo)
                if not m:
                    continue
                v = float(m.group(1).replace(',', '.'))
                if not (1 <= v <= 400):
                    continue
                hall.append({'mm': v, 'medio': src or 'prensa', 'titulo': titulo[:160], 'enlace': lnk, 'hora': f.isoformat(timespec='minutes')})
        if hall:
            hall.sort(key=lambda x: x['hora'], reverse=True)
            vals = sorted({h['mm'] for h in hall})
            res[loc] = {'mm': max(vals), 'rango': [min(vals), max(vals)], 'medios': list(dict.fromkeys(h['medio'] for h in hall))[:3], 'notas': hall[:4],
                        'hora': hall[0]['hora']}
    # Goya: el parte oficial del municipio (PRODEGO) tiene prioridad sobre lo que repiten los medios
    try:
        g = goya_oficial(ahora)
        if g:
            res['Goya'] = g
    except Exception as e:
        print('Goya oficial: sin respuesta', e, file=sys.stderr)
    # registro permanente de la lluvia informada (para la base de conocimiento y los informes del día siguiente)
    reg = os.path.join(RAIZ, 'data', 'registro', 'lluvia_informada.csv')
    import csv
    vistos = set()
    if os.path.exists(reg):
        for r in csv.DictReader(open(reg, encoding='utf-8')):
            vistos.add((r['fecha'], r['localidad'], r['mm'], r['medio']))
    nuevos = []
    for loc, v in res.items():
        for h in v['notas']:
            k = (h['hora'][:10], loc, '%g' % h['mm'], h['medio'])
            if k not in vistos:
                vistos.add(k)
                nuevos.append({'fecha': k[0], 'hora': h.get('hasta') or h['hora'][11:16], 'localidad': loc, 'mm': k[2], 'medio': h['medio'], 'titulo': h['titulo'], 'enlace': h['enlace']})
    if nuevos:
        nueva = not os.path.exists(reg)
        with open(reg, 'a', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, fieldnames=['fecha', 'hora', 'localidad', 'mm', 'medio', 'titulo', 'enlace'])
            if nueva:
                w.writeheader()
            w.writerows(nuevos)
    json.dump({'consultado': ahora.strftime('%d/%m/%Y, %H:%M h'), 'localidades': res,
               'aclaracion': 'Lluvia informada por medios y municipios en las últimas 24 horas; no es una medición del tablero.'},
              open(SAL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Lluvia informada por la prensa:', {k: v['rango'] for k, v in res.items()})


if __name__ == '__main__':
    main()
