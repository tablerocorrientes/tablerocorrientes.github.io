/* Modo aplicación: páginas desde caché con actualización; datos siempre de la red primero */
var VERSION='tc-v119';
var BASE=['/','/barrio/','/provincia/','/site.js','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png','/icons/apple-touch-icon.png','/icons/favicon-48.png'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(VERSION).then(function(c){return c.addAll(BASE);}).then(function(){return self.skipWaiting();}));});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==VERSION;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));});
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

/* Alertas por notificación (Web Push): las envía la automatización del tablero en GitHub */
self.addEventListener('push',function(e){
  var d={};try{d=e.data?e.data.json():{};}catch(x){d={cuerpo:e.data?e.data.text():''};}
  var t=d.titulo||'Tablero Ciudadano de Corrientes';
  e.waitUntil(self.registration.showNotification(t,{body:d.cuerpo||'',icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:d.tag||undefined,renotify:!!d.tag,data:{url:d.url||'/'}}));
});
self.addEventListener('notificationclick',function(e){
  e.notification.close();
  var u=(e.notification.data&&e.notification.data.url)||'/';
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(cs){
    for(var i=0;i<cs.length;i++){if(cs[i].url.indexOf(self.location.origin)===0&&'focus' in cs[i]){cs[i].navigate(u).catch(function(){});return cs[i].focus();}}
    return self.clients.openWindow(u);
  }));
});
