/* PRUEBA (31/12/2026): Mapa del agua, dos radares en el tiempo. Sentinel-1 (NASA OPERA, servicio WMS de GIBS) alrededor
   del pueblo y NISAR (capas propias en assets/nisar) dentro del pueblo, con deslizador de fechas. Evidencia observada, no simulación. */
(function(){
  var LUGS={'Paso de la Patria':[-27.316,-58.572],'Itatí':[-27.270,-58.243],'San Luis del Palmar':[-27.508,-58.556],'Empedrado':[-27.951,-58.806],'Corrientes Capital':[-27.470,-58.830]};
  function J(u){return fetch(u+'?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});}
  function fd(f){var p=String(f).split('-');return (+p[2])+'/'+(+p[1]);}
  function css(u){var l=document.createElement('link');l.rel='stylesheet';l.href=u;document.head.appendChild(l);}
  function js(u,cb){var s=document.createElement('script');s.src=u;s.onload=cb;document.head.appendChild(s);}
  function armar(){var cap=document.querySelector('#capSat .capb');if(!cap||document.getElementById('tcMapaAgua'))return;
    var box=document.createElement('div');box.id='tcMapaAgua';box.className='sec';box.style.marginTop='12px';
    box.innerHTML='<h3 style="margin:0 0 2px">🗺️ <b class="tc-nb" style="background:#d50000;color:#fff;padding:1px 6px;border-radius:6px;font-size:.75rem;vertical-align:middle">NUEVO</b> Mapa del agua: dos radares en el tiempo</h3>'+
      '<p style="margin:0 0 8px;font-size:.88rem;opacity:.85">Lo que vieron los satélites, fecha por fecha. <b>Sentinel-1</b> (azul) muestra el agua abierta alrededor del pueblo. <b>NISAR</b> (rojo y naranja) muestra la señal de agua dentro del pueblo, entre casas y árboles. Es lo observado, no una simulación. Estimación propia, no oficial.</p>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px"><select id="tcMaL" style="font:inherit;font-weight:800;padding:6px 8px;border-radius:10px"></select>'+
      '<label class="s"><input type="checkbox" id="tcMaS" checked> Sentinel-1</label><label class="s"><input type="checkbox" id="tcMaN" checked> NISAR</label><label class="s"><input type="checkbox" id="tcMaB" checked> Foto satelital de fondo</label></div>'+
      '<div id="tcMaMap" style="height:60vh;border-radius:12px;overflow:hidden;background:#06161d"></div>'+
      '<div style="display:flex;align-items:center;gap:8px;margin-top:8px"><button type="button" id="tcMaP" style="font:inherit;font-weight:900;border:0;border-radius:10px;padding:6px 12px;background:#1f6f8b;color:#fff">▶</button><input type="range" id="tcMaR" min="0" max="0" value="0" style="flex:1"><b id="tcMaF" style="min-width:52px;text-align:right"></b></div>'+
      '<p class="s" id="tcMaT" style="margin:6px 0 0"></p>'+
      '<details style="margin-top:6px"><summary class="s"><b>Cómo leer el mapa y sus límites</b></summary><p class="s">Azul: agua según Sentinel-1 (radar de onda corta, ve el agua abierta, no ve debajo de árboles ni entre casas; gris: sin dato). Rojo y naranja: señal fuerte y moderada de agua según NISAR (radar de onda larga, atraviesa el follaje), comparada con la época seca; es un mínimo. Amarillo: contorno urbano. Cada satélite pasa en días distintos: el mapa muestra la última pasada de cada uno hasta la fecha elegida. Sentinel-1 pasa cada 6 a 12 días; NISAR, cada 6 días.</p></details>';
    var ref=document.getElementById('satSeg');cap.insertBefore(box,ref||cap.firstChild);
    Promise.all([J('/data/nisar/resumen.json'),J('/data/nisar/sentinel_fechas.json')]).then(function(R){var NI=((R[0]||{}).pasadas||[]).filter(function(x){return x.confiable;}),SF=R[1]||{};
      var sel=document.getElementById('tcMaL');Object.keys(LUGS).forEach(function(k){var o=document.createElement('option');o.textContent=k;sel.appendChild(o);});
      var map=L.map('tcMaMap',{zoomControl:true,attributionControl:true});
      map.createPane('s1');map.getPane('s1').style.zIndex=350;map.getPane('s1').style.mixBlendMode='multiply';
      var base=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:17,attribution:'Imagen: Esri'}).addTo(map);
      var calles=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:17,attribution:'© OpenStreetMap'});
      var S1=null,NL=null,F=[],k=0,timer=null;
      function ultimo(lista,f){var r=null;lista.forEach(function(x){if(x<=f)r=x;});return r;}
      function pintar(){var l=sel.value,f=F[k];if(!f)return;document.getElementById('tcMaF').textContent=fd(f);
        var fs=ultimo((SF[l]||{}).fechas||[],f),nis=NI.filter(function(x){return x.localidad===l&&x.fecha<=f;}).pop();
        if(S1){map.removeLayer(S1);S1=null;}if(NL){map.removeLayer(NL);NL=null;}
        if(fs&&document.getElementById('tcMaS').checked)S1=L.tileLayer.wms('https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi',{layers:'OPERA_L3_Dynamic_Surface_Water_Extent-Sentinel-1',format:'image/png',transparent:true,version:'1.3.0',time:fs,pane:'s1',opacity:.85,attribution:'NASA OPERA'}).addTo(map);
        if(nis&&document.getElementById('tcMaN').checked){var c=nis.caja;NL=L.imageOverlay('/'+nis.capa+'?v='+nis.fecha,[[c[0],c[1]],[c[2],c[3]]],{opacity:.95,interactive:false}).addTo(map);}
        document.getElementById('tcMaT').innerHTML='<b>Sentinel-1:</b> '+(fs?'pasada del '+fd(fs):'sin pasada todavía')+' · <b>NISAR:</b> '+(nis?'pasada del '+fd(nis.fecha)+', señal de agua en el '+String(nis.senal_fuerte_pct).replace('.',',')+' % a '+String(nis.senal_moderada_pct).replace('.',',')+' % del área urbana':'sin pasada válida todavía')+(l==='Corrientes Capital'?' (ciudad de control)':'')+'.';}
      function lugar(){var l=sel.value;F=[].concat((SF[l]||{}).fechas||[],NI.filter(function(x){return x.localidad===l;}).map(function(x){return x.fecha;})).filter(function(x){return x>='2026-10-01';});F=F.filter(function(x,i){return F.indexOf(x)===i;}).sort();
        var r=document.getElementById('tcMaR');r.max=Math.max(0,F.length-1);k=F.length-1;r.value=k;map.setView(LUGS[l],13);pintar();}
      sel.onchange=lugar;document.getElementById('tcMaR').oninput=function(){k=+this.value;pintar();};
      ['tcMaS','tcMaN'].forEach(function(id){document.getElementById(id).onchange=pintar;});
      document.getElementById('tcMaB').onchange=function(){if(this.checked){map.removeLayer(calles);base.addTo(map);}else{map.removeLayer(base);calles.addTo(map);}};
      document.getElementById('tcMaP').onclick=function(){var b=this;if(timer){clearInterval(timer);timer=null;b.textContent='▶';return;}b.textContent='⏸';if(k>=F.length-1)k=0;timer=setInterval(function(){k++;if(k>=F.length){clearInterval(timer);timer=null;b.textContent='▶';k=F.length-1;}document.getElementById('tcMaR').value=k;pintar();},1800);};
      lugar();setTimeout(function(){map.invalidateSize();},400);
      new MutationObserver(function(){if(box.offsetParent)map.invalidateSize();}).observe(document.getElementById('capSat'),{attributes:true,attributeFilter:['hidden','style','class']});
    });}
  function iniciar(){if(window.L)return armar();css('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css');js('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js',armar);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',iniciar);else iniciar();
})();
