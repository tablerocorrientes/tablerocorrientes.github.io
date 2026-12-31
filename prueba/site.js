window.tcAP=function(g,t,x,y){var s=(performance.now()/3000|0)%2?'Contá qué pasa en tu barrio, es anónimo':t,f=g.font,m=(g.textAlign==='center'?g.canvas.width-60:g.canvas.width-x-30);while(g.measureText(s).width>m&&parseInt(g.font.replace(/^\D*/,''))>20)g.font=g.font.replace(/(\d+)px/,function(a,n){return (n-2)+'px';});g.fillText(s,x,y);g.font=f;};
/* Ventanas de invitación (instalar, activar alertas): aparecen recién cuando la persona baja por la página. */
window.tcAlBajar=function(fn){var h=false;function c(){if(h)return;if((window.scrollY||0)>Math.max(600,window.innerHeight*0.9)){h=true;window.removeEventListener('scroll',c);setTimeout(fn,1500);}}window.addEventListener('scroll',c,{passive:true});};
/* Alertas del SMN siempre al día: cada lectura de data/pron.json se combina con la última lectura oficial del canal de alertas del SMN
   (data/fuentes/smn_alertas_local.json), que se actualiza más seguido que el pronóstico. Así ninguna parte del tablero muestra alertas viejas. */
(function(){var of=window.fetch;if(!of||of.tcSMN)return;
  function hora(x){var m=/(\d{2})\/(\d{2})\/(\d{4}),?\s*(\d{1,2}):(\d{2})/.exec(x||'');return m?Date.parse(m[3]+'-'+m[2]+'-'+m[1]+'T'+String(m[4]).padStart(2,'0')+':'+m[5]+':00-03:00'):0;}
  function fusionar(P,L){try{if(!P||!L||!L.consultado_iso)return P;var res=String(L.resultado||'');if(!/alerta/i.test(res))return P;
      var tL=Date.parse(L.consultado_iso),tV=hora(((P.estado_verificado||{}).fecha))||0;if(tL<tV)return P;
      var nuevas=(L.alertas||[]).filter(function(a){return a.nivel&&a.desde_iso&&a.hasta_iso;}).map(function(a){var dep=a.departamentos||String(a.zonas||'').split(/\s+-\s+/);return {nivel:String(a.nivel).toLowerCase(),fenomeno:a.fenomeno||'tormentas',
        zonas:dep.join(' - '),departamentos:dep,incluye_capital:a.incluye_capital!=null?a.incluye_capital:dep.indexOf('Capital')>=0,incluye_corrientes:true,desde_iso:a.desde_iso,hasta_iso:a.hasta_iso,desde:a.desde,hasta:a.hasta,
        rango_mm:a.rango_mm||null,aviso:a.texto||'',texto:a.texto||'',origen:'Servicio Meteorológico Nacional, canal oficial de alertas (emisión '+(a.emision||'')+', leída el '+(L.consultado||'')+')'};});
      P.smn=(P.smn||[]).filter(function(a){return a.incluye_corrientes===false;}).concat(nuevas);P.smn_local=L.consultado;
      if(!nuevas.length&&/sin alerta/i.test(res))P.estado_alertas='VERIFICADO_SIN_ALERTAS';else if(nuevas.length)P.estado_alertas='VERIFICADO_CON_ALERTAS';
      P.estado_verificado={fecha:L.consultado,fuente:'SMN (canal oficial de alertas)'};}catch(e){}return P;}
  window.tcFusionSMN=fusionar;
  var nf=function(u,o){var s=typeof u==='string'?u:(u&&u.url)||'';if(!/(^|\/)data\/pron\.json/.test(s))return of.apply(this,arguments);var self=this,args=arguments;
    return Promise.all([of.apply(self,args),of('/data/fuentes/smn_alertas_local.json?v='+Math.floor(Date.now()/6e4),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;})]).then(function(z){var r=z[0];if(!r||!r.ok||!z[1])return r;
      return r.clone().json().then(function(P){return new Response(JSON.stringify(fusionar(P,z[1])),{status:200,headers:{'Content-Type':'application/json'}});}).catch(function(){return r;});});};
  nf.tcSMN=1;window.fetch=nf;})();
/* Tablero Ciudadano de Corrientes: carga de datos, menú, instalación y reportes */
(function(){
  'use strict';
  var EMAIL='tablerocorrientes@gmail.com';
  /* 1. Carga de datos: llena los bloques JSON y luego ejecuta el código de la página */
  function cargarDatos(){
    var bloques=[].slice.call(document.querySelectorAll('script[type="application/json"][data-src]'));
    var v=Math.floor(Date.now()/60000);
    return Promise.all(bloques.map(function(b){
      return fetch(b.getAttribute('data-src')+'?v='+v,{cache:'no-cache'})
        .then(function(r){if(!r.ok)throw new Error(r.status);return r.text();})
        .then(function(tx){b.textContent=tx;})
        .catch(function(){b.textContent='{}';});
    }));
  }
  /* 1 bis. Alertas del SMN leídas desde Corrientes (tarea F): si son más recientes que el pronóstico publicado, reemplazan a las del SMN */
  function fusionarSMN(){
    return Promise.resolve();/* reemplazada por la combinación al leer data/pron.json (arriba) */
    var el=document.getElementById('pron-data');if(!el)return Promise.resolve();
    return fetch('/data/fuentes/smn_alertas_local.json?v='+Math.floor(Date.now()/60000),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).then(function(L){
      if(!L||!L.consultado_iso||!/alertas/.test(String(L.resultado||'')))return;var P;try{P=JSON.parse(el.textContent)||{};}catch(e){return;}
      var pa=/(\d{2})\/(\d{2})\/(\d{4}),?\s*(\d{1,2}):(\d{2})/.exec(P.actualizado||''),tP=pa?Date.parse(pa[3]+'-'+pa[2]+'-'+pa[1]+'T'+String(pa[4]).padStart(2,'0')+':'+pa[5]+':00-03:00'):0,tL=Date.parse(L.consultado_iso);
      /* aunque el pronóstico sea más reciente, se suma el texto oficial de cada alerta (ráfagas, granizo) desde la lectura del SMN */
      var iso0=function(x){var m=/(\d{2})\/(\d{2})\/(\d{4}),?\s*(\d{1,2}):(\d{2})/.exec(x||'');return m?m[3]+'-'+m[2]+'-'+m[1]+'T'+String(m[4]).padStart(2,'0')+':'+m[5]:'';};
      if(!(tL>tP)){var cam=false;(P.smn||[]).forEach(function(p){if(p.texto||!p.nivel)return;var k=String(p.desde_iso||'').slice(0,16);(L.alertas||[]).forEach(function(a){if(!p.texto&&String(a.nivel).toLowerCase()===String(p.nivel).toLowerCase()&&iso0(a.desde)===k&&a.texto){p.texto=a.texto;cam=true;}});});if(cam)el.textContent=JSON.stringify(P);return;}
      var iso=function(s){var m=/(\d{2})\/(\d{2})\/(\d{4}),?\s*(\d{1,2}):(\d{2})/.exec(s||'');return m?m[3]+'-'+m[2]+'-'+m[1]+'T'+String(m[4]).padStart(2,'0')+':'+m[5]+':00-03:00':null;};
      var nuevas=(L.alertas||[]).filter(function(a){return a.nivel;}).map(function(a){return {nivel:String(a.nivel).toLowerCase(),fenomeno:a.fenomeno||'tormenta',zonas:[].concat(a.zonas||'Corrientes'),desde_iso:iso(a.desde),hasta_iso:iso(a.hasta),aviso:a.texto||'',rango_mm:a.rango_mm||null,incluye_corrientes:true,origen:'Servicio Meteorológico Nacional, página de alertas (emisión '+(a.emision||'')+', leída a las '+(L.consultado||'')+')'};});
      P.smn=(P.smn||[]).filter(function(a){return !/^Servicio Meteorol/.test(String(a.origen||''));}).concat(nuevas);P.smn_local=L.consultado;
      el.textContent=JSON.stringify(P);
    }).catch(function(){});
  }
  function ejecutarPagina(){
    var m=document.getElementById('main-js');if(!m)return;
    var s=document.createElement('script');s.textContent=m.textContent;document.body.appendChild(s);
  }
  /* 2. Menú común */
  var css='#tc-nav{position:sticky;top:env(safe-area-inset-top,0px);z-index:50;background:#0c3f52;color:#fff;font-family:Archivo,system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.2)}'+
  '#tc-nav .in{max-width:760px;margin:0 auto;display:flex;align-items:center;gap:4px;padding:6px 10px;overflow-x:auto;scrollbar-width:none}'+
  '#tc-nav a,#tc-nav button{flex:none;color:#fff;text-decoration:none;font:700 .82rem Archivo,system-ui,sans-serif;padding:7px 10px;border-radius:999px;border:0;background:transparent;cursor:pointer;white-space:nowrap}'+
  '#tc-nav a[aria-current=page]{background:#fff;color:#0c3f52}'+
  '#tc-nav .brand{font-weight:800;margin-right:4px;padding-left:2px;white-space:nowrap;flex:none}'+
  '#tc-nav .inst{background:#f29c38;color:#2a1600}#tc-nav a.sim{border:1.5px solid #5ec8e5;background:rgba(94,200,229,.16);line-height:1.05;padding:3px 10px 4px;text-align:center}#tc-nav a.sim small{display:block;font-size:.56rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#9fe3f5}#tc-nav a.sim[aria-current=page]{background:#fff;border-color:#fff}#tc-nav a.sim[aria-current=page] small{color:#1f6f8b}@media(max-width:480px){#tc-nav .brand{display:none}}'+
  '.tc-card{font-family:Archivo,system-ui,sans-serif;max-width:760px;margin:12px auto;border-radius:18px;padding:16px;box-sizing:border-box}'+
  '#tc-inst{background:linear-gradient(135deg,#0c3f52,#1f6f8b);color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.18);margin:12px}'+
  '#tc-inst h2{margin:0 0 6px;font-size:1.15rem;letter-spacing:.02em}#tc-inst p{margin:0 0 10px;font-size:.9rem;line-height:1.4}'+
  '#tc-inst .b{display:flex;gap:8px;flex-wrap:wrap}#tc-inst button{font:800 .9rem Archivo,system-ui,sans-serif;border:0;border-radius:999px;padding:10px 16px;cursor:pointer}'+
  '#tc-inst .si{background:#fff;color:#0c3f52}#tc-inst .no{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)}'+
  '.tc-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'+
  '.tc-more{display:inline-block;border:0;background:none;color:#1f6f8b;font:800 .8rem Archivo,system-ui,sans-serif;padding:2px 0 6px;cursor:pointer}'+
  '#tc-reset{position:fixed;right:12px;bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:60;border:0;border-radius:999px;padding:11px 16px;background:#0c3f52;color:#fff;font:800 .88rem Archivo,system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer}#tc-reset[hidden]{display:none}'+
  '.ag{border-radius:18px;padding:14px 16px;margin:10px 0;box-shadow:0 6px 20px rgba(0,0,0,.25);text-align:left}.ag{animation:agP 1.4s ease-in-out infinite}.ag-amarillo{animation-name:agPa}.ag-t{animation:agT 1.1s ease-in-out infinite}'+
  '.ag-t{font:900 2rem/1.05 Archivo,system-ui,sans-serif;letter-spacing:.01em}.ag-s{font-weight:900;font-size:1rem;margin:4px 0 8px;letter-spacing:.03em}.ag-r{font-size:1rem;margin-top:6px;line-height:1.35}'+
  '.agc-res{margin-top:8px}.agc-r{background:rgba(255,255,255,.95);color:#1d2a30;border-left:6px solid;border-radius:10px;padding:7px 10px;margin-top:6px;font-size:.88rem;line-height:1.35}.agc-rh{font-size:.8rem;color:#45555c}.agc-mas{margin-top:8px}.agc-mas>summary{list-style:none;cursor:pointer;text-align:center;font-weight:800;font-size:.92rem;background:rgba(0,0,0,.22);color:#fff;border-radius:12px;padding:10px}.agc-mas>summary::-webkit-details-marker{display:none}.agc-mas[open]>summary{margin-bottom:4px}'+
  '.ag-k{margin-top:10px;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.18);font-size:1.05rem;font-weight:700;line-height:1.35}.ag-big{font-size:1.3rem;font-weight:800;line-height:1.3;margin-top:8px}.ag-xl{font-size:1.7rem;font-weight:900;line-height:1.2;margin-top:10px;background:rgba(0,0,0,.16);border-radius:12px;padding:8px 10px}.ag-ll .tcgl-g svg{min-height:230px}.ag-hr{margin-top:10px;background:rgba(255,255,255,.95);color:#13262d;border-radius:14px;padding:10px 12px;font-size:1.05rem;line-height:1.35}.ag-hr .t{font-weight:900;font-size:1.15rem;margin-bottom:4px}.ag-hr div{margin-top:4px}.ag-hr small{display:block;margin-top:6px;font-size:.78rem;color:#4a5d64}.ag-of{margin-top:8px}.ag-of p{margin:4px 0 0;font-size:.92rem;line-height:1.4}.ag-ll{background:var(--card,#fff);color:var(--ink,#13262d);border-radius:14px;padding:10px;margin-top:12px;animation:none!important}.ag-ll:empty{display:none}.ag-d{margin-top:10px}.ag-d>summary{cursor:pointer;display:inline-block;font-weight:800;font-size:.95rem;border:2px solid currentColor;border-radius:999px;padding:6px 14px;list-style:none}.ag-d>summary::-webkit-details-marker{display:none}.agc-zona{font-size:1rem!important;font-weight:800!important;opacity:1!important;margin-bottom:6px!important}.agc-zchip{display:inline-block;background:#13262d;color:#fff;padding:3px 10px;border-radius:9px;font-size:1.02rem;margin-left:2px}.agc-zn2{font-size:.98rem;line-height:1.35;margin-top:6px;padding:6px 8px;border-radius:9px;background:#eef3f5}.agc-cap{display:inline-block;background:#0c3f52;color:#fff;font-size:.78rem;font-weight:900;padding:1px 7px;border-radius:6px;margin-right:3px;vertical-align:1px}.agc-l1{font-size:1.1rem!important}.agc-cz{font-size:1rem!important}.agc-sel{font-size:1.02rem!important;padding:9px 10px!important}.agc-box{padding:14px 14px 12px;border-radius:18px;margin:12px 0;box-shadow:0 6px 18px rgba(0,0,0,.18)}.agc-zona{font-size:.86rem;font-weight:600;opacity:.92;margin-bottom:4px}.agc-tit{font-size:1.25rem;font-weight:900;line-height:1.2;margin:2px 0 10px}.agc{background:rgba(255,255,255,.92);color:#13262d;border-left:7px solid;border-radius:12px;padding:10px 12px;margin:8px 0}.agc-l1{font-size:1.02rem}.agc-nv{display:inline-block;font-size:.72rem;font-weight:900;letter-spacing:.04em;padding:2px 8px;border-radius:6px;vertical-align:1px}.agc-donde{font-size:.78rem;color:#5b6d74}.agc-l2{font-size:.95rem;margin-top:5px;line-height:1.35}.agc-ch{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}.agc-ch span{background:#eef3f5;border-radius:999px;padding:3px 9px;font-size:.84rem;font-weight:700}.agc-d{margin-top:7px}.agc-d>summary{cursor:pointer;font-size:.85rem;font-weight:800;color:#0c3f52;list-style:none}.agc-d>summary::-webkit-details-marker{display:none}.agc-d p{font-size:.84rem;margin:6px 0;line-height:1.4}.agc-f{color:#5b6d74}.agc-k{font-size:.86rem;font-weight:700;margin:8px 2px 4px}.agc-cz{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px;padding:9px 10px;border-radius:12px;background:rgba(0,0,0,.12);font-weight:800;font-size:.92rem}.agc-sel{flex:1;min-width:160px;padding:7px 8px;border-radius:9px;border:0;font:inherit;font-weight:700}.ag-todas>summary.ag-btn{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;margin:10px 0 6px;padding:12px 14px;border:0;border-radius:14px;background:#13262d;color:#fff;font-size:1.05rem;font-weight:900;box-shadow:0 4px 14px rgba(0,0,0,.25)}.ag-btn small{display:block;font-size:.75rem;font-weight:600;opacity:.85;margin-top:2px}.ag-btn .ag-n{display:inline-block;min-width:24px;padding:1px 8px;margin-left:4px;border-radius:999px;background:#ffd27a;color:#13262d;text-align:center}.ag-pul{width:12px;height:12px;border-radius:50%;background:#ff5a36;box-shadow:0 0 0 0 rgba(255,90,54,.7);animation:agPul 1.6s infinite;flex:none}@keyframes agPul{0%{box-shadow:0 0 0 0 rgba(255,90,54,.7)}70%{box-shadow:0 0 0 12px rgba(255,90,54,0)}100%{box-shadow:0 0 0 0 rgba(255,90,54,0)}}.ag-todas .ag-of{background:rgba(255,255,255,.45);border-left:5px solid rgba(0,0,0,.35);border-radius:10px;padding:8px 10px;margin:8px 0}.ag-todas[open] .ag-fl{transform:rotate(180deg)}.ag-fl{transition:transform .2s;font-size:1.2rem}.ag-d[open]>summary{margin-bottom:4px}.ag-o{margin:8px 0 0;padding-left:18px;font-size:.88rem}.ag-f{margin-top:8px;font-size:.72rem;opacity:.85}'+
  '.ag-ini small,.ag-r small{display:block;font-size:.72rem;opacity:.85;margin-top:2px}.ag-z{margin:10px 0;padding:10px 12px;border-radius:14px;background:var(--card,#fff);border:1px solid var(--line,#ccd);font-size:.86rem}.ag-zr{border-left:5px solid;padding:6px 8px;margin-top:8px;border-radius:6px;background:rgba(0,0,0,.03)}'+
  '.tc-amp{display:inline-block;margin:6px 0 4px;padding:4px 10px;border-radius:999px;background:#ffd27a;color:#2b1d00;font:800 .76rem Archivo,system-ui,sans-serif;animation:tcAmp 1.6s ease-in-out infinite}@keyframes tcAmp{50%{opacity:.45;transform:scale(.97)}}@media (prefers-reduced-motion:reduce){.tc-amp{animation:none}}'+
  '.ag-h{display:flex;align-items:flex-end;gap:2px;height:36px;margin-top:6px}.ag-h i{flex:1;background:currentColor;opacity:.85;border-radius:2px 2px 0 0}.ag-hx{display:flex;justify-content:space-between;font-size:.66rem;opacity:.8}'+
  '@keyframes agPa{0%,100%{box-shadow:0 0 0 0 rgba(246,213,92,.9)}50%{box-shadow:0 0 0 12px rgba(246,213,92,0)}}@keyframes agT{0%,100%{opacity:1}50%{opacity:.35}}@media (prefers-reduced-motion:reduce){.ag,.ag-t{animation:none}}'+
  '@keyframes agP{0%,100%{box-shadow:0 0 0 0 rgba(239,125,18,.8)}50%{box-shadow:0 0 0 10px rgba(239,125,18,0)}}'+
  '#tc-inst{margin:8px 12px!important;padding:8px!important}'+
  '#tc-inst .tc-blink{cursor:pointer;list-style:none;display:flex;gap:10px;align-items:center;background:linear-gradient(90deg,#ff9f1c,#ffcf4a);color:#2a1600;border-radius:14px;padding:10px 12px;animation:tcPulso 1.6s ease-in-out infinite}'+
  '#tc-inst .tc-blink b{display:block;font-size:.92rem;letter-spacing:.02em}#tc-inst .tc-blink small{display:block;font-size:.78rem;opacity:1}'+
  '#tc-inst .tc-blink .ic{font-size:1.8rem;line-height:1;animation:tcTit 1s steps(2,start) infinite}#tc-inst .tc-blink .fl{margin-left:auto;font-weight:900;font-size:1.4rem}'+
  '#tc-inst-d[open] .tc-blink{animation:none}#tc-inst-d[open] .tc-blink .fl{transform:rotate(90deg)}'+
  '@keyframes tcPulso{0%,100%{box-shadow:0 0 0 0 rgba(255,159,28,.85);filter:brightness(1)}50%{box-shadow:0 0 0 8px rgba(255,159,28,0);filter:brightness(1.12)}}'+
  '@keyframes tcTit{to{visibility:hidden}}'+
  '#tc-inst .tc-dev .si{display:block;width:100%;box-sizing:border-box;margin:6px 0 2px;background:#0c3f52;color:#fff}#tc-inst .tc-msg{font-size:.8rem;color:#13262d;margin:4px 0 0}#tc-inst .tc-msg:empty{display:none}'+
  '#tc-inst summary::after,#tc-inst summary::before{content:none!important}'+
  '#tc-inst-d{background:transparent!important;border:0!important;padding:0!important;margin:0!important;box-shadow:none!important;color:#fff}#tc-inst .tc-dev{color:#13262d}#tc-inst .tc-dev p{color:#4a5b61;font-size:.8rem;margin:0 0 4px}#tc-inst summary::-webkit-details-marker{display:none}#tc-inst small{opacity:.9}#tc-inst .si{margin-top:4px}'+
  '#tc-inst ol{margin:6px 0 10px;padding-left:20px;font-size:.88rem;line-height:1.5}'+
  '#tc-rep{background:#f6f8f8;color:#13262d;border:1px solid #c6d2d5;margin:16px 12px 24px}'+
  '#tc-rep h2{margin:0 0 4px;font-size:1.15rem}#tc-rep .av{background:#fde7e5;border:1px solid #d64545;border-radius:10px;padding:8px 10px;font-size:.84rem;margin:8px 0 12px}'+
  '#tc-rep label{display:block;font-size:.84rem;font-weight:700;margin:10px 0 4px}#tc-rep input,#tc-rep select,#tc-rep textarea{width:100%;box-sizing:border-box;font:inherit;font-size:.95rem;padding:9px 10px;border:1px solid #9fb2b8;border-radius:10px;background:#fff;color:#13262d}'+
  '#tc-rep textarea{min-height:90px}#tc-rep .ck{display:flex;gap:8px;align-items:flex-start;font-weight:400}#tc-rep .ck input{width:auto;margin-top:3px}'+
  '#tc-rep .env{margin-top:14px;font:800 1rem Archivo,system-ui,sans-serif;border:0;border-radius:999px;padding:12px 18px;background:#1f6f8b;color:#fff;cursor:pointer}'+
  '#tc-rep .s{font-size:.78rem;color:#4a5d64;margin:8px 0 0}'+
  '#tc-rep .geo{display:block;width:100%;margin-top:10px;font:700 .92rem Archivo,system-ui,sans-serif;border:1.5px dashed #1f6f8b;border-radius:12px;padding:10px;background:transparent;color:inherit;cursor:pointer}'+
  '#tc-prog{height:10px;border-radius:999px;background:#d7e2e5;overflow:hidden;margin:10px 0 0}#tc-prog[hidden]{display:none}#tc-prog i{display:block;height:100%;width:0;background:#f0a020;transition:width .4s}'+
  '.tc-dos{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:480px){.tc-dos{grid-template-columns:1fr}}.tc-op{border:2px solid #f0a020;background:#fff8ea;border-radius:14px;padding:12px;text-align:left;cursor:pointer;font:inherit;color:#13262d}.tc-op b{display:block;font-size:1.05rem}.tc-op small{display:block;font-size:.8rem;color:#55666c;margin-top:2px}.tc-op[data-m=consulta]{border-color:#1f6f8b;background:#eaf4f8}.tc-dp{margin-top:6px}#tc-abrir.tc-dos{background:none!important;padding:0!important;box-shadow:none!important;animation:none!important;border:0!important;width:auto!important}.tc-dp summary{cursor:pointer;font-size:.82rem;font-weight:700;color:#1f6f8b}'+
  '#tc-rep{border:3px solid #f0a020!important;box-shadow:0 8px 24px rgba(240,160,32,.25)}#tc-rep .rk{font-size:.72rem;font-weight:900;letter-spacing:.14em;color:#b86e00}#tc-rep h2{font-size:1.35rem!important}#tc-rep .ld{margin:4px 0 8px;font-size:.95rem;line-height:1.45}#tc-rep .vt{list-style:none;margin:0 0 4px;padding:0;display:grid;gap:5px;font-size:.88rem}#tc-rep #tc-abrir{display:block;width:100%;font-size:1.08rem;padding:14px 18px;background:#f0a020;color:#2b1d00}'+
  '#tc-rep .cer{display:block;margin:10px 0 0 auto;font:700 .85rem Archivo,system-ui,sans-serif;border:1px solid #9fb2b8;border-radius:999px;padding:6px 14px;background:transparent;color:inherit;cursor:pointer}#tc-toast{position:fixed;left:50%;top:calc(14px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:9998;background:#2f9e5b;color:#fff;font:800 .95rem Archivo,system-ui,sans-serif;border-radius:14px;padding:12px 18px;box-shadow:0 8px 24px rgba(0,0,0,.3);max-width:calc(100vw - 24px);text-align:center;transition:opacity .4s}'+
  '#tc-aler-est{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 12px 0;padding:10px 12px;border-radius:16px;font:400 .85rem/1.3 Archivo,system-ui,sans-serif}#tc-aler-est.on{background:#e3f4ea;color:#13262d;border:2px solid #2f9e5b;box-shadow:0 3px 10px rgba(47,158,91,.25)}#tc-aler-est .tx{flex:1 1 calc(100% - 50px)!important}#tc-aler-est.on button{flex:1 1 40%}#tc-aler-est .tc-zn{display:inline-block;background:#2f9e5b;color:#fff;padding:1px 8px;border-radius:7px;margin-top:2px}#tc-aler-est.off{background:#fff4dd;color:#2b1d00;border:2px solid #f0a020}#tc-aler-est .ic{font-size:1.5rem}#tc-aler-est .tx{flex:1;min-width:0}#tc-aler-est b{display:block;font-size:.92rem}#tc-aler-est small{display:block;font-size:.76rem;opacity:.85}#tc-aler-est button{flex:none;font:800 .8rem Archivo,system-ui,sans-serif;border:0;border-radius:999px;padding:8px 11px;background:#1f6f8b;color:#fff;cursor:pointer}#tc-aler-est button.b2{background:transparent;color:inherit;border:1px solid currentColor}@media (prefers-color-scheme:dark){#tc-aler-est.on{background:#123222;color:#e8f0f2}#tc-aler-est.off{background:#3a2c10;color:#f3e6c8}}'+
  '#tc-push{position:fixed;inset:0;z-index:9997;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center;padding:12px}@media(min-width:620px){#tc-push{align-items:center}}#tc-push .cx{background:#f6f8f8;color:#13262d;border-radius:20px;padding:16px;width:100%;max-width:520px;max-height:90vh;overflow:auto;font:400 .92rem/1.45 Archivo,system-ui,sans-serif;border:3px solid #1f6f8b}#tc-push h2{margin:0 0 6px;font-size:1.25rem}#tc-push p{margin:0 0 10px}#tc-push label{display:block;font-weight:700;margin:8px 0 4px}#tc-push select{width:100%;font:inherit;padding:9px 10px;border:1px solid #9fb2b8;border-radius:10px;background:#fff;color:#13262d}#tc-push fieldset{border:1px solid #c6d2d5;border-radius:12px;margin:10px 0;padding:6px 10px}#tc-push legend{font-weight:700;padding:0 4px}#tc-push .ck{display:flex;gap:8px;align-items:flex-start;font-weight:400}#tc-push .ck input{margin-top:4px}#tc-push .pri{display:block;width:100%;margin-top:8px;font:800 1.02rem Archivo,system-ui,sans-serif;border:0;border-radius:999px;padding:13px;background:#1f6f8b;color:#fff;cursor:pointer}#tc-push .sec2{display:block;width:100%;margin-top:8px;font:700 .92rem Archivo,system-ui,sans-serif;border:1px solid #9fb2b8;border-radius:999px;padding:10px;background:transparent;color:inherit;cursor:pointer}#tc-push .sec2[hidden]{display:none}#tc-push .nota{background:#fff4dd;border:1px solid #f0a020;border-radius:12px;padding:10px;margin:6px 0}#tc-push .av-i{position:relative;border:1px solid #c6d2d5;border-radius:14px;padding:10px 12px;margin:8px 0;background:#fff}#tc-push .av-i.nv{border:2px solid #f0a020}#tc-push .av-i b{display:block;font-size:.98rem;padding-right:56px}#tc-push .av-i small{display:block;color:#4a5d64;font-size:.75rem;margin:2px 0 4px}#tc-push .av-i p{margin:0 0 6px;font-size:.88rem}#tc-push .av-i .ir{font:800 .82rem Archivo,system-ui,sans-serif;border:0;border-radius:999px;padding:7px 12px;background:#1f6f8b;color:#fff;cursor:pointer}#tc-push .nvk{position:absolute;right:10px;top:10px;background:#f0a020;color:#2b1d00;font-size:.65rem;font-weight:900;border-radius:999px;padding:2px 7px}@media (prefers-color-scheme:dark){#tc-push .av-i{background:#0f1c21;border-color:#2c444d}#tc-push .av-i small{color:#a9bcc2}}#tc-push .msg{font-weight:700;margin:8px 0 0}#tc-push .ley{font-size:.76rem;color:#4a5d64;margin:8px 0 0}@media (prefers-color-scheme:dark){#tc-push .cx{background:#16252b;color:#e8f0f2}#tc-push select{background:#0f1c21;color:#e8f0f2;border-color:#3b5862}#tc-push .nota{background:#3a2c10}#tc-push .ley{color:#a9bcc2}}'+
  '#tc-flot{position:fixed;left:12px;bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:60;border:0;border-radius:999px;padding:11px 16px;background:#f0a020;color:#2b1d00;font:800 .9rem Archivo,system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer;display:flex;align-items:center;gap:8px;text-align:left;line-height:1.15;padding:8px 15px}#tc-flot small{display:block;font-weight:600;font-size:.74rem;margin-top:2px}#tc-flot[hidden]{display:none}'+
  '@media (prefers-color-scheme:dark){#tc-rep .rk{color:#ffc24d}}'+
  '@media (prefers-color-scheme:dark){#tc-rep{background:#16252b;color:#e8f0f2;border-color:#2c444d}#tc-rep input,#tc-rep select,#tc-rep textarea{background:#0f1c21;color:#e8f0f2;border-color:#3b5862}#tc-rep .s{color:#a9bcc2}#tc-rep .av{background:#3a1d1d;border-color:#d64545}}'+
  '#tc-aler-est .tc-son,.tc-sonb .tc-son{border:0!important;border-radius:999px!important;padding:6px 12px!important;font:800 .82rem Archivo,system-ui,sans-serif!important;cursor:pointer;white-space:nowrap;margin-right:6px;flex:0 0 auto}#tc-aler-est .tc-son.on,.tc-sonb .tc-son.on{background:#2e7d32!important;color:#fff!important}#tc-aler-est .tc-son.off,.tc-sonb .tc-son.off{background:#9e9e9e!important;color:#222!important;opacity:.85}'+
  '#tc-son-pan{position:fixed;top:56px;left:10px;z-index:2147483000;background:#fff;color:#1a1a1a;border-radius:14px;padding:12px;box-shadow:0 8px 24px rgba(0,0,0,.35);max-width:290px;font:400 .95rem Archivo,system-ui,sans-serif}#tc-son-pan button{display:block;width:100%;text-align:left;margin:4px 0;padding:9px 10px;border-radius:10px;border:1px solid #cfd8dc;background:#f5f7f8;font:700 .92rem Archivo,system-ui,sans-serif;cursor:pointer}#tc-son-pan button.act{background:#e8f5e9;border-color:#2e7d32}@media (prefers-color-scheme:dark){#tc-son-pan{background:#16252b;color:#e8f0f2}#tc-son-pan button{background:#0f1c21;color:#e8f0f2;border-color:#3b5862}#tc-son-pan button.act{background:#1b3a20}}'+
  '#tc-foot{text-align:center;font:400 .76rem Archivo,system-ui,sans-serif;color:#7d8e94;margin:0 12px 28px}';
  function estilo(){var s=document.createElement('style');s.textContent=css;document.head.appendChild(s);}
  var path=location.pathname.replace(/index\.html$/,'');
  function menu(){
    var items=[['/','Tablero'],['/barrio/','Mi barrio',1],['/provincia/','Mi localidad',1],['/#estRios','¿Cuánto crece?',1],['/#capRep','Represas',1],['/#capSat','Satélites',1]];
    var n=document.createElement('nav');n.id='tc-nav';n.setAttribute('aria-label','Menú principal');
    n.innerHTML='<div class="in"><span class="brand">Tablero Ctes</span>'+items.map(function(i){return '<a href="'+i[0]+'"'+(i[2]?' class="sim"':'')+(path===i[0]?' aria-current="page"':'')+'>'+(i[2]?'<small>Simulador</small>':'')+i[1]+'</a>';}).join('')+'<a href="#tc-rep">Reportar</a><button class="inst" id="tc-inst-btn" type="button">📲 Instalar</button></div>';

    document.body.insertBefore(n,document.body.firstChild);
  }
  /* 3. Aviso de instalación */
  var ua=navigator.userAgent||'',dPrompt=null;
  var esIOS=/iphone|ipad|ipod/i.test(ua),inApp=/FBAN|FBAV|Instagram|FB_IAB|Line\//i.test(ua);
  try{if(/[?&]app=1/.test(location.search))sessionStorage.setItem('tc-app','1');}catch(e){}
  var instalada=['standalone','fullscreen','minimal-ui','window-controls-overlay'].some(function(m){return window.matchMedia('(display-mode: '+m+')').matches;})||navigator.standalone===true||(function(){try{return sessionStorage.getItem('tc-app')==='1';}catch(e){return false;}})();
  if(instalada)document.documentElement.classList.add('tc-app');
  function ocultadoReciente(){try{var t=+localStorage.getItem('tc-inst-no2');return t&&Date.now()-t<7*864e5;}catch(e){return false;}}
  var esAnd=/android/i.test(ua),esWin=/windows/i.test(ua),esMac=/macintosh/i.test(ua)&&!('ontouchend' in document);
  var SITIO='https://tablerocorrientes.github.io/';
  function accion(k,m){
    var es=k==='fb'?inApp:inApp?false:k==='and'?esAnd:k==='ios'?esIOS:(esWin||esMac||(!esAnd&&!esIOS));
    if(!es){
      var enl=SITIO+'#instalar';
      if(navigator.share&&(esAnd||esIOS)){navigator.share({title:'Tablero Ciudadano de Corrientes',text:'Cómo instalar el tablero',url:enl}).catch(function(){});}
      else{try{navigator.clipboard.writeText(enl).catch(function(){});}catch(e){}}
      m.innerHTML='Este botón funciona desde ese dispositivo. Abrí allí <b>'+enl.replace('https://','')+'</b> y tocá el botón nuevamente.';return;}
    if(instalada&&k!=='fb'){m.textContent='El tablero ya está instalado en este dispositivo. Lo encontrás entre tus aplicaciones.';return;}
    if(k==='and'||k==='win'){
      if(dPrompt){var dp=dPrompt;dPrompt=null;dp.prompt();dp.userChoice.then(function(c){m.textContent=c&&c.outcome==='accepted'?'Listo, el tablero quedó instalado.':'Instalación cancelada. Podés volver a intentarlo recargando la página.';});return;}
      if(k==='win'&&esMac&&!/chrome|edg/i.test(ua)){m.innerHTML='En Safari usá el menú <b>Archivo</b>, <b>"Agregar al Dock"</b>.';return;}
      m.innerHTML='Su navegador no abrió la ventana de instalación. Usá el menú <b>⋮</b> y elegí <b>"Instalar aplicación"</b>. Si no aparece esa opción, es posible que ya lo tenga instalado.';return;}
    if(k==='ios'){
      if(navigator.share){navigator.share({title:'Tablero Ciudadano de Corrientes',url:SITIO}).catch(function(){});}
      m.innerHTML='En el menú que se abre, deslizá hacia abajo, elegí <b>"Agregar a inicio"</b> y luego <b>"Agregar"</b>.';return;}
    if(k==='fb'){
      if(esIOS)location.href='x-safari-'+SITIO+'?alertas=1';
      else if(esAnd)location.href='intent://tablerocorrientes.github.io/?alertas=1#Intent;scheme=https;package=com.android.chrome;end';
      m.innerHTML='Si no se abrió, tocá los <b>tres puntos</b> y elegí <b>"Abrir en el navegador"</b>.';}
  }
  function aviso(forzar){
    if(instalada&&!forzar)return;
    var g=document.getElementById('tc-inst');
    if(!g){
      g=document.createElement('section');g.id='tc-inst';g.className='tc-card';
      var P={
        and:['🤖 Android','<ol><li>Abrí <b>tablerocorrientes.github.io</b> en <b>Chrome</b>.</li><li>Tocá los <b>tres puntos ⋮</b>, arriba a la derecha.</li><li>Elegí <b>"Instalar aplicación"</b> o <b>"Agregar a la pantalla principal"</b>.</li><li>Confirmá con <b>"Instalar"</b>. El ícono del tablero aparece junto a sus aplicaciones.</li></ol><p class="s">En Samsung Internet: menú ☰, <b>"Agregar página a"</b>, <b>"Pantalla de inicio"</b>.</p>'],
        ios:['🍎 iPhone y iPad','<ol><li>Abrí <b>tablerocorrientes.github.io</b> en <b>Safari</b>.</li><li>Tocá el botón <b>Compartir</b>, el cuadrado con la flecha hacia arriba, abajo de la pantalla.</li><li>Deslizá hacia abajo y elegí <b>"Agregar a inicio"</b> (o "Agregar a pantalla de inicio").</li><li>Tocá <b>"Agregar"</b>, arriba a la derecha. El ícono queda en su pantalla de inicio.</li></ol>'],
        win:['💻 Windows y Mac','<ol><li>Abrí <b>tablerocorrientes.github.io</b> en <b>Chrome</b> o <b>Edge</b>.</li><li>En Chrome, tocá el ícono de <b>instalar</b> (pantalla con flecha) a la derecha de la barra de direcciones, o el menú <b>⋮</b>, <b>"Transmitir, guardar y compartir"</b>, <b>"Instalar página como aplicación"</b>.</li><li>En Edge, menú <b>…</b>, <b>"Aplicaciones"</b>, <b>"Instalar este sitio como una aplicación"</b>.</li><li>Confirmá con <b>"Instalar"</b>. Queda en el menú Inicio y podés anclarlo a la barra de tareas.</li></ol><p class="s">En Mac con Safari: menú <b>Archivo</b>, <b>"Agregar al Dock"</b>.</p>'],
        fb:['📘 Si lo abrió desde Facebook o Instagram','<ol><li>Desde el navegador interno de Facebook o Instagram no se puede instalar.</li><li>Tocá los <b>tres puntos</b>, arriba a la derecha.</li><li>Elegí <b>"Abrir en el navegador"</b> (Chrome o Safari) y seguí los pasos de tu dispositivo.</li></ol>']};
      var BT={and:'📥 Instalar ahora en Android',ios:'📤 Abrir "Compartir" para agregar a inicio',win:'📥 Instalar ahora en la computadora',fb:'🌐 Abrir en el navegador'};
      var mio=inApp?'fb':esIOS?'ios':esAnd?'and':(esWin||esMac)?'win':'and';
      var orden=[mio].concat(['and','ios','win','fb'].filter(function(k){return k!==mio;}));
      g.innerHTML='<details id="tc-inst-d">'+(inApp?'<summary class="tc-blink" id="tc-fb-sum"><span class="ic">🌐</span><span><b>ESTÁS VIENDO EL TABLERO DENTRO DE '+(/Instagram/i.test(ua)?'INSTAGRAM':'FACEBOOK')+'</b><small>Acá no funcionan las alertas ni la aplicación instalada. Tocá acá para abrirlo en '+(esIOS?'Safari':'Chrome o en tu tablero instalado')+'.</small></span><span class="fl">›</span></summary>':'<summary class="tc-blink"><span class="ic">📲</span><span><b>INSTALÁ EL TABLERO EN TU CELULAR O COMPUTADORA</b><small>Gratis, sin tienda de aplicaciones. Tocá acá y seguí el paso a paso.</small></span><span class="fl">›</span></summary>')+
        '<div id="tc-inst-ya" style="margin:10px 0 0"></div>'+
        orden.map(function(k,i){return '<details class="tc-dev"'+(i===0?' open':'')+' style="margin-top:8px;border:1px solid #c9d8de;border-radius:12px;padding:8px 10px;background:#fff"><summary style="cursor:pointer;font-weight:800">'+P[k][0]+(i===0?' <small style="font-weight:600;color:#2f9e5b">(tu dispositivo)</small>':'')+'</summary>'+P[k][1]+'<button class="si tc-act" type="button" data-k="'+k+'">'+BT[k]+'</button><p class="tc-msg" role="status"></p></details>';}).join('')+
        '<p class="s" style="margin-top:8px">Una vez instalado, se abre con un toque como cualquier aplicación y se actualiza solo.</p></details>';
      var nav=document.getElementById('tc-nav');nav.parentNode.insertBefore(g,nav.nextSibling);
      [].forEach.call(g.querySelectorAll('.tc-act'),function(b){b.onclick=function(){accion(b.dataset.k,b.nextElementSibling);};});
    }
    var ya=document.getElementById('tc-inst-ya');
    if(ya&&dPrompt&&!esIOS&&!inApp&&!ya.firstChild){ya.innerHTML='<button class="si" id="tc-si" type="button">Instalar ahora en este dispositivo</button>';document.getElementById('tc-si').onclick=function(){dPrompt.prompt();dPrompt.userChoice.then(function(c){});};}
    if(forzar){document.getElementById('tc-inst-d').open=true;g.scrollIntoView({behavior:'smooth',block:'start'});}
  }
  function guiaInicial(){aviso(location.hash==='#instalar');}
  window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();dPrompt=e;if(document.getElementById('tc-inst'))aviso(false);});
  window.addEventListener('appinstalled',function(){instalada=true;var d=document.getElementById('tc-inst');if(d)d.remove();});
  document.addEventListener('click',function(e){var sm=e.target.closest&&e.target.closest('#tc-fb-sum');if(!sm)return;var m=document.getElementById('tc-inst-ya');if(m)setTimeout(function(){accion('fb',m);},50);});
  /* 4. Reportes ciudadanos */
  var WA24='5493794758076';/* número de WhatsApp de Vecino 24, en formato internacional sin signos (ej.: 5493794000000) */
  var TIPOS=['Calle anegada','Agua dentro de viviendas','Desagüe tapado o colapsado','Calle que se inunda siempre o corre como un tobogán','Evacuados o autoevacuados','Corte de calle o ruta','Crecida del río','Otro, vinculado a lluvias o crecida','Bache o calle rota','Luminaria apagada','Basura o microbasural','Cloaca desbordada','Obra abandonada o sin cartel','Obra pública que afecta mi casa o mi construcción','Problema con un servicio (luz, agua, transporte)','Irregularidad del Municipio (obras, servicios o faltas de control)','Irregularidad de la Provincia (obras, organismos o servicios provinciales)','Otro problema del barrio'];
  function reducir(file){return new Promise(function(ok,mal){var fr=new FileReader();fr.onerror=mal;fr.onload=function(){var im=new Image();im.onerror=mal;im.onload=function(){var M=1600,k=Math.min(1,M/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);ok(c.toDataURL('image/jpeg',0.8).split(',')[1]);};im.src=fr.result;};fr.readAsDataURL(file);});}
  function reportes(cfg,barrios,locs){
    var s=document.createElement('section');s.id='tc-rep';s.className='tc-card';
    var opts=['<option value="">Elegí tu barrio o localidad</option>'];
    opts.push('<optgroup label="Corrientes Capital"><option value="Corrientes Capital (sin barrio específico)">Corrientes Capital, no encuentro mi barrio</option></optgroup>');if(barrios.length)opts.push('<optgroup label="Barrios de Corrientes Capital">'+barrios.map(function(b){return '<option>'+b+'</option>';}).join('')+'</optgroup>');
    if(locs.length)opts.push('<optgroup label="Provincia de Corrientes">'+locs.map(function(b){return '<option>'+b+'</option>';}).join('')+'<option value="Otra localidad de Corrientes (indicada en la descripción)">Otra localidad (indicala en la descripción)</option></optgroup>');
    var URL_R=cfg.reportes_url||'';
    s.innerHTML='<div class="rk">VECINO 24 · REGISTRO CIUDADANO</div><h2>📣 ¿Qué pasa en tu barrio?</h2><p class="ld" style="margin:0 0 10px">Gratis, en un minuto y puede ser anónimo.</p>'+
      '<div id="tc-exito" class="av" role="status" hidden style="background:#e3f4ea;border-color:#2f9e5b;color:#13262d"></div>'+
      '<div class="tc-dos" id="tc-abrir"><button type="button" class="tc-op" data-m="aporte"><b>📍 Registrar un aporte</b><small>Contanos lo que ves. Queda en la bitácora ciudadana, sin respuesta.</small></button>'+
      '<button type="button" class="tc-op" data-m="consulta"><b>💬 Hacer una consulta</b><small>Te respondemos ante quién y cómo reclamar.</small></button></div>'+
      '<p class="s" style="margin:8px 0 0"><b>Temas:</b> lluvias y anegamientos, desagües, baches, luminarias, basura, cloacas, obras abandonadas o sin cartel, servicios (luz, agua, transporte) e irregularidades del Municipio o de la Provincia.</p>'+
      '<details class="tc-dp"><summary>🔒 Tus datos</summary><p class="s">Tus datos personales nunca se publican: en el tablero solo aparece un resumen. Tu caso no es público; queda guardado en tu celular y se sigue con el número que recibís al enviar. Ley 25.326 de Protección de Datos Personales.</p></details>'+
      '<div id="tc-form" hidden><button type="button" id="tc-cerrar" class="cer">Cerrar ✕</button><h3 id="tc-ftit" style="margin:4px 0 6px"></h3>'+
      '<p class="s" style="margin:0 0 6px">Emergencias: Defensa Civil <b>103</b> o <b>911</b>. Esto no es un canal oficial.</p>'+
      '<label for="tc-lu">Barrio o localidad</label><select id="tc-lu">'+opts.join('')+'</select>'+
      '<label for="tc-ti">Qué está pasando</label><select id="tc-ti"><option value="">Elegí una opción</option>'+TIPOS.map(function(t){return '<option>'+t+'</option>';}).join('')+'</select>'+
      '<label for="tc-cu">¿Cuándo pasó? (si lo dejás vacío, se toma este momento)</label><input id="tc-cu" type="datetime-local">'+
      '<label for="tc-de">Contanos qué ves y dónde</label><textarea id="tc-de" maxlength="800" placeholder="Ej.: el agua cubre la calle de vereda a vereda en Mitre y Belgrano y ya entra a algunas casas."></textarea>'+
      (URL_R?'<label for="tc-fo">Fotos (hasta 4, opcional)</label><input id="tc-fo" type="file" accept="image/*" multiple><p class="s" id="tc-fon"></p><p class="s tc-foay" id="tc-foay">¿No cargan? '+(/FBAN|FBAV|Instagram|FB_IAB/i.test(navigator.userAgent)?'Tocá los tres puntos de arriba y elegí <b>Abrir en el navegador</b>. ':'')+'Igual podés enviarlo solo con el texto.</p>':'')+
      (URL_R?'<label for="tc-vi">Video corto (opcional, uno, hasta 20 MB)</label><input id="tc-vi" type="file" accept="video/*"><p class="s" id="tc-vin"></p>':'')+
      '<p class="s" id="tc-geof" style="font-weight:700"></p><button type="button" class="geo" id="tc-geo">📍 Agregar mi ubicación actual (opcional)</button><p class="s" id="tc-geon">En el mapa se muestra aproximada.</p>'+
      '<label for="tc-al">Nombre o alias (opcional)</label><input id="tc-al" maxlength="60" placeholder="Anónimo">'+
      '<div id="tc-resp" hidden><label for="tc-rs">¿Por dónde te respondemos?</label><select id="tc-rs"><option>WhatsApp</option><option>Correo</option><option>Llamada</option></select></div>'+'<label for="tc-co" id="tc-col">Tu WhatsApp, teléfono o correo (opcional, nunca se publica)</label><input id="tc-co" maxlength="80" inputmode="text" placeholder="Ej.: 3794 123456">'+
      '<input id="tc-web" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px">'+
      '<label class="ck"><input type="checkbox" id="tc-ok"> Acepto que lo que envío se use, sin mis datos personales, para el análisis y la difusión del tablero.</label>'+
      '<button class="env" id="tc-env" type="button">'+(URL_R?'Enviar registro':'Enviar registro por correo')+'</button>'+
      '<p class="s">'+(URL_R?'':'Se abrirá tu aplicación de correo con el registro listo. ')+'Al enviar recibís un número de caso.</p><p class="s" id="tc-msg" role="status" style="font-weight:700"></p></div>';
    var slot=document.getElementById('tc-rep-slot');if(slot)slot.appendChild(s);else document.body.appendChild(s);
    var fl=document.createElement('button');fl.id='tc-flot';fl.type='button';fl.className='tc-go-rep';fl.innerHTML='<span>📣</span><span>Aporte o consulta<small>Dejá tu mensaje</small></span>';document.body.appendChild(fl);/* siempre a la vista, también al bajar */if('IntersectionObserver' in window)new IntersectionObserver(function(es){fl.hidden=es[0].isIntersecting;}).observe(s);
    var f=document.createElement('p');f.id='tc-foot';f.innerHTML='<a href="#" class="tc-wa" style="display:inline-block;margin:0 6px 8px 0;padding:8px 14px;border-radius:999px;background:#25d366;color:#fff;font-weight:800;text-decoration:none">💬 Invitar por WhatsApp</a><a href="/publicar/" style="display:inline-block;margin:0 0 8px;padding:8px 14px;border-radius:999px;background:#1877f2;color:#fff;font-weight:800;text-decoration:none">📣 Publicar el resumen del día en Facebook</a><br>Tablero Ciudadano de Corrientes, información de fuentes oficiales. Contacto: <a href="mailto:'+(cfg.email||EMAIL)+'">'+(cfg.email||EMAIL)+'</a>';document.body.appendChild(f);
    var ab=document.getElementById('tc-abrir'),fm=document.getElementById('tc-form');
    var MODO='aporte';
    function modo(m){MODO=m==='consulta'?'consulta':'aporte';var c=MODO==='consulta';document.getElementById('tc-resp').hidden=!c;
      document.getElementById('tc-ftit').textContent=c?'💬 Hacer una consulta':'📍 Registrar un aporte';var be=document.getElementById('tc-env');if(be&&URL_R)be.textContent=c?'Enviar consulta':'Enviar aporte';
      document.getElementById('tc-col').textContent=c?'Tu WhatsApp, teléfono o correo (para responderte; nunca se publica)':'Tu WhatsApp, teléfono o correo (opcional, nunca se publica)';}
    function abrir(m){if(typeof m==='string')modo(m);var ci=document.getElementById('tc-cu');if(ci){var z=new Date(Date.now()-new Date().getTimezoneOffset()*60000);ci.max=z.toISOString().slice(0,16);}fm.hidden=false;ab.hidden=true;var ex=document.getElementById('tc-exito');if(ex)ex.hidden=true;}
    function cerrar(){fm.hidden=true;ab.hidden=false;s.scrollIntoView({behavior:'smooth',block:'start'});}
    document.getElementById('tc-cerrar').onclick=cerrar;
    function irRep(){if(location.hash!=='#tc-rep')return;var nv=document.getElementById('tc-nav');window.scrollTo({top:s.getBoundingClientRect().top+window.scrollY-(nv?nv.offsetHeight:0)-8,behavior:'smooth'});}
    [].forEach.call(ab.querySelectorAll('.tc-op'),function(x){x.onclick=function(){abrir(x.dataset.m);};});modo('aporte');if(location.hash==='#tc-rep'){setTimeout(irRep,1500);setTimeout(irRep,3200);}
    window.addEventListener('hashchange',function(){if(location.hash==='#tc-rep'){setTimeout(irRep,50);}});
    var MAXV=20*1024*1024,PV=3*1024*1024,vi=document.getElementById('tc-vi');
    function mb(x){return String(Math.round(x/1048576*10)/10).replace('.',',');}
    if(vi)vi.onchange=function(){var f=vi.files[0],t=document.getElementById('tc-vin');if(!f){t.textContent='';return;}
      if(f.size>MAXV){t.innerHTML='⚠️ El video pesa '+mb(f.size)+' MB y el máximo es 20 MB. Recortalo (10 a 20 segundos suelen alcanzar) o mandá fotos.';vi.value='';return;}
      t.textContent='Video elegido: '+mb(f.size)+' MB. Con datos móviles puede tardar uno o dos minutos en subir.';};
    /* ubicación: la de la foto (metadatos GPS) o la del celular, con permiso */
    var UBI=null,UBIF=null;
    function gpsDe(file){return (file.slice(0,262144).arrayBuffer?file.slice(0,262144).arrayBuffer():Promise.reject()).then(function(buf){var v=new DataView(buf);if(v.byteLength<12||v.getUint16(0)!==0xFFD8)return null;var o=2;
      while(o<v.byteLength-10){var m=v.getUint16(o);if(m===0xFFE1&&v.getUint32(o+4)===0x45786966)return tiff(v,o+10);if((m&0xFF00)!==0xFF00)break;o+=2+v.getUint16(o+2);}return null;}).catch(function(){return null;});}
    function tiff(v,t){try{var le=v.getUint16(t)===0x4949,g16=function(p){return v.getUint16(p,le);},g32=function(p){return v.getUint32(p,le);},i0=t+g32(t+4),n=g16(i0),gp=0;
      for(var i=0;i<n;i++){var e=i0+2+i*12;if(g16(e)===0x8825)gp=t+g32(e+8);}if(!gp)return null;
      var r={},rat=function(p){return g32(p)/(g32(p+4)||1);},dms=function(p){return rat(p)+rat(p+8)/60+rat(p+16)/3600;};n=g16(gp);
      for(var j=0;j<n;j++){var f=gp+2+j*12,tg=g16(f);if(tg===1)r.la=String.fromCharCode(v.getUint8(f+8));if(tg===3)r.lo=String.fromCharCode(v.getUint8(f+8));if(tg===2)r.lat=dms(t+g32(f+8));if(tg===4)r.lon=dms(t+g32(f+8));}
      if(!isFinite(r.lat)||!isFinite(r.lon)||(!r.lat&&!r.lon))return null;return {lat:(r.la==='S'?-1:1)*r.lat,lon:(r.lo==='W'?-1:1)*r.lon,origen:'foto'};}catch(e){return null;}}
    var gb=document.getElementById('tc-geo'),gn=document.getElementById('tc-geon'),gf=document.getElementById('tc-geof');
    if(gb){if(!navigator.geolocation)gb.hidden=true;gb.onclick=function(){
      if(UBI){UBI=null;gb.textContent='📍 Agregar mi ubicación actual (opcional)';gn.textContent='Ubicación quitada.';return;}
      gn.textContent='Buscando tu ubicación… (el celular te va a pedir permiso)';
      navigator.geolocation.getCurrentPosition(function(p){UBI={lat:p.coords.latitude,lon:p.coords.longitude,precision:p.coords.accuracy,origen:'dispositivo'};gb.textContent='✕ Quitar mi ubicación';gn.textContent='✅ Ubicación agregada (precisión aproximada: '+Math.round(p.coords.accuracy)+' m).';},
        function(){gn.textContent='No se pudo obtener la ubicación. Revisá que el celular tenga la ubicación activada y el permiso para este sitio. Podés enviar el registro igual.';},{enableHighAccuracy:true,timeout:15000,maximumAge:60000});};}
    function b64(blob){return new Promise(function(ok,mal){var r=new FileReader();r.onerror=mal;r.onload=function(){ok(String(r.result).split(',')[1]||'');};r.readAsDataURL(blob);});}
    function subirVideo(f,avance){
      var id=(Date.now().toString(36)+Math.random().toString(36).slice(2,12)).toLowerCase().replace(/[^a-z0-9]/g,''),tot=Math.ceil(f.size/PV),n=0;
      function parte(i,intento){return b64(f.slice(i*PV,Math.min(f.size,(i+1)*PV))).then(function(d){
          return fetch(URL_R,{method:'POST',body:JSON.stringify({accion:'video_parte',id:id,n:i,total:tot,tam:f.size,tipo:f.type||'video/mp4',datos:d})});})
        .then(function(r){return r.json();}).then(function(j){if(!j||!j.ok)throw new Error((j&&j.error)||'error');})
        .catch(function(e){if(intento<3)return new Promise(function(ok){setTimeout(ok,2500*intento);}).then(function(){return parte(i,intento+1);});throw e;});}
      function sig(){if(n>=tot)return Promise.resolve({id:id,ext:(f.name.split('.').pop()||'mp4').toLowerCase()});avance(n,tot);return parte(n,1).then(function(){n++;return sig();});}
      return sig();
    }
    var fo=document.getElementById('tc-fo');if(fo)fo.addEventListener('change',function(){UBIF=null;if(gf)gf.textContent='';var L=[].slice.call(fo.files,0,4);var vg=function(){var con=!!UBIF;if(gb)gb.hidden=con||!navigator.geolocation;if(gn)gn.hidden=con;};vg();(function prox(i){if(i>=L.length)return;gpsDe(L[i]).then(function(g){if(g){UBIF=g;UBI=null;vg();}else prox(i+1);});})(0);});
    (function(){var f0=document.getElementById('tc-fo'),ay=document.getElementById('tc-foay');if(f0&&ay){f0.addEventListener('cancel',function(){ay.classList.add('on');});f0.addEventListener('change',function(){if(!f0.files.length)ay.classList.add('on');else ay.classList.remove('on');});}})();
    var fo=document.getElementById('tc-fo');if(fo)fo.onchange=function(){var n=fo.files.length;document.getElementById('tc-fon').textContent=n>4?'Se enviarán solo las primeras 4 fotos.':(n?n+' foto'+(n>1?'s':'')+' elegida'+(n>1?'s':'')+'.':'');};
    var b=document.getElementById('tc-env');
    b.onclick=function(){
      var g=function(i){var e=document.getElementById(i);return e?(e.value||'').trim():'';},msg=document.getElementById('tc-msg');
      if(!g('tc-lu')||!g('tc-ti')||!g('tc-de')){msg.textContent='Completá el lugar, qué está pasando y la descripción.';return;}
      if(!document.getElementById('tc-ok').checked){msg.textContent='Para enviar el reporte, marcá la autorización.';return;}
      var nf0=fo?fo.files.length:0;if(g('tc-de').length<25&&!nf0&&!b.dataset.tcAviso){b.dataset.tcAviso='1';msg.innerHTML='💬 ¡Gracias por tu aporte! Si podés, sumá un par de detalles: dónde exactamente y qué se ve (por ejemplo, si el agua cubre la calle o entra a las casas). Si no, tocá <b>Enviar registro</b> otra vez y lo mandamos así: todo aporte vale.';var de0=document.getElementById('tc-de');if(de0)de0.focus();return;}
      var cu=g('tc-cu'),cuD=cu?new Date(cu):null;if(cuD&&cuD>new Date(Date.now()+5*60000)){msg.textContent='La fecha y hora del hecho no puede ser posterior a este momento.';return;}
      var rsp=MODO==='consulta'?g('tc-rs'):'';if(rsp&&!g('tc-co')){msg.textContent='Para responderte por '+rsp+', dejanos tu número o correo.';return;}
      var datos={respuesta:rsp,nombre:g('tc-al')||'Anónimo',lugar:marcarLugar(g('tc-lu')),tipo:g('tc-ti'),descripcion:g('tc-de'),contacto:g('tc-co'),web:g('tc-web'),fecha:(cuD&&!isNaN(cuD)?cuD:new Date()).toLocaleString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+(cuD&&!isNaN(cuD)?' h (hecho)':' h'),pagina:location.pathname};
      if(!URL_R){
        var asunto='Reporte ciudadano: '+datos.tipo+', '+datos.lugar;
        var cuerpo='Nombre o alias: '+datos.nombre+'\nLugar: '+datos.lugar+'\nQué está pasando: '+datos.tipo+'\nDescripción: '+datos.descripcion+'\nContacto: '+(datos.contacto||'no informado')+'\nAutorización de uso sin datos personales: sí\nFecha y hora del reporte: '+datos.fecha+'\n\n(Podés adjuntar fotos a este correo.)';
        location.href='mailto:'+(cfg.email||EMAIL)+'?subject='+encodeURIComponent(asunto)+'&body='+encodeURIComponent(cuerpo);
        msg.textContent='Si no se abrió tu correo, escribí a '+(cfg.email||EMAIL)+'.';return;}
      b.disabled=true;msg.textContent='Enviando… (con fotos puede tardar unos segundos)';
      var fs=fo?[].slice.call(fo.files,0,4):[],fv=vi&&vi.files[0],sinVideo=false;
      var ub=UBIF||UBI;
      /* si la ubicación (de la foto o del celular) queda lejos del lugar elegido, no es la del hecho: se deja que el programa la estime por la descripción */
      if(ub&&COORDL){var lg=String(datos.lugar||'').replace(/\s*\(.*$/,'').trim(),cl=COORDL.localidades&&COORDL.localidades[lg]||(/capital/i.test(datos.lugar||'')||(COORDL.barrios&&COORDL.barrios[lg])?(COORDL.barrios&&COORDL.barrios[lg])||[-27.4692,-58.8306]:null);
        if(cl){var dy=(cl[0]-ub.lat)*111,dx=(cl[1]-ub.lon)*111*Math.cos(cl[0]*Math.PI/180),dk=Math.sqrt(dx*dx+dy*dy),lim=COORDL.localidades&&COORDL.localidades[lg]?20:8;if(dk>lim)ub=null;}}
      if(ub)datos.ubicacion={lat:Math.round(ub.lat*1e5)/1e5,lon:Math.round(ub.lon*1e5)/1e5,precision:ub.precision?Math.round(ub.precision):null,origen:ub.origen};
      var pr=document.getElementById('tc-prog');if(!pr){pr=document.createElement('div');pr.id='tc-prog';pr.innerHTML='<i></i>';msg.parentNode.insertBefore(pr,msg);}pr.hidden=!fv;pr.firstChild.style.width='0%';
      (fv?subirVideo(fv,function(i,t){var p=Math.round(i/t*100);pr.firstChild.style.width=p+'%';msg.textContent='Subiendo el video: '+p+' %. No cierres esta pantalla.';}).catch(function(){sinVideo=true;return null;}):Promise.resolve(null)).then(function(v){
        if(v){datos.video=v;pr.firstChild.style.width='100%';msg.textContent='Video subido. Enviando el registro…';}else if(sinVideo){pr.hidden=true;msg.textContent='No se pudo subir el video; enviamos el registro sin él…';}
        return Promise.all(fs.map(reducir));
      }).then(function(fotos){datos.fotos=fotos.map(function(d){return {datos:d};});
        var ep=('serviceWorker' in navigator&&'PushManager' in window)?navigator.serviceWorker.getRegistration().then(function(r){return r&&r.pushManager?r.pushManager.getSubscription():null;}).then(function(su){if(su&&su.endpoint)datos.push=su.endpoint;}).catch(function(){}):Promise.resolve();
        return ep.then(function(){return fetch(URL_R,{method:'POST',body:JSON.stringify(datos)});});
      }).then(function(r){return r.json();}).then(function(j){
        if(!j||!j.ok)throw new Error((j&&j.error)||'error');
        var NR=j.id||'';try{var ML=JSON.parse(localStorage.getItem('tc_reclamos')||'[]');ML.unshift({id:NR,tipo:datos.tipo,lugar:datos.lugar,fecha:new Date().toISOString().slice(0,10)});localStorage.setItem('tc_reclamos',JSON.stringify(ML.slice(0,30)));}catch(e){}
        ['tc-lu','tc-ti','tc-cu','tc-de','tc-al','tc-co'].forEach(function(i){var e=document.getElementById(i);if(e)e.value='';});b.dataset.tcAviso='';if(fo){fo.value='';document.getElementById('tc-fon').textContent='';}if(vi){vi.value='';document.getElementById('tc-vin').textContent='';}UBI=null;UBIF=null;if(gf)gf.textContent='';if(gb){gb.hidden=!navigator.geolocation;gb.textContent='📍 Agregar mi ubicación actual (opcional)';gn.hidden=false;gn.textContent='';}var pq=document.getElementById('tc-prog');if(pq)pq.hidden=true;document.getElementById('tc-ok').checked=false;b.disabled=false;msg.textContent='';var ex=document.getElementById('tc-exito');ex.innerHTML=(sinVideo?'<b>⚠️ El video no se pudo subir</b> (probá de nuevo con uno más corto o con mejor señal). ':'')+'<b>✅ Tu registro se envió con éxito.</b> Gracias por colaborar.'+(NR?'<div class="tc-nr">Tu número de caso<b>'+NR+'</b><span>Guardalo: es la única forma de seguirlo desde otro dispositivo'+(datos.respuesta==='Correo'?' (también te llega por correo).':datos.respuesta==='WhatsApp'?' (tocá el botón verde para que te quede en el chat).':'.')+'</span></div>':'')+(datos.respuesta?'Te vamos a responder por '+datos.respuesta+'.':'Queda en la bitácora ciudadana.')+'<div class="tc-nrb">'+(NR?'<a class="tc-nrs" href="/reclamo/?n='+encodeURIComponent(NR)+'">🔎 Seguí tu reclamo</a>':'')+'</div>'+(WA24?'<a class="tc-wa tc-wa-big" target="_blank" rel="noopener" href="https://wa.me/'+WA24+'?text='+encodeURIComponent('Hola Vecino 24, les escribo por mi reclamo N° '+NR+' ('+datos.tipo+', '+datos.lugar+').')+'">📲 '+(datos.respuesta==='WhatsApp'?'Tocá aquí para avisarnos por WhatsApp y te respondemos por ese medio':'Avisanos por WhatsApp (opcional), así te respondemos más rápido')+'</a>':'')+(datos.respuesta&&/@/.test(datos.contacto||'')?'<p class="s" style="margin-top:8px">Te enviamos un correo de confirmación con tu número de reclamo.</p>':'');ex.hidden=false;ab.textContent='Registrar otra situación ›';cerrar();var t=document.createElement('div');t.id='tc-toast';t.setAttribute('role','alert');t.textContent='✅ Registro enviado con éxito. ¡Gracias!';var vj=document.getElementById('tc-toast');if(vj)vj.remove();document.body.appendChild(t);setTimeout(function(){t.style.opacity='0';setTimeout(function(){t.remove();},500);},5000);}).catch(function(){b.disabled=false;msg.innerHTML='No se pudo enviar. Revisá la conexión e intentá de nuevo, o escribí a <a href="mailto:'+(cfg.email||EMAIL)+'">'+(cfg.email||EMAIL)+'</a>.';});
    };
  }
  /* 5. Alertas por notificación (Web Push) */
  var DEPTOS=window.tcDEPTOS=['Capital','Bella Vista','Berón de Astrada','Concepción','Curuzú Cuatiá','Empedrado','Esquina','General Alvear','General Paz','Goya','Itatí','Ituzaingó','Lavalle','Mburucuyá','Mercedes','Monte Caseros','Paso de los Libres','Saladas','San Cosme','San Luis del Palmar','San Martín','San Miguel','San Roque','Santo Tomé','Sauce'];
  var TIPOS_P=[['alertas','Alertas del SMN: tormentas, viento fuerte, ráfagas, granizo y lluvia'],['rio','Río: cotas de alerta y de evacuación'],['lluvia','Lluvia intensa medida por las estaciones'],['aneg','Anegamientos: riesgo en tu barrio o zona antes de la lluvia, y casos registrados']];
  function guiaBateria(){
  var ua=navigator.userAgent||'';if(!/Android/i.test(ua))return '';
  var M=[['oppo','Oppo, Realme y OnePlus',/CPH\d|RMX\d|OPPO|realme|OnePlus|\bPH[A-Z]\d/i,['Ajustes › Batería › Más ajustes › Optimizar uso de batería: buscá <b>Chrome</b> y elegí <b>No optimizar</b>.','Ajustes › Aplicaciones › Chrome › Uso de batería: activá <b>Permitir actividad en segundo plano</b> y <b>Permitir inicio automático</b>.','Si usás el modo descanso (la luna), en sus opciones permití las notificaciones de <b>Chrome</b>.']],
    ['samsung','Samsung',/SM-[A-Z]\d|Samsung/i,['Ajustes › Aplicaciones › Chrome › Batería: elegí <b>Sin restricciones</b>.','Ajustes › Mantenimiento del dispositivo › Batería › Límites de uso en segundo plano: sacá a <b>Chrome</b> de <b>Aplicaciones en suspensión</b>.']],
    ['xiaomi','Xiaomi, Redmi y Poco',/Redmi|POCO|Xiaomi|\bMi\s|\b2\d{3}[A-Z0-9]{3,}\b|M\d{4}/i,['Ajustes › Aplicaciones › Administrar aplicaciones › Chrome › Ahorro de batería: elegí <b>Sin restricciones</b>.','En la misma pantalla activá <b>Inicio automático</b>.','En Ajustes › Notificaciones, permití las notificaciones de <b>Chrome</b> en la pantalla de bloqueo.']],
    ['motorola','Motorola',/moto|Motorola|XT\d{4}/i,['Ajustes › Aplicaciones › Chrome › Uso de batería de la app: elegí <b>Sin restricciones</b>.']],
    ['otro','Otros Android',/./,['Ajustes › Aplicaciones › Chrome › Batería: elegí <b>Sin restricciones</b> o <b>No optimizar</b>.','Si tu celular tiene modo descanso o No molestar, permití en sus opciones las notificaciones de <b>Chrome</b>.']]];
  var mio=null;for(var i=0;i<M.length-1;i++)if(M[i][2].test(ua)){mio=M[i][0];break;}if(!mio)mio='otro';
  return '<details style="margin:12px 0 0;border:1px solid #c6d2d5;border-radius:12px;padding:8px 10px;background:#f6f8f8;color:#13262d"><summary style="font-weight:800;cursor:pointer">🔋 ¿Los avisos no llegan con el celular en reposo?</summary>'+
    '<p style="font-size:.84rem;margin:6px 0">Muchos celulares Android frenan a Chrome para ahorrar batería, y los avisos quedan en espera hasta que lo volvés a abrir. Dejá a <b>Chrome</b> sin restricciones de batería (las alertas llegan a través de Chrome, aunque tengas el tablero instalado):</p>'+
    M.map(function(m){return '<details'+(m[0]===mio?' open':'')+' style="margin:4px 0"><summary style="font-weight:700;font-size:.88rem;cursor:pointer">'+m[1]+(m[0]===mio?' (tu celular)':'')+'</summary><ol style="font-size:.84rem;margin:4px 0;padding-left:20px">'+m[3].map(function(x){return '<li>'+x+'</li>';}).join('')+'</ol></details>';}).join('')+
    '<p style="font-size:.8rem;margin:6px 0 0;color:#557079">Los nombres de los menús pueden variar un poco según el modelo. Después, tocá <b>Prueba real desde el servidor</b> con la pantalla apagada para comprobarlo.</p></details>';
}
function pushSoportado(){return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;}
  function b64u(t){var p='='.repeat((4-t.length%4)%4),r=atob((t+p).replace(/-/g,'+').replace(/_/g,'/')),a=new Uint8Array(r.length);for(var i=0;i<r.length;i++)a[i]=r.charCodeAt(i);return a;}
  function lsG(k){try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}}
  function lsS(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
  function alertasPush(cfg){
    var CLAVE=cfg.vapid_publica,URLP=cfg.reportes_url;if(!CLAVE||!URLP)return;
    var nb=document.querySelector('#tc-nav .in');if(nb&&!document.getElementById('tc-push-btn')){var bt=document.createElement('button');bt.id='tc-push-btn';bt.className='inst';bt.type='button';bt.textContent='🔔 Alertas';nb.appendChild(bt);}
    var suscripto=false;
    document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('#tc-push-btn,.tc-push-btn');if(!a)return;e.preventDefault();if(suscripto)abrirAvisos(false);else abrirP();});
    function enviar(o){return fetch(URLP,{method:'POST',body:JSON.stringify(o)}).then(function(r){return r.json();}).then(function(j){if(!j||!j.ok)throw new Error((j&&j.error)||'error');return j;});}
    /* datos del dispositivo para la planilla privada de suscripciones (sin datos personales): modelo, navegador, cómo se activó y desde dónde llegó al tablero */
    try{if(!localStorage.getItem('tc-lleg')){var rf=document.referrer||'',hs='';try{hs=rf?new URL(rf).hostname:'';}catch(e){}
      var q=new URLSearchParams(location.search),fb=/fbclid/.test(location.search);
      localStorage.setItem('tc-lleg',/facebook|fb\.|fbclid/i.test(hs)||fb||/FBAN|FBAV/.test(ua)?'Facebook':/instagram/i.test(hs)||/Instagram/.test(ua)?'Instagram':/whatsapp|wa\.me/i.test(hs)?'WhatsApp':/google\./i.test(hs)?'Google':hs&&hs!==location.hostname&&hs.indexOf('tablerocorrientes')<0?hs:q.get('utm_source')||'directo (enlace o favorito)');}}catch(e){}
    var ORIGEN_ACT='botón de alertas';
    function infoDisp(){
      var nav=/Edg\//.test(ua)?'Edge':/SamsungBrowser/.test(ua)?'Samsung Internet':/OPR\//.test(ua)?'Opera':/Firefox\//.test(ua)?'Firefox':/CriOS|Chrome\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'otro';
      var m=/Android ([\d.]+);\s*([^;)]+)/.exec(ua),base={modelo:m&&m[2]&&!/^K$/.test(m[2].trim())?m[2].trim():'',sistema:esAnd?'Android '+(m?m[1]:''):esIOS?'iOS':esWin?'Windows':esMac?'macOS':'otro',
        navegador:nav+(instalada?', tablero instalado':', en el navegador'),origen:ORIGEN_ACT,llego:(function(){try{return localStorage.getItem('tc-lleg')||'';}catch(e){return '';}})()};
      var hev=navigator.userAgentData&&navigator.userAgentData.getHighEntropyValues;
      if(!hev)return Promise.resolve(base);
      return navigator.userAgentData.getHighEntropyValues(['model','platformVersion']).then(function(h){if(h.model)base.modelo=h.model;if(esAnd&&h.platformVersion)base.sistema='Android '+h.platformVersion.split('.')[0];return base;}).catch(function(){return base;});
    }
    function plataforma(){return (esIOS?'iPhone/iPad':esAnd?'Android':esWin?'Windows':esMac?'Mac':'otro')+(instalada?', instalada':', navegador');}
    function revisarSusc(x){var pr=lsG('tc-push');if(!x||!x[1]||!pr)return;
      var epN=x[1].endpoint,epV=pr.ep;
      /* copia de las preferencias para el service worker (renovación automática de la suscripción) */
      try{caches.open('tc-avisos').then(function(c){c.put('/prefs.json',new Response(JSON.stringify({deptos:pr.deptos||'todos',barrio:pr.barrio||'',tipos:(pr.tipos||'alertas,rio,lluvia,aneg').replace(/,?prueba:\d+/g,''),plataforma:plataforma(),clave:CLAVE}),{headers:{'Content-Type':'application/json'}}));});}catch(e){}
      if(Date.now()-(pr.t||0)>864e5||epV!==epN)infoDisp().then(function(di){di.origen='';return enviar({accion:'suscribir',sub:x[1].toJSON(),deptos:pr.deptos,barrio:pr.barrio||'',tipos:pr.tipos,plataforma:plataforma(),disp:di});}).then(function(){
        if(epV&&epV!==epN)enviar({accion:'desuscribir',sub:{endpoint:epV}}).catch(function(){});
        pr.t=Date.now();pr.ep=epN;lsS('tc-push',pr);}).catch(function(){});}
    /* canal de respaldo: con el tablero abierto (aunque sea en segundo plano), cada 3 minutos se leen las alertas
       enviadas y se muestran las que no llegaron por notificación push */
    function revisarFeed(){var pr=lsG('tc-push');if(!pr||!('serviceWorker' in navigator))return;
      var deps=String(pr.deptos||'todos').split(',').map(function(x){return x.trim();}),vistos=lsG('tc-feed-vistos')||[];
      fetch('/data/avisos_feed.json?t='+Date.now(),{cache:'no-store'}).then(function(r){return r.json();}).then(function(F){
        return caches.open('tc-avisos').then(function(c){return c.match('/avisos.json');}).then(function(r){return r?r.json():[];}).catch(function(){return [];}).then(function(L){
          var ahora=Date.now(),nuevos=0;
          (F.avisos||[]).forEach(function(a){
            if(vistos.indexOf(a.id)>=0)return;
            if(a.vence&&Date.parse(a.vence)<ahora){vistos.push(a.id);return;}
            if(deps.indexOf('todos')<0&&!(a.deps||[]).some(function(d){return deps.indexOf(d)>=0;})){vistos.push(a.id);return;}
            var llego=L.some(function(x){return x.titulo===a.titulo&&Math.abs(x.t-Date.parse(a.t))<6*36e5;});
            vistos.push(a.id);if(llego)return;
            if(Date.now()-Date.parse(a.t)>20*6e4){var fx=lsG('tc-fallas')||[];fx.push(Date.now());lsS('tc-fallas',fx.slice(-10));}
            nuevos++;navigator.serviceWorker.ready.then(function(reg){(reg.active||navigator.serviceWorker.controller).postMessage({tipo:'aviso',d:{titulo:a.titulo,cuerpo:a.cuerpo,url:a.url,tag:a.tag,grave:a.grave,imagen:a.imagen,envio:'feed|'+a.id.slice(0,30)}});});
          });
          lsS('tc-feed-vistos',vistos.slice(-200));
        });}).catch(function(){});}
    function suscActual(){return navigator.serviceWorker.ready.then(function(r){return r.pushManager.getSubscription().then(function(s){return [r,s];});});}
    function cerrarP(){var m=document.getElementById('tc-push');if(m)m.remove();}
    function abrirP(auto){
      cerrarP();
      var m=document.createElement('div');m.id='tc-push';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');
      var cab=auto?'<h2>🔔 Activá las alertas del Tablero Ciudadano</h2><p>Instalaste el tablero: falta <b>un solo toque</b> para que te avise solo, sin tener que abrirlo. Ya dejamos elegida la zona <b>Corrientes Capital</b>; si vivís en otro lugar, cambiala abajo.</p><ul style="margin:6px 0 10px;padding-left:18px;line-height:1.45"><li><b>Alertas del SMN</b> para tu zona apenas se emiten, con ráfagas, milímetros y granizo, y cuando cambian de nivel o terminan.</li><li><b>Riesgo de anegamiento antes de la lluvia</b>, por barrio en la Capital y por zona en el interior, con los teléfonos de urgencia.</li><li><b>Lluvia intensa</b> medida por las estaciones oficiales y <b>río</b> en cotas de alerta o evacuación.</li></ul><p style="font-size:.85rem;color:var(--ink2)">Alcance: toda la provincia de Corrientes, por departamento o barrio. Gratis, sin registrarte ni dar datos personales; lo desactivás cuando quieras.</p>':'<h2>🔔 Alertas en este dispositivo</h2><p>Recibí un aviso en tu celular o computadora cuando haya <b>alertas meteorológicas</b>, cuando el <b>río</b> supere las cotas de alerta o de evacuación, ante <b>lluvias intensas</b> medidas y <b>anegamientos</b> registrados. No necesitás registrarte ni dar datos personales.</p>';
      var pie='<button type="button" class="sec2" id="tc-p-no">'+(auto?'Ahora no':'Cerrar')+'</button>';
      var cuerpo;
      if(inApp)cuerpo='<div class="nota">Este navegador interno (Facebook o Instagram) no permite notificaciones. Abrí el tablero en <b>Chrome</b> o <b>Safari</b> (menú ⋯, "Abrir en el navegador") y activá allí las alertas.</div>';
      else if(esIOS&&!instalada)cuerpo='<div class="nota">En iPhone y iPad las alertas funcionan con el tablero <b>instalado</b>: tocá <b>Compartir</b> y luego <b>"Agregar a inicio"</b>. Después abrilo desde el ícono y activá las alertas.</div><button type="button" class="pri" id="tc-p-inst">Ver cómo instalar</button>';
      else if(!pushSoportado())cuerpo='<div class="nota">Este navegador no admite notificaciones. Pruebe con Chrome, Edge, Firefox o Safari actualizados.</div>';
      else if(Notification.permission==='denied')cuerpo='<div class="nota">Las notificaciones del tablero están <b>bloqueadas</b> en este dispositivo. Para habilitarlas, abrí los ajustes del sitio o de la aplicación (ícono del candado o Ajustes › Notificaciones), permita las notificaciones de <b>tablerocorrientes.github.io</b> y volvé a tocar 🔔 Alertas.</div>';
      else{
        var pr=lsG('tc-push')||{deptos:'Capital',tipos:'alertas,rio,lluvia,aneg'};
        cuerpo='<label for="tc-p-dep">Zona de los avisos</label><select id="tc-p-dep"><option value="todos">Toda la provincia</option>'+DEPTOS.map(function(d){return '<option value="'+d+'"'+(pr.deptos===d?' selected':'')+'>Departamento '+d+(d==='Capital'?' (Corrientes Capital)':'')+'</option>';}).join('')+'</select>'+
          '<div id="tc-p-barw"'+(pr.deptos==='Capital'?'':' hidden')+'><label for="tc-p-bar">Tu barrio (opcional): recibís el riesgo de anegamiento de tu barrio</label><select id="tc-p-bar"><option value="">Toda la Capital</option></select></div>'+'<label class="tc-p-ubi" style="display:flex;gap:8px;align-items:flex-start;margin:8px 0"><input type="checkbox" id="tc-p-ubi"'+(pr.ubi?' checked':'')+'><span>Compartir la ubicación de este dispositivo (opcional). Se guarda en privado y aproximada, a unos 100 m, solo para mejorar los avisos de tu zona. No se publica.</span></label>'+'<fieldset><legend>Qué querés recibir</legend>'+TIPOS_P.map(function(t){return '<label class="ck"><input type="checkbox" value="'+t[0]+'"'+(pr.tipos.indexOf(t[0])>=0?' checked':'')+'> '+t[1]+'</label>';}).join('')+'</fieldset>'+'<div class="tc-sonb" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:8px 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(127,127,127,.35)"><span><b>🔊 Sonido de tus alertas</b><br><small>Suenan según la gravedad. Podés silenciarlas un rato o siempre: siguen llegando igual.</small></span><button type="button" class="tc-son on" onclick="tcSonMenu(this)">🔊 Sonido activo</button></div>'+
          '<button type="button" class="pri" id="tc-p-si">Activar alertas</button><button type="button" class="sec2" id="tc-p-prueba" hidden>📳 Probar una notificación en este celular</button><button type="button" class="sec2" id="tc-p-real" hidden>📡 Prueba real desde el servidor</button><button type="button" class="sec2" id="tc-p-baja" hidden>Desactivar alertas</button>'+guiaBateria();
      }
      m.innerHTML='<div class="cx">'+cab+cuerpo+'<p class="msg" id="tc-p-msg" role="status"></p><p class="ley">Es una iniciativa ciudadana independiente, no un canal oficial. Ante una emergencia, seguí los avisos de Defensa Civil (103) y del SMN.</p>'+pie+'</div>';
      document.body.appendChild(m);
      m.addEventListener('click',function(e){if(e.target===m)cerrarP();});
      document.getElementById('tc-p-no').onclick=function(){if(auto)lsS('tc-push-preg',Date.now());cerrarP();};
      var ins=document.getElementById('tc-p-inst');if(ins)ins.onclick=function(){cerrarP();aviso(true);};
      var si=document.getElementById('tc-p-si');if(!si)return;
      var msg=document.getElementById('tc-p-msg'),baja=document.getElementById('tc-p-baja');
      window.tcSonPinta&&window.tcSonPinta();var sonC=document.getElementById('tc-p-son');if(sonC)sonC.onchange=function(){window.tcSonido(sonC.checked?'si':'silencio');window.tcSonPinta&&window.tcSonPinta();msg.textContent=sonC.checked?'Listo: las alertas suenan según la gravedad.':'Listo: las alertas llegan en silencio.';};
      var selD=document.getElementById('tc-p-dep'),bw=document.getElementById('tc-p-barw'),selB=document.getElementById('tc-p-bar');
      fetch('/data/barrios.json').then(function(r){return r.json();}).then(function(j){(j.barrios||[]).map(function(b){return b[0];}).sort(function(a,b){return a.localeCompare(b,'es');}).forEach(function(n){var op=document.createElement('option');op.value=op.textContent=n;if((lsG('tc-push')||{}).barrio===n)op.selected=true;selB.appendChild(op);});}).catch(function(){});
      selD.addEventListener('change',function(){bw.hidden=selD.value!=='Capital';});
      /* ubicación (opcional): si el vecino la comparte, se proponen su departamento y, en la Capital, su barrio */
      var cbU=document.getElementById('tc-p-ubi'),POS=null,msgU=document.createElement('div');msgU.style.cssText='font-size:.85rem;margin:-4px 0 8px;color:var(--ink2)';if(cbU)cbU.parentNode.parentNode.insertBefore(msgU,cbU.parentNode.nextSibling);
      function elegirOpc(sel,txt){if(!sel||!txt)return false;var t=nrm(txt).replace(/^(departamento|barrio|b°|bo\.?)\s+/,'').trim();var ops=[].slice.call(sel.options);
        var op=ops.filter(function(o){return nrm(o.value)===t;})[0]||ops.filter(function(o){var v=nrm(o.value);return v.length>3&&(t.indexOf(v)>=0||v.indexOf(t)>=0);})[0];if(op){sel.value=op.value;sel.dispatchEvent(new Event('change'));return true;}return false;}
      var COORD=null;fetch('/data/coordenadas_lugares.json').then(function(r){return r.ok?r.json():null;}).then(function(j){COORD=j;}).catch(function(){});
      function detectar(){if(!navigator.geolocation)return;msgU.textContent='📍 Buscando tu ubicación…';
        navigator.geolocation.getCurrentPosition(function(p){POS={lat:+p.coords.latitude.toFixed(3),lon:+p.coords.longitude.toFixed(3),precision:Math.round(p.coords.accuracy)};
          fetch(URLP+'?accion=zona&lat='+p.coords.latitude.toFixed(4)+'&lon='+p.coords.longitude.toFixed(4)).then(function(r){return r.json();}).then(function(z){
            if(z&&z.ok&&POS)POS.zona=[z.localidad,z.depto&&!/capital/i.test(z.depto)?'dpto. '+z.depto:'',z.barrio,z.fuera?(z.provincia||'fuera de Corrientes'):''].filter(Boolean).join(', ');
            if(!z||!z.ok||!z.depto){msgU.textContent='📍 Ubicación tomada. No pudimos reconocer tu departamento: elegilo en la lista.';return;}
            var okD=elegirOpc(selD,z.depto),okB=false;if(okD&&selD.value==='Capital'&&z.barrio)okB=elegirOpc(selB,z.barrio);
            if(okD&&selD.value==='Capital'&&!okB&&COORD&&COORD.barrios){var mejor=null,dm=1e9;Object.keys(COORD.barrios).forEach(function(b){var c=COORD.barrios[b],dy=(c[0]-p.coords.latitude)*111,dx=(c[1]-p.coords.longitude)*111*0.887,d=Math.sqrt(dx*dx+dy*dy);if(d<dm){dm=d;mejor=b;}});
              if(mejor&&dm<=1.5){okB=elegirOpc(selB,mejor);if(okB&&POS)POS.zona=(POS.zona||'Corrientes')+(POS.zona&&POS.zona.indexOf(mejor)>=0?'':', '+mejor+' (el más cercano)');}}
            msgU.textContent=okD?'📍 Según tu ubicación: '+(selD.value==='Capital'?'Corrientes Capital':'departamento '+selD.value)+(okB?', barrio '+selB.value:selD.value==='Capital'?' (elegí tu barrio en la lista)':'')+'. Podés cambiarlo.':'📍 Estás fuera de la provincia de Corrientes según tu ubicación: elegí la zona en la lista.';
          }).catch(function(){msgU.textContent='📍 Ubicación tomada. Elegí tu zona en la lista.';});
        },function(){msgU.textContent='📍 No se pudo obtener la ubicación (permiso denegado o sin señal). Elegí tu zona en la lista.';if(cbU)cbU.checked=false;},{enableHighAccuracy:false,timeout:12000,maximumAge:6e5});}
      if(cbU){cbU.addEventListener('change',function(){if(cbU.checked)detectar();else{POS=null;msgU.textContent='';}});
        if(navigator.permissions&&navigator.permissions.query)navigator.permissions.query({name:'geolocation'}).then(function(st){if(st.state==='granted'&&!cbU.checked&&!(lsG('tc-push')||{}).deptos){cbU.checked=true;detectar();}}).catch(function(){});}
      var pru=document.getElementById('tc-p-prueba');var real=document.getElementById('tc-p-real');
      suscActual().then(function(x){if(x[1]){si.textContent='Guardar cambios';baja.hidden=false;pru.hidden=false;real.hidden=false;msg.textContent='✅ Las alertas están activadas en este dispositivo.';}}).catch(function(){});
      real.onclick=function(){real.disabled=true;var pr=lsG('tc-push')||{};suscActual().then(function(x){if(!x[1])throw 0;
        return enviar({accion:'suscribir',sub:x[1].toJSON(),deptos:pr.deptos||'todos',barrio:pr.barrio||'',tipos:(pr.tipos||'alertas,rio,lluvia,aneg').replace(/,?prueba:\d+/g,'')+',prueba:'+Date.now(),plataforma:plataforma(),disp:{}});})
        .then(function(){msg.innerHTML='📡 Pedido enviado. En los próximos <b>15 minutos</b> te tiene que llegar el aviso <b>"✅ Prueba recibida"</b>, por el mismo camino que las alertas. Podés cerrar el tablero y bloquear el celular. Si no llega, avisanos.';})
        .catch(function(){real.disabled=false;msg.textContent='No se pudo pedir la prueba. Revisá la conexión o volvé a activar las alertas.';});};
      pru.onclick=function(){suscActual().then(function(x){return x[0].showNotification('📳 Prueba del Tablero Ciudadano',{body:'Si ves este aviso, las notificaciones se muestran bien en este dispositivo.',icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:'tc-prueba',vibrate:[200,100,200]});}).then(function(){msg.innerHTML='Se envió la prueba. Si no apareció arriba de la pantalla, revisá los permisos de notificaciones del celular para <b>Chrome</b> y para <b>Tablero Ctes</b>.';}).catch(function(){msg.textContent='El celular no permitió mostrar la notificación: revisá los permisos de notificaciones.';});};
      si.onclick=function(){
        var dep=document.getElementById('tc-p-dep').value,tipos=[].map.call(m.querySelectorAll('fieldset input:checked'),function(i){return i.value;}).join(',');
        if(!tipos){msg.textContent='Elegí al menos un tipo de aviso.';return;}
        si.disabled=true;msg.textContent='Activando…';
        Notification.requestPermission().then(function(p){
          if(p!=='granted')throw new Error('permiso');
          return suscActual();
        }).then(function(x){
          return (x[1]?Promise.resolve(x[1]):x[0].pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(CLAVE)})).then(function(sub){
            var barrio=dep==='Capital'?(selB.value||''):'';
            var quiereUbi=document.getElementById('tc-p-ubi')&&document.getElementById('tc-p-ubi').checked;
            var ubiP=Promise.resolve(quiereUbi?POS:null);
            return Promise.all([infoDisp(),ubiP]).then(function(z){var di=z[0];if(z[1])di.ubicacion=z[1];return enviar({accion:'suscribir',sub:sub.toJSON(),deptos:dep,barrio:barrio,tipos:tipos,plataforma:plataforma(),disp:di});}).then(function(){
              lsS('tc-push',{deptos:dep,barrio:barrio,tipos:tipos,ubi:!!quiereUbi,zonaUbi:quiereUbi&&POS&&POS.zona||'',t:Date.now()});try{var dz=String(dep).split(',')[0],lz=dz==='todos'?'Toda la provincia':((window.tcDEPC||{})[dz]||'Corrientes Capital');localStorage.setItem('tc_hoyloc',lz);document.dispatchEvent(new CustomEvent('tc-zona',{detail:window.tcZonaElegida()}));}catch(e){}if(instalada)setTimeout(function(){regInst(true);},1500);lsS('tc-push-preg',Date.now());
              alertasAlActivar(x[0],dep,barrio);
              try{if(sessionStorage.getItem('tc-desde-fb')&&!instalada){sessionStorage.removeItem('tc-desde-fb');setTimeout(function(){cerrarP();aviso(true);var g=document.getElementById('tc-inst');if(g)g.scrollIntoView({behavior:'smooth',block:'center'});},3500);}}catch(e){}
              msg.textContent='✅ Listo: las alertas quedaron activadas en este dispositivo.';si.textContent='Guardar cambios';baja.hidden=false;si.disabled=false;
              suscripto=true;pintarEstado(true);var b=document.getElementById('tc-push-btn');if(b)b.textContent='🔔 Mis avisos';var t=document.createElement('div');t.id='tc-toast';t.setAttribute('role','alert');t.textContent='🔔 Alertas activadas en este dispositivo';var vj=document.getElementById('tc-toast');if(vj)vj.remove();document.body.appendChild(t);setTimeout(function(){t.style.opacity='0';setTimeout(function(){t.remove();},500);},4000);setTimeout(cerrarP,1800);
            });
          });
        }).catch(function(e){si.disabled=false;
          msg.innerHTML=String(e&&e.message)==='permiso'?'No se otorgó el permiso de notificaciones. Si cambiás de idea, volvé a tocar 🔔 Alertas.':'No se pudieron activar las alertas. Revisá la conexión e intentá de nuevo.';});
      };
      baja.onclick=function(){if(lsG('tc-sonido')!=='silencio'&&confirm('¿Te molesta el sonido?\n\nEn lugar de desactivarlas, podés recibir las alertas en silencio: siguen llegando a tu celular, pero sin sonar.\n\nAceptar: recibirlas en silencio.\nCancelar: desactivarlas igual.')){window.tcSonido('silencio');var sc=document.getElementById('tc-p-son');if(sc)sc.checked=false;msg.textContent='Listo: vas a seguir recibiendo las alertas, en silencio.';return;}
        baja.disabled=true;msg.textContent='Desactivando…';
        suscActual().then(function(x){if(!x[1])return;var ep=x[1].toJSON();return x[1].unsubscribe().then(function(){return enviar({accion:'desuscribir',sub:ep}).catch(function(){});});})
        .then(function(){try{localStorage.removeItem('tc-push');localStorage.setItem('tc-baja',String(Date.now()));localStorage.removeItem('tc-rev-n');}catch(e){}setTimeout(function(){reactivar(true);},2200);msg.textContent='Las alertas quedaron desactivadas en este dispositivo.';baja.hidden=true;baja.disabled=false;si.textContent='Activar alertas';suscripto=false;pintarEstado(false);var b=document.getElementById('tc-push-btn');if(b)b.textContent='🔔 Alertas';setTimeout(cerrarP,1800);})
        .catch(function(){baja.disabled=false;msg.textContent='No se pudo desactivar. Intentá de nuevo.';});};
    }
    function irA(h){
      var id=(h||'').split('#')[1]||'capAle',tb=document.querySelector('#temabar button[data-t="'+id+'"]');
      if(tb){tb.click();return;}
      var el=document.getElementById(id);if(!el)return;var c=el.closest('[hidden]');while(c){c.hidden=false;c=c.parentElement&&c.parentElement.closest('[hidden]');}
      if(el.tagName==='DETAILS')el.open=true;var nv=document.getElementById('tc-nav');window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-(nv?nv.offsetHeight:0)-60,behavior:'smooth'});
    }
    function hora(t){var d=new Date(t),p=function(n){return (n<10?'0':'')+n;};return p(d.getDate())+'/'+p(d.getMonth()+1)+', '+p(d.getHours())+':'+p(d.getMinutes())+' h';}
    function abrirAvisos(nuevo){
      cerrarP();
      var lee=('caches' in window)?caches.open('tc-avisos').then(function(c){return c.match('/avisos.json');}).then(function(r){return r?r.json():[];}).catch(function(){return [];}):Promise.resolve([]);
      lee.then(function(l){
        var lim=Date.now()-72*36e5;l=(l||[]).filter(function(a){return a.t>=lim;});
        var pr=lsG('tc-push'),zona=pr?(pr.deptos==='todos'?'toda la provincia':'el departamento '+pr.deptos):'';
        var m=document.createElement('div');m.id='tc-push';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');
        var lista=l.length?l.map(function(a,i){return '<div class="av-i'+(nuevo&&i===0?' nv':'')+'">'+(nuevo&&i===0?'<span class="nvk">NUEVO</span>':'')+'<b>'+escH(a.titulo)+'</b><small>'+hora(a.t)+'</small><p>'+escH(a.cuerpo)+'</p><button type="button" class="ir" data-u="'+escH(a.url)+'">Ver en el tablero ›</button></div>';}).join(''):'<div class="nota">No recibiste avisos en las últimas 72 horas.</div>';
        m.innerHTML='<div class="cx"><h2>🔔 Tus avisos</h2><div class="tc-sonb" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:6px 0 10px;padding:10px 12px;border-radius:12px;border:1px solid rgba(127,127,127,.35)"><b>Sonido de tus alertas</b><button type="button" class="tc-son on" onclick="tcSonMenu(this)">🔊 Sonido activo</button></div><p>Los avisos que recibiste en este dispositivo'+(zona?', para '+zona:'')+', del más reciente al más antiguo (últimas 72 horas).</p>'+lista+
          '<button type="button" class="pri" id="tc-av-ale">Ver las alertas vigentes ahora</button><button type="button" class="sec2" id="tc-av-cfg">⚙️ Cambiar mis alertas</button><button type="button" class="sec2" id="tc-p-no">Cerrar</button></div>';
        document.body.appendChild(m);window.tcSonPinta&&window.tcSonPinta();
        m.addEventListener('click',function(e){if(e.target===m)cerrarP();var b=e.target.closest&&e.target.closest('.ir');if(b){cerrarP();irA(b.getAttribute('data-u'));}});
        document.getElementById('tc-p-no').onclick=cerrarP;
        document.getElementById('tc-av-ale').onclick=function(){cerrarP();irA('#capAle');};
        document.getElementById('tc-av-cfg').onclick=function(){abrirP();};
      });
    }
    function escH(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
    /* al llegar desde una notificación: panel de avisos y dirección limpia */
    var qs=new URLSearchParams(location.search);
    if(/^#(cap|blk|sat)[A-Za-z]+$/.test(location.hash)){var hh0=location.hash;setTimeout(function(){irA(hh0);},1500);}
    if(qs.has('avisos')){try{history.replaceState(null,'',location.pathname+location.hash);}catch(e){}setTimeout(function(){abrirAvisos(true);},900);}
    /* franja fija arriba: estado de las alertas en este dispositivo */
    /* al activar: muestra enseguida las alertas del SMN vigentes o previstas para la zona elegida (el ciclo de GitHub manda la misma bienvenida y la reemplaza sin repetir el sonido) */
    function alertasAlActivar(reg,dep,barrio){
      var zona=dep==='todos'?'toda la provincia de Corrientes':barrio?'el barrio '+barrio+', Corrientes Capital':'el departamento '+dep;
      var enviarAv=function(d){try{if(reg.active)reg.active.postMessage({tipo:'aviso',d:d});else reg.showNotification(d.titulo,{body:d.cuerpo,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:d.tag});}catch(e){}};
      var basico=function(){enviarAv({titulo:'🔔 Alertas activadas',cuerpo:'Te vamos a avisar acá sobre '+zona+'. Por ahora no hay alertas oficiales (SMN y COE) vigentes ni previstas para tu zona.',url:'/#capAle',tag:'smn-bienvenida'});};
      /* alertas vigentes o previstas de todas las fuentes oficiales (SMN y COE), las mismas que muestra el tablero */
      fetch('/data/pron.json',{cache:'no-cache'}).then(function(r){return r.json();}).then(function(P){
        var ahora=Date.now(),N={roja:0,rojo:0,naranja:1,amarilla:2,amarillo:2};
        var depsDe=function(a){if(a.departamentos&&a.departamentos.length)return a.departamentos;var z=String(a.zonas||'');if(/toda la provincia/i.test(z))return null;return z.split(/,\s*|\s+y\s+|\s+-\s+/).map(function(x){return x.trim();}).filter(Boolean);};
        var A=(P.smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=Date.parse(a.hasta_iso||'');if(h&&h<=ahora)return false;var D=depsDe(a);return dep==='todos'||D===null||D.some(function(x){return nrm(x)===nrm(dep);});}).map(function(a){var D=depsDe(a);return Object.assign({},a,{departamentos:D||['toda la provincia']});});
        if(!A.length)return basico();
        A.sort(function(a,b){return (Date.parse(a.desde_iso)||0)-(Date.parse(b.desde_iso)||0);});
        var hm=function(iso){var d=new Date(iso);return isNaN(d)?'':('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)+' h';};
        var dia=function(iso){var d=new Date(iso),h=new Date();if(isNaN(d))return '';var k=Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate())-new Date(h.getFullYear(),h.getMonth(),h.getDate()))/864e5);return k===0?'hoy':k===1?'mañana':d.getDate()+'/'+(d.getMonth()+1);};
        var cuerpo=A.slice(0,4).map(function(a){var niv=String(a.nivel||'').replace(/o$/,'a'),tx=a.texto||'',m=/(\d{2,3})\s*km\/h/i.exec(tx),mm=a.rango_mm&&a.rango_mm.length?a.rango_mm.join(' a ')+' mm':'';
          return (N[a.nivel]<=1?'🟠':'🟡').replace('🟠',niv==='roja'?'🔴':'🟠')+' Alerta '+niv+' por '+(a.fenomeno||'tormentas')+', '+dia(a.desde_iso)+' de '+hm(a.desde_iso)+' a '+hm(a.hasta_iso)+(dia(a.hasta_iso)!==dia(a.desde_iso)?' de '+dia(a.hasta_iso):'')+(m?', ráfagas de hasta '+m[1]+' km/h':'')+(mm?', '+mm:'')+(/granizo/i.test(tx)?', posible granizo':'')+'.';}).join('\n');
        var grave=A.some(function(a){return N[a.nivel]<=1;});
        var d={titulo:'⚠️ Alertas oficiales para tu zona ('+A.length+')',cuerpo:cuerpo,url:'/#capAle',tag:'smn-bienvenida',grave:grave};
        enviarAv(d);
      }).catch(basico);
    }
    /* al cambiar la zona desde la tarjeta de alertas, también cambian los avisos que llegan al celular */
    var DEP_CIU={'Toda la provincia':'todos','Corrientes Capital':'Capital','Gobernador Virasoro':'Santo Tomé'};
    document.addEventListener('tc-zona-avisos',function(ev){var loc=ev.detail,pr=lsG('tc-push');if(!pr||!window.Notification||Notification.permission!=='granted'||!('serviceWorker' in navigator))return;
      var dep=DEP_CIU[loc]||loc;if(pr.deptos===dep)return;var prev=JSON.stringify(pr);pr.deptos=dep;if(dep!=='Capital')pr.barrio='';lsS('tc-push',pr);pintarEstado(true);try{document.dispatchEvent(new CustomEvent('tc-zona',{detail:window.tcZonaAlertas()}));}catch(e){}
      navigator.serviceWorker.ready.then(function(r){return r.pushManager.getSubscription();}).then(function(sub){if(!sub)return;
        return enviar({accion:'suscribir',sub:sub.toJSON(),deptos:dep,barrio:dep==='Capital'?(pr.barrio||''):'',tipos:pr.tipos||'alertas,rio,lluvia,aneg',plataforma:plataforma(),disp:{}}).then(function(){
          pr.deptos=dep;if(dep!=='Capital')pr.barrio='';pr.t=Date.now();lsS('tc-push',pr);
          try{caches.open('tc-avisos').then(function(c){return c.match('/prefs.json').then(function(r0){return r0?r0.json():{};}).then(function(o){o.deptos=dep;o.barrio=pr.barrio||'';return c.put('/prefs.json',new Response(JSON.stringify(o)));});});}catch(e){}
          var t=document.createElement('div');t.textContent='🔔 Listo: los avisos a tu celular ahora son de '+(dep==='todos'?'toda la provincia':dep==='Capital'?'Corrientes Capital':'el departamento '+dep)+'.';
          t.style.cssText='position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:1002;background:#13262d;color:#fff;padding:12px 16px;border-radius:12px;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.35);max-width:90vw;text-align:center';
          document.body.appendChild(t);setTimeout(function(){t.remove();},5000);});}).catch(function(){try{lsS('tc-push',JSON.parse(prev));pintarEstado(true);document.dispatchEvent(new CustomEvent('tc-zona',{detail:window.tcZonaAlertas()}));}catch(e){}});});
    /* autorreparación: si este celular no recibió ningún aviso del servidor en 26 horas (hay al menos dos resúmenes diarios),
       la conexión de notificaciones quedó colgada; se renueva sola, en silencio y con la misma zona y tipos de aviso */
    (function(){try{var pr=lsG('tc-push');if(!pr||!window.Notification||Notification.permission!=='granted'||!('serviceWorker' in navigator)||!('caches' in window))return;
      var H=36e5,ahora=Date.now(),ult=+localStorage.getItem('tc-renov')||0;if(ahora-ult<12*H||ahora-(pr.t||0)<26*H)return;
      caches.open('tc-avisos').then(function(c){return c.match('/ultimo_push.json');}).then(function(r){return r?r.text():'';}).catch(function(){return '';}).then(function(tx){
        var ultimo=+tx||0;if(!ultimo){if(!localStorage.getItem('tc-renov0')){localStorage.setItem('tc-renov0',String(ahora));}if(ahora-(+localStorage.getItem('tc-renov0'))<26*H)return;}
        if(ahora-ultimo<26*H)return;
        localStorage.setItem('tc-renov',String(ahora));
        return navigator.serviceWorker.ready.then(function(reg){return reg.pushManager.getSubscription().then(function(viejo){
          var vj=viejo?viejo.toJSON():null;
          return (viejo?viejo.unsubscribe():Promise.resolve()).then(function(){return reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(CLAVE)});}).then(function(nuevo){
            return enviar({accion:'suscribir',sub:nuevo.toJSON(),deptos:pr.deptos||'todos',barrio:pr.barrio||'',tipos:pr.tipos||'alertas,rio,lluvia,aneg',plataforma:plataforma(),disp:{renovada:1}}).then(function(){
              pr.t=Date.now();lsS('tc-push',pr);if(vj)return enviar({accion:'desuscribir',sub:vj}).catch(function(){});});});});});
      }).catch(function(){});}catch(e){}})();
    /* aviso titilante para suscriptos: cómo comprobar y renovar la conexión de avisos (hasta el 31/12) */
    (function(){try{var pr=lsG('tc-push');if(!pr||Date.now()>Date.parse('2027-01-01T00:00:00-03:00')||localStorage.getItem('tc-renovado-ok'))return;
      if(document.getElementById('tc-renuevaAv'))return;
      (('caches' in window)?caches.open('tc-avisos').then(function(c){return c.match('/ultimo_push.json');}).then(function(r){return r?r.text():'';}).catch(function(){return '';}):Promise.resolve('')).then(function(tx){if(+tx&&Date.now()-(+tx)<6*36e5)return;
      var st=document.createElement('style');st.textContent='@keyframes tcRenTit{0%,100%{box-shadow:0 0 0 0 rgba(255,176,32,.9);background:#7a2e00}50%{box-shadow:0 0 0 6px rgba(255,176,32,0);background:#b34700}}#tc-renuevaAv{animation:tcRenTit 1.4s infinite;color:#fff;border-radius:14px;padding:12px 14px;margin:10px 12px;font-size:15px;line-height:1.4;border:2px solid #ffb020}#tc-renuevaAv b{font-size:17px;display:block;margin-bottom:4px}#tc-renuevaAv .bt{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}#tc-renuevaAv button{border:0;border-radius:10px;padding:9px 12px;font-weight:800;font-size:14px;cursor:pointer}#tc-renuevaAv .a{background:#ffb020;color:#1a1a1a}#tc-renuevaAv .c{background:rgba(255,255,255,.18);color:#fff}';document.head.appendChild(st);
      var d=document.createElement('div');d.id='tc-renuevaAv';d.setAttribute('role','alert');
      d.innerHTML='<b>⚠️ ¿Te llegan los avisos del Tablero?</b>Algunos celulares dejaron de recibirlos sin aviso. Comprobalo: tocá <i>Revisar mis avisos</i> y después <i>📡 Prueba real desde el servidor</i>. Si en 15 minutos no te llega, tocá <i>Desactivar alertas</i> y luego <i>Activar alertas</i>.<div class="bt"><button class="a" type="button">🔔 Revisar mis avisos</button><button class="c" type="button">Ya me llegan</button></div>';
      var pon=function(n){var tb=document.getElementById('temabar');if(tb&&tb.parentNode&&tb.offsetParent!==null){tb.parentNode.insertBefore(d,tb.nextSibling);return;}if(n<40){setTimeout(function(){pon(n+1);},500);return;}var it=document.getElementById('inicioTop');if(it)it.insertBefore(d,it.firstChild);};pon(0);
      d.querySelector('.a').onclick=function(){var b=document.getElementById('tc-push-btn');if(b)b.click();};
      d.querySelector('.c').onclick=function(){try{localStorage.setItem('tc-renovado-ok','1');}catch(e){}d.remove();};
      });
    }catch(e){}})();
    function reactivar(recien){try{localStorage.setItem('tc-rev-vis',String(Date.now()));localStorage.setItem('tc-rev-n',String((+localStorage.getItem('tc-rev-n')||0)+1));}catch(e){}
      var m=document.createElement('div');m.id='tc-rev';m.style.cssText='position:fixed;inset:0;z-index:1000;background:rgba(5,20,28,.6);display:flex;align-items:center;justify-content:center;padding:18px';
      m.innerHTML='<div style="background:#fff;color:#13262d;max-width:400px;width:100%;border-radius:18px;padding:22px 20px;box-shadow:0 10px 40px rgba(0,0,0,.4);text-align:center;font-family:inherit">'+
        '<div style="font-size:2.4rem">🔔</div><h3 style="margin:6px 0 8px;font-size:1.25rem">'+(recien?'Desactivaste las alertas':'Te extrañamos en las alertas')+'</h3>'+
        '<p style="margin:0 0 16px;line-height:1.45">Las alertas oficiales del SMN y del COE te llegan al instante cuando hay tormenta, crecida o anegamientos en tu zona. Podés elegir solo tu zona y solo los avisos que te importan.</p>'+
        '<button type="button" data-r="si" style="width:100%;padding:13px;border:0;border-radius:12px;background:#e65100;color:#fff;font-weight:800;font-size:1.05rem;margin-bottom:8px">🔔 Volver a activar las alertas</button>'+
        '<button type="button" data-r="sug" style="width:100%;padding:12px;border:2px solid #0c3f52;border-radius:12px;background:#fff;color:#0c3f52;font-weight:800;font-size:1rem;margin-bottom:8px">💬 ¿Algo no te gustó? Contanos, es anónimo</button>'+
        '<button type="button" data-r="no" style="background:none;border:0;color:#5b6d74;text-decoration:underline;padding:6px">Ahora no</button></div>';
      m.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('button');if(!b&&e.target!==m)return;m.remove();if(!b)return;
        if(b.dataset.r==='si'){ORIGEN_ACT='invitación a reactivar las alertas';abrirP(false);}else if(b.dataset.r==='sug'&&window.tcSugerencias)window.tcSugerencias('Sobre las alertas');});
      document.body.appendChild(m);}
    function pintarEstado(activa){if(activa){var bz=document.getElementById("tc-banda-al");if(bz)bz.remove();}
      var e=document.getElementById('tc-aler-est');
      if(!e){e=document.createElement('div');e.id='tc-aler-est';var ref=document.getElementById('tc-inst')||document.getElementById('tc-nav');if(!ref)return;ref.parentNode.insertBefore(e,ref.nextSibling);
        e.addEventListener('click',function(ev){var b=ev.target.closest&&ev.target.closest('button');if(!b||b.classList.contains('tc-son'))return;if(b.dataset.a==='av')abrirAvisos(false);else abrirP();});}
      var pr=lsG('tc-push')||{},bloq=pushSoportado()&&Notification.permission==='denied';
      var zona=pr.deptos&&pr.deptos!=='todos'?(pr.barrio?'Barrio '+pr.barrio+', Corrientes Capital':pr.deptos==='Capital'?'Corrientes Capital':'Departamento '+pr.deptos):'Toda la provincia',n=(pr.tipos||'alertas,rio,lluvia,aneg').split(',').length;
      if(activa){e.innerHTML='<span class="ic">🔔</span><span class="tx"><b>Alertas activadas para: <span class="tc-zn">'+zona+'</span></b><small>'+(n===4?'Todos los avisos':n+' tipos de aviso')+'. Podés cambiar la zona cuando quieras.</small></span><button type="button" data-a="cfg">Cambiar zona</button><button type="button" data-a="av" class="b2">Mis avisos</button><button type="button" class="tc-son on" onclick="tcSonMenu(this)" aria-label="Sonido de las alertas">🔊 Sonido activo</button>';setTimeout(function(){window.tcSonPinta&&window.tcSonPinta();},0);}
      else if(bloq)e.innerHTML='<span class="ic">🔕</span><span class="tx"><b>Notificaciones bloqueadas</b><small>Tocá para ver cómo habilitarlas</small></span><button type="button" data-a="cfg">Ver cómo</button>';
      else e.innerHTML='<span class="ic">🔕</span><span class="tx"><b>Alertas desactivadas</b><small>Recibí avisos de alertas, río, lluvia y anegamientos</small></span><button type="button" data-a="cfg">Activar</button>';
      e.className=activa?'on':'off';
    }
    /* registro anónimo de la instalación (una vez por dispositivo) */
    /* registro anónimo de cada dispositivo que usa el tablero (instalado o desde el navegador), renovado una vez por día con la cantidad de aperturas: si tiene alertas, qué zona eligió y la localidad de su ubicación si la compartió */
    function regInst(forzar){if(navigator.webdriver||/HeadlessChrome|bot|crawler|spider|facebookexternalhit|Lighthouse/i.test(navigator.userAgent))return;try{var ult=+localStorage.getItem('tc-inst-ult')||0;if(!forzar&&Date.now()-ult<864e5)return;var id=localStorage.getItem('tc-id');if(!id){id=(Date.now().toString(36)+Math.random().toString(36).slice(2,10)).toLowerCase();localStorage.setItem('tc-id',id);}
      var pr=lsG('tc-push')||{},act=!!suscripto;
      enviar({accion:'instalacion',id:id,plataforma:plataforma()+(inApp?', dentro de '+(/Instagram/i.test(ua)?'Instagram':'Facebook'):''),aperturas:+localStorage.getItem('tc-aper')||1,alertas:act,zona:act?(pr.deptos==='todos'||!pr.deptos?'Toda la provincia':pr.deptos==='Capital'?'Capital'+(pr.barrio?', '+pr.barrio:''):pr.deptos):'',ubicacion:act&&pr.zonaUbi?pr.zonaUbi:''}).then(function(){localStorage.setItem('tc-inst-ult',String(Date.now()));}).catch(function(){});}catch(e){}}
    try{localStorage.setItem('tc-aper',String((+localStorage.getItem('tc-aper')||0)+1));}catch(e){}
    setTimeout(function(){regInst(false);},6000);
    window.addEventListener('appinstalled',function(){instalada=true;setTimeout(function(){regInst(true);},1000);});
    /* desde el navegador, sin instalar: invitación a instalar el tablero, como máximo una vez por día */
    (function(){if(instalada||inApp)return;var ui=lsG('tc-inst-inv');if(ui&&Date.now()-ui<864e5)return;
      tcAlBajar(function(){if(instalada||document.getElementById('tc-push'))return;lsS('tc-inst-inv',Date.now());
        var m=document.createElement('div');m.id='tc-push';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');
        m.innerHTML='<div class="cx"><h2>📲 Instalá el Tablero Ciudadano</h2><p>Tenelo a un toque, como una aplicación, sin tienda ni registro.</p><ul style="margin:6px 0 10px;padding-left:18px;line-height:1.45"><li><b>Abre directo</b> desde tu pantalla de inicio, con los datos oficiales del río, la lluvia y las alertas de toda la provincia.</li><li><b>Alertas en tu celular o computadora</b>: el SMN, el río, la lluvia intensa y el riesgo de anegamiento de tu barrio o zona, aunque no tengas el tablero abierto.</li><li><b>Registrá lo que pasa</b> en tu barrio con fotos o video y ayudá a que el análisis sea más preciso.</li></ul><p style="font-size:.85rem;color:var(--ink2)">Gratis. Ocupa muy poco espacio y se actualiza solo.</p><button type="button" id="tc-ii-si">Instalar ahora</button><button type="button" class="sec2" id="tc-ii-no">Ahora no</button><div id="tc-ii-msg" style="margin-top:8px;font-size:.9rem"></div></div>';
        document.body.appendChild(m);
        document.getElementById('tc-ii-no').onclick=function(){m.remove();};
        document.getElementById('tc-ii-si').onclick=function(){var msg=document.getElementById('tc-ii-msg');
          if(dPrompt){var dp=dPrompt;dPrompt=null;dp.prompt();dp.userChoice.then(function(c){if(c&&c.outcome==='accepted'){m.remove();}else msg.textContent='Instalación cancelada. Podés hacerlo cuando quieras desde el cartel amarillo de arriba.';});return;}
          m.remove();var d=document.getElementById('tc-inst');if(d){d.open=true;window.scrollTo({top:d.getBoundingClientRect().top+scrollY-50,behavior:'smooth'});}};
      });})();
    if(!pushSoportado()){if(esIOS&&!instalada)pintarEstado(false);return;}
    suscActual().then(function(x){
      var b=document.getElementById('tc-push-btn');
      if(x[1]){suscripto=true;pintarEstado(true);if(b)b.textContent='🔔 Mis avisos';var pr=lsG('tc-push');
        /* refresco semanal de la suscripción en la planilla */
        /* y en el acto si el navegador renovó la suscripción (otra dirección de envío): la vieja deja de recibir avisos */
        revisarSusc(x);revisarFeed();setInterval(revisarFeed,3*6e4);
        /* también con el tablero abierto por días: al volver a la ventana y cada 3 horas */
        document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'){suscActual().then(revisarSusc).catch(function(){});revisarFeed();}});
        setInterval(function(){suscActual().then(revisarSusc).catch(function(){});},3*36e5);
        return;}
      pintarEstado(false);
      /* tablero instalado con permiso de notificaciones ya concedido y sin alertas: se activan solas para Corrientes Capital */
      if(instalada&&Notification.permission==='granted'&&!lsG('tc-push')&&!localStorage.getItem('tc-baja')&&!localStorage.getItem('tc-auto-cap')){try{localStorage.setItem('tc-auto-cap',String(Date.now()));}catch(e){}
        navigator.serviceWorker.ready.then(function(r){return r.pushManager.getSubscription().then(function(s0){return s0||r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(CLAVE)});});}).then(function(sub){
          return enviar({accion:'suscribir',sub:sub.toJSON(),deptos:'Capital',barrio:'',tipos:'alertas,rio,lluvia,aneg',plataforma:plataforma(),disp:{origen:'activación automática al instalar (Corrientes Capital)'}}).then(function(){
            lsS('tc-push',{deptos:'Capital',barrio:'',tipos:'alertas,rio,lluvia,aneg',t:Date.now()});suscripto=true;pintarEstado(true);
            var t=document.createElement('div');t.innerHTML='🔔 <b>Alertas activadas para Corrientes Capital.</b><br><small>Podés cambiar la zona cuando quieras desde "Cambiar zona".</small>';
            t.style.cssText='position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:1002;background:#13262d;color:#fff;padding:12px 16px;border-radius:12px;box-shadow:0 6px 18px rgba(0,0,0,.35);max-width:90vw;text-align:center';document.body.appendChild(t);setTimeout(function(){t.remove();},7000);});}).catch(function(){});}
      /* quien tuvo alertas y las desactivó: invitación a volver a activarlas, o a contarnos qué no le gustó */
      tcAlBajar(function(){if(document.getElementById('tc-push')||document.getElementById('tc-rev'))return;
        var vis=+localStorage.getItem('tc-rev-vis')||0,veces=+localStorage.getItem('tc-rev-n')||0;if(veces>=3||Date.now()-vis<3*864e5)return;
        var tuvo=localStorage.getItem('tc-baja')?Promise.resolve(true):(window.caches?caches.open('tc-avisos').then(function(c){return c.match('/avisos.json');}).then(function(r){return r?r.json():[];}).then(function(l){return l&&l.length>0;}).catch(function(){return false;}):Promise.resolve(false));
        tuvo.then(function(t){if(t&&!suscripto&&!document.getElementById('tc-push'))reactivar(false);});});
      /* llegó desde el botón "Activar alertas" de Facebook o Instagram: se abre la activación enseguida */
      if(/[?&]alertas=1/.test(location.search)){try{sessionStorage.setItem('tc-desde-fb','1');history.replaceState(null,'',location.pathname+location.hash);}catch(e){}
        if(Notification.permission!=='denied')setTimeout(function(){if(!document.getElementById('tc-push')){ORIGEN_ACT='botón Activar alertas desde Facebook o Instagram';abrirP(false);}},700);}
      /* al usar el tablero instalado sin alertas: invitación a activarlas, como máximo una vez por día */
      var pq=lsG('tc-push-preg'),hayAl=!!document.querySelector('#inicioTop > .ag'),cada=hayAl?6*36e5:864e5,vis=(+lsG('tc-visitas')||0)+1;lsS('tc-visitas',vis);
      /* invitación automática: en el tablero instalado a los 5 s; en el navegador desde la segunda visita, a los 20 s; con alerta, cada 6 h */
      if(Notification.permission==='default'&&(!pq||Date.now()-pq>cada)&&(instalada||vis>=2||hayAl))tcAlBajar(function(){if(!document.getElementById('tc-push')){ORIGEN_ACT=instalada?'pregunta automática al usar el tablero instalado':'pregunta automática en el navegador';abrirP(true);}});
      /* franja fija arriba, siempre visible hasta activar (se puede ocultar unas horas) */
      (function(){var oc=+lsG('tc-banda-oc')||0;if(/FBAN|FBAV|Instagram|FB_IAB|Line\//i.test(navigator.userAgent)||Date.now()-oc<(hayAl?3:12)*36e5||document.getElementById('tc-banda-al'))return;
        var den=Notification.permission==='denied',b=document.createElement('div');b.id='tc-banda-al';
        b.style.cssText='position:sticky;top:0;z-index:900;display:flex;align-items:center;gap:10px;padding:10px 14px;background:'+(hayAl?'#ef7d12':'#1f6f8b')+';color:#fff;font-weight:700;font-size:.95rem;box-shadow:0 2px 10px rgba(0,0,0,.25)';
        b.innerHTML='<span style="font-size:1.3rem">'+(hayAl?'⚠️':'🔔')+'</span><span style="flex:1;line-height:1.25">'+(den?'Las notificaciones están bloqueadas en este navegador. Tocá para ver cómo habilitarlas y recibir las alertas oficiales.':(hayAl?'Hay alertas vigentes o previstas. Activá las alertas y te avisamos al celular antes de la tormenta.':'Activá las alertas: te avisamos al celular antes de la tormenta, con fuente oficial (SMN y COE).'))+'</span><button type="button" style="flex:none;border:0;border-radius:999px;padding:8px 14px;background:#fff;color:'+(hayAl?'#b4530a':'#1f6f8b')+';font-weight:900;font-size:.92rem">Activar</button><button type="button" aria-label="Ocultar" style="flex:none;border:0;background:none;color:#fff;font-size:1.3rem;line-height:1;padding:0 2px">×</button>';
        var bt=b.querySelectorAll('button');bt[0].onclick=function(){ORIGEN_ACT='franja superior';abrirP(false);};b.querySelector('span:nth-child(2)').onclick=bt[0].onclick;
        bt[1].onclick=function(){lsS('tc-banda-oc',Date.now());b.remove();};
        document.body.insertBefore(b,document.body.firstChild);})();
    }).catch(function(){});
  }
  var COORDL=null;fetch('/data/coordenadas_lugares.json').then(function(r){return r.ok?r.json():null;}).then(function(j){COORDL=j;}).catch(function(){});
  /* el lugar elegido de la lista lleva su localidad, para ubicarlo bien en la planilla */
  var LUG=null;listas().then(function(x){LUG=x;});
  function marcarLugar(v){if(!LUG||/\(|,/.test(v))return v;var n=nrm(v).trim(),b=LUG[0].some(function(x){return nrm(x)===n;}),l=LUG[1].some(function(x){return nrm(x)===n;});
    return b&&!l?v+' (Corrientes Capital)':l&&!b?v+' (localidad)':v;}
  function listas(){
    return fetch('/data/lugares.json').then(function(r){return r.json();}).then(function(d){return [d.barrios||[],d.localidades||[]];}).catch(function(){return [[],[]];});
  }
  document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('.tc-go-rep');if(!a)return;var r=document.getElementById('tc-rep');if(!r)return;e.preventDefault();var c=r.closest('[hidden]');while(c){c.hidden=false;c=c.parentElement&&c.parentElement.closest('[hidden]');}r.scrollIntoView({behavior:'smooth',block:'start'});});
  /* textos resumidos con "Ver más" y botón para volver al estado inicial */
  var abiertos=0;
  function resetVis(){var b=document.getElementById('tc-reset');if(!b){b=document.createElement('button');b.id='tc-reset';b.type='button';b.textContent='↺ Cerrar todo';document.body.appendChild(b);
      b.onclick=function(){[].forEach.call(document.querySelectorAll('details[data-ini]'),function(d){d.open=d.dataset.ini==='1';d.removeAttribute('data-ini');});
        [].forEach.call(document.querySelectorAll('.tc-clamp-off'),function(p){p.classList.remove('tc-clamp-off');p.classList.add('tc-clamp');var m=p.nextElementSibling;if(m&&m.className==='tc-more')m.textContent='Ver más ▾';});resetVis();};}
    b.hidden=!(document.querySelector('details[data-ini]')||document.querySelector('.tc-clamp-off'));}
  document.addEventListener('click',function(e){var sm=e.target.closest&&e.target.closest('summary');if(!sm)return;var d=sm.parentElement;if(!d||d.tagName!=='DETAILS'||d.id==='tc-inst-d')return;if(!d.hasAttribute('data-ini'))d.dataset.ini=d.open?'1':'0';setTimeout(function(){if(d.dataset.ini===(d.open?'1':'0'))d.removeAttribute('data-ini');resetVis();},30);},true);
  function resumir(){[].forEach.call(document.querySelectorAll('p.s'),function(p){if(p.dataset.cl||p.closest('summary,#tc-rep,#tc-inst,.zbox,.tc-sh,#tc-hoy,.v24,.pubs'))return;var tx=(p.textContent||'').trim();if(tx.length<170)return;
    p.dataset.cl='1';p.classList.add('tc-clamp');var m=document.createElement('button');m.type='button';m.className='tc-more';m.textContent='Ver más ▾';p.parentNode.insertBefore(m,p.nextSibling);
    m.onclick=function(){var off=p.classList.toggle('tc-clamp');p.classList.toggle('tc-clamp-off',!off);m.textContent=off?'Ver más ▾':'Ver menos ▴';resetVis();};});}
  /* Cartel grande de alerta meteorológica por localidad (simuladores) */
  var REG={norte:['capital','san cosme','itati','beron de astrada','general paz','san luis del palmar','san miguel','ituzaingo'],noroeste:['capital','san cosme','empedrado','san luis del palmar','saladas','itati'],noreste:['ituzaingo','san miguel','santo tome'],
    este:['santo tome','general alvear','san martin','paso de los libres','ituzaingo'],sureste:['monte caseros','paso de los libres','curuzu cuatia'],oeste:['empedrado','saladas','bella vista','san roque','lavalle','goya','esquina'],
    suroeste:['goya','esquina','sauce'],sur:['esquina','sauce','curuzu cuatia','monte caseros','mercedes'],centro:['mburucuya','concepcion','saladas','san roque','mercedes','general paz','san luis del palmar']};
  REG.sudeste=REG.sureste;REG.sudoeste=REG.suroeste;
  function nrm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');}
  function alcanza(a,dep){var z=nrm([].concat(a.zonas||[]).join(' ; ')),d=nrm(dep);if(!z)z=nrm(a.aviso);
    if(/toda la provincia|toda corrientes|todo el territorio/.test(z))return true;if(d&&z.indexOf(d)>=0)return true;
    var w=z.split(/[^a-z]+/);for(var i=0;i<w.length;i++){var r=REG[w[i]];if(r&&d&&r.indexOf(d)>=0)return true;}
    if(!/norte|sur|este|oeste|centro/.test(z)&&/provincia de corrientes|corrientes/.test(z))return true;return false;}
  var EST_DEP={'ituzaingo':'ITUZAINGO','san miguel':'ITUZAINGO','santo tome':'ITUZAINGO','general alvear':'PASO_DE_LOS_LIBRES_AERO','san martin':'PASO_DE_LOS_LIBRES_AERO','paso de los libres':'PASO_DE_LOS_LIBRES_AERO','monte caseros':'MONTE_CASEROS_AERO','curuzu cuatia':'MONTE_CASEROS_AERO','mercedes':'MONTE_CASEROS_AERO','sauce':'MONTE_CASEROS_AERO'};
  var EST_NOM={CORRIENTES_AERO:'Corrientes Aero',ITUZAINGO:'Ituzaingó',PASO_DE_LOS_LIBRES_AERO:'Paso de los Libres',MONTE_CASEROS_AERO:'Monte Caseros'};
  var M5=null;function modelo(){if(!M5)M5=fetch('/data/fuentes/smn_pronostico_5_dias.txt',{cache:'no-cache'}).then(function(r){return r.ok?r.text():'';}).then(function(tx){var o={},cur=null,MS={ENE:0,FEB:1,MAR:2,ABR:3,MAY:4,JUN:5,JUL:6,AGO:7,SEP:8,SET:8,OCT:9,NOV:10,DIC:11};
      tx.split('\n').forEach(function(l){var s=l.trim();if(/^[A-Z_]{4,}$/.test(s)){cur=s;o[cur]=[];return;}var m=/^(\d{2})\/([A-Z]{3})\/(\d{4})\s+(\d{2})Hs\.\s+\S+\s+\d+\s*\|\s*\d+\s+([\d.]+)/.exec(s);if(m&&cur&&MS[m[2]]!=null)o[cur].push({t:new Date(+m[3],MS[m[2]],+m[1],+m[4]),mm:+m[5]});});return o;}).catch(function(){return {};});return M5;}
  var OM=null;window.tcObsManual=function(){if(!OM)OM=fetch('/data/observacion_lluvia.json',{cache:'no-cache'}).then(function(r){return r.ok?r.json():{};}).catch(function(){return {};});return OM;};
  /* la observación directa rige hasta que la estación publica una hora que ya la incluye (fin de esa hora posterior al inicio observado); desde ahí decide el registro horario */
  window.tcObsVigente=function(J,loc,finUlt){var n=Date.now();return ((J&&J.observaciones)||[]).filter(function(o){var d=Date.parse(o.desde);if(finUlt&&finUlt>d)return false;return o.localidad===loc&&d<=n&&n<(o.hasta?Date.parse(o.hasta):d+(+o.vigencia_horas||3)*36e5);}).pop()||null;};
  var LL=null;function medida(){if(!LL)LL=fetch('/data/lluvia.json',{cache:'no-cache'}).then(function(r){return r.ok?r.json():{};}).catch(function(){return {};});return LL;}
  window.tcInicioLluvia=function(dep,el,loc,cur){if(!el)return;var st=EST_DEP[nrm(dep)]||'CORRIENTES_AERO';Promise.all([modelo(),medida(),tcObsManual()]).then(function(R){var o=R[0],LM=R[1]||{},OMV=tcObsVigente(R[2],loc);
    var E=(LM.estaciones||[]).filter(function(s){return loc&&String(s.localidad).indexOf(loc)===0;}),cols=LM.columnas||[],ya=null;
    /* indicador compuesto: mayor valor de cada hora entre las estaciones de la localidad (el mismo de los indicadores) */
    var MX=[];E.forEach(function(s){(s.valores||[]).forEach(function(x,i){if(x!=null)MX[i]=Math.max(MX[i]==null?0:MX[i],+x);});});
    /* regla: sigue lloviendo si el acumulado del día subió en la última hora cerrada; si se mantuvo, no llovió más */
    var nw=new Date(),dd0=null,acD=0,kU=-1;cols.forEach(function(c,i){var m=/^\s*(\d{1,2})\/(\d{1,2})\s+(\d{1,2})/.exec(c),h;if(m){dd0=[+m[1],+m[2]];h=+m[3];}else{var m2=/^\s*(\d{1,2})/.exec(c);h=m2?+m2[1]:null;}if(!dd0||h==null||/en curso/.test(c))return;var t=new Date(nw.getFullYear(),dd0[1]-1,dd0[0],h-1);if(MX[i]==null)return;kU=i;if(t.toDateString()===nw.toDateString())acD+=MX[i];});
    var fx=function(x){return String(Math.round(x*10)/10).replace('.',',');},pre='';
    var hU=kU>=0?parseInt(String(cols[kU]).replace(/^\d+\/\d+\s+/,''),10):NaN,tU=isNaN(hU)?null:new Date(nw.getFullYear(),nw.getMonth(),nw.getDate(),hU);if(tU&&tU>nw)tU=new Date(tU.getTime()-864e5);
    if(tU&&OMV)OMV=tcObsVigente(R[2],loc,tU.getTime());
    if(tU&&nw-tU<3*36e5){
      if(MX[kU]>0&&!OMV){el.innerHTML='🌧️ <b>'+(MX[kU]<0.5?'SIGUE LA LLOVIZNA':'SIGUE LLOVIENDO')+' en '+loc+': +'+fx(MX[kU])+' mm entre las '+(hU-1)+' y las '+hU+' h</b>. Acumulado de hoy: <b>'+fx(acD)+' mm</b>. <small>Medición de las estaciones del SNIH, que publican al cerrar cada hora. Mientras dure la alerta el tiempo seguirá inestable y se irá reflejando hora por hora.</small>';return;}
      if(!OMV&&acD>0)pre='☁️ <b>Sin lluvia en la última hora</b> (de '+(hU-1)+' a '+hU+' h): el acumulado de hoy en '+loc+' se mantiene en <b>'+fx(acD)+' mm</b>. <small>Mientras dure la alerta el tiempo seguirá inestable y se irá reflejando hora por hora.</small><br>';}
    if(OMV){var hd=new Date(Date.parse(OMV.desde));el.innerHTML=pre+'🌧️ <b>LLUEVE AHORA'+(OMV.intensidad?', lluvia '+OMV.intensidad+',':'')+' en '+loc+', desde las '+hd.getHours()+':'+String(hd.getMinutes()).padStart(2,'0')+' h</b> (observación directa). <small>Las estaciones publican la lluvia al cerrar cada hora; el dato medido se incorpora en la próxima actualización.</small>';return;}
    if(cur){el.innerHTML=pre+'⛈️ <b>TORMENTA EN CURSO según el aviso oficial, hasta las '+cur+' h.</b> <small>La lluvia medida por las estaciones se incorpora en la próxima actualización.</small>';return;}
var L=o[st]||[];if(!L.length){el.remove();return;}
    var now=new Date(),fut=L.filter(function(x){return x.t>now;}),ini=null;for(var i=0;i<fut.length;i++){if(fut[i].mm>=0.5){ini=fut[i];break;}}
    var lim=new Date(now.getTime()+864e5),t24=fut.filter(function(x){return x.t<=lim;}).reduce(function(s,x){return s+x.mm;},0);
    var DS=['dom','lun','mar','mié','jue','vie','sáb'],dn=function(x){var k=Math.round((new Date(x.getFullYear(),x.getMonth(),x.getDate())-new Date(now.getFullYear(),now.getMonth(),now.getDate()))/864e5);return (k===0?'hoy':k===1?'mañana':'')+' '+DS[x.getDay()]+' '+x.getDate()+'/'+(x.getMonth()+1);};
    if(ini){var a=new Date(ini.t.getTime()-3*36e5),mx=fut.slice(fut.indexOf(ini),fut.indexOf(ini)+4).reduce(function(m,x){return Math.max(m,x.mm);},0);
      el.innerHTML=pre+'⏱️ <b>Próximo inicio estimado de la lluvia: '+dn(ini.t)+', entre las '+a.getHours()+' y las '+(ini.t.getHours()||24)+' h</b>'+(mx>=5?', con el momento más intenso de hasta '+String(mx).replace('.',',')+' mm en 3 h':'')+'. <small>Modelo numérico del SMN, estación '+EST_NOM[st]+'; puede diferir de la alerta y de la tormenta real.</small>';}
    else el.innerHTML=pre+'🌦️ <b>Tiempo inestable: se alternarán lluvias intermitentes o lloviznas con momentos sin lluvia</b> mientras rija la alerta. <small>El modelo numérico del SMN (estación '+EST_NOM[st]+') no cuantifica estas lluvias; para seguirlas minuto a minuto, usá el radar.</small>';});};
  window.tcAlcanza=function(a,dep){try{return alcanza(a,dep);}catch(e){return false;}};
  window.tcAlertasDe=function(smn,dep,incluirFuturas){var now=new Date(),ORD={rojo:3,naranja:2,amarillo:1};return (smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return isNaN(h)||h>now;}).filter(function(a){return alcanza(a,dep);}).sort(function(x,y){return (ORD[y.nivel]||0)-(ORD[x.nivel]||0);});};
  function txtAl(a){if(!a)return '';var t=[a.texto,a.aviso,a.descripcion].join(' ');if(/r[áa]faga|granizo/i.test(t))return t;
    try{var P=JSON.parse(document.getElementById('pron-data').textContent);(P.smn||[]).forEach(function(x){var xt=[x.texto,x.aviso].join(' ');if(/r[áa]faga|granizo/i.test(xt)&&String(x.nivel).toLowerCase()===String(a.nivel).toLowerCase()&&String(x.desde_iso||'').slice(0,13)===String(a.desde_iso||'').slice(0,13))t+=' '+xt;});}catch(e){}return t;}
  function rafaga(a){var m=/r[áa]fagas?[^.]{0,20}?(?:de )?hasta (\d{2,3})\s*km/i.exec(txtAl(a));return m?+m[1]:null;}
  function granizo(a){return /granizo/i.test(txtAl(a));}
  /* horario probable de lo más intenso (lluvia y ráfagas), según los modelos GFS, ICON y ECMWF (data/pron.json, riesgo_horario) */
  function riesgoHorario(pron,nombres,d,f,rfAl){
    var R=pron&&pron.riesgo_horario;if(!R){try{R=JSON.parse(document.getElementById('pron-data').textContent).riesgo_horario;}catch(e){}}
    if(!R||!R.ciudades)return '';var C=null;nombres.forEach(function(n){if(!C&&n&&R.ciudades[n])C=R.ciudades[n];});if(!C)return '';
    var now=new Date(),h0=new Date(now.getFullYear(),now.getMonth(),now.getDate(),now.getHours()),a0=d?new Date(d.getTime()-2*36e5):h0,b=f||new Date(now.getTime()+24*36e5);
    var T=[],H=[];C.horas.forEach(function(h,i){var t=new Date(h+':00:00-03:00');if(t>=a0&&t<=b){var x={t:t,ll:C.lluvia_max[i]||0,rf:C.rafaga_max[i]||0};T.push(x);if(t>=h0)H.push(x);}});
    if(!T.length)return '';
    var mx=function(L,k){return L.reduce(function(m,x){return x[k]>m[k]?x:m;},L[0]);},
      DSN=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'],
      dia=function(t){var k=Math.round((new Date(t.getFullYear(),t.getMonth(),t.getDate())-new Date(now.getFullYear(),now.getMonth(),now.getDate()))/864e5);return k===0?'hoy':k===1?'mañana '+DSN[t.getDay()]:DSN[t.getDay()]+' '+t.getDate()+'/'+(t.getMonth()+1);},
      mm=function(v){return String(Math.round(v*10)/10).replace('.',',');},
      pie='<small>Estimación de los modelos '+(R.modelos||[]).join(', ')+' ('+(R.actualizado||'').split(', ')[1]+'); la tormenta puede adelantarse o atrasarse.</small>';
    var pkT=mx(T,'ll'),pk=H.length?mx(H,'ll'):null,pr=H.length?mx(H,'rf'):null,txt;
    /* lo más intenso ya pasó: se dice en una línea, sin repetir horarios vencidos */
    if((!pk||pk.ll<2)&&pkT.ll>=2&&pkT.t<h0){
      return '<div class="ag-hr"><div class="t">✅ Lo más intenso ya pasó</div><div>Estaba previsto '+dia(pkT.t)+' cerca de las '+pkT.t.getHours()+' h. Los modelos no muestran más lluvia fuerte'+(f?' hasta el fin de la alerta ('+f.getHours()+' h)':'')+'. La alerta oficial sigue vigente mientras el SMN o el COE no la levanten.</div>'+pie+'</div>';}
    if(!pk)return '';
    if(pk.ll<2&&d&&now>=d)return '<div class="ag-hr"><div class="t">✅ Lo más intenso ya habría pasado</div><div>Los modelos no muestran más lluvia fuerte'+(f?' hasta el fin de la alerta ('+f.getHours()+' h)':'')+'. La alerta oficial sigue vigente mientras el SMN o el COE no la levanten.</div>'+pie+'</div>';
    if(pk.ll>=2){var u=Math.max(2,pk.ll*0.5),V=H.filter(function(x){return x.ll>=u;}),v1=V[0].t,v2=new Date(V[V.length-1].t.getTime()+36e5),fin=new Date(v2.getTime()-1);
      var fr=dia(v1)===dia(fin)?dia(v1)+' de '+v1.getHours()+' a '+(v2.getHours()||24)+' h':'de '+dia(v1)+' '+v1.getHours()+' h a '+dia(fin)+' '+(v2.getHours()||24)+' h';
      txt='<div>☔ <b>'+fr+'</b>, con hasta <b>'+mm(pk.ll)+' mm en una hora</b>.</div>';}
    else txt='<div>☔ Sin lluvia fuerte en los modelos: puede haber tormentas aisladas, difíciles de ubicar con anticipación.</div>';
    if(pr&&pr.rf>=40)txt+='<div>💨 Ráfagas de '+pr.rf+' km/h'+(rfAl&&rfAl>pr.rf?' (hasta '+rfAl+' km/h en la tormenta)':'')+', '+dia(pr.t)+' cerca de las '+pr.t.getHours()+' h.</div>';
    return '<div class="ag-hr"><div class="t">🕒 Lo peor, según los modelos</div>'+txt+pie+'</div>';
  }
  function rgoX(v){if(!v)return null;if(typeof v==='string'){var m=v.match(/(\d+)\D+(\d+)/);return m?[+m[1],+m[2]]:null;}return v.length===2?[+v[0],+v[1]]:null;}
  /* une avisos repetidos (mismo nivel, mismas zonas y horarios que se superponen): deja uno solo con los datos más completos */
  function fusionAl(L){var out=[];L.forEach(function(x){var kz=nrm([].concat(x.zonas||[]).join(' ')).split(/[^a-z]+/).filter(function(w){return w&&w!=='y'&&w!=='de';}).sort().join(' '),d=x.desde_iso?Date.parse(x.desde_iso):-Infinity,f=x.hasta_iso?Date.parse(x.hasta_iso):Infinity,dup=null;
      out.forEach(function(o){if(o.kz===kz&&o.x.nivel===x.nivel&&d<o.f&&f>o.d)dup=o;});
      if(!dup){out.push({x:x,kz:kz,d:d,f:f});return;}
      var b=dup.x,m=Object.assign({},b);if(!m.rango_mm&&x.rango_mm)m.rango_mm=x.rango_mm;if(!m.aviso&&x.aviso)m.aviso=x.aviso;if(!m.texto&&x.texto)m.texto=x.texto;if(f>dup.f&&x.hasta_iso){m.hasta_iso=x.hasta_iso;dup.f=f;}if(d<dup.d&&x.desde_iso){m.desde_iso=x.desde_iso;dup.d=d;}dup.x=m;});
    return out.map(function(o){return o.x;});}
  window.tcAlertaGrandeVieja=function(smn,dep,nombre,pron,ciudad){setTimeout(function(){[].forEach.call(document.querySelectorAll('.ag-ll:empty'),function(el){if(window.tcLluviaComp&&el.getAttribute('data-n')){tcLluviaComp(el,{n:el.getAttribute('data-n'),dep:el.getAttribute('data-dep')});var mo=new MutationObserver(function(){var g=el.querySelector('.tcgl-g'),k=el.querySelector(':scope > div[style*="grid-template-columns"]');if(g&&k&&!el.dataset.ord){el.dataset.ord='1';var det=el.querySelector(':scope > details');el.insertBefore(k,det||null);k.style.margin='10px 0 0';mo.disconnect();}});mo.observe(el,{childList:true,subtree:true});}});[].forEach.call(document.querySelectorAll('.ag-ini:empty'),function(el){tcInicioLluvia(el.getAttribute('data-dep'),el,el.getAttribute('data-loc'),el.getAttribute('data-cur'));});},50);
    var now=new Date(),S=(smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return isNaN(h)||h>now;}).filter(function(a){return dep==='todos'||alcanza(a,dep);});
    S=fusionAl(S);
    if(!S.length)return '';S.sort(ordenAl);
    var a=S[0],COL={rojo:['#c0392b','#fff'],naranja:['#ef7d12','#fff'],amarillo:['#f6d55c','#2b2300']},c=COL[a.nivel]||COL.amarillo,DS=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
    var hh=function(x){return x.getHours()+(x.getMinutes()?':'+String(x.getMinutes()).padStart(2,'0'):'');},dn=function(x){var k=Math.round((new Date(x.getFullYear(),x.getMonth(),x.getDate())-new Date(now.getFullYear(),now.getMonth(),now.getDate()))/864e5);return (k===0?'hoy ':k===1?'mañana ':'')+DS[x.getDay()]+' '+x.getDate()+'/'+(x.getMonth()+1);};
    var d=a.desde_iso?new Date(a.desde_iso):null,f=a.hasta_iso?new Date(a.hasta_iso):null,est='',cu='';
    if(d&&f){cu=(d.toDateString()===f.toDateString()?dn(d)+', de '+hh(d)+' a '+hh(f)+' h':dn(d)+' '+hh(d)+' h a '+dn(f)+' '+hh(f)+' h')+' · duración '+Math.round((f-d)/36e5)+' h';
      if(now>=d){var r=Math.max(1,Math.round((f-now)/36e5));est='EN CURSO · termina en '+r+' h';}else{var q=Math.max(1,Math.round((d-now)/36e5));est='COMIENZA EN '+q+' H';}}
    var tor=/torment/.test(nrm(a.fenomeno||a.aviso)),fen=a.fenomeno?(/torment/.test(nrm(a.fenomeno))?'tormentas':a.fenomeno):'tormentas';
    var rgo=function(v){if(!v)return null;if(typeof v==='string'){var m=v.match(/(\d+)\D+(\d+)/);return m?[+m[1],+m[2]]:null;}return v.length===2?[+v[0],+v[1]]:null;};
    var mm=null;S.forEach(function(x){var r=rgo(x.rango_mm);if(r&&(!mm||r[1]>mm[1]))mm=r;});
    var ex=pron&&pron.extendido&&pron.extendido.ciudades&&(pron.extendido.ciudades[ciudad]||pron.extendido.ciudades[nombre]),dia=null,key=(d&&now<d?d:now);key=key.getFullYear()+'-'+String(key.getMonth()+1).padStart(2,'0')+'-'+String(key.getDate()).padStart(2,'0');
    if(ex&&ex.dias)dia=ex.dias.filter(function(x){return x.fecha===key;})[0];
    var hor='';if(dep==='Capital'&&pron&&pron.horario_capital){var HC=pron.horario_capital,k0=(d&&now<d?d:now),fk=function(t){return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');},v=[],lb=[];
      for(var q2=0;q2<24;q2++){var t2=new Date(k0.getFullYear(),k0.getMonth(),k0.getDate(),k0.getHours()+q2),a2=HC[fk(t2)];v.push(a2?(a2[t2.getHours()]||0):0);lb.push(t2);}
      var tot=v.reduce(function(s,x){return s+(x||0);},0);
      if(tot>0.5){var mx=Math.max.apply(null,v),hs=[];v.forEach(function(x,i){if(x>=Math.max(0.5,mx*0.4))hs.push(i);});
        var hl=function(t){return (t.toDateString()===now.toDateString()?'hoy ':t.toDateString()===new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).toDateString()?'mañana ':dn(t)+' ')+t.getHours()+' h';},h1=hs.length?lb[hs[0]]:null,h2=hs.length?new Date(lb[hs[hs.length-1]].getTime()+36e5):null;
        hor='<div class="ag-r">🕒 Horas de mayor lluvia prevista: <b>'+(h1?(h1.toDateString()===h2.toDateString()||h2.getHours()===0?hl(h1).replace(/(\d+) h$/,'de $1')+' a '+(h2.getHours()||24)+' h':hl(h1)+' a '+hl(h2)):'sin datos')+'</b> (próximas 24 h)</div><div class="ag-h">'+v.map(function(x,i){return '<i title="'+hl(lb[i])+': '+(x||0)+' mm" style="height:'+Math.max(2,(x||0)/(mx||1)*34)+'px"></i>';}).join('')+'</div><div class="ag-hx"><span>'+hl(lb[0])+'</span><span>'+hl(lb[12])+'</span><span>'+hl(lb[23])+'</span></div>';}}
    var otras=S.slice(1).map(function(x){var a1=x.desde_iso?new Date(x.desde_iso):null,b1=x.hasta_iso?new Date(x.hasta_iso):null;return '<li>Alerta <b>'+({amarillo:'amarilla',naranja:'naranja',rojo:'roja'}[x.nivel]||x.nivel)+'</b>'+(a1&&b1?', '+dn(a1)+' de '+hh(a1)+' a '+hh(b1)+' h':'')+(rgoX(x.rango_mm)?', '+rgoX(x.rango_mm)[0]+' a '+rgoX(x.rango_mm)[1]+' mm':'')+'</li>';}).join('');
    var z=[].concat(a.zonas||[]).join('; ');
    var cuando='';if(d&&f){cuando=now>=d?'<b>EN CURSO</b> hasta '+(f.toDateString()===now.toDateString()?'las ':dn(f)+' a las ')+(f.getMinutes()>=59?f.getHours()+1:hh(f))+' h':(d.toDateString()===f.toDateString()?dn(d).replace(/^./,function(c){return c.toUpperCase();})+', de '+hh(d)+' a '+(f.getMinutes()>=59?f.getHours()+1:hh(f))+' h':dn(d)+' '+hh(d)+' h a '+dn(f)+' '+hh(f)+' h');}
    var vivo=d&&now>=d,prov=dep==='todos';
    var rf=null,gz=false,intensa=false;S.forEach(function(x){var r=rafaga(x);if(r&&(!rf||r>rf))rf=r;if(granizo(x))gz=true;if(/intensas? en cortos/i.test(txtAl(x)))intensa=true;});
    return '<div class="ag ag-'+(a.nivel||'amarillo')+'" style="background:'+c[0]+';color:'+c[1]+'">'
      +'<div class="ag-t">⚠️ ALERTA '+({amarillo:'AMARILLA',naranja:'NARANJA',rojo:'ROJA'}[a.nivel]||String(a.nivel||'').toUpperCase())+'</div><div class="ag-s">POR '+String(fen).toUpperCase()+'</div>'
      +(cuando?'<div class="ag-big">🕒 '+cuando+'</div>':'')
      +'<div class="ag-big">📍 '+(nombre||dep||'')+'</div>'
      +(rf?'<div class="ag-xl">💨 Ráfagas de hasta '+rf+' km/h</div>':'')
      +(mm?'<div class="ag-xl">'+(tor?'⛈️':'🌧️')+' '+mm[0]+' a '+mm[1]+' mm de lluvia'+(intensa?', intensa en poco tiempo':'')+'</div>':'')
      +(gz?'<div class="ag-big">🧊 Posible caída de granizo</div>':'')
      +(function(){var q=window.tcCuandoLlueve?window.tcCuandoLlueve(pron,(pron&&pron.riesgo_horario&&pron.riesgo_horario.ciudades&&pron.riesgo_horario.ciudades[ciudad])?ciudad:(nombre==='Corrientes Capital'||dep==='Capital'?'Corrientes Capital':ciudad),[a]):'';return q?'<div class="ag-big" style="font-size:1.02rem">'+q+'</div>':'';})()
      +'<div class="tc-ahora"></div>'
      +riesgoHorario(pron,[ciudad,nombre,'Corrientes Capital'===nombre?nombre:null],d,f,rf)
      +(vivo&&!prov?'<div class="ag-r ag-ini" data-dep="'+(dep||'')+'" data-loc="'+(nombre||'')+'" data-cur="'+(d&&f&&(f-d)<=12*36e5?hh(f):'')+'"></div>':'')
      +(tor?'<div class="ag-k">No circules por calles anegadas'+(rf?', asegurá objetos sueltos y alejate de árboles y cables':'')+'. Emergencias: <b>103</b>.</div>':'')
      +(prov?'<div class="ag-big" style="font-size:1.02rem">🔔 '+(S.length===1?'1 alerta vigente':S.length+' alertas vigentes')+' en la provincia</div>':'')
      +(S.length>1||prov?'<details class="ag-d ag-todas"'+(prov?' open':'')+'><summary class="ag-btn"><span class="ag-pul"></span><span style="flex:1">📍 '+(prov?'Alertas por zona en toda la provincia':'Alertas de tu zona')+' <span class="ag-n">'+S.length+'</span><small>'+(prov?'Ordenadas de la más grave a la más reciente. Tocá para ver u ocultar.':'Tocá para ver u ocultar.')+'</small></span><span class="ag-fl">▾</span></summary>'+S.map(function(x){var a1=x.desde_iso?new Date(x.desde_iso):null,b1=x.hasta_iso?new Date(x.hasta_iso):null,rg=rgo(x.rango_mm),rf1=rafaga(x),zt=[].concat(x.zonas||[]).join('; '),tp=/toda la provincia|toda corrientes|todo el territorio/.test(nrm(zt+' '+(x.aviso||'')));return '<div class="ag-of"><b>Alerta '+({amarillo:'amarilla',naranja:'naranja',rojo:'roja'}[x.nivel]||x.nivel)+' por '+(x.fenomeno||'tormentas')+'</b>'+(a1&&b1?'<br>Desde '+dn(a1)+' '+hh(a1)+' h hasta '+dn(b1)+' '+hh(b1)+' h':'')+(rg?'<br>Lluvia: '+rg[0]+' a '+rg[1]+' mm':'')+(rf1?'<br>Ráfagas de hasta '+rf1+' km/h':'')+(granizo(x)?'<br>Posible caída de granizo':'')+(tp?'<br><small>Para toda la provincia</small>':(prov&&zt?'<br><small>Departamentos: '+escx(zt.replace(/^\s*y\s+/i,'').replace(/\s+y\s+/g,', '))+'</small>':''))+(prov?'<br><small><b>'+(alcanza(x,'Capital')?'Incluye a la Capital':'No incluye a la Capital')+'</b></small>':'')+'</div>';}).join('')+'</details>':'')
      +'<details class="ag-d"><summary>📄 Ver la alerta completa</summary>'+S.map(function(x){var a1=x.desde_iso?new Date(x.desde_iso):null,b1=x.hasta_iso?new Date(x.hasta_iso):null,tx=txtAl(x).replace(/Alerta \S+ por \S+/gi,'').replace(/\s+/g,' ').trim();return '<div class="ag-of"><b>Alerta '+({amarillo:'amarilla',naranja:'naranja',rojo:'roja'}[x.nivel]||x.nivel)+' por '+(x.fenomeno||'tormentas')+(a1&&b1?', '+dn(a1)+' de '+hh(a1)+' a '+(a1.toDateString()===b1.toDateString()?'':dn(b1)+' ')+hh(b1)+' h':'')+'</b>'+(tx?'<p>'+escx(tx)+'</p>':'')+'</div>';}).join('')
      +(cu?'<div class="ag-r">🕒 Vigencia: <b>'+cu+'</b></div>':'')
      +(vivo||prov?'':'<div class="ag-r ag-ini" data-dep="'+(dep||'')+'" data-loc="'+(nombre||'')+'" data-cur=""></div>')
      +(mm?'<div class="ag-r"><small>El rango es para una zona amplia: es lo que puede caer donde golpee una tormenta fuerte.</small></div>'+(function(){var nw=new Date(),kd2=nw.getFullYear()+'-'+String(nw.getMonth()+1).padStart(2,'0')+'-'+String(nw.getDate()).padStart(2,'0'),tot=null,rest=null,HC=pron&&pron.horario_capital&&pron.horario_capital[kd2];ciudad=(ciudad&&pron&&pron.ciudades&&pron.ciudades[ciudad])?ciudad:(nombre&&pron&&pron.ciudades&&pron.ciudades[nombre]?nombre:(ciudad||nombre));if(ciudad==='Corrientes Capital'&&HC){tot=HC.reduce(function(s2,x){return s2+(+x||0);},0);rest=HC.slice(nw.getHours()+1).reduce(function(s2,x){return s2+(+x||0);},0)+(+HC[nw.getHours()]||0)*(1-nw.getMinutes()/60);}else{var cq=pron&&pron.ciudades&&pron.ciudades[ciudad];if(cq&&cq.hoy&&cq.hoy.mm!=null)tot=+cq.hoy.mm;}if(tot==null)return '';var fx=function(x){return String(Math.round(x*10)/10).replace('.',',');};return '<div class="ag-r">📍 Pronóstico para '+(ciudad||'la localidad')+': <b>'+fx(tot)+' mm en el día'+(rest!=null?', '+fx(rest)+' mm desde ahora':'')+'</b></div>';})():'')
      +(dia?'<div class="ag-r">🌦️ Pronóstico: <b>'+dia.resumen+'</b>'+(dia.prob!=null?', '+dia.prob+' % de probabilidad':'')+'</div>':'')
      +(tor?'<div class="ag-r"><small>Ante tormentas: asegurá objetos sueltos, no te refugies bajo árboles y desconectá artefactos eléctricos.</small></div>':'')
      +(otras?'<ul class="ag-o">'+otras+'</ul>':'')
      +'<div class="ag-f">Fuente: '+(a.origen?String(a.origen).split(',')[0]:'SMN')+(z?'. Zona: '+z:'')+'</div></details>'+(prov?'':'<div class="ag-ll" data-n="'+(nombre||'')+'" data-dep="'+(dep||'')+'"></div>')+'</div>';};
  /* Tarjeta de alertas compacta: lo que la gente quiere saber primero (nivel, cuándo llueve, si es intensa, ráfagas, granizo),
     el detalle en un desplegable, la zona elegida arriba y el cambio de zona abajo */
  window.tcAlertaGrande=function(smn,dep,nombre,pron,ciudad){
    var now=new Date(),prov=dep==='todos',S=(smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return isNaN(h)||h>now;}).filter(function(a){return prov||alcanza(a,dep);});
    S=fusionAl(S);var TODAS=(smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return isNaN(h)||h>now;});if(!S.length&&!TODAS.length)return '';S.sort(prov?ordenAl:function(x,y){return (Date.parse(x.desde_iso||0)||0)-(Date.parse(y.desde_iso||0)||0)||ordenAl(x,y);});
    var N={amarillo:'AMARILLA',naranja:'NARANJA',rojo:'ROJA'},COL={rojo:['#c0392b','#fff'],naranja:['#ef7d12','#fff'],amarillo:['#f6d55c','#2b2300']},c=S.length?(COL[S[0].nivel]||COL.amarillo):['#2f6f4f','#fff'];
    var DSN=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
    function dn(x){var k=Math.round((new Date(x.getFullYear(),x.getMonth(),x.getDate())-new Date(now.getFullYear(),now.getMonth(),now.getDate()))/864e5);return k===0?'hoy':k===1?'mañana '+DSN[x.getDay()]:DSN[x.getDay()]+' '+x.getDate()+'/'+(x.getMonth()+1);}
    function hr(x){return (x.getMinutes()>=59?x.getHours()+1:x.getHours()+(x.getMinutes()?':'+String(x.getMinutes()).padStart(2,'0'):''))+' h';}
    var DEPC=window.tcDEPC||{},RH=((pron||{}).riesgo_horario||{}).ciudades||{};
    function ciudadDe(a){if(!prov&&ciudad&&RH[ciudad])return ciudad;if(!prov&&DEPC[dep]&&RH[DEPC[dep]])return DEPC[dep];if(!prov&&nombre&&RH[nombre])return nombre;if(a.incluye_capital||dep==='Capital')return 'Corrientes Capital';
      var z=[].concat(a.zonas||[]).join(',').replace(/^.*?:\s*/,'').split(/,\s*|\s+y\s+/);for(var i=0;i<z.length;i++){var cc=DEPC[z[i].trim()];if(cc&&RH[cc])return cc;}return 'Corrientes Capital';}
    /* franjas de lluvia más probables dentro de la vigencia de la alerta (promedio de los modelos, hora por hora) */
    function cuandoAl(cc,d,f){var C=RH[cc];if(!C||!C.horas)return '';var h0=new Date(now.getFullYear(),now.getMonth(),now.getDate(),now.getHours()),fin=f&&f<new Date(h0.getTime()+48*36e5)?f:new Date(h0.getTime()+48*36e5),ini=d&&d>h0?d:h0,H=[];
      C.horas.forEach(function(h,i){var t=new Date(h+':00:00-03:00');if(t>=new Date(ini.getFullYear(),ini.getMonth(),ini.getDate(),ini.getHours())&&t<fin)H.push({t:t,v:(C.lluvia_prom||[])[i]||0});});
      var B=[],cu=null;H.forEach(function(x){if(x.v>=1){if(cu&&(x.t-cu.b)<=2*36e5&&x.t.getDate()===cu.a.getDate()){cu.b=x.t;cu.s+=x.v;if(x.v>cu.pv){cu.pv=x.v;cu.p=x.t;}}else{cu={a:x.t,b:x.t,s:x.v,p:x.t,pv:x.v};B.push(cu);}}});
      if(!B.length)return 'Sin lluvia importante prevista por ahora; puede haber chaparrones aislados.';
      B=B.sort(function(u,v){return v.s-u.s;}).slice(0,2).sort(function(u,v){return u.a-v.a;});
      return B.map(function(b){var e=new Date(b.b.getTime()+36e5),ya=b.a<=h0,ds=dn(b.a).replace(/ \d+\/\d+$/,'');
        var fr=(ya?'<b>ahora y hasta las '+(e.getHours()||24)+' h</b>':(b.a.getHours()<=5&&ds!=='hoy'?'<b>'+ds+' desde la madrugada hasta las '+(e.getHours()||24)+' h</b>':'<b>'+ds+' de '+b.a.getHours()+' a '+(e.getHours()||24)+' h</b>'));
        return fr+(b.pv>=5?', fuerte cerca de las '+b.p.getHours()+' h':b.pv>=2?', moderada, lo más intenso cerca de las '+b.p.getHours()+' h':', débil');}).join('; ')+'.';}
    var zonaTxt=prov?'Toda la provincia':(nombre||dep);
    function finA(a){var f=a.hasta_iso?Date.parse(a.hasta_iso):0;return f+(f&&new Date(f).getMinutes()===59?6e4:0);}
    var html='<div class="ag agc-box ag-'+(S.length?S[0].nivel||'amarillo':'ok')+'" style="background:'+c[0]+';color:'+c[1]+'">'
      +'<div class="agc-mia">ESTAS SON TUS ALERTAS SEGÚN TU ZONA</div>'
      +'<div class="agc-zona">📍 Tu zona: <span class="agc-zchip">'+zonaTxt+'</span></div>'
      +'<div class="agc-tit">'+(S.length?'⚠️ '+(S.length===1?'ALERTA '+(N[S[0].nivel]||'')+' POR '+String(S[0].fenomeno||'tormentas').toUpperCase():S.length+' ALERTAS'+(prov?' EN LA PROVINCIA':' PARA TU ZONA')):'✅ SIN ALERTAS OFICIALES PARA TU ZONA')+'</div>'
      +(S.length?'<div class="agc-hr">🕒 Mirás esto a las '+now.getHours()+':'+String(now.getMinutes()).padStart(2,'0')+' h del '+dn(now).replace('hoy','')+(now.getDate()+'/'+(now.getMonth()+1))+'. Cada alerta muestra cuánto falta o si ya está en curso.</div>':'');
    var CARDS=[],RES=[];
    S.forEach(function(a){var d=a.desde_iso?new Date(a.desde_iso):null,f=a.hasta_iso?new Date(a.hasta_iso):null,vivo=d&&now>=d,cc=ciudadDe(a);
      (function(){var L=[].concat(a.zonas||[]).join(', ').replace(/^.*?:\s*/,'').split(/,\s*|;\s*|\s+-\s+|\s+y\s+/).map(function(x){return x.trim();}).filter(Boolean);if(a.incluye_capital){L=L.filter(function(x){return x!=='Capital';});L.unshift('Capital');}var fe=String(a.fenomeno||'tormentas').replace(/^./,function(x){return x.toUpperCase();}),k=fe+'|'+L.join(','),g=RES.filter(function(x){return x.k===k;})[0];if(!g){g={k:k,fe:fe,L:L,niv:a.nivel,t:[]};RES.push(g);}var R={amarillo:1,naranja:2,rojo:3};if((R[a.nivel]||0)>(R[g.niv]||0))g.niv=a.nivel;g.t.push({d:d?d.getTime():0,h:d&&f?(vivo?'🔴 '+(N[a.nivel]||a.nivel)+' <b>en curso</b> hasta '+dn(f)+' '+hr(f):'🕒 '+(N[a.nivel]||a.nivel)+' desde '+dn(d)+' '+hr(d)+' hasta '+dn(f)+' '+hr(f)):(N[a.nivel]||a.nivel)});})();
      var est=d&&f?(vivo?'<b>En curso</b> hasta '+dn(f)+' a las '+hr(f):'<b>Desde '+dn(d)+' a las '+hr(d)+'</b> hasta '+dn(f)+' a las '+hr(f)):'';
      var q=cuandoAl(cc,d,f);
      var rg=rgoX(a.rango_mm),rf=rafaga(a),gz=granizo(a),intensa=/intensas? en cortos|intensa/i.test(txtAl(a))||(rg&&rg[1]>=70)||a.nivel!=='amarillo';
      var ch=[];if(rg)ch.push('🌧️ '+rg[0]+' a '+rg[1]+' mm');if(intensa)ch.push('⚡ Puede ser intensa');if(rf)ch.push('💨 Ráfagas hasta '+rf+' km/h');if(gz)ch.push('🧊 Granizo');
      var zs=[].concat(a.zonas||[]).join('; ');
      var cA=COL[a.nivel]||COL.amarillo;
      CARDS.push('<div class="agc" style="border-left-color:'+cA[0]+'">'
        +'<div class="agc-l1"><span class="agc-nv" style="background:'+cA[0]+';color:'+cA[1]+'">'+(N[a.nivel]||a.nivel)+'</span> <b>'+String(a.fenomeno||'tormentas').replace(/^./,function(x){return x.toUpperCase();})+'</b>'+'</div>'+(prov?(function(){var L=[].concat(a.zonas||[]).join(', ').replace(/^.*?:\s*/,'').split(/,\s*|;\s*|\s+y\s+/).map(function(x){return x.trim();}).filter(Boolean);if(a.incluye_capital){L=L.filter(function(x){return x!=='Capital';});L.unshift('Capital');}var m=L.slice(0,6).join(', ')+(L.length>6?' y '+(L.length-6)+' más':'');return m?'<div class="agc-zn2">📍 '+(a.incluye_capital?'<span class="agc-cap">Incluye Capital</span> ':'')+'<b>'+m+'</b></div>':'';})():'')
        +(est?'<div class="agc-l2">🕒 '+est+'</div>':'')
        +(d&&f?'<div class="agc-l2 agc-cdw tc-cd" data-d0="'+d.getTime()+'" data-d1="'+finA(a)+'"></div>':'')
        +(q?'<div class="agc-l2">☔ <b>¿Cuándo llueve'+(prov?' en '+(cc==='Corrientes Capital'?'Capital':cc):'')+'?</b> '+q+'</div>':'')
        +(ch.length?'<div class="agc-ch">'+ch.map(function(x){return '<span>'+x+'</span>';}).join('')+'</div>':'')
        +'<details class="agc-d"><summary>Ver zona, días y detalle oficial ▾</summary>'
          +'<p>📍 <b>Zona:</b> '+(zs||'sin detalle')+'</p>'
          +(d&&f?'<p>🗓️ <b>Vigencia:</b> desde '+dn(d)+' '+hr(d)+' hasta '+dn(f)+' '+hr(f)+(a.emision?' (emitida el '+a.emision+')':'')+'</p>':'')
          +(txtAl(a)?'<p>'+String(txtAl(a)).replace(/[<>]/g,'').slice(0,600)+'</p>':'')
          +'<p class="agc-f">Fuente oficial: '+(a.origen?String(a.origen).split(',')[0]:'SMN')+'</p></details></div>');});
    html+=S.length>2?'<div class="agc-res">'+RES.map(function(g){var c0=COL[g.niv]||COL.amarillo;g.t.sort(function(x,y){return x.d-y.d;});return '<div class="agc-r" style="border-left-color:'+c0[0]+'"><span class="agc-nv" style="background:'+c0[0]+';color:'+c0[1]+'">'+(N[g.niv]||g.niv)+'</span> <b>'+g.fe+'</b>'+(g.L.length?' · '+g.L.slice(0,4).join(', ')+(g.L.length>4?' y '+(g.L.length-4)+' más':''):'')+g.t.map(function(t){return '<br><span class="agc-rh">'+t.h+'</span>';}).join('')+'</div>';}).join('')+'</div><details class="agc-mas"><summary>Ver las '+S.length+' alertas en detalle: horarios, lluvia y zonas ▾</summary>'+CARDS.join('')+'</details>':CARDS.join('');
    if(S.length)html+='<div class="agc-k">No circules por calles anegadas. Emergencias: <b>103</b>.</div>';setTimeout(function(){if(window.tcCdTic)window.tcCdTic();},60);
    if(location.pathname==='/'||location.pathname==='/index.html'||/^\/prueba\/(index\.html)?$/.test(location.pathname)){var DEP=(window.tcDEPTOS||['Capital']).slice(),cur=prov?'todos':(dep||'Capital');
      var ops=[['todos','Toda la provincia'],['Capital','Corrientes Capital']].concat(DEP.filter(function(x){return x!=='Capital';}).sort(function(a,b){return a.localeCompare(b,'es');}).map(function(x){return [x,x];}));
      html+='<div class="agc-cons"><div class="agc-cons-t">🔎 CONSULTÁ OTRAS ZONAS</div><div class="agc-cons-s">Solo para consulta: elegir acá <b>no cambia tu zona</b> ni los avisos a tu celular.</div><div class="agc-cons-r"><select class="agc-csel" aria-label="Consultar las alertas de otra zona"><option value="">Elegí un departamento…</option>'+ops.filter(function(o){return o[0]!==cur;}).map(function(o){return '<option value="'+o[0]+'">'+o[1]+'</option>';}).join('')+'</select><button type="button" class="agc-mz" disabled>Cambiar mi zona a esta</button></div><div class="agc-cout"></div></div>';}
    return html+'</div>';};
  window.tcConsultaZona=function(dep){var P=window.tcPF||window.tcPron||{},now=Date.now(),N={amarillo:'Amarilla',naranja:'Naranja',rojo:'Roja'},C={rojo:'#c0392b',naranja:'#ef7d12',amarillo:'#e0b416'},DSN=['dom','lun','mar','mié','jue','vie','sáb'];
    var S=(P.smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return (isNaN(h)||h>now)&&(dep==='todos'||alcanza(a,dep));});S=fusionAl(S);S.sort(ordenAl);
    var nm=dep==='todos'?'toda la provincia':dep==='Capital'?'Corrientes Capital':dep;if(!S.length)return '<p class="agc-c0">✅ Sin alertas oficiales para '+nm+'.</p>';
    var h=function(x){var d=new Date(x);return DSN[d.getDay()]+' '+d.getDate()+'/'+(d.getMonth()+1)+' '+(d.getMinutes()>=59?d.getHours()+1:d.getHours())+' h';};
    var r='<p class="agc-c0">'+S.length+(S.length===1?' alerta':' alertas')+' para '+nm+':</p>'+S.map(function(a){var d0=a.desde_iso?Date.parse(a.desde_iso):0,f=a.hasta_iso?Date.parse(a.hasta_iso):0,d1=f+(f&&new Date(f).getMinutes()===59?6e4:0);return '<div class="agc-ci" style="border-left-color:'+(C[a.nivel]||C.amarillo)+'"><b>'+(N[a.nivel]||a.nivel)+'</b> por '+(a.fenomeno||'tormentas')+(d0&&f?', de '+h(d0)+' a '+h(f):'')+(d0&&f?'<div class="tc-cd" data-d0="'+d0+'" data-d1="'+d1+'"></div>':'')+'</div>';}).join('');
    setTimeout(function(){if(window.tcCdTic)window.tcCdTic();},30);return r;};
  document.addEventListener('change',function(e){var t=e.target;if(!t||!t.classList||!t.classList.contains('agc-csel'))return;var bx=t.closest('.agc-cons'),o=bx&&bx.querySelector('.agc-cout'),b=bx&&bx.querySelector('.agc-mz');if(o)o.innerHTML=t.value?window.tcConsultaZona(t.value):'';if(b){b.disabled=!t.value;b.dataset.v=t.value;}});
  document.addEventListener('click',function(e){var b=e.target&&e.target.closest&&e.target.closest('.agc-mz');if(!b||!b.dataset.v)return;var v=b.dataset.v;try{localStorage.setItem('tc_zonaal',v);localStorage.setItem('tc_hoyloc',v==='todos'?'Toda la provincia':((window.tcDEPC||{})[v]||'Corrientes Capital'));}catch(x){}try{document.dispatchEvent(new CustomEvent('tc-zona-avisos',{detail:v}));}catch(x){}try{document.dispatchEvent(new CustomEvent('tc-zona',{detail:window.tcZonaElegida()}));}catch(x){}var tp=document.getElementById('inicioTop');if(tp)setTimeout(function(){var g=tp.querySelector('.agc-box');if(g)g.scrollIntoView({behavior:'smooth',block:'start'});},150);});
  document.addEventListener('change',function(e){var t=e.target;if(!t||!t.classList||!t.classList.contains('agc-sel'))return;try{var v=t.value;localStorage.setItem('tc_zonaal',v);var cz=v==='todos'?'Toda la provincia':((window.tcDEPC||{})[v]||'Corrientes Capital');localStorage.setItem('tc_hoyloc',cz);}catch(x){}try{document.dispatchEvent(new CustomEvent('tc-zona-avisos',{detail:t.value}));}catch(x){}try{document.dispatchEvent(new CustomEvent('tc-zona',{detail:window.tcZonaElegida()}));}catch(x){}});
  document.addEventListener('tc-zona',function(ev){try{var P=window.tcPF||window.tcPron,top=document.getElementById('inicioTop');if(!P||!top)return;var z=window.tcZonaAlertas?window.tcZonaAlertas():((ev&&ev.detail)||window.tcZonaElegida()),h=window.tcAlertaGrande(P.smn,z.dep,z.loc,P,z.loc),old=top.querySelector(':scope > .ag'),t=document.createElement('div');t.innerHTML=h;var nu=t.firstElementChild;
    if(old){if(nu)old.replaceWith(nu);else old.remove();}else if(nu){var ref=document.getElementById('alertasDet')||document.getElementById('tcRiosTop')||document.getElementById('tc-hoy');if(ref&&ref.parentNode===top)top.insertBefore(nu,ref);else{var st=document.getElementById('satTop');if(st&&st.parentNode===top)top.insertBefore(nu,st);else top.insertBefore(nu,top.firstChild);}}
    [].forEach.call(document.querySelectorAll('.zcap'),function(e){e.innerHTML=window.tcZonaTexto?tcZonaTexto(P.smn,z.dep,z.loc,e.getAttribute('data-k')):e.innerHTML;});}catch(e){}});
  window.tcZonaTexto=function(smn,dep,loc,k){if(dep==='todos')dep='Capital';var ok=(smn||[]).some(function(a){var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return a.incluye_corrientes!==false&&(isNaN(h)||h>Date.now())&&alcanza(a,dep);}),n=dep==='Capital'?'la Capital':loc;return k==='frase'?(ok?', incluye a '+n:', no incluye a '+n):(ok?'Incluye '+n:'No incluye '+n);};
  function emiAl(a){var m=/(\d+)\/(\d+)\/(\d{4}),\s*(\d+):(\d+)/.exec(a.emision||'');return m?new Date(+m[3],m[2]-1,+m[1],+m[4],+m[5]).getTime():Date.parse(a.desde_iso||0)||0;}
  function ordenAl(x,y){var O={rojo:3,naranja:2,amarillo:1};return (O[y.nivel]||0)-(O[x.nivel]||0)||emiAl(y)-emiAl(x)||(y.incluye_capital?1:0)-(x.incluye_capital?1:0)||(Date.parse(y.hasta_iso||0)||0)-(Date.parse(x.hasta_iso||0)||0);}
  window.tcAlertasZonas=function(smn){var now=new Date(),S=(smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return isNaN(h)||h>now;});S=fusionAl(S);if(!S.length)return '';S.sort(ordenAl);
    var DS=['dom','lun','mar','mié','jue','vie','sáb'],hh=function(x){return x.getHours()+(x.getMinutes()?':'+String(x.getMinutes()).padStart(2,'0'):'');},C={rojo:'#c0392b',naranja:'#ef7d12',amarillo:'#e0b416'},N={rojo:'roja',naranja:'naranja',amarillo:'amarilla'};
    return '<details class="ag-z"><summary><b>Alertas vigentes por zona de la provincia ('+S.length+')</b></summary>'+S.map(function(a){var d=a.desde_iso?new Date(a.desde_iso):null,f=a.hasta_iso?new Date(a.hasta_iso):null;var en=d&&now>=d;
      return '<div class="ag-zr" style="border-left-color:'+(C[a.nivel]||C.amarillo)+'"><b>Alerta '+(N[a.nivel]||a.nivel)+'</b> por '+(a.fenomeno||'tormentas')+(d&&f?' · '+(en?'<b>en curso</b> desde las '+hh(d)+' h, hasta '+DS[f.getDay()]+' '+hh(f)+' h':'<b>comienza '+DS[d.getDay()]+' '+d.getDate()+'/'+(d.getMonth()+1)+' a las '+hh(d)+' h</b>, hasta las '+hh(f)+' h'):'')+(rgoX(a.rango_mm)?' · '+rgoX(a.rango_mm)[0]+' a '+rgoX(a.rango_mm)[1]+' mm':'')+(rafaga(a)?' · ráfagas hasta '+rafaga(a)+' km/h':'')+(granizo(a)?' · granizo':'')+'<br><small>📍 '+[].concat(a.zonas||[]).join('; ')+'</small></div>';}).join('')+'</details>';};
  /* Gráfico común: lluvia caída frente a lluvia esperada, con indicadores (tablero y simuladores) */
  var GL={};
  function jsonDe(id,url){var el=document.getElementById(id);if(el&&el.textContent&&el.textContent.length>2){try{return Promise.resolve(JSON.parse(el.textContent));}catch(e){}}
    if(!GL[url])GL[url]=fetch(url+'?v='+Math.floor(Date.now()/60000),{cache:'no-cache'}).then(function(r){return r.ok?r.json():{};}).catch(function(){return {};});return GL[url];}
  function nfx(v,d){return (+v).toLocaleString('es-AR',{minimumFractionDigits:d==null?1:d,maximumFractionDigits:d==null?1:d});}
  function escx(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  window.tcLluviaComp=function(box,o){if(!box)return;
    Promise.all([jsonDe('lluvia-data','/data/lluvia.json'),jsonDe('pron-data','/data/pron.json'),jsonDe('esp-data','/data/esperado_dia.json')]).then(function(R){
      var L=R[0]||{},PF=R[1]||{},E=R[2]||{},now=new Date(),cols=L.columnas||[],n=o.n,dep=o.dep||(n==='Corrientes Capital'?'Capital':n);
      var ES=(L.estaciones||[]).filter(function(s){var a=nrm(s.localidad),b=nrm(n);return a===b||a.indexOf(b+' (')===0||(o.est&&o.est.codigo!=null&&s.codigo==o.est.codigo);});
      var v=[];if(ES.length){var m=Math.max.apply(null,ES.map(function(s){return (s.valores||[]).length;}));for(var i=0;i<m;i++){var x=null;ES.forEach(function(s){var y=(s.valores||[])[i];if(y!=null)x=Math.max(x==null?0:x,+y);});v.push(x);}}
      var lh=null;for(var q=cols.length-1;q>=0&&lh==null;q--){var mm=/(\d{1,2})\s*h?/.exec(String(cols[q]).replace(/^\d+\/\d+\s*/,''));if(mm)lh=+mm[1]+(cols.length-1-q);}if(lh==null)lh=now.getHours();
      var end=new Date(now.getFullYear(),now.getMonth(),now.getDate(),lh%24),S=[],kd=function(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
      for(var j=0;j<v.length;j++)S.push({t:new Date(end.getTime()-(v.length-j)*36e5),obs:v[j],fc:null,past:true});
      if(!S.length)for(var j0=24;j0>=1;j0--)S.push({t:new Date(end.getTime()-j0*36e5),obs:null,fc:null,past:true});
      var hc=(n==='Corrientes Capital'&&PF.horario_capital)?PF.horario_capital:null;
      if(hc){S.forEach(function(x){var a=hc[kd(x.t)];if(a&&a[x.t.getHours()]!=null)x.fc=+a[x.t.getHours()];});for(var k=0;k<=35;k++){var tt=new Date(end.getTime()+k*36e5),a2=hc[kd(tt)];if(!a2)break;S.push({t:tt,obs:null,fc:+a2[tt.getHours()]||0,past:false});}}
      else for(var k2=0;k2<=35;k2++)S.push({t:new Date(end.getTime()+k2*36e5),obs:null,fc:null,past:false});
      var C=PF.ciudades||{},f=C[n]||(o.ref?C[o.ref]:null),bd=(function(){var m=/(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(PF.actualizado||'');return m?new Date(+m[3],+m[2]-1,+m[1]):new Date(now.getFullYear(),now.getMonth(),now.getDate());})(),dMM=function(dt){if(hc&&hc[kd(dt)])return Math.round(hc[kd(dt)].reduce(function(s2,x){return s2+(+x||0);},0)*10)/10;var off=Math.round((new Date(dt.getFullYear(),dt.getMonth(),dt.getDate())-bd)/864e5);var q=off===0?f&&f.hoy:off===1?f&&f.manana:null;return q&&q.mm!=null?+q.mm:null;},fh=dMM(now),fm=dMM(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1));
      var hoyO=0,tot24=0,hayO=v.some(function(x){return x!=null;}),restoF=0;S.forEach(function(x){if(x.past){tot24+=+x.obs||0;if(x.t.toDateString()===now.toDateString())hoyO+=+x.obs||0;}else if(x.t.toDateString()===now.toDateString())restoF+=+x.fc||0;});if(!hc)restoF=null;else{var hN=hc[kd(now)],cu=S.filter(function(x){return x.t.getHours()===now.getHours()&&x.t.toDateString()===now.toDateString();})[0];if(hN&&cu&&cu.past)restoF+=(+hN[now.getHours()]||0)*(1-now.getMinutes()/60);}
      var eOk=E.fecha===kd(now),esp=eOk&&E.ciudades?(E.ciudades[n]!=null?E.ciudades[n]:(o.ref&&E.ciudades[o.ref]!=null?E.ciudades[o.ref]:null)):null;
      var ORD={rojo:3,naranja:2,amarillo:1},NM={rojo:'roja',naranja:'naranja',amarillo:'amarilla'},CL={rojo:'#c0392b',naranja:'#ef7d12',amarillo:'#e0b416'},CT={rojo:'#c0392b',naranja:'#ef7d12',amarillo:'#b38a00'};
      var vis={},TODAS=[].concat(eOk?(E.alertas_del_dia||E.alertas||[]):[],PF.smn||[]).filter(function(a){var kk=a.nivel+a.desde_iso+a.hasta_iso+String(a.zonas);if(vis[kk])return false;vis[kk]=1;return alcanza(a,dep);});
      var SMN0=TODAS.filter(function(a){return /^Servicio Meteorol/.test(String(a.origen||''));});
      TODAS=TODAS.map(function(a){if(!/^Servicio Meteorol/.test(String(a.origen||''))||!a.hasta_iso)return a;var d=a.desde_iso?Date.parse(a.desde_iso):0,f2=Date.parse(a.hasta_iso);SMN0.forEach(function(b){var db=Date.parse(b.desde_iso);if(b!==a&&db>d&&db<f2)f2=db;});return f2<Date.parse(a.hasta_iso)?Object.assign({},a,{hasta_iso:new Date(f2).toISOString()}):a;});
      var hoyA=TODAS.filter(function(a){var d=a.desde_iso?Date.parse(a.desde_iso):0,f2=a.hasta_iso?Date.parse(a.hasta_iso):9e15,i0=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();return f2>i0&&d<i0+864e5;}),rg=null;hoyA.forEach(function(a){if(a.rango_mm&&(!rg||a.rango_mm[1]>rg[1]))rg=a.rango_mm;});
      var aMax=hoyA.slice().sort(function(a,b){return (ORD[b.nivel]||0)-(ORD[a.nivel]||0);})[0],vig=TODAS.some(function(a){var d=a.desde_iso?Date.parse(a.desde_iso):0,f2=a.hasta_iso?Date.parse(a.hasta_iso):9e15;return d<=now&&f2>now;});
      var m0=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).getTime(),m1=m0+864e5,AM=TODAS.filter(function(a){var d=a.desde_iso?Date.parse(a.desde_iso):0,f2=a.hasta_iso?Date.parse(a.hasta_iso):m1;return f2>m0&&d<m1;}),am=AM.slice().sort(function(a,b){return (ORD[b.nivel]||0)-(ORD[a.nivel]||0);})[0],rgm=null;AM.forEach(function(a){if(a.rango_mm&&(!rgm||a.rango_mm[1]>rgm[1]))rgm=a.rango_mm;});
      var ua=AM.length?Math.max(m0,Math.min.apply(null,AM.map(function(a){return a.desde_iso?Date.parse(a.desde_iso):m0;}))):0,ub=AM.length?Math.min(m1,Math.max.apply(null,AM.map(function(a){return a.hasta_iso?Date.parse(a.hasta_iso):m1;}))):0;
      var DS=['dom','lun','mar','mié','jue','vie','sáb'],man=new Date(m0),hh=now.getHours()+':'+String(now.getMinutes()).padStart(2,'0'),DD=function(t){return DS[t.getDay()]+' '+t.getDate()+'/'+(t.getMonth()+1);},FH=function(ms){var t=new Date(ms);if(t.getMinutes()>=59)t=new Date(ms+6e4);return DD(t)+' '+t.getHours()+(t.getMinutes()?':'+String(t.getMinutes()).padStart(2,'0'):'')+' h';};
      /* tarjeta compacta: título, valor y una línea clave; el detalle se despliega */
      var tile=function(c,t,val,sub,clave){return '<div class="tc-kt" style="border-left-color:'+c+'"><div class="tc-kt-t">'+t+'</div><div class="tc-kt-v" style="color:'+c+'">'+val+'</div>'+(clave?'<div class="tc-kt-c">'+clave+'</div>':'')+(sub?'<details class="tc-kt-d"><summary>Detalle</summary><div>'+sub+'</div></details>':'')+'</div>';};
      var t1=tile('var(--med,#2a7da0)','LLOVIÓ HOY',hayO?nfx(hoyO)+' mm':'<span style="font-size:.95rem">'+(ES.length?'sin datos':'sin estación')+'</span>','De 0 a '+hh+' h.'+(hayO?' Últimas 24 h: '+nfx(tot24)+' mm.':''),'hasta las '+hh+' h');
      var aR=aMax?(function(){var Z=hoyA.filter(function(a){return a.nivel===aMax.nivel;});return [Math.min.apply(null,Z.map(function(a){return a.desde_iso?Date.parse(a.desde_iso):now.getTime();})),Math.max.apply(null,Z.map(function(a){return a.hasta_iso?Date.parse(a.hasta_iso):now.getTime();}))];})():null;
      var pdT=(function(){var m=/(\d{1,2})\/(\d{1,2})\/\d{4},?\s*(\d{1,2}:\d{2})/.exec(E.pronostico_de||'');return m?m[1]+'/'+m[2]+' '+m[3]+' h':'';})();
      var sub2=(esp!=null?'Para '+escx(n)+', pronóstico al comenzar el día'+(pdT?' ('+pdT+')':'')+'.'+(fh!=null&&Math.abs(fh-esp)>=0.5?' Pronóstico actualizado: <b>'+nfx(fh)+' mm</b>.':''):'Para '+escx(n)+'.')
        +'<div style="margin-top:4px">'+(aMax?'<b style="color:'+CT[aMax.nivel]+'">Alerta '+(NM[aMax.nivel]||aMax.nivel)+'</b> (zona amplia): '+FH(aR[0])+' a '+FH(aR[1])+(rg?', hasta <b>'+rg[0]+' a '+rg[1]+' mm</b> donde golpeen las tormentas':'')+'.':'Sin alerta hoy.')+'</div>';
      if(hayO&&esp!=null&&(hoyO>0||now.getHours()>=12)){var df=hoyO-esp;sub2+='<div style="margin-top:4px;font-weight:800;color:var(--ink2,#3d4f57)">Hasta ahora: '+(df>0?'+':'')+nfx(df)+' mm. El día sigue.</div>';}
      var t2=tile('#d08a2e','PRONOSTICADO HOY',esp!=null?nfx(esp)+' mm':(rg?rg[0]+' a '+rg[1]+' mm':(fh!=null?nfx(fh)+' mm':'<span style="font-size:.95rem">sin registro</span>')),sub2,(aMax?'<b style="color:'+CT[aMax.nivel]+'">Alerta '+(NM[aMax.nivel]||aMax.nivel)+'</b>'+(rg?', '+rg[0]+' a '+rg[1]+' mm':''):'Sin alerta')+(fh!=null&&esp!=null&&Math.abs(fh-esp)>=0.5?'<br>Actualizado: '+nfx(fh)+' mm':''));
      var t3=tile('var(--prn,#7a5cc4)','RESTO DE HOY',(vig&&!(restoF>=0.5))?'<span style="font-size:1.05rem">🌦️ Tiempo inestable</span>':(restoF==null?(fh==null?'—':nfx(fh)+' mm <small style="font-size:.7rem">(total del día)</small>'):nfx(restoF)+' mm'),(vig&&!(restoF>=0.5))?'Lluvias intermitentes o lloviznas alternadas con momentos sin lluvia.':((restoF!=null?'Lo que falta del día en '+escx(n)+(fh!=null?', de los '+nfx(fh)+' mm del pronóstico actualizado':'')+'.':'')+(vig?' Con alerta vigente puede llover más.':'')),'de '+hh+' a 24 h');
      var t4=tile('var(--prn,#7a5cc4)','MAÑANA, '+DD(man).toUpperCase().replace(/^\S+ /,''),fm==null?'—':nfx(fm)+' mm',am?'<b style="color:'+CT[am.nivel]+'">Alerta '+(NM[am.nivel]||am.nivel)+'</b>: '+new Date(ua).getHours()+' a '+Math.round((ub-m0)/36e5)+' h'+(rgm?', '+rgm[0]+' a '+rgm[1]+' mm':'')+'.':'Sin alertas.',am?'<b style="color:'+CT[am.nivel]+'">Alerta '+(NM[am.nivel]||am.nivel)+'</b>'+(rgm?', '+rgm[0]+' a '+rgm[1]+' mm':''):'Sin alertas');
      var bita=(function(){var REG=[].concat(E.historial||[]);if(E.fecha)REG.push(E);REG=REG.filter(function(r){return r&&r.fecha;}).reverse();if(!REG.length)return '';
        var pk=function(c){return c?(c[n]!=null?c[n]:(o.ref&&c[o.ref]!=null?c[o.ref]:null)):null;},franja=function(arr){if(!arr)return '';var mx=Math.max.apply(null,arr.map(function(x){return +x||0;}));if(mx<0.5)return '';var H=[];arr.forEach(function(x,i){if((+x||0)>=Math.max(0.5,mx*0.4))H.push(i);});return H[0]===H[H.length-1]?H[0]+' h':H[0]+' a '+(H[H.length-1]+1)+' h';};
        var filas=REG.slice(0,20).map(function(r){var p2=r.fecha.split('-'),dt=new Date(+p2[0],+p2[1]-1,+p2[2]),hoyR=r.fecha===kd(now),pr=pk(r.ciudades),ob=pk(r.observado),obT=ob?Math.round(ob.reduce(function(s2,x){return s2+(+x||0);},0)*10)/10:null,obN=ob?ob.filter(function(x){return x!=null;}).length:0;
          var AL=(r.alertas_del_dia||r.alertas||[]).filter(function(a){return alcanza(a,dep);}),mxA=AL.slice().sort(function(a,b){return (ORD[b.nivel]||0)-(ORD[a.nivel]||0);})[0],rgA=null;AL.forEach(function(a){if(a.rango_mm&&(!rgA||a.rango_mm[1]>rgA[1]))rgA=a.rango_mm;});
          var efi='';if(ob&&AL.length){var mo=Math.max.apply(null,ob.map(function(x){return +x||0;}));if(mo>=1){var HM=[];ob.forEach(function(x,h){if((+x||0)>=mo*0.6)HM.push(h);});var cub=HM.filter(function(h){var tm=dt.getTime()+h*36e5+18e5;return AL.some(function(a){var d=a.desde_iso?Date.parse(a.desde_iso):0,f2=a.hasta_iso?Date.parse(a.hasta_iso):9e15;return d<=tm&&f2>tm;});}).length;efi=cub===HM.length?'<br><b style="color:var(--ok,#2f9e5b)">✔ La alerta cubrió las horas de mayor lluvia</b>':cub?'<br><b style="color:#d08a2e">◐ La alerta cubrió parte de las horas de mayor lluvia</b>':'<br><b style="color:#c0392b">✖ La lluvia más fuerte cayó fuera de la alerta</b>';}}
          var fo=franja(ob),fp=(n==='Corrientes Capital')?franja(r.horario_capital):'',df=(pr!=null&&obT!=null&&!hoyR)?obT-pr:null;
          return '<div style="border-top:1px solid var(--line,#d5dee3);padding:7px 0;display:grid;grid-template-columns:78px 1fr;gap:2px 8px;font-size:.8rem;line-height:1.35">'
            +'<div style="font-weight:900;color:var(--ink,#13262d)">'+DD(dt)+(hoyR?'<div style="font-size:.68rem;font-weight:800;color:#d08a2e">en curso</div>':'')+(mxA?'<div style="margin-top:2px"><span style="display:inline-block;padding:1px 6px;border-radius:6px;font-size:.66rem;font-weight:900;background:'+CL[mxA.nivel]+';color:'+(mxA.nivel==='amarillo'?'#3a2c00':'#fff')+'">'+(NM[mxA.nivel]||mxA.nivel).toUpperCase()+'</span></div>':'')+'</div>'
            +'<div><span style="color:#d08a2e;font-weight:800">Pronosticado: '+(pr!=null?nfx(pr)+' mm':'sin dato')+'</span>'+(fp?' <span style="color:var(--soft,#6b7c85)">(más fuerte '+fp+')</span>':'')
            +'<br><span style="color:var(--med,#2a7da0);font-weight:800">Llovió: '+(obT!=null?nfx(obT)+' mm':'sin dato')+'</span>'+(fo?' <span style="color:var(--soft,#6b7c85)">(más fuerte '+fo+')</span>':'')+(obT!=null&&obN<24&&!hoyR?' <span style="color:var(--soft,#6b7c85)">('+obN+' de 24 h medidas)</span>':'')
            +(rgA?'<br><span style="color:var(--soft,#6b7c85)">Rango de la alerta: '+rgA[0]+' a '+rgA[1]+' mm</span>':'')
            +efi+(df!=null?'<br><b style="color:'+(Math.abs(df)<=Math.max(1.5,pr*0.15)?'var(--ok,#2f9e5b)':'#d08a2e')+'">Diferencia: '+(df>0?'+':'')+nfx(df)+' mm'+(Math.abs(df)<=Math.max(1.5,pr*0.15)?', acertado':df>0?', llovió más':', llovió menos')+'</b>':'')+'</div></div>';}).join('');
        return '<details class="tcbit" style="margin-top:10px;background:var(--bg,#f3f6f8);border-radius:12px;padding:8px 10px"><summary style="cursor:pointer;font-weight:900;font-size:.9rem;color:var(--ink,#13262d)">📒 Bitácora: pronosticado y llovido, día por día</summary><div style="font-size:.72rem;color:var(--soft,#6b7c85);margin:4px 0 2px">Pronosticado: pronóstico vigente al comenzar cada día. Llovió: estaciones de medición de '+escx(n)+'. El registro se guarda todos los días.</div>'+filas+'</details>';})();
      /* serie larga: días anteriores registrados + últimas 24 h + pronóstico */
      var HREG=[].concat(E.historial||[]);if(E.fecha)HREG.push(E);var RBD={};HREG.forEach(function(r){if(r&&r.fecha)RBD[r.fecha]=r;});
      var pkL=function(c){return c?(c[n]!=null?c[n]:(o.ref&&c[o.ref]!=null?c[o.ref]:null)):null;};
      var DIAS=Object.keys(RBD).sort().filter(function(k){var r=RBD[k];return pkL(r.observado)||(n==='Corrientes Capital'&&r.horario_capital);}).slice(-7);
      if(DIAS.length){var p0=DIAS[0].split('-'),T0=new Date(+p0[0],+p0[1]-1,+p0[2]).getTime(),PRE=[];for(var tt0=T0;tt0<S[0].t.getTime();tt0+=36e5)PRE.push({t:new Date(tt0),obs:null,fc:null,past:true});S=PRE.concat(S);}
      S.forEach(function(x){if(!x.past)return;var r=RBD[kd(x.t)];if(!r)return;var ob=pkL(r.observado);if(ob&&ob[x.t.getHours()]!=null&&(x.obs==null||ob[x.t.getHours()]>x.obs))x.obs=ob[x.t.getHours()];if(n==='Corrientes Capital'&&r.horario_capital)x.fc=r.horario_capital[x.t.getHours()];});
      var vA={},ALL=[];[].concat(TODAS,[].concat.apply([],HREG.map(function(r){return (r&&(r.alertas_del_dia||r.alertas))||[];}))).forEach(function(a){var kk=a.nivel+a.desde_iso+a.hasta_iso+String(a.zonas);if(vA[kk]||!alcanza(a,dep))return;vA[kk]=1;ALL.push(a);});
      function svg(big){var PPH=big?13:7,H=big?392:302,FS=big?11:9.5,N=S.length,X0=4,W=X0+N*PPH+8,X1=W-8,TOP=50,BOT=H-72,bw=PPH,xs=function(i){return X0+i*bw;};
        var mx=Math.max(2,Math.max.apply(null,S.map(function(x){return Math.max(x.obs||0,x.fc||0);}))),st=[0.5,1,1.5,2,3,4,5,10].filter(function(z){return z*4>=mx*1.2;})[0]||20;mx=st*4;var y=function(q){return BOT-(q/mx)*(BOT-TOP);};
        var T=function(x,yy,t,a,c,w,s2){return '<text x="'+x.toFixed(1)+'" y="'+yy.toFixed(1)+'" text-anchor="'+(a||'start')+'" font-size="'+(s2||FS)+'" font-weight="'+(w||500)+'" fill="'+(c||'var(--soft,#6b7c85)')+'" font-family="Archivo,sans-serif">'+t+'</text>';},g='',ax='';
        var t0=S[0].t.getTime(),tN=S[N-1].t.getTime()+36e5,xt=function(ms){return X0+(ms-t0)/(tN-t0)*(N*PPH);};
        var SMN=ALL.filter(function(a){return /^Servicio Meteorol/.test(String(a.origen||''));}),RG=ALL.map(function(a){var d=a.desde_iso?Date.parse(a.desde_iso):t0,f2=a.hasta_iso?Date.parse(a.hasta_iso):tN;if(/^Servicio Meteorol/.test(String(a.origen||'')))SMN.forEach(function(b){var db=Date.parse(b.desde_iso);if(b!==a&&db>d&&db<f2)f2=db;});return {n:a.nivel,d:d,f:f2};});
        var SEG=[],cur=null;for(var ms=t0;ms<tN;ms+=9e5){var lv=null;RG.forEach(function(r){if(r.d<=ms&&r.f>ms&&(!lv||ORD[r.n]>ORD[lv]))lv=r.n;});if(!cur||cur.n!==lv){if(cur)cur.f=ms;cur={n:lv,d:ms,f:ms};SEG.push(cur);}}if(cur)cur.f=tN;
        var FIL=[[],[],[]],NMa={rojo:'Roja',naranja:'Naranja',amarillo:'Amarilla'};
        SEG.filter(function(x){return x.n;}).forEach(function(x){var xa=xt(x.d),xb=xt(x.f),c=CL[x.n];g+='<rect x="'+xa.toFixed(1)+'" y="'+TOP+'" width="'+Math.max(1,xb-xa).toFixed(1)+'" height="'+(BOT-TOP)+'" fill="'+c+'" opacity=".12"/><rect x="'+xa.toFixed(1)+'" y="'+(TOP-12)+'" width="'+Math.max(1,xb-xa).toFixed(1)+'" height="6" fill="'+c+'"/>';
          if(xb-xa>=10||x.n==='rojo'){var cx=(xa+xb)/2,lw=NMa[x.n].length*(FS-1.5)*0.6+6,ra=0;while(ra<2&&FIL[ra].some(function(q2){return !(cx+lw/2<q2[0]||cx-lw/2>q2[1]);}))ra++;FIL[ra].push([cx-lw/2,cx+lw/2]);g+=T(cx,TOP-15-ra*10,NMa[x.n],'middle',CT[x.n],800,FS-1.5);}});
        for(var k=0;k<=4;k++){var vv=mx*k/4,yy=y(vv);g+='<line x1="'+X0+'" y1="'+yy.toFixed(1)+'" x2="'+X1+'" y2="'+yy.toFixed(1)+'" stroke="var(--line,#d5dee3)" stroke-width=".7"'+(k?' stroke-dasharray="2 3"':'')+'/>';ax+=T(26,yy+3,nfx(vv,vv%1?1:0),'end');}
        ax+=T(26,TOP-4,'mm/h','end',null,700,FS-1.5);
        var VL=function(X,yv,q,c,d){if(q<(d?0.1:0.05))return '';var yy=Math.max(TOP+4,yv-3);return '<text transform="translate('+X.toFixed(1)+' '+yy.toFixed(1)+') rotate(-90)" font-size="'+(big?9.5:7.6)+'" font-weight="800" fill="'+c+'" font-family="Archivo,sans-serif" dominant-baseline="middle">'+nfx(q,d?1:(q<1?2:1))+'</text>';};
        S.forEach(function(x,i){var X=xs(i),w=Math.max(1,bw-1.2);if(x.past){if(x.fc>0)g+='<rect x="'+X.toFixed(1)+'" y="'+y(x.fc).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+(BOT-y(x.fc)).toFixed(1)+'" rx="1.5" fill="none" stroke="var(--prn,#7a5cc4)" stroke-width="1" opacity=".75"/>';
            if(x.obs==null)g+='<rect x="'+X.toFixed(1)+'" y="'+(BOT-2)+'" width="'+w.toFixed(1)+'" height="2" fill="var(--line,#d5dee3)"/>';else if(x.obs>0)g+='<rect x="'+X.toFixed(1)+'" y="'+y(x.obs).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+Math.max(1.5,BOT-y(x.obs)).toFixed(1)+'" rx="1.5" fill="var(--med,#2a7da0)"/>'+VL(X+w/2,y(x.obs),x.obs,'var(--med,#2a7da0)');}
          else if(x.fc>0)g+='<rect x="'+X.toFixed(1)+'" y="'+y(x.fc).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+(BOT-y(x.fc)).toFixed(1)+'" rx="1.5" fill="var(--prn,#7a5cc4)" opacity=".85"/>'+VL(X+w/2,y(x.fc),x.fc,'var(--prn,#7a5cc4)',1);});
        if(!hc){var mid=m0;[[xt(end.getTime()),xt(Math.min(mid,tN)),fh,'hoy (total)'],[xt(mid),X1,fm,'mañana']].forEach(function(b){if(b[1]-b[0]<20)return;g+='<rect x="'+(b[0]+2).toFixed(1)+'" y="'+(TOP+8)+'" width="'+(b[1]-b[0]-4).toFixed(1)+'" height="'+(BOT-TOP-8)+'" rx="8" fill="var(--prn,#7a5cc4)" opacity=".10"/>'+T((b[0]+b[1])/2,TOP+(BOT-TOP)/2,b[2]==null?'sin dato':nfx(b[2])+' mm','middle','var(--prn,#7a5cc4)',900,FS+5)+T((b[0]+b[1])/2,TOP+(BOT-TOP)/2+FS+4,b[3],'middle','var(--prn,#7a5cc4)',700,FS-0.5);});}
        var xn=xt(now.getTime());g+=T(xn-6,TOP+FS+2,'◀ LO QUE LLOVIÓ','end','var(--med,#2a7da0)',900,FS)+T(xn+6,TOP+FS+2,'LO QUE SE ESPERA ▶','start','var(--prn,#7a5cc4)',900,FS);
        g+='<line x1="'+xn.toFixed(1)+'" y1="'+(TOP-4)+'" x2="'+xn.toFixed(1)+'" y2="'+(BOT+3)+'" stroke="var(--ink,#13262d)" stroke-width="1.3"/><rect x="'+(xn-24).toFixed(1)+'" y="'+(BOT+4)+'" width="48" height="'+(FS+5)+'" rx="5" fill="var(--ink,#13262d)"/>'+T(xn,BOT+4+FS+0.5,'AHORA','middle','var(--card,#fff)',900,FS-1);
        /* separadores y resumen de cada día */
        var DT={};S.forEach(function(x){var k2=kd(x.t),d2=DT[k2]||(DT[k2]={o:0,on:0,f:0,fn:0,i:S.indexOf(x)});if(x.past&&x.obs!=null){d2.o+=x.obs;d2.on++;}if(x.fc!=null){d2.f+=x.fc;d2.fn++;}});
        Object.keys(DT).forEach(function(k2){var d2=DT[k2],xa=xs(d2.i),x0=S[d2.i].t,hoyD=k2===kd(now),fut=x0.getTime()>now.getTime(),reg=RBD[k2],pe=reg?pkL(reg.ciudades):null;
          if(x0.getHours()===0)g+='<line x1="'+xa.toFixed(1)+'" y1="'+(TOP-20)+'" x2="'+xa.toFixed(1)+'" y2="'+(BOT+48)+'" stroke="var(--ink2,#3d4f57)" stroke-width=".8" stroke-dasharray="1 2"/>';
          var lx=xa+4;g+=T(lx,BOT+30,DS[x0.getDay()]+' '+x0.getDate()+'/'+(x0.getMonth()+1)+(hoyD?' (hoy)':''),'start','var(--ink,#13262d)',800,FS);
          var pz=pe!=null?pe:(d2.fn?d2.f:null),lin=(pz!=null?'pron. '+nfx(pz)+' mm':'')+(!fut&&d2.on?(pz!=null?' · ':'')+'cayó '+nfx(d2.o)+' mm':'');if(lin)g+=T(lx,BOT+43,lin,'start','var(--ink2,#3d4f57)',700,FS-1);});
        /* eje horizontal: marca en cada hora y la hora escrita cada 3 horas (cada 2 en la vista ampliada), para leer cuándo llovió y cuándo se espera */
        S.forEach(function(x,i){var h=x.t.getHours(),cx=xs(i)+bw/2,cada=big?2:3;g+='<line x1="'+cx.toFixed(1)+'" y1="'+BOT+'" x2="'+cx.toFixed(1)+'" y2="'+(BOT+(h%cada===0?4:2))+'" stroke="var(--ink2,#3d4f57)" stroke-width="'+(h%cada===0?1:.5)+'"/>';
          if(h%cada===0&&Math.abs(cx-xn)>27)g+=T(cx,BOT+14,(h<10?'0':'')+h+'h','middle','var(--ink2,#3d4f57)',800,FS);});
        g+=T(X0,BOT+52+FS,'Hora del día (eje horizontal); barras: milímetros por hora','start','var(--soft,#6b7c85)',600,FS-1.5);
        g+='<line x1="'+X0+'" y1="'+BOT+'" x2="'+X1+'" y2="'+BOT+'" stroke="var(--ink2,#3d4f57)"/>';
        return '<div style="display:flex;align-items:stretch"><svg width="30" height="'+H+'" viewBox="0 0 30 '+H+'" style="flex:0 0 30px;display:block;max-width:none;width:30px;height:'+H+'px">'+ax+'</svg><div class="tcsc" data-xn="'+xn.toFixed(0)+'" style="overflow-x:auto;flex:1;-webkit-overflow-scrolling:touch;scrollbar-width:thin"><svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" style="display:block;max-width:none;width:'+W+'px;height:'+H+'px" role="img" aria-label="Lluvia caída y esperada en '+escx(n)+', días anteriores, hoy y mañana">'+g+'</svg></div></div>';}
      var alSc=function(root){[].forEach.call(root.querySelectorAll('.tcsc'),function(sc){var go=function(){var xn2=+sc.getAttribute('data-xn')||0;sc.scrollLeft=Math.max(0,xn2-sc.clientWidth*0.45);};if(sc.clientWidth)go();if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(e2){if(e2.isIntersecting&&!sc.getAttribute('data-ok')){sc.setAttribute('data-ok','1');go();io.disconnect();}});});io.observe(sc);}});};
      box.innerHTML='<h3 style="margin:0 0 8px;font-size:1.05rem">🌧️ Lluvia caída y esperada en '+escx(n)+'</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 10px">'+t1+t2+t3+t4+'</div>'+(vig?'<div style="font-size:.74rem;color:var(--soft,#6b7c85);margin:0 0 8px;padding:6px 8px;border-left:3px solid #d08a2e;background:rgba(208,138,46,.08);border-radius:6px">⚠️ <b>Tiempo muy inestable.</b> Lo que muestran el gráfico y los indicadores puede no coincidir con lo que ocurre en tu zona en este momento. Se actualiza con la observación directa y con las mediciones de las estaciones, que se publican al cerrar cada hora.</div>':'')+'<div style="font-size:.74rem;font-weight:800;color:var(--soft,#6b7c85);margin:0 0 2px">◀ Deslizá para ver días anteriores · ▶ hoy y mañana</div><div class="tcgl-g" style="cursor:zoom-in" title="Tocá para ampliar">'+svg(false)+'</div>'
        +'<div style="display:flex;flex-wrap:wrap;gap:6px 14px;font-size:.78rem;color:var(--ink2,#3d4f57);margin-top:4px"><span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--med,#2a7da0);margin-right:4px"></i>Lluvia caída, hora por hora</span><span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--prn,#7a5cc4);margin-right:4px"></i>'+(hc?'Lluvia esperada, hora por hora':'Lluvia esperada por día')+'</span>'+(hc?'<span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;border:1.5px solid var(--prn,#7a5cc4);margin-right:4px;box-sizing:border-box"></i>Lo que se había pronosticado, en días pasados</span>':'')+'<span><i style="display:inline-block;width:14px;height:10px;border-radius:2px;background:linear-gradient(90deg,#c0392b 33%,#ef7d12 33% 66%,#e0b416 66%);margin-right:4px"></i>Alertas de hoy y previstas</span></div>'
        +(!hayO?'<p style="font-size:.78rem;color:var(--soft,#6b7c85);margin:6px 0 0">'+(ES.length?'La estación de '+escx(n)+' no reportó datos en las últimas 24 horas.':'Esta localidad no tiene estación de medición propia en la red del SNIH.')+'</p>':'')+(o.ref&&!C[n]?'<p style="font-size:.78rem;color:var(--soft,#6b7c85);margin:4px 0 0">Pronóstico de '+escx(o.ref)+', la ciudad de referencia más cercana.</p>':'')+bita;
      alSc(box);var gz=box.querySelector('.tcgl-g');gz.onclick=function(){var m=document.createElement('div');m.style.cssText='position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;padding:16px';m.innerHTML='<div style="background:var(--card,#fff);border-radius:16px;padding:12px;width:100%;max-width:900px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b style="color:var(--ink,#13262d)">'+escx(n)+': lluvia caída y esperada</b><button type="button" style="font:inherit;font-weight:800;border:0;border-radius:999px;padding:6px 14px;background:#1f6f8b;color:#fff">Cerrar</button></div>'+svg(true)+'</div>';m.onclick=function(e){if(e.target===m||e.target.tagName==='BUTTON')m.remove();};document.body.appendChild(m);alSc(m);};
    });};
  /* Gráficos ampliables: cartel titilante y vista grande al tocar */
  window.tcAmpliable=function(el,titulo){if(!el||el.getAttribute('data-amp'))return;el.setAttribute('data-amp','1');var w=document.createElement('div');w.className='tc-amp';w.innerHTML='🔍 Tocá el gráfico para agrandarlo';el.parentNode.insertBefore(w,el);el.style.cursor='zoom-in';
    if(el.onclick)return;el.addEventListener('click',function(){var sv=el.querySelector('svg')||(el.tagName.toLowerCase()==='svg'?el:null);if(!sv)return;var m=document.createElement('div');m.style.cssText='position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.88);display:flex;align-items:center;justify-content:center;padding:12px';
      var c=sv.cloneNode(true);c.removeAttribute('width');c.removeAttribute('height');c.style.cssText='width:100%;height:auto;display:block;max-height:78vh';
      m.innerHTML='<div style="background:var(--card,#fff);border-radius:16px;padding:12px;width:100%;max-width:1000px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px"><b style="color:var(--ink,#13262d)">'+(titulo||'')+'</b><button type="button" style="font:inherit;font-weight:800;border:0;border-radius:999px;padding:6px 14px;background:#1f6f8b;color:#fff">Cerrar</button></div></div>';m.firstChild.appendChild(c);m.onclick=function(e){if(e.target===m||e.target.tagName==='BUTTON')m.remove();};document.body.appendChild(m);});};
  function ampliarTodo(){[['#cmpG','Lluvia caída y esperada'],['.tcgl-g','Lluvia caída y esperada'],['#hChart','Evolución de la altura del río'],['#hOtro','Evolución de la altura del río'],['#lcap','Lluvia hora por hora'],['#hcap','Pronóstico hora por hora'],['#evserie','Evacuados']].forEach(function(x){[].forEach.call(document.querySelectorAll(x[0]),function(el){var host=el.tagName.toLowerCase()==='svg'&&el.parentNode&&el.parentNode.children.length>1?el:el;window.tcAmpliable(host,x[1]);});});
    [].forEach.call(document.querySelectorAll('#kpiG svg'),function(sv){window.tcAmpliable(sv,'Evolución');});}
  /* 5. Arranque */
  function iniciar(){
    /* al abrir o recargar el tablero se empieza siempre desde arriba (salvo enlaces a una sección) */
    try{if('scrollRestoration' in history)history.scrollRestoration='manual';}catch(e){}
    if(!location.hash){window.scrollTo(0,0);window.addEventListener('load',function(){window.scrollTo(0,0);});}
    estilo();menu();
    guiaInicial();resumir();setTimeout(ampliarTodo,1500);setTimeout(ampliarTodo,4000);resetVis();setTimeout(resumir,1500);setTimeout(resumir,4000);window.addEventListener('hashchange',function(){if(location.hash==='#instalar')aviso(true);});var ib=document.getElementById('tc-inst-btn');if(ib){ib.hidden=false;ib.onclick=function(){aviso(true);};}
    if(esIOS||inApp)aviso(false);
    cargarDatos().then(fusionarSMN).then(ejecutarPagina).then(function(){
      return Promise.all([fetch('/data/config.json',{cache:'no-cache'}).then(function(r){return r.json();}).catch(function(){return {};}),listas()]);
    }).then(function(r){reportes(r[0],r[1][0],r[1][1]);alertasPush(r[0]);});
    if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(function(reg){try{reg.update();}catch(e){}}).catch(function(){});
      /* si se publica una versión nueva del sitio, recargar una sola vez para mostrarla */
      var recargado=false;navigator.serviceWorker.addEventListener('controllerchange',function(){if(recargado||window.tcVidOcupado)return;recargado=true;location.reload();});}
    window.addEventListener('message',function(e){var d=e.data||{};if(d.tcOcupado!=null)window.tcVidOcupado=!!d.tcOcupado;});
    /* al volver a abrir la app (o volver a la pestaña), traer los datos más recientes */
    var abierto=Date.now(),oculto=null;
    function fresca(){if(document.visibilityState!=='visible'||window.tcVidOcupado)return;var t0=oculto||abierto;if(Date.now()-t0>2*60000||Date.now()-abierto>10*60000){location.reload();}}
    document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')oculto=Date.now();else{fresca();oculto=null;}});
    window.addEventListener('pageshow',function(e){if(e.persisted&&!window.tcVidOcupado)location.reload();});
    window.addEventListener('focus',function(){if(Date.now()-abierto>10*60000)fresca();});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',iniciar);else iniciar();
})();

/* Satélite en el cartel de alerta: miniatura en vivo que se toca y se amplía, con la animación de las últimas horas
   (cuadros GOES-19 cada 10 minutos que guarda el ciclo de GitHub) y accesos al radar y al satélite en vivo del SMN. */
(function(){
  var css='.ag-sat{margin:10px 0}.ag-sat a.sx{display:flex;gap:10px;align-items:center;text-decoration:none;color:inherit;background:rgba(0,0,0,.22);border-radius:14px;padding:8px;cursor:pointer}'+
    '.ag-sat .sth{position:relative;flex:none;width:118px;height:75px;border-radius:10px;overflow:hidden;background:#000}.ag-sat .sth img{width:100%;height:100%;object-fit:cover;display:block}'+
    '.ag-sat .sth i{position:absolute;left:5px;top:5px;background:#e5484d;color:#fff;font:800 .6rem Archivo,sans-serif;font-style:normal;padding:2px 6px;border-radius:999px;animation:tcPul 1.6s infinite}'+
    '.ag-sat .sth u{position:absolute;right:4px;bottom:4px;background:rgba(0,0,0,.65);color:#fff;font:800 .62rem Archivo,sans-serif;text-decoration:none;padding:1px 5px;border-radius:6px}'+
    '.ag-sat b{display:block;font-size:1rem;line-height:1.2}.ag-sat small{display:block;font-size:.8rem;opacity:.9;margin-top:2px}.ag-sat .sv2{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}'+
    '.ag-sat .sv2 a{flex:1 1 120px;text-align:center;text-decoration:none;font-weight:800;font-size:.82rem;border-radius:999px;padding:7px 10px;background:#fff;color:#0c3f52}'+
    '@keyframes tcPul{0%,100%{opacity:1}50%{opacity:.45}}'+
    '#tc-satv{position:fixed;inset:0;z-index:9998;background:#061015;display:flex;flex-direction:column;color:#fff;font:400 .92rem Archivo,system-ui,sans-serif}'+
    '#tc-satv .hd{display:flex;align-items:center;gap:8px;padding:10px 12px}#tc-satv .hd b{flex:1;font-size:1.05rem}#tc-satv .x{border:0;background:#fff;color:#0c3f52;font-weight:900;border-radius:999px;padding:7px 13px;font-size:.95rem}'+
    '#tc-satv .im{flex:1;overflow:auto;display:flex;align-items:center;justify-content:center;touch-action:pan-x pan-y pinch-zoom}#tc-satv .im img{max-width:100%;max-height:100%;transition:width .2s}#tc-satv .im.z img{max-width:none;max-height:none;width:220%}'+
    '#tc-satv .ct{padding:10px 12px calc(12px + env(safe-area-inset-bottom,0px));background:rgba(255,255,255,.06)}#tc-satv .tm{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}#tc-satv .tm b{font-size:1.25rem}'+
    '#tc-satv input[type=range]{width:100%}#tc-satv .bt{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}#tc-satv .bt button,#tc-satv .bt a{flex:1 1 90px;text-align:center;border:0;border-radius:999px;padding:9px 10px;font:800 .85rem Archivo,sans-serif;text-decoration:none;background:#1f6f8b;color:#fff}#tc-satv .bt a{background:#fff;color:#0c3f52}'+
    '#tc-satv .ly{font-size:.75rem;opacity:.8;margin-top:6px;line-height:1.35}';
  var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
  var SAT=null,carg=null;
  function datos(){if(!carg)carg=fetch('/data/sat.json',{cache:'no-cache'}).then(function(r){return r.json();}).then(function(j){SAT=j;return j;}).catch(function(){return null;});return carg;}
  function hora(s){return String(s||'').replace(/^.*?,\s*/,'');}
  function dur(n){var m=n*10,h=Math.floor(m/60),r=m%60;return h?(h+' h'+(r?' '+r+' min':'')):m+' min';}
  /* sin alerta vigente: el satélite va arriba de todo, en su propio recuadro */
  function sinAlerta(){var v0=document.getElementById('satNoAl');if(v0)v0.remove();return;var top=document.getElementById('inicioTop'),hay=document.querySelector('.ag'),na=document.getElementById('satNoAl');
    if(hay&&na){na.remove();return;}if(!top||hay||na||!document.getElementById('capRes'))return;
    na=document.createElement('div');na.id='satNoAl';na.style.cssText='margin:12px 0;padding:12px;border-radius:18px;background:linear-gradient(135deg,#0c3f52,#1f6f8b);color:#fff';
    na.innerHTML='<div style="font-weight:900;font-size:1.05rem;margin-bottom:2px">🛰️ El cielo sobre Corrientes, ahora</div><div class="ag-sat"></div>';top.insertBefore(na,top.firstChild);}
  function pintar(){sinAlerta();var L=document.querySelectorAll('.ag-sat:empty');if(!L.length)return;datos().then(function(S){if(!S||!S.url)return;var n=(S.cuadros||[]).length;
    [].forEach.call(document.querySelectorAll('.ag-sat:empty'),function(el){
      el.innerHTML='<a class="sx" role="button" tabindex="0"><span class="sth"><img src="'+S.url+'?v='+encodeURIComponent(S.captura_utc||'')+'" alt="Foto satelital de las nubes sobre Corrientes" loading="lazy"><i>● EN VIVO</i><u style="text-transform:none">'+(n>1?'▶ '+dur(n):'🔍')+'</u></span><span><b>🛰️ Así se ven las tormentas desde el satélite</b><small>Foto de las '+hora(S.captura)+'. '+(n>1?'Tocá para ver cómo avanzaron en '+(n>=6?'las últimas '+dur(n):'los últimos '+dur(n))+'.':'Tocá para ampliarla.')+'</small></span></a>'+
        '<div class="sv2"><a href="https://www.smn.gob.ar/radar" target="_blank" rel="noopener">📡 Radar en vivo</a><a href="https://www.smn.gob.ar/satelite" target="_blank" rel="noopener">🛰️ Satélite en vivo</a></div>';
      var a=el.querySelector('a.sx');a.onclick=function(){abrir();};a.onkeydown=function(e){if(e.key==='Enter')abrir();};});});}
  function abrir(){datos().then(function(S){if(!S)return;var C0=(S.cuadros&&S.cuadros.length?S.cuadros:[{url:S.url,hora:hora(S.captura)}]),C=C0,i=C.length-1,tim=null;
    var v=document.createElement('div');v.id='tc-satv';v.setAttribute('role','dialog');v.setAttribute('aria-modal','true');
    v.innerHTML='<div class="hd"><b>🛰️ Tormentas vistas desde el satélite</b><button class="x" type="button">Cerrar ✕</button></div><div class="im"><img alt="Foto satelital de las nubes sobre Corrientes y la región"></div>'+
      '<div class="ct"><div class="tm"><span>'+(C.length>1?'Animación de '+dur(C.length)+', un cuadro cada 10 min':'Última foto')+'</span><b class="h"></b></div>'+(C.length>1?'<input type="range" min="0" max="'+(C.length-1)+'" value="'+(C.length-1)+'" aria-label="Elegí la hora">':'')+
      '<div class="bt">'+(C.length>1?'<button type="button" class="pl">⏸ Pausa</button>':'')+'<button type="button" class="zm">🔍 Ampliar</button>'+(C.length>1?'<button type="button" class="dv" style="background:#f0a020;color:#2b1d00">📥 Video para redes</button>':'')+'<a href="https://www.smn.gob.ar/radar" target="_blank" rel="noopener">📡 Radar en vivo</a><a href="https://www.smn.gob.ar/satelite" target="_blank" rel="noopener">🛰️ Satélite en vivo</a></div>'+
      '<div class="arch" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center"><label style="font-size:.8rem">📅 Día <select class="ad" style="font:inherit;font-size:.85rem;padding:5px;border-radius:8px"><option value="">Últimas horas</option></select></label><label style="font-size:.8rem">de <select class="a1" style="font:inherit;font-size:.85rem;padding:5px;border-radius:8px"></select></label><label style="font-size:.8rem">a <select class="a2" style="font:inherit;font-size:.85rem;padding:5px;border-radius:8px"></select></label></div>'+
      '<div class="ly">Verde, amarillo y rojo: nubes de tormenta; cuanto más rojo, más intensa. Corrientes está entre los ríos Paraná y Uruguay, al sur de Paraguay. Satélite GOES-19 (NOAA); cada foto llega con unos 20 a 30 minutos de demora. Hora de Argentina.</div></div>';
    document.body.appendChild(v);var im=v.querySelector('.im img'),hb=v.querySelector('.h'),rg=v.querySelector('input'),pl=v.querySelector('.pl');
    C.forEach(function(c){var p=new Image();p.src=c.url;});
    function ver(k){i=k;im.src=C[i].url;hb.textContent=C[i].hora+' h'+(i===C.length-1?' (última)':'');if(rg)rg.value=i;}
    function paso(){ver(i>=C.length-1?0:i+1);tim=setTimeout(paso,i===C.length-1?1800:450);}
    function parar(){clearTimeout(tim);tim=null;if(pl)pl.textContent='▶ Reproducir';}
    function seguir(){if(C.length<2)return;clearTimeout(tim);if(pl)pl.textContent='⏸ Pausa';tim=setTimeout(paso,300);}
    ver(C.length>1?0:i);seguir();
    /* archivo de los días con alerta: elegir el día y el rango horario */
    var ad=v.querySelector('.ad'),a1=v.querySelector('.a1'),a2=v.querySelector('.a2'),ARQ=null;a1.parentNode.style.display=a2.parentNode.style.display='none';
    fetch('/assets/sat/archivo/indice.json',{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).then(function(j){if(!j||!j.dias)return;ARQ=j;
      Object.keys(j.dias).sort().reverse().forEach(function(d){var o=document.createElement('option');o.value=d;o.textContent=d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4)+' ('+j.dias[d].length+' fotos)';ad.appendChild(o);});}).catch(function(){});
    function rearmar(){parar();var d=ad.value;if(!d||!ARQ){C=C0;}else{var H=ARQ.dias[d],x=+a1.value||0,y=a2.value===''?H.length-1:+a2.value;if(y<x){var t=x;x=y;y=t;}
        C=H.slice(x,y+1).map(function(h){return {url:ARQ.base+'/'+d+'/'+h.replace(':','')+'.jpg',hora:h};});}
      C.forEach(function(c){var p=new Image();p.src=c.url;});if(rg){rg.max=C.length-1;}v.querySelector('.tm span').textContent=C.length>1?'Animación de '+dur(C.length)+(d?', '+d.slice(8,10)+'/'+d.slice(5,7):'')+', un cuadro cada 10 min':'Una foto';ver(0);seguir();}
    ad.onchange=function(){var d=ad.value;if(d&&ARQ){var H=ARQ.dias[d];a1.innerHTML=a2.innerHTML=H.map(function(h,k){return '<option value="'+k+'">'+h+' h</option>';}).join('');a1.value=0;a2.value=H.length-1;a1.parentNode.style.display=a2.parentNode.style.display='';}else{a1.parentNode.style.display=a2.parentNode.style.display='none';}rearmar();};
    a1.onchange=a2.onchange=rearmar;
    if(rg)rg.oninput=function(){parar();ver(+rg.value);};if(pl)pl.onclick=function(){tim?parar():seguir();};
    v.querySelector('.zm').onclick=function(){var b=v.querySelector('.im');b.classList.toggle('z');this.textContent=b.classList.contains('z')?'🔍 Achicar':'🔍 Ampliar';};
    im.ondblclick=function(){v.querySelector('.zm').click();};
    var dv=v.querySelector('.dv');if(dv)dv.onclick=function(){parar();video(C,S,dv);};
    function cerrar(){clearTimeout(tim);v.remove();document.removeEventListener('keydown',esc2);}function esc2(e){if(e.key==='Escape')cerrar();}
    v.querySelector('.x').onclick=cerrar;document.addEventListener('keydown',esc2);});}
  /* video MP4 para Facebook e Instagram (formato 4:5, 1080 x 1350), armado en el propio dispositivo con los cuadros del satélite */
  function cargarImg(u){return new Promise(function(ok,no){var im=new Image();im.onload=function(){ok(im);};im.onerror=no;im.src=u;});}
  function cargarMuxer(){if(window.Mp4Muxer)return Promise.resolve();return new Promise(function(ok,no){var sc=document.createElement('script');sc.src='/assets/vendor/mp4-muxer.min.js';sc.onload=ok;sc.onerror=no;document.head.appendChild(sc);});}
  function video(C,S,btn){var txt0=btn.textContent;btn.disabled=true;btn.textContent='⏳ Armando el video…';
    var W=1080,H=1350,FPS=10,PASO=5,FIN=25,cv=document.createElement('canvas');cv.width=W;cv.height=H;var g=cv.getContext('2d');
    var hoy=new Date(),fecha=('0'+hoy.getDate()).slice(-2)+'/'+('0'+(hoy.getMonth()+1)).slice(-2)+'/'+hoy.getFullYear();
    function cuadro(im,c,k){g.fillStyle='#061015';g.fillRect(0,0,W,H);
      g.fillStyle='#0c3f52';g.fillRect(0,0,W,250);g.fillStyle='#9fd8ec';g.font='800 34px Archivo,Arial,sans-serif';g.fillText('TABLERO CIUDADANO DE CORRIENTES',60,80);
      g.fillStyle='#fff';g.font='900 64px Archivo,Arial,sans-serif';g.fillText('Así avanzan las tormentas',60,160);g.font='700 38px Archivo,Arial,sans-serif';g.fillStyle='#d6e8ee';g.fillText('Vistas desde el satélite, '+fecha,60,218);
      var ih=Math.round(W*im.naturalHeight/im.naturalWidth),iy=262;g.drawImage(im,0,iy,W,ih);
      g.fillStyle='rgba(0,0,0,.65)';g.fillRect(W-330,iy+20,300,96);g.fillStyle='#fff';g.font='900 72px Archivo,Arial,sans-serif';g.textAlign='right';g.fillText(c.hora+' h',W-50,iy+94);g.textAlign='left';
      var by=iy+ih+28,p=(k+1)/C.length;g.fillStyle='#223640';g.fillRect(60,by,W-120,16);g.fillStyle='#f0a020';g.fillRect(60,by,(W-120)*p,16);
      g.fillStyle='#d6e8ee';g.font='700 30px Archivo,Arial,sans-serif';g.fillText(C[0].hora+' h',60,by+54);g.textAlign='right';g.fillText(C[C.length-1].hora+' h',W-60,by+54);g.textAlign='left';
      g.fillStyle='#fff';g.font='700 32px Archivo,Arial,sans-serif';
      ['Verde, amarillo y rojo: nubes de tormenta.','Cuanto más rojo, más intensa.'].forEach(function(t,i){g.fillText(t,60,by+104+i*42);});
      g.fillStyle='#1f6f8b';g.fillRect(0,H-150,W,150);g.fillStyle='#fff';g.font='900 42px Archivo,Arial,sans-serif';tcAP(g,'Alertas y datos oficiales en tu celular:',60,H-88);
      g.fillStyle='#ffd27a';g.font='900 44px Archivo,Arial,sans-serif';g.fillText('tablerocorrientes.github.io',60,H-36);
      g.fillStyle='#9fb8c0';g.font='600 22px Archivo,Arial,sans-serif';g.fillText('Satélite GOES-19, NOAA. Hora de Argentina.',60,H-150-14);}
    function terminar(blob,ext){var nom='tormentas_corrientes_'+hoy.getFullYear()+('0'+(hoy.getMonth()+1)).slice(-2)+('0'+hoy.getDate()).slice(-2)+'_'+C[C.length-1].hora.replace(':','')+'.'+ext;
      var f=null;try{f=new File([blob],nom,{type:blob.type});}catch(e){}
      var bajar=function(){var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=nom;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},4000);};
      if(f&&navigator.canShare&&navigator.canShare({files:[f]}))navigator.share({files:[f],title:'Así avanzan las tormentas sobre Corrientes',text:'Tablero Ciudadano de Corrientes: tablerocorrientes.github.io'}).catch(bajar);else bajar();
      btn.disabled=false;btn.textContent='✅ Video listo ('+(blob.size/1048576).toFixed(1)+' MB)';setTimeout(function(){btn.textContent=txt0;},6000);}
    function error(){btn.disabled=false;btn.textContent='No se pudo armar el video en este dispositivo';setTimeout(function(){btn.textContent=txt0;},5000);}
    Promise.all(C.map(function(c){return cargarImg(c.url);})).then(function(IM){
      var total=C.length*PASO+FIN;
      if(window.VideoEncoder&&window.VideoFrame){return cargarMuxer().then(function(){
        var cods=['avc1.640028','avc1.4d0028','avc1.42e028'];
        return (function prueba(i){if(i>=cods.length)throw new Error('sin códec');return VideoEncoder.isConfigSupported({codec:cods[i],width:W,height:H,bitrate:4e6,framerate:FPS}).then(function(r){return r.supported?cods[i]:prueba(i+1);});})(0).then(function(cod){
          var mux=new Mp4Muxer.Muxer({target:new Mp4Muxer.ArrayBufferTarget(),video:{codec:'avc',width:W,height:H},fastStart:'in-memory'});
          var enc=new VideoEncoder({output:function(ch,meta){mux.addVideoChunk(ch,meta);},error:function(){}});
          enc.configure({codec:cod,width:W,height:H,bitrate:4e6,framerate:FPS});
          var n=0;for(var k=0;k<C.length;k++){cuadro(IM[k],C[k],k);var rep=k===C.length-1?PASO+FIN:PASO;for(var r=0;r<rep;r++){var fr=new VideoFrame(cv,{timestamp:Math.round(n*1e6/FPS),duration:Math.round(1e6/FPS)});enc.encode(fr,{keyFrame:r===0});fr.close();n++;}}
          return enc.flush().then(function(){mux.finalize();terminar(new Blob([mux.target.buffer],{type:'video/mp4'}),'mp4');});});});}
      /* sin WebCodecs (algunos iPhone): grabación de la animación con el grabador del navegador */
      if(!window.MediaRecorder||!cv.captureStream)throw new Error('sin grabador');
      var tipo=['video/mp4','video/webm;codecs=vp9','video/webm'].filter(function(t){return MediaRecorder.isTypeSupported(t);})[0];var rec=new MediaRecorder(cv.captureStream(FPS),tipo?{mimeType:tipo,videoBitsPerSecond:4e6}:{}),partes=[];
      rec.ondataavailable=function(e){if(e.data.size)partes.push(e.data);};rec.onstop=function(){var t=rec.mimeType||'video/webm';terminar(new Blob(partes,{type:t}),/mp4/.test(t)?'mp4':'webm');};
      rec.start();var k=0;(function sig(){if(k>=C.length){setTimeout(function(){rec.stop();},FIN*100);return;}cuadro(IM[k],C[k],k);k++;setTimeout(sig,PASO*100);})();
    }).catch(error);}
  window.tcSatAbrir=abrir;
  new MutationObserver(function(){pintar();}).observe(document.documentElement,{childList:true,subtree:true});
  pintar();
})();

/* Tiempo presente según los aeropuertos (METAR del SMN): si está lloviendo ahora, aunque las estaciones de lluvia
   todavía no hayan publicado la hora en curso. Se muestra en el cartel de alerta y arriba de la lluvia medida. */
(function(){
  var st=document.createElement('style');st.textContent='.tc-ahora:not(:empty){margin:10px 0;padding:9px 11px;border-radius:12px;background:rgba(0,0,0,.22);font-size:.92rem;line-height:1.4}.tc-ahora b{font-size:1rem}.tc-ahora .ah{display:block}.tc-ahora small{display:block;opacity:.8;font-size:.75rem;margin-top:3px}#blkMed .tc-ahora:not(:empty){background:rgba(31,111,139,.10);color:var(--ink)}';document.head.appendChild(st);
  var P=null;
  function datos(){if(!P)P=fetch('/data/tiempo_presente.json',{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});return P;}
  function pintar(){var L=document.querySelectorAll('.tc-ahora:empty');if(!L.length)return;datos().then(function(j){if(!j||!j.aeropuertos)return;
    var A=Object.keys(j.aeropuertos).map(function(k){return j.aeropuertos[k];}).filter(function(a){var h=Date.parse(a.hora_iso);return !h||Date.now()-h<3*36e5;});
    if(!A.length)return;A.sort(function(a,b){return (/^Corrientes/.test(b.lugar)?1:0)-(/^Corrientes/.test(a.lugar)?1:0)||(b.lloviendo?1:0)-(a.lloviendo?1:0);});
    var ll=A.filter(function(a){return a.lloviendo||a.tormenta;});
    var lin=function(a){var ic=a.tormenta?'⛈️':a.lloviendo?'🌧️':'·';return '<span class="ah">'+ic+' <b>'+a.lugar+'</b>: '+a.estado+(a.rafagas_kmh?', ráfagas de '+a.rafagas_kmh+' km/h':a.viento_kmh>=30?', viento de '+a.viento_kmh+' km/h':'')+' <span style="opacity:.75">('+a.hora+' h)</span></span>';};
    var html='<div style="font-size:.72rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;opacity:.85">Ahora, según los aeropuertos</div>'+lin(A[0])+(A.length>1?'<details class="tc-kt-d"><summary>Otros '+(A.length-1)+' aeropuertos</summary><div>'+A.slice(1).map(lin).join('')+'<small>Partes oficiales de los aeropuertos (SMN), cada 30 a 60 minutos. Indican si llueve, no cuánto: los milímetros los publican las estaciones al cerrar cada hora.</small></div></details>':'');
    [].forEach.call(document.querySelectorAll('.tc-ahora:empty'),function(el){el.innerHTML=html;});});}
  function enMed(){var b=document.getElementById('lTit');if(b&&!document.getElementById('tcAhoraMed')){var d=document.createElement('div');d.className='tc-ahora';d.id='tcAhoraMed';b.parentNode.insertBefore(d,b);}}
  new MutationObserver(function(){enMed();pintar();}).observe(document.documentElement,{childList:true,subtree:true});enMed();pintar();
})();

/* Llamado a registrar, casi al comienzo de la página y titilante */
(function(){
  var st=document.createElement('style');st.textContent='#tc-regTop{display:flex;align-items:center;gap:10px;width:100%;margin:12px 0;padding:12px 14px;border:0;border-radius:16px;cursor:pointer;text-align:left;font:inherit;color:#2a1600;background:linear-gradient(90deg,#ff9f1c,#ffcf4a);box-shadow:0 4px 14px rgba(0,0,0,.18);animation:tcRegB 1.8s ease-in-out infinite}#tc-regTop .ic{font-size:1.7rem;flex:none}#tc-regTop b{display:block;font-size:1.08rem;font-weight:900;line-height:1.2;text-transform:uppercase}#tc-regTop small{display:block;font-size:.85rem;margin-top:2px}#tc-regTop .fl{margin-left:auto;font-size:1.5rem;font-weight:900}@keyframes tcRegB{0%,100%{transform:scale(1);box-shadow:0 4px 14px rgba(0,0,0,.18)}50%{transform:scale(1.025);box-shadow:0 0 0 6px rgba(255,159,28,.35)}}@media (prefers-reduced-motion:reduce){#tc-regTop{animation:none}}';document.head.appendChild(st);
  function poner(){var top=document.getElementById('inicioTop');if(!top||document.getElementById('tc-regTop'))return;
    var b=document.createElement('button');b.type='button';b.id='tc-regTop';b.className='tc-go-rep';
    b.innerHTML='<span class="ic"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></span><span><b>¿Qué pasa en tu barrio?</b><small>Registrá un aporte o hacé una consulta. Puede ser anónimo.</small></span><span class="fl">›</span>';
    top.insertBefore(b,top.firstChild);}
  new MutationObserver(poner).observe(document.documentElement,{childList:true,subtree:true});poner();
})();

/* Aspecto profesional: tarjetas compactas y textos largos plegados con "Ver más" */
(function(){
  var st=document.createElement('style');st.textContent=
   '.tc-kt{background:var(--bg,#f3f6f8);border-radius:10px;padding:8px 10px;border-left:3px solid;min-width:0}'+
   '.tc-kt-t{font-size:.66rem;color:var(--soft,#6b7c85);font-weight:800;letter-spacing:.05em;text-transform:uppercase}'+
   '.tc-kt-v{font-size:1.45rem;font-weight:900;line-height:1.1;margin:2px 0}'+
   '.tc-kt-c{font-size:.74rem;color:var(--ink2,#3d4f57);line-height:1.3}'+
   '.tc-kt-d{margin-top:4px}.tc-kt-d summary{cursor:pointer;font-size:.7rem;font-weight:800;color:var(--soft,#6b7c85);list-style:none}.tc-kt-d summary::after{content:" ▾"}.tc-kt-d[open] summary::after{content:" ▴"}.tc-kt-d summary::-webkit-details-marker{display:none}.tc-kt-d>div{font-size:.74rem;line-height:1.35;color:var(--ink2,#3d4f57);margin-top:3px}'+
   '.tc-clamp{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}'+
   '.tc-vm{display:inline-block;margin:2px 0 6px;border:0;background:none;padding:0;font:inherit;font-size:.8rem;font-weight:800;color:var(--water,#1f6f8b);cursor:pointer}';
  document.head.appendChild(st);
  /* plegar párrafos largos (más de ~240 caracteres) fuera de formularios, tablas, alertas y paneles */
  var EXC='.v24,.pubs,form,table,.tc-sh,#tc-hoy,#tc-push,#tc-satv,.ag-big,.ag-xl,.tc-kt,.tc-ahora,.ag-hr,#tc-rep,details>summary,.tc-vm,nav,header';
  function plegar(){[].forEach.call(document.querySelectorAll('main p, .w p, section p, .s'),function(p){
    if(p.dataset.tcPl||p.closest(EXC))return;var t=(p.textContent||'').trim();if(t.length<240)return;p.dataset.tcPl='1';
    p.classList.add('tc-clamp');var b=document.createElement('button');b.type='button';b.className='tc-vm';b.textContent='Ver más ▾';
    b.onclick=function(){var ab=p.classList.toggle('tc-clamp');b.textContent=ab?'Ver más ▾':'Ver menos ▴';};p.insertAdjacentElement('afterend',b);});}
  var tm=null;new MutationObserver(function(){clearTimeout(tm);tm=setTimeout(plegar,400);}).observe(document.documentElement,{childList:true,subtree:true});setTimeout(plegar,1500);
})();

/* Inicio compacto: lo esencial a la vista y el resto desplegable */
(function(){
  var st=document.createElement('style');st.textContent='.tc-plg{margin:8px 0;border:1px solid var(--line,#d5dee3);border-radius:12px;background:var(--card,#fff)}.tc-plg>summary{cursor:pointer;list-style:none;padding:11px 14px;font-weight:800;font-size:.95rem;display:flex;align-items:center;gap:8px;color:var(--ink,#13262d)}.tc-plg>summary::-webkit-details-marker{display:none}.tc-plg>summary::after{content:"▾";margin-left:auto;color:var(--soft,#6b7c85)}.tc-plg[open]>summary::after{content:"▴"}.tc-plg>summary small{font-weight:600;color:var(--soft,#6b7c85);font-size:.78rem}.tc-plg>.tc-plgc{padding:0 10px 10px}.tc-pi{flex:none;display:inline-grid;place-items:center;width:26px;height:26px;border-radius:7px;color:var(--pc);background:color-mix(in srgb,var(--pc) 15%,transparent)}.ag .tc-pi{color:#fff;background:rgba(255,255,255,.15)}@media(max-width:560px){.tc-plg>summary small{display:none}}#capRes .capb>.sth:first-child{display:none}#resumenG .ki{color:var(--kc);border-radius:8px;width:26px;height:26px}#resumenG .kt{font-size:.64rem}#resumenG .ks{display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}#resumenG .kv{font-size:1.45rem}'+
    '.ag .tc-plg{background:rgba(0,0,0,.18);border-color:rgba(255,255,255,.25)}.ag .tc-plg>summary{color:#fff}.ag .tc-plg>summary small,.ag .tc-plg>summary::after{color:rgba(255,255,255,.8)}'+
    '.ag .ag-hr{font-size:.92rem}.ag .ag-k{font-size:.85rem}';document.head.appendChild(st);
  function envolver(nodos,titulo,sub){nodos=nodos.filter(Boolean);if(!nodos.length||nodos[0].closest('.tc-plg'))return null;var d=document.createElement('details');d.className='tc-plg';d.innerHTML='<summary>'+titulo+(sub?' <small>'+sub+'</small>':'')+'</summary><div class="tc-plgc"></div>';nodos[0].parentNode.insertBefore(d,nodos[0]);var c=d.lastChild;nodos.forEach(function(n){c.appendChild(n);});return d;}
  function previo(el){var p=el&&el.previousElementSibling;return p&&p.classList.contains('sth')?p:null;}
  function compactar(){
    var tmt=null,top=document.getElementById('inicioTop'),ag=top&&top.querySelector(':scope > .ag'),rgt=top&&top.querySelector(':scope > #tc-regTop'),tmt=top&&top.querySelector(':scope > #temas');/* el orden de los bloques lo fija 'Orden de la portada' */
    var zan2=document.getElementById('zonasAneg'),rg2=document.getElementById('resumenG');if(zan2&&rg2&&zan2.closest('.tc-plg')&&rg2.parentNode)rg2.parentNode.insertBefore(zan2,rg2.nextSibling);
    var stp=document.getElementById('satTop'),sfg=document.getElementById('satFig');if(stp&&sfg&&sfg.parentNode!==stp&&!sfg.hidden)stp.appendChild(sfg);if(sfg&&!sfg.dataset.tcOrd){var bx=sfg.firstElementChild,rb=sfg.querySelector('a[href*="smn.gob.ar/radar"]'),bw=rb&&rb.parentNode;if(bx&&bw&&bw.parentNode===bx){var vb=[].filter.call(bx.children,function(c){return c!==bw&&/evolución completa|Ver cómo avanzaron|Ampliar/.test(c.textContent)&&c.textContent.length<80;})[0];if(vb){sfg.dataset.tcOrd='1';bx.insertBefore(bw,vb.nextSibling);}}}if(false){;}
    var ll=document.querySelector('.ag .ag-ll');if(ll&&ll.textContent.trim().length>20)envolver([ll],'<span class="tc-pi" style="--pc:#3b9eff"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 16v-4"/><path d="M11 16V8"/><path d="M15 16v-6"/><path d="M19 16V5"/></svg></span>Lluvia caída y esperada, hora por hora','gráfico e indicadores');
    var cb=document.querySelector('#capRes .capb'),rg=document.getElementById('resumenG'),sit=document.getElementById('sitG'),kp=document.getElementById('kpiG');
    if(cb&&rg&&sit&&kp&&!cb.dataset.tcComp&&rg.textContent.trim().length>30){cb.dataset.tcComp='1';
      var srg=previo(rg);if(srg)cb.insertBefore(srg,cb.firstChild);cb.insertBefore(rg,srg?srg.nextSibling:cb.firstChild);
      var zan=document.getElementById('zonasAneg');if(zan)cb.insertBefore(zan,rg.nextSibling);
      envolver([previo(sit),sit],'<span class="tc-pi" style="--pc:#e5484d"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v2h6V3"/><path d="M9 11h6"/><path d="M9 15h4"/></svg></span>Estado de situación en la provincia','emergencia, alertas y medidas');
      envolver([previo(kp),kp],'<span class="tc-pi" style="--pc:#8e7cf0"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-7"/></svg></span>Evolución','río, lluvia y evacuados en el tiempo');
      var zb=cb.querySelector(':scope > .zbox');if(zb)envolver([previo(zb),zb],'<span class="tc-pi" style="--pc:#12a594"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="M20 12h2"/><path d="m19.1 4.9-1.4 1.4"/><path d="M15.9 13.1A4 4 0 0 0 8.4 10"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/></svg></span>Próximos días en la Capital','lluvia y temperatura');}
  }
  var tm=null;new MutationObserver(function(){clearTimeout(tm);tm=setTimeout(compactar,300);}).observe(document.documentElement,{childList:true,subtree:true});setTimeout(compactar,1200);
})();

/* al tocar un tema, abrir también los desplegables que lo contienen */
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.tema[data-t],#temabar button[data-t]');if(!b)return;setTimeout(function(){var el=document.getElementById(b.getAttribute('data-t'));if(!el)return;var p=el.parentElement,ab=false;while(p){if(p.tagName==='DETAILS'&&!p.open){p.open=true;ab=true;}p=p.parentElement;}if(el.tagName==='DETAILS')el.open=true;if(ab)window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-60,behavior:'smooth'});},350);},true);

/* "Hoy en tu localidad": resumen corto del día, elegible por localidad, al comienzo del tablero */
(function(){
  var PROV='Toda la provincia',CIU=['Corrientes Capital','Goya','Esquina','Bella Vista','Saladas','Mercedes','Curuzú Cuatiá','Paso de los Libres','Santo Tomé','Gobernador Virasoro','Ituzaingó','Monte Caseros'];
  var DEPC={'Capital':'Corrientes Capital','San Cosme':'Corrientes Capital','Itatí':'Corrientes Capital','Berón de Astrada':'Corrientes Capital','General Paz':'Corrientes Capital','San Luis del Palmar':'Corrientes Capital','Empedrado':'Corrientes Capital','Goya':'Goya','Lavalle':'Goya','Esquina':'Esquina','Bella Vista':'Bella Vista','San Roque':'Bella Vista','Saladas':'Saladas','Mburucuyá':'Saladas','Concepción':'Saladas','San Miguel':'Ituzaingó','Ituzaingó':'Ituzaingó','Mercedes':'Mercedes','Curuzú Cuatiá':'Curuzú Cuatiá','Sauce':'Curuzú Cuatiá','Paso de los Libres':'Paso de los Libres','San Martín':'Paso de los Libres','Santo Tomé':'Santo Tomé','General Alvear':'Santo Tomé','Monte Caseros':'Monte Caseros'};
  var PUE={'Corrientes Capital':['Paraná','Corrientes'],'Goya':['Paraná','Goya'],'Esquina':['Paraná','Esquina'],'Bella Vista':['Paraná','Bella Vista'],'Ituzaingó':['Paraná','Ituzaingó'],'Santo Tomé':['Uruguay','Santo Tomé'],'Gobernador Virasoro':['Uruguay','Santo Tomé'],'Paso de los Libres':['Uruguay','Paso de los Libres'],'Monte Caseros':['Uruguay','Monte Caseros']};
  var DS=['dom','lun','mar','mié','jue','vie','sáb'];
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function nf(v){return String(v).replace('.',',');}
  function cielo(res,mm,prob){res=res||'Variable';var ll=/lluv|llovizn|torment|chaparr/i.test(res);
    if(mm==null||(mm<0.5&&(prob||0)<40))return (ll?'Mayormente nublado':res)+', sin lluvia prevista';
    return (ll?res:res+', con lluvia')+' ('+(mm<1?'menos de 1 mm':'unos '+Math.round(mm)+' mm')+')';}
  function loc0(){try{var l=localStorage.getItem('tc_hoyloc');if(l&&(l===PROV||CIU.indexOf(l)>=0))return l;var p=JSON.parse(localStorage.getItem('tc-push')||'null');if(p&&p.deptos==='todos')return PROV;if(p&&p.deptos&&DEPC[p.deptos.split(',')[0]])return DEPC[p.deptos.split(',')[0]];}catch(e){}return 'Corrientes Capital';}
  window.tcDEPC=DEPC;document.addEventListener('tc-zona',function(){var l=loc0();if(l!==loc){loc=l;try{pintar();}catch(e){}}});
  window.tcZonaAlertas=function(){try{var p=JSON.parse(localStorage.getItem('tc-push')||'null');if(p&&p.deptos&&window.Notification&&Notification.permission==='granted'){var d=String(p.deptos).split(',')[0];
    if(d==='todos')return {loc:PROV,dep:'todos'};if(d==='Capital')return {loc:'Corrientes Capital',dep:'Capital'};var c=DEPC[d];return {loc:(c&&c!=='Corrientes Capital'&&c===d)?c:d,dep:d};}var za=localStorage.getItem('tc_zonaal');if(za){if(za==='todos')return {loc:PROV,dep:'todos'};if(za==='Capital')return {loc:'Corrientes Capital',dep:'Capital'};return {loc:za,dep:za};}}catch(e){}return window.tcZonaElegida();};
  window.tcZonaElegida=function(){var l=loc0();return {loc:l,dep:l===PROV?'todos':l==='Corrientes Capital'?'Capital':l};};
  function sv(x){return '<svg viewBox="0 0 24 24" width="46" height="46" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+x+'</svg>';}
  var NUBE='<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z"/>';
  function icono(res,mm,prob){res=res||'';var seca=(mm==null||(mm<0.5&&(prob||0)<40));
    if(/torment/i.test(res)&&!seca)return [sv('<path d="M6 16.3A5 5 0 0 1 8 7h1.3A8 8 0 1 1 20 15"/><path d="m13 11-3 5h4l-3 5"/>'),'#b69cff'];
    if(!seca)return [sv('<path d="M20 16.6A5 5 0 0 0 18 7h-1.3A8 8 0 1 0 4 15.3"/><path d="M8 15v5"/><path d="M12 17v5"/><path d="M16 15v5"/>'),'#5ab6ff'];
    if(/despej|soleado/i.test(res))return [sv('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),'#f5b833'];
    if(/parcial|algo nubl|variable/i.test(res))return [sv('<path d="M12 2v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="M20 12h2"/><path d="m19.1 4.9-1.4 1.4"/><path d="M15.9 13.1A4 4 0 0 0 8.4 10"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>'),'#f5b833'];
    return [sv(NUBE),'#a9bcc6'];}
  var P=null,R=null,T=null,TA=null,loc=loc0();var AER={'Corrientes Capital':'SARC','Paso de los Libres':'SARL','Ituzaingó':'SARP'};
  function r1(v){v=Math.round(v*10)/10;return String(v).replace('.',',');}
  function actual(ex,l){var c=TA&&TA.ciudades&&TA.ciudades[l||loc],xt=c&&c.externa,xe=xt?(xt.google!=null?[xt.google,'Google']:xt.metno!=null?[xt.metno,'MET Norway']:null):null;
    if(c&&c.temp!=null&&c.hora_iso){var fr=(Date.now()-Date.parse(c.hora_iso))<3*36e5;
      if(fr&&(c.propia||c.distancia_km<=60))return {t:r1(c.temp),of:1,f:'oficial del SMN, '+c.estacion+(c.propia?'':' ('+c.distancia_km+' km)')+', '+c.hora+' h'+(c.st!=null?'. Sensación térmica '+r1(c.st)+' °C ('+(c.st_hora||c.hora)+' h)':'')+(c.max_med!=null&&c.lecturas_hoy>1?'. Máxima medida hoy: '+r1(c.max_med)+' °C':'')+(xe?'. Referencia externa ('+xe[1]+'): '+r1(xe[0])+' °C':'')};
      if(xe)return {t:Math.round(xe[0]),of:0,f:'estimada ('+xe[1]+', no oficial). '+(c.propia?'Última medición oficial del SMN':'Estación oficial más cercana, '+c.estacion+' a '+c.distancia_km+' km')+': '+r1(c.temp)+' °C a las '+c.hora+' h'};}
    return actual0(ex,l);}
  function actual0(ex,l){var a=AER[l||loc],m=a&&T&&T.aeropuertos&&T.aeropuertos[a];if(m){var q=/\s(M?\d{1,2})\/(M?\d{1,2})(\s|$)/.exec(' '+(m.texto_original||'')+' ');if(q){var v=parseInt(q[1].replace('M','-'),10);var hh=new Date(m.hora_iso||0);if(!isNaN(v)&&Date.now()-hh<3*36e5)return {t:v,f:'medida a las '+m.hora+' h'+(a==='SARP'?' en Posadas':'')};}}var x=ex&&ex.actual;if(x&&x.temp!=null)return {t:x.temp,f:'estimada, '+x.hora+' h'};return null;}
  var BOX=null;function caja(){if(BOX)return BOX;BOX=document.createElement('section');BOX.id='tc-hoy';BOX.className='tc-hoy';return BOX;}
  function icoC(r,m,p,z){z=z||26;return icono(r,m,p)[0].replace('width="46" height="46"','width="'+z+'" height="'+z+'"');}
  function cTmp(t){return t>=35?' style="color:#e0452b"':t>=32?' style="color:#e08a1b"':'';}
  function tira(ex,h,f){var D=[];if(h&&h.fecha===f)D.push(h);(ex.dias||[]).forEach(function(d){if(d.fecha>f&&D.length<5)D.push(d);});if(!D.length)return '';
    var mx=Math.max.apply(null,D.map(function(d){return d.tmax||0;})),cal=D.filter(function(d){return d.tmax>=35;}),llu=D.filter(function(d){return (d.prob||0)>=60&&(d.mm||0)>=5;});
    var nar=[];if(cal.length){var u=cal[cal.length-1],du=new Date(u.fecha+'T12:00:00');nar.push('🔥 <b>Calor extremo'+(cal[0].fecha===f?(cal.length>1?' hasta el '+DS[du.getDay()]+' '+du.getDate():' hoy'):'')+'</b>, máximas de hasta '+mx+' °C. Hidratate y evitá el sol del mediodía.');}
    if(llu.length){var l0=new Date(llu[0].fecha+'T12:00:00');nar.push('⛈️ <b>Lluvias y tormentas desde '+(llu[0].fecha===f?'hoy':'el '+DS[l0.getDay()]+' '+l0.getDate())+'</b>, unos '+Math.round(llu.reduce(function(a,d){return a+(d.mm||0);},0))+' mm en total en estos días.');}
    return '<div class="tc-tira">'+D.map(function(d){var dd=new Date(d.fecha+'T12:00:00');var ic=icono(d.resumen,d.mm,d.prob);
      return '<div class="tc-td'+(d.fecha===f?' hoy':'')+'"><b>'+(d.fecha===f?'Hoy':DS[dd.getDay()]+' '+dd.getDate())+'</b><span style="color:'+ic[1]+'">'+icoC(d.resumen,d.mm,d.prob)+'</span><i'+cTmp(d.tmax)+'>'+d.tmax+'°</i><small>'+d.tmin+'°</small><em>💧 '+(d.prob||0)+'%</em></div>';}).join('')+'</div>'+
      (nar.length?'<p class="tc-tira-n">'+nar.join('<br>')+'</p>':'');}
  function tira3(ex,f){var D=(ex.dias||[]).filter(function(d){return d.fecha>f;}).slice(0,3);if(!D.length)return '';
    var cal=D.filter(function(d){return d.tmax>=35;}).length,llu=D.filter(function(d){return (d.prob||0)>=60&&(d.mm||0)>=5;});
    var nar=[];if(cal)nar.push('🔥 Calor fuerte '+(cal===D.length?'los tres días':'en '+cal+' de los 3 días')+', hasta '+Math.max.apply(null,D.map(function(d){return d.tmax;}))+' °C.');
    if(llu.length){var d0=new Date(llu[0].fecha+'T12:00:00');nar.push('⛈️ Lluvias o tormentas desde el '+DS[d0.getDay()]+' '+d0.getDate()+', unos '+Math.round(llu.reduce(function(a,d){return a+(d.mm||0);},0))+' mm.');}
    return '<div class="tc-t3"><b>Próximos 3 días</b><div class="tc-tira" style="grid-template-columns:repeat(3,1fr)">'+D.map(function(d){var dd=new Date(d.fecha+'T12:00:00');var ic=icono(d.resumen,d.mm,d.prob);
      return '<div class="tc-td"><b>'+DS[dd.getDay()]+' '+dd.getDate()+'</b><span style="color:'+ic[1]+'">'+icoC(d.resumen,d.mm,d.prob)+'</span><i'+cTmp(d.tmax)+'>'+d.tmax+'°</i><small>mín '+d.tmin+'°</small><em>💧 '+(d.prob||0)+'%'+((d.mm||0)>=1?' · '+Math.round(d.mm)+' mm':'')+'</em></div>';}).join('')+'</div>'+(nar.length?'<p class="tc-tira-n">'+nar.join(' ')+'</p>':'')+'</div>';}
  function t3prov(ex,f){var D=(ex.dias||[]).filter(function(d){return d.fecha>f;}).slice(0,3);return D.map(function(d){return '<i'+cTmp(d.tmax)+'>'+d.tmax+'°</i>';}).join('');}
  function provincia(f){var C=((P.extendido||{}).ciudades)||{},filas=[],mx=null;
    CIU.forEach(function(c){var ex=C[c];if(!ex)return;var h=ex.hoy||{};if(h.fecha!==f)return;var A=actual(ex,c);filas.push([c,ex,h,A]);if(!mx||h.tmax>mx[2].tmax)mx=[c,ex,h];});
    if(!filas.length)return '<p class="tc-hoy-x">El pronóstico de hoy se está actualizando.</p>';
    var cal=filas.filter(function(x){return x[2].tmax>=35;}).length;
    return (cal?'<p class="tc-pv-al">🔥 Calor extremo en '+cal+' de '+filas.length+' ciudades. La máxima más alta de hoy: <b>'+mx[2].tmax+' °C en '+esc(mx[0])+'</b>.</p>':'<p class="tc-pv-al">La máxima más alta de hoy: <b>'+mx[2].tmax+' °C en '+esc(mx[0])+'</b>.</p>')+
      '<div class="tc-pv"><div class="tc-pv-c"><span></span><span>Ahora</span><span>Máx</span><span>Mín</span><span></span><span>Máx. 3 días</span></div>'+filas.map(function(x){var h=x[2],A=x[3];
      return '<button type="button" class="tc-pv-r" data-c="'+esc(x[0])+'"><span>'+esc(x[0].replace('Corrientes Capital','Capital').replace('Gobernador Virasoro','Virasoro'))+'</span><b'+(A?cTmp(parseFloat(String(A.t).replace(',','.'))):'')+'>'+(A?A.t+'°'+(A.of?'<sup class="tc-of">✓</sup>':''):'–')+'</b><i'+cTmp(h.tmax)+'>'+h.tmax+'°</i><small>'+h.tmin+'°</small><span style="color:'+icono(h.resumen,h.mm,h.prob)[1]+'">'+icoC(h.resumen,h.mm,h.prob,20)+'</span><span class="t3">'+t3prov(x[1],f)+'</span></button>';}).join('')+'</div>'+
      '<p class="tc-hoy-u">✓ Temperatura medida por el SMN (oficial, estación propia o a menos de 60 km). Sin ✓: estimación externa (MET Norway), porque no hay estación oficial cercana o su último dato tiene más de 3 horas. Máxima y mínima: pronóstico de modelos, no oficial. Las alertas son oficiales del SMN. Máx. 3 días: máximas de los próximos tres días. Tocá una ciudad para ver el detalle.</p>';}

  function ubicar(){var b=BOX,top=document.getElementById('inicioTop'),st=document.getElementById('satTop');if(!b||!top)return;var rt0=document.getElementById('tcRiosTop');if(rt0&&rt0.parentNode===top){var lf=document.getElementById('tcLluFija');if(lf&&lf.parentNode===top){if(lf.previousElementSibling!==b)top.insertBefore(b,lf);}else if(b.parentNode!==top)top.appendChild(b);return;}
    if(st&&st.parentNode===top){if(st.previousElementSibling!==b)top.insertBefore(b,st);}else{var ag=top.querySelector(':scope > .ag'),rg=top.querySelector(':scope > #tc-regTop'),tq=top.querySelector(':scope > #temas'),ref=ag||tq||rg;var dest=ref?ref.nextSibling:top.firstChild;if(b.parentNode!==top||b.previousElementSibling!==ref)top.insertBefore(b,dest);}}
  function pintar(){if(!P)return;var b=caja(),hoy=new Date(),f=hoy.getFullYear()+'-'+('0'+(hoy.getMonth()+1)).slice(-2)+'-'+('0'+hoy.getDate()).slice(-2);
    if(loc===PROV){var nA=(P.smn||[]).filter(function(a){var h=a.hasta_iso?Date.parse(a.hasta_iso):NaN;return a.incluye_corrientes!==false&&(isNaN(h)||h>Date.now());}).length;
      b.innerHTML='<div class="tc-hoy-h"><span class="tc-hoy-t">Hoy en</span><select aria-label="Elegí tu localidad">'+CIU.concat([PROV]).map(function(c){return '<option'+(c===loc?' selected':'')+'>'+esc(c)+'</option>';}).join('')+'</select><span class="tc-hoy-f">'+DS[hoy.getDay()]+' '+hoy.getDate()+'/'+(hoy.getMonth()+1)+'</span></div>'+
        provincia(f);
      b.querySelector('select').onchange=function(){loc=this.value;try{localStorage.setItem('tc_hoyloc',loc);}catch(e){}pintar();try{document.dispatchEvent(new CustomEvent('tc-zona',{detail:window.tcZonaElegida()}));}catch(e){}};
      [].forEach.call(b.querySelectorAll('.tc-pv-r'),function(r){r.onclick=function(){var se=b.querySelector('select');se.value=r.dataset.c;se.onchange();};});
      ubicar();if(window.tcCdTic)tcCdTic();return;}
    var ex=(((P.extendido||{}).ciudades||{})[loc])||{},h=ex.hoy||{},cm=((P.ciudades||{})[loc]||{}).hoy||{},mm=cm.mm!=null?cm.mm:h.mm,txt='',sig='';
    if(h.fecha===f){txt=cielo(h.resumen,mm,h.prob)+', de <b>'+h.tmin+' a '+h.tmax+' °C</b>'+((h.rafaga||0)>=50?', ráfagas de hasta '+h.rafaga+' km/h':'')+'.';}
    else txt='El pronóstico de hoy se está actualizando.';
    var pu=PUE[loc];if(pu&&R){var lista=pu[0]==='Paraná'?R.puertos:R.puertos_uruguay,p=(lista||[]).filter(function(x){return x.puerto===pu[1];})[0];
      if(p&&p.altura!=null){var v=p.variacion,ten=(v==null||Math.abs(v)<0.015)?'estable':(v>0?'en crecida, +'+Math.round(v*100)+' cm':'en bajante, '+Math.round(v*100)+' cm');
        txt+=' '+pu[0]+' en '+esc(pu[1])+': <b>'+nf(p.altura)+' m</b>, '+ten+(p.alerta!=null&&p.altura>=p.alerta?', sobre la cota de alerta':'')+'.';}}
    var al=window.tcEstadoAlerta?window.tcEstadoAlerta(P,loc):null;txt+=al?' <b class="tc-hoy-al">'+al.largo+'</b>':' Sin alertas oficiales para hoy.';
    var d1=(ex.dias||[])[0];if(d1){var dd=new Date(d1.fecha+'T12:00:00');sig='Mañana '+DS[dd.getDay()]+': '+esc(cielo(d1.resumen,d1.mm,d1.prob)).replace(/^./,function(c){return c.toLowerCase();})+', '+d1.tmin+' a '+d1.tmax+' °C.';}
    var ic=icono(h.resumen,mm,h.prob),cls=[],rioC='';
    var llv=(mm==null||(mm<0.5&&(h.prob||0)<40))?'No prevista':(mm<1?'Menos de 1 mm':'Unos '+Math.round(mm)+' mm');
    if(pu&&R){var lst=pu[0]==='Paraná'?R.puertos:R.puertos_uruguay,pp=(lst||[]).filter(function(x){return x.puerto===pu[1];})[0];
      if(pp&&pp.altura!=null){var vv=pp.variacion,fl=(vv==null||Math.abs(vv)<0.015)?'estable':(vv>0?'▲ +'+Math.round(vv*100)+' cm':'▼ '+Math.round(vv*100)+' cm');rioC='<span class="tc-ch'+(pp.alerta!=null&&pp.altura>=pp.alerta?' warn':'')+'">'+pu[0]+' '+nf(pp.altura)+' m <i>'+fl+'</i></span>';}}
    var AE=window.tcEstadoAlerta?window.tcEstadoAlerta(P,loc):null;
    var alC=AE?'<span class="tc-ch warn">⚠ '+AE.corto+'</span>':'<span class="tc-ch ok">✓ Sin alertas para '+esc(loc==='Corrientes Capital'?'Capital':loc)+'</span>';
    var sus=false;try{sus=!!localStorage.getItem('tc-push')&&window.Notification&&Notification.permission==='granted';}catch(e){}
    b.innerHTML='<div class="tc-hoy-h"><span class="tc-hoy-t">Hoy en</span><select aria-label="Elegí tu localidad">'+CIU.concat([PROV]).map(function(c){return '<option'+(c===loc?' selected':'')+'>'+esc(c)+'</option>';}).join('')+'</select><span class="tc-hoy-f">'+DS[hoy.getDay()]+' '+hoy.getDate()+'/'+(hoy.getMonth()+1)+'</span></div>'+
      (h.fecha===f?'<div class="tc-hoy-m"><span class="tc-hoy-i" style="color:'+ic[1]+'">'+ic[0]+'</span><div>'+(function(){var A=actual(ex);return A?'<div class="tc-hoy-tt"><b>'+A.t+'°</b><small>ahora</small></div><div class="tc-hoy-mm">Máx <b>'+h.tmax+'°</b>, mín <b>'+h.tmin+'°</b><span>Temperatura '+A.f+'</span></div>':'<div class="tc-hoy-tt"><b>'+h.tmax+'°</b><small>máx</small><span>'+h.tmin+'°</span><small>mín</small></div>';})()+'<div class="tc-hoy-c">'+esc(h.resumen||'')+'</div></div></div>'+
      (function(){var al=((P.smn||[]).filter(function(x){var z=String(x.zonas||'')+' '+(x.departamentos||[]).join(' ');return /toda la provincia/i.test(z)||z.indexOf(String(loc).replace('Corrientes Capital','Capital'))>=0;}));var q=window.tcCuandoLlueve?window.tcCuandoLlueve(P,loc,al):'';return q?'<div class="tc-hoy-ll" style="margin:8px 0 6px;padding:8px 10px;border-radius:10px;background:rgba(127,211,230,.14);font-size:.98rem;line-height:1.35">'+q+'</div>':'';})()+
      '<div class="tc-chs"><span class="tc-ch">Lluvia: <b>'+llv+'</b></span>'+((h.rafaga||0)>=50?'<span class="tc-ch warn">Ráfagas '+h.rafaga+' km/h</span>':'')+rioC+alC+'</div>':'<p class="tc-hoy-x">El pronóstico de hoy se está actualizando.</p>')+
      tira3(ex,f)+
      '<p class="tc-hoy-u">Se actualiza durante el día: estate atento a los cambios'+(h.emision?' (último: '+esc(String(h.emision).replace(/^.*, /,''))+')':'')+'.</p>'+
      (sus?'':'<button type="button" class="tc-push-btn tc-hoy-cta">🔔 Activá las alertas: te llegan al instante a tu celular</button>');
    (function(){var hh=b.querySelector('.tc-hoy-h'),bk=document.createElement('button');bk.type='button';bk.className='tc-hoy-bk';bk.textContent='‹ Ver todas las ciudades';bk.onclick=function(){loc=PROV;try{localStorage.setItem('tc_hoyloc',loc);}catch(e){}pintar();};if(hh)hh.parentNode.insertBefore(bk,hh);})();
    b.querySelector('select').onchange=function(){loc=this.value;try{localStorage.setItem('tc_hoyloc',loc);}catch(e){}pintar();try{document.dispatchEvent(new CustomEvent('tc-zona',{detail:window.tcZonaElegida()}));}catch(e){}};
    ubicar();if(window.tcCdTic)tcCdTic();}
  window.tcHoyRecargar=function(){cargar();};
  function cargar(){var t='?v='+Math.floor(Date.now()/3e5);Promise.all([fetch('/data/pron.json'+t).then(function(r){return r.json();}),fetch('/data/puertos.json'+t).then(function(r){return r.json();}).catch(function(){return null;}),fetch('/data/tiempo_presente.json'+t).then(function(r){return r.json();}).catch(function(){return null;}),fetch('/data/temp_actual.json'+t).then(function(r){return r.json();}).catch(function(){return null;})]).then(function(z){P=z[0];R=z[1];T=z[2];TA=z[3];window.tcPron=P;pintar();}).catch(function(e){console.error('tc-hoy',e);});}
  var st=document.createElement('style');st.textContent='.tc-tira{display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin:8px 0 4px}.tc-td{display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 2px;border-radius:10px;background:color-mix(in srgb,var(--ink) 6%,transparent);font-size:.8rem;line-height:1.15}.tc-td.hoy{outline:2px solid #12a594}.tc-td b{font-weight:900;text-transform:capitalize}.tc-td i{font-style:normal;font-weight:900;font-size:1.05rem}.tc-td small{color:var(--soft)}.tc-td em{font-style:normal;font-size:.7rem;color:#2b7fc0}.tc-tira-n{font-size:.88rem;line-height:1.35;margin:6px 0 2px}.tc-pv-al{margin:6px 0;padding:7px 10px;border-radius:10px;background:color-mix(in srgb,#e0452b 12%,transparent);font-size:.9rem;line-height:1.3}.tc-hoy-bk{font:inherit;font-weight:800;font-size:.85rem;border:0;background:none;color:#12a594;padding:0 0 6px;cursor:pointer}.tc-pv{display:flex;flex-direction:column;gap:3px}.tc-pv-c,.tc-pv-r{display:grid;grid-template-columns:1fr 44px 38px 32px 24px 84px;align-items:center;gap:4px}.tc-pv-c{font-size:.68rem;font-weight:800;color:var(--soft);text-transform:uppercase;text-align:center}.tc-pv-r{font:inherit;color:var(--ink);background:color-mix(in srgb,var(--ink) 5%,transparent);border:0;border-radius:8px;padding:2px 6px;text-align:center;cursor:pointer;font-size:.88rem}.tc-pv-r>span:first-child{text-align:left;font-weight:700}.tc-pv-r b{font-weight:900;font-size:1rem}.tc-pv-r i{font-style:normal;font-weight:800}.tc-pv-r small{color:var(--soft)}.tc-pv-r .t3{display:flex;justify-content:space-between;font-size:.76rem}.tc-pv-r .t3 i{font-style:normal;font-weight:800}.tc-t3{margin-top:8px}.tc-t3>b{font-size:.9rem}.tc-of{font-size:.6rem;color:#12a594;margin-left:1px}.tc-nr{margin:10px 0;padding:10px 12px;border-radius:12px;background:#fff;border:2px dashed #2f9e5b;text-align:center;font-size:.85rem}.tc-nr b{display:block;font-size:1.25rem;letter-spacing:.03em;margin:2px 0;color:#13262d}.tc-nr span{display:block;font-size:.75rem;color:#4a5d63}.tc-nrb{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.tc-nrs{display:inline-flex;align-items:center;border-radius:999px;padding:9px 15px;font-weight:800;background:#0c3f52;color:#fff;text-decoration:none}a.tc-wa{text-decoration:none}.tc-wa-big{display:flex!important;justify-content:center;text-align:center;width:100%;margin-top:12px;padding:14px 16px!important;font-size:1rem!important;border-radius:14px!important;box-shadow:0 0 0 3px rgba(37,211,102,.35)}.tc-aliento{margin:2px 0 6px;color:var(--ink)!important}.tc-foay{font-size:.82rem}.tc-foay.on{background:color-mix(in srgb,#f0a020 16%,transparent);border:1px solid #f0a020;border-radius:10px;padding:8px 10px;color:var(--ink)!important}.tc-hoy{margin:10px 0;padding:12px 14px;border-radius:14px;background:var(--card);border:1px solid var(--line);border-left:4px solid #12a594}.tc-hoy-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.tc-hoy-t{font-weight:900;font-size:1.05rem}.tc-hoy-h select{font:inherit;font-weight:900;font-size:1.1rem;padding:6px 10px;border-radius:10px;border:2px solid var(--ink);background:transparent;color:var(--ink);max-width:62%}.tc-hoy-f{margin-left:auto;font-size:.8rem;color:var(--soft);font-weight:700}.tc-hoy-x{margin:8px 0 4px;font-size:.98rem;line-height:1.45}.tc-hoy-s{margin:0;font-size:.88rem;color:var(--soft)}.tc-hoy-u{margin:6px 0 0;font-size:.7rem;color:var(--soft)}.tc-hoy-al{color:#f0a020}.tc-hoy-m{display:flex;align-items:center;gap:14px;margin:8px 0 6px}.tc-hoy-i{flex:none;display:grid;place-items:center;width:62px;height:62px;border-radius:16px;background:color-mix(in srgb,currentColor 14%,transparent)}.tc-hoy-tt b{font-size:2.3rem;font-weight:900;line-height:1}.tc-hoy-tt span{font-size:1.2rem;font-weight:700;color:var(--soft);margin-left:6px}.tc-hoy-tt small{font-size:.72rem;font-weight:700;color:var(--soft);margin-left:3px;text-transform:uppercase;letter-spacing:.04em}.tc-hoy-tt span{margin-left:12px!important}.tc-hoy-mm{font-size:.95rem;margin-top:2px}.tc-hoy-mm b{font-weight:900}.tc-hoy-mm span{display:block;font-size:.72rem;color:var(--soft)}.tc-hoy-tt small{font-size:.72rem;font-weight:700;color:var(--soft);margin-left:4px;text-transform:uppercase}.tc-hoy-c{font-weight:700;font-size:.98rem;margin-top:2px}.tc-chs{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px}.tc-ch{font-size:.8rem;font-weight:600;padding:4px 9px;border-radius:999px;background:color-mix(in srgb,var(--ink) 8%,transparent);border:1px solid var(--line)}.tc-ch i{font-style:normal;font-weight:800}.tc-ch.ok{color:#3fbf7f;border-color:color-mix(in srgb,#3fbf7f 45%,transparent)}.tc-ch.warn{color:#f0a020;border-color:color-mix(in srgb,#f0a020 50%,transparent)}.tc-hoy-cta{display:block;width:100%;margin-top:10px;border:0;border-radius:12px;padding:11px 12px;font:inherit;font-weight:900;font-size:.95rem;background:linear-gradient(90deg,#12a594,#1f8fb8);color:#fff;cursor:pointer}';document.head.appendChild(st);
  function titSat(){var t=document.getElementById('satTit');if(!t)return;var x=document.querySelector('#inicioTop > .ag')?'Seguí la tormenta en tiempo real':'Seguí el clima en tiempo real desde el satélite';if(t.textContent!==x)t.textContent=x;}
  function ini(){if(!document.getElementById('inicioTop'))return setTimeout(ini,500);cargar();setInterval(cargar,10*60*1000);setInterval(function(){ubicar();titSat();},1500);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Compartir por WhatsApp: resumen al comienzo de cada sección, con botón para compartirlo */
(function(){
  var SITIO='https://tablerocorrientes.github.io/';
  var D={},MES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'],DS=['dom','lun','mar','mié','jue','vie','sáb'];
  function nf(v,d){return (d==null?String(v):Number(v).toFixed(d)).replace('.',',');}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function corta(t,n){t=String(t||'').replace(/\s+/g,' ').trim();if(t.length<=n)return t;var c=t.slice(0,n),p=Math.max(c.lastIndexOf('. '),c.lastIndexOf('; '));return (p>n*0.5?c.slice(0,p+1).replace(/;$/,'.'):c.replace(/\s+\S*$/,'')+'…');}
  function hoyTxt(){var d=new Date();return DS[d.getDay()]+' '+d.getDate()+'/'+(d.getMonth()+1);}
  var FOR=/tijuana|baja california|rosarito|ensenada|malib[uú]|california|m[eé]xico|miami|florida|resaca|oc[eé]ano|madrid|chile|per[uú]|colombia|venezuela/i;
  function tend(v){return v==null||Math.abs(v)<0.015?'estable':(v>0?'▲ +'+Math.round(v*100)+' cm':'▼ '+Math.round(v*100)+' cm');}
  var SEC=[
    {id:'capRio',t:'🌊 Altura de los ríos',f:function(){var p=D.puertos;if(!p)return null;var L=[];if(p.nota_breve)L.push(corta(p.nota_breve,260));
      var KP=['Ituzaingó','Itatí','Corrientes','Empedrado','Bella Vista','Goya','Esquina'],KU=['Santo Tomé','Paso de los Libres','Monte Caseros'];var pr=(p.puertos||[]).filter(function(x){return x.altura!=null&&KP.indexOf(x.puerto)>=0;}).map(function(x){return '• '+x.puerto+': '+nf(x.altura,2)+' m, '+tend(x.variacion)+(x.alerta!=null&&x.altura>=x.alerta?' ⚠ sobre alerta':'');});
      if(pr.length)L.push('*Paraná*\n'+pr.join('\n'));
      var ur=(p.puertos_uruguay||[]).filter(function(x){return x.altura!=null&&KU.indexOf(x.puerto)>=0;}).map(function(x){return '• '+x.puerto+': '+nf(x.altura,2)+' m, '+tend(x.variacion)+(x.alerta!=null&&x.altura>=x.alerta?' ⚠ sobre alerta':'');});
      if(ur.length)L.push('*Uruguay*\n'+ur.join('\n'));return L;}},
    {id:'blkMed',t:'🌧️ Lluvia de las últimas 24 horas',f:function(){var l=D.lluvia;if(!l||!l.estaciones)return null;var m={};l.estaciones.forEach(function(e){if(e.total==null)return;var k=e.localidad;if(m[k]==null||e.total>m[k])m[k]=e.total;});
      var cap=m['Corrientes Capital'],L=[];L.push('Corrientes Capital: '+(cap==null?'sin dato de la estación':nf(Math.round(cap*10)/10)+' mm')+'.');
      var top=Object.keys(m).filter(function(k){return k!=='Corrientes Capital'&&m[k]>0;}).sort(function(a,b){return m[b]-m[a];}).slice(0,5);
      L.push(top.length?'Mayores registros: '+top.map(function(k){return k+' '+nf(Math.round(m[k]*10)/10)+' mm';}).join(', ')+'.':'Sin lluvia registrada en las demás estaciones.');
      L.push('Fuente: estaciones del SNIH'+(l.actualizado?', '+l.actualizado:'')+'.');return L;}},
    {id:'blkPrn',t:'⛅ Pronóstico para Corrientes Capital',f:function(){var p=D.pron;if(!p)return null;var c=((p.extendido||{}).ciudades||{})['Corrientes Capital']||{},L=[],h=c.hoy;
      if(h)L.push('Hoy: '+String(h.resumen||'').toLowerCase()+', de '+h.tmin+' a '+h.tmax+' °C.');
      (c.dias||[]).slice(0,3).forEach(function(d){var f=new Date(d.fecha+'T12:00:00');L.push(DS[f.getDay()][0].toUpperCase()+DS[f.getDay()].slice(1)+' '+f.getDate()+': '+String(d.resumen||'').toLowerCase()+', '+d.tmin+' a '+d.tmax+' °C'+(d.mm>=1?', unos '+Math.round(d.mm)+' mm':'')+'.');});
      return L.length?L:null;}},
    {id:'capNin',sel:'#capNin,#capNinX',t:'🌎 El Niño: qué se espera',f:function(){var n=D.nino;if(!n)return null;var L=[];if(n.breve)L.push(n.breve);var ym=new Date().toISOString().slice(0,7),fa=(n.fases||[]).filter(function(x){return x.desde<=ym&&ym<x.hasta;})[0];if(fa)L.push('Fase actual: '+fa.n.toLowerCase()+'.');return L;}},
    {id:'capEva',t:'🏠 Evacuados',f:function(){var e=D.evac;if(!e||!e.total)return null;return [corta(e.total.texto,280)+(e.total.fecha?' ('+e.total.fecha+').':'')];}},
    {id:'capCom',t:'📢 Comunicados oficiales',f:function(){var p=D.puertos;if(!p)return null;var vis={},L=[];(p.partes_oficiales||[]).forEach(function(x){var org=String(x.organismo||'').replace(/\s*\(.*$/,'').replace(/,.*$/,'').trim(),k=/yacyret|EBY/i.test(org)?'EBY':/meteorol|SMN|COE/i.test(org)?'SMN':(/\bINA\b/.test(org)||/Instituto Nacional del Agua/i.test(org))?'INA':/Prefectura/i.test(org)?'PNA':/Defensa Civil/i.test(org)?'DC':org;var mf=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(x.fecha||''),fe=mf?new Date(+mf[3],+mf[2]-1,+mf[1]):null;if(fe&&Date.now()-fe>10*864e5)return;if(vis[k]||L.length>=5)return;vis[k]=1;L.push('• *'+corta(org,60)+'* ('+String(x.fecha||'').slice(0,5)+'): '+corta(x.resumen,170));});return L.length?[L.join('\n\n')]:null;}},
    {id:'capPre',t:'📰 Lo que informa la prensa',f:function(){var p=D.puertos;if(!p)return null;var L=(p.prensa||[]).filter(function(x){return !FOR.test(x.titulo||'')&&!/^facebook$/i.test(x.medio||'');}).slice(0,4).map(function(x){return '• '+corta(x.titulo,120)+' ('+String(x.medio||'').split('|')[0].trim()+', '+String(x.fecha||'').slice(0,5)+')';});return L.length?[L.join('\n')]:null;}},
    {id:'zonasAneg',t:'🏘️ Zonas anegadas por lluvia',sel:'#zonasAneg',f:function(){var a=D.aneg;if(!a||!a.registros)return null;var R=a.registros.slice().sort(function(x,y){return (y.fecha||'').localeCompare(x.fecha||'');}).slice(0,4);
      return R.map(function(r){var f=String(r.fecha||'').split('-');return '• '+(r.localidad==='Corrientes Capital'?'Capital':r.localidad)+', '+corta(r.zona,60)+' ('+(f[2]?+f[2]+'/'+(+f[1]):r.fecha)+')';});}},
    {id:'repMapW',t:'📍 Reportes de los vecinos',sel:'#repMapW',f:function(){var r=D.rep;if(!r||!r.reportes)return null;var R=r.reportes.filter(function(x){return x.verificacion==='coincide';}).slice(0,3);
      return ['Últimos registros verificados:'].concat(R.map(function(x){var f=String(x.fecha||'').split('-');return '• '+(x.localidad==='Corrientes Capital'?x.lugar+' (Capital)':x.localidad)+': '+corta(x.breve,110)+' ('+(+f[2])+'/'+(+f[1])+')';})).concat(['Registrá lo que pasa en tu barrio desde el tablero, puede ser anónimo.']);}}
  ];
  function textoWA(s,L){return '*'+s.t.replace(/^\S+\s/,function(m){return m;})+'* ('+hoyTxt()+')\n\n'+L.join('\n\n')+'\n\n📲 Tablero Ciudadano de Corrientes, datos al día y alertas gratis en tu celular:\n'+SITIO+'#'+s.id;}
  function abrirWA(txt){var u='https://wa.me/?text='+encodeURIComponent(txt);var w=window.open(u,'_blank');if(!w)location.href=u;}
  var ICW='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.7-.3-1.5-.7-2.3-1.5-.6-.6-1-1.2-1.2-1.6-.1-.2 0-.4.1-.5l.4-.5.2-.4v-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 2.2.9 2.6.7 3.1.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.3Z"/></svg>';
  function caja(s){var host=s.sel?document.querySelector(s.sel):document.getElementById(s.id);if(!host)return null;var b=host.querySelector(':scope .tc-sh[data-s="'+s.id+'"]');if(b)return b;
    b=document.createElement('div');b.className='tc-sh';b.setAttribute('data-s',s.id);var ref=s.sel?host.firstElementChild&&host.firstElementChild.tagName==='SUMMARY'?host.firstElementChild.nextSibling:host.firstChild:(host.querySelector(':scope > .capb')||host);
    var cb=host.querySelector(':scope > .capb');if(cb)cb.insertBefore(b,cb.firstChild);else if(s.sel)host.insertBefore(b,ref);else if(ref===host)host.insertBefore(b,host.firstElementChild&&/H2|SUMMARY/.test(host.firstElementChild.tagName)?host.firstElementChild.nextSibling:host.firstChild);else ref.insertBefore(b,ref.firstChild);return b;}
  function pintar(){SEC.forEach(function(s){var L=null;try{L=s.f();}catch(e){}if(!L||!L.length)return;var b=caja(s);if(!b)return;var tx=textoWA(s,L);if(b.dataset.tx===tx)return;b.dataset.tx=tx;
    b.innerHTML='<div class="tc-sh-r"><b class="tc-sh-tt">'+esc(s.t)+'</b><small class="tc-sh-sub">Resumen para leer rápido y compartir</small>'+L.map(function(x){return '<p>'+esc(x).replace(/\*([^*]+)\*\n?/g,'<b class="tc-sh-st">$1</b>').replace(/\n/g,'<br>')+'</p>';}).join('')+'</div><div class="tc-sh-b"><button type="button" class="tc-wa">'+ICW+' Compartir por WhatsApp</button>'+(navigator.share?'<button type="button" class="tc-ot">Otras apps</button>':'')+'</div>';
    b.querySelector('.tc-wa').onclick=function(){abrirWA(b.dataset.tx);};var o=b.querySelector('.tc-ot');if(o)o.onclick=function(){navigator.share({text:b.dataset.tx}).catch(function(){});};});
    botonesSueltos();}
  /* botones sin resumen: alerta, hoy en tu localidad, satélite e indicadores clave */
  function botonesSueltos(){
    var ag=document.querySelector('#inicioTop > .ag');if(ag&&!ag.querySelector('.tc-wa-s')){var bt=document.createElement('button');bt.type='button';bt.className='tc-wa tc-wa-s';bt.innerHTML=ICW+' Compartir la alerta';bt.onclick=function(){var t=(ag.querySelector('h2,h3,.ag-t,b')||{}).innerText||'Alerta vigente';var lines=ag.innerText.split('\n').map(function(x){return x.trim();}).filter(function(x){return x&&x.length>3&&!/Compartir|Detalle|Ver |Otros \d/.test(x);}).slice(0,6);abrirWA('*⚠️ '+lines[0]+'* ('+hoyTxt()+')\n\n'+lines.slice(1).join('\n')+'\n\n📲 Seguí la alerta en vivo y activá los avisos gratis en tu celular:\n'+SITIO);};ag.appendChild(bt);}
    var hy=document.getElementById('tc-hoy');if(hy&&hy.querySelector('.tc-hoy-m')&&!hy.querySelector('.tc-wa-s')){var b2=document.createElement('button');b2.type='button';b2.className='tc-wa tc-wa-s';b2.innerHTML=ICW+' Compartir';b2.onclick=function(){var sel=hy.querySelector('select'),loc=sel?sel.value:'';var tt=(hy.querySelector('.tc-hoy-tt')||{}).innerText||'',cc=(hy.querySelector('.tc-hoy-c')||{}).innerText||'',ch=[].map.call(hy.querySelectorAll('.tc-ch'),function(x){return '• '+x.innerText;}).join('\n'),sg=(hy.querySelector('.tc-hoy-s')||{}).innerText||'';
      var PP=window.tcPron||{},ll=(window.tcCuandoLlueve?window.tcCuandoLlueve(PP,loc,(PP.smn||[])):'').replace(/<[^>]+>/g,''),ae=window.tcEstadoAlerta?window.tcEstadoAlerta(PP,loc):null,rio=[].map.call(hy.querySelectorAll('.tc-ch'),function(x){return x.innerText;}).filter(function(x){return /Paraná|Uruguay/.test(x);})[0]||'',mmx=(hy.querySelector('.tc-hoy-mm')||{}).innerText||'';
      abrirWA('*🌤️ Hoy en '+loc+'* ('+hoyTxt()+')\n\n'+(ll?ll+'\n':'')+(ae?'⚠️ '+ae.largo+'\n':'✅ Sin alertas oficiales para hoy.\n')+'🌡️ '+cc+', '+tt.replace(/\s+/g,' ').replace(/\s*ahora/i,' ahora').trim()+(mmx?' ('+mmx.split('\n')[0].toLowerCase()+')':'')+'.\n'+(rio?'🌊 '+rio.replace(/\s+/g,' ')+'\n':'')+(sg?'📅 '+sg+'\n':'')+'\n📊 Gráfico de lluvia hora por hora y alertas en tu celular:\n'+SITIO+'#blkMed');};var u=hy.querySelector('.tc-hoy-u');if(u)u.parentNode.insertBefore(b2,u.nextSibling);else hy.appendChild(b2);}
    var sf=document.getElementById('satFig');if(sf&&!sf.querySelector('.tc-wa-s')){var b3=document.createElement('button');b3.type='button';b3.className='tc-wa tc-wa-s';b3.innerHTML=ICW+' Compartir el satélite';b3.onclick=function(){var tx='*📡 Mirá cómo se mueven las nubes y las tormentas sobre Corrientes* ('+hoyTxt()+')\n\nImagen del satélite GOES-19 hora por hora, con la animación de las últimas horas.\n\n📲 Tablero Ciudadano de Corrientes:\n'+SITIO+'#satTop';
        var im=document.getElementById('satImg'),src=(im&&im.src)||'';
        if(navigator.canShare&&window.File&&src){fetch(src).then(function(r){return r.blob();}).then(function(bl){var f=new File([bl],'satelite-corrientes.jpg',{type:'image/jpeg'});if(navigator.canShare({files:[f]}))return navigator.share({files:[f],text:tx});throw 0;}).catch(function(e){if(e&&e.name==='AbortError')return;abrirWA(tx);});}else abrirWA(tx);};var x=sf.querySelector('button');var bx=sf.firstElementChild||sf;if(x&&x.parentNode)x.parentNode.insertBefore(b3,x.nextSibling);else bx.appendChild(b3);}
    var rg=document.getElementById('resumenG');if(rg&&rg.querySelector('.kx')&&!document.getElementById('tc-wa-kpi')){var b4=document.createElement('button');b4.type='button';b4.id='tc-wa-kpi';b4.className='tc-wa tc-wa-s';b4.innerHTML=ICW+' Compartir los indicadores';b4.onclick=function(){var L=[].map.call(rg.querySelectorAll('.kx'),function(k){var t=(k.querySelector('.kt')||{}).innerText||'',v=(k.querySelector('.kv')||{}).innerText||'',s=(k.querySelector('.ks')||{}).innerText||'';return '• *'+t.trim()+'*: '+v.trim()+(s?', '+s.trim():'');});abrirWA('*📊 Indicadores clave de la situación en Corrientes* ('+hoyTxt()+')\n\n'+L.join('\n')+'\n\n📲 Tablero Ciudadano de Corrientes:\n'+SITIO);};rg.parentNode.insertBefore(b4,rg.nextSibling);}
  }
  function cargar(){var v='?v='+Math.floor(Date.now()/3e5),F={puertos:'puertos',lluvia:'lluvia',pron:'pron',nino:'nino',evac:'evac',aneg:'anegamientos_lluvia',rep:'reportes'};
    Promise.all(Object.keys(F).map(function(k){return fetch('/data/'+F[k]+'.json'+v).then(function(r){return r.json();}).then(function(j){D[k]=j;}).catch(function(){});})).then(pintar);}
  var st=document.createElement('style');st.textContent='.tc-sh{margin:0 0 12px;padding:12px 14px;border-radius:14px;background:color-mix(in srgb,var(--water) 9%,var(--card));border:1px solid color-mix(in srgb,var(--water) 35%,var(--line))}.tc-sh-r > b{display:block;font-size:.7rem;letter-spacing:.08em;text-transform:uppercase;color:var(--water);margin-bottom:4px}@keyframes tcShT{0%,100%{box-shadow:0 0 0 0 rgba(255,193,7,0);filter:brightness(1)}50%{box-shadow:0 0 0 5px rgba(255,193,7,.8);filter:brightness(1.15)}}.tc-sh-r > b.tc-sh-tt{font-size:1.3rem;line-height:1.2;letter-spacing:0;text-transform:none;color:#fff;background:linear-gradient(90deg,#e65100,#f0a020);padding:10px 12px;border-radius:12px;margin:0 0 4px;animation:tcShT 1.3s ease-in-out infinite}.tc-sh-sub{display:block;font-size:.8rem;color:var(--muted,#9fb3ba);margin:0 0 6px}@media (prefers-reduced-motion:reduce){.tc-sh-r > b.tc-sh-tt{animation:none}}.tc-sh-r p{margin:4px 0;font-size:.92rem;line-height:1.45;color:var(--ink)}.tc-sh-b{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.tc-wa svg{width:18px!important;height:18px!important;flex:none;max-width:none}.tc-sh-st{display:block;font-weight:800;margin-top:2px}.tc-wa{display:inline-flex;align-items:center;gap:7px;border:0;border-radius:999px;padding:9px 15px;font:inherit;font-weight:800;font-size:.9rem;background:#25d366;color:#06301a;cursor:pointer}.tc-ot{border:1px solid var(--line);border-radius:999px;padding:9px 14px;font:inherit;font-weight:700;font-size:.88rem;background:transparent;color:var(--ink);cursor:pointer}.tc-wa-s{margin:10px 0 2px}.ag .tc-wa-s{margin:10px 0 0}';document.head.appendChild(st);
  function irHash(){var h=location.hash.slice(1);if(!/^(satTop|tc-hoy|zonasAneg|repMapW|tc-wa-kpi)$/.test(h))return;var el=document.getElementById(h);if(!el)return;var p=el.parentElement;while(p){if(p.tagName==='DETAILS')p.open=true;p=p.parentElement;}var nv=document.getElementById('tc-nav');window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-(nv?nv.offsetHeight:0)-8,behavior:'smooth'});}
  function ini(){if(!document.getElementById('inicioTop'))return setTimeout(ini,500);cargar();setInterval(cargar,10*60*1000);setInterval(pintar,3000);setTimeout(irHash,1800);setTimeout(irHash,3500);window.addEventListener('hashchange',irHash);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Vecino 24: aviso en el tablero cuando cambia el estado de un reclamo hecho desde este dispositivo */
(function(){
  var L=[];try{L=JSON.parse(localStorage.getItem('tc_reclamos')||'[]');}catch(e){}if(!L.length)return;
  (function chip(){var t=document.getElementById('tc-regTop');if(!t)return setTimeout(chip,800);if(document.getElementById('tc-misrec'))return;var a=document.createElement('a');a.id='tc-misrec';a.href='/reclamo/';a.textContent='🔎 Seguí tus reclamos ('+L.length+')';a.style.cssText='display:block;text-align:center;margin:6px 12px 0;font-weight:800;font-size:.9rem;color:var(--water,#39a7d0);text-decoration:none';t.parentNode.insertBefore(a,t.nextSibling);})();
  fetch('/data/registro/reclamos.json?v='+Math.floor(Date.now()/3e5)).then(function(r){return r.json();}).then(function(D){
    var vis={};try{vis=JSON.parse(localStorage.getItem('tc_reclamos_vistos')||'{}');}catch(e){}
    if(!(window.crypto&&crypto.subtle))return;Promise.all(L.map(function(x){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(x.id)).then(function(b){return [].map.call(new Uint8Array(b),function(v){return ('0'+v.toString(16)).slice(-2);}).join('').slice(0,24);});})).then(function(H){
    var cam=L.map(function(x,k){var e=D.reclamos&&(D.reclamos[H[k]]||D.reclamos[x.id]);return e?{id:x.id,e:e}:null;}).filter(function(z){return z&&z.e.estado&&z.e.estado!=='Recibido'&&vis[z.id]!==z.e.estado;});
    if(!cam.length)return;var c=cam[0],b=document.createElement('a');b.id='tc-rec-av';b.href='/reclamo/?n='+encodeURIComponent(c.id);
    b.innerHTML='🔔 <b>Novedad en tu reclamo N° '+c.id+'</b>: ahora está <b>'+String(c.e.estado).replace(/[<>&]/g,'')+'</b>'+(c.e.organismo?' ('+String(c.e.organismo).replace(/[<>&]/g,'')+')':'')+'. Tocá para ver.';
    b.onclick=function(){cam.forEach(function(z){vis[z.id]=z.e.estado;});try{localStorage.setItem('tc_reclamos_vistos',JSON.stringify(vis));}catch(e){}};
    var st=document.createElement('style');st.textContent='#tc-rec-av{display:block;margin:10px 12px;padding:12px 14px;border-radius:14px;background:#0c3f52;color:#fff;text-decoration:none;font-size:.95rem;border:2px solid #25d366}';document.head.appendChild(st);
    var top=document.getElementById('inicioTop')||document.querySelector('main')||document.body;top.insertBefore(b,top.firstChild);
    });
  }).catch(function(){});
})();

/* Invitar por WhatsApp: enlace al tablero con un resumen del momento (alertas, río y pronóstico) */
(function(){
  function nrm(x){return String(x||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();}
  function texto(){
    return Promise.all([fetch('/data/pron.json',{cache:'no-cache'}).then(function(r){return r.json();}).catch(function(){return {};}),
                        fetch('/data/puertos.json',{cache:'no-cache'}).then(function(r){return r.json();}).catch(function(){return {};})]).then(function(R){
      var P=R[0]||{},ahora=Date.now(),L=[];
      var A=(P.smn||[]).filter(function(a){var h=Date.parse(a.hasta_iso||'');return !h||h>ahora;});
      var top=A.slice().sort(function(a,b){var N={roja:0,rojo:0,naranja:1,amarilla:2,amarillo:2};return (N[a.nivel]||3)-(N[b.nivel]||3);})[0];
      L.push('🔔 *Tablero Ciudadano de Corrientes*');
      L.push(top?'⚠️ Hoy rige alerta '+String(top.nivel||'').replace(/o$/,'a')+' por '+(top.fenomeno||'tormentas')+'.':'✅ Hoy sin alertas oficiales.');
      L.push('📲 Recibí las alertas oficiales (SMN y COE) en tu celular, como notificación, sin tener que salir a buscarlas.');
      L.push('🛰️ El tablero registra en tiempo real las imágenes del satélite GOES-19 (NOAA y NASA) y lleva una bitácora diaria acumulativa de lluvias y alertas.');
      L.push('🏘️ Registrá lo que pasa en tu barrio, con o sin asesoramiento. Gratis y puede ser anónimo.');
      L.push('👉 https://tablerocorrientes.github.io');
      return L.join('\n');
    });
  }
  function invitar(e){if(e)e.preventDefault();var w=window.open('about:blank','_blank');
    texto().then(function(t){var u='https://wa.me/?text='+encodeURIComponent(t);if(w)w.location.href=u;else location.href=u;}).catch(function(){var u='https://wa.me/?text='+encodeURIComponent('🌦️ Tablero Ciudadano de Corrientes: clima, ríos y alertas oficiales en tu celular. https://tablerocorrientes.github.io');if(w)w.location.href=u;else location.href=u;});}
  document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('.tc-wa');if(a)invitar(e);});
  function boton(){var t=document.getElementById('temas');if(!t||document.getElementById('tc-wa-top'))return;
    var b=document.createElement('a');b.id='tc-wa-top';b.href='#';b.className='tc-wa';
    b.setAttribute('style','display:flex;align-items:center;justify-content:center;gap:8px;margin:12px 0;padding:13px 16px;border-radius:14px;background:#25d366;color:#fff;font-weight:800;font-size:1.02rem;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.18)');
    b.innerHTML='💬 Invitá a tus vecinos por WhatsApp';t.parentNode.insertBefore(b,t);
    /* redes del autor: seguir en Facebook o Instagram, y enviar los enlaces por WhatsApp */
    var FB='https://www.facebook.com/share/1JWNkGPMrD/',IG='https://www.instagram.com/ingmarcelocerdan_oficial',WC='https://whatsapp.com/channel/0029VbEak6FLikg6MmUR651l';
    var r=document.createElement('div');r.id='tc-redes';r.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin:-4px 0 12px';
    var est='flex:1 1 140px;display:flex;align-items:center;justify-content:center;gap:6px;padding:11px 12px;border-radius:12px;color:#fff;font-weight:800;font-size:.95rem;text-decoration:none;box-shadow:0 3px 10px rgba(0,0,0,.15)';
    var tx='https://tablerocorrientes.github.io/redes/\n\nHola, te invito a seguirme en mis redes. Publico análisis e informes sobre la gestión pública de Corrientes, el clima, los ríos y los problemas de los barrios.\n\n👍 Facebook: '+FB+'\n📸 Instagram: '+IG+'\n📲 Canal de WhatsApp: '+WC+'\n\n🔔 Y el Tablero Ciudadano de Corrientes, con las alertas oficiales en tu celular: https://tablerocorrientes.github.io\n\nMag. Ing. Marcelo Cerdán';
    r.innerHTML='<a href="'+FB+'" target="_blank" rel="noopener" style="'+est+';background:#1877f2">👍 Seguime en Facebook</a>'+
      '<a href="'+IG+'" target="_blank" rel="noopener" style="'+est+';background:linear-gradient(45deg,#f58529,#dd2a7b,#8134af)">📸 Seguime en Instagram</a>'+
      '<a href="'+WC+'" target="_blank" rel="noopener" style="'+est+';flex-basis:100%;background:#25d366">📲 Seguí el canal de WhatsApp</a>'+'<a href="https://wa.me/?text='+encodeURIComponent(tx)+'" target="_blank" rel="noopener" style="'+est+';flex-basis:100%;background:#128c7e">💬 Enviar mis redes por WhatsApp</a>';
    t.parentNode.insertBefore(r,t);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boton);else boton();
})();

/* ¿Cuándo llueve? Franja de lluvia prevista en las próximas 36 h para una localidad (modelos horarios del tablero) */
window.tcCuandoLlueve=function(P,loc,alertas){
  try{
    var now=new Date(),h0=new Date(now.getFullYear(),now.getMonth(),now.getDate(),now.getHours()),fin=new Date(h0.getTime()+36*36e5),S=[];
    var C=(((P||{}).riesgo_horario||{}).ciudades||{})[loc];
    if(C&&C.horas)C.horas.forEach(function(h,i){var t=new Date(h+':00:00-03:00');if(t>=h0&&t<fin)S.push({t:t,mm:C.lluvia_max[i]||0});});
    else if(loc==='Corrientes Capital'&&P.horario_capital){Object.keys(P.horario_capital).forEach(function(f){(P.horario_capital[f]||[]).forEach(function(v,i){var t=new Date(f+'T'+('0'+i).slice(-2)+':00:00-03:00');if(t>=h0&&t<fin)S.push({t:t,mm:v||0});});});}
    if(!S.length)return '';
    S.sort(function(a,b){return a.t-b.t;});
    var U=0.5,i0=-1,i1=-1;for(var i=0;i<S.length;i++){if(S[i].mm>=U){if(i0<0)i0=i;i1=i;}else if(i0>=0&&i-i1>2)break;}
    var DSN=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
    var dia=function(t){var k=Math.round((new Date(t.getFullYear(),t.getMonth(),t.getDate())-new Date(now.getFullYear(),now.getMonth(),now.getDate()))/864e5);return k===0?'hoy':k===1?'mañana':DSN[t.getDay()];};
    if(i0<0)return '☀️ <b>Sin lluvia prevista</b> en las próximas 36 horas.';
    var a=S[i0].t,b=new Date(S[i1].t.getTime()+36e5),pk=S.slice(i0,i1+1).reduce(function(m,x){return x.mm>m.mm?x:m;});
    var ya=a<=h0;
    var fr=ya?'<b>ahora y hasta '+(dia(new Date(b-1))==='hoy'?'las ':dia(new Date(b-1))+' a las ')+(b.getHours()||24)+' h</b>':(dia(a)===dia(new Date(b-1))?'<b>'+dia(a)+' de '+a.getHours()+' a '+(b.getHours()||24)+' h</b>':'<b>desde '+dia(a)+' a las '+a.getHours()+' h hasta '+dia(new Date(b-1))+' a las '+(b.getHours()||24)+' h</b>');
    var tipo=pk.mm>=10?'Lluvia fuerte':pk.mm>=3?'Lluvia':'Lluvia débil';
    var al='';(alertas||[]).some(function(x){var d1=x.desde_iso?new Date(x.desde_iso):null,f1=x.hasta_iso?new Date(x.hasta_iso):null;if(d1&&f1&&d1<b&&f1>a){al=', con <b>alerta '+String(x.nivel||'').replace(/o$/,'a')+'</b>';return true;}return false;});
    return '☔ '+tipo+' '+fr+al+(pk.mm>=2?'; lo más intenso cerca de las '+pk.t.getHours()+' h':'')+'.';
  }catch(e){return '';}
};

/* Alerta oficial para la zona elegida, según la hora en que se mira: cuánto falta, si sigue vigente, hasta cuándo, y la hora de lluvia más intensa */
window.tcAlertaZona=function(P,loc){
  try{var PROV='Toda la provincia',prov=loc===PROV,dep=loc==='Corrientes Capital'?'Capital':loc==='Gobernador Virasoro'?'Santo Tomé':loc,now=Date.now();
    var A=((P&&P.smn)||[]).filter(function(a){if(a.incluye_corrientes===false||!a.hasta_iso)return false;if(Date.parse(a.hasta_iso)<=now)return false;return prov||(window.tcAlcanza?tcAlcanza(a,dep):String(a.zonas||'').indexOf(dep)>=0);})
      .sort(function(x,y){return Date.parse(x.desde_iso||0)-Date.parse(y.desde_iso||0);});
    if(!A.length)return null;
    var COL={rojo:'#d64545',naranja:'#f29c38',amarillo:'#f6d55c'},TXC={rojo:'#fff',naranja:'#3a1d00',amarillo:'#3d3205'},O={rojo:3,naranja:2,amarillo:1},DSN=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
    var hm=function(t){var d=new Date(t);return d.getHours()+(d.getMinutes()?':'+String(d.getMinutes()).padStart(2,'0'):'')+' h';},fin=function(a){return Date.parse(a.hasta_iso)+(new Date(a.hasta_iso).getMinutes()===59?6e4:0);};
    var dia=function(t){var d=new Date(t),n=new Date(),k=Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate())-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);return (k===0?'hoy ':k===1?'mañana ':'')+DSN[d.getDay()]+' '+d.getDate()+'/'+(d.getMonth()+1);};
    var top=A.slice().sort(function(x,y){return (O[y.nivel]||0)-(O[x.nivel]||0);})[0],viva=A.some(function(a){return Date.parse(a.desde_iso)<=now;});
    var items=A.map(function(a){var d0=Date.parse(a.desde_iso),d1=fin(a),niv=String(a.nivel).replace(/o$/,'a'),mismo=new Date(d0).toDateString()===new Date(d1-1).toDateString(),
        cuando=mismo?dia(d0)+', de '+hm(d0).replace(' h','')+' a '+hm(d1):'desde '+dia(d0)+' a las '+hm(d0)+' hasta '+dia(d1-1)+' a las '+hm(d1),
        dz=a.departamentos||String(a.zonas||'').split(/\s+-\s+|,\s*/).filter(Boolean),mm=Array.isArray(a.rango_mm)?a.rango_mm[0]+' a '+a.rango_mm[1]+' mm':'';
      return '<div class="tc-alz-i" style="border-left:7px solid '+(COL[a.nivel]||COL.amarillo)+'"><div class="tc-alz-n"><span style="background:'+(COL[a.nivel]||COL.amarillo)+';color:'+(TXC[a.nivel]||'#3d3205')+'">ALERTA '+niv.toUpperCase()+'</span> por '+(a.fenomeno||'tormentas')+'</div>'+
        '<div class="tc-alz-c">📅 <b>'+cuando+'</b></div><div class="tc-alz-c tc-cd" data-d0="'+d0+'" data-d1="'+d1+'"></div>'+
        (prov?'<div class="tc-alz-z">📍 '+dz.length+' departamentos'+(dz.indexOf('Capital')>=0?', incluye Corrientes Capital':'')+': '+dz.join(', ')+'.</div>':'')+(mm?'<div class="tc-alz-z">🌧️ '+mm+' posibles'+(/granizo/i.test(a.texto||a.aviso||'')?', con posible granizo':'')+(/90 km/.test(a.texto||a.aviso||'')?' y ráfagas de más de 90 km/h':'')+'.</div>':'')+'</div>';});
    /* hora más intensa dentro de la alerta, según los modelos */
    var w0=Math.max(now,Date.parse(A[0].desde_iso)),w1=Math.max.apply(null,A.map(fin)),cl=prov?'Corrientes Capital':(loc==='Gobernador Virasoro'?'Santo Tomé':loc),C=((((P||{}).riesgo_horario||{}).ciudades)||{})[cl]||(((((P||{}).riesgo_horario||{}).ciudades)||{})[(window.tcDEPC||{})[dep]]),pk=null;
    if(C&&C.horas)C.horas.forEach(function(h,i){var t=Date.parse(h+':00:00-03:00'),v=(C.lluvia_max||[])[i]||0;if(t>=w0-36e5&&t<w1&&(!pk||v>pk.v))pk={t:t,v:v};});
    var pico=pk&&pk.v>=1?'<div class="tc-alz-p">⛈️ <b>Lo más intenso, según los modelos: cerca de las '+new Date(pk.t).getHours()+' h de '+dia(pk.t).replace(/^(hoy|mañana) .*/,'$1')+'</b> (hasta unos '+Math.round(pk.v)+' mm en esa hora'+(prov?', en la Capital':'')+'). <small>Estimación de modelos (GFS, ICON y ECMWF), no del SMN.</small></div>':'';
    return {html:'<div class="tc-alz'+(viva?' viva':'')+'"><div class="tc-alz-h">'+(viva?'⚠️ EN ALERTA AHORA':'⚠️ ALERTA PREVISTA')+(prov?' EN LA PROVINCIA':' PARA '+(loc==='Corrientes Capital'?'CORRIENTES CAPITAL':String(loc).toUpperCase()))+'</div>'+items.join('')+pico+'<div class="tc-alz-f">Fuente: Servicio Meteorológico Nacional'+((P&&P.smn_local)?', lectura del '+P.smn_local:'')+'.</div></div>',n:A.length,top:top,viva:viva};
  }catch(e){return null;}
};
/* cuenta regresiva de cada alerta: se actualiza sola cada 30 segundos */
(function(){function hm(t){var d=new Date(t);return d.getHours()+(d.getMinutes()?':'+String(d.getMinutes()).padStart(2,'0'):'')+' h';}
  function dur(ms){var m=Math.max(1,Math.round(ms/6e4)),d=Math.floor(m/1440),h=Math.floor((m%1440)/60),mi=m%60;return d?d+(d>1?' días':' día')+(h?' y '+h+' h':''):h?h+' h'+(mi?' '+mi+' min':''):mi+' min';}
  function tic(){var now=Date.now(),cambio=false;[].forEach.call(document.querySelectorAll('.tc-cd'),function(el){var d0=+el.dataset.d0,d1=+el.dataset.d1,t,st;
      if(now<d0){t='⏱️ <b>Comienza en '+dur(d0-now)+'</b>';st='p';}else if(now<d1){t='🔴 <b>SIGUE EN ALERTA: termina en '+dur(d1-now)+', a las '+hm(d1)+'</b>';st='v';}else{t='✓ La alerta terminó a las '+hm(d1);st='f';}
      if(el.dataset.st&&el.dataset.st!==st)cambio=true;el.dataset.st=st;if(el.innerHTML!==t)el.innerHTML=t;});
    if(cambio&&window.tcHoyRecargar)window.tcHoyRecargar();}
  setInterval(tic,30000);window.tcCdTic=tic;
  var st=document.createElement('style');st.textContent='.agc-mia{display:inline-block;background:rgba(0,0,0,.28);color:#fff;font-weight:900;letter-spacing:.04em;font-size:.95rem;padding:5px 12px;border-radius:999px;margin-bottom:6px}.agc-hr{font-size:.85rem;font-weight:700;margin:4px 0 6px;opacity:.95}.agc-cdw{font-size:1.02rem}.agc-cons{margin-top:12px;padding:10px 12px;border-radius:12px;background:#fff;color:#13262d;border:2px dashed #1f8fb8}.agc-cons-t{font-weight:900;font-size:1rem}.agc-cons-s{font-size:.82rem;margin:2px 0 8px;color:#3b4e54}.agc-cons-r{display:flex;gap:8px;flex-wrap:wrap}.agc-csel{flex:1;min-width:160px;font:inherit;font-weight:700;padding:8px;border-radius:10px;border:2px solid #13262d;background:#fff;color:#13262d}.agc-mz{border:0;border-radius:10px;padding:8px 12px;font:inherit;font-weight:800;background:#0c3f52;color:#fff;cursor:pointer}.agc-mz[disabled]{opacity:.4;cursor:default}.agc-cout{margin-top:6px}.agc-c0{margin:6px 0 4px;font-weight:800;font-size:.92rem}.agc-ci{border-left:6px solid #e0b416;padding:5px 8px;margin:4px 0;background:#f5f7f8;border-radius:8px;font-size:.9rem}.agc-ci .tc-cd{font-size:.85rem;margin-top:2px}.tc-alz{margin:10px 0;padding:10px 12px;border-radius:14px;background:#fff7e0;color:#2a2410;border:2px solid #f2b632}.tc-alz.viva{background:#fdecea;border-color:#d64545;animation:tcAlzP 1.6s ease-in-out infinite}@keyframes tcAlzP{50%{box-shadow:0 0 0 4px rgba(214,69,69,.25)}}.tc-alz-h{font-weight:900;font-size:1.02rem;letter-spacing:.02em;margin-bottom:6px}.tc-alz-i{background:#fff;border-radius:10px;padding:8px 10px;margin:6px 0;color:#13262d}.tc-alz-n{font-size:1rem}.tc-alz-n span{font-weight:900;padding:2px 8px;border-radius:999px;margin-right:4px}.tc-alz-c{font-size:1rem;margin-top:4px}.tc-alz-z{font-size:.86rem;margin-top:4px;color:#36505a}.tc-alz-p{margin-top:8px;font-size:.95rem}.tc-alz-p small,.tc-alz-f{font-size:.75rem;color:#5b6b70}.tc-alz-f{margin-top:6px}';document.head.appendChild(st);})();
/* Estado de la alerta oficial para una localidad, según la hora: vigente, prevista o ninguna */
window.tcEstadoAlerta=function(P,loc){
  try{
    var dep=loc==='Corrientes Capital'?'Capital':loc,now=new Date(),R={roja:3,rojo:3,naranja:2,amarilla:1,amarillo:1},best=null;
    (P&&P.smn||[]).forEach(function(a){if(a.incluye_corrientes===false)return;var f=a.hasta_iso?new Date(Date.parse(a.hasta_iso)+(new Date(a.hasta_iso).getMinutes()===59?6e4:0)):null,d=a.desde_iso?new Date(a.desde_iso):null;if(f&&f<=now)return;
      if(!(window.tcAlcanza?tcAlcanza(a,dep):String(a.zonas||'').indexOf(dep)>=0))return;
      var viva=!d||d<=now,k=(viva?10:0)+(R[a.nivel]||0);if(!best||k>best.k)best={k:k,a:a,viva:viva,d:d,f:f};});
    if(!best)return null;
    var DSN=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
    var dia=function(t){var k=Math.round((new Date(t.getFullYear(),t.getMonth(),t.getDate())-new Date(now.getFullYear(),now.getMonth(),now.getDate()))/864e5);return k===0?'hoy':k===1?'mañana':DSN[t.getDay()];};
    var niv=String(best.a.nivel||'').replace(/o$/,'a'),fen=best.a.fenomeno||'tormentas';
    if(best.viva){var h=best.f?(dia(best.f)==='hoy'?'hasta las '+best.f.getHours()+' h':'hasta '+dia(best.f)+' a las '+best.f.getHours()+' h'):'';
      return {nivel:niv,corto:'Alerta '+niv+' vigente'+(h?' '+h:''),largo:'Rige alerta '+niv+' por '+fen+(h?' '+h:'')+'.'};}
    var mismo=best.f&&dia(best.d)===dia(best.f),fr=mismo?dia(best.d)+' de '+best.d.getHours()+' a '+(best.f.getHours()||24)+' h':'desde '+dia(best.d)+' a las '+best.d.getHours()+' h'+(best.f?' hasta '+dia(best.f)+' a las '+best.f.getHours()+' h':'');
    return {nivel:niv,corto:'Alerta '+niv+' '+fr,largo:'Alerta '+niv+' por '+fen+' prevista '+fr+'.'};
  }catch(e){return null;}
};
/* Compartir el gráfico de lluvia (caída y esperada, con alertas) como imagen por WhatsApp */
(function(){
  function svgImg(svgEl){return new Promise(function(ok,no){
    var cs=getComputedStyle(document.documentElement),cl=svgEl.cloneNode(true),vb=(svgEl.getAttribute('viewBox')||'0 0 380 260').split(/[\s,]+/).map(Number);
    var fix=function(v){return String(v).replace(/var\((--[a-z0-9-]+)(?:,([^)]+))?\)/gi,function(m,n,d){return (cs.getPropertyValue(n)||d||'#888').trim();});};
    [cl].concat([].slice.call(cl.querySelectorAll('*'))).forEach(function(e){['fill','stroke','style','color','stop-color'].forEach(function(at){var v=e.getAttribute(at);if(v&&v.indexOf('var(')>=0)e.setAttribute(at,fix(v));});});
    var esc=2,w=vb[2]*esc,h=vb[3]*esc;cl.setAttribute('xmlns','http://www.w3.org/2000/svg');cl.setAttribute('width',w);cl.setAttribute('height',h);cl.removeAttribute('style');
    var st=document.createElementNS('http://www.w3.org/2000/svg','style');st.textContent='text{font-family:Arial,Helvetica,sans-serif}';cl.insertBefore(st,cl.firstChild);
    var im=new Image();im.onload=function(){ok({im:im,w:w,h:h,esc:esc,vb:vb});};im.onerror=no;im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(cl));});}
  function hoyTx(){var d=new Date(),D=['dom','lun','mar','mié','jue','vie','sáb'];return D[d.getDay()]+' '+d.getDate()+'/'+(d.getMonth()+1)+', '+('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)+' h';}
  function compartir(btn,box){
    var sc=box.querySelector('.tcgl-g .tcsc'),sv=(sc&&sc.querySelector('svg'))||[].slice.call(box.querySelectorAll('.tcgl-g svg')).pop(),ax=box.querySelector('.tcgl-g > div > svg'),h3=box.querySelector('h3'),loc=h3?h3.textContent.replace(/^.*esperada en\s*/,'').trim():'Corrientes Capital';if(!sv)return;
    var P=window.tcPron||{},ll=(window.tcCuandoLlueve?window.tcCuandoLlueve(P,loc,P.smn||[]):'').replace(/<[^>]+>/g,''),ae=window.tcEstadoAlerta?window.tcEstadoAlerta(P,loc):null;
    var tx='*🌧️ Lluvia caída y esperada en '+loc+'* ('+hoyTx()+')\n\n'+(ll?ll+'\n':'')+(ae?'⚠️ '+ae.largo+'\n':'✅ Sin alertas oficiales para hoy.\n')+'\nGráfico hora por hora y alertas en tu celular:\nhttps://tablerocorrientes.github.io/#blkMed';
    btn.disabled=true;btn.textContent='Preparando la imagen…';var W=1080;
    Promise.all([svgImg(sv),ax&&ax!==sv?svgImg(ax).catch(function(){return null;}):Promise.resolve(null)]).then(function(RR){var r=RR[0],ra=RR[1];
      var xn=sc?(+sc.getAttribute('data-xn')||0):0,vis=Math.min(r.vb[2],Math.max(360,r.vb[2]*0.55)),x0=Math.max(0,Math.min(r.vb[2]-vis,xn-vis*0.4));
      var sw=vis*r.esc,sh=r.h,dw=W-80,dh=Math.min(620,Math.round(sh*dw/sw)),H=dh+520,c=document.createElement('canvas');c.width=W;c.height=H;var x=c.getContext('2d');
      x.fillStyle='#0b1a20';x.fillRect(0,0,W,H);x.fillStyle='#7fd3e6';x.font='bold 30px Arial';x.fillText('TABLERO CIUDADANO DE CORRIENTES',40,56);
      x.fillStyle='#fff';x.font='bold 50px Arial';x.fillText('Lluvia caída y esperada',40,118);x.font='bold 40px Arial';x.fillText(loc,40,170);
      x.fillStyle='#cfe3ea';x.font='28px Arial';x.fillText(hoyTx(),40,212);
      x.fillStyle='#ffffff';x.fillRect(24,236,W-48,dh+24);var axw=ra?Math.round(ra.w*dh/ra.h):0;if(ra)x.drawImage(ra.im,0,0,ra.w,ra.h,40,248,axw,dh);x.drawImage(r.im,x0*r.esc,0,sw,sh,40+axw,248,dw-axw,dh);
      var y=dh+300;x.font='26px Arial';
      [['#2a7da0','Lluvia caída'],['#7a5cc4','Lluvia esperada'],['#e0b416','Alertas']].forEach(function(l,i){var cx=40+i*300;x.fillStyle=l[0];x.fillRect(cx,y-20,26,20);x.fillStyle='#cfe3ea';x.fillText(l[1],cx+36,y-2);});
      var lin=[];if(ll)lin.push(ll.replace(/^☔\s*/,''));if(ae)lin.push(ae.largo);
      x.fillStyle='#fff';x.font='bold 27px Arial';var yy=y+46;lin.forEach(function(t){var pal=t.split(' '),ln='';pal.forEach(function(w){if(x.measureText(ln+w).width>W-80){x.fillText(ln.trim(),40,yy);yy+=36;ln='';}ln+=w+' ';});x.fillText(ln.trim(),40,yy);yy+=42;});
      x.fillStyle='#7fd3e6';x.font='bold 30px Arial';x.fillText('tablerocorrientes.github.io',40,H-30);
      return new Promise(function(ok){c.toBlob(ok,'image/png');});
    }).then(function(bl){
      var f=new File([bl],'lluvia-'+loc.replace(/\s+/g,'-').toLowerCase()+'.png',{type:'image/png'});
      if(navigator.canShare&&navigator.canShare({files:[f]}))return navigator.share({files:[f],text:tx}).catch(function(){});
      var a=document.createElement('a');a.href=URL.createObjectURL(bl);a.download=f.name;document.body.appendChild(a);a.click();a.remove();
      window.open('https://wa.me/?text='+encodeURIComponent(tx),'_blank');
    }).catch(function(){window.open('https://wa.me/?text='+encodeURIComponent(tx),'_blank');}).then(function(){btn.disabled=false;btn.textContent='💬 Compartir el gráfico por WhatsApp';});
  }
  setInterval(function(){[].forEach.call(document.querySelectorAll('#cmpComp, .tcgl'),function(box){if(!box.querySelector('.tcgl-g svg')||box.querySelector('.tc-wa-graf'))return;
    var P=window.tcPron||null,h3=box.querySelector('h3'),loc=h3?h3.textContent.replace(/^.*esperada en\s*/,'').trim():'';
    var ae=P&&window.tcEstadoAlerta?window.tcEstadoAlerta(P,loc):null;
    if(ae&&!/vigente/.test(ae.corto)){var nt=document.createElement('div');nt.style.cssText='font-size:.82rem;margin:8px 0 0;padding:6px 8px;border-left:3px solid #e0b416;background:rgba(224,180,22,.10);border-radius:6px';nt.innerHTML='⚠️ <b>'+ae.largo+'</b> En el gráfico se marca con su color en ese horario.';box.appendChild(nt);}
    var b=document.createElement('button');b.type='button';b.className='tc-wa-graf';b.style.cssText='display:inline-flex;align-items:center;gap:8px;margin:10px 0 2px;padding:10px 16px;border-radius:999px;background:#25d366;color:#fff;font-weight:800;border:0;font-size:.98rem;cursor:pointer';
    b.textContent='💬 Compartir el gráfico por WhatsApp';b.onclick=function(){compartir(b,box);};box.appendChild(b);});},1500);
})();
/* Dentro de Facebook o Instagram no hay notificaciones: franja para abrir el tablero en Chrome con un toque (Android) o en Safari (iPhone) */
(function(){
  var ua=navigator.userAgent||'',inApp=/FBAN|FBAV|Instagram|FB_IAB|Line\//i.test(ua);if(!inApp)return;
  var and=/Android/i.test(ua),ig=/Instagram/i.test(ua),app=ig?'Instagram':'Facebook';
  function poner(){if(document.getElementById('tc-banda-app'))return;var b=document.createElement('div');b.id='tc-banda-app';
    b.style.cssText='position:sticky;top:0;z-index:950;display:flex;align-items:center;gap:10px;padding:11px 14px;background:#c0392b;color:#fff;font-weight:700;font-size:.95rem;box-shadow:0 2px 10px rgba(0,0,0,.3)';
    var dest=location.host+location.pathname+'?alertas=1'+location.hash;
    b.innerHTML='<span style="font-size:1.3rem">🔔</span><span style="flex:1;line-height:1.25">'+(and?'Activá las alertas oficiales en tu celular: se abre Chrome y es un toque más.':'Dentro de '+app+' no llegan las alertas. Tocá <b>⋯</b> arriba a la derecha y elegí <b>"Abrir en el navegador"</b>.')+'</span>'+(and?'<a href="intent://'+dest+'#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url='+encodeURIComponent(location.href)+';end" style="flex:none;border-radius:999px;padding:8px 14px;background:#fff;color:#c0392b;font-weight:900;text-decoration:none">🔔 Activar alertas</a>':'');
    document.body.insertBefore(b,document.body.firstChild);
    if(!and){b.style.paddingRight='70px';var f=document.createElement('div');f.id='tc-flecha-ios';f.innerHTML='⬆️<span>Tocá ⋯ y elegí<br><b>Abrir en el navegador</b></span>';
      f.style.cssText='position:fixed;top:6px;right:10px;z-index:960;display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:2rem;pointer-events:none;animation:tcSalto 1s ease-in-out infinite';
      f.querySelector('span').style.cssText='font-size:.85rem;background:#13262d;color:#fff;padding:6px 10px;border-radius:10px;text-align:right;line-height:1.25;box-shadow:0 2px 8px rgba(0,0,0,.35)';
      var st=document.createElement('style');st.textContent='@keyframes tcSalto{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}';document.head.appendChild(st);document.body.appendChild(f);
      setTimeout(function(){f.style.transition='opacity .6s';f.style.opacity='0';setTimeout(function(){f.remove();},700);},20000);}}

  /* con una alerta vigente: aviso a pantalla completa para activar las alertas con un toque (una vez cada 6 horas) */
  function pantallaAlerta(){try{var u=+localStorage.getItem('tc-fb-full')||0;if(Date.now()-u<6*36e5)return;}catch(e){}
    fetch('/data/pron.json?t='+Date.now()).then(function(r){return r.json();}).then(function(P){var now=Date.now(),O={rojo:3,naranja:2,amarillo:1};
      var A=(P.smn||[]).filter(function(a){if(a.incluye_corrientes===false)return false;var h=Date.parse(a.hasta_iso||'');return isNaN(h)||h>now;});if(!A.length||document.getElementById('tc-fb-full'))return;
      A.sort(function(x,y){return (O[y.nivel]||0)-(O[x.nivel]||0);});var a=A[0],cap=A.some(function(x){return x.incluye_capital;}),C={rojo:'#c0392b',naranja:'#e8710a',amarillo:'#e0a800'}[a.nivel]||'#e0a800';
      var niv={rojo:'ROJA',naranja:'NARANJA',amarillo:'AMARILLA'}[a.nivel]||'';
      try{localStorage.setItem('tc-fb-full',String(Date.now()));}catch(e){}
      var dest=location.host+location.pathname+'?alertas=1'+location.hash,m=document.createElement('div');m.id='tc-fb-full';
      m.style.cssText='position:fixed;inset:0;z-index:2000;background:rgba(6,16,22,.82);display:flex;align-items:center;justify-content:center;padding:18px';
      m.innerHTML='<div style="background:#fff;color:#13262d;max-width:410px;width:100%;border-radius:20px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.5);text-align:center;font-family:inherit">'+
        '<div style="background:'+C+';color:#fff;padding:18px 16px"><div style="font-size:2.6rem;line-height:1">⚠️</div><div style="font-size:1.3rem;font-weight:900;margin-top:6px">ALERTA '+niv+' POR '+String(a.fenomeno||'tormentas').toUpperCase()+'</div><div style="font-weight:700;margin-top:4px">'+(a.incluye_capital?'Incluye Corrientes Capital':(function(){var ac=A.filter(function(x){return x.incluye_capital;})[0];return ac?'En otras zonas de la provincia. En Capital rige alerta '+({rojo:'roja',naranja:'naranja',amarillo:'amarilla'}[ac.nivel]||''):'En la provincia de Corrientes';})())+(A.length>1?' ('+A.length+' alertas vigentes)':'')+'</div></div>'+
        '<div style="padding:18px 18px 16px"><p style="margin:0 0 6px;font-size:1.12rem;font-weight:900">Recibila al instante en tu celular</p><p style="margin:0 0 16px;line-height:1.4">Te avisamos cuando empieza, cuándo llueve más fuerte y cuándo termina. Gratis, con la información oficial del SMN.</p>'+
        (and?'<a href="intent://'+dest+'#Intent;scheme=https;package=com.android.chrome;end" data-f="si" style="display:block;padding:15px;border-radius:14px;background:#e65100;color:#fff;font-weight:900;font-size:1.15rem;text-decoration:none">🔔 Activar alertas (1 toque)</a>':
         '<div style="padding:12px;border-radius:12px;background:#fff3e0;font-weight:800;line-height:1.4">Tocá <b>⋯</b> arriba a la derecha y elegí <b>"Abrir en el navegador"</b>. Ahí activás las alertas con un toque.</div>')+
        '<button type="button" data-f="no" style="margin-top:12px;background:none;border:0;color:#5b6d74;text-decoration:underline;font-size:.95rem;padding:6px">Ahora no, seguir mirando</button></div></div>';
      m.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('[data-f]');if(t&&t.getAttribute('data-f')==='si'){setTimeout(function(){m.remove();},800);return;}if(t||e.target===m)m.remove();});
      document.body.appendChild(m);}).catch(function(){});}
  setTimeout(pantallaAlerta,2500);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',poner);else poner();
})();

/* Si este celular no recibió avisos por notificación (los mostró el canal de respaldo), se avisa y se ofrece la guía para que no vuelva a pasar */
(function(){
  setTimeout(function(){try{var fx=JSON.parse(localStorage.getItem('tc-fallas')||'[]').filter(function(t){return Date.now()-t<3*864e5;}),vis=+localStorage.getItem('tc-fallas-vis')||0;
    if(!fx.length||Date.now()-vis<864e5)return;
    var b=document.createElement('details');b.id='tc-banda-falla';b.style.cssText='margin:8px 0 0;padding:4px 8px;border-radius:8px;background:#fff4e5;border:1px solid #ef7d12;color:#13262d;font-size:.78rem';
    b.innerHTML='<summary style="cursor:pointer;font-weight:700">⚠️ '+(fx.length===1?'1 aviso no llegó':fx.length+' avisos no llegaron')+' a este celular</summary><div style="padding:6px 0 2px">Suele pasar por el ahorro de batería. <a href="#" id="tc-falla-guia" style="font-weight:800">Ver cómo solucionarlo</a> · <a href="#" data-x="1">Ocultar</a></div>';
    b.querySelector('[data-x]').onclick=function(e){e.preventDefault();localStorage.setItem('tc-fallas-vis',String(Date.now()));b.remove();clearInterval(iv);};
    b.querySelector('#tc-falla-guia').onclick=function(e){e.preventDefault();localStorage.setItem('tc-fallas-vis',String(Date.now()));var bt=document.querySelector('.tc-push-btn,[data-a="cfg"]');if(bt)bt.click();setTimeout(function(){var d=[].filter.call(document.querySelectorAll('details summary'),function(x){return /reposo/.test(x.textContent);})[0];if(d){d.parentNode.open=true;d.scrollIntoView({block:'center'});}},700);};
    /* va dentro del panel de alertas, chiquito y plegado */
    function pon(){var p=document.getElementById('tcAleRes')||document.getElementById('capAle');if(p&&b.parentNode!==p)p.appendChild(b);}
    pon();var iv=setInterval(pon,3000);
  }catch(e){}},4000);
})();


/* Buzón de sugerencias: anónimo, no es un reclamo. Llega al correo del tablero. */
(function(){
  var URL='https://script.google.com/macros/s/AKfycbyRMdRGpvnaOkooutuENS2B7Ommywk7_n5PB-iEA2yFBXP_o3cIWE27LwUs_MvcTl4/exec';
  var TEMAS=['Sobre las alertas','Sobre el tablero','Propuesta: algo que me gustaría ver','Algo no funciona','Otro'];
  function plat(){var u=navigator.userAgent;return (/Android/.test(u)?'Android':/iPhone|iPad/.test(u)?'iPhone/iPad':/Windows/.test(u)?'Windows':/Mac/.test(u)?'Mac':'otro')+((window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone?', instalada':', navegador')+(/FBAN|FBAV|FB_IAB/.test(u)?', dentro de Facebook':/Instagram/.test(u)?', dentro de Instagram':'');}
  function estadoAl(){try{return localStorage.getItem('tc-push')?'activadas':localStorage.getItem('tc-baja')?'desactivadas por el usuario':'no activadas';}catch(e){return '';}}
  function mandar(o){return fetch(URL,{method:'POST',body:JSON.stringify(o)}).then(function(r){return r.json();}).then(function(j){if(!j||!j.ok)throw new Error((j&&j.error)||'error');return j;});}
  function pend(){var l=[];try{l=JSON.parse(localStorage.getItem('tc-sug-pend')||'[]');}catch(e){}return l;}
  function guardarPend(l){try{if(l.length)localStorage.setItem('tc-sug-pend',JSON.stringify(l.slice(-10)));else localStorage.removeItem('tc-sug-pend');}catch(e){}}
  function reintentar(){var l=pend();if(!l.length)return;var o=l[0];mandar(o).then(function(){l.shift();guardarPend(l);if(l.length)setTimeout(reintentar,2000);}).catch(function(){});}
  window.tcSugerencias=function(tema){if(document.getElementById('tc-sug'))return;
    var m=document.createElement('div');m.id='tc-sug';m.style.cssText='position:fixed;inset:0;z-index:1001;background:rgba(5,20,28,.6);display:flex;align-items:center;justify-content:center;padding:14px;overflow:auto';
    var est='width:100%;box-sizing:border-box;padding:11px;border:1.5px solid #b9cdd4;border-radius:10px;font:inherit;font-size:1rem;margin:4px 0 12px';
    m.innerHTML='<form style="background:#fff;color:#13262d;max-width:440px;width:100%;border-radius:18px;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,.4);font-family:inherit">'+
      '<div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.8rem">💡</span><h3 style="margin:0;font-size:1.25rem;flex:1">Buzón de sugerencias</h3><button type="button" data-x style="border:0;background:none;font-size:1.5rem;color:#5b6d74">×</button></div>'+
      '<p style="margin:8px 0 14px;line-height:1.45">Con todo gusto recibimos tu opinión: sobre las alertas, sobre el tablero, algo que te gustaría ver o algo que no funciona. <b>Es anónimo</b>, no pedimos nombre ni datos.</p>'+
      '<label style="font-weight:700">Tema</label><select name="tema" style="'+est+'">'+TEMAS.map(function(t){return '<option'+(t===tema?' selected':'')+'>'+t+'</option>';}).join('')+'</select>'+
      '<label style="font-weight:700">Tu sugerencia</label><textarea name="texto" rows="5" maxlength="3000" required placeholder="Escribí lo que quieras contarnos" style="'+est+'"></textarea>'+
      '<label style="font-weight:700">Contacto <span style="font-weight:400;color:#5b6d74">(opcional, solo si querés una respuesta)</span></label><input name="contacto" maxlength="120" placeholder="Correo o teléfono" style="'+est+'">'+
      '<input name="web" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px">'+
      '<button type="submit" style="width:100%;padding:13px;border:0;border-radius:12px;background:#0c3f52;color:#fff;font-weight:800;font-size:1.05rem">📨 Enviar sugerencia</button><p data-m style="margin:10px 0 0;text-align:center"></p></form>';
    var f=m.querySelector('form'),msg=m.querySelector('[data-m]');
    function cerrar(){m.remove();}
    m.addEventListener('click',function(e){if(e.target===m||e.target.hasAttribute('data-x'))cerrar();});
    f.onsubmit=function(e){e.preventDefault();var t=f.texto.value.trim();if(t.length<3){msg.textContent='Escribí tu sugerencia, por favor.';return;}
      var o={accion:'sugerencia',tema:f.tema.value,texto:t,contacto:f.contacto.value.trim(),web:f.web.value,pagina:location.pathname+location.hash,plataforma:plat(),alertas:estadoAl()};
      var b=f.querySelector('button[type=submit]');b.disabled=true;b.textContent='Enviando…';
      var ok=function(){f.innerHTML='<div style="text-align:center;padding:16px 4px"><div style="font-size:2.6rem">🙌</div><h3 style="margin:8px 0">¡Muchas gracias!</h3><p style="line-height:1.45;margin:0 0 16px">Recibimos tu sugerencia. Cada aporte nos ayuda a mejorar el tablero para todos.</p><button type="button" data-x style="padding:11px 22px;border:0;border-radius:12px;background:#0c3f52;color:#fff;font-weight:800">Cerrar</button></div>';};
      mandar(o).then(ok).catch(function(err){if(/demasiados/.test(err.message)){b.disabled=false;b.textContent='📨 Enviar sugerencia';msg.textContent='Hay muchos envíos en este momento, probá en unos minutos.';return;}
        var l=pend();l.push(o);guardarPend(l);ok();});};
    document.body.appendChild(m);setTimeout(function(){f.texto.focus();},50);};
  /* acceso bien visible, como novedad */
  function poner(){if(document.getElementById('tc-sug-btn'))return;var ref=document.getElementById('tc-redes');if(!ref)return;
    var b=document.createElement('button');b.type='button';b.id='tc-sug-btn';
    b.style.cssText='display:flex;align-items:center;gap:10px;width:100%;margin:0 0 14px;padding:13px 14px;border:2px dashed #f0a020;border-radius:14px;background:#fff8e6;color:#13262d;text-align:left;font:inherit;cursor:pointer';
    b.innerHTML='<span style="font-size:1.7rem">💡</span><span style="flex:1;line-height:1.3"><span style="background:#e65100;color:#fff;font-size:.7rem;font-weight:800;padding:2px 7px;border-radius:6px;letter-spacing:.04em">NUEVO</span> <b>Buzón de sugerencias</b><br><small style="color:#46606a">Contanos qué mejorar, qué te gustaría ver o qué no funciona. Anónimo, con todo gusto lo recibimos.</small></span><span style="font-size:1.3rem;color:#e65100">›</span>';
    b.onclick=function(){window.tcSugerencias();};ref.parentNode.insertBefore(b,ref.nextSibling);}
  function ponerArriba(){if(document.getElementById('tc-sug-top'))return;var ref=document.getElementById('tc-aler-est');if(!ref)return;
    var b=document.createElement('button');b.type='button';b.id='tc-sug-top';
    b.style.cssText='display:flex;align-items:center;gap:8px;width:100%;margin:8px 0;padding:9px 12px;border:1.5px dashed #f0a020;border-radius:12px;background:#fff8e6;color:#13262d;font:inherit;font-size:.92rem;cursor:pointer;text-align:left';
    b.innerHTML='<span style="background:#e65100;color:#fff;font-size:.68rem;font-weight:800;padding:2px 7px;border-radius:6px">NUEVO</span><span style="flex:1">💡 <b>Buzón de sugerencias</b>, anónimo</span><span style="color:#e65100">›</span>';
    b.onclick=function(){window.tcSugerencias();};ref.parentNode.insertBefore(b,ref.nextSibling);}
  new MutationObserver(function(){poner();ponerArriba();}).observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){poner();setTimeout(reintentar,4000);});else{poner();setTimeout(reintentar,4000);}
})();

/* alarma sonora cuando llega una alerta naranja, roja o urgente con el tablero abierto */
(function(){if(!('serviceWorker' in navigator))return;var ctx=null;
  function tono(f,ini,dur,vol){var o=ctx.createOscillator(),g=ctx.createGain();o.type='square';o.frequency.setValueAtTime(f,ctx.currentTime+ini);g.gain.setValueAtTime(0,ctx.currentTime+ini);g.gain.linearRampToValueAtTime(vol,ctx.currentTime+ini+.02);g.gain.setValueAtTime(vol,ctx.currentTime+ini+dur-.03);g.gain.linearRampToValueAtTime(0,ctx.currentTime+ini+dur);o.connect(g);g.connect(ctx.destination);o.start(ctx.currentTime+ini);o.stop(ctx.currentTime+ini+dur+.05);}
  function sonar(nv){try{if(localStorage.getItem('tc-sonido')==='silencio')return;}catch(e){}try{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume();
    if(nv==='alarma'||nv==='roja'||nv==='urgente'){/* sirena corta: dos barridos, unos 2,8 segundos */
      var t0=ctx.currentTime+.05,dur=2.8,o=ctx.createOscillator(),o2=ctx.createOscillator(),g=ctx.createGain(),f=ctx.createBiquadFilter();
      o.type='sawtooth';o2.type='square';f.type='lowpass';f.frequency.value=3200;
      for(var c=0;c<dur/1.4;c++){var tc=t0+c*1.4;o.frequency.setValueAtTime(620,tc);o.frequency.linearRampToValueAtTime(1450,tc+.7);o.frequency.linearRampToValueAtTime(620,tc+1.4);
        o2.frequency.setValueAtTime(625,tc);o2.frequency.linearRampToValueAtTime(1460,tc+.7);o2.frequency.linearRampToValueAtTime(625,tc+1.4);}
      g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(.28,t0+.15);g.gain.setValueAtTime(.28,t0+dur-.4);g.gain.linearRampToValueAtTime(0,t0+dur);
      o.connect(f);o2.connect(f);f.connect(g);g.connect(ctx.destination);o.start(t0);o2.start(t0);o.stop(t0+dur+.05);o2.stop(t0+dur+.05);}
    else{for(var j=0;j<3;j++){tono(880,j*.6,.3,.25);}}
    if(navigator.vibrate)navigator.vibrate([500,200,500,200,700]);}catch(e){}}
  ['click','touchstart','keydown'].forEach(function(ev){document.addEventListener(ev,function(){try{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume();}catch(e){}},{once:true,passive:true});});
  navigator.serviceWorker.addEventListener('message',function(e){if(e.data&&e.data.tipo==='tc-sonar')sonar(e.data.nivel);});
  window.tcSonar=sonar;
  if(/[?&]sirena=1/.test(location.search)){var bt=document.createElement('button');bt.textContent='🚨 Probar la sirena de alerta roja';bt.style.cssText='position:fixed;left:50%;top:40%;transform:translateX(-50%);z-index:3000;padding:18px 22px;border:0;border-radius:14px;background:#c0392b;color:#fff;font:900 1.1rem system-ui;box-shadow:0 8px 24px rgba(0,0,0,.4)';
    bt.onclick=function(){sonar('roja');bt.textContent='🔊 Sonando… (tocá para repetir)';};document.addEventListener('DOMContentLoaded',function(){document.body.appendChild(bt);});if(document.body)document.body.appendChild(bt);}
})();

/* acceso directo al panel de Vecino 24, solo en los dispositivos del responsable (se habilita abriendo /panel/ una vez) */
(function(){var ok=false;try{ok=localStorage.getItem('tc-admin')==='1';}catch(e){}if(!ok||/^\/panel/.test(location.pathname))return;
  function poner(){if(document.getElementById('tc-adm'))return;var a=document.createElement('a');a.id='tc-adm';a.href='/panel/';a.textContent='🛠️ Panel Vecino 24';
    a.style.cssText='position:fixed;right:12px;bottom:20px;z-index:990;background:#13262d;color:#fff;font:800 .9rem Archivo,system-ui,sans-serif;padding:11px 14px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.35);text-decoration:none';
    document.body.appendChild(a);
    var w=document.createElement('a');w.id='tc-adm-wa';w.href='/publicar/#canal';w.textContent='📲 Novedades para WhatsApp';w.style.cssText=a.style.cssText.replace('bottom:20px','bottom:72px').replace('#13262d','#1d6b3a');document.body.appendChild(w);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',poner);else poner();})();

/* mapa chico de alertas de toda la provincia, debajo del satélite del inicio; al tocarlo lleva al mapa completo */
(function(){var MAPA=null,PRON=null,R={amarillo:1,naranja:2,rojo:3},COL=['#dfe7ea','#f6d55c','#f29c38','#d64545'],NOM=['Sin alerta','Amarilla','Naranja','Roja'];
  function nr(x){return String(x||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');}
  function niveles(){var now=Date.now(),f=new Date();f.setHours(23,59,59,0);var fin=Math.max(f.getTime(),now+12*36e5),lv={};Object.keys(MAPA.deps).forEach(function(d){lv[d]=0;});
    (PRON.smn||[]).forEach(function(a){if(a.incluye_corrientes===false||!R[a.nivel])return;var d0=Date.parse(a.desde_iso||'')||0,d1=Date.parse(a.hasta_iso||'')||Infinity;if(d1<now||d0>fin)return;
      var z=nr([].concat(a.zonas||[]).join(' ')),all=/toda la provincia|provincia de corrientes/.test(z);
      Object.keys(MAPA.deps).forEach(function(d){if(d==='CAPITAL'&&a.incluye_capital===false)return;if(all||z.indexOf(nr(d))>=0)lv[d]=Math.max(lv[d],R[a.nivel]);});});return lv;}
  function centro(p){var pts=p.replace(/[MLZ]/g,' ').trim().split(/\s+/).map(function(q){return q.split(',').map(Number);}),A2=0,cx=0,cy=0;
    for(var i=0;i<pts.length-1;i++){var c=pts[i][0]*pts[i+1][1]-pts[i+1][0]*pts[i][1];A2+=c;cx+=(pts[i][0]+pts[i+1][0])*c;cy+=(pts[i][1]+pts[i+1][1])*c;}return Math.abs(A2)<1?null:[cx/(3*A2),cy/(3*A2)];}
  function pintar(){var st=document.getElementById('satTop');if(!st||!MAPA||!PRON)return;var lv=niveles(),mx=0,cnt=[0,0,0,0];Object.keys(lv).forEach(function(d){mx=Math.max(mx,lv[d]);cnt[lv[d]]++;});
    var OF={'SAN COSME':[-5,5],'ITATI':[5,-1],'SAN LUIS DEL PALMAR':[5,4],'GENERAL ALVEAR':[10,10],'SAN MARTIN':[-5,0],'SAUCE':[2,4]};
    var g='<svg viewBox="-4 -4 '+(MAPA.w+8)+' '+(MAPA.h+8)+'" style="width:100%;height:auto;display:block" role="img" aria-label="Mapa de alertas por departamento">';
    Object.keys(MAPA.deps).forEach(function(d){g+='<path d="'+MAPA.deps[d]+'" fill="'+COL[lv[d]]+'" stroke="#0b2530" stroke-width="1" stroke-linejoin="round"/>';});
    Object.keys(MAPA.deps).forEach(function(d){if(d==='CAPITAL')return;var c=centro(MAPA.deps[d]);if(!c)return;var o=OF[d]||[0,0],nm=(MAPA.nombres||{})[d]||d.toLowerCase().replace(/(^|\s)\S/g,function(x){return x.toUpperCase();});
      g+='<text x="'+(c[0]+o[0]).toFixed(1)+'" y="'+(c[1]+o[1]).toFixed(1)+'" text-anchor="middle" font-size="'+(nm.length>14?7:8)+'" font-weight="800" fill="#13262d" stroke="#fff" stroke-width="2.2" paint-order="stroke" font-family="Archivo,sans-serif">'+nm+'</text>';});
    g+='<circle cx="'+MAPA.capital[0]+'" cy="'+MAPA.capital[1]+'" r="4" fill="#13262d" stroke="#fff" stroke-width="1.5"/><text x="'+(MAPA.capital[0]-6)+'" y="'+(MAPA.capital[1]+3)+'" text-anchor="end" font-size="9" font-weight="900" fill="#13262d" stroke="#fff" stroke-width="2.4" paint-order="stroke" font-family="Archivo,sans-serif">Capital</text></svg>';
    var ley=[3,2,1,0].filter(function(n){return cnt[n];}).map(function(n){return '<span style="display:inline-flex;align-items:center;gap:4px;margin-right:10px"><i style="width:12px;height:12px;border-radius:3px;background:'+COL[n]+';border:1px solid rgba(0,0,0,.3)"></i>'+NOM[n]+' ('+cnt[n]+')</span>';}).join('');
    var box=document.getElementById('tc-mapa-mini');if(!box){box=document.createElement('a');box.id='tc-mapa-mini';box.href='#alertMap';st.appendChild(box);
      box.addEventListener('click',function(e){e.preventDefault();var el=document.getElementById('alertMap');if(!el)return;var d=el.closest('details');while(d){d.open=true;d=d.parentElement&&d.parentElement.closest('details');}var c=el.closest('[hidden]');while(c){c.hidden=false;c=c.parentElement&&c.parentElement.closest('[hidden]');}
        setTimeout(function(){var nv=document.getElementById('tc-nav');window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-(nv?nv.offsetHeight:0)-20,behavior:'smooth'});},120);});}
    box.style.cssText='display:block;max-width:440px;margin:12px auto;padding:10px 12px 8px;border-radius:16px;background:#fff;border:2px solid '+(mx?COL[mx]:'#c9d6db')+';box-shadow:0 4px 14px rgba(0,0,0,.12);color:#13262d;text-decoration:none';
    box.innerHTML='<div style="font-weight:900;font-size:1.02rem;margin-bottom:4px">🗺️ '+(mx?'Alertas en toda la provincia':'Toda la provincia sin alertas')+'</div><div style="font-size:.8rem;color:#5b6d74;margin-bottom:4px">Hoy y próximas horas, fuente SMN. Tocá para ver el mapa completo.</div>'+g+'<div style="font-size:.82rem;font-weight:700;margin-top:4px">'+ley+'</div>';}
  function cargar(){Promise.all([fetch('/data/deptos_mapa.json').then(function(r){return r.json();}),fetch('/data/pron.json?t='+Math.floor(Date.now()/3e5)).then(function(r){return r.json();})]).then(function(x){MAPA=x[0];PRON=x[1];pintar();}).catch(function(){});}
  if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;
  new MutationObserver(function(){var b=document.getElementById('tc-mapa-mini'),st=document.getElementById('satTop');if(MAPA&&PRON&&(!b||(st&&b.parentNode!==st)||(st&&st.lastElementChild!==b))){if(b&&st)st.appendChild(b);else pintar();}}).observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',cargar);else cargar();
  setInterval(cargar,10*60*1000);
})();

/* canal de WhatsApp: tres carteles titilantes en la portada (al principio, en el medio y al final) */
(function(){if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;var WC='https://whatsapp.com/channel/0029VbEak6FLikg6MmUR651l';
  function cartel(id){var d=document.createElement('a');d.id=id;d.href=WC;d.target='_blank';d.rel='noopener';d.className='tc-canal';
    d.innerHTML='<span class="tcc-n">NUEVO</span><span class="tcc-t">CANAL DE WHATSAPP DEL TABLERO CIUDADANO</span><span class="tcc-s">Información oficial del clima y los ríos, novedades y análisis, directo en tu WhatsApp.</span><span class="tcc-b">Seguir el canal</span>';return d;}
  function css(){if(document.getElementById('tcc-css'))return;var st=document.createElement('style');st.id='tcc-css';
    st.textContent='.tc-canal{display:block;margin:12px 0;padding:12px 14px;border-radius:16px;background:linear-gradient(135deg,#128c7e,#25d366);color:#fff;text-decoration:none;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.2);animation:tccLat 1.6s ease-in-out infinite}.tc-canal .tcc-n{display:inline-block;background:#c62828;color:#fff;font:900 .7rem Archivo,system-ui,sans-serif;letter-spacing:.08em;border-radius:6px;padding:3px 8px;animation:tccParp 1s steps(2,start) infinite}.tc-canal .tcc-t{display:block;margin-top:6px;font:900 1.08rem/1.2 Archivo,system-ui,sans-serif}.tc-canal .tcc-s{display:block;margin-top:4px;font:600 .86rem/1.35 Archivo,system-ui,sans-serif;opacity:.95}.tc-canal .tcc-b{display:inline-block;margin-top:9px;background:#fff;color:#075e54;font:900 .95rem Archivo,system-ui,sans-serif;border-radius:999px;padding:8px 18px}#tcc-1.tcc-bar{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;padding:7px 10px;background:linear-gradient(90deg,#075e54,#25d366);color:#fff;text-decoration:none;font:800 .88rem/1.2 Archivo,system-ui,sans-serif;text-align:center}#tcc-1 .tcc-n{background:#c62828;border-radius:6px;padding:2px 7px;font-size:.68rem;letter-spacing:.08em;animation:tccParp 1s steps(2,start) infinite}#tcc-1 .tcc-bb{background:#fff;color:#075e54;border-radius:999px;padding:3px 12px;font-weight:900}@keyframes tccLat{0%,100%{transform:scale(1);box-shadow:0 4px 14px rgba(0,0,0,.2)}50%{transform:scale(1.015);box-shadow:0 0 0 5px rgba(37,211,102,.35)}}@keyframes tccParp{0%,100%{opacity:1}50%{opacity:.2}}@media (prefers-reduced-motion:reduce){.tc-canal,.tc-canal .tcc-n{animation:none}}';document.head.appendChild(st);}
  function poner(){css();var top=document.getElementById('inicioTop');
    if(!document.getElementById('tcc-1')){var bar=document.createElement('a');bar.id='tcc-1';bar.href=WC;bar.target='_blank';bar.rel='noopener';bar.className='tcc-bar';
      bar.innerHTML='<span class="tcc-n">NUEVO</span><span class="tcc-bt">El tablero ahora tiene canal de WhatsApp</span><span class="tcc-bb">Seguilo</span>';document.body.insertBefore(bar,document.body.firstChild);}
    var tm=document.getElementById('temas');if(tm&&!document.getElementById('tcc-2'))tm.parentNode.insertBefore(cartel('tcc-2'),tm.nextSibling);
    var ft=document.querySelector('p.foot')||document.getElementById('tc-foot');if(ft&&!document.getElementById('tcc-3'))ft.parentNode.insertBefore(cartel('tcc-3'),ft);}
  var n=0,iv=setInterval(function(){poner();if(++n>20||(document.getElementById('tcc-1')&&document.getElementById('tcc-2')&&document.getElementById('tcc-3')&&document.getElementById('tcc-2')&&document.getElementById('tcc-3')))clearInterval(iv);},700);})();

/* cartel de crecida al comienzo de la portada: pide activar o revisar las alertas (se muestra mientras algún puerto esté sobre la alerta) */
(function(){if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;
  function lsG(k){try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}}
  function rec(p){var m=/(\d{2})\/(\d{2})\/(\d{4})/.exec(p.registro||'');return m&&Date.now()-new Date(m[3]+'-'+m[2]+'-'+m[1]+'T12:00:00-03:00')<3*864e5;}
  var st=document.createElement('style');st.textContent='#tc-crec{display:block;margin:8px auto 8px!important;padding:9px 12px 10px;border-radius:16px;background:linear-gradient(135deg,#b71c1c,#e53935);color:#fff;text-align:center;box-shadow:0 4px 16px rgba(183,28,28,.45);animation:tcCrecL 1.4s ease-in-out infinite}#tc-crec.ok{background:linear-gradient(135deg,#0c3f52,#1f6f8b);box-shadow:0 4px 14px rgba(12,63,82,.4);animation:none}#tc-crec .tcr-n{display:inline-block;background:#fff;color:#b71c1c;font:900 .72rem Archivo,system-ui,sans-serif;letter-spacing:.08em;border-radius:6px;padding:3px 9px;animation:tcCrecP 1s steps(2,start) infinite}#tc-crec.ok .tcr-n{color:#0c3f52;animation:none}#tc-crec .tcr-t{display:block;margin-top:4px;font:900 1rem/1.2 Archivo,system-ui,sans-serif}#tc-crec .tcr-s{display:block;margin-top:3px;font:600 .8rem/1.3 Archivo,system-ui,sans-serif}#tc-crec .tcr-d{display:inline-block;margin-top:5px;font:800 .78rem/1.3 Archivo,system-ui,sans-serif;background:rgba(0,0,0,.18);border-radius:10px;padding:6px 8px}#tc-crec button{margin-top:10px;border:0;border-radius:999px;padding:11px 20px;background:#fff;color:#b71c1c;font:900 1rem Archivo,system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25)}#tc-crec.ok button{color:#0c3f52}@keyframes tcCrecL{50%{box-shadow:0 0 0 6px rgba(229,57,53,.35)}}@keyframes tcCrecP{to{visibility:hidden}}';document.head.appendChild(st);
  if(!window.tcINAp){window.tcINAp=1;fetch('/data/ina_pico.json?'+Date.now()).then(function(r){return r.json();}).then(function(j){if(j&&j.breve&&(!j.vence||Date.parse(j.vence+'T23:59:00-03:00')>Date.now()))window.tcINA=j.breve;}).catch(function(){});}
  if(!window.tcESTp){window.tcESTp=1;fetch('/data/estimacion_rios.json?'+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.json();}).then(function(j){window.tcESTj=j;var p=j&&j.parana;if(!p||!j.anuncio||Date.now()-Date.parse(j.datos_hasta+'T12:00:00-03:00')>3*864e5)return;var hs=p.pronostico.map(function(x){return x.h;}),lo=Math.min.apply(0,hs),hi=Math.max.apply(0,hs),uf=p.pronostico[p.pronostico.length-1].fecha.split('-'),f=function(v){return v.toFixed(2).replace('.',',');};
    var br=p.brasil&&p.brasil.pronostico.length?p.brasil.pronostico[p.brasil.pronostico.length-1]:null,bz=br?br.fecha.split('-'):null;var Cc=((j.puertos||{}).parana||[]).filter(function(x){return x.puerto==='Corrientes';})[0];if(Cc&&Cc.max&&Cc.confiable!==false){var cz=Cc.max.fecha.split('-');window.tcEST='📈 Estimación propia del tablero: '+f(Cc.max.h)+' m hacia el '+(+cz[2])+'/'+(+cz[1])+' (±'+f(Cc.margen_m)+', no oficial).';}else{window.tcEST='📈 Estimación del tablero: '+f(hi)+' m hasta el '+(+uf[2])+'/'+(+uf[1])+(br?' y '+f(br.h)+' m hacia el '+(+bz[2])+'/'+(+bz[1]):'')+' (no oficial).';}}).catch(function(){});}
  function pintar(R){var L=((R&&R.puertos)||[]).concat((R&&R.puertos_uruguay)||[]).filter(rec),ev=L.filter(function(p){return p.evacuacion!=null&&+p.altura>=+p.evacuacion;}),al=L.filter(function(p){return +p.altura>=+p.alerta;});
    var b=document.getElementById('tc-crec');if(!al.length){if(b)b.remove();return;}
    var nav=document.getElementById('tc-nav');if(!nav||!nav.parentNode)return;if(!b){b=document.createElement('section');b.id='tc-crec';b.style.margin='10px 12px 12px';b.style.maxWidth='736px';}var rf=document.getElementById('temabar');if(!rf||rf.parentNode!==nav.parentNode||rf.previousElementSibling!==nav)rf=nav;if(rf.nextSibling!==b)nav.parentNode.insertBefore(b,rf.nextSibling);
    var pr=lsG('tc-push'),act=!!pr&&window.Notification&&Notification.permission==='granted',tipos=String((pr&&pr.tipos)||''),rio=/(^|,)rio(,|$)/.test(tipos),nm=function(p){return p.puerto==='Corrientes'?'Corrientes Capital':p.puerto;};
    var dato=(ev.length?ev.length+(ev.length>1?' puertos superan':' puerto supera')+' la cota de evacuación: '+ev.map(nm).join(', ')+'.':al.length+(al.length>1?' puertos superan':' puerto supera')+' la cota de alerta.')+(window.tcINA?' '+window.tcINA+'.':'');
    var cls='',t,s,btn;if(act&&rio&&tipos){b.remove();return;}
    if(!act){t='🚨 Crecida: activá las alertas';s='Te avisamos al celular la altura de los ríos y las alertas de tu zona.';btn='🔔 Activar';}
    else if(!rio||!tipos){t='⚠️ Te faltan los avisos de ríos';s='Marcá "ríos" en tus alertas para recibir la altura del río.';btn='🔔 Revisar';}
    else{cls='ok';t='✓ TUS ALERTAS ESTÁN ACTIVADAS';s='En período de creciente y de picos máximos vas a recibir la altura de los ríos y los avisos de emergencia de tu zona'+(pr.deptos&&pr.deptos!=='todos'?' ('+String(pr.deptos).split(',')[0]+')':'')+'. Revisalas si cambiaste de celular, de navegador o de zona.';btn='🔔 Revisar mis alertas';}
    b.className=cls;b.innerHTML='<span class="tcr-n">'+(cls?'CRECIDA':'IMPORTANTE')+'</span><span class="tcr-t">'+t+'</span><span class="tcr-s">'+s+'</span><span class="tcr-d">🌊 '+(ev.length?ev.length+(ev.length>1?' puertos sobre la evacuación':' puerto sobre la evacuación'):al.length+' puertos sobre la alerta')+'</span><button type="button" class="tc-push-btn">'+btn+'</button>';}
  function cargar(){fetch('/data/puertos.json?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.json();}).then(function(R){var n=0,iv=setInterval(function(){if(document.getElementById('tc-nav')||++n>30){clearInterval(iv);pintar(R);}},400);window.__tcCrecR=R;}).catch(function(){});}
  cargar();setInterval(cargar,10*60*1000);setInterval(function(){if(window.__tcCrecR)pintar(window.__tcCrecR);},5000);
})();

/* Micro videos en la portada: un solo reproductor con pestañas (alertas, ríos, lluvia caída, clima); se carga al
   acercarse y se reproduce solo mientras se ve. */
(function(){
  function init(){var cont=document.querySelector('.tc-vids');if(!cont)return;var cv0=document.getElementById('capVid'),ca0=document.getElementById('capAle');function mover(){}   /* el orden lo fija el bloque 'Orden de la portada' */mover();setTimeout(mover,1500);setTimeout(mover,4000);var caja=cont.querySelector('.tc-vid'),tabs=[].slice.call(cont.querySelectorAll('.tc-vtabs button'));
    var st=document.createElement('style');st.textContent='@keyframes tcVidT{0%,100%{box-shadow:0 0 0 0 rgba(255,193,7,0)}50%{box-shadow:0 0 0 6px rgba(255,193,7,.85)}}.tc-vidcap{border:3px solid #f0a020!important;animation:tcVidT 1.3s ease-in-out infinite}.tc-vidcap .capt{background:linear-gradient(90deg,#e65100,#f0a020)!important;color:#fff!important}@media (prefers-reduced-motion:reduce){.tc-vidcap{animation:none}}@keyframes tcTabT{0%,100%{box-shadow:0 0 0 0 rgba(31,111,139,.75)}50%{box-shadow:0 0 0 5px rgba(31,111,139,.12)}}@keyframes tcTabN{0%,100%{box-shadow:0 0 0 0 rgba(230,81,0,.9);border-color:#e65100}50%{box-shadow:0 0 0 6px rgba(230,81,0,.12);border-color:#ffb74d}}.tc-vtabs{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:6px 0 10px}.tc-vtabs button{position:relative;min-height:52px;border:2px solid #1f6f8b;background:#fff;color:#0c3f52;border-radius:14px;padding:8px 6px;font:800 1.02rem/1.2 Archivo,system-ui,sans-serif;cursor:pointer;animation:tcTabT 1.6s ease-in-out infinite}.tc-vtabs button.nv{border-color:#e65100;animation-name:tcTabN;animation-duration:1.2s}.tc-vtabs button.nv .tc-nb{display:table;margin:0 auto 3px}.tc-vtabs button:last-child:nth-child(odd){grid-column:1/-1}.tc-vtabs button[aria-selected=true]{background:#0c3f52;border-color:#0c3f52;color:#fff;animation:none}.tc-vmas{display:block;width:100%;margin:10px 0 0;padding:12px;border:0;border-radius:12px;background:#0c3f52;color:#fff;font:800 .98rem Archivo,system-ui,sans-serif;cursor:pointer}@media (min-width:640px){.tc-vtabs{grid-template-columns:repeat(4,1fr)}.tc-vtabs button:last-child:nth-child(odd){grid-column:auto}}@media (prefers-reduced-motion:reduce){.tc-vtabs button,.tc-vtabs button.nv{animation:none}}.tc-vnota{font-size:.82rem;margin:0 0 6px;color:#3b4e54}.tc-vid{border-radius:16px;overflow:hidden;background:#0b2530;min-height:200px}.tc-vid iframe{display:block;width:100%;border:0;aspect-ratio:1080/1560;background:#0b2530}';document.head.appendChild(st);
    var actual=null,cargar=false,visto=false;
    var nota=cont.querySelector('.tc-vnota'),mas=document.createElement('button');mas.type='button';mas.className='tc-vmas';cont.appendChild(mas);
    var QUE={clima:'una ciudad',lluvia:'una localidad',rios:'un puerto',alertas:'una alerta',evacuados:'una parte',satelites:'un satélite',proyeccion:'un río'};
    function irTema(t){var b=document.querySelector('#temabar button[data-t="'+t+'"]');if(b)b.click();}
    var MAS={clima:['Ver el pronóstico completo',function(){irTema('blkPrn');}],satelites:['Ver el seguimiento satelital completo',function(){window.tcIrNasa&&window.tcIrNasa();}],proyeccion:['Ver la proyección completa, puerto por puerto',function(){window.tcIrEst&&window.tcIrEst();}]};
    function textos(v){if(nota)nota.innerHTML=(v==='satelites'||v==='proyeccion'?'Estimación, no es un dato oficial. ':'')+'Elegí '+QUE[v]+' debajo de la animación y queda detenida. Con <b>Seguir recorrido</b> continúa.';mas.hidden=!MAS[v];mas.style.display=MAS[v]?'':'none';if(MAS[v]){mas.textContent=MAS[v][0]+' ›';mas.onclick=MAS[v][1];}}
    function poner(v){actual=v;textos(v);tabs.forEach(function(b){b.setAttribute('aria-selected',b.getAttribute('data-v')===v?'true':'false');});if(!cargar)return;
      caja.innerHTML='';var f=document.createElement('iframe');f.src='/publicar/?embed='+v;f.title='Resumen en video';f.setAttribute('allow','web-share');caja.appendChild(f);
      f.addEventListener('load',function(){try{f.contentWindow.postMessage({tcVis:visto},'*');}catch(x){}});}
    tabs.forEach(function(b){b.onclick=function(){poner(b.getAttribute('data-v'));};});
    fetch('/data/pron.json',{cache:'no-cache'}).then(function(r){return r.json();}).then(function(P){var n=(P.smn||[]).filter(function(a){return a.incluye_corrientes!==false&&(!a.hasta_iso||Date.parse(a.hasta_iso)>Date.now());}).length;if(!actual)poner(n?'alertas':'rios');}).catch(function(){if(!actual)poner('alertas');});
    if(!('IntersectionObserver' in window)){cargar=true;visto=true;poner(actual||'alertas');return;}
    new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting&&!cargar){cargar=true;poner(actual||'alertas');}});},{rootMargin:'500px 0px'}).observe(caja);
    new IntersectionObserver(function(es){es.forEach(function(e){visto=e.isIntersecting;var f=caja.querySelector('iframe');if(f&&f.contentWindow)try{f.contentWindow.postMessage({tcVis:visto},'*');}catch(x){}});},{threshold:0.25}).observe(caja);
    window.addEventListener('message',function(e){var d=e.data||{};if(!d.tcVid||!d.alto)return;var f=caja.querySelector('iframe');if(f&&f.contentWindow===e.source){f.style.aspectRatio='auto';f.style.height=d.alto+'px';}});}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();

/* Orden de la portada (20/12/2026): menú arriba; luego alertas, ríos (todos los puertos), clima, lluvia caída y
   pronóstico; después el resumen en video, el menú completo, novedades y publicaciones. Se reaplica unos segundos,
   porque otras partes de la página insertan sus recuadros al cargar los datos. */
(function(){
  function ordenar(){var top=document.getElementById('inicioTop');if(!top)return;
    var tb=document.getElementById('temabar');if(tb&&!tb.dataset.arriba){tb.dataset.arriba='1';tb.classList.add('tc-menu-top');}
    var rt=document.getElementById('tcRiosTop');
    if(!rt){rt=document.createElement('section');rt.id='tcRiosTop';rt.className='tc-bloque';rt.innerHTML='<h2 class="tc-bt">🌊 Altura de los ríos, todos los puertos</h2>';
      var gz=document.querySelector('.hero .gauge');if(gz)rt.appendChild(gz);var inn=document.createElement('div');inn.className='tc-rios-in';rt.appendChild(inn);
      ['.tc-2f','#rPasoB','#rPaso','#verGraf'].forEach(function(q){var e=document.querySelector(q);if(e)inn.appendChild(e);});var y0=window.scrollY;setTimeout(function(){var rp=document.getElementById('rPaso'),b0=document.querySelector('#rPasoB button');if(b0&&rp&&!rp.children.length){var sT=window.scrollTo,sI=Element.prototype.scrollIntoView,sB=window.scrollBy;window.scrollTo=function(){};window.scrollBy=function(){};Element.prototype.scrollIntoView=function(){};try{b0.click();}catch(x){}setTimeout(function(){window.scrollTo=sT;window.scrollBy=sB;Element.prototype.scrollIntoView=sI;},1500);}},1200);}
    var ag=[].filter.call(top.children,function(c){return c.classList&&c.classList.contains('ag');})[0];
    var nav=document.getElementById('tc-nav'),hero=document.querySelector('.hero');if(tb&&nav&&nav.parentNode&&nav.nextElementSibling!==tb)nav.parentNode.insertBefore(tb,nav.nextElementSibling);else if(tb&&!nav&&hero&&tb.nextElementSibling!==hero)hero.parentNode.insertBefore(tb,hero);
    var L=[rt,document.getElementById('tcDest'),document.getElementById('temas'),document.getElementById('tcAleRes'),document.getElementById('tcLlueve'),ag,document.getElementById('alertasDet'),document.getElementById('tc-hoy'),document.getElementById('tcLluFija'),document.getElementById('satTop'),document.getElementById('capVid'),
           document.getElementById('novPub'),document.getElementById('tcc-2'),document.getElementById('tc-regTop')].filter(Boolean);
    ORD=true;for(var i=L.length-2;i>=0;i--){if(L[i].nextElementSibling!==L[i+1])top.insertBefore(L[i],L[i+1]);}if(L.length&&L[L.length-1].parentNode!==top)top.appendChild(L[L.length-1]);ORD=false;
    [['tc-hoy','clima','🎬 Ver el clima de todas las ciudades en video'],['satTop','lluvia','🎬 Ver la lluvia caída en video'],['tcRiosTop','rios','🎬 Ver todos los ríos en video'],['capEva','evacuados','🎬 Ver los evacuados en video: total, evolución, localidades y zonas']].forEach(function(x){var el=document.getElementById(x[0]);if(!el||el.querySelector('.tc-avid'))return;var b=document.createElement('button');b.type='button';b.className='tc-avid';b.textContent=x[2];b.onclick=function(){var t=document.querySelector('.tc-vtabs button[data-v="'+x[1]+'"]');if(t)t.click();var cv=document.getElementById('capVid');if(cv)cv.scrollIntoView({behavior:'smooth',block:'start'});};var cb=x[0]==='capEva'?el.querySelector('.capb'):null;if(cb)cb.insertBefore(b,cb.firstChild);else el.appendChild(b);});
    var tbx=document.getElementById('tcMenuSt');if(!tbx){tbx=document.createElement('style');tbx.id='tcMenuSt';tbx.textContent='.tc-menu-top[hidden]{display:flex!important}.tc-avid{display:block;width:100%;margin:8px 0 2px;padding:10px;border:0;border-radius:12px;background:#0c3f52;color:#fff;font:800 .95rem inherit;cursor:pointer}.tc-menu-top{position:sticky;top:0;z-index:40;background:#0c3f52;padding:6px;border-radius:0 0 14px 14px;margin:0 0 10px;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}.tc-menu-top::-webkit-scrollbar{display:none}.tc-menu-top a,.tc-menu-top button{flex:0 0 auto}.tc-bloque{margin:12px 0;padding:10px 12px;border-radius:16px;background:#fff;border:2px solid #1f6f8b}.tc-bt{margin:0 0 6px;font-size:1.1rem;color:#0c3f52}#tcRiosTop{background:linear-gradient(180deg,#1b2a31 0%,#29424c 55%,#1f6f8b 100%);border:0;color:#fff}#tcRiosTop .tc-bt{color:#fff}#tcRiosTop .gauge{margin-top:4px}.tc-rios-in{background:#fff;color:#13262d;border-radius:14px;padding:8px 10px;margin-top:10px}#tcRiosTop #rPaso{margin-top:6px}';document.head.appendChild(tbx);}}
  var ORD=false,tmo=0;
  var obs=null,int0=0;
  function correr(){var n=0;int0=setInterval(function(){n++;var top=document.getElementById('inicioTop');if(top){ordenar();if(!obs&&window.MutationObserver){obs=new MutationObserver(function(){if(ORD)return;clearTimeout(tmo);tmo=setTimeout(ordenar,400);});obs.observe(top,{childList:true});}}if(n>40)clearInterval(int0);},500);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',correr);else correr();
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('#verGraf');if(!b)return;var t=document.querySelector('#temabar button[data-t="capRio"]');if(t)t.click();},true);
})();
/* Estimación del tablero: proyección por puerto (portada, Ríos y El Niño) */
(function(){
  var css='.ep{border-radius:18px;overflow:hidden;background:var(--card,#fff);border:1px solid rgba(0,0,0,.08);box-shadow:0 2px 10px rgba(0,0,0,.06);margin:12px 0}.ep-h{background:linear-gradient(135deg,#004d40,#00897b);color:#fff;padding:12px 14px}.ep-h b{display:block;font:900 1.15rem/1.2 Archivo,system-ui,sans-serif}.ep-h small{opacity:.9;font-size:.8rem}.ep-tb{padding:6px 10px 10px}.ep-rt{font-weight:900;font-size:.95rem;margin:10px 4px 4px;color:var(--ink)}.ep table{width:100%;border-collapse:separate;border-spacing:0 4px}.ep th{font-size:.66rem;text-transform:uppercase;letter-spacing:.04em;color:var(--soft);text-align:center;font-weight:800;padding:0 2px}.ep th:first-child{text-align:left}.ep td{background:var(--bg);padding:7px 6px;text-align:center;font-size:.8rem}.ep td:first-child{text-align:left;border-radius:10px 0 0 10px;font-weight:800;font-size:.85rem}.ep td:last-child{border-radius:0 10px 10px 0}.ep .v{font:900 1.15rem Archivo,system-ui,sans-serif}.ep .ev{color:#c62828}.ep .al{color:#e65100}.ep .ok{color:#2e7d32}.ep .tr{font-size:1rem}.ep .na{color:var(--soft);font-size:.75rem}.ep-m{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 10px}.ep-m span{font-size:.7rem;font-weight:700;padding:4px 8px;border-radius:999px;background:var(--bg);color:var(--ink2)}.ep-d{padding:0 12px 12px}.ep-d summary{cursor:pointer;text-align:center;font-weight:800;color:var(--water);padding:9px;border-radius:12px;background:var(--bg)}.ep-d p{font-size:.82rem;line-height:1.45}.ep-l{display:block;text-align:center;font-weight:800;padding:10px;color:var(--water);text-decoration:none;border-top:1px solid rgba(0,0,0,.06)}';
  var stl=document.createElement('style');stl.textContent=css;document.head.appendChild(stl);
  var f=function(v){return (+v).toFixed(2).replace('.',',');},fd=function(s){var a=String(s).split('-');return (+a[2])+'/'+(+a[1]);};
  function cls(h,p){return p.evacuacion!=null&&h>=p.evacuacion?'ev':p.alerta!=null&&h>=p.alerta?'al':'ok';}
  function tabla(L){return '<table><tr><th>Puerto</th><th>Hoy</th><th>Proyectado</th><th></th></tr>'+L.map(function(p){var ok=p.pronostico&&p.pronostico.length&&p.margen_m<=1.0,m=ok?p.max:null,ti={sube:'⬆️',baja:'⬇️',estable:'➡️'}[p.tendencia]||'';
      return '<tr><td>'+p.puerto+'</td><td><span class="v '+cls(+p.actual,p)+'">'+f(p.actual)+'</span></td>'+(ok?'<td><span class="v '+cls(m.h,p)+'">'+f(m.h)+'</span><br><span class="na">'+fd(m.fecha)+' · ±'+f(p.margen_m)+'</span></td><td class="tr">'+ti+'</td>':'<td colspan="2"><span class="na">'+(p.pronostico&&p.pronostico.length?ti+' estimación poco precisa':p.motor?'esperando el dato del día':'sin datos suficientes')+'</span></td>')+'</tr>';}).join('')+'</table>';}
  function pintar(el,j,modo){var P=j.puertos;if(!P){el.hidden=true;return;}
    var dmax=P.parana.concat(P.uruguay).reduce(function(a,p){return Math.max(a,(p.pronostico||[]).length);},0);
    var h='<div class="ep"><div class="ep-h"><b>📈 Ríos: proyección por puerto</b><small>Cuánto va a subir o bajar el río en cada puerto en los próximos días. <b>Hoy</b>: altura actual. <b>Proyectado</b>: la máxima estimada, con su fecha. Hasta '+dmax+' días de anticipación · datos al '+fd(j.datos_hasta)+'.</small></div><div class="ep-tb">'
      +'<div class="ep-rt">🌊 Río Paraná</div>'+tabla(P.parana)+'<div class="ep-rt">🌊 Río Uruguay</div>'+tabla(P.uruguay)+'</div>'
      +'<div class="ep-m"><span>🏛️ Datos oficiales: Prefectura e INA</span><span>🏗️ Represas: Yacyretá, Itaipú y Brasil</span><span>📊 Patrón de las crecidas de 2026</span><span>✅ Error comprobado</span></div>';
    if(modo==='home')h+='<a class="ep-l" href="/#estRios">Ver el detalle día por día y cómo se calcula ›</a>';
    else{var det='<p><b>Colores:</b> rojo, sobre la cota de evacuación; naranja, sobre la de alerta; verde, por debajo. "Proyectado" es la altura máxima estimada en los próximos días, con su fecha y su margen de error.</p>';
      P.parana.concat(P.uruguay).forEach(function(p){if(p.pronostico&&p.pronostico.length)det+='<p><b>'+p.puerto+':</b> '+p.pronostico.map(function(x){return fd(x.fecha)+' '+f(x.h);}).join(' · ')+' m. Sigue a '+p.motor+' con '+p.demora_dias+(p.demora_dias===1?' día':' días')+' de demora.</p>';});
      det+='<p><b>Cómo se estima:</b> para cada puerto, el tablero busca qué medición anticipa mejor su altura (lo que descarga Yacyretá, lo que sale de Itaipú y del Iguazú, Santo Tomé o la represa Foz do Chapecó en Brasil) y con cuántos días de demora, usando las crecidas de octubre y diciembre de 2026. Se queda con la combinación que mejor estimó los últimos 15 días, y ese error es el margen que se muestra. En el Uruguay la anticipación es menor, porque pesan mucho las lluvias del tramo medio.</p><p><b>Fuentes:</b> Prefectura Naval Argentina, INA (reporte diario) y Operador Nacional del Sistema Eléctrico de Brasil (ONS).'+(window.tcINA?' <b>Pronóstico oficial para Corrientes:</b> '+window.tcINA+'.':'')+'</p><p>'+j.aclaracion+'</p>';
      h+='<details class="ep-d"><summary>Ver más: día por día y cómo se calcula ▾</summary>'+det+'</details>';}
    el.innerHTML=h+'</div>';}
  window.tcEstPintar=function(){fetch('/data/estimacion_rios.json?'+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.json();}).then(function(j){window.tcESTj=j;
    var a=document.getElementById('estRios');if(a)pintar(a,j,'full');var b=document.getElementById('estRios2');if(b)pintar(b,j,'full');[a,b].forEach(function(el){if(!el)return;var c=(j.parana||{}).control,old=el.querySelector('.tc-ctrl');if(old)old.remove();if(!c)return;var u=c.ultima_verificacion,p=(c.por_anticipacion||{})['1'],f=function(x){return String(x.toFixed(2)).replace('.',',');},t='';
      if(u)t+='Para el '+u.fecha.slice(8,10)+'/'+u.fecha.slice(5,7)+' se había proyectado '+f(u.proyectado)+' m y la Prefectura midió '+f(u.real)+' m ('+(u.error_cm===0?'acierto exacto':'diferencia de '+Math.abs(u.error_cm)+' cm')+'). ';
      if(p&&!(c.bitacora||{}).a_1_dia)t+='Error medio a un día: '+p.error_medio_cm+' cm en '+p.casos+(p.casos===1?' caso. ':' casos. ');
      t+='Cada proyección queda registrada, se compara con la medición real y el método se ajusta solo.';
      var B=c.bitacora||{},b1=B.a_1_dia,b3=B.a_3_dias,fm=function(x){return String(x.toFixed(2)).replace('.',',');},dd=function(f){return f.slice(8,10)+'/'+f.slice(5,7);};
      if(b1){t+='<br><b>Bitácora de aciertos (Corrientes, método vigente):</b> a un día, '+b1.aciertos+' de '+b1.casos+' proyecciones acertaron dentro de 10 cm ('+b1.pct_aciertos+' %), error medio '+b1.error_medio_cm+' cm ('+String(b1.error_medio_pct).replace('.',',')+' % de la altura)'+(b3?'; a tres días, '+b3.aciertos+' de '+b3.casos+' ('+b3.pct_aciertos+' %), error medio '+b3.error_medio_cm+' cm':'')+'.';
        t+='<details style="margin-top:6px"><summary style="cursor:pointer;font-weight:700">Ver la bitácora día por día</summary><table style="width:100%;border-collapse:collapse;margin-top:4px;font-size:.84rem"><tr style="text-align:left"><th>Fecha</th><th>Proyectado el día antes</th><th>Medido</th><th>Diferencia</th></tr>'+b1.filas.slice().reverse().map(function(x){return '<tr><td>'+dd(x.fecha)+'</td><td>'+fm(x.proyectado)+' m</td><td>'+fm(x.real)+' m</td><td>'+(x.error_cm>0?'+':'')+x.error_cm+' cm ('+String(x.error_pct).replace('.',',')+' %) '+(x.acierto?'✔️':'✖️')+'</td></tr>';}).join('')+'</table><div style="font-size:.78rem;opacity:.8;margin-top:4px">Acierto: diferencia de 10 cm o menos con la altura medida por la Prefectura. El 27/12 se ajustó el método de proyección (ahora sigue la tendencia real del río y se corrige solo con cada medición); la bitácora muestra los resultados del método vigente. Cada día se comparan cuatro métodos (tendencia y modelo combinados, solo tendencia, solo modelo y sin cambio) contra lo medido; si otro acierta más, el tablero cambia solo de método y lo deja registrado. Registro completo: data/registro/bitacora_proyecciones.csv del tablero.</div></details>';}
      var d=document.createElement('p');d.className='tc-ctrl';d.style.cssText='margin:8px 0 0;padding:8px 10px;border-radius:10px;background:rgba(0,137,123,.1);font-size:.86rem;line-height:1.35';d.innerHTML='<b>🔎 Control automático.</b> '+t;el.appendChild(d);});var c=document.getElementById('tc-est-home');if(c)pintar(c,j,'home');}).catch(function(){});};
  var n=0,iv=setInterval(function(){if(document.getElementById('estRios')||document.getElementById('tc-est-home')||++n>40){clearInterval(iv);window.tcEstPintar();}},500);})();
(function(){function ir(force){if(!force&&location.hash!=='#estRios')return;var el=document.getElementById('estRios');if(!el)return;
  var e=el.parentElement;while(e&&e!==document.body){if(e.tagName==='DETAILS')e.open=true;if(e.hidden&&e.id){var bt=document.querySelector('#temabar [data-t="'+e.id+'"],.tema[data-t="'+e.id+'"]');if(bt)bt.click();else e.hidden=false;}e=e.parentElement;}
  function sc(sm){var nv=document.getElementById('tc-nav'),tb=document.getElementById('temabar'),off=(nv?nv.offsetHeight:0)+(tb&&!tb.hidden?tb.offsetHeight:0)+8;window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-off,behavior:sm?'smooth':'auto'});}setTimeout(function(){sc(1);},350);setTimeout(function(){sc(0);},1300);setTimeout(function(){sc(0);},2600);}
  window.tcIrEst=function(){ir(true);};window.addEventListener('hashchange',function(){ir();});setTimeout(ir,2500);
  document.addEventListener('click',function(ev){var a=ev.target.closest&&ev.target.closest('a[href="/#estRios"],a[href="#estRios"]');if(!a||location.pathname.replace(/index\.html$/,'').replace(/^\/prueba\//,'/')!=='/')return;ev.preventDefault();if(location.hash!=='#estRios')history.replaceState(null,'','#estRios');ir(true);});
  /* etiqueta NUEVO, parpadeante */
  var st=document.createElement('style');st.textContent='@keyframes tcNb{0%,100%{opacity:1}50%{opacity:.35}}.tc-nb{display:inline-block;background:#e65100;color:#fff;font:800 .66rem Archivo,system-ui,sans-serif;letter-spacing:.05em;padding:2px 7px;border-radius:6px;animation:tcNb 1s steps(2,start) infinite;vertical-align:middle}#tc-est-new{display:flex;align-items:center;gap:10px;margin:8px 0;padding:11px 13px;border:2px solid #00897b;border-radius:14px;background:#e0f2f1;color:#0b3b36;font:inherit;font-size:.95rem;text-decoration:none;animation:tcEstB 1.6s ease-in-out infinite}@keyframes tcEstB{0%,100%{box-shadow:0 0 0 0 rgba(0,137,123,.55)}50%{box-shadow:0 0 0 7px rgba(0,137,123,0)}}.tc-nuevo-l{display:block;margin:0 0 12px;padding:10px 12px;border-radius:12px;background:#e0f2f1;color:#0b3b36;border:2px solid #00897b;text-decoration:none;font-size:.92rem}@media (prefers-color-scheme:dark){#tc-est-new,.tc-nuevo-l{background:#0f2e2b;color:#d8f3ef}}';document.head.appendChild(st);})();

/* Sonido de las alertas: con sonido según la gravedad o en silencio (elección de cada persona) */
window.tcSonido=function(v){try{localStorage.setItem('tc-sonido',v);}catch(e){}try{caches.open('tc-avisos').then(function(c){c.put('/sonido.txt',new Response(v));});}catch(e){}};
/* Silencio temporal: 'si', 'silencio' (siempre) o 'hasta:<milisegundos>' */
window.tcSonidoEstado=function(){var v='si';try{v=localStorage.getItem('tc-sonido')||'si';}catch(e){}if(v.indexOf('hasta:')===0){var t=+v.slice(6);if(Date.now()>=t){window.tcSonido('si');return {mudo:false};}return {mudo:true,hasta:t};}return {mudo:v==='silencio'};};
window.tcSonPinta=function(){var bs=document.querySelectorAll('.tc-son');if(!bs.length)return;var e=window.tcSonidoEstado(),h='';if(e.hasta){var d=new Date(e.hasta),hoy=new Date();h=' hasta las '+('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)+(d.toDateString()!==hoy.toDateString()?' de mañana':'');}
  [].forEach.call(bs,function(b){b.textContent=e.mudo?'🔇 Silencio'+h:'🔊 Sonido activo';b.className='tc-son '+(e.mudo?'off':'on');});var c=document.getElementById('tc-p-son');if(c)c.checked=!e.mudo;};
window.tcSonMenu=function(btn){window.tcSonUlt=btn||window.tcSonUlt;window.tcSonPinta&&window.tcSonPinta();var M=document.getElementById('tc-son-pan');if(M){M.remove();return;}var e=window.tcSonidoEstado();M=document.createElement('div');M.id='tc-son-pan';
  var op=[['si','🔊 Activar el sonido'],[1,'🔇 Silenciar 1 hora'],[2,'🔇 Silenciar 2 horas'],[6,'🔇 Silenciar 6 horas'],[12,'🔇 Silenciar 12 horas'],['silencio','🔇 Silenciar siempre']];
  M.innerHTML='<p style="margin:0 0 6px;font-weight:800">Sonido de las alertas</p><p style="margin:0 0 8px;font-size:.85rem">'+(e.mudo?'Ahora llegan <b>en silencio</b>'+(e.hasta?', y el sonido vuelve solo al terminar el plazo.':'.'):'Ahora <b>suenan</b> según la gravedad.')+' Las alertas siguen llegando igual.</p>'+op.map(function(o){var act=(o[0]==='si'&&!e.mudo)||(o[0]==='silencio'&&e.mudo&&!e.hasta);return '<button type="button" data-v="'+o[0]+'"'+(act?' class="act"':'')+'>'+o[1]+(act?' ✓':'')+'</button>';}).join('');
  document.body.appendChild(M);var bb=window.tcSonUlt||document.querySelector('.tc-son');if(bb){var r=bb.getBoundingClientRect();M.style.top=Math.max(8,r.bottom+6)+'px';M.style.left=Math.max(8,Math.min(r.left,window.innerWidth-300))+'px';}[].forEach.call(M.querySelectorAll('button'),function(b){b.onclick=function(){var v=b.getAttribute('data-v');window.tcSonido(v==='si'||v==='silencio'?v:'hasta:'+(Date.now()+(+v)*3600e3));window.tcSonPinta();M.remove();};});
  setTimeout(function(){document.addEventListener('click',function f(ev){if(!M.contains(ev.target)&&!(ev.target.classList&&ev.target.classList.contains('tc-son'))){M.remove();document.removeEventListener('click',f);}});},0);};
setInterval(function(){window.tcSonPinta&&window.tcSonPinta();},60000);
(function(){try{var v=localStorage.getItem('tc-sonido');if(v&&'caches' in window)caches.open('tc-avisos').then(function(c){c.put('/sonido.txt',new Response(v));});}catch(e){}})();


/* Ir a la sección de satélites (la portada la muestra dentro del resumen en video) */
(function(){
  function irNasa(){var el=document.getElementById('capSat')||document.getElementById('nasaMapas');if(!el)return;var e=el.parentElement;while(e&&e!==document.body){if(e.tagName==='DETAILS')e.open=true;if(e.hidden&&e.id){var bt=document.querySelector('#temabar [data-t="'+e.id+'"],.tema[data-t="'+e.id+'"]');if(bt)bt.click();else e.hidden=false;}e=e.parentElement;}
    setTimeout(function(){var nv=document.getElementById('tc-nav'),off=(nv?nv.offsetHeight:0)+60;window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-off,behavior:'smooth'});},400);}
  window.tcIrNasa=irNasa;if(location.hash==='#nasaMapas'||location.hash==='#capSat')setTimeout(irNasa,2500);document.addEventListener('click',function(ev){var a=ev.target.closest&&ev.target.closest('a[href="/#capSat"],a[href="#capSat"]');if(!a||location.pathname.replace(/index\.html$/,'').replace(/^\/prueba\//,'/')!=='/')return;ev.preventDefault();history.replaceState(null,'','#capSat');irNasa();});
})();

/* Zoom de las imágenes satelitales: tocar abre a pantalla completa, con acercar, alejar y cerrar */
(function(){
  function abrir(src,alt){var o=document.createElement('div');o.id='tc-zoom';o.setAttribute('role','dialog');o.setAttribute('aria-label',alt||'Imagen ampliada');
    o.style.cssText='position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.92);display:flex;flex-direction:column';
    var z=1,bar='<div style="display:flex;gap:8px;padding:10px;justify-content:center;flex-wrap:wrap">'+
      '<button type="button" data-z="1" style="padding:9px 14px;border-radius:10px;border:0;font-weight:800">＋ Acercar</button>'+
      '<button type="button" data-z="-1" style="padding:9px 14px;border-radius:10px;border:0;font-weight:800">－ Alejar</button>'+
      '<button type="button" data-c="1" style="padding:9px 14px;border-radius:10px;border:0;font-weight:800;background:#e53935;color:#fff">✕ Cerrar</button></div>';
    o.innerHTML=bar+'<div id="tc-zoom-s" style="flex:1;overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y pinch-zoom"><img src="'+src+'" alt="" style="display:block;width:100%;max-width:none;margin:auto"></div><p style="color:#ddd;font-size:.8rem;text-align:center;margin:6px">Deslizá para moverte. También podés pellizcar para acercar.</p>';
    document.body.appendChild(o);document.body.style.overflow='hidden';var im=o.querySelector('img'),sc=o.querySelector('#tc-zoom-s');
    function cerrar(){o.remove();document.body.style.overflow='';document.removeEventListener('keydown',tec);}
    function tec(e){if(e.key==='Escape')cerrar();}document.addEventListener('keydown',tec);
    function zoom(d){var cx=sc.scrollLeft+sc.clientWidth/2,cy=sc.scrollTop+sc.clientHeight/2,w=im.offsetWidth;z=Math.max(1,Math.min(5,z+d));im.style.width=(100*z)+'%';var f=im.offsetWidth/w;sc.scrollLeft=cx*f-sc.clientWidth/2;sc.scrollTop=cy*f-sc.clientHeight/2;}
    o.addEventListener('click',function(e){var b=e.target.closest('button');if(b&&b.dataset.c){cerrar();return;}if(b&&b.dataset.z){zoom(+b.dataset.z);return;}if(e.target===im){zoom(z>=3?-(z-1):1);}});}
  document.addEventListener('click',function(e){var im=e.target.closest&&e.target.closest('#nasaMapas img,#satSeg img,#tc-nasa-home img');if(!im)return;e.preventDefault();abrir(im.currentSrc||im.src,im.alt);});
  var st=document.createElement('style');st.textContent='#nasaMapas img,#satSeg img,#tc-nasa-home img{cursor:zoom-in}';document.head.appendChild(st);
})();

/* NOVEDADES DEL TABLERO: un solo recuadro desplegable, arriba, con las funciones nuevas (data/novedades.json).
   Para anunciar algo, agregar un elemento al comienzo de ese archivo. Un aviso urgente va aparte. */
(function(){if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;
 var WV='#tc-rep',HOY=Date.now(),MSJ=HOY<Date.parse('2027-01-05T00:00:00-03:00'),NAV=false;
 var st=document.createElement('style');st.textContent='@keyframes tcNvL{0%,100%{box-shadow:0 0 0 0 rgba(255,193,7,.95)}50%{box-shadow:0 0 0 7px rgba(255,193,7,.12)}}#tc-nove .nv{display:block;white-space:normal;line-height:1.3;margin-top:2px}#tc-nove .nv u{text-decoration:underline;font-weight:800}#tc-nove,#tc-navi{max-width:736px;margin:10px 12px;border-radius:16px;overflow:hidden;font:400 .95rem/1.45 Archivo,system-ui,sans-serif}@media (min-width:760px){#tc-nove,#tc-navi{margin-left:auto;margin-right:auto}}#tc-nove{background:#fff;color:#13262d;border:3px solid #ffc107}#tc-nove:not([open]){animation:tcNvL 1.3s ease-in-out infinite}#tc-nove>summary,#tc-navi>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:12px;padding:13px 14px;color:#fff}#tc-nove summary::-webkit-details-marker,#tc-navi summary::-webkit-details-marker{display:none}#tc-nove>summary{background:linear-gradient(120deg,#4a148c,#0d47a1)}#tc-nove .tt,#tc-navi .tt{flex:1}#tc-nove .tt b{display:block;font-size:1.12rem;line-height:1.2;font-weight:900}#tc-nove .tt small,#tc-navi .tt small{display:block;font-size:.88rem;margin-top:3px}#tc-nove .n{flex:0 0 auto;min-width:40px;height:40px;border-radius:999px;background:#ffc107;color:#1a1a1a;display:grid;place-items:center;font-weight:900;font-size:1.15rem}#tc-nove .fl,#tc-navi .fl{font-size:1.3rem;transition:transform .2s}#tc-nove[open]>summary .fl,#tc-navi[open]>summary .fl,#tc-nove .it[open]>summary .fl{transform:rotate(180deg)}#tc-nove .cu{padding:4px 12px 14px}#tc-nove .it{border-bottom:1px solid #d5dee3}#tc-nove .it>summary{list-style:none;cursor:pointer;display:flex;gap:10px;align-items:center;padding:12px 2px}#tc-nove .it .ic{font-size:1.6rem}#tc-nove .it .tt b{font-size:1rem}#tc-nove .it .tt small{color:#46606a}#tc-nove .it .tt i{font-style:normal;font-weight:800;font-size:.78rem;color:#4a148c}#tc-nove .de{padding:0 2px 14px}#tc-nove .de h4{margin:8px 0 2px;font-size:.95rem;color:#0d47a1}#tc-nove .de p{margin:0}#tc-nove .de ul{margin:0;padding-left:18px}#tc-nove .de li{margin:3px 0}#tc-nove .ac{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}#tc-nove .ac a,#tc-navi .ac a{flex:1 1 140px;text-align:center;text-decoration:none;border-radius:12px;padding:12px 10px;font-weight:800;background:#0d47a1;color:#fff;border:2px solid #0d47a1}#tc-nove .ac a+a{background:#fff;color:#0d47a1}#tc-nove .pie{margin:14px 2px 0;font-size:.92rem}#tc-nove .pie p{margin:0 0 8px}#tc-navi:not([open]){animation:tcNvL 1.3s ease-in-out infinite}#tc-navi{background:#fffaf0;color:#23302a;border:2px solid #c9a227}#tc-navi>summary{background:linear-gradient(120deg,#0b4a2f,#14633f)}#tc-navi>summary svg{flex:0 0 38px}#tc-navi .tt b{display:block;font-size:1.05rem;font-weight:900}#tc-navi .cu{padding:14px 16px 16px}#tc-navi .cu p{margin:0 0 10px}#tc-navi .ac{display:flex;margin:12px 0 10px}#tc-navi .ac a{background:#0b4a2f;border-color:#0b4a2f}#tc-navi .fi{font-weight:800}@keyframes tcLuz{0%,100%{opacity:1}50%{opacity:.3}}#tc-guir{display:block;width:calc(100% + 32px);height:30px;margin:-16px -16px 8px}#tc-guir circle{animation:tcLuz 1.8s ease-in-out infinite}#tc-guir circle:nth-of-type(2n){animation-delay:.9s}@media (prefers-color-scheme:dark){#tc-nove{background:#0f1c21;color:#e8f0f2}#tc-nove .it{border-color:#2b4048}#tc-nove .it .tt small{color:#a9bcc2}#tc-nove .it .tt i{color:#ce93d8}#tc-nove .de h4{color:#90caf9}#tc-nove .ac a+a{background:transparent;color:#90caf9;border-color:#90caf9}#tc-navi{background:#14231c;color:#eaf2ec}}@media (prefers-reduced-motion:reduce){#tc-nove:not([open]),#tc-navi:not([open]),#tc-guir circle{animation:none}}';document.head.appendChild(st);
 function video(v){var c=document.getElementById('capVid');if(!c)return;var b=c.querySelector('.tc-vtabs button[data-v="'+v+'"]');if(b)b.click();
  function ir(s){window.scrollTo({top:c.getBoundingClientRect().top+window.scrollY-100,behavior:s?'smooth':'auto'});}ir(1);setTimeout(ir,1300);setTimeout(ir,2600);}
 function accion(a,el){if(a.indexOf('ir:')===0){var t=document.getElementById(a.slice(3));if(t)t.scrollIntoView({behavior:'smooth',block:'start'});return;}if(a==='satelites')window.tcIrNasa&&window.tcIrNasa();else if(a==='proyeccion')window.tcIrEst&&window.tcIrEst();else if(a.indexOf('video:')===0)video(a.slice(6));else if(a==='sugerencias')window.tcSugerencias&&window.tcSugerencias();else if(a==='sonido')setTimeout(function(){window.tcSonMenu&&window.tcSonMenu(el);},0);}
 function fe(f){return (+f.slice(8,10))+'/'+(+f.slice(5,7));}
 function item(x){return '<details class="it" data-id="'+x.id+'"><summary><span class="ic">'+x.ic+'</span><span class="tt"><i>'+fe(x.fecha)+'</i><b>'+x.titulo+'</b><small>'+x.breve+'</small></span><span class="fl">▾</span></summary><div class="de">'+
   (x.partes||[]).map(function(p){return '<h4>'+p[0]+'</h4>'+(Array.isArray(p[1])?'<ul>'+p[1].map(function(l){return '<li>'+l+'</li>';}).join('')+'</ul>':'<p>'+p[1]+'</p>');}).join('')+
   '<div class="ac">'+(x.acciones||[]).map(function(a){var w=/^https:/.test(a[1]);return '<a href="'+(w?a[1]:'#')+'"'+(w?' target="_blank" rel="noopener"':' data-ac="'+a[1]+'"')+'>'+a[0]+' ›</a>';}).join('')+'</div></div></details>';}
 var C=[];
 function colocar(){var r=null;['tc-nav','temabar','tc-crec'].forEach(function(i){var e=document.getElementById(i);if(e&&e.parentNode===document.body&&(!r||r.compareDocumentPosition(e)&4))r=e;});if(!r)return;
  C.forEach(function(c){if(r.nextElementSibling!==c)r.parentNode.insertBefore(c,r.nextSibling);r=c;});
  var h=document.querySelector('.hero');if(NAV&&h&&!document.getElementById('tc-guir')){var L='';['#ffd54f','#ef5350','#81c784','#ffd54f','#ef5350','#81c784','#ffd54f','#ef5350','#81c784'].forEach(function(k,i){var x=20+i*40,t=(x%120)/120,y=5+4*14*t*(1-t);L+='<circle cx="'+x+'" cy="'+(y+6).toFixed(1)+'" r="4" fill="'+k+'"/>';});
   h.insertAdjacentHTML('afterbegin','<svg id="tc-guir" viewBox="0 0 360 30" preserveAspectRatio="none" aria-hidden="true"><path d="M0 5Q60 33 120 5Q180 33 240 5Q300 33 360 5" fill="none" stroke="#7fae93" stroke-width="2"/>'+L+'</svg>');}}
 function empezar(){var n=0,iv=setInterval(function(){colocar();if(++n>40)clearInterval(iv);},500);colocar();}
 if(MSJ){var m=document.createElement('details');m.id='tc-navi';m.innerHTML='<summary><span style="font-size:2rem;flex:0 0 auto" aria-hidden="true">🤝</span><span class="tt"><b>Tu aporte vale mucho</b><small>Aunque no tengas fotos y de forma anónima. Tocá para leer.</small></span><span class="fl">▾</span></summary><div class="cu"><p><b>Contanos lo que ves en tu barrio:</b> agua en la calle, cuánto llovió, desagües tapados, cortes de luz o de agua, familias evacuadas o cualquier problema.</p><p>No hace falta mandar fotos ni dar tu nombre: podés hacerlo de forma anónima.</p><p>Cada aporte queda registrado y el tablero aprende: se compara con las estaciones, los satélites y los ríos, y mejora la información para todos.</p><p>Los medios y las fuentes oficiales no llegan a informar todo. Entre todos podemos completar lo que falta y ayudarnos colectivamente.</p><div class="ac"><a href="'+WV+'" class="tc-go-rep">Hacer mi aporte ›</a></div><p style="margin:0">Ante una emergencia, llamá a Defensa Civil, 103, o al 911.</p></div>';C.push(m);
  fetch('/data/lluvia.json',{cache:'no-cache'}).then(function(r){return r.json();}).then(function(J){var S={};(J.estaciones||[]).forEach(function(x){if(x.referencia||/Sin estación propia/i.test(x.estacion||''))S[String(x.localidad).replace(/\s*\(.*$/,'')]=1;});var L=Object.keys(S).sort(function(a,b){return a.localeCompare(b,'es');});if(!L.length)return;
   var ac=m.querySelector('.cu .ac');if(!ac)return;var q=document.createElement('p');q.innerHTML='<b>🌧️ Si vivís en una localidad sin estación meteorológica, avisanos cuando llueve.</b> En '+(L.length>1?L.slice(0,-1).join(', ')+' y '+L[L.length-1]:L[0])+' no hay estación propia: hoy solo tenemos la estación más cercana, los radares y los satélites, que llegan con varias horas de demora. Contanos el mismo día a qué hora empezó y cuándo paró, si fue fuerte o débil y si se juntó agua en la calle. Con tu aviso, los vecinos se enteran antes.';ac.parentNode.insertBefore(q,ac);}).catch(function(){});}
 empezar();
 fetch('/data/novedades.json',{cache:'no-cache'}).then(function(r){return r.json();}).then(function(J){var I=J.items||[];if(!I.length)return;var d=document.createElement('details');d.id='tc-nove';
  d.innerHTML='<summary><span class="n" aria-label="'+I.length+' novedades">'+I.length+'</span><span class="tt"><b>Novedades del tablero</b><small class="nv"><b>Lo más nuevo ('+(function(f){var p=String(f||'').split('-');return p.length===3?(+p[2])+'/'+(+p[1]):'';})(I[0].fecha)+'):</b> '+(I[0].ic||'')+' '+I[0].titulo+'. '+(I[0].breve||'')+' <u>Desplegá para ver todo</u></small></span><span class="fl">▾</span></summary><div class="cu">'+I.map(item).join('')+
   '<div class="pie"><p><b>Todo lo demás está en el menú</b>, o bajando por la pantalla, en tiempo real. Acá te vamos a ir anunciando las novedades a medida que las agreguemos.</p><p>Nuestra intención es seguir avanzando, para que este sea un lugar donde encuentres la información que necesites y entre todos podamos pasar este fenómeno.</p></div></div>';
  d.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[data-ac]');if(!a)return;e.preventDefault();accion(a.dataset.ac,a);});
  C.unshift(d);empezar();}).catch(function(){});
})();

/* Portada en dos formatos (25/12/2026): arriba, información fija por elección (río por puerto, clima de hoy,
   lluvia caída por localidad con gráfico, mapa de calor y ranking, compartible como imagen); las animaciones de
   todos los puertos, ciudades y localidades quedan juntas en el recuadro de micro videos. */
(function(){
  function $(i){return document.getElementById(i);}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function nf(v,d){return (+v).toLocaleString('es-AR',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d});}
  function up(x){return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();}
  function zona(){try{return (window.tcZonaElegida&&window.tcZonaElegida())||{};}catch(e){return {};}}
  function irVideo(v){var t=document.querySelector('.tc-vtabs button[data-v="'+v+'"]');if(t)t.click();var cv=$('capVid');if(cv)cv.scrollIntoView({behavior:'smooth',block:'start'});}
  var CSS='#tcRiosTop.tc-fijo>.gauge,#tcRiosTop.tc-fijo>.tc-rios-in{display:none}#tcRiosTop.tc-fijo.tc-vertodo>.gauge,#tcRiosTop.tc-fijo.tc-vertodo>.tc-rios-in{display:block}#tcRiosTop.tc-fijo.tc-vertodo{display:flex;flex-direction:column}#tcRiosTop.tc-fijo.tc-vertodo>#tcSatRio{order:5}#tcRiosTop.tc-fijo.tc-vertodo>.tc-avid{order:6}'+
    '.tc-fx{margin:8px 0;padding:12px 14px;border-radius:14px;background:var(--card);border:1px solid var(--line);color:var(--ink)}.tc-fx-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.tc-fx-h b{font-weight:900;font-size:1.05rem}.tc-fx select{font:inherit;font-weight:900;font-size:1.05rem;padding:6px 10px;border-radius:10px;border:2px solid var(--ink);background:transparent;color:var(--ink);max-width:70%}'+
    '.tc-fx-v{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:8px 0 2px}.tc-fx-v big{font-size:2.4rem;font-weight:900;line-height:1}.tc-fx-p{display:inline-block;padding:3px 10px;border-radius:999px;font-weight:900;font-size:.85rem;color:#fff}.tc-fx-s{font-size:.78rem;color:var(--soft);margin:4px 0}'+
    '.tc-fx-bar{position:relative;height:12px;border-radius:6px;margin-top:22px!important;background:linear-gradient(90deg,#2f9e5b 0 var(--a),#e0b416 var(--a) var(--e),#c0392b var(--e) 100%);margin:12px 0 18px}.tc-fx-bar i{position:absolute;top:-5px;width:18px;height:18px;margin-left:-9px;border-radius:50%;background:#fff;border:3px solid #13262d}.tc-fx-bar span{position:absolute;top:14px;font-size:.66rem;color:var(--soft);transform:translateX(-50%)}'+
    '.tc-fx-b{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.tc-fx-b button{flex:1 1 140px;font:inherit;font-weight:800;font-size:.88rem;padding:9px 10px;border-radius:10px;border:0;cursor:pointer;background:#0c3f52;color:#fff}.tc-fx-b button.w{background:#25d366;color:#0b2530}'+
    '.tc-rk{display:flex;flex-direction:column;gap:3px;margin-top:6px}.tc-rk button{display:grid;grid-template-columns:22px 1fr 64px;align-items:center;gap:6px;font:inherit;font-size:.86rem;color:var(--ink);background:none;border:0;padding:2px 0;cursor:pointer;text-align:left}.tc-rk em{font-style:normal;font-weight:900;text-align:right}.tc-rk u{display:block;height:8px;border-radius:4px;text-decoration:none}'+
    '.tc-ley{display:flex;gap:4px;flex-wrap:wrap;font-size:.68rem;color:var(--soft);margin:4px 0}.tc-ley span{display:inline-flex;align-items:center;gap:3px}.tc-ley i{width:12px;height:12px;border-radius:3px;display:inline-block}.tc-fx h3{font-size:.95rem;margin:12px 0 2px}';
  var st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
  var PR=null,LL=null,PV=null,MP=null;
  function J(u){return fetch(u+'?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});}
  /* ---------- Río: dato puntual del puerto elegido ---------- */
  var CP={'Corrientes Capital':'Corrientes','Goya':'Goya','Esquina':'Esquina','Bella Vista':'Bella Vista','Ituzaingó':'Ituzaingó','Santo Tomé':'Santo Tomé','Gobernador Virasoro':'Santo Tomé','Paso de los Libres':'Paso de los Libres','Monte Caseros':'Monte Caseros','Saladas':'Bella Vista','Mercedes':'Paso de los Libres','Curuzú Cuatiá':'Paso de los Libres','Capital':'Corrientes','Empedrado':'Empedrado','Itatí':'Itatí','San Cosme':'Paso de la Patria','General Alvear':'Alvear','San Martín':'La Cruz'};
  function puertos(){var A=[];(PR.puertos||[]).forEach(function(p){A.push(['Paraná',p]);});(PR.puertos_uruguay||[]).forEach(function(p){A.push(['Uruguay',p]);});return A.filter(function(x){return x[1].altura!=null;});}
  function rio(){var rt=$('tcRiosTop');if(!rt||!PR)return;rt.classList.add('tc-fijo');var h=rt.querySelector('.tc-bt');if(h&&!h.dataset.fx){h.dataset.fx=1;h.textContent='🌊 Altura del río';}
    var c=$('tcRioFijo');if(!c){c=document.createElement('div');c.id='tcRioFijo';c.className='tc-fx';var ref=h?h.nextSibling:rt.firstChild;rt.insertBefore(c,ref);}
    else if(h&&c.previousElementSibling!==h)rt.insertBefore(c,h.nextSibling);
    if(c.dataset.ok&&c.dataset.ok===String(PR.actualizado))return;c.dataset.ok=String(PR.actualizado);
    var A=puertos(),sel=window.tcRioSel||'Corrientes';A.sort(function(m,n){return (n[1].puerto==='Corrientes')-(m[1].puerto==='Corrientes');});
    if(!A.some(function(x){return x[1].puerto===sel;}))sel='Corrientes';
    var x=A.filter(function(q){return q[1].puerto===sel;})[0]||A[0];if(!x)return;var p=x[1];
    var ev=p.evacuacion!=null?p.evacuacion:p.evac,al=p.alerta,est=ev!=null&&p.altura>=ev?['EVACUACIÓN','#c0392b']:al!=null&&p.altura>=al?['ALERTA','#ef7d12']:['NORMAL','#2f9e5b'];
    var v=p.variacion,vt=v==null?'':Math.abs(v)<0.015?'= estable':(v>0?'▲ subió ':'▼ bajó ')+Math.abs(Math.round(v*100))+' cm';
    var mx=Math.max((ev||p.altura)*1.25,p.altura+0.5),pc=function(y){return Math.max(0,Math.min(100,y/mx*100));};
    var falta=ev!=null&&p.altura<ev?'Faltan '+Math.round((ev-p.altura)*100)+' cm para la cota de evacuación ('+nf(ev)+' m).':ev!=null?'Supera la cota de evacuación ('+nf(ev)+' m) por '+Math.round((p.altura-ev)*100)+' cm.':'';
    if(al!=null&&p.altura<al)falta='Faltan '+Math.round((al-p.altura)*100)+' cm para la cota de alerta ('+nf(al)+' m).';
    c.innerHTML='<div class="tc-fx-h"><b>Puerto</b><select aria-label="Elegí el puerto">'+A.map(function(q){return '<option value="'+esc(q[1].puerto)+'"'+(q[1].puerto===p.puerto?' selected':'')+'>'+esc(q[1].puerto)+' (río '+q[0]+')</option>';}).join('')+'</select></div>'+
      '<div class="tc-fx-v"><big>'+nf(p.altura)+' m</big><span class="tc-fx-p" style="background:'+est[1]+'">'+est[0]+'</span><b style="color:'+(v>0.015?'#c0392b':v<-0.015?'#2f9e5b':'var(--soft)')+'">'+vt+'</b></div>'+
      '<div class="tc-fx-bar" style="--a:'+pc(al||0)+'%;--e:'+pc(ev||mx)+'%"><i style="left:'+pc(p.altura)+'%"></i>'+(al!=null?'<span style="left:'+pc(al)+'%;top:-18px">alerta '+nf(al,1)+'</span>':'')+(ev!=null?'<span style="left:'+pc(ev)+'%">evac. '+nf(ev,1)+'</span>':'')+'</div>'+
      '<div style="font-size:.92rem;font-weight:700">'+falta+'</div><p class="tc-fx-s">Lectura oficial: '+esc(p.registro||'')+'. Fuente: Prefectura Naval Argentina.</p>'+
      '<div class="tc-fx-b"><button type="button" data-a="todo">'+(rt.classList.contains('tc-vertodo')?'Ocultar':'Ver')+' todos los puertos y gráficos</button></div>'+
      (rt.classList.contains('tc-vertodo')?'<div id="tcRioTabla" style="margin-top:10px;overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:.92rem"><tr style="text-align:left;border-bottom:2px solid #ccc"><th>Puerto</th><th>Altura</th><th>Cambio</th><th>Estado</th></tr>'+
        A.map(function(q){var y=q[1],e2=y.evacuacion!=null?y.evacuacion:y.evac,a2=y.alerta,st=e2!=null&&y.altura>=e2?['Evacuación','#c0392b']:a2!=null&&y.altura>=a2?['Alerta','#ef7d12']:['Normal','#2f9e5b'],w=y.variacion;
          return '<tr style="border-bottom:1px solid #e3e3e3"><td style="padding:5px 4px"><b>'+esc(y.puerto)+'</b><br><small>río '+esc(q[0])+'</small></td><td style="font-weight:900;font-size:1.05rem;white-space:nowrap">'+(y.altura!=null?nf(y.altura)+' m':'s/d')+'</td><td style="white-space:nowrap">'+(w==null?'':Math.abs(w)<0.015?'=':(w>0?'▲ ':'▼ ')+Math.abs(Math.round(w*100))+' cm')+'</td><td><span style="background:'+st[1]+';color:#fff;border-radius:6px;padding:1px 6px;font-size:.8rem;font-weight:800">'+st[0]+'</span></td></tr>';}).join('')+
        '</table><p class="tc-fx-s">Prefectura Naval Argentina. Abajo, cada puerto con su gráfico.</p></div>':'');
    c.querySelector('select').onchange=function(){window.tcRioSel=this.value;c.dataset.ok='';rio();};
    c.querySelector('[data-a="todo"]').onclick=function(){var ab=rt.classList.toggle('tc-vertodo');c.dataset.ok='';rio();if(ab)setTimeout(function(){var g=$('tcRioTabla')||rt.querySelector('.gauge');if(g)g.scrollIntoView({behavior:'smooth',block:'start'});},150);};}
  /* ---------- Lluvia caída por localidad ---------- */
  function col(mm){return mm==null?'#c9d1d4':mm<1?'#eef5f8':mm<5?'#a8d4ef':mm<20?'#5aa9e6':mm<50?'#2b6cc4':mm<100?'#6a3fb5':'#a3218f';}
  var ESC=[['0',0],['1',1],['5',5],['20',20],['50',50],['100+',100]];
  function locs(){var M={};(LL.estaciones||[]).forEach(function(s){if(s.total==null||s.sospechosa)return;var n=String(s.localidad).replace(/\s*\(.*$/,'');if(!M[n]||s.total>M[n].total)M[n]={n:n,total:+s.total,ultimo:s.ultimo,est:s.estacion};});
    return Object.keys(M).map(function(k){return M[k];}).sort(function(a,b){return b.total-a.total||a.n.localeCompare(b.n);});}
  function depDe(n){if(n==='Corrientes Capital')return 'Capital';var l=((PV&&PV.localidades)||[]).filter(function(x){return x.n===n;})[0];return l?l.dep:n;}
  function mapa(Ls){if(!MP||!MP.deps)return '';var D={};Ls.forEach(function(l){var d=up(depDe(l.n));if(MP.deps[d]&&(D[d]==null||l.total>D[d]))D[d]=l.total;});
    return '<svg viewBox="0 0 '+MP.w+' '+MP.h+'" style="width:100%;max-width:420px;display:block;margin:4px auto" role="img" aria-label="Mapa de calor de la lluvia caída por departamento">'+Object.keys(MP.deps).map(function(d){return '<path d="'+MP.deps[d]+'" fill="'+col(D[d])+'" stroke="#fff" stroke-width="1.2"><title>'+d+(D[d]!=null?': '+nf(D[d],1)+' mm':': sin dato')+'</title></path>';}).join('')+'</svg>'+
      '<div class="tc-ley">'+ESC.map(function(e){return '<span><i style="background:'+col(e[1]+0.01)+'"></i>'+e[0]+' mm</span>';}).join('')+'<span><i style="background:#c9d1d4"></i>sin estación</span></div>';}
  function llu(){var top=$('inicioTop');if(!top||!LL)return;var c=$('tcLluFija');if(!c){c=document.createElement('section');c.id='tcLluFija';c.className='tc-fx';var h=$('tc-hoy');if(h&&h.parentNode===top)top.insertBefore(c,h.nextSibling);else top.appendChild(c);}
    if(c.dataset.ok&&c.dataset.ok===String(LL.actualizado))return;c.dataset.ok=String(LL.actualizado);
    var Ls=locs();if(!Ls.length){c.innerHTML='<div class="tc-fx-h"><b>🌧️ Lluvia caída</b></div><p class="tc-fx-s">Los datos de lluvia se están actualizando.</p>';return;}
    var sel=null;try{sel=localStorage.getItem('tc_llufija');}catch(e){}var z=zona();if(!Ls.some(function(l){return l.n===sel;}))sel=Ls.some(function(l){return l.n===z.loc;})?z.loc:'Corrientes Capital';
    var L0=Ls.filter(function(l){return l.n===sel;})[0]||Ls[0],mx=Math.max(1,Ls[0].total),rk=Ls.slice(0,10);if(rk.indexOf(L0)<0)rk.push(L0);
    c.innerHTML='<div class="tc-fx-h"><b>🌧️ Lluvia caída en</b><select aria-label="Elegí la localidad">'+Ls.slice().sort(function(a,b){return a.n.localeCompare(b.n);}).map(function(l){return '<option'+(l.n===L0.n?' selected':'')+'>'+esc(l.n)+'</option>';}).join('')+'</select></div>'+
      '<div class="tc-fx-v"><big>'+nf(L0.total,1)+' mm</big><span>en las últimas 24 horas</span></div><p class="tc-fx-s">'+esc(L0.ultimo||'')+'. Estación '+esc(L0.est||'')+'. Fuente oficial: SNIH, actualizado '+esc(LL.actualizado||'')+'.</p>'+
      '<div id="tcLluG"></div>'+
      '<h3>Mapa de calor: lluvia de las últimas 24 h por departamento</h3>'+mapa(Ls)+(function(){var E=(LL.estaciones||[]).filter(function(x){return x.total!=null&&!x.sospechosa;}).sort(function(a,b){return (b.total-a.total)||String(a.localidad).localeCompare(String(b.localidad),'es');});if(!E.length)return '';
        return '<details class="tc-lest" style="margin:10px 0"><summary style="cursor:pointer;font-weight:800;padding:8px 0">📋 Ver todas las localidades, con su estación y los milímetros ('+E.length+')</summary><table style="width:100%;border-collapse:collapse;font-size:.88rem"><tr><th style="text-align:left;padding:4px">Localidad</th><th style="text-align:left;padding:4px">Estación que la mide</th><th style="text-align:right;padding:4px">24 h</th></tr>'+
        E.map(function(x){var r=x.referencia,u=String(x.ultimo||''),fu=r?'≈ referencia: '+esc(r.estacion)+', a '+r.km+' km':/sat[eé]lite|NASA/i.test(u)?'≈ estimación satelital, no oficial':esc(x.estacion||'');
          return '<tr style="border-top:1px solid rgba(127,127,127,.25)"><td style="padding:4px">'+esc(String(x.localidad).replace(/\s*\(.*$/,''))+'</td><td style="padding:4px;opacity:.85">'+fu+'</td><td style="padding:4px;text-align:right;font-weight:800;white-space:nowrap">'+nf(+x.total,1)+' mm</td></tr>';}).join('')+
        '</table><p class="tc-fx-s" style="margin-top:6px">Medición oficial del SNIH, hora por hora, hasta '+esc(LL.actualizado||'')+'. Con ≈, la localidad no tiene estación propia: es un valor aproximado. <b>¿Vivís en una de ellas? Cuando llueva, avisanos ese mismo día:</b> <a href="#tc-rep" class="tc-go-rep" style="font-weight:800">contar cómo llueve en mi localidad ›</a></p></details>';})()+
      '<h3>Ranking de localidades (24 h)</h3><div class="tc-rk">'+rk.map(function(l,i){return '<button type="button" data-n="'+esc(l.n)+'"'+(l===L0?' style="font-weight:900"':'')+'><span>'+(Ls.indexOf(l)+1)+'</span><span>'+esc(l.n)+'<u style="width:'+Math.max(2,l.total/mx*100)+'%;background:'+col(l.total)+'"></u></span><em>'+nf(l.total,1)+' mm</em></button>';}).join('')+'</div>'+
      '<div class="tc-fx-b"><button type="button" class="w" data-a="img">📷 Compartir imagen</button><button type="button" data-a="vid">🎬 Ver la lluvia en video</button></div>';
    var g=$('tcLluG');if(window.tcLluviaComp)tcLluviaComp(g,{n:L0.n,dep:depDe(L0.n),ref:L0.n});
    var pon=function(n){try{localStorage.setItem('tc_llufija',n);}catch(e){}c.dataset.ok='';llu();};
    c.querySelector('select').onchange=function(){pon(this.value);};
    [].forEach.call(c.querySelectorAll('.tc-rk button'),function(b){b.onclick=function(){pon(b.dataset.n);};});
    c.querySelector('[data-a="vid"]').onclick=function(){irVideo('lluvia');};
    c.querySelector('[data-a="img"]').onclick=function(){imagen(L0,Ls,this);};}
  function svgImg(svg){var cs=getComputedStyle(document.body),t=svg.outerHTML.replace(/var\((--[a-z0-9-]+)\)/gi,function(m,v){return (cs.getPropertyValue(v)||'').trim()||'#333';});
    if(t.indexOf('xmlns=')<0)t=t.replace('<svg','<svg xmlns="http://www.w3.org/2000/svg"');var vb=(svg.getAttribute('viewBox')||'0 0 600 300').split(/\s+/);
    try{var dd=new DOMParser().parseFromString(t,'image/svg+xml'),r0=dd.documentElement;r0.setAttribute('width',vb[2]);r0.setAttribute('height',vb[3]);r0.removeAttribute('style');var bg=dd.createElementNS('http://www.w3.org/2000/svg','rect');bg.setAttribute('width','100%');bg.setAttribute('height','100%');bg.setAttribute('fill','#fff');r0.insertBefore(bg,r0.firstChild);t=new XMLSerializer().serializeToString(dd);}catch(e){}
    return new Promise(function(ok){var im=new Image();im.onload=function(){ok([im,+vb[2],+vb[3]]);};im.onerror=function(){ok(null);};im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(t);});}
  function imagen(L0,Ls,btn){var W=1080,H=1350,cv=document.createElement('canvas');cv.width=W;cv.height=H;var g=cv.getContext('2d'),txt=btn.textContent;btn.textContent='Armando la imagen…';
    var gs=null,ga=0;[].forEach.call(($('tcLluG')||document.createElement('i')).querySelectorAll('svg'),function(s){var v=(s.getAttribute('viewBox')||'').split(/\s+/),a=(+v[2]||0)*(+v[3]||0);if(a>ga){ga=a;gs=s;}});
    var ax=null,sc=gs&&gs.parentNode,sx=0,sw=0;[].forEach.call(($('tcLluG')||document.createElement('i')).querySelectorAll('svg'),function(s){if(s!==gs&&!ax){var v=(s.getAttribute('viewBox')||'').split(/\s+/);if(+v[3]>100&&+v[2]<80)ax=s;}});
    while(sc&&sc!==document.body&&sc.scrollWidth<=sc.clientWidth+2)sc=sc.parentNode;
    if(gs){var vbw=+(gs.getAttribute('viewBox')||'0 0 1 1').split(/\s+/)[2],k=vbw/(gs.getBoundingClientRect().width||vbw);if(sc&&sc!==document.body){sx=sc.scrollLeft*k;sw=sc.clientWidth*k;}else{sx=0;sw=vbw;}}
    if(gs){var tA=[].filter.call(gs.querySelectorAll('text'),function(x){return /AHORA/.test(x.textContent);})[0];if(tA){var vw=+(gs.getAttribute('viewBox')).split(/\s+/)[2];sw=Math.min(vw,600);sx=Math.max(0,Math.min(vw-sw,+tA.getAttribute('x')-sw*0.62));}}
    Promise.all([gs?svgImg(gs):null,ax?svgImg(ax):null]).then(function(RR){var r=RR[0],ra=RR[1];
      g.fillStyle='#ffffff';g.fillRect(0,0,W,H);g.fillStyle='#0b2530';g.fillRect(0,0,W,190);
      g.fillStyle='#ffd27a';g.font='900 34px Arial';g.fillText('LLUVIA CAÍDA, ÚLTIMAS 24 HORAS',50,70);
      g.fillStyle='#fff';g.font='900 64px Arial';g.fillText(L0.n.toUpperCase(),50,150);
      g.fillStyle='#13262d';g.font='900 110px Arial';g.fillText(nf(L0.total,1)+' mm',50,320);
      g.font='28px Arial';g.fillStyle='#4a5d63';g.fillText((L0.ultimo||'')+' · Estación '+(L0.est||''),50,370);
      var y=410;if(r){var hh=460,aw=ra?Math.round(ra[1]*hh/ra[2]):0;if(ra)g.drawImage(ra[0],40,y,aw,hh);var cw=W-80-aw;g.drawImage(r[0],sx,0,Math.min(sw,r[1]-sx),r[2],40+aw,y,cw,hh);
        g.fillStyle='#2c6e8f';g.fillRect(50,y+hh+18,22,22);g.fillStyle='#13262d';g.font='24px Arial';g.fillText('Lluvia caída (oficial)',82,y+hh+38);g.fillStyle='#7b4fc9';g.fillRect(420,y+hh+18,22,22);g.fillStyle='#13262d';g.fillText('Lluvia esperada (pronóstico)',452,y+hh+38);y+=hh+70;}
      g.fillStyle='#13262d';g.font='900 34px Arial';g.fillText('RANKING DE LOCALIDADES',50,y+30);y+=50;
      var rk=Ls.slice(0,Math.max(3,Math.min(8,Math.floor((H-120-y)/46)))),mx=Math.max(1,Ls[0].total);
      rk.forEach(function(l,i){var yy=y+i*46;g.fillStyle=l.n===L0.n?'#13262d':'#2c3e45';g.font=(l.n===L0.n?'900 ':'700 ')+'28px Arial';g.fillText((i+1)+'. '+l.n,50,yy+28);
        g.fillStyle=col(l.total);g.fillRect(470,yy+8,Math.max(6,l.total/mx*400),24);g.fillStyle='#13262d';g.font='900 28px Arial';g.textAlign='right';g.fillText(nf(l.total,1)+' mm',W-50,yy+30);g.textAlign='left';});
      g.fillStyle='#0b2530';g.fillRect(0,H-110,W,110);g.fillStyle='#fff';g.font='900 30px Arial';g.fillText('TABLERO CIUDADANO DE CORRIENTES',50,H-62);
      g.font='24px Arial';g.fillStyle='#bfe3ee';g.fillText('tablerocorrientes.github.io · Datos oficiales SNIH, '+(LL.actualizado||''),50,H-26);
      cv.toBlob(function(b){btn.textContent=txt;if(!b)return;var nom='lluvia_'+up(L0.n).replace(/[^A-Z0-9]+/g,'_').toLowerCase()+'.png',f=null;try{f=new File([b],nom,{type:'image/png'});}catch(e){}
        var t='Lluvia caída en '+L0.n+' en las últimas 24 horas: '+nf(L0.total,1)+' mm (datos oficiales SNIH). Seguilo en el Tablero Ciudadano de Corrientes: https://tablerocorrientes.github.io';
        if(f&&navigator.canShare&&navigator.canShare({files:[f]}))navigator.share({files:[f],text:t}).catch(function(){});
        else{var u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=nom;document.body.appendChild(a);a.click();setTimeout(function(){a.remove();URL.revokeObjectURL(u);},3000);}},'image/png');});}
  function todo(){rio();llu();}
  function cargar(){Promise.all([J('/data/puertos.json'),J('/data/lluvia.json'),J('/data/prov.json'),MP?Promise.resolve(MP):J('/data/deptos_mapa.json')]).then(function(z){PR=z[0];LL=z[1];PV=z[2];MP=z[3];todo();});}
  var IN=0;function ini(){if(!$('inicioTop')){if(++IN<40)setTimeout(ini,500);return;}cargar();var k=0,t=setInterval(function(){todo();if(++k>20)clearInterval(t);},1000);setInterval(cargar,5*6e4);document.addEventListener('tc-zona',function(){var a=$('tcRioFijo'),b=$('tcLluFija');if(a)a.dataset.ok='';if(b)b.dataset.ok='';todo();});}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Portada (25/12/2026, tarde): fuentes en un desplegable de una línea; menú por temas arriba, que dispara para cada
   tema su formato fijo y su micro video; al bajar, primero todo lo fijo y después las animaciones. */
(function(){
  function $(i){return document.getElementById(i);}
  var st=document.createElement('style');st.textContent='#tcFuen{margin:8px 0 2px;border-radius:12px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18)}#tcFuen>summary{list-style:none;cursor:pointer;padding:7px 10px;font-size:.8rem;font-weight:700;color:#d9eef5}#tcFuen>summary::-webkit-details-marker{display:none}#tcFuen>summary b{color:#9be7b0}#tcFuen[open]>summary{border-bottom:1px solid rgba(255,255,255,.15)}#tcFuen>#upd{padding:4px 8px 8px;margin:0!important}'+
    '#tcMenu{margin:10px 0;padding:10px;border-radius:16px;background:var(--card);border:2px solid #12a594}#tcMenu h2{font-size:1.02rem;margin:0 0 8px;font-weight:900}#tcMenu .g{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}#tcMenu .g button{font:inherit;font-size:.78rem;font-weight:800;line-height:1.15;padding:8px 2px;border-radius:12px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 4%,transparent);color:var(--ink);cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:3px}#tcMenu .g button i{font-style:normal;font-size:1.35rem}#tcMenu .g button[aria-pressed=true]{background:#12a594;color:#fff;border-color:#12a594}'+
    '#temas .tc-sel{outline:3px solid #12a594!important}#tcMenu .o{display:none;gap:6px;margin-top:8px;flex-wrap:wrap}#tcMenu .o.on{display:flex}#tcMenu .o button{flex:1 1 120px;font:inherit;font-weight:900;font-size:.9rem;padding:11px 8px;border-radius:12px;border:0;cursor:pointer;color:#fff;background:#0c3f52}#tcMenu .o button.v{background:#f0a020;color:#0b2530}#tcMenu .o button.t{background:transparent;color:var(--ink);border:1px solid var(--line);flex-basis:100%;font-size:.82rem;padding:8px}#tcMenu .o p{flex-basis:100%;margin:0;font-size:.82rem;font-weight:800}';
  document.head.appendChild(st);
  function irA(el){if(!el)return false;el.scrollIntoView({behavior:'smooth',block:'start'});if(el.id&&window.tcIrFijo)tcIrFijo(el.id);el.animate&&el.animate([{boxShadow:'0 0 0 0 rgba(18,165,148,.9)'},{boxShadow:'0 0 0 10px rgba(18,165,148,0)'}],{duration:1200,iterations:2});return true;}
  function vid(v){var t=document.querySelector('.tc-vtabs button[data-v="'+v+'"]');if(t)t.click();irA($('capVid'));}
  function tema(t){var b=document.querySelector('#temabar button[data-t="'+t+'"]');if(b)b.click();}
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-t="alertasDet"],a[href$="#alertasDet"]');if(b)document.body.classList.add('tc-aldet');},true);
  var T=[['alertas','⚠️','Alertas',function(){return irA($('tcAleRes'));},null],
    ['rios','🌊','Ríos',function(){irA($('tcRiosTop'));},'capRio'],
    ['clima','🌤️','Clima',function(){irA($('tc-hoy'));},'blkPrn'],
    ['lluvia','🌧️','Lluvia caída',function(){irA($('tcLluFija'));},'blkMed'],
    ['proyeccion','📈','Proyección de ríos',function(){if(window.tcIrEst)tcIrEst();else tema('capRio');},null],
    ['satelites','🛰️','Satélites',function(){irA($('satTop'));},'__nasa'],
    ['evacuados','🏠','Evacuados',function(){tema('capEva');},null],
    ['todo','📋','Todos los temas',null,null]];
  function menu(){return;var top=$('inicioTop');if(!top)return;var m=$('tcMenu');
    if(!m){m=document.createElement('section');m.id='tcMenu';m.innerHTML='<h2>¿Qué querés ver?</h2><div class="g">'+T.map(function(x){return '<button type="button" data-k="'+x[0]+'" aria-pressed="false"><i>'+x[1]+'</i>'+x[2]+'</button>';}).join('')+'</div><div class="o"></div>';
      var o=m.querySelector('.o');
      [].forEach.call(m.querySelectorAll('.g button'),function(b){b.onclick=function(){var x=T.filter(function(q){return q[0]===b.dataset.k;})[0];
        if(x[0]==='todo'){var tq=$('temas');if(tq)irA(tq);else tema('todo');return;}
        var on=b.getAttribute('aria-pressed')==='true';[].forEach.call(m.querySelectorAll('.g button'),function(z){z.setAttribute('aria-pressed','false');});
        if(on){o.className='o';return;}b.setAttribute('aria-pressed','true');
        o.innerHTML='<p>'+x[1]+' '+x[2]+': ¿cómo lo querés ver?</p><button type="button" class="f">👀 Cómo está ahora</button><button type="button" class="v">🎬 Miralo en video</button>'+(x[4]?'<button type="button" class="t">Toda la información de '+x[2].toLowerCase()+' ›</button>':'');o.className='o on';
        o.querySelector('.f').onclick=x[3];o.querySelector('.v').onclick=function(){vid(x[0]);};var tb=o.querySelector('.t');if(tb)tb.onclick=function(){if(x[4]==='__nasa'){if(window.tcIrNasa)tcIrNasa();}else tema(x[4]);};};});}
    var ag=top.querySelector(':scope > .ag');var ref=ag||top.firstElementChild;if(m.parentNode!==top||m.nextElementSibling!==ref)top.insertBefore(m,ref);}
  function fuentes(){var u=$('upd');if(!u)return;var d=$('tcFuen');if(!d){d=document.createElement('details');d.id='tcFuen';d.innerHTML='<summary></summary>';u.parentNode.insertBefore(d,u);d.appendChild(u);}
    var tx=u.textContent||'',t0=(u.firstElementChild&&u.firstElementChild.textContent)||tx,al=/MODO ALERTA/i.test(tx),hs=(t0.match(/\d{1,2}:\d{2}\s*h/g)||[]).sort(function(a,b){var f=function(x){var p=x.split(':');return +p[0]*60+parseInt(p[1],10);};return f(b)-f(a);});
    var s=d.querySelector('summary'),nv='✅ <b>Fuentes oficiales</b>, consultadas en forma constante'+(al?', cada 10 minutos (modo alerta)':'')+(hs[0]?'. Última: '+hs[0].replace(/\s*h/,' h'):'')+' ▾';if(s.innerHTML!==nv)s.innerHTML=nv;}
  function abajo(){var top=$('inicioTop'),cv=$('capVid');if(!top||!cv||cv.parentNode!==top)return;var ref=cv;['tc-nove','tc-navi','tc-inst','tc-sug-top'].forEach(function(i){var e=$(i);if(e&&ref.nextElementSibling!==e)top.insertBefore(e,ref.nextSibling);if(e)ref=e;});}
  var MAP={alertasDet:'alertas',capRio:'rios',blkMed:'lluvia',blkPrn:'clima',capEva:'evacuados',capSat:'satelites'};
  function completo(){var tq=$('temas');if(!tq||tq.dataset.fx)return;tq.dataset.fx=1;var o=document.createElement('div');o.id='tcMenuO';o.className='o';
    var m=document.createElement('div');m.id='tcMenu';m.style.cssText='margin:0;padding:0;border:0;background:none';m.appendChild(o);tq.appendChild(m);
    tq.addEventListener('click',function(e){var b=e.target.closest('button[data-t]');if(!b||window.__tcPasa)return;var k=MAP[b.dataset.t];if(!k)return;
      var x=T.filter(function(q){return q[0]===k;})[0];if(!x)return;e.preventDefault();e.stopImmediatePropagation();
      var abierta=o.classList.contains('on')&&o.dataset.k===k;[].forEach.call(tq.querySelectorAll('button[data-t]'),function(z){z.classList.remove('tc-sel');});
      if(abierta){o.className='o';return;}b.classList.add('tc-sel');o.dataset.k=k;
      o.innerHTML='<p>'+x[1]+' '+x[2]+': ¿cómo lo querés ver?</p><button type="button" class="f">👀 Cómo está ahora</button><button type="button" class="v">🎬 Miralo en video</button><button type="button" class="t">Toda la información de '+x[2].toLowerCase()+' ›</button>';o.className='o on';
      o.querySelector('.f').onclick=x[3];o.querySelector('.v').onclick=function(){vid(k);};
      o.querySelector('.t').onclick=function(){window.__tcPasa=1;try{b.click();}finally{window.__tcPasa=0;}};
      b.parentNode.insertBefore(m,b.nextSibling);m.style.gridColumn='1 / -1';o.scrollIntoView({behavior:'smooth',block:'nearest'});},true);}
  function todo(){fuentes();completo();var v=$('tcMenu');if(v&&!v.closest('#temas'))v.remove();}
  var k=0,t=setInterval(function(){todo();if(++k>30){clearInterval(t);setInterval(todo,15000);}},700);
})();

/* Alertas resumidas (25/12/2026): mapa de Corrientes coloreado según las alertas del SMN (todas o una por una), con
   horario, vigencia y cuenta regresiva de cada alerta; el detalle se despliega. El recuadro largo de la zona queda
   detrás de un botón. */
(function(){
  function $(i){return document.getElementById(i);}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function up(x){return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();}
  var CL={rojo:'#c0392b',naranja:'#ef7d12',amarillo:'#e8c21a'},OR={rojo:3,naranja:2,amarillo:1},NM={rojo:'Roja',naranja:'Naranja',amarillo:'Amarilla'},DS=['dom','lun','mar','mié','jue','vie','sáb'];
  var st=document.createElement('style');st.textContent='#tcAleRes{margin:10px 0;padding:12px;border-radius:16px;background:var(--card);border:2px solid #ef7d12;color:var(--ink)}#tcAleRes.ok{border-color:#2f9e5b}#tcAleRes h2{margin:0 0 6px;font-size:1.08rem;font-weight:900}'+
    '#tcAleRes .ch{display:flex;gap:5px;overflow-x:auto;padding-bottom:4px}#tcAleRes .ch button{flex:none;font:inherit;font-size:.78rem;font-weight:800;padding:6px 10px;border-radius:999px;border:2px solid var(--line);background:transparent;color:var(--ink);cursor:pointer}#tcAleRes .ch button.on{border-color:var(--ink);background:var(--ink);color:var(--card)}#tcAleRes .ch i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:-1px}'+
    '#tcAleRes .mp{position:relative}#tcAleRes svg{width:100%;max-width:440px;display:block;margin:6px auto}#tcAleRes .ly{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;font-size:.7rem;color:var(--soft)}#tcAleRes .ly i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:3px;vertical-align:-1px}'+
    '#tcAleRes details{margin-top:6px;border-radius:12px;border:1px solid var(--line);border-left:6px solid var(--c);background:color-mix(in srgb,var(--c) 8%,transparent)}#tcAleRes summary{list-style:none;cursor:pointer;padding:8px 10px}#tcAleRes summary::-webkit-details-marker{display:none}#tcAleRes summary b{font-weight:900}#tcAleRes .cd{display:block;font-weight:900;font-size:.95rem;margin-top:2px}#tcAleRes .sm{display:block;font-size:.78rem;color:var(--soft)}#tcAleRes .dt{padding:0 10px 10px;font-size:.86rem;line-height:1.4}'+
    '#tcAleRes .bt{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}#tcAleRes .bt button{flex:1 1 140px;font:inherit;font-weight:800;font-size:.86rem;padding:9px;border-radius:10px;border:0;cursor:pointer;background:#0c3f52;color:#fff}#tcAleRes .bt button.v{background:#f0a020;color:#0b2530}'+
    'body:not(.tc-aldet) #inicioTop>.ag,body:not(.tc-aldet) #alertasDet{display:none!important}';
  document.head.appendChild(st);
  var P=null,MP=null,SEL=-1;
  function vig(){var now=Date.now();return ((P&&P.smn)||[]).filter(function(a){return a.incluye_corrientes!==false&&(!a.hasta_iso||Date.parse(a.hasta_iso)>now);}).sort(function(a,b){return Date.parse(a.desde_iso||0)-Date.parse(b.desde_iso||0)||OR[b.nivel]-OR[a.nivel];});}
  function deps(a){var z=String(a.zonas||'');if(/toda la provincia/i.test(z))return Object.keys(MP.deps);return z.split(/\s+-\s+|,\s*/).map(up).filter(function(d){return MP.deps[d];});}
  function hora(iso){var d=new Date(iso),h=d.getHours(),m=d.getMinutes();return h+(m&&m<59?':'+String(m).padStart(2,'0'):'')+' h';}
  function dia(iso){var d=new Date(iso),n=new Date(),k=Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate())-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);return k===0?'hoy':k===1?'mañana '+DS[d.getDay()]+' '+d.getDate():DS[d.getDay()]+' '+d.getDate();}
  function rango(a){var d=a.desde_iso,h=a.hasta_iso;if(!d||!h)return esc(a.desde||'')+' a '+esc(a.hasta||'');var hh=new Date(Date.parse(h)+1000).toISOString();return dia(d)+' de '+hora(d)+' a '+(dia(d)===dia(hh)?'':dia(hh)+' ')+hora(hh);}
  function dur(ms){var m=Math.max(0,Math.round(ms/6e4)),h=Math.floor(m/60);return h>=24?Math.floor(h/24)+' d '+(h%24)+' h':h?h+' h '+(m%60)+' min':(m%60)+' min';}
  function cuenta(a){var n=Date.now(),d=Date.parse(a.desde_iso||0),h=Date.parse(a.hasta_iso||0);return n<d?'⏳ Comienza en '+dur(d-n):'🔴 En curso, termina en '+dur(h-n);}
  function mapa(A){var z=(window.tcZonaElegida&&window.tcZonaElegida())||{},zd=up(z.dep==='Capital'?'CAPITAL':z.dep),C={};
    (SEL>=0?[A[SEL]]:A).forEach(function(a){if(!a)return;deps(a).forEach(function(d){if(!C[d]||OR[a.nivel]>OR[C[d]])C[d]=a.nivel;});});
    return '<svg viewBox="0 0 '+MP.w+' '+MP.h+'" role="img" aria-label="Mapa de alertas de Corrientes">'+Object.keys(MP.deps).map(function(d){return '<path d="'+MP.deps[d]+'" fill="'+(C[d]?CL[C[d]]:'#dfe9e4')+'" stroke="'+(d===zd?'#13262d':'#fff')+'" stroke-width="'+(d===zd?3:1.2)+'"><title>'+d+(C[d]?': alerta '+NM[C[d]].toLowerCase():': sin alerta')+'</title></path>';}).join('')+'</svg>'+
      '<div class="ly"><span><i style="background:#e8c21a"></i>Amarilla</span><span><i style="background:#ef7d12"></i>Naranja</span><span><i style="background:#c0392b"></i>Roja</span><span><i style="background:#dfe9e4"></i>Sin alerta</span>'+(zd&&MP.deps[zd]?'<span><i style="background:#fff;border:2px solid #13262d"></i>Tu zona</span>':'')+'</div>';}
  window.tcAle={vig:vig,mapa:function(i){var s0=SEL;SEL=i;var h=mapa(vig());SEL=s0;return h;},sel:function(){return SEL;},rango:rango,NM:NM,CL:CL};
  function pintar(){var top=$('inicioTop');if(!top||!P||!MP)return;var c=$('tcAleRes');if(!c){c=document.createElement('section');c.id='tcAleRes';}
    var tq=$('temas');if(tq&&tq.parentNode===top){if(tq.nextElementSibling!==c)top.insertBefore(c,tq.nextSibling);}else if(c.parentNode!==top)top.insertBefore(c,top.firstChild);
    var A=vig();if(SEL>=A.length)SEL=-1;var abiertos=[].map.call(c.querySelectorAll('details[open]'),function(d){return d.dataset.i;});
    if(!A.length){c.className='ok';c.innerHTML='<h2>✅ Sin alertas del SMN para Corrientes</h2>'+mapa([])+'<p class="sm" style="font-size:.78rem;color:var(--soft)">No hay alertas vigentes ni previstas. Fuente oficial: SMN.</p>';return;}
    /* control automático: ¿hay dos avisos para el mismo departamento en horarios que se pisan? */
    var sol=[],porDep={};A.forEach(function(a){deps(a).forEach(function(d){(porDep[d]=porDep[d]||[]).push(a);});});
    Object.keys(porDep).forEach(function(d){var L=porDep[d];for(var i=0;i<L.length;i++)for(var j=i+1;j<L.length;j++){if(Date.parse(L[i].desde_iso)<Date.parse(L[j].hasta_iso)&&Date.parse(L[j].desde_iso)<Date.parse(L[i].hasta_iso)&&sol.indexOf(d)<0)sol.push(d);}});
    var cap=(porDep['CAPITAL']||porDep['Capital']||[]).map(function(a){return rango(a);});
    var ctl=A.length<2?'':'<p class="sm" style="margin:4px 0 8px;font-size:.84rem">'+(sol.length?'⚠️ Hay avisos que se superponen en '+esc(sol.join(', ').toLowerCase().replace(/(^|, )(.)/g,function(m,p,c){return p+c.toUpperCase();}))+'.':'✔️ No se superponen: son '+A.length+' avisos del SMN para distintas zonas u horarios.')+(cap.length?' En Capital: '+cap.join('; y ')+'.':'')+'</p>';
    var H='<h2>⚠️ '+A.length+' alerta'+(A.length>1?'s':'')+' del SMN para Corrientes</h2>'+ctl+
      '<div class="ch"><button type="button" data-s="-1" class="'+(SEL<0?'on':'')+'">Todas</button>'+A.map(function(a,i){return '<button type="button" data-s="'+i+'" class="'+(SEL===i?'on':'')+'"><i style="background:'+CL[a.nivel]+'"></i>'+NM[a.nivel]+', '+dia(a.desde_iso)+'</button>';}).join('')+'</div>'+
      '<div class="mp">'+mapa(A)+'</div>'+
      A.map(function(a,i){var D=deps(a);return '<details data-i="'+i+'" style="--c:'+CL[a.nivel]+'"'+(abiertos.indexOf(String(i))>=0?' open':'')+'><summary><b>'+NM[a.nivel]+' por '+esc(a.fenomeno||'')+'</b>, '+rango(a)+'<span class="cd" data-cd="'+i+'">'+cuenta(a)+'</span><span class="sm">'+(D.length<=4?esc(String(a.zonas||'').split(/\s+-\s+/).join(', ')):D.length+' departamentos'+(a.incluye_capital?', incluye Capital':''))+(a.rango_mm?', '+a.rango_mm[0]+' a '+a.rango_mm[1]+' mm':'')+' · Tocá para ver el detalle ▾</span></summary>'+
        '<div class="dt"><p><b>Zonas:</b> '+esc(String(a.zonas||'').replace(/\s+-\s+/g,', '))+'.</p>'+(a.texto?'<p>'+esc(a.texto)+'</p>':'')+'<p class="sm">'+(function(){var t=String(a.tipo||'alerta');if(t.length>40)t='alerta';return esc(t.replace(/^./,function(x){return x.toUpperCase();}))+(a.emision?' emitida el '+esc(a.emision):'')+'. ';})()+esc(String(a.origen||'Fuente: SMN').replace(/\.$/,''))+'.</p></div></details>';}).join('')+
      '<div class="bt"><button type="button" data-a="zona">'+(document.body.classList.contains('tc-aldet')?'Ocultar':'Ver')+' el detalle para tu zona</button><button type="button" class="v" data-a="vid">🎬 Miralo en video</button></div>';
    if(c.__h===H+SEL&&c.className===''&&c.innerHTML)return;c.__h=H+SEL;c.className='';c.innerHTML=H;
    [].forEach.call(c.querySelectorAll('.ch button'),function(b){b.onclick=function(){window.tcAleManual=1;SEL=+b.dataset.s;c.__h='';pintar();};});
    [].forEach.call(c.querySelectorAll('details'),function(d){d.addEventListener('toggle',function(){if(d.open)window.tcAleManual=1;if(d.open&&SEL!==+d.dataset.i){SEL=+d.dataset.i;var m=c.querySelector('.mp');if(m)m.innerHTML=mapa(vig());[].forEach.call(c.querySelectorAll('.ch button'),function(b){b.classList.toggle('on',+b.dataset.s===SEL);});}});});
    c.querySelector('[data-a="zona"]').onclick=function(){document.body.classList.toggle('tc-aldet');pintar();if(document.body.classList.contains('tc-aldet')){var g=document.querySelector('#inicioTop > .ag');if(g)g.scrollIntoView({behavior:'smooth',block:'start'});}};
    c.querySelector('[data-a="vid"]').onclick=function(){var t=document.querySelector('.tc-vtabs button[data-v="alertas"]');if(t)t.click();var cv=$('capVid');if(cv)cv.scrollIntoView({behavior:'smooth',block:'start'});};}
  function tic(){var A=vig();[].forEach.call(document.querySelectorAll('#tcAleRes [data-cd]'),function(e){var a=A[+e.dataset.cd];if(a)e.textContent=cuenta(a);});}
  function cargar(){var t='?v='+Math.floor(Date.now()/3e5);Promise.all([fetch('/data/pron.json'+t).then(function(r){return r.json();}),MP?MP:fetch('/data/deptos_mapa.json').then(function(r){return r.json();})]).then(function(z){P=z[0];MP=z[1];pintar();}).catch(function(){});}
  var IN=0;function ini(){if(!$('inicioTop')){if(++IN<40)setTimeout(ini,500);return;}cargar();setInterval(cargar,5*6e4);setInterval(tic,30000);var k=0,t=setInterval(function(){pintar();if(++k>15)clearInterval(t);},1000);document.addEventListener('tc-zona',pintar);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Satélites dentro de cada tema (25/12/2026): mini recorridos con la animación de nubes del GOES-19 y los mapas de
   la NASA (agua, radar, humedad del suelo, calor, lluvia), sin entrar a la sección Satélites. En las alertas, el
   mapa de cada alerta alterna con la animación de la tormenta. Y "¿hasta dónde puede llegar el agua?", localidad
   por localidad, en la proyección y en Satélites. */
(function(){
  function $(i){return document.getElementById(i);}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function nf(v,d){return (+v).toLocaleString('es-AR',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d});}
  function slug(n){return String(n).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');}
  function fd(iso){var p=String(iso||'').split('-');return p.length===3?(+p[2])+'/'+(+p[1]):'';}
  var st=document.createElement('style');st.textContent='.tc-sm{margin:10px 0 2px;border-radius:14px;overflow:hidden;background:#0b2530;color:#fff}.tc-sm-h{display:flex;align-items:center;gap:6px;padding:8px 10px;font-weight:900;font-size:.9rem}.tc-sm-h span{flex:1}.tc-sm-h button{font:inherit;font-size:.8rem;font-weight:800;border:0;border-radius:8px;padding:5px 9px;background:#1f6f8b;color:#fff;cursor:pointer}'+
    '.tc-sm-i{position:relative;background:#06161d}.tc-sm-i img{display:block;width:100%;height:auto;max-height:360px;object-fit:contain}.tc-sm-i b{position:absolute;left:8px;top:8px;background:rgba(0,0,0,.65);padding:3px 8px;border-radius:8px;font-size:.78rem}.tc-sm-p{padding:7px 10px;font-size:.8rem;line-height:1.35;color:#d6eef5}.tc-sm-p strong{color:#fff}.tc-sm-l{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:0 10px 8px;font-size:.8rem}.tc-sm-l em{font-style:normal;font-weight:900;color:#ffd27a;text-align:right}.tc-sm-d{display:flex;gap:4px;justify-content:center;padding:0 0 8px}.tc-sm-d i{width:7px;height:7px;border-radius:50%;background:#46616b}.tc-sm-d i.on{background:#ffd27a}'+
    '#tcAleRes .tc-al-sat{position:relative}#tcAleRes .tc-al-sat img{display:block;width:100%;border-radius:10px}#tcAleRes .tc-al-cap{text-align:center;font-weight:900;font-size:.9rem;margin:4px 0}#tcAleRes .tc-al-ctl{display:flex;justify-content:center;gap:6px;margin:2px 0 4px}#tcAleRes .tc-al-ctl button{font:inherit;font-size:.78rem;font-weight:800;border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:8px;padding:4px 10px;cursor:pointer}'+
    '.tc-hasta{margin:12px 0;padding:12px;border-radius:14px;background:var(--card);border:2px solid #1f6f8b;color:var(--ink)}.tc-hasta h3{margin:0 0 4px;font-size:1.05rem}.tc-hasta select{font:inherit;font-weight:900;font-size:1rem;padding:6px 10px;border-radius:10px;border:2px solid var(--ink);background:transparent;color:var(--ink);max-width:100%}.tc-hasta .r{margin-top:8px;line-height:1.45;font-size:.93rem}.tc-hasta .z{margin:4px 0;padding:6px 9px;border-radius:9px;border-left:5px solid var(--c);background:color-mix(in srgb,var(--c) 10%,transparent);font-size:.86rem}.tc-hasta .s{font-size:.75rem;color:var(--soft)}';
  document.head.appendChild(st);
  var SAT=null,NM=null,EST=null,ZR=null;
  function J(u){return fetch(u+'?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});}
  function cuadros(){return ((SAT&&SAT.cuadros)||[]).map(function(c){return c;});}
  /* ---- mini recorrido ---- */
  var MINI={};
  function mini(id,titulo,slides,parent,ref){if(!parent)return;var el=$(id);if(!el){el=document.createElement('div');el.id=id;el.className='tc-sm';}
    if(el.parentNode!==parent||(ref&&el.previousElementSibling!==ref)){if(ref&&ref.parentNode===parent)parent.insertBefore(el,ref.nextSibling);else parent.appendChild(el);}
    var key=JSON.stringify(slides.map(function(s){return s.img||s.t;}))+titulo;if(MINI[id]&&MINI[id].key===key){MINI[id].slides=slides;return;}
    if(MINI[id])clearTimeout(MINI[id].to),clearInterval(MINI[id].fi);
    var S={key:key,slides:slides,k:0,pausa:false};MINI[id]=S;
    el.innerHTML='<div class="tc-sm-h"><span>🛰️ '+esc(titulo)+'</span><button type="button" data-a="z">⛶ Ampliar</button><button type="button" data-a="p">⏸</button><button type="button" data-a="n">›</button></div><div class="tc-sm-i"><img alt="" style="cursor:zoom-in"><b></b></div><div class="tc-sm-p"></div><div class="tc-sm-l"></div><div class="tc-sm-d"></div>';
    var im=el.querySelector('img'),lb=el.querySelector('.tc-sm-i b'),pp=el.querySelector('.tc-sm-p'),ll=el.querySelector('.tc-sm-l'),dd=el.querySelector('.tc-sm-d');
    function ver(){clearTimeout(S.to);clearInterval(S.fi);var s=S.slides[S.k%S.slides.length];if(!s)return;
      dd.innerHTML=S.slides.map(function(x,i){return '<i class="'+(i===S.k%S.slides.length?'on':'')+'"></i>';}).join('');
      pp.innerHTML=s.pie||'';ll.innerHTML=(s.lista||[]).map(function(r){return '<span>'+esc(r[0])+'</span><em>'+esc(r[1])+'</em>';}).join('');ll.style.display=(s.lista&&s.lista.length)?'':'none';
      if(s.t==='anim'){var C=cuadros();if(!C.length){S.k++;return ver();}var f=0;var paso=function(){var c=C[f%C.length];im.src=c.url;lb.textContent=(s.tit||'GOES-19, nubes')+' · '+c.hora+' h';f++;};paso();S.fi=setInterval(function(){if(!S.pausa)paso();},450);if(!S.pausa&&!S.zoom)S.to=setTimeout(function(){S.k++;ver();},s.dur||18000);}
      else{im.src=s.img;lb.textContent=s.tit||'';if(!S.pausa&&!S.zoom)S.to=setTimeout(function(){S.k++;ver();},s.dur||8000);}}
    el.querySelector('[data-a="p"]').onclick=function(){S.pausa=!S.pausa;this.textContent=S.pausa?'▶':'⏸';ver();};
    el.querySelector('[data-a="n"]').onclick=function(){S.k++;ver();};
    var M=null,MT=null;function cerrar(){if(!M)return;clearInterval(MT);M.remove();M=null;S.zoom=false;ver();document.removeEventListener('keydown',tecla);document.body.style.overflow='';}
    function tecla(e){if(e.key==='Escape')cerrar();else if(e.key==='ArrowRight'){S.k++;ver();}else if(e.key==='ArrowLeft'){S.k=(S.k-1+S.slides.length)%S.slides.length;ver();}}
    function abrir(){if(M)return;S.zoom=true;clearTimeout(S.to);M=document.createElement('div');M.style.cssText='position:fixed;inset:0;z-index:2147483646;background:#05141a;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px;color:#fff;overflow:auto';
      M.innerHTML='<button type="button" aria-label="Cerrar" style="position:absolute;top:10px;right:12px;font:inherit;font-size:1.4rem;font-weight:900;background:#fff;color:#05141a;border:0;border-radius:50%;width:44px;height:44px;cursor:pointer">✕</button><div style="font-weight:900;font-size:1.05rem;margin:0 50px 8px;text-align:center"></div><img alt="" style="max-width:100%;max-height:72vh;object-fit:contain;border-radius:10px;background:#000"><div style="max-width:900px;margin-top:8px;font-size:.92rem;line-height:1.4;color:#d6eef5;text-align:center"></div><div style="display:flex;gap:8px;margin-top:10px"><button type="button" data-m="a" style="font:inherit;font-weight:900;padding:8px 16px;border-radius:10px;border:0;cursor:pointer">‹ Anterior</button><button type="button" data-m="s" style="font:inherit;font-weight:900;padding:8px 16px;border-radius:10px;border:0;cursor:pointer">Siguiente ›</button></div>';
      document.body.appendChild(M);document.body.style.overflow='hidden';var mi=M.querySelector('img'),mt=M.children[1],mp=M.children[3];
      M.firstChild.onclick=cerrar;M.onclick=function(e){if(e.target===M)cerrar();};
      M.querySelector('[data-m="s"]').onclick=function(){S.k++;ver();};M.querySelector('[data-m="a"]').onclick=function(){S.k=(S.k-1+S.slides.length)%S.slides.length;ver();};
      var sync=function(){if(mi.src!==im.src)mi.src=im.src;mt.textContent=lb.textContent;mp.innerHTML=pp.innerHTML;};sync();MT=setInterval(sync,200);document.addEventListener('keydown',tecla);}
    el.querySelector('[data-a="z"]').onclick=abrir;im.onclick=abrir;
    S.ver=ver;ver();}
  function animSlide(pie){return {t:'anim',tit:'GOES-19 (NOAA): nubes de tormenta',pie:pie||'<strong>Animación de las últimas horas.</strong> Verde, amarillo y rojo: nubes de tormenta; cuanto más rojo, más intensa.'};}
  /* ---- por tema ---- */
  function rioPuerto(){var s=document.querySelector('#tcRioFijo select');return s?s.value:'Corrientes';}
  function locDePuerto(p){return p==='Corrientes'?'Corrientes Capital':p;}
  function enRios(){var rt=$('tcRiosTop'),c=$('tcRioFijo');if(!rt||!c||!NM)return;var l=locDePuerto(rioPuerto()),S=[];
    var R=(NM.radar||{})[l];if(R&&R.imagen)S.push({img:R.imagen,tit:'Sentinel-1 (ESA): radar de agua, '+l,pie:'<strong>'+esc(l)+':</strong> '+(R.km2_agua_nueva!=null?nf(R.km2_agua_nueva,1)+' km² de agua nueva':'sin cambios notables')+' respecto del '+fd(R.referencia)+(R.donde&&R.donde.length?', '+esc(R.donde.join(', ')):'')+'. Imagen del '+fd(R.fecha)+'. El radar ve a través de las nubes. Estimación, no oficial.'});
    var A=NM.agua||{};if(A.imagen)S.push({img:A.imagen,tit:'VIIRS (NOAA y NASA): agua fuera del cauce',pie:'<strong>Agua fuera de lo normal</strong>, imagen del '+fd(A.fecha)+'. Estimación, no oficial.',lista:Object.keys(A.localidades_km2||{}).slice(0,6).map(function(k){return [k,A.localidades_km2[k]+' km²'];})});
    var Sl=NM.suelo||{};if(Sl.imagen){var L=Object.keys(Sl.localidades||{}).map(function(k){return [k,Sl.localidades[k]];}).sort(function(a,b){return b[1].m3m3-a[1].m3m3;}).slice(0,6);
      S.push({img:Sl.imagen,tit:'SMAP (NASA): humedad del suelo',pie:'<strong>Suelo saturado</strong> no absorbe la lluvia y, con el río alto, el agua no tiene salida (efecto tapón). Imagen del '+fd(Sl.fecha)+'.',lista:L.map(function(x){return [x[0],x[1].estado+' ('+nf(x[1].m3m3,2)+')'];})});}
    if(S.length)mini('tcSatRio','Lo que ven los satélites en el río',S,rt,c);}
  function enClima(){var h=$('tc-hoy');if(!h||!NM)return;var C=NM.calor||{},S=[animSlide()];
    if(C.imagen){var L=Object.keys((C.dia||{}).localidades||{}).map(function(k){return [k,C.dia.localidades[k].c];}).filter(function(x){return x[0]!=='Corrientes';}).sort(function(a,b){return b[1]-a[1];}).slice(0,8);
      S.push({img:C.imagen,tit:'VIIRS (NOAA-21 y NOAA-20): calor del suelo',pie:'<strong>Temperatura de la superficie</strong> (asfalto, techos, suelo) en la siesta: es más alta que la del aire. Validada con termómetro de suelo (diferencia de 0,5 a 2 °C).',lista:L.map(function(x){return [x[0],x[1]+' °C'];})});}
    mini('tcSatClima','Lo que ven los satélites: nubes y calor',S,h,null);}
  function enLluvia(){var c=$('tcLluFija');if(!c||!NM)return;var Lw=NM.lluvia_sat||{},S=[animSlide()];
    if(Lw.cmorph&&Lw.cmorph.imagen)S.push({img:Lw.cmorph.imagen,tit:'CMORPH (NOAA): lluvia estimada',pie:'<strong>Lluvia estimada por satélite</strong> del '+fd(Lw.dia)+', calibrada con nuestros pluviómetros.',lista:(Lw.cmorph.mayores||[]).slice(0,5).map(function(x){return [x[0],x[1]+' mm'];})});
    if(Lw.imerg&&Lw.imerg.imagen)S.push({img:Lw.imerg.imagen,tit:'IMERG (NASA): lluvia estimada',pie:'<strong>Segunda estimación satelital</strong> de la lluvia del '+fd(Lw.dia)+'. Sirve para comparar con la medida.'});
    mini('tcSatLlu','Lo que ven los satélites: la lluvia',S,c,null);}
  function enAneg(){var z=$('zonasAneg');if(!z||!NM)return;var S=[],A=NM.agua||{};if(A.imagen)S.push({img:A.imagen,tit:'VIIRS: agua fuera del cauce',pie:'<strong>Zonas con agua fuera de lo normal</strong>, '+fd(A.fecha)+'.',lista:Object.keys(A.localidades_km2||{}).slice(0,8).map(function(k){return [k,A.localidades_km2[k]+' km²'];})});
    Object.keys(NM.radar||{}).forEach(function(l){var R=NM.radar[l];if(R.imagen&&(R.km2_agua_nueva||0)>=1)S.push({img:R.imagen,tit:'Sentinel-1 (ESA): '+l,pie:'<strong>'+esc(l)+':</strong> '+nf(R.km2_agua_nueva,1)+' km² de agua nueva, '+fd(R.fecha)+'.'});});
    if(S.length){var t=z.querySelector('.capb')||z;mini('tcSatAneg','Inundaciones vistas desde el espacio',S.slice(0,8),t,t.firstElementChild);}}
  /* ---- alertas: mapa de cada alerta y animación de la tormenta, alternados ---- */
  var AK=0,AT=null,AF=null,AP=false;
  function alertas(){var c=$('tcAleRes'),T=window.tcAle;if(!c||!T)return;var mp=c.querySelector('.mp');if(!mp)return;var A=T.vig();
    var ctl=c.querySelector('.tc-al-ctl');if(!ctl){ctl=document.createElement('div');ctl.className='tc-al-ctl';ctl.innerHTML='<button type="button" data-a="p">⏸ Pausar recorrido</button><button type="button" data-a="n">Siguiente ›</button>';mp.parentNode.insertBefore(ctl,mp.nextSibling);
      ctl.querySelector('[data-a="p"]').onclick=function(){AP=!AP;window.tcAleManual=0;this.textContent=AP?'▶ Seguir recorrido':'⏸ Pausar recorrido';if(!AP)paso();};ctl.querySelector('[data-a="n"]').onclick=function(){window.tcAleManual=0;AP=false;ctl.querySelector('[data-a="p"]').textContent='⏸ Pausar recorrido';AK++;paso(true);};}
    if(!A.length||!cuadros().length){ctl.style.display='none';return;}ctl.style.display='';
    if(!AT)paso();}
  function paso(forzar){clearTimeout(AT);clearInterval(AF);AT=null;var c=$('tcAleRes'),T=window.tcAle;if(!c||!T)return;var mp=c.querySelector('.mp'),A=T.vig();if(!mp||!A.length)return;
    if((window.tcAleManual||AP)&&!forzar){AT=setTimeout(paso,3000);return;}if(forzar)window.tcAleManual=0;
    var n=A.length*2,k=AK%n,i=Math.floor(k/2),a=A[i];
    if(k%2===0){mp.innerHTML='<div class="tc-al-cap" style="color:'+T.CL[a.nivel]+'">Alerta '+(i+1)+' de '+A.length+': '+T.NM[a.nivel].toLowerCase()+' por '+esc(a.fenomeno)+', '+T.rango(a)+'</div>'+T.mapa(i);AT=setTimeout(function(){AK++;paso();},6000);}
    else{var C=cuadros(),f=0;mp.innerHTML='<div class="tc-al-cap">🛰️ Cómo se desarrolla la tormenta (satélite GOES-19)</div><div class="tc-al-sat"><img alt="Animación satelital de nubes"><b style="position:absolute;left:8px;top:8px;background:rgba(0,0,0,.65);color:#fff;padding:3px 8px;border-radius:8px;font-size:.78rem"></b></div>';
      var im=mp.querySelector('img'),lb=mp.querySelector('b');var pf=function(){var q=C[f%C.length];im.src=q.url;lb.textContent=q.hora+' h';f++;};pf();AF=setInterval(pf,450);AT=setTimeout(function(){AK++;paso();},Math.max(9000,C.length*450*2));}}
  /* ---- ¿hasta dónde puede llegar el agua? ---- */
  var CLZ=['#2f9e5b','#e0b416','#ef7d12','#c0392b'];
  function proy(p){var L=(EST&&EST.puertos&&((EST.puertos.parana||[]).concat(EST.puertos.uruguay||[])))||[];return L.filter(function(x){return x.puerto===p;})[0];}
  function respuesta(p){var e=proy(p),Z=((ZR&&ZR.puertos)||{})[p]||[];if(!e)return '<p class="r">Sin proyección para este puerto.</p>';
    var pr=(e.pronostico||[]),mx=pr.reduce(function(m,q){return q.h>m.h?q:m;},{h:e.actual,fecha:null}),mg=e.margen_m||0,alto=mx.h+mg;
    var PE=window.tcESC&&window.tcESC.puertos&&window.tcESC.puertos[p]&&window.tcESC.puertos[p].peor,peorTxt='';if(PE&&PE.h_con_margen>alto){alto=PE.h_con_margen;peorTxt=' Peor escenario ('+PE.nombre.charAt(0).toLowerCase()+PE.nombre.slice(1)+'): '+nf(PE.h)+' m el '+fd(PE.fecha)+', hasta '+nf(PE.h_con_margen)+' m con su margen. Las zonas de abajo se calculan con ese peor caso.';}
    var tend=pr.length?(pr[pr.length-1].h>e.actual+0.03?'subiendo':pr[pr.length-1].h<e.actual-0.03?'bajando':'estable'):'sin proyección a varios días';
    var hoy=Z.filter(function(z){return z.h<=e.actual+0.001;}),max=Z.filter(function(z){return z.h<=alto+0.001;}),nuevas=max.filter(function(z){return z.h>e.actual+0.001;}),masAlla=Z.filter(function(z){return z.h>alto+0.001;});
    var h='<p class="r"><b>Hoy: '+nf(e.actual)+' m</b>'+(e.evacuacion!=null?' (evacuación: '+nf(e.evacuacion)+' m)':'')+'. '+(pr.length?'Lo más alto proyectado: <b>'+nf(mx.h)+' m'+(mx.fecha?' el '+fd(mx.fecha):'')+'</b>, con un margen de ±'+Math.round(mg*100)+' cm. Tendencia: '+tend+'.'+peorTxt:'No hay proyección diaria confiable para este puerto en este momento; se muestra la situación actual.')+'</p>';
    if(!Z.length)h+='<p class="r">No hay relevamientos oficiales de qué zonas se inundan a cada altura en este puerto. Por eso no se puede responder con precisión hasta dónde llega el agua; consultá a Defensa Civil del municipio.</p>';
    else{h+='<p class="r"><b>Zonas que ya se ven afectadas a esta altura</b> (según relevamientos de crecidas anteriores):</p>'+(hoy.length?hoy.map(function(z){return '<div class="z" style="--c:#ef7d12"><b>'+nf(z.h)+' m</b> ('+esc(z.fecha||'')+'): '+esc(z.zonas.join(', '))+(z.tipo!=='documentado'?' <i>(estimación)</i>':'')+'</div>';}).join(''):'<div class="z" style="--c:#2f9e5b">Ninguna zona documentada a esta altura.</div>');
      h+='<p class="r"><b>Si llega a lo más alto proyectado</b>, se sumarían:</p>'+(nuevas.length?nuevas.map(function(z){return '<div class="z" style="--c:#c0392b"><b>'+nf(z.h)+' m</b> ('+esc(z.fecha||'')+'): '+esc(z.zonas.join(', '))+'</div>';}).join(''):'<div class="z" style="--c:#2f9e5b">Ninguna zona documentada nueva.</div>');
      var amp=max.filter(function(z){return z.amplia;});if(amp.length){var zz=amp[amp.length-1];h+='<p class="r"><b>¿Se inunda toda la localidad?</b> <b style="color:#c0392b">En gran parte, sí.</b> Con '+nf(zz.h)+' m ('+esc(zz.fecha)+'): '+esc(zz.zonas.join(', '))+'. Fuente: '+esc(zz.fuente)+'. '+(e.actual>=zz.h?'El río hoy está en esa altura o por encima.':'La proyección alcanza esa altura.')+'</p>';}else
      h+='<p class="r"><b>¿Se inunda toda la localidad?</b> '+(masAlla.length?'Con lo proyectado, <b>no</b> se alcanzan las cotas en las que se documentaron daños mayores: '+masAlla.map(function(z){return nf(z.h)+' m ('+esc(z.zonas.join(', '))+')';}).join('; ')+'.':'No hay registro de crecidas que indiquen que la localidad completa se inunda a esta altura; los relevamientos muestran zonas puntuales, en general barrios bajos y ribereños.')+'</p>';}
    h+='<p class="s">Estimación propia del tablero con datos oficiales (Prefectura, INA, represas), no es un pronóstico oficial. Zonas: relevamientos de Municipalidades, Defensa Civil, COE, Prefectura y prensa. Se recalcula todos los días.</p>';return h;}
  function hasta(id,parent,ref){if(!parent||!EST)return;var el=$(id);if(!el){el=document.createElement('div');el.id=id;el.className='tc-hasta';}
    if(el.parentNode!==parent){if(ref&&ref.parentNode===parent)parent.insertBefore(el,ref.nextSibling);else parent.appendChild(el);}
    if(el.dataset.v===String(EST.actualizado))return;el.dataset.v=String(EST.actualizado);
    var L=((EST.puertos.parana||[]).concat(EST.puertos.uruguay||[])).map(function(x){return x.puerto;}),sel=null;try{sel=localStorage.getItem('tc_hasta');}catch(e){}if(L.indexOf(sel)<0)sel=L.indexOf('Corrientes')>=0?'Corrientes':L[0];
    el.innerHTML='<h3>🌊 ¿Hasta dónde puede llegar el agua?</h3><p class="s" style="margin:0 0 6px">Localidad por localidad: la proyección de los próximos días y qué zonas se inundaron antes a esa altura.</p><select aria-label="Elegí la localidad">'+L.map(function(p){return '<option value="'+esc(p)+'"'+(p===sel?' selected':'')+'>'+esc(locDePuerto(p))+'</option>';}).join('')+'</select><div class="rr">'+respuesta(sel)+'</div>';
    el.querySelector('select').onchange=function(){try{localStorage.setItem('tc_hasta',this.value);}catch(e){}[].forEach.call(document.querySelectorAll('.tc-hasta'),function(x){x.dataset.v='';});todo();};}
  function todo(){try{enRios();enClima();enLluvia();enAneg();alertas();
    var er=$('estRios');if(er)hasta('tcHastaEst',er.parentNode,er);var cs=$('capSat');if(cs)hasta('tcHastaSat',cs.querySelector('.capb')||cs,null);}catch(e){console.error('tc-sat-temas',e);}}
  function cargar(){Promise.all([J('/data/sat.json'),J('/data/nasa_mapas.json'),J('/data/estimacion_rios.json'),J('/data/zonas_rio.json')]).then(function(z){SAT=z[0];NM=z[1];EST=z[2];ZR=z[3];todo();});}
  var IN=0;function ini(){if(!$('inicioTop')){if(++IN<40)setTimeout(ini,500);return;}cargar();setInterval(cargar,10*6e4);var k=0,t=setInterval(function(){todo();if(++k>20){clearInterval(t);setInterval(todo,5000);}},1000);
    document.addEventListener('change',function(e){if(e.target&&e.target.closest&&e.target.closest('#tcRioFijo'))setTimeout(todo,300);});}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Tormentas con viento (25/12/2026): probabilidad por zona con su error medido, en Pronóstico y en el clima; y
   destacados titilantes en la portada (siempre al menos dos): el servicio nuevo, la crecida frente a marcas
   históricas, el último parte oficial y la publicación destacada del autor. */
(function(){
  function $(i){return document.getElementById(i);}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function nf(v,d){return (+v).toLocaleString('es-AR',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d});}
  var st=document.createElement('style');st.textContent='#tcViento{margin:10px 0;padding:12px;border-radius:14px;background:var(--card);border:2px solid #7b4fc9;color:var(--ink)}#tcViento h3{margin:0 0 4px;font-size:1.05rem}#tcViento .s{font-size:.76rem;color:var(--soft)}#tcViento .f{display:grid;grid-template-columns:1fr 1.3fr 54px;gap:6px;align-items:center;font-size:.86rem;padding:3px 0;border-bottom:1px solid var(--line)}#tcViento .f u{display:block;height:10px;border-radius:5px;text-decoration:none}#tcViento .f em{font-style:normal;font-weight:900;text-align:right}#tcViento .rz{font-size:.72rem;color:var(--soft)}#tcViento details{margin-top:8px}#tcViento summary{cursor:pointer;font-weight:800;font-size:.9rem}#tcViento li{margin:3px 0;font-size:.86rem}'+
    '@keyframes tcDsL{0%,100%{box-shadow:0 0 0 0 rgba(255,193,7,.9)}50%{box-shadow:0 0 0 6px rgba(255,193,7,.1)}}#tcDest{margin:8px 0;display:grid;grid-template-columns:1fr 1fr;gap:6px}#tcDest a.pri{grid-column:1/-1;background:#7a1010;border:2px solid #ffd54f;animation:tcDsP 1s infinite;min-height:0}#tcDest a.pri b{font-size:1.12rem;line-height:1.25}@keyframes tcDsP{0%,100%{box-shadow:0 0 0 0 rgba(255,213,79,1)}50%{box-shadow:0 0 0 8px rgba(255,213,79,.05)}}#tcDest a{display:block;padding:9px 10px;border-radius:12px;background:#0b2530;color:#fff;text-decoration:none;animation:tcDsL 1.6s infinite;border:1px solid #ffc107;min-height:86px}#tcDest a small{display:block;font-size:.64rem;font-weight:900;letter-spacing:.04em;color:#ffd27a;text-transform:uppercase}#tcDest a b{display:block;font-size:.84rem;line-height:1.25;margin-top:3px}#tcDest a i{display:block;font-style:normal;font-size:.72rem;color:#bfe3ee;margin-top:3px}@media (max-width:360px){#tcDest{grid-template-columns:1fr}}';
  document.head.appendChild(st);
  var V=null,EV=null,ES=null,FJ=null,PU=null,DM=null,K=0;
  function J(u){return fetch(u+'?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});}
  function col(p){return p>=60?'#c0392b':p>=30?'#ef7d12':p>=10?'#e8c21a':'#2f9e5b';}
  var NIV={salto:'⚡ Salto de rayos: posible viento fuerte en 10 a 40 min',activa:'⛈️ Tormenta activa cerca',cerca:'Rayos a menos de 50 km',sin:''};
  function viento(){if(!V)return;var b=$('blkPrn');if(!b)return;var c=$('tcViento');if(!c){c=document.createElement('div');c.id='tcViento';var t=b.querySelector('.capb')||b;t.insertBefore(c,t.firstChild);}
    if(c.dataset.v===V.actualizado)return;c.dataset.v=V.actualizado;var C=V.ciudades||{},L=Object.keys(C).sort(function(a,b){return (C[b].prob_combinada||0)-(C[a].prob_combinada||0);}),vr=V.verificacion||{};
    c.innerHTML='<h3>🌪️ Tormentas con viento: probabilidad por zona</h3><p class="s" style="margin:0 0 6px">Chance de ráfagas de '+V.umbral_kmh+' km/h o más en las próximas 24 horas, y aviso inmediato si el satélite detecta un salto de rayos. Actualizado '+esc(V.actualizado)+'.</p>'+
      L.map(function(n){var x=C[n],p=x.prob_combinada,r=x.rayos||{};return '<div class="f"><span>'+esc(n)+(r.nivel&&r.nivel!=='sin'?'<span class="rz"><br>'+NIV[r.nivel]+'</span>':'')+'</span><span><u style="width:'+Math.max(3,p||0)+'%;background:'+col(p||0)+'"></u><span class="rz">'+(x.p90_24h?x.p90_24h+' % de 90 km/h o más · ':'')+(x.mediana_kmh?'ráfaga típica '+x.mediana_kmh+' km/h':'')+'</span></span><em style="color:'+col(p||0)+'">'+(p==null?'s/d':p+' %')+'</em></div>';}).join('')+
      '<details><summary>¿Qué tan confiable es? ▾</summary>'+(vr.n?'<p>Medido con '+vr.n+' pronósticos ya vencidos, contra las ráfagas que registró el SMN en los aeropuertos: '+vr.aciertos+' aciertos, '+vr.falsas_alarmas+' falsas alarmas, '+vr.sorpresas+' sorpresas. Error (Brier): '+nf(vr.brier,3)+'. '+esc(vr.nota||'')+'</p>':'<p>Recién empieza a medirse: cada pronóstico se compara, pasadas 24 horas, con las ráfagas que mide el SMN en los aeropuertos de Corrientes, Paso de los Libres y Monte Caseros. El error se publica acá y se va ajustando con cada tormenta.</p>')+
      '<p class="s">Los modelos suelen quedarse cortos con las ráfagas de las tormentas: por eso el porcentaje se calibra con lo medido y los rayos del satélite lo corrigen en el momento.</p></details>'+
      (V.caso?'<details><summary>'+esc(V.caso.titulo)+' ▾</summary><ul>'+V.caso.puntos.map(function(p){return '<li>'+esc(p)+'</li>';}).join('')+'</ul><p class="s">'+esc(V.caso.fuentes)+'</p></details>':'')+
      '<p class="s">'+esc(V.fuente)+'</p>';}
  function enClima(){if(!V)return;var h=$('tc-hoy');if(!h)return;var sel=h.querySelector('.tc-hoy-h select'),n=sel&&sel.value,x=n&&(V.ciudades||{})[n];var e=h.querySelector('.tc-vch');
    if(!x||x.prob_combinada==null){if(e)e.remove();return;}var tx='🌪️ Viento de '+V.umbral_kmh+'+ km/h en 24 h: <b>'+x.prob_combinada+' %</b>'+(x.rayos&&x.rayos.nivel==='salto'?' · ⚡ salto de rayos':'');
    if(!e){e=document.createElement('span');e.className='tc-ch tc-vch';e.style.cursor='pointer';e.onclick=function(){var b=document.querySelector('#temabar [data-t="blkPrn"]');if(b)b.click();setTimeout(function(){var v=$('tcViento');if(v)v.scrollIntoView({behavior:'smooth',block:'start'});},600);};var ch=h.querySelector('.tc-chs');if(ch)ch.appendChild(e);else return;}
    if(e.innerHTML!==tx)e.innerHTML=tx;if(x.prob_combinada>=30)e.classList.add('warn');else e.classList.remove('warn');}
  var REC={'Itatí':[8.92,'1998']};
  function items(){var I=[],hoy=new Date().toISOString().slice(0,10);
    ((DM&&DM.destacados)||[]).filter(function(x){return !x.hasta||x.hasta>=hoy;}).forEach(function(x){I.push({k:x.k||'Destacado',t:x.t,d:x.d||'',go:function(){if(x.ir==='escenarios'){var e=document.getElementById('tcEsc');if(window.tcIrEst)tcIrEst();[900,1800].forEach(function(ms){setTimeout(function(){var e2=document.getElementById('tcEsc');if(e2)e2.scrollIntoView({block:'start'});},ms);});}else if(x.ir){location.hash=x.ir;}}});});
    I.push({k:'Servicio nuevo',t:'Probabilidad de tormentas con viento, zona por zona',d:'Con modelos y rayos del satélite GOES-19, y su error medido',go:function(){var b=document.querySelector('#temabar [data-t="blkPrn"]');if(b)b.click();setTimeout(function(){var v=$('tcViento');if(v)v.scrollIntoView({behavior:'smooth',block:'start'});},600);}});
    var P=(ES&&ES.puertos&&((ES.puertos.parana||[]).concat(ES.puertos.uruguay||[])))||[];
    P.forEach(function(p){var r=REC[p.puerto];if(!r)return;var mx=Math.max.apply(null,[p.actual].concat((p.pronostico||[]).map(function(q){return q.h;})));
      if(mx>=r[0]-0.1)I.push({k:'Crecida histórica',t:p.puerto+': '+(p.actual>=r[0]?'el río ya supera':'la proyección se acerca a')+' la marca de '+r[1]+' ('+nf(r[0])+' m)',d:'Hoy '+nf(p.actual)+' m. Tocá para ver hasta dónde puede llegar el agua',go:function(){try{localStorage.setItem('tc_hasta',p.puerto);}catch(e){}[].forEach.call(document.querySelectorAll('.tc-hasta'),function(x){x.dataset.v='';});window.tcIrEst&&tcIrEst();}});});
    var top=P.filter(function(p){return p.evacuacion!=null&&p.actual>=p.evacuacion;}).sort(function(a,b){return (b.actual-b.evacuacion)-(a.actual-a.evacuacion);})[0];
    if(top)I.push({k:'Proyección de ríos',t:top.puerto+': '+nf(top.actual)+' m, '+Math.round((top.actual-top.evacuacion)*100)+' cm sobre la evacuación',d:'¿Hasta dónde puede llegar? Localidad por localidad',go:function(){try{localStorage.setItem('tc_hasta',top.puerto);}catch(e){}[].forEach.call(document.querySelectorAll('.tc-hasta'),function(x){x.dataset.v='';});window.tcIrEst&&tcIrEst();}});
    if(EV&&EV.total&&EV.total.texto)I.push({k:'Parte oficial',t:EV.total.texto.replace(/,? seg[uú]n.*$/,''),d:'Defensa Civil de Corrientes, '+(EV.total.fecha||''),go:function(){var b=document.querySelector('#temabar [data-t="capEva"]');if(b)b.click();}});
    var fj=((FJ&&FJ.fijadas)||[]).filter(function(f){return f.titila&&(!f.hasta||f.hasta>=new Date().toISOString().slice(0,10));});
    fj.forEach(function(f){var pu=((PU&&PU.publicaciones)||[]).filter(function(p){return p.titulo===f.titulo;})[0];I[f.primero?'unshift':'push']({k:'Publicación destacada',pri:!!f.primero,t:f.titulo,d:pu?(pu.red||'')+(pu.fecha?', '+pu.fecha.split('-').reverse().slice(0,2).join('/'):''):'Del autor del tablero',href:pu&&pu.enlace});});
    return I;}
  function dest(){var top=$('inicioTop');if(!top)return;var I=items();if(I.length<2)return;var c=$('tcDest');if(!c){c=document.createElement('div');c.id='tcDest';}
    var tq=$('temas');if(tq&&tq.parentNode===top){if(tq.previousElementSibling!==c)top.insertBefore(c,tq);}else if(c.parentNode!==top)top.insertBefore(c,top.firstChild);
    var a,b;if(I[0].pri){var R=I.slice(1);a=I[0];b=R[K%R.length];}else{a=I[K%I.length];b=I[(K+1)%I.length];}var html=[a,b].map(function(x,i){return '<a href="'+(x.href?esc(x.href):'#')+'"'+(x.href?' target="_blank" rel="noopener"':'')+' data-i="'+i+'"'+(x.pri?' class="pri"':'')+'><small>'+esc(x.k)+'</small><b>'+esc(x.t)+'</b><i>'+esc(x.d)+'</i></a>';}).join('');
    if(c.__h!==html){c.__h=html;c.innerHTML=html;[a,b].forEach(function(x,i){var el=c.querySelector('[data-i="'+i+'"]');if(!x.href)el.onclick=function(e){e.preventDefault();x.go&&x.go();};});}}
  function excep(){if(!V||!V.rayos_ok)return;var m=/(\d+)\/(\d+)\/(\d+), (\d+):(\d+)/.exec(V.actualizado||'');if(!m)return;var t=new Date(+m[3],+m[2]-1,+m[1],+m[4],+m[5]).getTime();if(Date.now()-t>60*6e4)return;
    var C=V.ciudades||{},L=Object.keys(C).filter(function(c){var x=C[c],r=x.rayos||{};return r.nivel==='salto'&&((x.p90_24h||0)>=30||(x.p65_24h||0)>=60);});if(!L.length||$('tcExc'))return;
    var k='tc-exc-'+L.join('|')+'-'+new Date().toISOString().slice(0,10)+'-'+Math.floor(new Date().getHours()/6);try{if(localStorage.getItem(k))return;}catch(e){}
    var h1=new Date(t+10*6e4),h2=new Date(t+40*6e4),hh=function(d){return d.getHours()+':'+String(d.getMinutes()).padStart(2,'0');};
    var o=document.createElement('div');o.id='tcExc';o.setAttribute('role','alertdialog');o.style.cssText='position:fixed;inset:0;z-index:2147483600;background:rgba(120,0,0,.94);color:#fff;display:flex;align-items:center;justify-content:center;padding:20px;animation:tcExcB 1s infinite alternate';
    o.innerHTML='<style>@keyframes tcExcB{from{background:rgba(120,0,0,.94)}to{background:rgba(200,20,20,.94)}}</style><div style="max-width:460px;text-align:center"><div style="font-size:3rem">🚨</div><h2 style="margin:6px 0;font-size:1.45rem;line-height:1.2">Alerta temprana excepcional: viento muy fuerte posible en '+esc(L.join(', '))+'</h2><p style="font-size:1.02rem;line-height:1.45">Tormenta en rápida intensificación a menos de 50 km, con chance alta de ráfagas de 90 km/h o más. <b>Puede llegar entre las '+hh(h1)+' y las '+hh(h2)+' h.</b></p><p style="font-size:1.02rem;line-height:1.45">Refugiate bajo techo ahora, lejos de ventanas, árboles y cables.</p><p style="font-size:.8rem;opacity:.9">Estimación del Tablero Ciudadano, no oficial. Seguí las indicaciones del SMN y Defensa Civil. Emergencias: 103.</p><button type="button" style="font:inherit;font-weight:900;font-size:1rem;padding:12px 22px;border-radius:12px;border:0;background:#fff;color:#8b0000;cursor:pointer;margin-top:8px">Entendido</button></div>';
    o.querySelector('button').onclick=function(){try{localStorage.setItem(k,'1');}catch(e){}o.remove();};document.body.appendChild(o);try{navigator.vibrate&&navigator.vibrate([400,200,400,200,800]);}catch(e){}}
  function todo(){viento();enClima();dest();excep();}
  function cargar(){Promise.all([J('/data/viento_tormenta.json'),J('/data/evac.json'),J('/data/estimacion_rios.json'),J('/data/fijadas.json'),J('/data/publicaciones.json'),J('/data/destacados.json')]).then(function(z){V=z[0];EV=z[1];ES=z[2];FJ=z[3];PU=z[4];DM=z[5];todo();});}
  var IN=0;function ini(){if(!$('inicioTop')){if(++IN<40)setTimeout(ini,500);return;}cargar();setInterval(cargar,10*6e4);setInterval(function(){fetch('/data/viento_tormenta.json?t='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(j){if(j){V=j;viento();excep();}}).catch(function(){});},2*6e4);setInterval(function(){K+=2;dest();},8000);var k=0,t=setInterval(function(){todo();if(++k>20){clearInterval(t);setInterval(todo,4000);}},1000);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Menú: accesos directos a Tormentas con viento y a Proyección de ríos (25/12/2026). */
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('#temas button[data-x]');if(!b)return;e.preventDefault();
  if(b.dataset.x==='proy'){if(window.tcIrEst)tcIrEst();return;}
  if(b.dataset.x==='viento'){var p=document.querySelector('#temabar [data-t="blkPrn"]')||document.querySelector('#temas button[data-t="blkPrn"]');window.__tcPasa=1;try{if(p)p.click();}finally{window.__tcPasa=0;}
    var n=0,iv=setInterval(function(){var v=document.getElementById('tcViento');if(v&&v.offsetParent){clearInterval(iv);var nv=document.getElementById('tc-nav'),tb=document.getElementById('temabar'),off=(nv?nv.offsetHeight:0)+(tb&&!tb.hidden?tb.offsetHeight:0)+8;window.scrollTo({top:v.getBoundingClientRect().top+scrollY-off,behavior:'smooth'});if(window.tcIrFijo)tcIrFijo('tcViento');}else if(++n>20)clearInterval(iv);},250);}},true);

/* Escenarios de la crecida (25/12/2026): varios escenarios por puerto, resumen y detalle desplegable, simulación
   sobre el radar (el rojo crece o se retira según la proyección) y aciertos registrados. */
(function(){
  function $(i){return document.getElementById(i);}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function nf(v,d){return (+v).toLocaleString('es-AR',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d});}
  function fd(iso){var p=String(iso||'').split('-');return p.length===3?(+p[2])+'/'+(+p[1]):'';}
  var st=document.createElement('style');st.textContent='#tcEsc{margin:12px 0;padding:12px;border-radius:14px;background:var(--card);border:2px solid #0c3f52;color:var(--ink)}#tcEsc h3{margin:0 0 4px;font-size:1.06rem}#tcEsc select{font:inherit;font-weight:900;font-size:1rem;padding:6px 10px;border-radius:10px;border:2px solid var(--ink);background:transparent;color:var(--ink)}#tcEsc .s{font-size:.76rem;color:var(--soft)}#tcEsc details{margin:6px 0;border-radius:10px;border:1px solid var(--line);border-left:6px solid var(--c)}#tcEsc summary{cursor:pointer;padding:8px 10px;list-style:none}#tcEsc summary::-webkit-details-marker{display:none}#tcEsc summary b{font-weight:900}#tcEsc summary big{float:right;font-weight:900;font-size:1.05rem}#tcEsc .dt{padding:0 10px 10px;font-size:.86rem;line-height:1.45}#tcEsc .dt table{border-collapse:collapse;font-size:.8rem;margin-top:4px}#tcEsc .dt td{padding:2px 8px 2px 0}#tcEsc .sim{margin-top:10px;background:#0b2530;border-radius:12px;overflow:hidden;color:#fff}#tcEsc .sim img{display:block;width:100%}#tcEsc .sim .c{display:flex;gap:6px;align-items:center;padding:6px 8px;font-size:.8rem}#tcEsc .sim .c button{font:inherit;font-weight:800;border:0;border-radius:8px;padding:5px 10px;background:#1f6f8b;color:#fff;cursor:pointer}#tcEsc .sim input{flex:1}';
  document.head.appendChild(st);
  var D=null,T=null,COL={base:'#1f6f8b',regla:'#7b4fc9',brasil:'#c0392b',oficial:'#2f9e5b'};
  var NM=null;fetch('/data/nasa_mapas.json?v='+Math.floor(Date.now()/3e5)).then(function(r){return r.ok?r.json():null;}).then(function(j){NM=j;}).catch(function(){});
  function extras(pto){var L=pto==='Corrientes'?'Corrientes Capital':pto,X=[];if(!NM)return X;var A=NM.agua||{},S=NM.suelo||{};
    if(A.imagen){var k=(A.localidades_km2||{})[L],vg=(A.vigilar||{})[L];X.push({img:A.imagen,txt:'VIIRS (NOAA y NASA), '+fd(A.fecha)+': '+(k!=null?k+' km² de agua fuera de lo normal en '+L:(vg&&vg.km2_agua_fuera_de_lo_normal!=null?vg.km2_agua_fuera_de_lo_normal+' km² de agua fuera de lo normal en '+L:'agua fuera de lo normal en la provincia'))+'. Ve el agua todos los días, salvo con nubes.'});}
    if(S.imagen){var q=(S.localidades||{})[L];X.push({img:S.imagen,txt:'SMAP (NASA), humedad del suelo, '+fd(S.fecha)+': '+(q?L+' '+q.estado+' ('+nf(q.m3m3,2)+' m³/m³)':'humedad del suelo en la provincia')+'. Un suelo saturado no absorbe la lluvia: con el río alto, el agua no tiene salida.'});}
    var R=(NM.radar||{})[L];if(R&&R.imagen)X.push({img:R.imagen,txt:'Sentinel-1 (ESA), radar, '+fd(R.fecha)+': imagen completa, época seca contra ahora. '+(R.km2_agua_nueva!=null?nf(R.km2_agua_nueva,1)+' km² de agua nueva.':'')});
    return X;}
  function sim(c,o,pto){var S=o.simulacion;if(!S||!S.cuadros||S.cuadros.length<2){c.innerHTML='';return;}
    var C=S.cuadros.map(function(q){return {img:q.img,txt:fd(q.fecha)+(q.real?' · imagen real del radar':' · simulación, '+q.escenario)+' · río '+nf(q.h)+' m · agua nueva ≈ '+nf(q.km2,1)+' km²'};}).concat(extras(pto)),k=0,pl=true,MS=3200;
    c.innerHTML='<div class="sim"><div class="c"><b style="flex:1">🛰️ Simulación sobre el radar y otros satélites</b><button type="button" data-a="z">⛶ Ampliar</button></div><img alt="Simulación del agua nueva" style="cursor:zoom-in"><div class="c"><button type="button" data-a="p">⏸</button><input type="range" min="0" max="'+(C.length-1)+'" value="0" aria-label="Cuadro"></div><div class="c" data-a="t" style="color:#ffd27a;font-weight:800"></div><div class="c s" style="color:#bfe3ee">'+esc(S.nota)+' Al final: lo que muestran el VIIRS (agua) y el SMAP (humedad del suelo).</div></div>';
    var im=c.querySelector('img'),bt=c.querySelector('[data-a="p"]'),rg=c.querySelector('input'),tx=c.querySelector('[data-a="t"]'),M=null;
    function ver(){var q=C[k];im.src=q.img;rg.value=k;tx.textContent=q.txt;if(M){M.querySelector('img').src=q.img;M.querySelector('.t').textContent=q.txt;M.querySelector('input').value=k;M.querySelector('[data-a="p"]').textContent=pl?'⏸ Pausar':'▶ Seguir';}}
    function tog(){pl=!pl;bt.textContent=pl?'⏸':'▶';ver();}
    function abrir(){if(M)return;M=document.createElement('div');M.style.cssText='position:fixed;inset:0;z-index:2147483646;background:#05141a;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px;color:#fff';
      M.innerHTML='<button type="button" data-a="x" aria-label="Cerrar" style="position:absolute;top:10px;right:12px;font:inherit;font-size:1.6rem;font-weight:900;background:#fff;color:#0b2530;border:0;border-radius:50%;width:44px;height:44px;cursor:pointer">✕</button><img alt="" style="max-width:100%;max-height:72vh;object-fit:contain;border-radius:8px"><div class="t" style="margin:10px 0 6px;font-weight:800;color:#ffd27a;text-align:center;max-width:900px"></div><div style="display:flex;gap:8px;align-items:center;width:100%;max-width:900px"><button type="button" data-a="a" style="font:inherit;font-weight:900;border:0;border-radius:10px;padding:10px 14px;background:#1f6f8b;color:#fff">‹</button><button type="button" data-a="p" style="font:inherit;font-weight:900;border:0;border-radius:10px;padding:10px 14px;background:#f0a020;color:#0b2530"></button><button type="button" data-a="s" style="font:inherit;font-weight:900;border:0;border-radius:10px;padding:10px 14px;background:#1f6f8b;color:#fff">›</button><input type="range" min="0" max="'+(C.length-1)+'" style="flex:1"></div>';
      document.body.appendChild(M);var pl0=pl;pl=false;bt.textContent='▶';var cerrar=function(){M.remove();M=null;document.removeEventListener('keydown',kd);pl=pl0;bt.textContent=pl?'⏸':'▶';},kd=function(e){if(e.key==='Escape')cerrar();else if(e.key==='ArrowRight'){k=(k+1)%C.length;pl=false;ver();}else if(e.key==='ArrowLeft'){k=(k-1+C.length)%C.length;pl=false;ver();}};
      document.addEventListener('keydown',kd);M.querySelector('[data-a="x"]').onclick=cerrar;M.onclick=function(e){if(e.target===M)cerrar();};
      M.querySelector('[data-a="p"]').onclick=tog;M.querySelector('[data-a="a"]').onclick=function(){k=(k-1+C.length)%C.length;pl=false;bt.textContent='▶';ver();};M.querySelector('[data-a="s"]').onclick=function(){k=(k+1)%C.length;pl=false;bt.textContent='▶';ver();};
      M.querySelector('input').oninput=function(){k=+this.value;pl=false;bt.textContent='▶';ver();};ver();}
    clearInterval(T);T=setInterval(function(){if(pl){k=(k+1)%C.length;ver();}},MS);bt.onclick=tog;rg.oninput=function(){k=+rg.value;pl=false;bt.textContent='▶';ver();};
    c.querySelector('[data-a="z"]').onclick=abrir;im.onclick=abrir;ver();}
  function pintar(){var er=$('estRios');if(!er||!D)return;var c=$('tcEsc');if(!c){c=document.createElement('div');c.id='tcEsc';}
    if(c.parentNode!==er.parentNode||c.previousElementSibling!==er)er.parentNode.insertBefore(c,er.nextSibling);
    var Ps=Object.keys(D.puertos||{});if(!Ps.length)return;var sel=null;try{sel=localStorage.getItem('tc_hasta');}catch(e){}if(Ps.indexOf(sel)<0)sel=Ps.indexOf('Corrientes')>=0?'Corrientes':Ps[0];
    var key=D.actualizado+sel;if(c.dataset.k===key)return;c.dataset.k=key;var o=D.puertos[sel];
    c.innerHTML='<h3>📊 Escenarios de la crecida</h3><p class="s" style="margin:0 0 6px">Varias formas de calcular lo que viene, con lo que acertó cada una. Actualizado '+esc(D.actualizado)+'.</p><select aria-label="Puerto">'+Ps.map(function(p){return '<option value="'+esc(p)+'"'+(p===sel?' selected':'')+'>'+esc(p==='Corrientes'?'Corrientes Capital':p)+'</option>';}).join('')+'</select>'+
      '<p style="margin:8px 0 4px"><b>Hoy: '+nf(o.actual)+' m</b>'+(o.evacuacion!=null?' (evacuación '+nf(o.evacuacion)+' m)':'')+(o.peor?'. <b>Peor escenario:</b> '+esc(o.peor.nombre.charAt(0).toLowerCase()+o.peor.nombre.slice(1))+', '+nf(o.peor.h)+' m el '+fd(o.peor.fecha)+' (hasta '+nf(o.peor.h_con_margen)+' m con su margen).':'')+'</p>'+
      o.escenarios.map(function(s){var m=s.pron.length?s.pron.reduce(function(a,b){return b[1]>=a[1]?b:a;}):null,v=s.verificacion;
        return '<details style="--c:'+(COL[s.id]||'#888')+'"><summary><big style="color:'+(COL[s.id]||'#888')+'">'+(m?nf(m[1])+' m':'s/d')+'</big><b>'+esc(s.nombre)+'</b><br><span class="s">'+esc(s.resumen)+(m?' Máximo el '+fd(m[0])+(s.margen?', ±'+Math.round(s.margen*100)+' cm':''):'')+'</span><br><span class="s">'+(v?'Viene acertando el '+v.aciertos_pct+' % ('+v.n+' estimaciones, error medio '+v.error_medio_cm+' cm)':'Aciertos: se empiezan a medir cuando venzan las fechas estimadas')+' · Tocá para el detalle ▾</span></summary>'+
          '<div class="dt"><p>'+esc(s.detalle)+'</p>'+(s.pron.length?'<table>'+s.pron.map(function(q){return '<tr><td>'+fd(q[0])+'</td><td><b>'+nf(q[1])+' m</b></td></tr>';}).join('')+'</table>':'')+(v?'<p class="s">Sesgo: '+(v.sesgo_cm>0?'estima de más ':'estima de menos ')+Math.abs(v.sesgo_cm)+' cm en promedio.</p>':'')+'</div></details>';}).join('')+
      '<div class="simc"></div><p class="s">'+esc(D.nota)+(D.verificacion_satelite&&D.verificacion_satelite.n?' Simulación contra radar: error medio del área '+D.verificacion_satelite.error_medio_pct+' % ('+D.verificacion_satelite.n+' comparaciones).':'')+' Las lluvias fuertes locales no entran en estos cálculos.</p>';
    c.querySelector('select').onchange=function(){try{localStorage.setItem('tc_hasta',this.value);}catch(e){}c.dataset.k='';[].forEach.call(document.querySelectorAll('.tc-hasta'),function(x){x.dataset.v='';});pintar();};
    sim(c.querySelector('.simc'),o,sel);}
  function cargar(){fetch('/data/escenarios_rio.json?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).then(function(j){if(j){D=j;window.tcESC=j;[].forEach.call(document.querySelectorAll('.tc-hasta'),function(x){x.dataset.v='';});pintar();}}).catch(function(){});}
  var IN=0;function ini(){if(!$('inicioTop')){if(++IN<40)setTimeout(ini,500);return;}cargar();setInterval(cargar,10*6e4);var k=0,t=setInterval(function(){pintar();if(++k>20){clearInterval(t);setInterval(pintar,5000);}},1000);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* ¿Cuándo llueve? (25/12/2026): ranking de ciudades por probabilidad de lluvia en las próximas 24 horas, con hora
   de inicio, intensidad y alerta vigente si la hay; en la portada después de las alertas y en Pronóstico. */
(function(){
  function $(i){return document.getElementById(i);}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function nf(v,d){return (+v).toLocaleString('es-AR',{minimumFractionDigits:d==null?1:d,maximumFractionDigits:d==null?1:d});}
  function up(x){return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();}
  var DS=['dom','lun','mar','mié','jue','vie','sáb'],DEP={'Corrientes Capital':'Capital','Gobernador Virasoro':'Santo Tomé'},CL={rojo:'#c0392b',naranja:'#ef7d12',amarillo:'#e8c21a'},NM={rojo:'roja',naranja:'naranja',amarillo:'amarilla'},OR={rojo:3,naranja:2,amarillo:1};
  var st=document.createElement('style');st.textContent='.tc-llv{margin:10px 0;padding:12px;border-radius:16px;background:var(--card);border:2px solid #2b6cc4;color:var(--ink)}.tc-llv h2{margin:0 0 2px;font-size:1.08rem;font-weight:900}.tc-llv .s{font-size:.75rem;color:var(--soft)}.tc-llv details{border-bottom:1px solid var(--line)}.tc-llv summary{list-style:none;cursor:pointer;display:grid;grid-template-columns:20px 1fr 1.1fr 46px;gap:6px;align-items:center;padding:6px 0;font-size:.88rem}.tc-llv summary::-webkit-details-marker{display:none}.tc-llv summary u{display:block;height:10px;border-radius:5px;text-decoration:none}.tc-llv summary em{font-style:normal;font-weight:900;text-align:right}.tc-llv summary small{display:block;font-size:.7rem;color:var(--soft)}.tc-llv .al{display:inline-block;width:10px;height:10px;border-radius:50%;margin-left:4px;vertical-align:0}.tc-llv .dt{padding:4px 2px 10px 26px;font-size:.86rem;line-height:1.45}.tc-llv .dt .ab{margin:6px 0;padding:7px 9px;border-radius:9px;border-left:5px solid var(--c);background:color-mix(in srgb,var(--c) 12%,transparent);font-weight:700}.tc-llv .hh{display:flex;gap:2px;align-items:flex-end;height:46px;margin-top:6px}.tc-llv .hh i{flex:1;background:#2b6cc4;border-radius:2px 2px 0 0;min-height:1px}.tc-llv .gc{margin:10px 0 0 -26px}.tc-llv .gc details summary{display:block}.tc-llv .cz{display:block;width:100%;margin-top:8px;font:inherit;font-weight:800;font-size:.86rem;padding:8px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer}.tc-llv .hx{display:flex;justify-content:space-between;font-size:.66rem;color:var(--soft)}';
  document.head.appendChild(st);
  var P=null;
  function hora(t){return t.getHours()+' h';}
  function dia(t){var n=new Date(),k=Math.round((new Date(t.getFullYear(),t.getMonth(),t.getDate())-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);return k===0?'hoy':k===1?'mañana':DS[t.getDay()]+' '+t.getDate();}
  function dur(ms){var m=Math.max(0,Math.round(ms/6e4)),h=Math.floor(m/60);return h?h+' h '+(m%60)+' min':(m%60)+' min';}
  function alerta(c){var dp=up(DEP[c]||c),now=Date.now(),A=((P&&P.smn)||[]).filter(function(a){return a.incluye_corrientes!==false&&(!a.hasta_iso||Date.parse(a.hasta_iso)>now)&&(/toda la provincia/i.test(a.zonas||'')||String(a.zonas||'').split(/\s+-\s+|,\s*|\s+y\s+/).map(up).indexOf(dp)>=0);});
    return A.sort(function(a,b){return OR[b.nivel]-OR[a.nivel]||Date.parse(a.desde_iso)-Date.parse(b.desde_iso);});}
  function datos(){var R=((P||{}).riesgo_horario||{}).ciudades||{},ext=((P||{}).extendido||{}).ciudades||{},now=new Date(),h0=new Date(now.getFullYear(),now.getMonth(),now.getDate(),now.getHours()),fin=new Date(h0.getTime()+24*36e5),out=[];
    Object.keys(R).forEach(function(c){var C=R[c],H=[];(C.horas||[]).forEach(function(h,i){var t=new Date(h+':00:00-03:00');if(t>=h0&&t<fin)H.push({t:t,p:(C.lluvia_prom||[])[i]||0,mx:(C.lluvia_max||[])[i]||0,m:(C.modelos_con_lluvia||[])[i]||0});});if(!H.length)return;
      var acu=Math.max.apply(null,H.map(function(x){return x.m;}))/((P.riesgo_horario.modelos||[1,2,3]).length||3)*100,E=ext[c]||{},dias=[E.hoy].concat(E.dias||[]).filter(Boolean),dp=0;
      H.forEach(function(x){var f=x.t.getFullYear()+'-'+String(x.t.getMonth()+1).padStart(2,'0')+'-'+String(x.t.getDate()).padStart(2,'0');if(x.p>=0.2)dias.forEach(function(d){if(d.fecha===f)dp=Math.max(dp,d.prob||0);});});
      var p=Math.round(Math.max(acu,dp)),tot=H.reduce(function(a,x){return a+x.p;},0),ini=H.filter(function(x){return x.p>=0.5||x.m>=2;})[0],pico=H.reduce(function(a,x){return x.p>a.p?x:a;},H[0]),imx=Math.max.apply(null,H.map(function(x){return x.mx;}));
      out.push({c:c,p:tot<0.2&&acu===0?Math.min(p,10):p,tot:tot,ini:ini,pico:pico,imx:imx,H:H,A:alerta(c)});});
    return out.sort(function(a,b){return b.p-a.p||b.tot-a.tot;});}
  function int(mm){return mm>=20?'intensa':mm>=8?'fuerte':mm>=2?'moderada':'débil';}
  function pintar(id,parent,ref){if(!parent||!P)return;var el=$(id);if(!el){el=document.createElement('section');el.id=id;el.className='tc-llv';}
    if(el.parentNode!==parent||(ref&&el.previousElementSibling!==ref)){if(ref&&ref.parentNode===parent)parent.insertBefore(el,ref.nextSibling);else parent.insertBefore(el,parent.firstChild);}
    var D=datos();if(!D.length)return;var key=P.actualizado+'|'+new Date().getHours()+'|'+D.map(function(x){return x.A.length;}).join('');if(el.dataset.k===key)return;
    var ab=[].map.call(el.querySelectorAll('details[open]'),function(d){return d.dataset.c;});el.dataset.k=key;var mx=Math.max(1,D[0].tot);
    el.innerHTML='<h2>🌧️ ¿Cuándo llueve? Próximas 24 horas</h2><p class="s" style="margin:0 0 6px">Ranking por probabilidad de lluvia. Tocá una ciudad para ver a qué hora empieza, con qué intensidad y si tiene alerta.</p>'+
      D.map(function(x,i){var a=x.A[0],col=x.p>=70?'#2b6cc4':x.p>=40?'#5aa9e6':x.p>=15?'#a8d4ef':'#d7e6ee';
        var res=x.ini?'desde '+dia(x.ini.t)+' '+hora(x.ini.t)+', '+nf(x.tot)+' mm':(x.tot>=0.2?'lluvia débil, '+nf(x.tot)+' mm':'sin lluvia prevista');
        return '<details data-c="'+esc(x.c)+'"'+(ab.indexOf(x.c)>=0?' open':'')+'><summary><span>'+(i+1)+'</span><span><b>'+esc(x.c.replace('Gobernador Virasoro','Virasoro'))+'</b>'+(a?'<span class="al" title="Alerta '+NM[a.nivel]+'" style="background:'+CL[a.nivel]+'"></span>':'')+'<small>'+res+'</small></span><span><u style="width:'+Math.max(3,x.p)+'%;background:'+col+'"></u></span><em>'+x.p+' %</em></summary>'+
          '<div class="dt">'+(x.A.length?x.A.map(function(a){var n=Date.now(),d=Date.parse(a.desde_iso),h=Date.parse(a.hasta_iso),dd=new Date(d),hh=new Date(h+1000);return '<div class="ab" style="--c:'+CL[a.nivel]+'">⚠️ Alerta '+NM[a.nivel]+' del SMN por '+esc(a.fenomeno)+': '+dia(dd)+' de '+hora(dd)+' a '+(dia(hh)===dia(dd)?'':dia(hh)+' ')+hora(hh)+'. '+(n<d?'Comienza en '+dur(d-n)+'.':'En curso, termina en '+dur(h-n)+'.')+(a.rango_mm?' '+a.rango_mm[0]+' a '+a.rango_mm[1]+' mm.':'')+'</div>';}).join(''):'<p class="s" style="margin:0 0 4px">Sin alertas del SMN para esta zona.</p>')+
          (x.ini?'<p>Empezaría <b>'+dia(x.ini.t)+' a las '+hora(x.ini.t)+'</b>. Lo más intenso, <b>'+dia(x.pico.t)+' a las '+hora(x.pico.t)+'</b> (lluvia '+int(x.pico.p)+'). Total esperado: <b>'+nf(x.tot)+' mm</b>; en el peor escenario de los modelos, hasta '+nf(x.imx)+' mm en una hora.</p>':'<p>No se espera lluvia significativa en las próximas 24 horas.</p>')+
          '<div class="hh">'+x.H.map(function(h){return '<i title="'+hora(h.t)+': '+nf(h.p)+' mm" style="height:'+Math.max(2,Math.min(100,h.p/Math.max(1,Math.max.apply(null,x.H.map(function(q){return q.p;})))*100))+'%"></i>';}).join('')+'</div><div class="hx"><span>'+hora(x.H[0].t)+'</span><span>'+hora(x.H[Math.floor(x.H.length/2)].t)+'</span><span>'+hora(x.H[x.H.length-1].t)+'</span></div><button type="button" class="tcVerG" data-c="'+esc(x.c)+'" style="display:block;width:100%;margin:8px 0;padding:10px;border:0;border-radius:10px;background:#0c3f52;color:#fff;font:inherit;font-weight:800;cursor:pointer">📊 Ver el gráfico de '+esc(x.c.replace('Gobernador Virasoro','Virasoro'))+': lluvia caída y esperada</button><button type="button" class="cz">Cerrar ▲</button></div></details>';}).join('')+
      '<p class="s" style="margin-top:6px">Probabilidad: acuerdo entre los modelos GFS, ICON y ECMWF y pronóstico diario por localidad (estimación, no oficial). Las alertas son oficiales del SMN. Actualizado '+esc(P.riesgo_horario.actualizado||P.actualizado||'')+'.</p>';
    [].forEach.call(el.querySelectorAll('details'),function(d){var g=function(){if(!d.open)return;var gc=d.querySelector('.gc');if(gc&&!gc.dataset.ok&&window.tcLluviaComp){gc.dataset.ok=1;try{tcLluviaComp(gc,{n:d.dataset.c,dep:DEP[d.dataset.c]||d.dataset.c,ref:d.dataset.c});}catch(e){}}};d.addEventListener('toggle',g);g();d.querySelector('.cz').onclick=function(){d.open=false;d.scrollIntoView({behavior:'smooth',block:'nearest'});};});}
  function todo(){var top=$('inicioTop');if(top){var ar=$('tcAleRes');pintar('tcLlueve',top,ar&&ar.parentNode===top?ar:($('temas')&&$('temas').parentNode===top?$('temas'):null));}
    var v2=$('tcLlueve2');if(v2)v2.remove();}
  function cargar(){fetch('/data/pron.json?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).then(function(j){if(j){P=j;[$('tcLlueve'),$('tcLlueve2')].forEach(function(e){if(e)e.dataset.k='';});todo();}}).catch(function(){});}
  var IN=0;function ini(){if(!$('inicioTop')){if(++IN<40)setTimeout(ini,500);return;}cargar();setInterval(cargar,10*6e4);var k=0,t=setInterval(function(){todo();if(++k>20){clearInterval(t);setInterval(todo,5000);}},1000);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Mapas por departamento (alertas y lluvia): nombre de cada departamento sobre el mapa (25/12/2026). */
(function(){
  var N={CAPITAL:'Capital',ITATI:'Itatí','BERON DE ASTRADA':'B. de Astrada','GENERAL PAZ':'Gral. Paz',MERCEDES:'Mercedes',CONCEPCION:'Concepción','SAN ROQUE':'San Roque',SALADAS:'Saladas',MBURUCUYA:'Mburucuyá','SAN LUIS DEL PALMAR':'S. L. del Palmar','SANTO TOME':'Santo Tomé','GENERAL ALVEAR':'Gral. Alvear','SAN MARTIN':'San Martín','PASO DE LOS LIBRES':'P. de los Libres','MONTE CASEROS':'Monte Caseros','CURUZU CUATIA':'Curuzú Cuatiá',SAUCE:'Sauce',ESQUINA:'Esquina',ITUZAINGO:'Ituzaingó','SAN MIGUEL':'San Miguel',GOYA:'Goya',LAVALLE:'Lavalle','BELLA VISTA':'Bella Vista',EMPEDRADO:'Empedrado','SAN COSME':'San Cosme'};
  var AJ={CAPITAL:[-6,-4],'SAN COSME':[2,3],ITATI:[0,-2],EMPEDRADO:[0,2]};
  function etiquetar(svg){if(!svg||svg.__et)return;var P=svg.querySelectorAll('path');if(P.length<20)return;var ns='http://www.w3.org/2000/svg',g=document.createElementNS(ns,'g');g.setAttribute('pointer-events','none');var ok=0;
    [].forEach.call(P,function(p){var t=p.querySelector('title'),k=t?t.textContent.split(':')[0].trim():'';if(!N[k])return;var b;try{b=p.getBBox();}catch(e){return;}if(!b.width)return;var a=AJ[k]||[0,0];
      var x=document.createElementNS(ns,'text');x.setAttribute('x',b.x+b.width/2+a[0]);x.setAttribute('y',b.y+b.height/2+a[1]);x.setAttribute('text-anchor','middle');x.setAttribute('dominant-baseline','middle');
      x.setAttribute('font-size',b.width<18?'5.6':'7');x.setAttribute('font-weight','700');x.setAttribute('fill','#13262d');x.setAttribute('stroke','#fff');x.setAttribute('stroke-width','1.8');x.setAttribute('paint-order','stroke');x.setAttribute('font-family','system-ui,Arial,sans-serif');x.textContent=N[k];g.appendChild(x);ok++;});
    if(ok){svg.appendChild(g);svg.__et=1;}}
  function todo(){[].forEach.call(document.querySelectorAll('#tcAleRes svg,#tcLluFija svg'),function(s){if(s.getBoundingClientRect().width)etiquetar(s);});}
  var mo=new MutationObserver(function(){clearTimeout(mo.t);mo.t=setTimeout(todo,60);});
  function ini(){mo.observe(document.body,{childList:true,subtree:true});todo();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();
})();

/* Sin mapas de alertas repetidos (25/12/2026): el mapa del recuadro de alertas resumido reemplaza al mini mapa
   debajo del satélite y al mapa del detalle por zona. */
(function(){var st=document.createElement('style');st.textContent='#tc-mapa-mini,#alertMapC{display:none!important}';document.head.appendChild(st);})();

/* Escuchar las novedades (26/12/2026): audio con voz de las alertas, el clima, los ríos y la lluvia esperada,
   para quien no ve bien o no lee con facilidad. Lo graba la tarea voz_novedades.py en cada actualización. */
(function(){var st=document.createElement('style');st.textContent=
  '#tcVoz{margin:10px 0 12px;padding:12px;border-radius:14px;background:#0b2530;color:#fff;border:2px solid #ffd27a}#tcVoz button.tv{font:inherit;font-weight:900;font-size:1.08rem;width:100%;padding:14px;border:0;border-radius:12px;background:#ffd27a;color:#0b2530;cursor:pointer}'+
  '#tcVoz .s{font-size:.78rem;color:#bfe3ee;margin-top:6px;text-align:center}#tcVoz .h{font-weight:900;font-size:1.1rem;color:#ffd27a;margin-bottom:2px}#tcVoz .nv{background:#e53935;color:#fff;border-radius:6px;padding:1px 6px;font-size:.7rem;vertical-align:2px}#tcVoz .s0{font-size:.78rem;color:#bfe3ee;margin-bottom:8px}#tcVoz audio{width:100%;margin-top:8px}#tcVoz details{margin-top:6px;font-size:.88rem;line-height:1.45}#tcVoz summary{cursor:pointer;color:#ffd27a;font-weight:800}#tcVoz p{margin:6px 0}';
  document.head.appendChild(st);var V=null;
  function poner(){var t=document.getElementById('temas');if(!t||!V||!V.audio)return;var el=document.getElementById('tcVoz');
    if(!el){el=document.createElement('div');el.id='tcVoz';var ref=t.querySelector('.temas-s');if(ref)ref.parentNode.insertBefore(el,ref.nextSibling);else t.insertBefore(el,t.firstChild);}
    if(el.dataset.v===V.actualizado)return;el.dataset.v=V.actualizado;var m=Math.max(1,Math.round((V.total||60)/60));
    var es=function(x){return String(x).replace(/[<>&]/g,'');},SS=(V.secciones||[]).filter(function(x){return x.titulo;});
    el.innerHTML='<div class="h">🗞️ RESUMEN DEL DÍA <span class="nv">NUEVO</span></div><div class="s0">Se arma solo con los datos oficiales del momento. Actualizado '+es(V.actualizado)+'</div>'+
      '<button type="button" class="tv" aria-label="Escuchar en voz alta el resumen del día">🔊 Escuchar el resumen ('+((V.total||60)<75?'1 minuto':(V.total||60)<105?'un minuto y medio':'unos '+m+' minutos')+')</button><audio preload="none" controls hidden></audio>'+
      SS.slice(0,2).map(function(x){return '<p><b>'+es(x.titulo)+'.</b> '+es(x.texto.replace(/^Evacuados:\s*(.)/,function(_,c){return c.toUpperCase();}))+'</p>';}).join('')+
      (SS.length>2?'<details><summary>Ver todo el resumen ('+SS.slice(2).map(function(x){return es(x.titulo).toLowerCase();}).join(', ')+')</summary>'+SS.slice(2).map(function(x){return '<p><b>'+es(x.titulo)+'.</b> '+es(x.texto.replace(/^Evacuados:\s*(.)/,function(_,c){return c.toUpperCase();}))+'</p>';}).join('')+'</details>':'')+
      '<div class="s">Voz sintética. Las estimaciones de lluvia son de modelos, no oficiales.</div>';
    var b=el.querySelector('.tv'),au=el.querySelector('audio');au.src=V.audio+'?v='+encodeURIComponent(V.actualizado);
    b.onclick=function(){au.hidden=false;if(au.paused){au.play().catch(function(){});b.textContent='⏸ Pausar';}else{au.pause();b.textContent='🔊 Seguir escuchando';}};
    au.onended=function(){b.textContent='🔊 Escuchar de nuevo';};}
  function cargar(){fetch('/data/voz.json?v='+Math.floor(Date.now()/3e5),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).then(function(d){if(d){var el=document.getElementById('tcVoz'),au=el&&el.querySelector('audio');if(au&&!au.paused)return;V=d;poner();}}).catch(function(){});}
  function ini(){cargar();setInterval(cargar,3e5);setInterval(poner,4000);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ini);else ini();})();

/* Crecidas por puerto frente a otros Niños (28/12/2026): ranking dinámico del máximo de esta crecida contra los
   picos publicados de cada puerto, y registro de las marcas superadas (data/cotas_ranking.json, GitHub). */
(function(){if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;
 function nf(v){return Number(v).toFixed(2).replace('.',',');}function fe(f){var p=String(f||'').split('-');return p.length>=3?(+p[2].slice(0,2))+'/'+(+p[1]):f;}
 function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
 function armar(D){var P=D.puertos||[],con=P.filter(function(p){return p.ranking&&p.ranking.length;}),sin=P.filter(function(p){return !(p.ranking&&p.ranking.length);});
  var rec=con.filter(function(p){return p.record&&p.maximo_actual>p.record.h;}),S=D.superadas||[];
  var h='<details class="zdet" id="tcCotas" style="margin:10px 0"><summary><span class="zi">🏆</span><span><b>Esta crecida frente a otros Niños, puerto por puerto</b><small>Ranking de alturas máximas, récord de 1983 y marcas superadas. Se actualiza solo. Tocá para ver.</small></span><span class="zc">›</span></summary><div style="padding:6px 12px 12px">';
  h+='<p style="margin:6px 0 10px;font-weight:700">'+(rec.length?'⚠️ Esta crecida ya superó el récord histórico publicado en: '+rec.map(function(p){return esc(p.puerto)+' ('+nf(p.maximo_actual)+' m, récord de '+p.record.anio+': '+nf(p.record.h)+' m)';}).join('; ')+'.':'Por ahora, en ningún puerto con dato histórico publicado esta crecida superó el récord. En Corrientes el récord es el de 1983, con '+nf(9.02)+' m.')+'</p>';
  var nc=Math.max.apply(null,con.map(function(p){return p.ranking.length;}).concat([1])),TH='style="padding:5px 3px;text-align:center;background:#1f6f8b;color:#fff;font-size:.74rem;white-space:nowrap"',TD='style="padding:5px 3px;text-align:center;border-top:1px solid rgba(127,127,127,.25);font-size:.74rem;white-space:nowrap"';
  h+='<p style="margin:4px 0 6px;font-size:.86rem">Cada fila es un puerto; de izquierda a derecha, las crecidas de mayor a menor altura. <b style="color:#d84315">En naranja, esta crecida</b>: si supera el récord, pasa a la columna 1.</p><div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%"><tr><th '+TH+'>Puerto</th>';
  for(var c=1;c<=nc;c++)h+='<th '+TH+'>'+c+'º</th>';h+='<th '+TH+'>Al récord</th></tr>';
  con.forEach(function(p){h+='<tr><td '+TD.replace('center','left')+'><b style="white-space:normal">'+esc(p.puerto)+'</b></td>';
   for(var c=0;c<nc;c++){var r=p.ranking[c];h+='<td '+(r&&r.actual?TD.replace('style="','style="background:#d84315;color:#fff;font-weight:800;'):TD)+'>'+(r?(r.actual?'Actual':esc(r.evento))+'<br><b>'+nf(r.h)+' m</b>'+(r.actual?'<br><small>'+fe(r.fecha)+'</small>':''):'')+'</td>';}
   h+='<td '+TD+'>'+(p.falta_record_m>0?'<b>'+nf(p.falta_record_m)+' m</b>':'<b>¡récord!</b>')+'</td></tr>';});
  h+='</table></div>';
  if(sin.length)h+='<h4 style="margin:12px 0 4px">Puertos sin pico histórico publicado: máximo de esta crecida</h4><table style="width:100%;border-collapse:collapse;font-size:.86rem">'+sin.map(function(p){return '<tr style="border-top:1px solid rgba(127,127,127,.25)"><td style="padding:4px">'+esc(p.puerto)+' <small style="opacity:.7">('+esc(p.rio)+')</small></td><td style="padding:4px;text-align:right"><b>'+nf(p.maximo_actual)+' m</b> <small>('+fe(p.fecha_maximo)+')</small></td></tr>';}).join('')+'</table>';
  h+='<h4 style="margin:12px 0 4px">Registro: marcas de otros años superadas en esta crecida</h4>'+(S.length?'<ul style="margin:0;padding-left:18px;font-size:.88rem">'+S.map(function(x){return '<li><b>'+esc(x.puerto)+'</b>: superó la marca de '+esc(x.marca_anio)+' ('+nf(x.marca_m)+' m) el '+fe(x.fecha_hora)+', con '+nf(x.altura_que_la_supero_m)+' m.</li>';}).join('')+'</ul>':'<p style="margin:0;font-size:.88rem">Todavía ninguna.</p>')+
   '<p style="font-size:.78rem;opacity:.8;margin:10px 0 0">'+esc(D.nota||'')+' Fuentes: '+esc(D.fuente||'')+' Actualizado '+esc(D.actualizado||'')+'. Registro completo en <a href="/data/registro/cotas_superadas.csv">cotas_superadas.csv</a>.</p></div></details>';
  return h;}
 var n=0,iv=setInterval(function(){var dn=document.getElementById('ninoDet');if(!dn&&++n<60)return;clearInterval(iv);if(!dn||document.getElementById('tcCotas'))return;
  fetch('/data/cotas_ranking.json?v='+Math.floor(Date.now()/6e5),{cache:'no-cache'}).then(function(r){return r.json();}).then(function(D){var s=dn.querySelector('summary');(s||dn).insertAdjacentHTML(s?'afterend':'afterbegin',armar(D));}).catch(function(){});},500);
})();

/* Aviso por tormenta fuerte en la Capital: recuerda diciembre de 2025 y suma las zonas anegadas hoy por el río */
(function(){try{
  if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;
  var v='?v='+Math.floor(Date.now()/600000);
  function j(u){return fetch(u+v,{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});}
  Promise.all([j('/data/fuentes/smn_alertas_local.json'),j('/data/eventos_referencia.json'),j('/data/puertos.json'),j('/data/pron.json')]).then(function(R){
    var A=R[0],E=R[1]&&R[1].eventos&&R[1].eventos[0],P=R[2]||{},now=Date.now();if(!E)return;
    var al=((A&&A.alertas)||[]).filter(function(a){var h=Date.parse(a.hasta_iso||'');return a.incluye_capital&&(!h||h>now)&&/torment|lluvi/i.test(a.fenomeno||'')&&(/naranja|rojo/i.test(a.nivel||'')||(a.rango_mm&&+a.rango_mm[1]>=60));});
    var esc0=function(x){return String(x==null?'':x).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});};
    (function reg(n){var nd=document.getElementById('ninoDet');if(!nd){if(n<20)setTimeout(function(){reg(n+1);},1000);return;}if(document.getElementById('tcRefReg'))return;
      var r=document.createElement('details');r.id='tcRefReg';r.style.cssText='margin:10px 0;padding:8px 10px;border:1px solid #c9b8b4;border-radius:8px';
      r.innerHTML='<summary><b>📚 Tormenta de referencia: diciembre de 2025</b></summary>'+E.lluvia.map(function(x){return '<p style="margin:6px 0"><b>'+esc0(x.fecha)+':</b> '+esc0(x.dato)+'</p>';}).join('')+
        '<p style="margin:6px 0"><b>Río:</b> '+esc0(E.rio_nota)+' '+esc0(E.capacidad_desagues)+'</p><p style="margin:6px 0"><b>Barrios anegados:</b> '+E.barrios.map(esc0).join(', ')+'.</p><p style="margin:6px 0"><b>Calles:</b> '+E.calles.map(esc0).join('; ')+'.</p><p style="margin:6px 0"><b>Evacuados:</b> '+esc0(E.evacuados)+'</p><p style="margin:6px 0"><b>Si ocurriera hoy:</b> '+esc0(E.simulacion_hoy)+' <a href="/barrio/">Probalo en el simulador por barrio</a>.</p><p style="margin:6px 0;font-size:13px">Fuentes: '+E.fuentes.map(function(f){return '<a href="'+esc0(f.u)+'" target="_blank" rel="noopener">'+esc0(f.t)+'</a>';}).join(' · ')+'</p>';
      nd.appendChild(r);})(0);
    if(!al.length)return;
    var a=al[0],esc=function(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});};
    var zr=(P.zonas_actuales||[]).filter(function(z){return /Corrientes Capital/i.test(z.puerto||'');}).map(function(z){return esc(z.breve||z.texto)+' ('+esc(z.fecha)+')';});
    var d=document.createElement('section');d.id='tcRef2025';
    d.style.cssText='margin:12px 0;padding:12px 14px;border:2px solid #b3261e;border-radius:10px;background:#fff4f2;color:#3b0d0a;font-size:15px;line-height:1.45';
    d.innerHTML='<b>⚠️ Alerta '+esc(a.nivel)+' por '+esc(a.fenomeno)+' en la Capital'+(a.rango_mm?' ('+a.rango_mm[0]+' a '+a.rango_mm[1]+' mm)':'')+', '+esc(a.desde)+' a '+esc(a.hasta)+'.</b> Fuente: SMN.'+
      '<p style="margin:8px 0 4px">En diciembre de 2025 cayeron unos 300 mm en 30 horas, con el río en 3,89 m, y se anegaron: '+E.barrios.map(esc).join(', ')+'. Calles críticas: '+E.calles.map(esc).join('; ')+'.</p>'+
      '<p style="margin:4px 0">Hoy el Paraná está muy alto y los desagües casi no descargan: una lluvia mucho menor puede producir anegamientos parecidos o más largos.'+(zr.length?' Zonas ya anegadas por el río: '+zr.join('; ')+'.':'')+'</p>'+
      '<p style="margin:4px 0 0"><a href="/barrio/">Simulá tu barrio con la tormenta de 2025</a>. Estimación del Tablero Ciudadano, no oficial.</p>';
    (function put(n){var t=document.getElementById('tcDest');if(t&&t.parentNode){t.parentNode.insertBefore(d,t);return;}if(n<20)setTimeout(function(){put(n+1);},1000);else document.body.insertBefore(d,document.body.firstChild);})(0);
  });
}catch(e){}})();

/* Lluvia caída y esperada, hora por hora, para la localidad que elija el vecino: barras medidas (últimas 24 h),
   barras esperadas (próximas 24 h, promedio de los modelos) y el "techito" con la duración de la alerta del SMN */
(function(){try{
  if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;
  var DEP={'Corrientes Capital':'Capital','Paso de la Patria':'San Cosme','Itatí':'Itatí','San Luis del Palmar':'San Luis del Palmar','Empedrado':'Empedrado','Goya':'Goya','Esquina':'Esquina','Bella Vista':'Bella Vista','Saladas':'Saladas','Mercedes':'Mercedes','Curuzú Cuatiá':'Curuzú Cuatiá','Paso de los Libres':'Paso de los Libres','Santo Tomé':'Santo Tomé','Gobernador Virasoro':'Santo Tomé','Ituzaingó':'Ituzaingó','Monte Caseros':'Monte Caseros','Isla Apipé':'Ituzaingó'};
  var COL={rojo:'#c62828',naranja:'#ef7d12',amarillo:'#e8c100'},ORD={amarillo:1,naranja:2,rojo:3};
  var P=null,L=null,A=null,loc=null;
  function j(u){return fetch(u+'?v='+Math.floor(Date.now()/600000),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});}
  function esc(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function nf(v){return String(Math.round(v*10)/10).replace('.',',');}
  function hk(t){return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0')+'T'+String(t.getHours()).padStart(2,'0');}
  function medidas(){var out={},e=null;(L&&L.estaciones||[]).forEach(function(x){if(x.localidad===loc&&(!e||(e.total==null&&x.total!=null)))e=x;});
    var C=(L&&L.columnas)||[],m=String(C[0]||'').match(/(\d+)\/(\d+) (\d+)/);if(!e||!m)return {e:e,v:out};
    var n=new Date(),t=new Date(n.getFullYear(),+m[2]-1,+m[1],+m[3]);if(t-n>40*864e5)t.setFullYear(t.getFullYear()-1);
    (e.valores||[]).forEach(function(v,i){if(v!=null)out[hk(new Date(t.getTime()+i*36e5))]=+v||0;});return {e:e,v:out};}
  function pintar(){var box=document.getElementById('tcLlH');if(!box||!P)return;var R=((P.riesgo_horario||{}).ciudades||{}),C=R[loc];if(!C){loc='Corrientes Capital';C=R[loc];}if(!C)return;
    var now=new Date(),h0=new Date(now.getFullYear(),now.getMonth(),now.getDate(),now.getHours()),T=[];for(var i=-23;i<=24;i++)T.push(new Date(h0.getTime()+i*36e5));
    var M=medidas(),E={},X={};C.horas.forEach(function(h,i){E[h]=C.lluvia_prom[i]||0;X[h]=C.lluvia_max[i]||0;});
    var dep=DEP[loc]||loc,al=((A&&A.alertas)||[]).filter(function(a){return (a.departamentos||[]).indexOf(dep)>=0&&Date.parse(a.hasta_iso)>now-0;});
    var seen={};al=al.filter(function(a){var k=a.nivel+String(a.desde_iso).slice(0,13)+String(a.hasta_iso).slice(0,13);if(seen[k])return false;seen[k]=1;return true;});
    var vals=T.map(function(t,i){var k=hk(t);return i<23?(M.v[k]!=null?M.v[k]:null):(E[k]!=null?E[k]:null);}),mx=Math.max(4,Math.max.apply(null,vals.map(function(v){return v||0;}))*1.15);
    var W=640,H=270,x0=40,x1=W-8,y0=46,y1=200,bw=(x1-x0)/48,fut=vals.slice(23),pk=Math.max.apply(null,fut.map(function(v){return v||0;})),svg='';
    for(var g=0;g<=mx;g+=Math.max(1,Math.round(mx/4))){var yy=y1-(y1-y0)*g/mx;svg+='<line x1="'+x0+'" x2="'+x1+'" y1="'+yy+'" y2="'+yy+'" stroke="#2b4a56" stroke-width="1"/><text x="'+(x0-4)+'" y="'+(yy+4)+'" font-size="16" fill="#9fb3bd" text-anchor="end">'+g+'</text>';}
    al.forEach(function(a){var d=new Date(a.desde_iso),f=new Date(a.hasta_iso),ia=(d-T[0])/36e5,ib=(f-T[0])/36e5+1/60;ia=Math.max(0,ia);ib=Math.min(48,ib);if(ib<=ia)return;var c=COL[a.nivel]||COL.amarillo;
      svg+='<rect x="'+(x0+ia*bw)+'" y="'+(y0-30-(a.nivel==='naranja'||a.nivel==='rojo'?0:0))+'" width="'+((ib-ia)*bw)+'" height="14" rx="3" fill="'+c+'"><title>Alerta '+esc(a.nivel)+' '+esc(a.desde)+' a '+esc(a.hasta)+'</title></rect><rect x="'+(x0+ia*bw)+'" y="'+(y0-16)+'" width="'+((ib-ia)*bw)+'" height="'+(y1-y0+16)+'" fill="'+c+'" opacity=".10"/>';});
    vals.forEach(function(v,i){var t=T[i],k=hk(t),x=x0+i*bw;if(v==null){if(i<23)svg+='<rect x="'+(x+1)+'" y="'+(y1-2)+'" width="'+(bw-2)+'" height="2" fill="#2b4a56"/>';return;}
      var h=(y1-y0)*Math.min(v,mx)/mx,fu=i>=23,c=fu?(pk>=1&&v>=pk*0.6?'#e53935':'#ff9800'):'#4fc3f7';
      svg+='<rect class="'+(fu&&pk>=1&&v>=pk*0.6?'tcLlPk':'')+'" x="'+(x+1)+'" y="'+(y1-h)+'" width="'+(bw-2)+'" height="'+Math.max(h,v>0?1:0)+'" fill="'+c+'"><title>'+t.getDate()+'/'+(t.getMonth()+1)+' '+t.getHours()+' h: '+nf(v)+' mm'+(fu?' esperados (máximo de los modelos: '+nf(X[k]||0)+' mm)':' medidos')+'</title></rect>';});
    var xa=x0+23*bw;svg+='<line x1="'+xa+'" x2="'+xa+'" y1="'+(y0-34)+'" y2="'+y1+'" stroke="#fff" stroke-width="2"/><text x="'+(xa+3)+'" y="'+(y1+40)+'" font-size="17" fill="#fff" font-weight="700">ahora</text>';
    for(var q=5;q<48;q+=12){svg+='<text x="'+(x0+q*bw)+'" y="'+(y1+20)+'" font-size="16" fill="#9fb3bd">'+T[q].getHours()+' h</text>';}
    var cai=0,nc=0;vals.slice(0,23).forEach(function(v){if(v!=null){cai+=v;nc++;}});var esp=fut.reduce(function(s,v){return s+(v||0);},0);
    var hs=[];fut.forEach(function(v,i){if(pk>=1&&v>=pk*0.5)hs.push(i);});var fr=hs.length?(T[23+hs[0]].getHours()+' a '+((T[23+hs[hs.length-1]].getHours()+1)%24||24)+' h'):'';
    var e=M.e,ct=e&&e.total!=null&&nc===0?nf(e.total)+' mm (parte del SMN)':nc?nf(cai)+' mm':(e&&e.ultimo?esc(String(e.ultimo).split(';')[0]):'sin dato');
    var alt=al.length?al.map(function(a){var d=new Date(a.desde_iso),f=new Date(a.hasta_iso);return '<b style="color:'+(COL[a.nivel]||'#e8c100')+'">Alerta '+esc(a.nivel==='amarillo'?'amarilla':a.nivel)+'</b> de '+d.getHours()+' a '+(f.getMinutes()>=59?f.getHours()+1:f.getHours())+' h'+(a.rango_mm?' ('+a.rango_mm[0]+' a '+a.rango_mm[1]+' mm)':'');}).join(' · '):'Sin alerta del SMN para esta zona';
    var opts=Object.keys(R).sort(function(a,b){return a==='Corrientes Capital'?-1:b==='Corrientes Capital'?1:a.localeCompare(b,'es');}).map(function(n){return '<option'+(n===loc?' selected':'')+'>'+esc(n)+'</option>';}).join('');
    box.innerHTML='<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px"><b style="flex:1;min-width:200px">⏱️ Últimas 24 h y próximas 24 h, hora por hora, en '+esc(loc)+'</b></div>'
      +'<div style="font-size:.9rem;margin-bottom:4px">'+alt+'</div>'
      +'<svg viewBox="0 0 '+W+' '+H+'" style="width:100%;height:auto;display:block" role="img" aria-label="Lluvia hora por hora en '+esc(loc)+'">'+svg+'</svg>'
      +'<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:.85rem;margin:2px 0 6px"><span><i style="display:inline-block;width:12px;height:12px;background:#4fc3f7;vertical-align:middle"></i> Medida</span><span><i style="display:inline-block;width:12px;height:12px;background:#ff9800;vertical-align:middle"></i> Esperada</span><span><i style="display:inline-block;width:12px;height:12px;background:#e53935;vertical-align:middle"></i> Lo más fuerte</span><span><i style="display:inline-block;width:18px;height:8px;background:#ef7d12;vertical-align:middle"></i> Duración de la alerta</span></div>'
      +'<div style="font-size:.95rem">Cayeron <b>'+ct+'</b> en las últimas 24 h'+(e&&e.estacion&&!/Sin estación/.test(e.estacion)?' (estación '+esc(e.estacion)+')':'')+'. Se esperan unos <b>'+nf(esp)+' mm</b> en las próximas 24 h'+(fr?', lo más fuerte de <b>'+fr+'</b>':'')+'.</div>'
      +'<div style="font-size:.8rem;opacity:.85;margin-top:4px">Esperada: promedio de los modelos GFS, ICON y ECMWF, estimación no oficial. Tocá cada barra para ver el dato. La alerta del SMN indica lo que puede caer donde golpee una tormenta fuerte, y suele superar lo que marcan los modelos.</div>';
    var s=document.getElementById('tcLlHs');if(s)s.onchange=function(){loc=s.value;try{localStorage.setItem('tc_llhloc',loc);}catch(e){}pintar();};
    /* Diseño C (elegido por el autor, 31/12/2026): fondo oscuro, barras redondeadas con degradado, techito de alerta en arco y números grandes */
    try{box.style.cssText='margin:12px 0;padding:16px 14px;border-radius:20px;background:linear-gradient(180deg,#0c3f52,#0a2c3a);color:#fff;box-shadow:0 4px 18px rgba(12,63,82,.25)';
      var Wd=390,Hd=250,a0=10,a1=384,yb=196,mxC=Math.max(4,Math.max.apply(null,vals.map(function(v){return v||0;}))*1.08),nA=al.length,yt=nA?28+Math.min(nA,3)*28:40,bwC=(a1-a0)/48,XC=function(i){return a0+i*bwC;},HC=function(v){return Math.min(v,mxC)/mxC*(yb-yt);},g3='';
      g3+='<defs><linearGradient id="tcGb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd6ff"/><stop offset="1" stop-color="#2f8fe0"/></linearGradient><linearGradient id="tcGo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd08a"/><stop offset="1" stop-color="#f08a1c"/></linearGradient></defs>';
      var COLc={amarillo:'#ffd54f',naranja:'#ff9f43',rojo:'#ff5252'};
      al.slice().sort(function(x,y){return (ORD[x.nivel]||0)-(ORD[y.nivel]||0);}).slice(-3).forEach(function(a,k){var d=new Date(a.desde_iso),f=new Date(a.hasta_iso),ia=Math.max(0,(d-T[0])/36e5),ib=Math.min(48,(f-T[0])/36e5+1/60);if(ib<=ia)return;
        var c=COLc[a.nivel]||COLc.amarillo,xa=a0+ia*bwC,xb=a0+ib*bwC,ya=yt-8-k*28,r=Math.min(14,(xb-xa)/3);
        g3+='<path d="M'+xa.toFixed(1)+','+(ya+12)+' Q'+xa.toFixed(1)+','+ya+' '+(xa+r).toFixed(1)+','+ya+' L'+(xb-r).toFixed(1)+','+ya+' Q'+xb.toFixed(1)+','+ya+' '+xb.toFixed(1)+','+(ya+12)+'" fill="none" stroke="'+c+'" stroke-width="5" stroke-linecap="round"/>';
        var hf=f.getMinutes()>=59?f.getHours()+1:f.getHours(),lab='⚠ Alerta '+(a.nivel==='amarillo'?'amarilla':a.nivel)+' '+d.getHours()+' a '+hf+' h';
        g3+='<text x="'+Math.min(Math.max((xa+xb)/2,70),a1-70)+'" y="'+(ya-5)+'" text-anchor="middle" font-size="11.5" font-weight="800" fill="'+c+'">'+lab+'</text>';});
      vals.forEach(function(v,i){var fu=i>=23,w=bwC-2.2;if(v==null||v<=0){g3+='<rect x="'+(XC(i)+1.1)+'" y="'+(yb-2)+'" width="'+w+'" height="2" rx="1" fill="'+(fu?'#f0a35a':'#4fa7e0')+'" opacity=".45"/>';return;}
        var h=Math.max(4,HC(v));g3+='<rect class="'+(fu&&pk>=1&&v>=pk*0.6?'tcLlPk':'')+'" x="'+(XC(i)+1.1)+'" y="'+(yb-h)+'" width="'+w+'" height="'+h+'" rx="'+(w/2)+'" fill="url(#'+(fu?'tcGo':'tcGb')+')"'+(fu?' opacity=".9"':'')+'><title>'+((T[i].getHours()+23)%24)+' a '+(T[i].getHours()||24)+' h: '+nf(v)+' mm '+(fu?'esperados':'medidos')+'</title></rect>';});
      var xn=XC(23);g3+='<rect x="'+(xn-1.5)+'" y="'+(yt-4)+'" width="3" height="'+(yb-yt+4)+'" rx="1.5" fill="#fff" opacity=".85"/><text x="'+xn+'" y="'+(yb+20)+'" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">● ahora</text>';
      var im=-1,vm=0;vals.forEach(function(v,i){if(v!=null&&v>vm){vm=v;im=i;}});
      if(im>=0&&vm>=1){var xp=XC(im)+bwC/2,yp=yb-HC(vm),izq=xp>200;g3+='<text x="'+(izq?xp-7:xp+7)+'" y="'+Math.max(yp+12,yt+10)+'" text-anchor="'+(izq?'end':'start')+'" font-size="12" font-weight="900" fill="#fff">'+(izq?nf(vm)+' mm ▸':'◂ '+nf(vm)+' mm')+'</text>';}
      [2,14,35,46].forEach(function(i){if(Math.abs(i-23)>4)g3+='<text x="'+(XC(i)+bwC/2)+'" y="'+(yb+20)+'" text-anchor="middle" font-size="11" fill="#a9cbd6">'+T[i].getHours()+' h</text>';});
      g3+='<text x="'+a0+'" y="'+(yb+36)+'" font-size="10" fill="#7fa6b3">ayer</text><text x="'+a1+'" y="'+(yb+36)+'" text-anchor="end" font-size="10" fill="#7fa6b3">mañana</text>';
      var ahora=Date.now(),alx='';if(al.length){var a=al.slice().sort(function(x,y){return (ORD[y.nivel]||0)-(ORD[x.nivel]||0);})[0],d=Date.parse(a.desde_iso),f=Date.parse(a.hasta_iso),hh=function(ms){var h=Math.round(ms/36e5);return h<1?'menos de 1 h':h+' h';},hf=new Date(f),hd=new Date(d);
        alx=(d>ahora?'Empieza a las '+hd.getHours()+' h, faltan '+hh(d-ahora):'Rige hasta las '+(hf.getMinutes()>=59?hf.getHours()+1:hf.getHours())+' h, quedan '+hh(f-ahora))+(a.rango_mm?'. Puede caer de '+a.rango_mm[0]+' a '+a.rango_mm[1]+' mm donde golpee la tormenta.':'.');}
      var fmx=im>=0&&vm>=1?'La lluvia más fuerte: '+nf(vm)+' mm entre las '+((T[im].getHours()+23)%24)+' y las '+(T[im].getHours()||24)+' h'+(im>=23?' (esperada).':'.'):'';
      box.innerHTML='<div style="display:inline-block;font-size:.72rem;font-weight:800;letter-spacing:.06em;background:#12a594;border-radius:99px;padding:3px 10px;margin-bottom:6px">⏱️ HORA POR HORA</div><div style="font-size:1.3rem;font-weight:900;line-height:1.15">'+esc(loc)+'</div><div style="color:#a9cbd6;font-size:.86rem;margin-bottom:4px">Últimas 24 horas y próximas 24 horas'+(al.length?'':' · ✅ sin alerta del SMN')+'</div>'
        +'<svg viewBox="0 0 '+Wd+' '+Hd+'" style="width:100%;height:auto;display:block" role="img" aria-label="Lluvia hora por hora en '+esc(loc)+'">'+g3+'</svg>'
        +'<div style="display:flex;gap:10px;margin-top:6px"><div style="flex:1;border-radius:16px;padding:10px 12px;background:rgba(79,195,247,.15)"><div style="font-size:.76rem;font-weight:800;color:#8fd6ff">YA CAYÓ</div><div style="font-size:1.7rem;font-weight:900;line-height:1.1">'+ct+'</div><div style="font-size:.74rem;color:#a9cbd6">últimas 24 h</div></div>'
        +'<div style="flex:1;border-radius:16px;padding:10px 12px;background:rgba(255,152,0,.15)"><div style="font-size:.76rem;font-weight:800;color:#ffc069">SE ESPERA</div><div style="font-size:1.7rem;font-weight:900;line-height:1.1">'+nf(esp)+' mm</div><div style="font-size:.74rem;color:#a9cbd6">'+(fr?'lo más fuerte de '+fr:'próximas 24 h')+'</div></div></div>'
        +(alx?'<div style="margin-top:8px;font-size:.86rem;font-weight:700;color:#ffc069">⚠ '+alx+'</div>':'')+(fmx?'<div style="margin-top:6px;font-size:.84rem;color:#d6e9ef">'+fmx+'</div>':'')
        +'<div style="font-size:.74rem;color:#a9cbd6;margin-top:6px">Azul: lluvia medida'+(e&&e.estacion&&!/Sin estación/.test(e.estacion)?' (estación '+esc(e.estacion)+')':'')+'. Naranja: lo que esperan los modelos GFS, ICON y ECMWF, estimación no oficial. Tocá una barra para ver el dato.</div>';
    }catch(err){}}
  function asegurar(){var g=document.getElementById('tcLluG');if(!g)return;var f=null;try{f=localStorage.getItem('tc_llufija');}catch(e){}
    var d=document.getElementById('tcLlH');if(d&&d.nextElementSibling===g&&(!f||f===loc))return;if(f&&f!==loc)loc=f;
    if(!d){d=document.createElement('section');d.id='tcLlH';d.style.cssText='margin:12px 0;padding:12px;border-radius:12px;background:#0f2f3c;color:#fff';}
    g.parentNode.insertBefore(d,g);pintar();}
  try{loc=localStorage.getItem('tc_llhloc');}catch(e){}
  if(!loc){try{var z=window.tcZonaElegida?tcZonaElegida():null;loc=z&&z.loc;}catch(e){}}loc=loc||'Corrientes Capital';
  var st=document.createElement('style');st.textContent='@keyframes tcLlB{50%{opacity:.35}}.tcLlPk{animation:tcLlB 1s infinite}';document.head.appendChild(st);
  Promise.all([j('/data/pron.json'),j('/data/lluvia.json'),j('/data/fuentes/smn_alertas_local.json')]).then(function(r){P=r[0];L=r[1];A=r[2];asegurar();setInterval(asegurar,1000);});
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.tcVerG');if(!b)return;var n=b.getAttribute('data-c');try{localStorage.setItem('tc_llufija',n);}catch(x){}
    var c=document.getElementById('tcLluFija'),s=c&&c.querySelector('select');if(s){var ok=[].some.call(s.options,function(o){return o.value===n||o.text===n;});if(ok){s.value=n;s.onchange&&s.onchange.call(s);}}
    setTimeout(function(){if(window.tcIrFijo)tcIrFijo('tcLluFija');var t=document.getElementById('tcLluFija');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});},150);});
}catch(e){}})();

/* Registro ciudadano: la observación de campo más reciente (últimas 36 h), titilante en la portada, con enlace a las fotos */
(function(){try{
  if(!/^\/(prueba\/)?(index\.html)?$/.test(location.pathname))return;
  fetch('/data/registro_ciudadano.json?v='+Math.floor(Date.now()/600000),{cache:'no-cache'}).then(function(r){return r.ok?r.json():null;}).then(function(J){
    var x=J&&J.entradas&&J.entradas[J.entradas.length-1];if(!x)return;var t=new Date(x.fecha+'T'+x.hora+':00-03:00');if(Date.now()-t>36*36e5)return;
    var st=document.createElement('style');st.textContent='@keyframes tcRgB{0%,100%{box-shadow:0 0 0 3px #ffd27a}50%{box-shadow:0 0 0 3px transparent}}#tcRegC{animation:tcRgB 1.2s infinite}';document.head.appendChild(st);
    var a=document.createElement('a');a.id='tcRegC';a.href='/registro/#'+x.id;a.style.cssText='display:flex;gap:12px;align-items:center;margin:12px 0;padding:10px 12px;border-radius:12px;background:#7a1010;color:#fff;text-decoration:none';
    var p=x.fecha.split('-');a.innerHTML=(x.fotos&&x.fotos[0]?'<img src="'+x.fotos[0]+'" alt="" style="width:84px;height:84px;object-fit:cover;border-radius:8px;flex:none">':'')+'<span><b>📸 Registro ciudadano, '+p[2]+'/'+p[1]+', '+x.hora+' h</b><br>'+x.lugar.replace(/</g,'&lt;')+': '+x.nivel_texto.toLowerCase()+', con '+String(x.lluvia_hora_mm).replace('.',',')+' mm por hora y el Paraná en '+String(x.rio_m).replace('.',',')+' m.<br><u>Ver las fotos y el registro</u></span>';
    (function put(n){var d=document.getElementById('tcDest');if(d&&d.parentNode){d.parentNode.insertBefore(a,d);return;}if(n<20)setTimeout(function(){put(n+1);},1000);})(0);
  });
}catch(e){}})();

/* tcDMH: la otra orilla. Datos de la Dirección de Meteorología e Hidrología de Paraguay (DMH), repartidos debajo de las
   alertas (aviso y boletín), de la lluvia caída (estaciones frente a la costa) y de la altura del río (Paraguay y Paraná).
   Fuente extranjera oficial; la lluvia de sus estaciones automáticas es orientativa según la propia DMH. */
(function(){
  var D=null,L=null,ST='margin:10px 0 0;padding:10px 12px;border-radius:12px;background:#0f2f3c;color:#fff;max-width:612px;box-sizing:border-box;font-size:.92rem';
  function e(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function n(x,d){return Number(x).toFixed(d).replace('.',',');}
  function pie(){return '<div style="margin-top:6px;font-size:.78rem;opacity:.75">🇵🇾 Fuente: <a style="color:#9fd8ff" href="https://www.meteorologia.gov.py/" target="_blank" rel="noopener">Dirección de Meteorología e Hidrología de Paraguay</a>. Revisado '+e(D.revisado)+'.</div>';}
  function medido(loc){if(!L)return null;var r=(L.estaciones||[]).filter(function(x){return x.localidad===loc&&x.total!=null;});r.sort(function(a,b){return b.total-a.total;});return r[0]||null;}
  function hAle(){var a=D.aviso,b=D.boletin,h='';if(!(a&&a.fecha)&&!(b&&b.evento))return '';
    h+='<b>🇵🇾 Paraguay, la otra orilla: avisos de la DMH</b>';
    if(a&&a.fecha)h+='<div style="margin-top:6px;padding:8px;border-radius:8px;background:'+(a.afecta_sur?'#8a1c1c':'#1d4250')+'">Aviso del '+e(a.fecha)+', '+e((a.hora||'').slice(0,5))+' h: '+e(a.fenomeno)+'<br><small>'+(a.afecta_sur?'<b>Incluye el sur de Paraguay, frente a Corrientes.</b> ':'No incluye Ñeembucú, Misiones ni Itapúa, frente a Corrientes. ')+'Departamentos: '+e(a.departamentos)+'</small></div>';
    if(b&&b.evento)h+='<div style="margin-top:6px;padding-left:8px;border-left:3px solid #f5c26b"><b>Boletín especial:</b> '+e(b.evento)+', '+e(String(b.fecha).replace(/\s*\|\s*/g,' ').replace(/\.$/,''))+'. '+e(b.comentario)+'</div>';
    return h+'<div style="font-size:.8rem;opacity:.8;margin-top:4px">Sirve para comparar con la alerta del SMN.</div>'+pie();}
  function hLlu(){var ll=((D.lluvia||{}).estaciones||[]).slice().sort(function(x,y){return x.lon-y.lon;});if(!ll.length)return '';
    var h='<b>🇵🇾 Del otro lado del río: lluvia en Paraguay, hoy</b><div style="font-size:.8rem;opacity:.8;margin:2px 0 6px">Estaciones de la DMH frente a la costa correntina. Referencia (≈), no reemplaza a las estaciones argentinas.</div>';
    ll.forEach(function(s){var rf=(s.referencia||[]).map(function(r){var m=medido(r.localidad);return e(r.localidad)+' ≈ '+r.km+' km'+(m?' ('+n(m.total,1)+' mm en 24 h en el tablero)':'');}).join('; ');
      h+='<div style="display:flex;gap:8px;align-items:baseline;border-top:1px solid #ffffff22;padding:5px 0"><b style="min-width:72px;font-size:1.1rem">'+(s.mm_dia==null?'–':n(s.mm_dia,1)+' mm')+'</b><div>'+e(s.estacion)+' <small style="opacity:.7">(último dato '+e(s.ultimo_dato)+')</small><br><small style="opacity:.85">Cerca de: '+rf+'</small></div></div>';});
    return h+'<div style="font-size:.78rem;opacity:.75">La DMH aclara que este dato es orientativo, no documentación oficial. Es la lluvia del día en Paraguay; en el tablero, las últimas 24 h.</div>'+pie();}
  function hRio(){var E=D.estaciones||{},rs=[['Humaitá','a unos 28 km de Paso de la Patria'],['Pilar','a unos 44 km de Itatí'],['Alberdi',''],['Ayolas','frente a Ituzaingó'],['Encarnación','frente a Posadas']].filter(function(k){return E[k[0]]&&E[k[0]].nivel!=null;});if(!rs.length)return '';
    var h='<b>🇵🇾 Ríos en Paraguay (DMH)</b><div style="font-size:.8rem;opacity:.8;margin:2px 0 6px">El río Paraguay desemboca en el Paraná frente a Paso de la Patria.</div>';
    rs.forEach(function(k){var o=E[k[0]],v=o.variacion;h+='<div style="border-top:1px solid #ffffff22;padding:5px 0">'+e(k[0])+' (río '+e(o.rio)+(k[1]?', '+k[1]:'')+'): <b>'+n(o.nivel,2)+' m</b>'+(v!=null?' ('+(v>=0?'+':'')+Math.round(v*100)+' cm)':'')+(o.record?' <b style="color:#ff6b6b">RÉCORD HISTÓRICO</b>':(o.max_hist?'<br><small style="opacity:.7">Récord: '+n(o.max_hist,2)+' m, '+e(o.max_hist_fecha)+(o.max_hist-o.nivel<0.5?' (a '+Math.round((o.max_hist-o.nivel)*100)+' cm)':'')+'</small>':''))+'</div>';});
    return h+pie();}
  var CAJ=[['tcDMHale','tcAleRes',hAle],['tcDMHllu','tcLluFija',hLlu],['tcDMHrio','tcRiosTop',hRio]];
  function ubicar(){if(!D)return;CAJ.forEach(function(c){var t=document.getElementById(c[1]);if(!t||!t.parentNode)return;var b=document.getElementById(c[0]);
    if(!b){var h=c[2]();if(!h)return;b=document.createElement('section');b.id=c[0];b.style.cssText=ST;b.innerHTML=h;}
    if(b.parentNode!==t||t.lastElementChild!==b)t.appendChild(b);});}
  var v=Math.floor(Date.now()/6e5);Promise.all([fetch('/data/dmh_paraguay.json?v='+v).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}),fetch('/data/lluvia.json?v='+v).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;})]).then(function(z){D=z[0];L=z[1];ubicar();});
  var pend=0;new MutationObserver(function(){if(!D||pend)return;pend=1;setTimeout(function(){pend=0;ubicar();},300);}).observe(document.documentElement,{childList:true,subtree:true});
})();

/* tcIrFijo: al tocar un botón que lleva a una sección del tablero, la página sigue cargando contenido arriba y la
   sección se corre. Durante 4 segundos se vuelve a ubicar la sección bajo el menú, salvo que la persona haya movido
   la pantalla. Corrige todos los botones (menú de temas, «¿Qué querés ver?», novedades, resumen, videos). */
(function(){
  var tok=0,mano=0;['wheel','touchmove','keydown'].forEach(function(ev){addEventListener(ev,function(){mano=Date.now();},{passive:true});});
  function off(){var nv=document.getElementById('tc-nav'),tb=document.getElementById('temabar');return (nv?nv.offsetHeight:0)+(tb&&!tb.hidden&&tb.offsetParent!==null?tb.offsetHeight:0)+8;}
  function fijar(id){var mi=++tok,t0=Date.now();
    [450,900,1400,2000,2800,3800].forEach(function(ms){setTimeout(function(){if(mi!==tok||mano>t0)return;var el=document.getElementById(id);if(!el||el.offsetParent===null)return;
      var d=el.getBoundingClientRect().top-off();if(Math.abs(d)>30)window.scrollTo({top:window.scrollY+d,behavior:'auto'});},ms);});}
  window.tcIrFijo=fijar;
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.tema[data-t],#temabar button[data-t],[data-ir],[data-ac^="ir:"],a[href^="#"],a[href^="/#"]');if(!b)return;
    var id=b.getAttribute('data-t')||b.getAttribute('data-ir')||(b.getAttribute('data-ac')||'').replace(/^ir:/,'')||(b.getAttribute('href')||'').replace(/^\/?#/,'');
    if(!id)return;var REN={capNin:'ninoDet'};if(REN[id])id=REN[id];
    if(b.tagName==='A'&&/^(capAle|alertasDet|ninoDet)$/.test(id)){var tg=document.getElementById(id);if(tg){e.preventDefault();if(id!=='ninoDet')document.body.classList.add('tc-aldet');var q=tg;while(q){if(q.tagName==='DETAILS')q.open=true;q=q.parentElement;}tg.scrollIntoView({block:'start'});}}
    if(b.closest('#temas')&&!window.__tcPasa&&/^(alertasDet|capRio|blkMed|blkPrn|capEva|capSat)$/.test(id))return;
    if(id==='todo')id='capRio';if(!document.getElementById(id))return;fijar(id);},true);
})();

/* Prueba de simplificación: la sección Lluvia caída no repite el ranking ni el mapa de calor de la portada. */
(function(){
  function fx(){var B=document.getElementById('blkMed');if(!B)return;var ok=0;
    [].forEach.call(B.querySelectorAll('details.mas2, div.sec'),function(e){var t=(e.querySelector('summary,h3,h2')||{}).textContent||'';
      if(/ranking de lluvia por estaci|mapa de calor/i.test(t)){if(e.style.display!=='none')e.style.display='none';ok=1;}});
    if(ok&&!document.getElementById('tcPrMed')){var n=document.createElement('p');n.id='tcPrMed';n.style.cssText='margin:10px 0;padding:10px;border-radius:10px;background:color-mix(in srgb,#12a594 12%,transparent);font-weight:700';
      n.innerHTML='🏆 El <b>ranking de localidades</b> y el <b>mapa de calor</b> de las últimas 24 h están en la portada, en <a href="#tcLluFija" class="tcPrIr">Lluvia caída ›</a>';
      var h=B.querySelector('#lhSec');if(h)h.parentNode.insertBefore(n,h);else B.appendChild(n);
      n.querySelector('a').onclick=function(e){e.preventDefault();var t=document.querySelector('#temabar [data-t="todo"]');if(t)t.click();setTimeout(function(){var f=document.getElementById('tcLluFija');if(f){f.scrollIntoView({block:'start'});if(window.tcIrFijo)tcIrFijo('tcLluFija');}},300);};}}
  setInterval(fx,1500);
})();

/* Prueba de simplificación (31/12/2026): cada información en un solo lugar. Lo repetido se oculta y en su lugar queda
   un aviso con enlace a donde está la versión completa. No se borra nada del código original. */
(function(){
  function abrir(id){var t=document.getElementById(id);if(!t)return;
    if(t.offsetParent===null){var tb=document.querySelector('#temabar [data-t="todo"]');if(tb)tb.click();}
    setTimeout(function(){var q=t;while(q){if(q.tagName==='DETAILS')q.open=true;q=q.parentElement;}t.scrollIntoView({block:'start'});if(window.tcIrFijo)tcIrFijo(id);},250);}
  window.tcPrAbrir=abrir;
  function nota(el,id,html){if(!el||el.dataset.prOk)return;el.dataset.prOk=1;el.style.display='none';var n=document.createElement('p');n.className='tcPrNota';
    n.style.cssText='margin:10px 0;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,#12a594 12%,transparent);font-weight:700';
    n.innerHTML=html+' <a href="#'+id+'" style="white-space:nowrap">Ir ›</a>';n.querySelector('a').onclick=function(e){e.preventDefault();abrir(id);};el.parentNode.insertBefore(n,el);}
  function sec(root,re){var r=null;if(!root)return null;[].forEach.call(root.querySelectorAll('div.sec,details.tc-plg'),function(e){if(r)return;var h=e.querySelector('h2,summary');if(h&&re.test(h.textContent))r=e;});return r;}
  function fx(){
    var rie=document.getElementById('capRie');nota(sec(rie,/Zonas anegadas ahora/),'zonasAneg','🏘️ Las <b>zonas anegadas</b>, por lluvia y por crecida, están en Indicadores clave, en «Barrios y zonas anegadas».');
    nota(document.getElementById('tcHastaSat'),'tcHastaEst','🌊 <b>¿Hasta dónde puede llegar el agua?</b> está en la proyección de los ríos, en El Niño.');
    nota(document.getElementById('estRios2'),'estRios','📈 La <b>proyección por puerto</b> (cuánto va a subir o bajar el río) está en «¿Cuánto crece?».');
    var res=document.getElementById('capRes');
    nota(sec(res,/^\s*Evolución/),'histSec','📈 La <b>evolución del río</b> está en Ríos y la de los <b>evacuados</b>, en Evacuados.');
    nota(sec(res,/Próximos días en la Capital/),'tc-hoy','🌤️ El <b>pronóstico de los próximos días</b> está en la portada, en «Clima hoy».');
  }
  setInterval(fx,1500);
})();

/* Diseño C también para el gráfico por días de Lluvia caída (copia de prueba, 31/12/2026). Solo cambia colores y formas. */
(function(){
  var st=document.createElement('style');st.textContent=
    '#tcLluG{margin:12px 0;padding:14px 12px;border-radius:20px;background:linear-gradient(180deg,#0c3f52,#0a2c3a);color:#fff;--med:#4fc3f7;--prn:#ffa94d;--ink:#ffffff;--ink2:#a9cbd6;--line:#2b4a56;--soft:#a9cbd6;--card:#0c3f52;box-shadow:0 4px 18px rgba(12,63,82,.25)}'+
    '#tcLluG h3,#tcLluG h4,#tcLluG b,#tcLluG strong,#tcLluG summary{color:#fff}#tcLluG p,#tcLluG small,#tcLluG .s{color:#a9cbd6}'+
    '#tcLluG .tc-kt{background:rgba(255,255,255,.07)!important;border-color:rgba(255,255,255,.12)!important;border-radius:16px!important;color:#fff}#tcLluG .tc-kt *{color:inherit}'+
    '#tcLluG .tc-kt-t{color:#a9cbd6!important}#tcLluG .tc-kt-v{font-weight:900}#tcLluG .tc-kt:nth-child(1) .tc-kt-v{color:#8fd6ff!important}#tcLluG .tc-kt:nth-child(2) .tc-kt-v{color:#ffc069!important}'+
    '#tcLluG rect[fill^="var(--med"]{fill:url(#tcGdB);rx:3px}#tcLluG rect[fill^="var(--prn"][opacity]{fill:url(#tcGdO);rx:5px}#tcLluG rect[fill="none"]{stroke:#ffa94d}'+
    '#tcLluG text[fill="#b38a00"]{fill:#ffd54f}#tcLluG text[fill="#ef7d12"]{fill:#ffb366}#tcLluG rect[fill="#ef7d12"]:not([opacity]),#tcLluG rect[fill="#e0b416"]:not([opacity]){rx:6px}'+
    '#tcLluG .tc-amp{background:rgba(18,165,148,.25)!important;color:#bff3ea!important}#tcLluG .tcbit{background:rgba(255,255,255,.06)!important;border-radius:14px;color:#fff}#tcLluG .tcbit *{color:inherit}#tcLluG a{color:#9fd8ff}';
  document.head.appendChild(st);
  function grad(){var g=document.getElementById('tcLluG');if(!g)return;[].forEach.call(g.querySelectorAll('svg'),function(s){if(s.querySelector('#tcGdB')||s.getAttribute('data-gd'))return;s.setAttribute('data-gd','1');
    var d=document.createElementNS('http://www.w3.org/2000/svg','defs');d.innerHTML='<linearGradient id="tcGdB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd6ff"/><stop offset="1" stop-color="#2f8fe0"/></linearGradient><linearGradient id="tcGdO" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd08a"/><stop offset="1" stop-color="#f08a1c"/></linearGradient>';s.insertBefore(d,s.firstChild);});}
  setInterval(grad,1000);
})();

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
      '<div id="tcMaMap" style="height:380px;border-radius:12px;overflow:hidden;background:#06161d"></div>'+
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
