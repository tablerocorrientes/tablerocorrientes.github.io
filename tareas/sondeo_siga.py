"""Sondeo del SIGA (INTA): lista de estaciones de Corrientes y últimas filas de sus series. Escribe data/registro/sondeo_siga.json."""
import json, re, io, urllib.request, datetime
UA = {'User-Agent': 'Mozilla/5.0 TableroCiudadanoCorrientes'}
def get(u, t=60):
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=t).read()
res = {'generado': datetime.datetime.utcnow().isoformat()}
try:
    js = get('http://siga.inta.gob.ar/js/urlserver.js').decode('utf-8', 'replace')
    res['urlserver'] = js[:1500]
    m = re.search(r'URL_MYSQL_ESTACION\s*=\s*["\']([^"\']+)', js)
    url = m.group(1) if m else None
    if url and not url.startswith('http'):
        url = 'http://siga.inta.gob.ar/' + url.lstrip('/')
    res['url_estaciones'] = url
    est = None; res['intentos'] = {}
    for u in [url, 'http://siga.inta.gob.ar/sigarest/webresources/entity.estacion/', 'https://siga.inta.gob.ar/sigarest/webresources/entity.estacion/',
              'http://siga.inta.gob.ar:8080/sigarest/webresources/entity.estacion/', 'https://siga.inta.gob.ar/rest/estaciones', 'http://siga.inta.gob.ar/document/estaciones.json']:
        try:
            b = get(u, 40); res['intentos'][u] = 'ok %d bytes: %s' % (len(b), b[:150].decode('utf-8', 'replace'))
            try:
                est = json.loads(b.decode('utf-8', 'replace')); res['url_estaciones'] = u; break
            except Exception:
                pass
        except Exception as ex:
            res['intentos'][u] = str(ex)[:120]
    if est is None:
        raise Exception('sin lista de estaciones')
    lista = est if isinstance(est, list) else est.get('estaciones') or est.get('data') or est
    res['ejemplo'] = lista[:2] if isinstance(lista, list) else str(lista)[:800]
    cor = [e for e in lista if 'corrientes' in json.dumps(e, ensure_ascii=False).lower()] if isinstance(lista, list) else []
    res['corrientes'] = cor
    res['series'] = {}
    for e in cor[:30]:
        i = e.get('idInterno') or e.get('id') or e.get('ID') or e.get('idestacion')
        if not i:
            continue
        try:
            b = get('http://siga.inta.gob.ar/document/series/%s.xls' % i, 90)
            info = {'bytes': len(b), 'inicio': b[:8].hex()}
            try:
                import xlrd
                wb = xlrd.open_workbook(file_contents=b); sh = wb.sheet_by_index(0)
                info['cabecera'] = sh.row_values(0); info['filas'] = sh.nrows
                info['ultimas'] = [sh.row_values(r) for r in range(max(1, sh.nrows - 4), sh.nrows)]
            except Exception as ex:
                try:
                    import openpyxl
                    wb = openpyxl.load_workbook(io.BytesIO(b), read_only=True); sh = wb.worksheets[0]; rows = list(sh.iter_rows(values_only=True))
                    info['cabecera'] = [str(x) for x in rows[0]]; info['filas'] = len(rows); info['ultimas'] = [[str(x) for x in r] for r in rows[-4:]]
                except Exception as ex2:
                    info['error_lectura'] = '%s / %s' % (ex, ex2); info['texto'] = b[:300].decode('utf-8', 'replace')
            res['series'][str(i)] = info
        except Exception as ex:
            res['series'][str(i)] = 'error: %s' % str(ex)[:200]
except Exception as ex:
    res['error'] = str(ex)[:400]
json.dump(res, open('data/registro/sondeo_siga.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print('listo')
