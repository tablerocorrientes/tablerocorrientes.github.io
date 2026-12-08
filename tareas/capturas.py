"""Capturas de distintas partes del tablero para las imágenes de Facebook e Instagram (data/capturas/).
Se ejecuta en GitHub Actions cada pocas horas; la página /publicar/ elige una al azar."""
import json, os, sys, time, io
from datetime import datetime, timezone, timedelta
from playwright.sync_api import sync_playwright
from PIL import Image

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEST = os.path.join(RAIZ, 'data', 'capturas')
SITIO = os.environ.get('SITIO', 'https://tablerocorrientes.github.io')
PARTES = [  # (archivo, página, botón a tocar antes, selector, título, alto máximo)
    ('resumen', '/', None, '#capRes', 'Indicadores del día', 880),
    ('alertas', '/', '#temas .tema[data-t=alertasDet]', '#capAle', 'Alertas', 1500),
    ('rios', '/', '#temas .tema[data-t=capRio]', '#capRio', 'Ríos de Corrientes', 1500),
    ('lluvia', '/', '#temas .tema[data-t=blkMed]', '#blkMed', 'Lluvia caída', 1500),
    ('pronostico', '/', '#temas .tema[data-t=blkPrn]', '#blkPrn', 'Pronóstico', 1500),
    ('riesgo', '/', '#temas .tema[data-t=capRie]', '#capRie', '¿Se anega mi barrio?', 1500),
    ('satelite', '/', '#temas .tema[data-t=satTop]', '#satTop', 'Satélite', 1500),
    ('temas', '/', None, '#temas', 'Todo en un solo lugar', 1500),
    ('registro', '/', None, '#tc-rep', 'Registro Vecinal', 1500),
    ('vecino24', '/reclamo/', None, 'main', 'Seguí tu caso', 1500),
    ('publicaciones', '/publicaciones/', None, 'main', 'Publicaciones del autor', 1500),
]

def main():
    os.makedirs(DEST, exist_ok=True)
    hechas = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 430, 'height': 900}, device_scale_factor=2, locale='es-AR',
                            timezone_id='America/Argentina/Buenos_Aires', service_workers='block')
        for nombre, ruta, clic, sel, titulo, alto in PARTES:
            pag = ctx.new_page()
            try:
                pag.goto(SITIO + ruta, wait_until='networkidle', timeout=60000)
                pag.add_style_tag(content='#tc-banner,.tc-inst,.tc-pop,[id^=tc-modal],#temabar,#tc-nav{display:none!important}')
                time.sleep(3)
                if clic:
                    pag.locator(clic).first.click(timeout=10000); time.sleep(2.5)
                el = pag.locator(sel).first
                if el.count() == 0 or not el.is_visible():
                    print('sin', nombre); continue
                el.scroll_into_view_if_needed(); time.sleep(1.5)
                im = Image.open(io.BytesIO(el.screenshot(timeout=20000))).convert('RGB')
                if im.height > alto: im = im.crop((0, 0, im.width, alto))
                if im.height < 200: print('chica', nombre); continue
                im.save(os.path.join(DEST, nombre + '.jpg'), quality=84, optimize=True)
                hechas.append({'archivo': nombre + '.jpg', 'titulo': titulo, 'w': im.width, 'h': im.height})
                print('ok', nombre, im.size)
            except Exception as e:
                print('error', nombre, str(e)[:120])
            finally:
                pag.close()
        b.close()
    if not hechas:
        sys.exit(0)
    ahora = datetime.now(timezone(timedelta(hours=-3)))
    json.dump({'actualizado': ahora.strftime('%d/%m/%Y, %H:%M h'), 'capturas': hechas},
              open(os.path.join(DEST, 'capturas.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

if __name__ == '__main__':
    main()
