/* Modo aplicación: páginas desde caché con actualización; datos siempre de la red primero */
var VERSION='tc-v-439';
var BASE=['/','/barrio/','/provincia/','/reclamo/','/publicaciones/','/icons/urgente.png','/icons/alerta-naranja.png','/icons/alerta-roja.png','/site.js','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png','/icons/apple-touch-icon.png','/icons/favicon-48.png'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(VERSION).then(function(c){return c.addAll(BASE);}).then(function(){return self.skipWaiting();}));});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==VERSION&&k!=='tc-avisos';}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));});
self.addEventListener('fetch',function(e){
  var u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return;
  if(u.pathname.indexOf('/data/')===0||u.pathname.indexOf('/assets/sat')===0){
    /* datos: red primero; sin conexión, la última copia guardada */
    e.respondWith(fetch(new Request(e.request,{cache:'no-store'})).then(function(r){var c=r.clone();caches.open(VERSION).then(function(ca){ca.put(u.pathname,c);});return r;}).catch(function(){return caches.match(u.pathname);}));
    return;
  }
  /* páginas y archivos del sitio: red primero con copia de respaldo */
  /* sin caché HTTP intermedia: cada apertura de la app pide al servidor la versión vigente */
  var rq=e.request.mode==='navigate'?new Request(u.pathname+u.search,{cache:'no-cache',credentials:'same-origin'}):new Request(e.request,{cache:'no-cache'});
  e.respondWith(fetch(rq).then(function(r){var c=r.clone();caches.open(VERSION).then(function(ca){ca.put(e.request,c);});return r;}).catch(function(){return caches.match(e.request).then(function(m){return m||caches.match('/');});}));
});

/* Alertas por notificación (Web Push): las envía la automatización del tablero en GitHub.
   Cada aviso recibido se guarda en este dispositivo (últimos 30) para mostrarlo en el panel "Sus avisos". */
function guardarAviso(d){
  return caches.open('tc-avisos').then(function(c){return c.match('/avisos.json').then(function(r){return r?r.json():[];}).catch(function(){return [];}).then(function(l){
    if(d.tag==='smn-bienvenida')l=l.filter(function(x){return !(x.tag==='smn-bienvenida'&&Date.now()-x.t<6*36e5);});
    if(d.reenvio&&d.envio&&l.some(function(x){return x.envio===d.envio&&x.tag===(d.tag||'');}))return;
    l.unshift({t:Date.now(),titulo:d.titulo||'',cuerpo:d.cuerpo||'',url:d.url||'/',tag:d.tag||'',envio:d.envio||''});l=l.slice(0,30);
    return c.put('/avisos.json',new Response(JSON.stringify(l),{headers:{'Content-Type':'application/json'}}));});});
}
/* reenvío automático: si este celular ya había recibido ese aviso, se repone en silencio (sin sonar dos veces) */
function yaRecibido(d){if(!d.reenvio||!d.envio)return Promise.resolve(false);
  return caches.open('tc-avisos').then(function(c){return c.match('/avisos.json');}).then(function(r){return r?r.json():[];}).then(function(l){return l.some(function(x){return x.envio===d.envio&&x.tag===(d.tag||'');});}).catch(function(){return false;});}
function mostrar(d){
  return yaRecibido(d).then(function(ya){if(ya){d.renotificar=false;d.grave=false;}return mostrar2(d,ya);});
}
/* intensidad del aviso: las alertas rojas y naranjas (y los urgentes) vibran más fuerte y quedan en pantalla */
/* vibraciones propias del tablero, distintas de las de mensajería: roja, ritmo de alarma corto; naranja a muy corto plazo, dos pulsos largos; el resto, doble toque breve */
var VIB={roja:[300,100,300,100,300,100,700],naranja:[600,300,600],normal:[120,80,120]};
function nivelDe(d){/* alarma corta solo para alertas rojas y avisos a muy corto plazo naranjas o rojos (lo marca el servidor) */
  if(/^✅|Terminó|Se levantó/.test(d.titulo||''))return 'normal';if(d.alarma==='naranja')return 'naranja';if(d.alarma)return 'roja';
  if(d.alarma===undefined&&/alerta roja|ALERTA ROJA/.test(String(d.titulo||'')))return 'roja';return 'normal';}
/* preferencia del usuario: 'silencio' = llegan sin sonar ni vibrar */
function modoSonido(){return caches.open('tc-avisos').then(function(c){return c.match('/sonido.txt');}).then(function(r){return r?r.text():'si';}).then(function(v){v=String(v||'si');if(v.indexOf('hasta:')===0){return Date.now()<+v.slice(6)?'silencio':'si';}return v;}).catch(function(){return 'si';});}
/* si el tablero está abierto, además suena una alarma distinta según el nivel */
function sonarEnPagina(nv){return self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(cs){cs.forEach(function(c){c.postMessage({tipo:'tc-sonar',nivel:nv});});}).catch(function(){});}
function mostrar2(d,ya){return modoSonido().then(function(md){
  var t=d.titulo||'Tablero Ciudadano de Corrientes',nv=nivelDe(d),sil=!!ya||md==='silencio';
  if(!sil&&nv!=='normal')sonarEnPagina(nv);
  return Promise.all([
    self.registration.showNotification(t,{body:d.cuerpo||'',icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:d.tag||undefined,renotify:d.renotificar===false?false:(!!d.tag||!!d.grave),data:{url:d.url||'/'},vibrate:sil?undefined:VIB[nv],requireInteraction:nv!=='normal',silent:sil,image:d.imagen||undefined,actions:d.imagen?[{action:'ver',title:'Ver en el tablero'}]:undefined}),
    guardarAviso(d).catch(function(){})]);});
}
/* acuse de recibo: el celular avisa que le llegó el aviso (sin datos personales), para comprobar que los envíos llegan */
var RECEPCION='https://script.google.com/macros/s/AKfycbyRMdRGpvnaOkooutuENS2B7Ommywk7_n5PB-iEA2yFBXP_o3cIWE27LwUs_MvcTl4/exec';
function acuse(d){if(!d.envio)return Promise.resolve();return fetch(RECEPCION,{method:'POST',mode:'no-cors',body:JSON.stringify({accion:'acuse',envio:String(d.envio).slice(0,40),tag:String(d.tag||'').slice(0,60),dev:String(d.dev||'').slice(0,16)})}).catch(function(){});}
/* si el navegador renueva la suscripción por su cuenta, se registra la nueva sin esperar a que se abra el tablero */
function b64u(x){var p='='.repeat((4-x.length%4)%4),r=atob((x+p).replace(/-/g,'+').replace(/_/g,'/')),a=new Uint8Array(r.length);for(var i=0;i<r.length;i++)a[i]=r.charCodeAt(i);return a;}
self.addEventListener('pushsubscriptionchange',function(e){
  e.waitUntil(caches.open('tc-avisos').then(function(c){return c.match('/prefs.json');}).then(function(r){return r?r.json():null;}).then(function(pf){
    if(!pf||!pf.clave)return;
    var vieja=e.oldSubscription&&e.oldSubscription.endpoint;
    return (e.newSubscription?Promise.resolve(e.newSubscription):self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(pf.clave)})).then(function(sub){
      return fetch(RECEPCION,{method:'POST',body:JSON.stringify({accion:'suscribir',sub:sub.toJSON(),deptos:pf.deptos,barrio:pf.barrio,tipos:pf.tipos,plataforma:pf.plataforma,disp:{origen:'renovación automática'}})}).then(function(){
        if(vieja&&vieja!==sub.endpoint)return fetch(RECEPCION,{method:'POST',body:JSON.stringify({accion:'desuscribir',sub:{endpoint:vieja}})});});});
  }).catch(function(){}));
});
self.addEventListener('push',function(e){
  var d={};try{d=e.data?e.data.json():{};}catch(x){d={cuerpo:e.data?e.data.text():''};}
  var marca=caches.open('tc-avisos').then(function(c){return c.put('/ultimo_push.json',new Response(String(Date.now())));}).catch(function(){});
  e.waitUntil(Promise.all([mostrar(d),acuse(d),marca]));
});
/* aviso generado por el propio tablero (por ejemplo, las alertas vigentes al activar las notificaciones) */
self.addEventListener('message',function(e){var m=e.data||{};if(m.tipo==='aviso'&&m.d)e.waitUntil(Promise.all([mostrar(m.d),acuse(m.d)]));});
/* al tocar un aviso: se abre (o se recarga, si ya estaba abierto) el tablero con el panel "Sus avisos" */
self.addEventListener('notificationclick',function(e){
  e.notification.close();
  var u='/?avisos='+Date.now();
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(cs){
    for(var i=0;i<cs.length;i++){var c=cs[i];if(c.url.indexOf(self.location.origin)===0&&'navigate' in c){return c.navigate(u).then(function(w){return (w||c).focus();}).catch(function(){return self.clients.openWindow(u);});}}
    return self.clients.openWindow(u);
  }));
});
