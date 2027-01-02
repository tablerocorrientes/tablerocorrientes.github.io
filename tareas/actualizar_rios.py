#!/usr/bin/env python3
"""Actualiza lecturas del Paraná y del Uruguay sin modificar pronósticos ni alertas.
Fuentes: API de Río Paraná que reproduce mediciones PNA (Paraná) y PDF diario de niveles de la
Comisión Técnica Mixta de Salto Grande (Uruguay: Garruchos, Santo Tomé, Alvear y Paso de los Libres).
Ejecutar desde la raíz del repositorio. --dry-run no escribe archivos.
"""
import argparse
import datetime as dt
import json
import math
import pathlib
import sys
import urllib.request
from zoneinfo import ZoneInfo

BASE = pathlib.Path(__file__).resolve().parents[1] / 'data'
API = 'https://api.rioparana.com.ar/public/river'
AR = ZoneInfo('America/Argentina/Buenos_Aires')
UTC = dt.timezone.utc
IDS = {'Ituzaingó':'ituzaingo','Itá Ibaté':'ita-ibate','Itatí':'itati',
       'Paso de la Patria':'paso-de-la-patria','Corrientes':'corrientes',
       'Empedrado':'empedrado','Bella Vista':'bella-vista','Goya':'goya','Esquina':'esquina'}
NOMBRES = {v:k for k,v in IDS.items()}

def cargar(nombre):
    with (BASE/nombre).open(encoding='utf-8') as f: return json.load(f)

def guardar(nombre, obj):
    destino = BASE/nombre
    tmp = destino.with_suffix(destino.suffix+'.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=1)+'\n',encoding='utf-8')
    tmp.replace(destino)

def fecha_iso(s):
    if not isinstance(s,str): raise ValueError('Fecha no válida')
    d=dt.datetime.fromisoformat(s.replace('Z','+00:00'))
    if d.tzinfo is None: raise ValueError('Falta zona horaria')
    return d.astimezone(AR)

def parse_registro(s):
    # Fechas antiguas sin hora oficial no son comparables con exactitud.
    try:
        if 'hora no publicada' in s: return None
        return dt.datetime.strptime(s[:16],'%d/%m/%Y, %H:%M').replace(tzinfo=AR)
    except (ValueError,TypeError): return None

SG_PDF='https://www.saltogrande.org/docs/hidrologia/CaudalesNiveles.pdf'
SG_PUERTOS=('Garruchos','Santo Tomé','Alvear','Paso de los Libres')

def uruguay(p,h,v,dry_run=False):
    """Río Uruguay: niveles de las 07:00 h publicados por la Comisión Técnica Mixta de Salto Grande (PDF diario)."""
    import io,re
    try:
        from pypdf import PdfReader
    except ImportError:
        print('Uruguay: falta pypdf, sin cambios',file=sys.stderr); return []
    try:
        req=urllib.request.Request(SG_PDF,headers={'User-Agent':'TableroCiudadano/1.0'})
        with urllib.request.urlopen(req,timeout=30) as res: txt='\n'.join(pg.extract_text() or '' for pg in PdfReader(io.BytesIO(res.read())).pages)
    except Exception as exc:
        print('Uruguay: Salto Grande sin respuesta:',exc,file=sys.stderr); return []
    i=txt.find('Niveles Hora')
    if i<0: print('Uruguay: formato no reconocido',file=sys.stderr); return []
    bloque=txt[i:].split('\n')
    fechas=re.findall(r'(\d{2})/(\d{2})/(\d{4})',bloque[1] if len(bloque)>1 else '')
    if not fechas: return []
    lect={}
    for ln in bloque[2:]:
        for pu in SG_PUERTOS:
            if ln.startswith(pu+' '):
                nums=re.findall(r'-?\d+(?:\.\d+)?',ln[len(pu):])
                for (d,m,a),x in zip(fechas[-len(nums):],nums):
                    try: val=float(x)
                    except ValueError: continue
                    if 0<val<30: lect.setdefault(pu,[]).append((dt.datetime(int(a),int(m),int(d),7,0,tzinfo=AR),round(val,2)))
    hechos=[]
    for pu,L in lect.items():
        L.sort()
        for serie in h['series']:
            if serie.get('rio')=='Uruguay' and serie.get('puerto')==pu:
                ya={le[0] for le in serie.get('lecturas',[]) if isinstance(le,list) and le}
                for obs,val in L:
                    marca=obs.strftime('%Y-%m-%dT%H:%M:%S')
                    if marca not in ya: serie.setdefault('lecturas',[]).append([marca,val,'verificado'])
                serie['lecturas'].sort(key=lambda le:le[0])
        obs,val=L[-1]
        reg=obs.strftime('%d/%m/%Y, %H:%M h')
        for it in p.get('puertos_uruguay',[]):
            if it.get('puerto')==pu:
                previo=parse_registro(it.get('registro',''))
                if previo and obs<=previo: break
                ant=L[-2][1] if len(L)>1 else it.get('altura')
                it['altura']=val
                if isinstance(ant,(int,float)): it['variacion']=round(val-ant,2)
                it['registro']=reg
                it['fuente']='Comisión Técnica Mixta de Salto Grande, niveles del '+obs.strftime('%d/%m/%Y a las %H:%M h')
                hechos.append(pu)
        for loc in v.get('localidades',[]):
            if loc.get('rio')=='Uruguay' and loc.get('n')==pu:
                loc['altura']=val; loc['reg']=reg+' (Comisión Técnica Mixta de Salto Grande)'
    print('Uruguay (Salto Grande):',', '.join(hechos) or 'sin lecturas nuevas')
    return hechos


CP_PAR={'Ituzaingó':'ituzaingo','Itatí':'itati','Paso de la Patria':'paso-de-la-patria','Corrientes':'corrientes','Bella Vista':'bella-vista','Goya':'goya','Esquina':'esquina'}
CP_SLUG={'Garruchos':'garruchos','Santo Tomé':'santo-tome','Alvear':'alvear','La Cruz':'la-cruz','Yapeyú':'yapeyu','Paso de los Libres':'paso-de-los-libres','Bonpland':'bompland','Monte Caseros':'monte-caseros'}
def uruguay_respaldo(p,h,v):
    """Río Uruguay, segunda fuente: lecturas de Prefectura Naval publicadas por copernicus.com.ar (una página por puerto).
    Se usa para los puertos que Salto Grande no informa (La Cruz, Yapeyú, Bonpland, Monte Caseros) y para cualquiera
    cuya lectura sea más vieja que la publicada allí. Solo carga si la lectura es más nueva que la que ya tiene el tablero."""
    import re
    hechos=[];ahora=dt.datetime.now(AR)
    for rio,clave,SL in (('Uruguay','puertos_uruguay',CP_SLUG),('Paraná','puertos',CP_PAR)):
     for it in p.get(clave,[]):
        pu=it.get('puerto');slug=SL.get(pu)
        if not slug: continue
        previo=parse_registro(it.get('registro',''))
        try:
            req=urllib.request.Request('https://copernicus.com.ar/rio/'+slug,headers={'User-Agent':'Mozilla/5.0 (TableroCiudadano/1.0)'})
            with urllib.request.urlopen(req,timeout=25) as res: tx=res.read().decode('utf-8','ignore')
        except Exception as exc:
            print('Uruguay respaldo: sin respuesta para',pu,exc,file=sys.stderr);continue
        tx=re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',tx))
        m=re.search(r'mide\s*(\d{1,2},\d{2})\s*m\s*\((?:\w+\s+)?(\d{1,2})/(\d{1,2}),\s*(\d{1,2}):(\d{2})\s*h,\s*(Prefectura|sensor horario del SNIH)',tx)
        if not m: print('Uruguay respaldo: formato no reconocido para',pu,file=sys.stderr);continue
        val=float(m.group(1).replace(',','.'));d,mo,hh,mi=int(m.group(2)),int(m.group(3)),int(m.group(4)),int(m.group(5))
        an=ahora.year-(1 if mo>ahora.month+1 else 0)
        obs=dt.datetime(an,mo,d,hh,mi,tzinfo=AR)
        if not (0<val<30) or obs>ahora+dt.timedelta(hours=2) or (previo and obs<=previo): continue
        ant=it.get('altura')
        it['altura']=val
        m24=re.search(r'([+\-−]\s*\d+(?:,\d+)?)\s*(cm|m)\s+en\s+24\s*h',tx)
        if m24:
            x=float(m24.group(1).replace('−','-').replace(' ','').replace(',','.'));it['variacion']=round(x/100 if m24.group(2)=='cm' else x,2)
        elif isinstance(ant,(int,float)) and previo and (obs-previo).total_seconds()<=48*3600: it['variacion']=round(val-ant,2)
        else: it['variacion']=None
        it['registro']=obs.strftime('%d/%m/%Y, %H:%M h')
        org='Prefectura Naval Argentina' if m.group(6)=='Prefectura' else 'Sistema Nacional de Información Hídrica (sensor horario, escala de Prefectura)'
        it['fuente']=org+', lectura del '+obs.strftime('%d/%m/%Y a las %H:%M h')+', publicada por copernicus.com.ar'
        for serie in h['series']:
            if serie.get('rio')==rio and serie.get('puerto')==pu:
                marca=obs.strftime('%Y-%m-%dT%H:%M:%S')
                if marca not in {le[0] for le in serie.get('lecturas',[]) if isinstance(le,list) and le}:
                    serie.setdefault('lecturas',[]).append([marca,val,'verificado']);serie['lecturas'].sort(key=lambda le:le[0])
        for loc in v.get('localidades',[]):
            if loc.get('rio')==rio and loc.get('n')==pu:
                loc['altura']=val;loc['reg']=it['registro']+(' (Prefectura Naval, vía copernicus.com.ar)' if m.group(6)=='Prefectura' else ' (SNIH, vía copernicus.com.ar)')
        hechos.append(pu)
    print('Ríos (respaldo Prefectura, plan B):',', '.join(hechos) or 'sin lecturas nuevas')
    return hechos
def ejecutar(dry_run=False,archivo=None):
    ahora=dt.datetime.now(AR)
    consulta=ahora.strftime('%d/%m/%Y, %H:%M h')
    p,h,v,b=(cargar(n) for n in ('puertos.json','hist.json','prov.json','barrio.json'))
    errores=[]; novedades=[]
    try:
        if archivo:
            datos=json.loads(pathlib.Path(archivo).read_text(encoding='utf-8'))
        else:
            req=urllib.request.Request(API,headers={'User-Agent':'TableroCiudadano/1.0','Accept':'application/json'})
            with urllib.request.urlopen(req,timeout=25) as res: datos=json.load(res)
        if not isinstance(datos,list): raise ValueError('Respuesta de API no es una lista')
        por_id={x.get('stationId'):x for x in datos if isinstance(x,dict)}
        cambios={}
        for item in p['puertos']:
            nombre=item['puerto']; id_=IDS.get(nombre)
            if not id_: continue
            x=por_id.get(id_)
            if not x: errores.append(f'{nombre}: sin lectura');continue
            valor=x.get('level')
            if isinstance(valor,bool) or not isinstance(valor,(int,float)) or not math.isfinite(valor) or not 0<=valor<=40:
                errores.append(f'{nombre}: altura inválida');continue
            try: obs=fecha_iso(x.get('timestamp'))
            except (ValueError,TypeError): errores.append(f'{nombre}: fecha inválida');continue
            if obs>ahora+dt.timedelta(minutes=10) or ahora-obs>dt.timedelta(hours=48):
                errores.append(f'{nombre}: lectura fuera de ventana temporal');continue
            previo=parse_registro(item.get('registro',''))
            # No retroceder a una observación anterior; si no hay hora anterior,
            # aceptar solo una lectura de fecha posterior a la fecha previa.
            if previo and obs<=previo: continue
            if not previo:
                try: anterior=dt.datetime.strptime(item.get('registro','')[:10],'%d/%m/%Y').date()
                except ValueError: anterior=None
                if anterior and obs.date()<=anterior: continue
            cambios[nombre]=(round(float(valor),2),obs,x)
        for item in p['puertos']:
            nombre=item['puerto']
            if nombre not in cambios:continue
            valor,obs,x=cambios[nombre]
            previo=item.get('altura')
            item['altura']=valor
            # Variación observada entre los dos valores almacenados; no es cambio diario.
            if isinstance(previo,(int,float)):
                item['variacion']=round(valor-previo,2)
            item['registro']=obs.strftime('%d/%m/%Y, %H:%M h')
            item['fuente']='Prefectura Naval Argentina, reproducida por rioparana.com.ar ('+obs.strftime('%d/%m/%Y, %H:%M h')+')'
            novedades.append(nombre)
        for serie in h['series']:
            if serie.get('rio')!='Paraná' or serie.get('puerto') not in cambios:continue
            valor,obs,_=cambios[serie['puerto']]
            marca=obs.strftime('%Y-%m-%dT%H:%M:%S')
            if not any(isinstance(le,list) and le and le[0]==marca for le in serie.get('lecturas',[])):
                serie.setdefault('lecturas',[]).append([marca,valor,'verificado'])
        for loc in v['localidades']:
            if loc.get('rio')!='Paraná':continue
            nombre='Corrientes' if loc.get('n')=='Corrientes Capital' else loc.get('n')
            if nombre in cambios:
                valor,obs,_=cambios[nombre]
                loc['altura']=valor
                loc['reg']=obs.strftime('%d/%m/%Y, %H:%M h')+' (Prefectura Naval Argentina, vía rioparana.com.ar)'
        if 'Corrientes' in cambios:
            valor,obs,_=cambios['Corrientes']
            b['rio']['altura']=valor
            b['rio']['actualizado']=obs.strftime('%d/%m/%Y, %H:%M h')+', Prefectura Naval Argentina (vía rioparana.com.ar)'
        novedades+=uruguay(p,h,v)
        _rb=uruguay_respaldo(p,h,v); novedades+=_rb
        if 'Corrientes' in _rb:
            _c=next(i for i in p['puertos'] if i['puerto']=='Corrientes')
            b['rio']['altura']=_c['altura']; b['rio']['actualizado']=_c['registro']+', '+_c['fuente'].split(', lectura')[0]+' (vía copernicus.com.ar)'
            for loc in v['localidades']:
                if loc.get('n')=='Corrientes Capital': loc['altura']=_c['altura']; loc['reg']=_c['registro']+' (vía copernicus.com.ar)'
        p['consultado']=consulta
        p['ultimo_intento']=consulta
        p['consulta_resultado']='datos nuevos' if novedades else ('fuente sin respuesta' if errores else 'sin cambios')
        if novedades:
            p['actualizado']=consulta
            h['actualizado']=consulta
            h['repositorio']='Lecturas oficiales registradas por las tareas del Tablero Ciudadano'
            h['verificacion']='Prefectura Naval Argentina, reproducida por rioparana.com.ar; observaciones fechadas por puerto'
            v['actualizado']=consulta
            b['actualizado']=consulta
        print('Consulta:',consulta,'| Actualizados:',', '.join(novedades) or 'ninguno')
        if errores: print('Advertencias:', '; '.join(errores),file=sys.stderr)
        if not dry_run:
            guardar('puertos.json',p)
            if novedades:
                sin_picos(h)
                for nombre,obj in [('hist.json',h),('prov.json',v),('barrio.json',b)]: guardar(nombre,obj)
        return 0
    except (OSError,ValueError,KeyError,TypeError,json.JSONDecodeError) as exc:
        print('ERROR: fuente no disponible o respuesta inválida:',exc,file=sys.stderr)
        p['consultado']=consulta
        p['ultimo_intento']=consulta
        p['consulta_resultado']='fuente sin respuesta'
        if not dry_run: guardar('puertos.json',p)
        return 0  # Mantener último dato y registrar fallo sin romper otras tareas.


def sin_picos(h):
    """Quita lecturas aisladas imposibles (un salto de más de 1 m que vuelve enseguida): error de carga de la fuente."""
    quit=[]
    for se in (h.get('series') or []):
        L=se.get('lecturas') or []
        for i in range(1,len(L)-1):
            a,x,c=L[i-1][1],L[i][1],L[i+1][1]
            if None in (a,x,c): continue
            if abs(x-a)>1.0 and abs(x-c)>1.0 and (x-a)*(x-c)>0 and abs(x-a)>3*abs(c-a):
                quit.append((se.get('puerto'),L[i][0],x))
        se['lecturas']=[le for le in L if (se.get('puerto'),le[0],le[1]) not in quit]
    for q in quit: print('Lectura descartada por salto aislado:',q)
    return quit

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--dry-run',action='store_true')
    ap.add_argument('--archivo',help='JSON de API local para pruebas')
    a=ap.parse_args()
    sys.exit(ejecutar(a.dry_run,a.archivo))
