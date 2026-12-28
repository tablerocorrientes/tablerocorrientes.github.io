"""Voz de las novedades: arma un guion corto (alertas, clima, ríos y lluvia esperada) con los datos del tablero
y lo graba con una voz sintética en español rioplatense (Piper, voz es_AR daniela).
Salida: data/voz.json (texto por sección, inicio y duración) y assets/voz/novedades.mp3.
Solo vuelve a grabar si el guion cambió."""
import json, os, re, subprocess, sys, tempfile, wave, datetime, urllib.request
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AR = datetime.timezone(datetime.timedelta(hours=-3))
VOZ = 'es_AR-daniela-high'
DIR_VOZ = os.environ.get('PIPER_VOZ_DIR', os.path.join(os.path.expanduser('~'), '.piper'))
URL = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_AR/daniela/high/'
DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
TIT = {'alertas': 'Alertas', 'clima': 'Clima', 'rios': 'Ríos', 'evacuados': 'Evacuados', 'lluvia': 'Lluvia esperada'}
NIV = {'rojo': 'roja', 'naranja': 'naranja', 'amarillo': 'amarilla'}


def J(n):
    try:
        return json.load(open(os.path.join(RAIZ, 'data', n), encoding='utf-8'))
    except Exception:
        return {}


def metros(h):
    m = int(h); c = int(round((h - m) * 100))
    if c == 100: m, c = m + 1, 0
    return '%d metros' % m + (' con %d centímetros' % c if c else '')


def hora(iso):
    try:
        d = datetime.datetime.fromisoformat(iso)
        h = d.hour + (1 if d.minute >= 55 else 0)
        return 'las %d horas' % (h % 24) if h % 24 != 1 else 'la 1 de la madrugada'
    except Exception:
        return None


def zonas(z, n=4):
    L = [x.strip() for x in (z or '').split(' - ') if x.strip()]
    PRI = ['Capital', 'Itatí', 'San Cosme', 'Goya', 'Esquina', 'Empedrado', 'Bella Vista', 'Ituzaingó', 'Lavalle']
    L = [x for x in PRI if x in L] + [x for x in L if x not in PRI]
    if len(L) <= n: return ', '.join(L[:-1]) + (' y ' if len(L) > 1 else '') + L[-1] if L else ''
    return '%d departamentos, entre ellos %s y %s' % (len(L), ', '.join(L[:n - 1]), L[n - 1])


def guion():
    ahora = datetime.datetime.now(AR)
    S = []
    S.append(('intro', 'Tablero Ciudadano de Corrientes. Novedades del %s %d de %s.' % (DIAS[ahora.weekday()], ahora.day, MESES[ahora.month - 1])))
    # alertas vigentes del SMN
    P = J('pron.json'); A = []
    # el canal oficial CAP del SMN manda: si en las últimas 3 h dice que no hay alertas, no se lee ninguna
    C = J('fuentes/smn_alertas_local.json'); cap_vacio = False
    try:
        cap_vacio = (not C.get('alertas')) and (ahora - datetime.datetime.fromisoformat(C.get('consultado_iso'))).total_seconds() < 3 * 3600
    except Exception:
        pass
    for a in ([] if cap_vacio else (P.get('smn') or [])):
        try:
            if datetime.datetime.fromisoformat(a.get('hasta_iso')) < ahora: continue
        except Exception:
            continue
        if a.get('nivel') not in NIV: continue
        t = 'Rige alerta %s por %s' % (NIV[a['nivel']], a.get('fenomeno') or 'tormentas')
        h = hora(a.get('hasta_iso'))
        if h: t += ' hasta %s' % h
        t += ', para %s.' % zonas(a.get('zonas'))
        r = a.get('rango_mm')
        if r: t += ' Se esperan entre %d y %d milímetros.' % (r[0], r[1])
        A.append(t)
    S.append(('alertas', ' '.join(A[:3]) if A else 'En este momento no hay alertas vigentes del Servicio Meteorológico Nacional para Corrientes.'))
    # clima en la Capital
    T = (J('temp_actual.json').get('ciudades') or {}).get('Corrientes Capital') or {}
    E = ((P.get('extendido') or {}).get('ciudades') or {}).get('Corrientes Capital') or {}
    if T.get('temp') is not None:
        t = 'En la Capital hay %d grados' % round(T['temp'])
        if T.get('st') is not None and abs(T['st'] - T['temp']) >= 2: t += ', con sensación térmica de %d' % round(T['st'])
        t += '.'
        if T.get('cielo'): t += ' Cielo %s.' % T['cielo'].lower()
        hoy = E.get('hoy') or {}
        mx = hoy.get('tmax') or T.get('max_med')
        if mx: t += ' La máxima de hoy ronda los %d grados.' % round(mx)
        S.append(('clima', t))
    # ríos
    PU = J('puertos.json'); R = []; sobre = []
    for p in PU.get('puertos') or []:
        if p.get('puerto') not in ('Itatí', 'Paso de la Patria', 'Corrientes', 'Goya', 'Esquina') or p.get('altura') is None: continue
        t = '%s, %s' % ('Corrientes Capital' if p['puerto'] == 'Corrientes' else p['puerto'], metros(p['altura']))
        ev = p.get('evacuacion')
        if ev and p['altura'] > ev: sobre.append(1)
        v = p.get('variacion')
        if v is not None: t += ', en ascenso' if v > 0.01 else (', en descenso' if v < -0.01 else ', estable')
        R.append(t)
    U = []
    for p in PU.get('puertos_uruguay') or []:
        if p.get('altura') is None or not p.get('evacuacion') or p['altura'] <= p['evacuacion']: continue
        U.append('%s, %s' % (p.get('puerto'), metros(p['altura'])))
    if R:
        t = 'Río Paraná: ' + '. '.join(R) + '.'
        if sobre: t += ' Todos por encima de la cota de evacuación.' if len(sobre) == len(R) else ' %d de estos puertos están por encima de la cota de evacuación.' % len(sobre)
        if U: t += ' Río Uruguay sobre la evacuación: ' + '. '.join(U[:3]) + '.'
        DM = (J('dmh_paraguay.json').get('estaciones') or {}).get('Asunción') or {}
        if DM.get('nivel') and DM.get('record'):
            t += ' Río Paraguay: Asunción marca un récord histórico de %s%s.' % (metros(DM['nivel']), ', en ascenso' if (DM.get('variacion') or 0) > 0.01 else '')
        EB = J('eby.json'); inf = None
        for x in PU.get('partes_oficiales') or []:
            try: dx = (datetime.date.today() - datetime.datetime.strptime(x['fecha'], '%d/%m/%Y').date()).days
            except Exception: continue
            if 'Yacyret' in (x.get('organismo') or '') and 'm³/s' in (x.get('resumen') or '') and 0 <= dx <= 3: inf = x; break
        if inf:
            t += ' ' + inf['resumen'].split('. ')[0].rstrip('.').replace('La EBY', 'La Entidad Binacional Yacyretá').replace('m³/s', 'metros cúbicos por segundo').replace('el %s' % inf['fecha'][:5], 'el %d de %s' % (int(inf['fecha'][:2]), MESES[int(inf['fecha'][3:5]) - 1])) + '.'
        elif (EB.get('dias_sin_parte') or 0) >= 2 and EB.get('ultimo_parte'):
            f0 = datetime.date.fromisoformat(EB['ultimo_parte'])
            t += ' La Entidad Binacional Yacyretá no publica su parte diario desde el %d de %s.' % (f0.day, MESES[f0.month - 1])
        try:   # proyección propia del tablero a 5 días para Corrientes
            PR = (J('estimacion_rios.json').get('parana') or {}).get('pronostico') or []
            if len(PR) >= 2:
                d5 = PR[min(4, len(PR) - 1)]; f5 = datetime.date.fromisoformat(d5['fecha'])
                t += ' La proyección propia del tablero, que no es oficial, prevé para Corrientes %s mañana y %s el %d de %s.' % (
                    metros(PR[0]['h']), metros(d5['h']), f5.day, MESES[f5.month - 1])
        except Exception:
            pass
        S.append(('rios', t))
    # evacuados: último parte oficial
    EV = J('evac.json'); tot = EV.get('total') or {}
    L2 = sorted([x for x in EV.get('situacion') or [] if x.get('personas')], key=lambda x: -x['personas'])
    if tot.get('valor') or L2:
        t = 'Evacuados: según el último parte de Defensa Civil'
        if tot.get('fecha'):
            try:
                d0 = datetime.datetime.strptime(tot['fecha'], '%d/%m/%Y'); t += ', del %d de %s' % (d0.day, MESES[d0.month - 1])
            except Exception: pass
        m = re.search(r'en al menos (\d+) localidades', tot.get('texto') or '')
        if tot.get('valor'): t += ', hay %s personas fuera de sus casas' % format(tot['valor'], ',').replace(',', '.') + (' en al menos %s localidades' % m.group(1) if m else '')
        t += '.'
        dc = tot.get('declaracion') or {}
        try: nueva = datetime.datetime.strptime(dc['fecha'], '%d/%m/%Y') > datetime.datetime.strptime(tot['fecha'], '%d/%m/%Y')
        except Exception: nueva = False
        if nueva: t += ' El %d de %s, %s habló de unas %s personas; es una declaración, no un parte de Defensa Civil.' % (int(dc['fecha'][:2]), MESES[int(dc['fecha'][3:5]) - 1], dc.get('quien', 'el gobernador'), format(dc['valor'], ',').replace(',', '.'))
        if L2: t += ' Las localidades más afectadas son ' + '. '.join('%s, %s%s' % (x['n'], format(x['personas'], ',').replace(',', '.'), ' personas' if k == 0 else '') for k, x in enumerate(L2[:4])) + '.'
        S.append(('evacuados', t))
    # lluvia esperada en la Capital
    D = E.get('dias') or []; L = []
    for k, d in enumerate(D[:3]):
        try: f = datetime.date.fromisoformat(d['fecha'])
        except Exception: continue
        if (d.get('prob') or 0) < 40 and (d.get('mm') or 0) < 2: continue
        nom = 'Mañana %s' % DIAS[f.weekday()] if k == 0 else 'El %s %d' % (DIAS[f.weekday()], f.day)
        t = '%s, %s, probabilidad %d por ciento' % (nom, (d.get('resumen') or 'lluvias').lower(), d.get('prob') or 0)
        if (d.get('mm') or 0) >= 1: t += ', unos %d milímetros' % round(d['mm'])
        L.append(t)
    S.append(('lluvia', ('Lluvia esperada en la Capital: ' + '. '.join(L) + '.') if L else 'No se espera lluvia importante en la Capital en los próximos días, según los modelos.'))
    S.append(('cierre', 'Seguí el Tablero Ciudadano y activá las alertas gratuitas en tu celular. Ante una emergencia, llamá al 103.'))
    return S


def asegurar_voz():
    os.makedirs(DIR_VOZ, exist_ok=True)
    for e in ('onnx', 'onnx.json'):
        f = os.path.join(DIR_VOZ, '%s.%s' % (VOZ, e))
        if not os.path.exists(f) or os.path.getsize(f) < 1000:
            urllib.request.urlretrieve(URL + '%s.%s' % (VOZ, e), f)
    return os.path.join(DIR_VOZ, VOZ + '.onnx')


def main():
    S = guion()
    ruta = os.path.join(RAIZ, 'data', 'voz.json')
    try: prev = json.load(open(ruta, encoding='utf-8'))
    except Exception: prev = {}
    clave = [t for _, t in S]
    mp3 = os.path.join(RAIZ, 'assets', 'voz', 'novedades.mp3')
    if prev.get('clave') == clave and os.path.exists(mp3):
        print('Voz: sin cambios'); return
    # para no engordar el repositorio: se regraba a lo sumo cada hora, salvo que cambien las alertas
    try:
        edad = (datetime.datetime.now(AR) - datetime.datetime.strptime(prev.get('actualizado', ''), '%d/%m/%Y, %H:%M h').replace(tzinfo=AR)).total_seconds()
        al_prev = [x['texto'] for x in prev.get('secciones', []) if x['id'] == 'alertas']
        al_hoy = [t for i, t in S if i == 'alertas']
        if os.path.exists(mp3) and edad < 3300 and al_prev == al_hoy:
            print('Voz: cambios menores, se regraba en la próxima hora'); return
    except Exception:
        pass
    modelo = asegurar_voz()
    tmp = tempfile.mkdtemp(); partes = []; secs = []; t0 = 0.0
    for i, (sid, txt) in enumerate(S):
        w = os.path.join(tmp, '%02d.wav' % i)
        subprocess.run([sys.executable, '-m', 'piper', '-m', modelo, '-f', w], input=re.sub(r'(\d)\.(\d{3})', r'\1\2', txt).encode('utf-8'), check=True, capture_output=True)
        with wave.open(w) as f: dur = f.getnframes() / f.getframerate()
        dur += 0.6  # pausa entre secciones
        secs.append({'id': sid, 'titulo': TIT.get(sid, ''), 'texto': txt, 'ini': round(t0, 2), 'dur': round(dur, 2)}); t0 += dur; partes.append(w)
    lista = os.path.join(tmp, 'l.txt')
    open(lista, 'w').write(''.join("file '%s'\nfile '%s'\n" % (p, os.path.join(tmp, 'sil.wav')) for p in partes))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono', '-t', '0.6', os.path.join(tmp, 'sil.wav')], check=True)
    os.makedirs(os.path.dirname(mp3), exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lista, '-ar', '44100', '-ac', '1', '-b:a', '32k', mp3], check=True)
    json.dump({'actualizado': datetime.datetime.now(AR).strftime('%d/%m/%Y, %H:%M h'), 'voz': 'Piper, voz es_AR daniela (sintética)',
               'audio': '/assets/voz/novedades.mp3', 'total': round(t0, 2), 'secciones': secs, 'clave': clave},
              open(ruta, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Voz: %d secciones, %.0f s' % (len(secs), t0))


if __name__ == '__main__':
    main()
