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
FLUJOS = ['vigilancia.yml', 'lluvia-snih.yml', 'extendido.yml', 'imerg.yml', 'rios.yml', 'fuentes-oficiales.yml']


def sh(c):
    return subprocess.run(c, shell=True, capture_output=True, text=True, timeout=240).stdout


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
    out = {'consultado': datetime.now(AR).strftime('%d/%m/%Y, %H:%M h'), 'errores_de_programa': prob, 'datos_detenidos': aviso,
           'estado': 'con errores' if prob else ('con datos detenidos' if aviso else 'en orden')}
    json.dump(out, open(os.path.join(RAIZ, 'data', 'salud.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Salud del tablero:', out['estado'])
    for x in prob + aviso:
        print(' -', x)
    return 1 if (prob or aviso) else 0


if __name__ == '__main__':
    sys.exit(main())
