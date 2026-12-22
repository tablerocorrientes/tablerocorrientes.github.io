"""Lluvia informada por la prensa y los municipios, para localidades sin estación propia que publique datos.

Busca en Google News (últimas 24 horas) titulares que digan cuánto llovió en la localidad
("Goya registró 90 mm", "85 milímetros de lluvia acumulada en Goya") y descarta pronósticos.
Guarda data/fuentes/lluvia_prensa.json; snih_lluvia.py lo usa como paso intermedio entre la
medición propia y la referencia por cercanía, siempre con el nombre del medio.
"""
import datetime, email.utils, html, json, os, re, sys, urllib.parse, urllib.request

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


def main():
    ahora = datetime.datetime.now(AR)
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
                if not medio_local and not any(re.search(r'\b' + re.escape(n) + r'\b', titulo, re.I) for n in nombres):
                    continue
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
                nuevos.append({'fecha': k[0], 'hora': h['hora'][11:16], 'localidad': loc, 'mm': k[2], 'medio': h['medio'], 'titulo': h['titulo'], 'enlace': h['enlace']})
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
