"""Seguidores del canal de WhatsApp del Tablero Ciudadano, leídos de su página pública.
Escribe data/canal.json; el informe diario de usuarios lo toma de ahí (los servidores de Google no reciben la cifra)."""
import json, re, urllib.request, datetime, os
URL = 'https://www.whatsapp.com/channel/0029VbEak6FLikg6MmUR651l'
try:
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en'})
    t = urllib.request.urlopen(req, timeout=20).read().decode('utf-8', 'ignore')
    m = re.search(r'([\d.,]+)\s*(K)?\s*followers', t, re.I)
    if m:
        n = float(m.group(1).replace(',', '')) * (1000 if m.group(2) else 1)
        os.makedirs('data', exist_ok=True)
        json.dump({'seguidores': int(round(n)), 'leido': datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).strftime('%Y-%m-%d %H:%M')},
                  open('data/canal.json', 'w'), ensure_ascii=False)
        print('seguidores', int(round(n)))
except Exception as e:
    print('canal: sin dato', e)
