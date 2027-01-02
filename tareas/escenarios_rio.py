#!/usr/bin/env python3
"""Escenarios de la crecida por puerto, simulación sobre la imagen del radar y registro de aciertos.

Escenarios (para cada puerto del Paraná con proyección):
  base     : el motor que mejor acertó los últimos 15 días (estimacion_rios.json, puertos.parana).
  regla    : regla Yacyretá + río Paraguay (solo Corrientes).
  brasil   : agua de Itaipú e Iguazú, 8 días de demora (Corrientes; en Paso de la Patria, Itatí y Empedrado se
             traslada la diferencia calculada para Corrientes).
  oficial  : pronóstico del INA (solo Corrientes, con la fecha del informe).
Simulación: sobre el panel "Ahora" del radar Sentinel-1 de la localidad, el agua nueva (rojo) crece desde el agua
existente o se retira hacia el cauce según la altura proyectada (relación lineal entre el área de agua nueva y la
altura sobre la de la época seca). Es ilustrativa, no una imagen real; cuando llega una pasada nueva del satélite,
la imagen real la reemplaza y se compara el área simulada con la medida.
Registro: data/registro/escenarios_rio.csv (cada estimación) y verificación contra la altura medida
(acierto = dentro del margen) y contra el área del radar (data/registro/escenarios_satelite.csv).
Escribe data/escenarios_rio.json y assets/sim/*.jpg. Nunca falla con error.
"""
import csv, json, os, re, sys, datetime as dt

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def P(*a): return os.path.join(RAIZ, *a)
def leer(f, d=None):
    try: return json.load(open(P(f), encoding='utf-8'))
    except Exception: return d
LOC = {'Corrientes': 'Corrientes Capital'}
CERCA = ('Paso de la Patria', 'Itatí', 'Empedrado')
def slug(n): return re.sub(r'[^a-z]+', '_', n.lower().translate(str.maketrans('áéíóúñ', 'aeioun'))).strip('_')

def obs_rios():
    R = {}
    try:
        for r in csv.DictReader(open(P('data', 'registro', 'rios.csv'), encoding='utf-8')):
            try:
                k = (r['puerto'], r['fecha_hora'][:10]); v = float(r['altura_m'])
                R[k] = max(R.get(k, -99), v)
            except Exception: pass
    except Exception: pass
    return R

def elegir_base(S, O, f):
    """Criterio adaptado de Nivel de los Ríos NEA: una cuenta más complicada se usa solo si gana.
    Para cada puerto se prueba, en los mismos casos ya registrados, el cálculo con represas contra dos métodos simples
    ("igual que hoy" y "ritmo de los últimos 3 días"). Si un método simple erró menos (al menos 1 cm, con 10 casos o más),
    pasa a ser el escenario base, con un margen que cubre 8 de cada 10 de sus errores. El cálculo con represas sigue
    publicado y verificado como escenario aparte. No se ajustan márgenes para que den mejor."""
    try: filas = list(csv.DictReader(open(f, encoding='utf-8')))
    except Exception: return
    hoy = dt.date.today().isoformat()
    for pto, o in S.items():
        b = next((x for x in o['escenarios'] if x['id'] == 'base'), None)
        if not b or not b.get('pron'): continue
        rep = [r for r in filas if r['puerto'] == pto and r['escenario'] == 'represas']
        desde = min((r['emitido'] for r in rep), default='9999')
        casos = rep + [r for r in filas if r['puerto'] == pto and r['escenario'] == 'base' and r['emitido'] < desde]
        em, ep, et = [], [], []
        for r in casos:
            fo = r['fecha_objetivo']
            if fo >= hoy or (pto, fo) not in O: continue
            d0 = dt.date.fromisoformat(r['emitido']) - dt.timedelta(days=1); d3 = d0 - dt.timedelta(days=3)
            a0, a3 = O.get((pto, d0.isoformat())), O.get((pto, d3.isoformat()))
            if a0 is None or a3 is None: continue
            n = (dt.date.fromisoformat(fo) - d0).days; real = O[(pto, fo)]
            em.append(abs(float(r['h_estimada']) - real)); ep.append(a0 - real); et.append(a0 + (a0 - a3) / 3 * n - real)
        em, ep, et = em[-60:], ep[-60:], et[-60:]
        if len(em) < 10: continue
        mae = lambda L: sum(abs(x) for x in L) / len(L)
        cand = [('ritmo', mae(et), et), ('igual', mae(ep), ep)]
        mejor = min(cand, key=lambda c: c[1])
        if mejor[1] > mae(em) - 0.01: continue
        # nuevo base con el método simple, desde la última altura medida
        ult = max((k[1] for k in O if k[0] == pto), default=None)
        if not ult: continue
        d3 = (dt.date.fromisoformat(ult) - dt.timedelta(days=3)).isoformat()
        if (pto, d3) not in O: continue
        h0 = O[(pto, ult)]; r3 = (h0 - O[(pto, d3)]) / 3 if mejor[0] == 'ritmo' else 0.0
        err = sorted(abs(x) for x in mejor[2]); mg = round(max(0.1, err[int(0.8 * (len(err) - 1))]), 2)
        pron = [[fe, round(h0 + r3 * (dt.date.fromisoformat(fe) - dt.date.fromisoformat(ult)).days, 2)] for fe, _ in b['pron']]
        viejo = dict(b); viejo['id'] = 'represas'; viejo['nombre'] = 'Con lo que sueltan las represas'
        nom = 'ritmo de los últimos 3 días' if mejor[0] == 'ritmo' else 'igual que hoy'
        b.update({'motor': nom, 'pron': pron, 'margen': mg,
                  'resumen': 'Se usa el método simple "%s" porque, en los mismos %d casos, erró menos: %d cm contra %d cm del cálculo con las represas.' % (nom, len(em), round(mejor[1] * 100), round(mae(em) * 100)),
                  'detalle': 'Sigue la altura medida en %s con el ritmo de los últimos 3 días. El margen cubre 8 de cada 10 errores de este método en esos casos. El cálculo con las represas se sigue publicando y verificando: si vuelve a acertar más, vuelve a ser el principal.' % pto if mejor[0] == 'ritmo' else 'Supone que el río se mantiene en la última altura medida en %s. El margen cubre 8 de cada 10 errores de este método en esos casos.' % pto})
        b.pop('verificacion', None)
        ac = sum(1 for x in mejor[2] if abs(x) <= mg)
        b['_simple'] = {'n': len(mejor[2]), 'aciertos_pct': round(100 * ac / len(mejor[2])), 'error_medio_cm': round(mejor[1] * 100), 'sesgo_cm': round(100 * sum(mejor[2]) / len(mejor[2])), 'nota': 'prueba en los casos ya registrados'}
        viejo['_de_base'] = True
        o['escenarios'].insert(1, viejo)

def escenarios(E, ina):
    out = {}
    par = E.get('parana') or {}; br = par.get('brasil') or {}
    base_cor = None
    for p in (E.get('puertos') or {}).get('parana', []):
        pr = p.get('pronostico') or []
        if not pr: continue
        S = [{'id': 'base', 'nombre': 'Escenario base', 'motor': p.get('motor'), 'pron': [[q['fecha'], q['h']] for q in pr], 'margen': p.get('margen_m') or 0.2,
              'resumen': 'Con lo que %s ya soltó: el método que mejor acertó en los últimos 15 días.' % ('Yacyretá' if p.get('motor') == 'Yacyretá' else 'sueltan Itaipú y el Iguazú'),
              'detalle': 'Usa la descarga de %s con %d días de demora y corrige por la altura real de hoy. Es el más confiable para los próximos días porque se elige comparando con lo que realmente pasó.' % (p.get('motor'), p.get('demora_dias') or 0)}]
        if p['puerto'] == 'Corrientes':
            base_cor = max(q['h'] for q in pr)
            if par.get('pronostico'):
                S.append({'id': 'regla', 'nombre': 'Regla del Paraná', 'pron': [[q['fecha'], q['h']] for q in par['pronostico']], 'margen': par.get('margen_m') or 0.4,
                          'resumen': 'Yacyretá más el río Paraguay: pico de %s m el %s.' % (str(par['pico']['h']).replace('.', ','), '/'.join(reversed(par['pico']['fecha'].split('-')[1:]))) if par.get('pico') else 'Yacyretá más el río Paraguay.',
                          'detalle': par.get('regla', '')})
            if br.get('pronostico'):
                S.append({'id': 'brasil', 'nombre': 'Con el agua de Brasil', 'pron': [[q['fecha'], q['h']] for q in br['pronostico']], 'margen': br.get('margen_m') or 0.4, 'datos_hasta': br.get('datos_hasta'),
                          'resumen': 'Si llega lo que hoy sueltan Itaipú y el Iguazú: hasta %s m.' % str(max(q['h'] for q in br['pronostico'])).replace('.', ','),
                          'detalle': (br.get('regla') or '') + ' Datos de las represas hasta el %s.' % '/'.join(reversed(str(br.get('datos_hasta', '')).split('-')[1:]))})
            # el pronóstico del INA solo se muestra si su informe tiene 7 días o menos y el río todavía no lo superó;
            # siempre con la fecha del informe en el nombre
            fi = None
            try:
                import re as _re
                m = _re.search(r'informe del (\d{2})/(\d{2})(?:/(\d{4}))?', (ina or {}).get('texto', '') + ' ' + (ina or {}).get('fuente', ''))
                if m: fi = dt.date(int(m.group(3) or dt.date.today().year), int(m.group(2)), int(m.group(1)))
            except Exception:
                fi = None
            vieja = fi is not None and (dt.date.today() - fi).days > 7
            superado = bool(ina and ina.get('pron') and p.get('actual') is not None and float(p['actual']) > max(x[1] for x in ina['pron']))
            if ina and ina.get('pron') and not vieja and not superado:
                S.append({'id': 'oficial', 'nombre': 'Pronóstico oficial del INA' + (' (informe del %s)' % fi.strftime('%d/%m') if fi else ''), 'pron': ina['pron'], 'margen': 0, 'resumen': ina.get('breve', ''), 'detalle': ina.get('texto', '') + ' ' + ina.get('fuente', '')})
        out[p['puerto']] = {'actual': p.get('actual'), 'alerta': p.get('alerta'), 'evacuacion': p.get('evacuacion'), 'escenarios': S}
    # trasladar el escenario de Brasil a los puertos cercanos a la Capital
    cor = out.get('Corrientes')
    if cor and base_cor is not None:
        b = [s for s in cor['escenarios'] if s['id'] == 'brasil']
        if b:
            dif = max(h for _, h in b[0]['pron']) - base_cor
            for pto in CERCA:
                o = out.get(pto)
                if o and dif > 0:
                    bm = max(h for _, h in o['escenarios'][0]['pron'])
                    o['escenarios'].append({'id': 'brasil', 'nombre': 'Con el agua de Brasil', 'pron': [[f, round(bm + dif, 2)] for f, _ in b[0]['pron']], 'margen': b[0]['margen'], 'datos_hasta': b[0].get('datos_hasta'),
                                            'resumen': 'Si llega lo que hoy sueltan Itaipú y el Iguazú: hasta %s m (traslado de lo calculado para Corrientes).' % str(round(bm + dif, 2)).replace('.', ','),
                                            'detalle': 'Se suma a este puerto la diferencia que el agua de Brasil agrega en Corrientes (%s cm). Es una aproximación: este puerto responde parecido a la Capital.' % round(dif * 100)})
    for pto, o in out.items():
        peor = None
        for s in o['escenarios']:
            if s['id'] == 'oficial' or not s['pron']: continue
            m = max(s['pron'], key=lambda x: x[1]); v = m[1] + (s.get('margen') or 0)
            if peor is None or v > peor['h_con_margen']:
                peor = {'id': s['id'], 'nombre': s['nombre'], 'h': m[1], 'fecha': m[0], 'h_con_margen': round(v, 2)}
        o['peor'] = peor
    return out

def ina_pron():
    j = leer('data/ina_pico.json') or {}
    t = j.get('texto', '')
    m = re.findall(r'(\d+,\d+) m el (\d+)/(\d+)', t)
    pr = []
    for h, d, mth in m:
        pr.append(['2026-%02d-%02d' % (int(mth), int(d)), float(h.replace(',', '.'))])
    pr = sorted({f: h for f, h in pr}.items())
    return dict(j, pron=[list(x) for x in pr]) if pr else None

def simular(loc, rows, h_now, h_ref, km2_now, fecha_img):
    """Genera los cuadros de la simulación para una localidad. rows: [(fecha, h, escenario)]."""
    try:
        import numpy as np, cv2
        from PIL import Image, ImageDraw, ImageFont
    except Exception:
        return []
    f = P('assets', 'nasa_radar_%s.jpg' % slug(loc))
    if not os.path.exists(f) or not km2_now or h_now is None or h_ref is None or h_now - h_ref < 0.5:
        return []
    a = np.array(Image.open(f).convert('RGB')).astype(int)
    seg = a[28:, 430:850]; wh = (np.abs(seg - 255).sum(axis=2) < 12).mean(axis=1)
    bot = next((i for i in range(len(wh)) if wh[i] > 0.97), seg.shape[0])
    pan = a[28:28 + bot, 430:850].copy()
    rojo = (pan[:, :, 0] > 170) & (pan[:, :, 1] < 100) & (pan[:, :, 2] < 110)
    azul = (pan[:, :, 2] > 160) & (pan[:, :, 0] < 110)
    n0 = int(rojo.sum())
    if n0 < 50: return []
    agua = (rojo | azul).astype(np.uint8)
    d_agua = cv2.distanceTransform((1 - agua).astype(np.uint8), cv2.DIST_L2, 3)      # para crecer desde el agua
    d_rojo = cv2.distanceTransform((1 - rojo.astype(np.uint8)), cv2.DIST_L2, 3)
    d_cauce = cv2.distanceTransform((1 - azul.astype(np.uint8)), cv2.DIST_L2, 3)    # para retirarse hacia el cauce
    os.makedirs(P('assets', 'sim'), exist_ok=True)
    try: fu = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15); fs = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 12)
    except Exception: fu = fs = ImageFont.load_default()
    cuadros = []
    for i, (fecha, h, esc) in enumerate([(fecha_img, h_now, 'imagen real')] + rows):
        ratio = max(0.0, (h - h_ref) / (h_now - h_ref)); obj = int(n0 * ratio)
        if i == 0 or obj == n0:
            m = rojo
        elif obj > n0:
            cand = (~(rojo | azul)) & (d_agua > 0) & (d_agua <= 40)
            ys, xs = np.nonzero(cand); k = min(obj - n0, len(ys))
            m = rojo.copy()
            if k > 0:
                rng = np.random.default_rng(7); key = d_rojo[ys, xs] + 0.5 * d_agua[ys, xs] + rng.random(len(ys)) * 0.9
                o_ = np.argsort(key, kind='stable')[:k]; m[ys[o_], xs[o_]] = True
        else:
            ys, xs = np.nonzero(rojo); k = n0 - obj
            o_ = np.argsort(-d_cauce[ys, xs], kind='stable')[:k]
            m = rojo.copy(); m[ys[o_], xs[o_]] = False
        img = np.full(pan.shape, (245, 245, 240), np.uint8); img[azul] = (40, 110, 220); img[m] = (230, 30, 40)
        im = Image.fromarray(img); W, H = im.size
        cv = Image.new('RGB', (W, H + 46), (11, 37, 48)); cv.paste(im, (0, 46)); d = ImageDraw.Draw(cv)
        km2 = round(km2_now * m.sum() / n0, 1)
        cx, cy = W // 2, 46 + H // 2; d.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=(255, 255, 255), outline=(0, 0, 0), width=2); nm = 'Capital' if loc == 'Corrientes Capital' else loc
        d.text((cx + 8, cy - 9), nm, fill=(20, 20, 20), font=fu, stroke_width=3, stroke_fill=(255, 255, 255))
        d.text((8, 4), ('%s · %s' % ('/'.join(reversed(fecha.split('-')[1:])), 'IMAGEN REAL DEL RADAR' if i == 0 else 'SIMULACIÓN')), fill=(255, 210, 122), font=fu)
        d.text((8, 25), ('Río %s m · agua nueva ≈ %s km²%s' % (str(round(h, 2)).replace('.', ','), str(km2).replace('.', ','), '' if i == 0 else ' · ' + esc)), fill=(220, 238, 245), font=fs)
        nom = 'sim/%s_%d.jpg' % (slug(loc), i); cv.save(P('assets', nom), quality=80)
        cuadros.append({'fecha': fecha, 'h': round(h, 2), 'km2': km2, 'real': i == 0, 'img': '/assets/' + nom, 'escenario': esc})
    return cuadros

def main():
    E = leer('data/estimacion_rios.json') or {}; N = leer('data/nasa_mapas.json') or {}
    hoy = dt.date.today().isoformat(); O = obs_rios()
    S = escenarios(E, ina_pron())
    elegir_base(S, O, P('data', 'registro', 'escenarios_rio.csv'))
    # registro de estimaciones (una por día, puerto, escenario y fecha objetivo)
    f = P('data', 'registro', 'escenarios_rio.csv'); nuevo = not os.path.exists(f)
    ya = set()
    if not nuevo:
        for r in csv.DictReader(open(f, encoding='utf-8')): ya.add((r['emitido'], r['puerto'], r['escenario'], r['fecha_objetivo']))
    with open(f, 'a', newline='', encoding='utf-8') as fh:
        w = csv.writer(fh)
        if nuevo: w.writerow(['emitido', 'puerto', 'escenario', 'fecha_objetivo', 'h_estimada', 'margen_m'])
        for pto, o in S.items():
            for s in o['escenarios']:
                for fe, h in s['pron']:
                    if fe > hoy and (hoy, pto, s['id'], fe) not in ya:
                        w.writerow([hoy, pto, s['id'], fe, h, s.get('margen') or 0])
    # verificación contra la altura medida
    ver = {}
    for r in csv.DictReader(open(f, encoding='utf-8')):
        o = O.get((r['puerto'], r['fecha_objetivo']))
        if o is None or r['fecha_objetivo'] >= hoy: continue
        e = float(r['h_estimada']) - o; mg = max(float(r['margen_m'] or 0), 0.1)
        k = (r['puerto'], r['escenario']); v = ver.setdefault(k, {'n': 0, 'aciertos': 0, 'err': 0.0, 'sesgo': 0.0})
        v['n'] += 1; v['aciertos'] += 1 if abs(e) <= mg else 0; v['err'] += abs(e); v['sesgo'] += e
    for pto, o in S.items():
        for s in o['escenarios']:
            if '_simple' in s: s['verificacion'] = s.pop('_simple'); continue
            if s.pop('_de_base', False):
                vb, vr = ver.get((pto, 'base')) or {'n': 0, 'aciertos': 0, 'err': 0.0, 'sesgo': 0.0}, ver.get((pto, 'represas')) or {'n': 0, 'aciertos': 0, 'err': 0.0, 'sesgo': 0.0}
                v = {k: vb[k] + vr[k] for k in vb}
            else:
                v = ver.get((pto, s['id']))
            if v and v['n']:
                s['verificacion'] = {'n': v['n'], 'aciertos_pct': round(100 * v['aciertos'] / v['n']), 'error_medio_cm': round(100 * v['err'] / v['n']), 'sesgo_cm': round(100 * v['sesgo'] / v['n'])}
    # simulación sobre el radar
    radar = N.get('radar') or {}
    sat_f = P('data', 'registro', 'escenarios_satelite.csv'); sim_prev = leer('data/escenarios_rio.json', {}) or {}
    for pto, o in S.items():
        loc = LOC.get(pto, pto); R = radar.get(loc)
        if not R or not o.get('peor'): continue
        h_ref = O.get((pto, R.get('referencia', '')))
        if h_ref is None:
            cands = [v for (p, d), v in O.items() if p == pto and d.startswith('2025-09')]
            h_ref = min(cands) if cands else None
        if h_ref is None and o.get('alerta'):
            h_ref = o['alerta'] - 1.0   # sin dato de la época seca: el agua nueva empieza a aparecer cerca de la alerta
        esc = [s for s in o['escenarios'] if s['id'] == o['peor']['id']][0]
        h_img = (R.get('rio') or {}).get('altura_hoy') or o.get('actual')
        rows = [(fe, h, esc['nombre'][0].lower() + esc['nombre'][1:]) for fe, h in esc['pron'] if fe > R.get('fecha', '')]
        if esc['id'] != 'base' and rows:
            b0 = o['escenarios'][0]
            rows = [(fe, h, 'escenario base') for fe, h in b0['pron'] if R.get('fecha', '') < fe < rows[0][0]] + rows
        o['simulacion'] = {'escenario': esc['nombre'], 'cuadros': simular(loc, rows, h_img, h_ref, R.get('km2_agua_nueva'), R.get('fecha', hoy)), 'h_referencia': h_ref,
                           'nota': 'Simulación ilustrativa: el rojo crece desde el agua existente o se retira hacia el cauce en proporción a la altura proyectada. No es una imagen real. Cuando llega una pasada nueva del radar, la imagen real la reemplaza.'}
        # comparación con una pasada nueva del radar: área simulada para esa fecha contra la medida
        prev = ((sim_prev.get('puertos') or {}).get(pto) or {}).get('simulacion') or {}
        for c in prev.get('cuadros', []):
            if not c.get('real') and c['fecha'] == R.get('fecha') and R.get('km2_agua_nueva') is not None:
                nv = not os.path.exists(sat_f)
                with open(sat_f, 'a', newline='', encoding='utf-8') as fh:
                    w = csv.writer(fh)
                    if nv: w.writerow(['fecha', 'localidad', 'km2_simulado', 'km2_medido', 'error_pct'])
                    err = round(100 * (c['km2'] - R['km2_agua_nueva']) / max(R['km2_agua_nueva'], 0.1))
                    w.writerow([R['fecha'], loc, c['km2'], R['km2_agua_nueva'], err])
    vs = []
    try: vs = list(csv.DictReader(open(sat_f, encoding='utf-8')))
    except Exception: pass
    # en la página solo se muestran fechas futuras (lo pasado ya quedó registrado en el CSV de aciertos)
    hoy_s = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).date().isoformat()
    for o in S.values():
        for e in o.get('escenarios', []):
            fut = [x for x in e.get('pron', []) if x[0] > hoy_s]
            if fut or e.get('pron'): e['pron'] = fut
    json.dump({'actualizado': dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).strftime('%d/%m/%Y, %H:%M h'), 'puertos': S,
               'verificacion_satelite': {'n': len(vs), 'error_medio_pct': round(sum(abs(float(x['error_pct'])) for x in vs) / len(vs)) if vs else None},
               'nota': 'Estimaciones propias del tablero, no oficiales. Acierto: la altura medida quedó dentro del margen del escenario.'},
              open(P('data', 'escenarios_rio.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('escenarios', len(S), 'sim', sum(1 for o in S.values() if (o.get('simulacion') or {}).get('cuadros')))

if __name__ == '__main__':
    try: main()
    except Exception as e: print('escenarios_rio: error', e, file=sys.stderr)
