"""Niveles del río Paraguay y del Paraná en Paraguay, de la Dirección de Meteorología e Hidrología (DMH) de Paraguay.
Publica todos los días, también feriados: sirve para seguir el agua que baja por el Paraguay hacia la confluencia
(Paso de la Patria) cuando el INA no publica. Guarda los últimos 15 días por estación en data/dmh_paraguay.json."""
import json, os, re, html, datetime as dt, urllib.request
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = 'https://www.meteorologia.gov.py/nivel-rio/'
EST = {  # código DMH: (nombre, río)
    '2000086134': ('Concepción', 'Paraguay'), '2000086218': ('Asunción', 'Paraguay'), '2000086252': ('Humaitá', 'Paraguay'),
    '2000086254': ('Alberdi', 'Paraguay'), '2000086255': ('Pilar', 'Paraguay'),
    '2000086297': ('Encarnación', 'Paraná'), '2000086261': ('Ayolas', 'Paraná'), '2000086253': ('Cerrito', 'Paraná'),
}
AR = dt.timezone(dt.timedelta(hours=-3))


def get(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40) as r:
        return r.read().decode('utf-8', 'ignore')


def plano(h):
    h = re.sub(r'<script.*?</script>|<style.*?</style>', ' ', h, flags=re.S)
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' | ', h)))


def main():
    ruta = os.path.join(RAIZ, 'data', 'dmh_paraguay.json')
    try: D = json.load(open(ruta, encoding='utf-8'))
    except Exception: D = {}
    E = D.setdefault('estaciones', {})
    # cuadro del día: récords históricos
    rec = {}
    try:
        t = plano(get(BASE + 'indexconvencional.php'))
        for m in re.finditer(r'\|\s*([A-ZÁÉÍÓÚ][\wáéíóúñ ]+?)\s*(?:\|\s*)+(\d{2}-\d{2}-\d{4})\s*(?:\|\s*)+([\d.]+) m\s*(?:\|\s*)+(-?\d+) cm\s*(?:\|\s*)+(-?[\d.]+)m --> (\d{2}-\d{2}-\d{4})\s*(?:\|\s*)+(-?[\d.]+)m --> (\d{2}-\d{2}-\d{4})', t):
            rec[m.group(1).strip()] = {'max_hist': float(m.group(7)), 'max_hist_fecha': m.group(8), 'min_hist': float(m.group(5)), 'min_hist_fecha': m.group(6)}
    except Exception:
        pass
    ok = 0
    for cod, (nom, rio) in EST.items():
        try:
            t = plano(get(BASE + 'vermas_convencional.php?code=' + cod))
        except Exception:
            continue
        L = {}
        for f, v in re.findall(r'(\d{2})-(\d{2})-(\d{4})\s*(?:\|\s*)+([\d.]+)m', t) and [( '%s-%s-%s' % (a[2], a[1], a[0]), a[3]) for a in re.findall(r'(\d{2})-(\d{2})-(\d{4})\s*(?:\|\s*)+([\d.]+)m', t)]:
            L[f] = float(v)
        if not L: continue
        o = E.setdefault(nom, {'rio': rio, 'codigo': cod, 'serie': {}})
        o['serie'].update(L)
        for k in sorted(o['serie'])[:-90]: o['serie'].pop(k)
        u = max(o['serie']); o['ultimo'] = u; o['nivel'] = o['serie'][u]
        prev = [k for k in sorted(o['serie']) if k < u]
        o['variacion'] = round(o['nivel'] - o['serie'][prev[-1]], 2) if prev else None
        if nom in rec: o.update(rec[nom])
        o['record'] = bool(rec.get(nom) and o['nivel'] >= rec[nom]['max_hist'] - 0.001)
        ok += 1
    D['revisado'] = dt.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')
    D['fuente'] = 'Dirección de Meteorología e Hidrología de Paraguay (DMH), niveles convencionales: ' + BASE + 'indexconvencional.php'
    json.dump(D, open(ruta, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('DMH Paraguay: %d estaciones; ' % ok + ', '.join('%s %.2f (%+.2f)' % (k, v['nivel'], v.get('variacion') or 0) for k, v in E.items() if v.get('nivel') is not None))


if __name__ == '__main__':
    main()
