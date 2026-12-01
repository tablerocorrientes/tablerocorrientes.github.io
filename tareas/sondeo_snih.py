"""Sondeo del SNIH para las estaciones que nunca informaron lluvia con el código 20: qué variables y códigos
publican, y desde cuándo. Escribe data/registro/sondeo_snih.json. Corre a pedido en GitHub (sondeo.yml)."""
import json, re, datetime, urllib.request
URL = 'https://snih.hidricosargentina.gob.ar/MuestraDatos.aspx/'
AR = datetime.timezone(datetime.timedelta(hours=-3))
L = json.load(open('data/lluvia.json', encoding='utf-8'))
ahora = datetime.datetime.now(AR)
res = {'generado': ahora.isoformat(timespec='minutes'), 'estaciones': {}}

def post(metodo, body):
    req = urllib.request.Request(URL + metodo, data=body.encode(), headers={'Content-Type': 'application/json; charset=utf-8'})
    return json.load(urllib.request.urlopen(req, timeout=40))

objetivo = [e for e in L['estaciones'] if e.get('total') is None][:30]
for e in objetivo:
    r = {'estacion': e['estacion'], 'localidad': e['localidad']}
    for dias, cod in ((2, '20'), (10, '20'), (2, '0'), (2, '')):
        d1 = (ahora - datetime.timedelta(days=dias)).strftime('%Y-%m-%d'); d2 = (ahora + datetime.timedelta(days=1)).strftime('%Y-%m-%d')
        try:
            j = post('LeerUltimosRegistros', '{fechaDesde: "%s" , fechaHasta: "%s" , estacion:"%s", codigo:"%s" }' % (d1, d2, e['codigo'], cod))
            M = (j.get('d') or {}).get('Mediciones') or []
            cods = {}
            for m in M:
                ms = int(re.search(r'-?\d+', m['FechaHora']).group()); t = datetime.datetime.fromtimestamp(ms / 1000, AR).strftime('%Y-%m-%d %H:%M')
                for x in m.get('Mediciones') or []:
                    c = cods.setdefault(str(x.get('Codigo')), {'n': 0, 'no_nulos': 0, 'ultimo': None, 'ejemplo': None, 'nombre': x.get('Descripcion') or x.get('Nombre')})
                    c['n'] += 1
                    if x.get('Valor') is not None:
                        c['no_nulos'] += 1; c['ultimo'] = t; c['ejemplo'] = x.get('Valor')
            r['dias%d_cod%s' % (dias, cod or 'vacio')] = {'registros': len(M), 'codigos': cods, 'claves': list((j.get('d') or {}).keys())[:12]}
        except Exception as ex:
            r['dias%d_cod%s' % (dias, cod or 'vacio')] = 'error: %s' % str(ex)[:150]
    res['estaciones'][str(e['codigo'])] = r
json.dump(res, open('data/registro/sondeo_snih.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('Sondeo listo:', len(res['estaciones']))
