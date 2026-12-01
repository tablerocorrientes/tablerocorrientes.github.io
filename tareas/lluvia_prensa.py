#!/usr/bin/env python3
"""Lluvia y anegamientos según la prensa, como respaldo de las estaciones (solo con alerta o lluvia).

Cuando hay alerta o lluvia (modo intensivo), cada 15 minutos busca en Google Noticias (canal RSS público) los
títulos de las últimas 12 horas que informan milímetros caídos o calles anegadas en una localidad de Corrientes.
- Milímetros: los agrega a data/observacion_lluvia.json como lluvia observada "según prensa", con medio, título y
  enlace, para la localidad cuya estación no informa o informa menos de lo publicado.
- Anegamientos: los agrega a data/anegamientos_lluvia.json con "auto": true y "verificacion": "según prensa, sin
  verificar", para que la tarea A los confirme.
Usa solo el título y el medio (no copia texto de las notas). No repite lo ya cargado. Nunca falla con error.
"""
import email.utils, json, os, re, subprocess, sys, time, unicodedata, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ART = timezone(timedelta(hours=-3))
AHORA = datetime.now(ART)
CONSULTAS = ['milímetros lluvia Corrientes', 'cayeron milímetros Corrientes', 'calles anegadas Corrientes',
             'temporal anegamientos Corrientes', 'lluvia intensa Corrientes calles']
MM = re.compile(r'(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:mm\b|mil[ií]metros)', re.I)
MIN = re.compile(r'(\d{1,3})\s*minutos|(\d{1,2}|una|dos|tres|cuatro|seis)\s*horas?', re.I)
NUM = {'una': 1, 'dos': 2, 'tres': 3, 'cuatro': 4, 'seis': 6}
ANEG = re.compile(r'anegad|inundad|bajo el agua|bajo agua|calles con agua|agua en las calles|calles intransitables|desbord', re.I)
FUERA = re.compile(r'chaco|resistencia|santa fe|entre rios|misiones|posadas|formosa|paraguay|brasil|rio grande', re.I)


def leer(p, d=None):
    try:
        return json.load(open(p, encoding='utf-8'))
    except Exception:
        return d if d is not None else {}


def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9 ]', ' ', s)


def rss(q):
    u = 'https://news.google.com/rss/search?q=' + urllib.parse.quote(q + ' when:1d') + '&hl=es-419&gl=AR&ceid=AR:es-419'
    return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30).read()


def main():
    try:
        if subprocess.run([sys.executable, 'tareas/vigilancia_condicion.py'], capture_output=True, timeout=60).returncode != 0:
            print('Prensa lluvia: sin alerta ni lluvia, no corresponde'); return
    except Exception:
        return
    est = leer('data/registro/lluvia_prensa.json')
    if est.get('ultimo') and AHORA - datetime.fromisoformat(est['ultimo']) < timedelta(minutes=14):
        return
    lug = leer('data/lugares.json')
    locs = sorted(lug.get('localidades') or [], key=len, reverse=True)
    lluvia = leer('data/lluvia.json')
    medido = {}
    for e in lluvia.get('estaciones') or []:
        if e.get('total') is not None:
            medido[e['localidad']] = max(medido.get(e['localidad'], 0), float(e['total']))
    obs = leer('data/observacion_lluvia.json', {'observaciones': []})
    aneg = leer('data/anegamientos_lluvia.json', {'registros': []})
    vistos = set(est.get('vistos') or [])
    n_ll = n_an = 0
    for q in CONSULTAS:
        try:
            r = ET.fromstring(rss(q))
        except Exception as e:
            print('Prensa lluvia: consulta "%s" sin respuesta (%s)' % (q, e)); continue
        for it in r.iter('item'):
            titulo = (it.findtext('title') or '').strip(); medio = (it.findtext('source') or '').strip()
            if medio and titulo.endswith(' - ' + medio):
                titulo = titulo[:-len(' - ' + medio)].strip()
            enlace = (it.findtext('link') or '').strip()
            try:
                f = email.utils.parsedate_to_datetime(it.findtext('pubDate')).astimezone(ART)
            except Exception:
                continue
            if AHORA - f > timedelta(hours=12):
                continue
            t = norm(titulo); clave = t[:80]
            if clave in vistos:
                continue
            vistos.add(clave)
            if FUERA.search(t) and 'corrientes' not in t:
                continue
            loc = next((l for l in locs if re.search(r'\b' + re.escape(norm(l).strip()) + r'\b', t)), None)
            if not loc and re.search(r'\bcapital\b|ciudad de corrientes', t):
                loc = 'Corrientes Capital'
            if not loc or loc == 'Corrientes':
                continue
            fuente = 'Prensa: %s, "%s" (%s h)' % (medio or 'medio sin nombre', titulo[:160], f.strftime('%d/%m %H:%M'))
            m = MM.search(titulo)
            if m:
                mm = float(m.group(1).replace(',', '.'))
                d = MIN.search(titulo); dur = int(d.group(1)) if d and d.group(1) else ((int(d.group(2)) if d.group(2).isdigit() else NUM[d.group(2).lower()]) * 60 if d and d.group(2) else 60)
                if 2 <= mm <= 400 and medido.get(loc, 0) < mm * 0.6 and not any(o.get('localidad') == loc and o.get('mm_total') == mm and str(o.get('hasta', ''))[:10] == f.strftime('%Y-%m-%d') for o in obs['observaciones']):
                    obs['observaciones'].append({'localidad': loc, 'desde': (f - timedelta(minutes=dur)).isoformat(timespec='minutes'), 'hasta': f.isoformat(timespec='minutes'),
                                                 'vigencia_horas': 6, 'tipo': 'lluvia', 'intensidad': 'muy fuerte' if mm / max(dur, 15) * 60 >= 30 else 'fuerte' if mm >= 20 else 'moderada',
                                                 'mm_h': round(mm / max(dur, 15) * 60, 1), 'mm_total': mm, 'fuente': fuente, 'enlace': enlace, 'auto': True})
                    n_ll += 1
            if ANEG.search(titulo) and not any(a.get('localidad') == loc and a.get('fecha') == f.strftime('%Y-%m-%d') for a in aneg['registros']):
                aneg['registros'].append({'fecha': f.strftime('%Y-%m-%d'), 'hora': f.strftime('%H:%M'), 'localidad': loc, 'zona': 'Sin precisar (según el título de la nota)',
                                          'descripcion': 'Calles anegadas tras la lluvia, según la prensa.', 'lluvia': ('%s mm según la nota' % m.group(1)) if m else '',
                                          'fuente': fuente, 'enlace': enlace, 'auto': True, 'verificacion': 'según prensa, sin verificar'})
                n_an += 1
    if n_ll:
        json.dump(obs, open('data/observacion_lluvia.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if n_an:
        aneg['actualizado'] = AHORA.strftime('%d/%m/%Y, %H:%M h')
        json.dump(aneg, open('data/anegamientos_lluvia.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump({'ultimo': AHORA.isoformat(timespec='minutes'), 'vistos': sorted(vistos)[-400:]}, open('data/registro/lluvia_prensa.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print('Prensa lluvia: %d lluvias y %d anegamientos nuevos según la prensa' % (n_ll, n_an))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('Prensa lluvia: error inesperado (%s)' % e)
    sys.exit(0)
