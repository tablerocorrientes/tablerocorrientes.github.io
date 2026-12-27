#!/usr/bin/env python3
"""Informe hidrológico de Yacyretá (EBY), automático y sin intervención de las tareas de Claude.

La EBY difunde su informe en redes (como imagen) y los medios lo publican el mismo día. Este script busca
las notas de las últimas 48 horas, toma los datos numéricos (caudal de hoy, rango previsto, tendencia y
altura en Ituzaingó) y arma con ellos un resumen propio, que agrega al principio de "partes_oficiales" de
data/puertos.json. Si no logra leer la nota, publica igual el titular con el enlace. No hace commit.
"""
import email.utils, html, json, os, re, sys, time, unicodedata, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(RAIZ, 'data', 'puertos.json')
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'}
CONSULTAS = ['Yacyretá informe hidrológico', 'Yacyretá caudal afluente', 'Entidad Binacional Yacyretá caudal Paraná']
ES_EBY = re.compile(r'yacyret|\beby\b|binacional', re.I)
ES_INFORME = re.compile(r'caudal|hidrol|m³/s|m3/s|creciente|crecida|compuerta|ituzaing|ayolas', re.I)
M3 = r'(?:m³/s|m3/s|m3/seg|metros c[uú]bicos por segundo)'


def norm(s):
    return unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()


def bajar(u, t=30):
    for i in range(2):
        try:
            return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=t).read()
        except Exception as e:
            err = e
            time.sleep(4)
    raise err


def notas():
    """Notas recientes (Bing Noticias da el enlace directo al medio; Google Noticias, de respaldo)."""
    out = []
    for q in CONSULTAS:
        for fuente, url in (('bing', 'https://www.bing.com/news/search?q=%s&format=rss&setlang=es' % urllib.parse.quote(q)),
                            ('google', 'https://news.google.com/rss/search?q=%s&hl=es-419&gl=AR&ceid=AR:es-419' % urllib.parse.quote(q + ' when:2d'))):
            try:
                crudo = bajar(url).decode('utf-8', 'ignore')
                crudo = re.sub(r'<rss[^>]*>', '<rss>', crudo, count=1).replace('<News:', '<News_').replace('</News:', '</News_')   # Bing: atributo con "&" sin escapar y prefijo sin declarar
                crudo = re.sub(r'&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)', '&amp;', crudo)
                r = ET.fromstring(crudo.encode('utf-8'))
            except Exception as e:
                print('eby: sin respuesta de %s para "%s" (%s)' % (fuente, q, str(e)[:80]))
                continue
            for it in r.iter('item'):
                tit = html.unescape(it.findtext('title') or '').strip()
                if fuente == 'google':
                    tit = re.sub(r'\s+-\s+[^-]{2,40}$', '', tit)
                enl = it.findtext('link') or ''
                if fuente == 'bing':
                    m = re.search(r'[?&]url=([^&]+)', enl)
                    if m:
                        enl = urllib.parse.unquote(m.group(1))
                desc = re.sub(r'<[^>]+>', ' ', html.unescape(it.findtext('description') or ''))
                try:
                    f = email.utils.parsedate_to_datetime(it.findtext('pubDate')).astimezone(ART)
                except Exception:
                    continue
                if datetime.now(ART) - f > timedelta(hours=48):
                    continue
                if not (ES_EBY.search(tit + ' ' + desc) and ES_INFORME.search(tit + ' ' + desc)):
                    continue
                if re.search(r'/(?:tag|tags|etiqueta|category|categoria|tema)/', enl) or re.fullmatch(r'(?:entidad binacional )?yacyreta(?: \(eby\))?', norm(tit).strip()):
                    continue   # página índice de un medio, no una nota
                medio = (it.findtext('source') or it.findtext('News_Source') or '').strip() or re.sub(r'^www\.', '', urllib.parse.urlparse(enl).netloc)
                out.append({'titulo': tit, 'enlace': enl, 'desc': desc, 'fecha': f, 'medio': medio, 'fuente': fuente})
    out.sort(key=lambda x: x['fecha'], reverse=True)
    return out


def num(s):
    return int(s.replace('.', '').replace(',', ''))


def datos(texto):
    """Extrae los números del informe a partir del texto de la nota."""
    t = re.sub(r'\s+', ' ', texto)
    d = {}
    m = re.search(r'entre\s+(?:los\s+)?(\d{1,2}[.,]?\d{3})\s*(?:' + M3 + r')?\s*y\s+(?:los\s+)?(\d{1,2}[.,]?\d{3})\s*' + M3, t, re.I)
    if m:
        a, b = sorted([num(m.group(1)), num(m.group(2))])
        if 3000 <= a <= 60000 and 3000 <= b <= 60000:
            d['rango'] = (a, b)
    m = re.search(r'hasta\s+(?:los\s+)?(\d{1,2}[.,]\d{3})\s*' + M3, t, re.I)
    if m and 'rango' not in d and 3000 <= num(m.group(1)) <= 60000:
        d['hasta'] = num(m.group(1))
    m = re.search(r'(?:d[ií]a de la fecha|para hoy|este (?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)|previsto para)[^.]{0,90}?(\d{1,2}[.,]\d{3})\s*' + M3, t, re.I)
    if m and 3000 <= num(m.group(1)) <= 60000:
        d['hoy'] = num(m.group(1))
    ni = norm(t)
    if re.search(r'tendencia descendente|descenso gradual|descenso de los (?:niveles|caudales)|descenso progresivo|comenzara a bajar', ni):
        d['tend'] = 'en baja'
    elif re.search(r'tendencia ascendente|ascenso|aumento de (?:los )?caudal|creciente|crecera|seguira creciendo|incremento', ni):
        d['tend'] = 'en suba'
    elif re.search(r'descenso|descendente|disminu|bajante', ni):
        d['tend'] = 'en baja'
    elif re.search(r'estab', ni):
        d['tend'] = 'estable'
    m = re.search(r'ituzaing[oó][^.]{0,140}?(\d,\d{1,2})\s*(?:m\b|metros)', t, re.I)
    if m:
        d['itu'] = m.group(1)
    m = re.search(r'ituzaing[oó][^.]{0,200}?entre\s+(\d,\d{1,2})\s*y\s*(\d,\d{1,2})\s*(?:m\b|metros)', t, re.I)
    if m:
        d['itu_rango'] = (m.group(1), m.group(2))
    return d


def texto_nota(u):
    try:
        h = bajar(u, 25).decode('utf-8', 'ignore')
    except Exception as e:
        print('eby: no se pudo leer la nota (%s)' % str(e)[:80])
        return ''
    ps = re.findall(r'<p[^>]*>(.*?)</p>', h, re.S | re.I)
    return html.unescape(' '.join(re.sub(r'<[^>]+>', ' ', p) for p in ps))


def directo(u):
    """Dirección real de una nota que llega como redirección de Google Noticias (si falla, devuelve la original)."""
    if 'news.google.com' not in u:
        return u
    try:
        from googlenewsdecoder import gnewsdecoder
        r = gnewsdecoder(u, interval=1)
        if r.get('success') and str(r.get('decoded_url', '')).startswith('http'):
            return r['decoded_url']
    except Exception:
        pass
    return u


def fmt(n):
    return '{:,}'.format(n).replace(',', '.')


def main():
    try:
        D = json.load(open(P, encoding='utf-8'))
    except Exception as e:
        print('eby: no se pudo leer puertos.json (%s)' % e)
        return 0
    po = D.get('partes_oficiales') or []
    # un informe automático que quedó sin cifras se vuelve a intentar, por si otra nota del mismo día las trae
    hechas = {x.get('fecha') for x in po if 'Yacyret' in (x.get('organismo') or '') and not (x.get('auto') and 'm³/s' not in (x.get('resumen') or ''))}
    cand = notas()
    if not cand:
        print('eby: sin notas nuevas del informe de Yacyretá')
        return 0
    fecha = cand[0]['fecha'].strftime('%d/%m/%Y')
    if fecha in hechas:
        print('eby: el informe del %s ya está en el tablero' % fecha)
        return 0
    # se juntan los datos de todas las notas de ese día (cada medio publica una parte distinta)
    d, base = {}, None
    del_dia = [x for x in cand if x['fecha'].strftime('%d/%m/%Y') == fecha]
    del_dia.sort(key=lambda x: x['fuente'] != 'bing')   # primero las de enlace directo, que se pueden leer
    for c in del_dia[:6]:
        c['enlace'] = directo(c['enlace'])
        txt = c['titulo'] + '. ' + c['desc'] + ' ' + (texto_nota(c['enlace']) if 'news.google.com' not in c['enlace'] else '')
        for k, v in datos(txt).items():
            d.setdefault(k, v)
        if base is None or (c['fuente'] == 'bing' and base['fuente'] != 'bing'):
            base = c
    partes = []
    if d.get('hoy'):
        partes.append('un caudal de unos %s m³/s que llega a la represa el %s' % (fmt(d['hoy']), fecha[:5]))
    if d.get('hasta') and not d.get('rango'):
        partes.append('hasta %s m³/s en los próximos días' % fmt(d['hasta']))
    if d.get('rango'):
        partes.append('entre %s y %s m³/s para los próximos días' % (fmt(d['rango'][0]), fmt(d['rango'][1])))
    if partes:
        res = 'La EBY informó ' + ' y '.join(partes) + (', con el río %s' % d['tend'] if d.get('tend') else '') + '.'
    else:
        res = 'Nuevo informe hidrológico de la EBY: ' + base['titulo'].rstrip('.') + '.'
    if d.get('itu_rango'):
        res += ' En Ituzaingó se prevén entre %s y %s m (alerta: 3,50 m).' % d['itu_rango']
    elif d.get('itu'):
        res += ' En Ituzaingó: %s m (alerta: 3,50 m).' % d['itu']
    res += ' Detalle en la nota de %s.' % base['medio']
    nuevo = {'fecha': fecha, 'organismo': 'Entidad Binacional Yacyretá (EBY), informe hidrológico del río Paraná (difundido en redes)',
             'resumen': res, 'enlace': base['enlace'], 'breve': base['titulo'], 'auto': True}
    previo = [x for x in po if x.get('auto') and x.get('fecha') == fecha and 'Yacyret' in (x.get('organismo') or '')]
    if previo and not partes:
        print('eby: el informe del %s sigue sin cifras legibles' % fecha)
        return 0
    D['partes_oficiales'] = [nuevo] + [x for x in po if x not in previo]
    json.dump(D, open(P, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('eby: informe del %s agregado: %s' % (fecha, res))
    return 0


if __name__ == '__main__':
    sys.exit(main())
