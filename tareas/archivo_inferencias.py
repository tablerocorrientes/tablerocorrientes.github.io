"""Archivo permanente de inferencias y de la foto diaria de los satélites.

1) data/registro/inferencias.csv: cada inferencia que alguna vez publicó el tablero (de inferencias.json, vigentes
   e historial, y de inferencia_satelital.json), una sola vez, con la fecha en que se vio por primera vez.
   Nunca se borra nada: sirve para comparar después lo que se infirió con lo que pasó.
2) data/bitacora/satelites_AAAA-MM.json: por día, el resumen de todos los satélites (agua, suelo, calor, radar,
   lluvia estimada, calibración y validaciones). La entrada del día se reemplaza hasta que termina el día.
"""
import csv, json, os, hashlib, datetime

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(RAIZ, 'data', *p)
AR = datetime.timezone(datetime.timedelta(hours=-3))


def cargar(p):
    try:
        return json.load(open(p, encoding='utf-8'))
    except Exception:
        return None


def inferencias():
    ahora = datetime.datetime.now(AR).strftime('%Y-%m-%d %H:%M')
    filas = []
    I = cargar(D('inferencias.json')) or {}
    for origen in ('vigentes', 'historial'):
        for x in I.get(origen) or []:
            filas.append({'tipo': 'tablero', 'fecha_inferencia': x.get('fecha', ''), 'tema': x.get('tema', ''),
                          'titulo': x.get('titulo', ''), 'texto': x.get('texto', ''), 'confianza': x.get('confianza', ''),
                          'horizonte': x.get('horizonte', ''), 'ambito': x.get('ambito', ''), 'localidad': x.get('localidad', ''),
                          'base': ' | '.join(x.get('base') or []) if isinstance(x.get('base'), list) else str(x.get('base') or '')})
    S = cargar(D('inferencia_satelital.json')) or {}
    for h in S.get('hechos') or []:
        t = h if isinstance(h, str) else (h.get('texto') or json.dumps(h, ensure_ascii=False))
        filas.append({'tipo': 'satelital', 'fecha_inferencia': S.get('actualizado', ''), 'tema': (h.get('tema') if isinstance(h, dict) else '') or 'Satélites',
                      'titulo': '', 'texto': t, 'confianza': '', 'horizonte': '', 'ambito': '', 'localidad': (h.get('localidad') if isinstance(h, dict) else '') or '', 'base': ''})
    K = cargar(D('conocimiento.json')) or {}
    for x in (K.get('aprendizajes') or []) + (K.get('ajustes') or []):
        if isinstance(x, dict):
            filas.append({'tipo': 'aprendizaje', 'fecha_inferencia': x.get('fecha', ''), 'tema': x.get('tipo', ''), 'titulo': '',
                          'texto': x.get('dato') or x.get('texto') or json.dumps(x, ensure_ascii=False), 'confianza': '', 'horizonte': '',
                          'ambito': '', 'localidad': x.get('lugar', ''), 'base': x.get('fuente', '')})
    C = cargar(D('fuentes', 'calibracion_lluvia.json')) or {}
    if C.get('estado'):
        filas.append({'tipo': 'calibracion', 'fecha_inferencia': C.get('actualizado', ''), 'tema': 'Lluvia satelital',
                      'titulo': 'Calibración de la lluvia estimada', 'texto': C['estado'], 'confianza': '', 'horizonte': '',
                      'ambito': 'provincia', 'localidad': '', 'base': 'registro/satelite_lluvia.csv'})
    P = D('registro', 'inferencias.csv')
    cab = ['visto_por_primera_vez', 'clave', 'tipo', 'fecha_inferencia', 'tema', 'titulo', 'texto', 'confianza',
           'horizonte', 'ambito', 'localidad', 'base']
    viejas = list(csv.DictReader(open(P, encoding='utf-8'))) if os.path.exists(P) else []
    vistas = {r['clave'] for r in viejas}
    nuevas = 0
    for f in filas:
        k = hashlib.sha1((f['tipo'] + '|' + f['fecha_inferencia'] + '|' + f['texto']).encode('utf-8')).hexdigest()[:16]
        if k in vistas or not f['texto']:
            continue
        vistas.add(k); nuevas += 1
        viejas.append(dict(f, visto_por_primera_vez=ahora, clave=k))
    w = csv.DictWriter(open(P, 'w', encoding='utf-8', newline=''), fieldnames=cab); w.writeheader(); w.writerows(viejas)
    return nuevas, len(viejas)


def foto_satelites():
    hoy = datetime.datetime.now(AR)
    N = cargar(D('nasa_mapas.json')) or {}
    a, s, k, r, l = N.get('agua') or {}, N.get('suelo') or {}, N.get('calor') or {}, N.get('radar') or {}, N.get('lluvia_sat') or {}
    foto = {
        'actualizado': hoy.strftime('%Y-%m-%d %H:%M'),
        'agua_viirs': {'fecha': a.get('fecha'), 'km2_fuera_de_lo_normal': a.get('km2_inundados'), 'nubes_pct': a.get('sin_datos_pct'),
                       'localidades': {x: {kk: v.get(kk) for kk in ('km2_agua_fuera_de_lo_normal', 'nubes_pct', 'evacuados', 'motivos')}
                                       for x, v in (a.get('vigilar') or {}).items()}},
        'suelo_smap': {'fecha': s.get('fecha'), 'localidades': s.get('localidades')},
        'calor_viirs': {'fuente': k.get('fuente'), 'dia': k.get('dia'), 'noche': k.get('noche')},
        'radar_sentinel1': {x: {kk: v.get(kk) for kk in ('fecha', 'referencia', 'km2_agua_nueva', 'donde', 'rio')} for x, v in r.items()},
        'lluvia_satelital': {'dia': l.get('dia'), 'cmorph_mayores': (l.get('cmorph') or {}).get('mayores')},
        'calibracion_lluvia': cargar(D('fuentes', 'calibracion_lluvia.json')),
        'inferencias_satelitales': (cargar(D('inferencia_satelital.json')) or {}).get('hechos'),
        'validaciones_en_terreno': (cargar(D('validacion_campo.json')) or {}).get('mediciones'),
    }
    P = D('bitacora', 'satelites_%s.json' % hoy.strftime('%Y-%m'))
    B = cargar(P) or {'descripcion': 'Foto diaria de todos los satélites que sigue el Tablero Ciudadano. Una entrada por día; la del día en curso se actualiza hasta que termina.', 'dias': {}}
    B['dias'][hoy.strftime('%Y-%m-%d')] = foto
    json.dump(B, open(P, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return P


if __name__ == '__main__':
    n, t = inferencias()
    p = foto_satelites()
    print('Inferencias nuevas: %d (total archivado: %d). Foto satelital: %s' % (n, t, os.path.basename(p)))
