#!/usr/bin/env python3
"""Imagen satelital GOES-19 (NOAA) para el tablero.

Toma la imagen más reciente del sector Sudamérica Sur, canal 13, la recorta
sobre Corrientes y actualiza assets/sat.jpg y data/sat.json. Con alerta o lluvia
guarda además los cuadros de las últimas 3 horas en assets/sat/ (con alerta o lluvia,
uno cada 10 minutos, como los publica el satélite; sin alerta, uno cada 30), para la
animación del avance de las tormentas; quedan en el historial del repositorio. Nunca falla con error:
ante cualquier problema informa y termina sin tocar los archivos.
"""
import io, json, os, re, subprocess, sys, urllib.request
from datetime import datetime, timedelta, timezone

BASE = "https://cdn.star.nesdis.noaa.gov/GOES19/ABI/SECTOR/ssa/13/"
PAT = re.compile(r'(\d{11})_GOES19-ABI-ssa-13-1800x1080\.jpg')
ART = timezone(timedelta(hours=-3))


def bajar(url, t=40):
    req = urllib.request.Request(url, headers={"User-Agent": "TableroCiudadanoCorrientes/1.0"})
    with urllib.request.urlopen(req, timeout=t) as r:
        return r.read()


CARPETA = "assets/sat"
VENTANA_MIN = 180


def intensivo():
    try:
        return subprocess.run([sys.executable, "tareas/vigilancia_condicion.py"], capture_output=True, timeout=60).returncode == 0
    except Exception:
        return False


def lista_cuadros():
    out = []
    for f in sorted(os.listdir(CARPETA)) if os.path.isdir(CARPETA) else []:
        m = re.match(r"(\d{12})\.jpg$", f)
        if not m:
            continue
        t = datetime.strptime(m.group(1), "%Y%m%d%H%M").replace(tzinfo=timezone.utc)
        out.append({"url": "/%s/%s" % (CARPETA, f), "hora": t.astimezone(ART).strftime("%H:%M"), "utc": t.strftime("%Y-%m-%dT%H:%M:%SZ")})
    return out


ARCHIVO = "assets/sat/archivo"


def archivar(origen, t):
    """Con alerta o lluvia, cada cuadro se guarda además en el archivo permanente (un folder por día, hora de Argentina);
    sin alerta ni lluvia se guarda un cuadro por hora, para que todos los días queden registrados.
    para poder ver después la evolución de las tormentas de cualquier día con alerta."""
    import shutil
    loc = t.astimezone(ART)
    carp = os.path.join(ARCHIVO, loc.strftime("%Y-%m-%d"))
    os.makedirs(carp, exist_ok=True)
    dest = os.path.join(carp, loc.strftime("%H%M") + ".jpg")
    if not os.path.exists(dest):
        shutil.copyfile(origen, dest)
    indice_archivo()


def indice_archivo():
    dias = {}
    if os.path.isdir(ARCHIVO):
        for d in sorted(os.listdir(ARCHIVO)):
            p = os.path.join(ARCHIVO, d)
            if not os.path.isdir(p) or not re.match(r"\d{4}-\d{2}-\d{2}$", d):
                continue
            fr = sorted(f for f in os.listdir(p) if re.match(r"\d{4}\.jpg$", f))
            if fr:
                dias[d] = [f[:2] + ":" + f[2:4] for f in fr]
    json.dump({"aviso": "Archivo de fotos del satélite GOES-19 (NOAA) de los días con alerta o lluvia, una cada 10 minutos, hora de Argentina.",
               "base": "/" + ARCHIVO, "dias": dias}, open(os.path.join(ARCHIVO, "indice.json"), "w", encoding="utf-8"), ensure_ascii=False)


def cuadros(nombres, actual):
    """Cuadros de las últimas 3 horas para la animación (solo con alerta o lluvia). Borra del sitio los más viejos."""
    from PIL import Image
    os.makedirs(CARPETA, exist_ok=True)
    limite = datetime.now(timezone.utc) - timedelta(minutes=VENTANA_MIN)
    activo = intensivo()
    nuevos = 0
    # siempre hay animación de las últimas 3 horas: con alerta o lluvia, un cuadro cada 10 minutos; sin alerta, uno cada 30
    for clave in nombres:
            t = datetime.strptime(clave, "%Y%j%H%M").replace(tzinfo=timezone.utc)
            if t < limite or (not activo and t.minute % 30 != 0):
                continue
            dest = os.path.join(CARPETA, t.strftime("%Y%m%d%H%M") + ".jpg")
            if os.path.exists(dest):
                continue
            try:
                img = Image.open(io.BytesIO(bajar(BASE + clave + "_GOES19-ABI-ssa-13-1800x1080.jpg", 60))).convert("RGB")
                img.crop((560, 200, 1160, 580)).save(dest, "JPEG", quality=70, optimize=True)
                nuevos += 1
                if activo or t.minute == 0:
                    archivar(dest, t)
            except Exception as e:
                print("Satélite: cuadro %s sin respuesta (%s)" % (clave, e))
    borrados = 0
    for f in os.listdir(CARPETA):
        m = re.match(r"(\d{12})\.jpg$", f)
        if m and datetime.strptime(m.group(1), "%Y%m%d%H%M").replace(tzinfo=timezone.utc) < limite:
            os.remove(os.path.join(CARPETA, f)); borrados += 1
    lc = lista_cuadros()
    if nuevos or borrados or actual.get("cuadros") != lc:
        actual["cuadros"] = lc
        if actual.get("url"):
            json.dump(actual, open("data/sat.json", "w", encoding="utf-8"), ensure_ascii=False)
    print("Satélite: cuadros de animación %d (nuevos %d, quitados %d, modo %s)" % (len(lc), nuevos, borrados, "intensivo" if activo else "normal"))


def main():
    try:
        from PIL import Image
    except Exception:
        print("Satélite: falta Pillow, sin cambios"); return
    try:
        listado = bajar(BASE).decode("utf-8", "replace")
    except Exception as e:
        print("Satélite: listado sin respuesta (%s), sin cambios" % e); return
    nombres = sorted(set(PAT.findall(listado)))
    if not nombres:
        print("Satélite: listado sin imágenes, sin cambios"); return
    clave = nombres[-1]
    cap = datetime.strptime(clave, "%Y%j%H%M").replace(tzinfo=timezone.utc)
    cap_iso = cap.strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        actual = json.load(open("data/sat.json", encoding="utf-8"))
    except Exception:
        actual = {}
    cuadros(nombres, actual)
    if actual.get("captura_utc") and actual["captura_utc"] >= cap_iso:
        print("Satélite: ya está la imagen más reciente (%s), sin cambios" % actual.get("captura")); return
    nombre = clave + "_GOES19-ABI-ssa-13-1800x1080.jpg"
    try:
        img = Image.open(io.BytesIO(bajar(BASE + nombre, 60))).convert("RGB")
    except Exception as e:
        print("Satélite: imagen sin respuesta (%s), sin cambios" % e); return
    img.crop((560, 200, 1160, 580)).save("assets/sat.jpg", "JPEG", quality=82)
    ahora = datetime.now(ART)
    json.dump({
        "url": "/assets/sat.jpg",
        "captura_utc": cap_iso,
        "captura": cap.astimezone(ART).strftime("%d/%m/%Y, %H:%M h"),
        "fuente": "NOAA/NESDIS/STAR, satélite GOES-19, ABI canal 13, sector Sudamérica Sur (archivo %s)" % nombre,
        "origen": BASE + nombre,
        "actualizado": ahora.strftime("%d/%m/%Y, %H:%M h"),
        "cuadros": lista_cuadros(),
    }, open("data/sat.json", "w", encoding="utf-8"), ensure_ascii=False)
    print("Satélite: imagen renovada, captura %s" % cap.astimezone(ART).strftime("%d/%m/%Y %H:%M"))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("Satélite: error inesperado (%s), sin cambios" % e)
    sys.exit(0)
