#!/usr/bin/env python3
"""Salud del tablero: detecta las fallas silenciosas, sin intervención humana.

Muchas automatizaciones corren sus programas con "|| true" para que un sitio externo caído no frene todo; el costo es
que un error de programa (por ejemplo, un cambio que rompe la lectura de la lluvia) no se ve. Este control:
1) revisa los registros de las últimas corridas de cada automatización y busca errores de programa (Traceback);
2) comprueba que todos los programas de tareas/ y los scripts del sitio y del panel compilen;
3) suma las observaciones de frescura del control de datos (data/control_coherencia.json).
Escribe data/salud.json. Si hay errores de programa, termina con error: GitHub manda el correo de alarma y la
Guardia de avisos (tarea programada) lo ve como corrida fallida y lo repara.
"""
import glob, json, os, py_compile, re, subprocess, sys
from datetime import datetime, timedelta, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AR = timezone(timedelta(hours=-3))
FLUJOS = ['vigilancia.yml', 'lluvia-snih.yml', 'extendido.yml', 'imerg.yml', 'rios.yml', 'fuentes-oficiales.yml',
          'nisar.yml', 'basurales.yml', 'archivo-satelital.yml', 'capturas.yml', 'microbasurales.yml']


def sh(c):
    return subprocess.run(c, shell=True, capture_output=True, text=True, timeout=240).stdout


def _ult_commit(path):
    r = sh('gh api "repos/tablerocorrientes/tablerocorrientes.github.io/commits?path=%s&per_page=1" --jq ".[0].commit.committer.date"' % path).strip()
    return datetime.fromisoformat(r.replace('Z', '+00:00')) if r else None


def _ult_flujo(wf):
    r = sh('gh api "repos/tablerocorrientes/tablerocorrientes.github.io/actions/workflows/%s/runs?per_page=5&status=success" --jq ".workflow_runs[0].created_at"' % wf).strip()
    return datetime.fromisoformat(r.replace('Z', '+00:00')) if r else None


def control_satelites():
    """Los 11 satélites: que el proceso que los toma corra y que el dato no esté viejo. Devuelve (estado, avisos).
    Los márgenes contemplan lo normal de cada satélite (nubes, demora de publicación, frecuencia de pasada)."""
    from datetime import timezone as _tz
    ahora = datetime.now(_tz.utc)
    hoy = datetime.now(AR).date()
    est, av = [], []

    def horas(t):
        return None if t is None else round((ahora - t).total_seconds() / 3600, 1)

    def dias(f):
        try:
            return (hoy - datetime.strptime(str(f)[:10], '%Y-%m-%d').date()).days
        except Exception:
            return None

    def item(nombre, que, valor, unidad, maximo, proceso):
        ok = valor is not None and valor <= maximo
        est.append({'satelite': nombre, 'dato': que, 'antiguedad': valor, 'unidad': unidad, 'maximo': maximo, 'ok': ok, 'proceso': proceso})
        if not ok:
            av.append('Satélite %s: %s sin actualizar (%s %s; máximo %s). Revisar el proceso que lo actualiza: %s' % (nombre, que, valor, unidad, maximo, proceso))

    item('GOES-19', 'imagen de nubes y tormentas', horas(_ult_commit('assets/sat.jpg')), 'horas', 2, 'vigilancia.yml y satelite.yml')
    nm = {}
    try:
        nm = json.load(open(os.path.join(RAIZ, 'data', 'nasa_mapas.json'), encoding='utf-8'))
    except Exception:
        pass
    item('Mapas de la NASA', 'proceso de los mapas', horas(_ult_commit('data/nasa_mapas.json')), 'horas', 12, 'vigilancia.yml (nasa_mapas.py)')
    item('VIIRS, agua', 'última imagen despejada', dias((nm.get('agua') or {}).get('fecha')), 'días', 15, 'vigilancia.yml (nasa_mapas.py); con nubes se conserva la última despejada')
    item('Sentinel-1, provincia', 'agua por radar en toda la provincia', dias((nm.get('radar_prov') or {}).get('fecha')), 'días', 4, 'vigilancia.yml (nasa_mapas.py)')
    item('VIIRS, calor', 'temperatura de la superficie', dias(((nm.get('calor') or {}).get('dia') or {}).get('hasta')), 'días', 4, 'vigilancia.yml (nasa_mapas.py)')
    item('SMAP', 'humedad del suelo', dias((nm.get('suelo') or {}).get('fecha')), 'días', 7, 'vigilancia.yml (nasa_mapas.py)')
    item('CMORPH e IMERG', 'lluvia estimada', dias((nm.get('lluvia_sat') or {}).get('dia')), 'días', 3, 'vigilancia.yml (nasa_mapas.py)')
    try:
        sf = json.load(open(os.path.join(RAIZ, 'data', 'nisar', 'sentinel_fechas.json'), encoding='utf-8'))
        ult = max((max(v['fechas']) for k, v in sf.items() if isinstance(v, dict) and v.get('fechas')), default=None)
    except Exception:
        ult = None
    item('Sentinel-1', 'última pasada de radar', dias(ult), 'días', 14, 'nisar.yml (capas por localidad)')
    item('NISAR y Sentinel-1 (mapa 3D)', 'tarea cada 3 horas', horas(_ult_flujo('nisar.yml')), 'horas', 8, 'nisar.yml')
    try:
        rn = json.load(open(os.path.join(RAIZ, 'data', 'nisar', 'resumen.json'), encoding='utf-8'))
        ultn = max((x['fecha'] for x in rn.get('pasadas', [])), default=None)
    except Exception:
        ultn = None
    item('NISAR', 'última pasada', dias(ultn), 'días', 20, 'nisar.yml')
    # Pasadas de NISAR ya publicadas por la NASA que el tablero todavía no procesó (el mapa 3D no debe quedar atrasado)
    try:
        import urllib.request, csv as _csv, io as _io
        q = ('https://api.daac.asf.alaska.edu/services/search/param?platform=NISAR&intersectsWith=POINT(-58.57%20-27.31)'
             '&start=' + str(ultn or '2026-12-01') + '&output=csv&maxResults=200')
        nuevas = sorted({u.split('/')[-1].split('_')[11][:8] for u in (r['URL'] for r in _csv.DictReader(_io.StringIO(urllib.request.urlopen(q, timeout=60).read().decode())))
                         if 'GCOV' in u and u.endswith('.h5') and '_DHDH_' in u})
        hechas = {f[:-4].rsplit('_', 2)[1] for f in os.listdir(os.path.join(RAIZ, 'data', 'nisar')) if f.startswith('paso_de_la_patria_') and f.endswith('.npz')}
        falta = [d for d in nuevas if d not in hechas]
        atraso = None
        if falta:
            atraso = (hoy - datetime.strptime(falta[0], '%Y%m%d').date()).days
        est.append({'satelite': 'NISAR', 'dato': 'pasadas publicadas sin procesar', 'antiguedad': len(falta), 'unidad': 'pasadas', 'maximo': 0, 'ok': not falta or (atraso or 0) <= 1, 'proceso': 'nisar.yml'})
        if falta and (atraso or 0) > 1:
            av.append('Satélite NISAR: hay %d pasadas publicadas por la NASA sin procesar (la más vieja, %s). Revisar el proceso que lo actualiza: nisar.yml' % (len(falta), falta[0]))
    except Exception as e:
        est.append({'satelite': 'NISAR', 'dato': 'consulta a la NASA', 'antiguedad': None, 'unidad': '', 'maximo': None, 'ok': True, 'proceso': 'sin respuesta: %s' % str(e)[:60]})
    item('Sentinel-2, CBERS-4A y WorldView', 'tarea diaria de basurales', horas(_ult_flujo('basurales.yml')), 'horas', 36, 'basurales.yml')
    item('Sentinel-2, microbasurales', 'revisión dos veces por día', horas(_ult_flujo('microbasurales.yml')), 'horas', 18, 'microbasurales.yml')
    item('Archivo satelital', 'paquete nocturno', horas(_ult_flujo('archivo-satelital.yml')), 'horas', 36, 'archivo-satelital.yml')
    return est, av


def main():
    prob, aviso = [], []
    # 1) errores de programa en las corridas recientes (la última de cada automatización)
    for f in FLUJOS:
        try:
            ids = json.loads(sh('gh run list --workflow %s -L 1 --json databaseId,status' % f) or '[]')
        except Exception:
            ids = []
        for r in ids:
            if r.get('status') != 'completed':
                continue
            log = sh('gh run view %s --log 2>/dev/null' % r['databaseId'])
            for m in re.finditer(r'Traceback \(most recent call last\):(.{0,1500}?)\n[^\n]*?(\w*(?:Error|Exception)[^\n]*)', log, re.S):
                arch = re.findall(r'tareas/(\w+\.py)", line (\d+)', m.group(1))
                txt = '%s: %s%s' % (f, m.group(2).split('Z ', 1)[-1].strip()[:160], (' (en %s, línea %s)' % arch[-1]) if arch else '')
                if txt not in prob:
                    prob.append(txt)
    # 2) que todo compile
    for p in glob.glob(os.path.join(RAIZ, 'tareas', '*.py')):
        try:
            py_compile.compile(p, doraise=True)
        except Exception as e:
            prob.append('No compila %s: %s' % (os.path.basename(p), str(e)[:160]))
    for js in ['site.js']:
        r = subprocess.run(['node', '-e', "new Function(require('fs').readFileSync('%s','utf8'))" % os.path.join(RAIZ, js)], capture_output=True, text=True)
        if r.returncode:
            prob.append('Error de sintaxis en %s: %s' % (js, r.stderr.strip()[:160]))
    try:
        h = open(os.path.join(RAIZ, 'publicar', 'index.html'), encoding='utf-8').read()
        for i, s in enumerate(re.findall(r'<script>(.*?)</script>', h, re.S)):
            open('/tmp/_pub.js', 'w', encoding='utf-8').write(s)
            r = subprocess.run(['node', '-e', "new Function(require('fs').readFileSync('/tmp/_pub.js','utf8'))"], capture_output=True, text=True)
            if r.returncode:
                prob.append('Error de sintaxis en el panel de publicar (script %d): %s' % (i, r.stderr.strip()[:160]))
    except Exception:
        pass
    # 3) frescura y coherencia de los datos
    try:
        cc = json.load(open(os.path.join(RAIZ, 'data', 'control_coherencia.json'), encoding='utf-8'))
        aviso = [a for a in cc.get('avisos') or [] if re.search(r'proceso que lo actualiza|último dato de las estaciones|no informó|todavía no se envió|fallaron por más', a)]
    except Exception:
        pass
    # 4) satélites (indicación del autor del 01/01/2027: que exista un control de que todas las imágenes estén al día)
    sat_estado = []
    try:
        sat_estado, sat_aviso = control_satelites()
        aviso += sat_aviso
    except Exception as e:
        aviso.append('Control de satélites: no se pudo completar (%s)' % str(e)[:120])
    json.dump({'consultado': datetime.now(AR).strftime('%d/%m/%Y, %H:%M h'), 'satelites': sat_estado},
              open(os.path.join(RAIZ, 'data', 'satelites_estado.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    out = {'consultado': datetime.now(AR).strftime('%d/%m/%Y, %H:%M h'), 'errores_de_programa': prob, 'datos_detenidos': aviso,
           'estado': 'con errores' if prob else ('con datos detenidos' if aviso else 'en orden')}
    json.dump(out, open(os.path.join(RAIZ, 'data', 'salud.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Salud del tablero:', out['estado'])
    for x in prob + aviso:
        print(' -', x)
    return 1 if (prob or aviso) else 0


if __name__ == '__main__':
    sys.exit(main())
