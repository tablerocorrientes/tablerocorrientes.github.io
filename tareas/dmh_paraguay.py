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


# Estaciones automáticas de lluvia de la DMH frente a la costa correntina: código: (nombre, lat, lon, localidades correntinas de referencia)
LLU = {
    '0000086255': ('Pilar, aeropuerto (Ñeembucú)', -26.88, -58.32, ['Itatí', 'Paso de la Patria', 'Corrientes Capital']),
    '0000086256': ('Pilar, Facultad de Ciencias Agropecuarias (Ñeembucú)', -26.86, -58.30, ['Itatí', 'Paso de la Patria']),
    '0000086260': ('San Juan Bautista (Misiones, Paraguay)', -26.67, -57.17, ['Itá Ibaté', 'Ituzaingó']),
    '0000086297': ('Encarnación, costanera (Itapúa)', -27.33, -55.87, ['Ituzaingó']),
    '0000086298': ('Encarnación, aeropuerto (Itapúa)', -27.23, -55.84, ['Ituzaingó']),
}
LOC = {'Itatí': (-27.27, -58.24), 'Paso de la Patria': (-27.32, -58.57), 'Corrientes Capital': (-27.47, -58.83),
       'Itá Ibaté': (-27.43, -57.34), 'Ituzaingó': (-27.59, -56.69)}
DEP_SUR = ('Ñeembucú', 'Misiones', 'Itapúa')


def km(a, b):
    import math
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return round(6371 * 2 * math.asin(math.sqrt(h)))


def lluvia_y_avisos(D):
    hoy = dt.datetime.now(AR).strftime('%Y-%m-%d')
    try:
        J = json.loads(get('https://www.meteorologia.gov.py/precipitacion-automatica/data.php?date=' + hoy))
        L = []
        for e in J.get('data') or []:
            c = e.get('dmh_code')
            if c not in LLU: continue
            nom, la, lo, ref = LLU[c]
            u = e.get('last_observed') or ''
            try: ul = (dt.datetime.strptime(u, '%Y-%m-%d %H:%M:%S').replace(tzinfo=dt.timezone.utc).astimezone(AR)).strftime('%d/%m %H:%M h')
            except Exception: ul = u
            L.append({'codigo': c, 'estacion': nom, 'lat': la, 'lon': lo, 'mm_dia': e.get('value'), 'ultimo_dato': ul,
                      'estado': e.get('tx_status'), 'referencia': [{'localidad': r, 'km': km((la, lo), LOC[r])} for r in ref]})
        H = D.setdefault('historial_lluvia', {})
        H[hoy] = {x['codigo']: x['mm_dia'] for x in L}
        for k in sorted(H)[:-60]: H.pop(k)
        D['lluvia'] = {'fecha': hoy, 'estaciones': L,
                       'nota': 'Lluvia acumulada del día en estaciones automáticas de la DMH de Paraguay. La DMH aclara que el dato es orientativo, no documentación oficial. Sirve de referencia cercana (≈) para la costa correntina, con la distancia en km.',
                       'fuente': 'https://www.meteorologia.gov.py/precipitacion-automatica'}
    except Exception as ex:
        print('DMH lluvia: sin datos', ex)
    try:
        t = plano(get('https://www.meteorologia.gov.py/avisos/'))
        i = t.find('Detalle de Aviso')
        if i >= 0:
            t = t[i:i + 3000]
            g = lambda r: (re.search(r, t) or [None, ''])[1].strip(' |')
            dep = g(r'Departamentos afectados:\s*(.*?)(?:-->|\| Fecha:|$)')
            D['aviso'] = {'fenomeno': g(r'Fenómeno esperado:\s*(.*?)\s*\|?\s*Fecha:'), 'fecha': g(r'Fecha:\s*([\d/]+)'),
                          'hora': g(r'Hora de emisión:\s*([\d:]+)'), 'zona': g(r'Zona de cobertura:\s*(.*?)\s*\|?\s*Departamentos'),
                          'departamentos': dep, 'afecta_sur': any(x.lower() in dep.lower() for x in DEP_SUR),
                          'fuente': 'https://www.meteorologia.gov.py/avisos/'}
    except Exception as ex:
        print('DMH avisos: sin datos', ex)
    try:
        t = plano(get('https://www.meteorologia.gov.py/boletin-especial/'))
        i = t.find('Evento meteorológico previsto')
        if i >= 0:
            t = t[i:i + 2500]
            t = re.sub(r'\s*\|\s*(?=[\w\d,.])', ' ', t).replace('Comentario: ', 'Comentario: ')
            g = lambda r: (re.search(r, t) or [None, ''])[1].strip(' |')
            D['boletin'] = {'evento': g(r'Evento meteorológico previsto:\s*(.*?)\s*\|?\s*Fecha:'), 'fecha': g(r'Fecha:\s*(.*?)\.?\s*\|?\s*Comentario:'),
                            'comentario': g(r'Comentario:\s*(.*?)(?:Puede mantenerse|-->|$)'), 'fuente': 'https://www.meteorologia.gov.py/boletin-especial/'}
    except Exception as ex:
        print('DMH boletín: sin datos', ex)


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
    lluvia_y_avisos(D)
    D['revisado'] = dt.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h')
    D['fuente'] = 'Dirección de Meteorología e Hidrología de Paraguay (DMH), niveles convencionales: ' + BASE + 'indexconvencional.php'
    json.dump(D, open(ruta, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('DMH Paraguay: %d estaciones; ' % ok + ', '.join('%s %.2f (%+.2f)' % (k, v['nivel'], v.get('variacion') or 0) for k, v in E.items() if v.get('nivel') is not None))


if __name__ == '__main__':
    main()
