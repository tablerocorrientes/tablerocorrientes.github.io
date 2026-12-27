"""Partes diarios de la Entidad Binacional Yacyretá (eby.gov.py, sección Nivel del Embalse).
Lee los "Resumen Ejecutivo" publicados y guarda en data/eby.json, por fecha: cota del embalse, caudal afluente
de hoy y de mañana, y vertederos. Sirve para seguir la represa cuando el INA no publica su informe (fines de semana y feriados).
Guarda también si la Entidad dejó de publicar (días sin parte)."""
import json, os, re, datetime as dt, urllib.request, html
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAT = 'https://www.eby.gov.py/category/nivelembalse/'
AR = dt.timezone(dt.timedelta(hours=-3))


def get(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40) as r:
        return r.read().decode('utf-8', 'ignore')


def num(s):
    return float(s.replace('.', '').replace(',', '.'))


def texto(h):
    h = re.sub(r'<script.*?</script>|<style.*?</style>', ' ', h, flags=re.S)
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', h)))


def parte(u):
    t = texto(get(u))
    m = re.search(r'Resumen Ejecutivo N[°º]\s*(\d+)\s*/\s*(\d{2})-(\d{2})-(\d{4})', t)
    if not m: return None
    f = '%s-%s-%s' % (m.group(4), m.group(3), m.group(2))
    o = {'fecha': f, 'numero': int(m.group(1)), 'url': u}
    r = re.search(r'Nivel de Hoy \(06:00 hs\)\s*=\s*([\d.,]+)', t)
    if r: o['cota_msnm'] = float(r.group(1).replace(',', '.'))
    r = re.search(r'Nivel de Ayer \(06:00 hs\)\s*=\s*([\d.,]+)', t)
    if r: o['cota_ayer_msnm'] = float(r.group(1).replace(',', '.'))
    r = re.search(r'pronosticado para la fecha de hoy es de\s*([\d.]+)\s*m', t)
    if r: o['afluente_hoy_m3s'] = num(r.group(1))
    r = re.search(r'ma[ñn]ana se espera una afluencia del orden de\s*([\d.]+)\s*m', t)
    if r: o['afluente_manana_m3s'] = num(r.group(1))
    r = re.search(r'Brazo Principal:\s*([\d.]+)\s*m3/s\s*Brazo A[ñn]a Cu[áa]:\s*([\d.]+)', t)
    if r: o['vertederos_m3s'] = num(r.group(1)) + num(r.group(2))
    r = re.search(r'Puerto de Ayolas se registr[óo] una altura de\s*([\d.,]+)', t)
    if r: o['ayolas_m'] = float(r.group(1).replace(',', '.'))
    return o


def main():
    ruta = os.path.join(RAIZ, 'data', 'eby.json')
    try: D = json.load(open(ruta, encoding='utf-8'))
    except Exception: D = {'partes': {}}
    P = D.setdefault('partes', {})
    try:
        cat = get(CAT)
    except Exception as e:
        print('EBY: sin acceso', e); return
    urls = []
    for u in re.findall(r'href="(https://www\.eby\.gov\.py/[^"]*resumen-ejecutivo[^"]*)"', cat):
        if u not in urls: urls.append(u)
    nuevos = 0
    for u in urls[:10]:
        if any(p.get('url') == u for p in P.values()): continue
        try:
            o = parte(u)
        except Exception:
            o = None
        if o:
            P[o['fecha']] = o; nuevos += 1
    al = re.findall(r'href="(https://www\.eby\.gov\.py/alerta-hidrologico[^"]*)"', cat)
    if al: D['ultima_alerta_url'] = al[0]
    ult = max(P) if P else None
    hoy = dt.datetime.now(AR).date()
    D['ultimo_parte'] = ult
    D['dias_sin_parte'] = (hoy - dt.date.fromisoformat(ult)).days if ult else None
    D['revisado'] = dt.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')
    D['fuente'] = 'Entidad Binacional Yacyretá, Resumen Ejecutivo diario (sección Nivel del Embalse): ' + CAT
    for k in sorted(P)[:-60]: P.pop(k)
    json.dump(D, open(ruta, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('EBY: %d partes nuevos; último %s (%s días sin parte)' % (nuevos, ult, D['dias_sin_parte']))


if __name__ == '__main__':
    main()
