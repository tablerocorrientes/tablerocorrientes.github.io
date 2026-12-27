"""Verificación especial de datos del Tablero (ríos, lluvia caída y pronóstico/alertas).
Detecta valores raros o viejos y los deja en data/verificacion.json para que la tarea D los confirme con otra fuente
(Prefectura, INA, CARU, SNIH, SMN o prensa que cite el parte oficial). No corrige nada: solo señala.
Uso: python3 tareas/verificar_datos.py   (imprime un resumen; termina siempre con código 0)"""
import json, os, re
from datetime import datetime, timedelta, timezone
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = timezone(timedelta(hours=-3)); AHORA = datetime.now(ART)
def leer(r):
    try:
        return json.load(open(os.path.join(RAIZ, r), encoding='utf-8'))
    except Exception:
        return {}
def fecha(s):
    m = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4})(?:,?\s*(\d{1,2}):(\d{2}))?', str(s or ''))
    return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), int(m.group(4) or 12), int(m.group(5) or 0), tzinfo=ART) if m else None
items = []
def marcar(tipo, dato, detalle, fuentes):
    items.append({'tipo': tipo, 'dato': dato, 'detalle': detalle, 'verificar_con': fuentes, 'estado': 'pendiente'})
# 1. ríos
P, H = leer('data/puertos.json'), leer('data/hist.json')
ALTO_URU = {'Garruchos', 'Santo Tomé', 'Alvear'}
ser = {s['puerto']: s for s in H.get('series') or []}
for rio, lista in (('Paraná', P.get('puertos') or []), ('Uruguay', P.get('puertos_uruguay') or [])):
    for p in lista:
        n, h = p.get('puerto'), p.get('altura')
        if h is None:
            continue
        t = fecha(p.get('registro'))
        if not t or (AHORA - t).total_seconds() > 36 * 3600:
            marcar('rio', '%s en %s' % (rio, n), 'Sin lectura de Prefectura en las últimas 36 horas (última: %s).' % p.get('registro'), 'Prefectura Naval (contenidosweb.prefecturanaval.gob.ar), INA, CARU, prensa que cite el parte')
            continue
        ev = p.get('evacuacion') or 0
        if h < 0 or (ev and h > ev + 6):
            marcar('rio', '%s en %s' % (rio, n), 'Altura fuera de rango: %s m (evacuación %s m).' % (h, ev), 'Prefectura Naval, INA, prensa')
        lim = 0.7 if rio == 'Paraná' else (4.0 if n in ALTO_URU else 2.5)
        L = [(x[0], x[1]) for x in (ser.get(n) or {}).get('lecturas') or [] if (x[2] if len(x) > 2 else 'verificado') != 'no_verificada']
        dias = {}
        for ts, v in L:
            dias[str(ts)[:10]] = v
        k = sorted(dias)
        for a, b in zip(k[-4:-1], k[-3:]):
            try:
                gap = (datetime.fromisoformat(b) - datetime.fromisoformat(a)).days or 1
            except Exception:
                gap = 1
            if abs(dias[b] - dias[a]) / gap > lim:
                marcar('rio', '%s en %s' % (rio, n), 'Cambio inusual: %s m el %s y %s m el %s (más de %s m por día).' % (dias[a], a, dias[b], b, lim), 'Prefectura Naval, INA, CARU (río Uruguay), prensa que cite el parte')
# 2. lluvia caída
Ll = leer('data/lluvia.json'); ta = fecha(Ll.get('actualizado'))
if not ta or (AHORA - ta).total_seconds() > 3 * 3600:
    marcar('lluvia', 'Lluvia caída (SNIH)', 'Sin actualización en las últimas 3 horas (última: %s).' % Ll.get('actualizado'), 'SNIH (plan A), INTA SIGA (plan B), SMN SYNOP (plan C), prensa')
for e in Ll.get('estaciones') or []:
    for i, v in enumerate(e.get('valores') or []):
        if isinstance(v, (int, float)) and v > 80:
            marcar('lluvia', '%s (%s)' % (e.get('localidad'), e.get('estacion')), 'Valor horario inusual: %s mm en la columna %s.' % (v, (Ll.get('columnas') or [''] * (i + 1))[i]), 'SNIH, SMN, prensa local, estaciones vecinas')
# 3. pronóstico y alertas
Pr = leer('data/pron.json'); tp = fecha(Pr.get('actualizado'))
if not tp or (AHORA - tp).total_seconds() > 6 * 3600:
    marcar('pronostico', 'Pronóstico (data/pron.json)', 'Sin actualización en 6 horas (última: %s).' % Pr.get('actualizado'), 'SMN, Open-Meteo')
hoy = AHORA.strftime('%Y-%m-%d')
cap = ((Pr.get('extendido') or {}).get('ciudades') or {}).get('Corrientes Capital') or {}
if (cap.get('hoy') or {}).get('fecha') not in (hoy, None):
    marcar('pronostico', 'Pronóstico de hoy, Capital', 'El pronóstico de "hoy" corresponde a otra fecha: %s.' % (cap.get('hoy') or {}).get('fecha'), 'SMN, Open-Meteo')
# pronóstico frente a la alerta oficial: si el SMN anuncia alerta y los modelos casi no prevén lluvia ese día, verificar
for a in (leer('data/fuentes/smn_alertas_local.json').get('alertas') or []):
    dia = str(a.get('desde_iso') or '')[:10]
    if not dia:
        continue
    for ciu in ('Corrientes Capital', 'Goya', 'Mercedes', 'Paso de los Libres'):
        dd = [x for x in (((Pr.get('extendido') or {}).get('ciudades') or {}).get(ciu) or {}).get('dias') or [] if x.get('fecha') == dia]
        dep_ok = any(z in (a.get('departamentos') or []) for z in (('Capital',) if ciu == 'Corrientes Capital' else (ciu,)))
        if dd and dep_ok and (dd[0].get('mm') or 0) < 5 and (dd[0].get('prob') or 0) < 50:
            marcar('pronostico', 'Pronóstico de %s, %s' % (ciu, dia), 'El SMN anuncia alerta %s por %s, pero el pronóstico por modelos da %s mm y %s %% de probabilidad.' % (a.get('nivel'), a.get('fenomeno'), dd[0].get('mm'), dd[0].get('prob')), 'SMN (pronóstico por localidad), Open-Meteo, prensa con el parte del SMN')
Sl = leer('data/fuentes/smn_alertas_local.json'); ts = fecha(Sl.get('consultado'))
if not ts or (AHORA - ts).total_seconds() > 6 * 3600:
    marcar('alertas', 'Alertas del SMN', 'La lectura del canal oficial de alertas tiene más de 6 horas (última: %s).' % Sl.get('consultado'), 'SMN (smn.gob.ar/alertas), COE de Corrientes, prensa')
# 4. prensa, evacuados y Yacyretá: que no queden detenidos sin que nadie lo note
tq = fecha(P.get('prensa_actualizada'))
if not tq or (AHORA - tq).total_seconds() > 18 * 3600:
    marcar('prensa', 'Prensa', 'Sin notas nuevas desde el %s: revisar tareas/prensa_auto.py.' % P.get('prensa_actualizada'), 'Google Noticias y medios locales; si el programa falla, repararlo')
Ev = (leer('data/evac.json').get('total') or {}); te = fecha(Ev.get('fecha'))
if not te or (AHORA - te).total_seconds() > 48 * 3600:
    marcar('evacuados', 'Total provincial de evacuados', 'El último total es del %s: buscar un parte más nuevo, con detalle por localidad.' % Ev.get('fecha'), 'Defensa Civil de Corrientes (Lovinson), municipios, prensa que cite el parte')
ty = max([t for t in (fecha(x.get('fecha')) for x in P.get('partes_oficiales') or [] if 'Yacyret' in (x.get('organismo') or '') and 'm³/s' in (x.get('resumen') or '')) if t], default=None)
if not ty or (AHORA - ty).total_seconds() > 72 * 3600:
    marcar('yacyreta', 'Informe de Yacyretá', 'Sin un informe con caudales en los últimos 3 días.', 'EBY (eby.gov.py), prensa que cite el informe hidrológico')
json.dump({'generado': AHORA.strftime('%d/%m/%Y, %H:%M h'), 'items': items}, open(os.path.join(RAIZ, 'data', 'verificacion.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('Verificación: %d dato(s) para confirmar' % len(items))
for x in items:
    print('- [%s] %s: %s Verificar con: %s' % (x['tipo'], x['dato'], x['detalle'], x['verificar_con']))
