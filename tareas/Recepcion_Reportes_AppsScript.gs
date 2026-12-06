/**
 * Recepción de reportes ciudadanos con fotos, para el Tablero Ciudadano de Corrientes.
 *
 * Se instala en Google Apps Script con la cuenta del autor y se publica como aplicación web.
 * El formulario del tablero envía cada reporte aquí (texto y hasta 4 fotos reducidas).
 * Este programa:
 *   1. guarda las fotos (y un video corto, si lo hay) en una carpeta privada de Google Drive ("Tablero Ciudadano, fotos de reportes");
 *   2. agrega una fila a una planilla privada ("Tablero Ciudadano, reportes recibidos");
 *   3. avisa por correo al autor (a su propia cuenta; la dirección no se publica en el sitio).
 * Además guarda las suscripciones a las alertas por notificación (pestaña "Suscripciones" de la misma
 * planilla) y se las entrega solo a la automatización de GitHub, que presenta la clave CLAVE_PUSH.
 * Nada de esto es público: las fotos y la planilla quedan solo en el Drive del autor.
 *
 * Primera vez: elegir la función "probar" y pulsar Ejecutar para dar los permisos y crear la carpeta y la planilla.
 */

var AVISAR_POR_CORREO = true;   // false para no recibir un correo por cada reporte
var MAX_FOTOS = 4;
var MAX_BYTES_FOTO = 4 * 1024 * 1024;
var MAX_POR_HORA = 40;          // límite de reportes por hora, contra envíos abusivos
var CLAVE_PUSH = 'PEGAR_AQUI_LA_CLAVE';   // la misma clave que figura en el secreto PUSH_FUENTE de GitHub; no publicarla
var MAX_SUSC_HORA = 300;        // límite de altas de suscripción por hora
var MAX_VIDEO = 20 * 1024 * 1024;   // un video por reporte, hasta 20 MB
var PARTE_VIDEO = 3 * 1024 * 1024;  // el tablero envía el video en partes de 3 MB (múltiplo de 256 KB, exigido por Drive)
var MAX_PARTES_HORA = 400;
var MAX_CONSULTAS = 3;          // Vecino 24: consultas por caso (la primera y hasta dos más, cada una después del asesoramiento anterior)

function doPost(e) {
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.web) return json_({ok: true});                       // campo trampa contra robots
    if (d.accion === 'suscribir' || d.accion === 'desuscribir') return suscripcion_(d);
    if (d.accion === 'baja') return baja_(d);
    if (d.accion === 'instalacion') return instalacion_(d);
    if (d.accion === 'video_parte') return videoParte_(d);
    if (d.accion === 'completar') return completar_(d);
    if (d.accion === 'informe') return informe_(d);
    if (d.accion === 'consulta') return consulta_(d);
    var lugar = txt_(d.lugar, 120), tipo = txt_(d.tipo, 120), desc = txt_(d.descripcion, 800);
    if (!lugar || !tipo || !desc) return json_({ok: false, error: 'faltan datos'});
    var cache = CacheService.getScriptCache(), k = 'n' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH');
    var n = Number(cache.get(k) || 0);
    if (n >= MAX_POR_HORA) return json_({ok: false, error: 'demasiados reportes, intente más tarde'});
    cache.put(k, String(n + 1), 3700);

    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    var carpeta = carpeta_(), hoja = hoja_();
    var id = Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 1000);
    var enlaces = [];
    (d.fotos || []).slice(0, MAX_FOTOS).forEach(function (f, i) {
      if (!f || !f.datos) return;
      var bytes = Utilities.base64Decode(String(f.datos));
      if (bytes.length > MAX_BYTES_FOTO) return;
      var a = carpeta.createFile(Utilities.newBlob(bytes, 'image/jpeg', id + '-foto' + (i + 1) + '.jpg'));
      enlaces.push(a.getUrl());
    });
    var video = '';
    if (d.video && d.video.id) {
      var vid = CacheService.getScriptCache().get('v_' + txt_(d.video.id, 40));
      if (vid) {
        try {
          var fv = DriveApp.getFileById(vid), ext = (String(d.video.ext || 'mp4').replace(/[^a-z0-9]/gi, '') || 'mp4').slice(0, 5);
          fv.setName(id + '-video.' + ext);
          video = fv.getUrl();
          enlaces.push('Video: ' + video);
        } catch (ev) {}
      }
    }
    var u = d.ubicacion || {}, ulat = Number(u.lat), ulon = Number(u.lon), ubic = '';
    if (isFinite(ulat) && isFinite(ulon) && Math.abs(ulat) <= 90 && Math.abs(ulon) <= 180 && (ulat || ulon))
      ubic = ulat.toFixed(5) + ', ' + ulon.toFixed(5) + ' (' + (u.origen === 'foto' ? 'foto' : 'celular') + (Number(u.precision) > 0 ? ', ±' + Math.round(Number(u.precision)) + ' m' : '') + ')';
    if (!ubic) {
      try { var est = ubicarPorTexto_(lugar, desc); if (est) { ulat = est.lat; ulon = est.lon; ubic = ulat.toFixed(5) + ', ' + ulon.toFixed(5) + ' (estimada por la descripción: ' + est.ref + ')'; } } catch (eg) {}
    }
    var resp = txt_(d.respuesta, 20);
    cabeceraReclamos_(hoja);
    hoja.appendRow([new Date(), id, txt_(d.fecha, 40), txt_(d.nombre, 60) || 'Anónimo', lugar, tipo, desc,
                    txt_(d.contacto, 80), txt_(d.pagina, 60), enlaces.length - (video ? 1 : 0), enlaces.join('\n'), 'en revisión', '', ubic,
                    resp || 'no hace falta', 'Recibido', '', '', '', txt_(d.push, 600)]);
    lock.releaseLock();

    // confirmación automática al vecino, solo si dejó un correo como contacto
    var cv = txt_(d.contacto, 80);
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cv) && !/PRUEBA/i.test(lugar)) {
      try {
        MailApp.sendEmail(cv, 'Vecino 24: recibimos su reclamo N° ' + id,
          'Gracias por su aporte al Tablero Ciudadano de Corrientes.\n\n' +
          'Su número de reclamo es: ' + id + '\n' +
          'Tipo: ' + tipo + '\nLugar: ' + lugar + '\n\n' +
          'Lo vamos a analizar con los datos oficiales y le vamos a brindar asesoramiento, sin costo, sobre cómo y dónde presentar el reclamo ante el organismo que corresponde. Vecino 24 es un servicio de consulta: el reclamo formal lo presenta usted, con nuestra orientación.\n\n' +
          'Puede ver el estado de su consulta, desde cualquier dispositivo, en:\nhttps://tablerocorrientes.github.io/reclamo/?n=' + encodeURIComponent(id) + '\n\n' +
          'Si prefiere, escríbanos por WhatsApp indicando su número de reclamo:\nhttps://wa.me/5493794758076?text=' + encodeURIComponent('Hola Vecino 24, les escribo por mi reclamo N° ' + id + '.') + '\n\n' +
          'Vecino 24, Tablero Ciudadano de Corrientes\nhttps://tablerocorrientes.github.io',
          {name: 'Vecino 24, Tablero Ciudadano de Corrientes'});
      } catch (e) {}
    }

    if (AVISAR_POR_CORREO) {
      var cto = txt_(d.contacto, 80), dig = cto.replace(/\D/g, ''), wa = '';
      if (dig.length >= 10 && cto.indexOf('@') < 0) { if (dig.indexOf('549') !== 0) { dig = dig.replace(/^0/, '').replace(/^54/, ''); if (dig.length === 10) dig = '549' + dig; } wa = 'https://wa.me/' + dig + '?text=' + encodeURIComponent('Hola, le escribimos de Vecino 24, Tablero Ciudadano de Corrientes, por su reclamo N° ' + id + ' (' + tipo + ', ' + lugar + ').'); }
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
        'Vecino 24: nuevo reclamo N° ' + id + ', ' + tipo + ', ' + lugar,
        'Reclamo N° ' + id + '\nPrefiere que le respondan por: ' + (resp || 'no hace falta respuesta') + (wa ? '\nResponder por WhatsApp: ' + wa : '') + '\n\nLugar: ' + lugar + '\nQué está pasando: ' + tipo + '\nDescripción: ' + desc +
        '\nNombre o alias: ' + (txt_(d.nombre, 60) || 'Anónimo') + '\nContacto: ' + (txt_(d.contacto, 80) || 'no informado') +
        '\nFecha informada: ' + txt_(d.fecha, 40) + '\nFotos: ' + (enlaces.length - (video ? 1 : 0)) + (video ? '\nVideo: sí' : '') + '\nUbicación: ' + (ubic ? ubic + '\nMapa: https://maps.google.com/?q=' + ulat.toFixed(5) + ',' + ulon.toFixed(5) : 'no informada') + (enlaces.length ? '\n' + enlaces.join('\n') : '') +
        '\n\nPlanilla de reportes: ' + SpreadsheetApp.openById(prop_('HOJA')).getUrl());
    }
    return json_({ok: true, id: id});
  } catch (err) {
    return json_({ok: false, error: String(err).slice(0, 120)});
  }
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.accion === 'reclamos') {
    if (!clave_ok_(p.clave)) return json_({ok: false, error: 'clave'});
    var hr = hoja_(), vr = hr.getDataRange().getValues(), rec = [];
    for (var r = 1; r < vr.length; r++) {
      var f = vr[r];
      if (!f[1] || /PRUEBA/i.test(String(f[4])) || /Prueba técnica/i.test(String(f[5]))) continue;
      // solo datos no personales: nunca nombre, contacto, descripción completa ni ubicación exacta
      rec.push({id: String(f[1]), recibido: f[0] instanceof Date ? Utilities.formatDate(f[0], 'GMT-3', 'yyyy-MM-dd HH:mm') : String(f[0]), tipo: String(f[5] || ''),
                lugar: String(f[4] || ''), verificacion: String(f[11] || ''), estado: String(f[15] || 'Recibido'), organismo: String(f[16] || ''),
                canalizado: f[17] instanceof Date ? Utilities.formatDate(f[17], 'GMT-3', 'yyyy-MM-dd') : String(f[17] || ''), nota: String(f[18] || '').slice(0, 300),
                respuesta: String(f[14] || ''), push: String(f[19] || ''),
                // privados: solo viajan al ciclo protegido con clave, que los publica CIFRADOS con el número de reclamo
                desc: String(f[6] || '').slice(0, 800), hecho: String(f[2] || ''), fotos: Number(f[9]) || 0});
    }
    return json_({ok: true, reclamos: rec});
  }
  if (p.accion === 'suscripciones') {
    if (!clave_ok_(p.clave)) return json_({ok: false, error: 'clave'});
    var h = susc_(), v = h.getDataRange().getValues(), subs = [];
    for (var i = 1; i < v.length; i++) {
      if (!v[i][1]) continue;
      subs.push({endpoint: v[i][1], p256dh: v[i][2], auth: v[i][3], deptos: v[i][4] || 'todos', tipos: v[i][5] || 'alertas,rio,lluvia,aneg', barrio: v[i][8] || ''});
    }
    return json_({ok: true, subs: subs});
  }
  if (p.accion === 'zona') return zona_(p);
  if (p.accion === 'estadisticas') {
    if (!clave_ok_(p.clave)) return json_({ok: false, error: 'clave'});
    var cuenta = function (h, col) { var v = h.getDataRange().getValues(), o = {total: Math.max(0, v.length - 1)}; for (var i = 1; i < v.length; i++) { var k = String(v[i][col] || 'otro').split(',')[0]; o[k] = (o[k] || 0) + 1; } return o; };
    var hz = susc_(), vz = hz.getDataRange().getValues(), zonas = {}, depar = {};
    for (var iz = 1; iz < vz.length; iz++) {
      var zz = String(vz[iz][14] || ''), kz = zz.indexOf(':') > 0 ? zz.slice(0, zz.indexOf(':')).split(',')[0].trim() : 'sin ubicación compartida';
      zonas[kz] = (zonas[kz] || 0) + 1;
      var dz = String(vz[iz][4] || 'todos') + (vz[iz][8] ? ', ' + vz[iz][8] : ''); depar[dz] = (depar[dz] || 0) + 1;
    }
    return json_({ok: true, suscripciones: cuenta(susc_(), 6), instalaciones: cuenta(inst_(), 2), localidades_por_ubicacion: zonas, zona_elegida: depar});
  }
  return json_({ok: true, servicio: 'recepción de reportes del Tablero Ciudadano'});
}

/* Registro anónimo de los dispositivos que usan el tablero (instalado o desde el navegador): un identificador al azar por dispositivo,
   sin datos personales; se renueva una vez por día con la cantidad de aperturas, si tiene alertas y su zona */
// Vecino 24: consulta adicional sobre un caso ya asesorado (nueva evidencia o nueva duda), hasta MAX_CONSULTAS por caso
function consulta_(d) {
  var caso = txt_(d.caso, 30).replace(/^N°\s*/i, '').replace(/-c\d+$/, ''), desc = txt_(d.descripcion, 800);
  if (!/^\d{8}-\d{6}-\d{1,3}$/.test(caso)) return json_({ok: false, error: 'número de caso no válido'});
  if (!desc) return json_({ok: false, error: 'faltan datos'});
  var cache = CacheService.getScriptCache(), k = 'n' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH');
  var n0 = Number(cache.get(k) || 0);
  if (n0 >= MAX_POR_HORA) return json_({ok: false, error: 'demasiados reportes, intente más tarde'});
  cache.put(k, String(n0 + 1), 3700);
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var hoja = hoja_(), v = hoja.getDataRange().getValues(), orig = null, ult = null, n = 0;
    for (var r = 1; r < v.length; r++) {
      var b = String(v[r][1] || '');
      if (b === caso) { orig = v[r]; ult = v[r]; n++; }
      else if (b.indexOf(caso + '-c') === 0) { ult = v[r]; n++; }
    }
    if (!orig) return json_({ok: false, error: 'no encontramos ese caso'});
    if (n >= MAX_CONSULTAS) return json_({ok: false, error: 'limite', consultas: n});
    if (!/asesorad|respondid|resuelt|presentad|canalizad/i.test(String(ult[15] || ''))) return json_({ok: false, error: 'pendiente', consultas: n});
    var id = caso + '-c' + (n + 1), carpeta = carpeta_(), enlaces = [];
    (d.fotos || []).slice(0, MAX_FOTOS).forEach(function (f, i) {
      if (!f || !f.datos) return;
      var bytes = Utilities.base64Decode(String(f.datos));
      if (bytes.length > MAX_BYTES_FOTO) return;
      enlaces.push(carpeta.createFile(Utilities.newBlob(bytes, 'image/jpeg', id + '-foto' + (i + 1) + '.jpg')).getUrl());
    });
    var pre = 'Consulta ' + (n + 1) + ' de ' + MAX_CONSULTAS + ' sobre el caso N° ' + caso + ': ';
    hoja.appendRow([new Date(), id, Utilities.formatDate(new Date(), 'GMT-3', 'yyyy-MM-dd'), orig[3] || 'Anónimo', orig[4], orig[5], (pre + desc).slice(0, 900),
                    orig[7], 'Vecino 24, consulta adicional', enlaces.length, enlaces.join('\n'), 'en revisión', '', orig[13],
                    orig[14] || 'no hace falta', 'Recibido', '', '', '', txt_(d.push, 600) || orig[19] || '']);
    lock.releaseLock();
    var cv = String(orig[7] || '');
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cv)) {
      try {
        MailApp.sendEmail(cv, 'Vecino 24: recibimos su consulta ' + (n + 1) + ' de ' + MAX_CONSULTAS + ' sobre el caso N° ' + caso,
          'Recibimos su nueva consulta sobre el caso N° ' + caso + ' (' + orig[5] + ', ' + orig[4] + ').\n\n' +
          'Es la consulta ' + (n + 1) + ' de ' + MAX_CONSULTAS + ' que admite cada caso. La vamos a analizar y le vamos a responder por el medio que eligió.\n\n' +
          'Puede ver el estado en:\nhttps://tablerocorrientes.github.io/reclamo/?n=' + encodeURIComponent(caso) + '\n\n' +
          'Vecino 24, Tablero Ciudadano de Corrientes\nhttps://tablerocorrientes.github.io',
          {name: 'Vecino 24, Tablero Ciudadano de Corrientes'});
      } catch (e1) {}
    }
    if (AVISAR_POR_CORREO) {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
        'Vecino 24: consulta ' + (n + 1) + ' de ' + MAX_CONSULTAS + ' del caso N° ' + caso + ', ' + orig[5] + ', ' + orig[4],
        'Nueva consulta N° ' + id + ' sobre el caso N° ' + caso + '\nPrefiere que le respondan por: ' + (orig[14] || 'no hace falta respuesta') +
        '\n\nNueva consulta: ' + desc + '\nFotos nuevas: ' + enlaces.length + (enlaces.length ? '\n' + enlaces.join('\n') : '') +
        '\n\nCaso original: ' + orig[5] + ', ' + orig[4] + '\n' + orig[6] + '\nContacto: ' + (orig[7] || 'no informado') +
        '\n\nPlanilla de reportes: ' + SpreadsheetApp.openById(prop_('HOJA')).getUrl());
    }
    return json_({ok: true, id: id, consulta: n + 1, maximo: MAX_CONSULTAS});
  } catch (err) {
    try { lock.releaseLock(); } catch (e2) {}
    return json_({ok: false, error: String(err).slice(0, 120)});
  }
}

function instalacion_(d) {
  var id = txt_(d.id, 40);
  if (!/^[a-z0-9]{8,40}$/.test(id)) return json_({ok: false, error: 'identificador inválido'});
  var cache = CacheService.getScriptCache(), ck = 'i' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH');
  var n = Number(cache.get(ck) || 0);
  if (n >= MAX_SUSC_HORA) return json_({ok: false, error: 'intente más tarde'});
  cache.put(ck, String(n + 1), 3700);
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var h = inst_(), v = h.getDataRange().getValues(), fila = 0;
  for (var i = 1; i < v.length; i++) if (v[i][1] === id) { fila = i + 1; break; }
  var tieneDatos = d.alertas !== undefined;
  var datos = [fila ? v[fila - 1][0] : new Date(), id, txt_(d.plataforma, 60) || (fila ? v[fila - 1][2] : ''), new Date(),
               tieneDatos ? (d.alertas ? 'Sí' : 'No') : (fila ? v[fila - 1][4] || '' : ''),
               tieneDatos ? txt_(d.zona, 80) : (fila ? v[fila - 1][5] || '' : ''),
               txt_(d.ubicacion, 120) || (fila ? v[fila - 1][6] || '' : ''),
               Number(d.aperturas) > 0 ? Math.min(Number(d.aperturas), 1e6) : (fila ? (Number(v[fila - 1][7]) || 1) + 1 : 1)];
  if (fila) h.getRange(fila, 1, 1, datos.length).setValues([datos]); else h.appendRow(datos);
  lock.releaseLock();
  return json_({ok: true});
}

function inst_() {
  var ss = hoja_().getParent(), h = ss.getSheetByName('Instalaciones');
  if (!h) { h = ss.insertSheet('Instalaciones'); h.appendRow(['Fecha', 'Identificador anónimo', 'Dispositivo', 'Última apertura', 'Alertas activadas', 'Zona de los avisos', 'Localidad por ubicación', 'Veces que abrió el tablero']); h.setFrozenRows(1); }
  return h;
}

/* Alta, cambio o baja de una suscripción enviada por el tablero desde el dispositivo del vecino */
function suscripcion_(d) {
  var s = d.sub || {}, k = s.keys || {}, ep = txt_(s.endpoint, 600);
  if (!/^https:\/\//.test(ep)) return json_({ok: false, error: 'suscripción inválida'});
  var cache = CacheService.getScriptCache(), ck = 's' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH');
  var n = Number(cache.get(ck) || 0);
  if (n >= MAX_SUSC_HORA) return json_({ok: false, error: 'intente más tarde'});
  cache.put(ck, String(n + 1), 3700);
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var h = susc_(), v = h.getDataRange().getValues(), fila = 0;
  for (var i = 1; i < v.length; i++) if (v[i][1] === ep) { fila = i + 1; break; }
  if (d.accion === 'desuscribir') { if (fila) h.deleteRow(fila); lock.releaseLock(); return json_({ok: true}); }
  var di = d.disp || {}, ant = fila ? v[fila - 1] : [];
  var datos = [fila ? v[fila - 1][0] : new Date(), ep, txt_(k.p256dh, 200), txt_(k.auth, 100),
               txt_(d.deptos, 400) || 'todos', txt_(d.tipos, 100) || 'alertas,rio,lluvia,aneg', txt_(d.plataforma, 60), new Date(), txt_(d.barrio, 80),
               (txt_(di.modelo, 60) + (di.sistema ? ' (' + txt_(di.sistema, 40) + ')' : '')).trim() || ant[9] || '',
               txt_(di.navegador, 60) || ant[10] || '',
               txt_(di.origen, 80) || ant[11] || '',          // cómo se activó: se conserva el del alta
               ant[12] || txt_(di.llego, 80) || '',           // desde dónde llegó al tablero: el primero registrado
               fila ? (Number(ant[13]) || 0) + 1 : 1,
               ubicSusc_(di.ubicacion) || ant[14] || ''];   // ubicación aproximada (3 decimales), solo si el vecino la compartió       // cantidad de actualizaciones (el tablero se abre y confirma que sigue activa)
  if (fila) h.getRange(fila, 1, 1, datos.length).setValues([datos]); else h.appendRow(datos);
  lock.releaseLock();
  return json_({ok: true});
}

/* La automatización de GitHub informa las suscripciones vencidas (el navegador las anuló) para borrarlas */
function baja_(d) {
  if (!clave_ok_(d.clave)) return json_({ok: false, error: 'clave'});
  var quitar = {}; (d.endpoints || []).forEach(function (x) { quitar[String(x)] = 1; });
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var h = susc_(), v = h.getDataRange().getValues(), n = 0;
  for (var i = v.length - 1; i >= 1; i--) if (quitar[v[i][1]]) { h.deleteRow(i + 1); n++; }
  lock.releaseLock();
  return json_({ok: true, borradas: n});
}

/* Carga automática desde GitHub (con la clave) de las columnas M "Publicado (enlace)" y N "Ubicación (privada)".
   Solo completa celdas vacías: nunca reemplaza lo que ya escribió el autor y nunca toca las columnas A a L.
   En la columna N solo acepta ubicaciones estimadas por la descripción (las exactas de foto o celular las pone el formulario). */
function completar_(d) {
  if (!clave_ok_(d.clave)) return json_({ok: false, error: 'clave'});
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var h = hoja_(), v = h.getDataRange().getValues(), fila = {}, res = [];
  for (var i = 1; i < v.length; i++) if (v[i][1]) fila[String(v[i][1])] = i;
  (d.items || []).slice(0, 50).forEach(function (it) {
    var id = txt_(it.id, 40), i = fila[id], r = {id: id};
    if (i == null) { r.estado = 'identificador no encontrado'; res.push(r); return; }
    var pub = txt_(it.publicado, 300), ub = txt_(it.ubicacion, 300);
    if (pub) {
      if (!/^https:\/\/(www\.|m\.|web\.)?(facebook\.com|fb\.com|fb\.watch|instagram\.com)\//i.test(pub)) r.publicado = 'enlace no aceptado';
      else if (String(v[i][12] || '').trim()) r.publicado = 'ya tenía enlace';
      else { h.getRange(i + 1, 13).setValue(pub); r.publicado = 'cargado'; }
    }
    if (ub) {
      if (!/^-?\d{1,2}\.\d+, ?-?\d{1,3}\.\d+ \(estimada por la descripción: /.test(ub)) r.ubicacion = 'formato no aceptado';
      else if (String(v[i][13] || '').trim()) r.ubicacion = 'ya tenía ubicación';
      else { h.getRange(i + 1, 14).setValue(ub); r.ubicacion = 'cargada'; }
    }
    res.push(r);
  });
  lock.releaseLock();
  return json_({ok: true, resultado: res});
}

/* Video del reporte, recibido en partes de 3 MB y subido a Drive con una carga reanudable (sin armarlo en memoria).
   Cada parte llega en orden; la última completa el archivo en la carpeta de fotos. Al llegar el reporte se le pone el nombre definitivo. */
function videoParte_(d) {
  var id = txt_(d.id, 40), n = Number(d.n), total = Number(d.total), tam = Number(d.tam);
  if (!/^[a-z0-9]{10,40}$/.test(id) || !(n >= 0) || !(total >= 1) || n >= total || !(tam > 0) || tam > MAX_VIDEO || total > Math.ceil(MAX_VIDEO / PARTE_VIDEO))
    return json_({ok: false, error: 'parte inválida'});
  var cache = CacheService.getScriptCache(), ck = 'vp' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH');
  var c = Number(cache.get(ck) || 0);
  if (c >= MAX_PARTES_HORA) return json_({ok: false, error: 'intente más tarde'});
  cache.put(ck, String(c + 1), 3700);
  var bytes = Utilities.base64Decode(String(d.datos || ''));
  var ini = n * PARTE_VIDEO, fin = ini + bytes.length - 1;
  if (bytes.length === 0 || (n < total - 1 && bytes.length !== PARTE_VIDEO) || fin >= tam) return json_({ok: false, error: 'tamaño de parte inválido'});
  var tok = ScriptApp.getOAuthToken(), tipo = /^video\/[a-z0-9.+-]+$/i.test(d.tipo || '') ? d.tipo : 'video/mp4';
  var ses = cache.get('vs_' + id);
  if (n === 0 && !ses) {
    var r0 = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
      method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
      headers: {Authorization: 'Bearer ' + tok, 'X-Upload-Content-Type': tipo, 'X-Upload-Content-Length': String(tam)},
      payload: JSON.stringify({name: 'video-en-curso-' + id, parents: [carpeta_().getId()]})});
    var h = r0.getHeaders();
    ses = h.Location || h.location;
    if (!ses) return json_({ok: false, error: 'no se pudo iniciar la carga'});
    cache.put('vs_' + id, ses, 21600);
  }
  if (!ses) return json_({ok: false, error: 'carga no iniciada'});
  var r = UrlFetchApp.fetch(ses, {method: 'put', contentType: tipo, payload: bytes, muteHttpExceptions: true,
    headers: {Authorization: 'Bearer ' + tok, 'Content-Range': 'bytes ' + ini + '-' + fin + '/' + tam}});
  var cod = r.getResponseCode();
  if (cod === 308) return json_({ok: true, parte: n});
  if (cod === 200 || cod === 201) {
    var f = JSON.parse(r.getContentText() || '{}');
    if (f.id) cache.put('v_' + id, f.id, 21600);
    return json_({ok: true, parte: n, listo: true});
  }
  return json_({ok: false, error: 'carga de video: ' + cod});
}

/* Ubicación estimada a partir del lugar elegido y de la descripción (esquinas "X y Y", "X al 1234"), con el geocodificador de Google.
   Solo se acepta un resultado dentro de la provincia de Corrientes. Es una referencia para análisis e informes, no una dirección verificada. */
function ubicarPorTexto_(lugar, desc) {
  var esCap = /capital|corrientes capital/i.test(lugar) || !/,|localidad/i.test(lugar);
  var zona = String(lugar || '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
  var ciudad = esCap ? 'Corrientes' : zona;   // los barrios de la Capital llegan sin la localidad (por ejemplo "Sur")
  var t = String(desc || '').replace(/\s+/g, ' ')
    .replace(/\bavda?\.? /gi, 'Avenida ').replace(/\bav\.? /gi, 'Avenida ').replace(/\bgral\.? /gi, 'General ').replace(/\bconstanera\b/gi, 'Costanera');
  var q = [], m;
  var W = "[A-Za-zÁÉÍÓÚÑáéíóúñ0-9][\\wÁÉÍÓÚÑáéíóúñ]*";
  var P = '(' + W + '(?: (?:de |del |la |las |los )?' + W + '){0,3})';
  var Q = '(?:\\b(?:en|calle|calles|sobre|esquina|entre|frente a|cerca de)\\s)';
  var limpia = function (x) { return String(x).replace(/^.*\b(?:en|esquina|calle|calles|sobre|entre)\b(?:\s(?:de|la|las|los|el))*\s/i, ''); };
  if ((m = new RegExp(Q + P + ' (?:y|e|esquina|esq\\.?) ' + P, 'i').exec(t))) q.push(limpia(m[1]) + ' y ' + m[2].split(/\.(\s|$)/)[0]);
  if ((m = new RegExp(Q + P + ' (?:al|n°|nro\\.?|número) ?(\\d{2,5})', 'i').exec(t))) q.push(limpia(m[1]) + ' ' + m[2]);
  q.push(zona);
  var g = Maps.newGeocoder().setRegion('ar').setLanguage('es');
  var geo = function (txt) {
    var r = g.geocode(txt);
    if (!r || r.status !== 'OK' || !r.results.length) return null;
    var loc = r.results[0].geometry.location;
    if (loc.lat < -31.2 || loc.lat > -26.9 || loc.lng < -60 || loc.lng > -55.5) return null;
    if (/capital/i.test(lugar) && (loc.lat < -27.6 || loc.lat > -27.38 || loc.lng < -58.92 || loc.lng > -58.68)) return null;   // un barrio de la Capital tiene que caer dentro de la ciudad
    return {lat: loc.lat, lon: loc.lng, tipo: (r.results[0].types || []).join(' ')};
  };
  var sufijo = ', ' + (ciudad && ciudad !== zona ? ciudad + ', ' : '') + 'Corrientes, Argentina';
  var centro = zona ? geo(zona + sufijo) : null;
  var km = function (p1, p2) { var dy = (p1.lat - p2.lat) * 111, dx = (p1.lon - p2.lon) * 111 * Math.cos(p1.lat * Math.PI / 180); return Math.sqrt(dx * dx + dy * dy); };
  for (var i = 0; i < q.length - 1; i++) {
    var vari = [q[i], q[i].replace(' y ', ' & ')];
    for (var j = 0; j < vari.length; j++) {
      var p = geo(vari[j] + ', ' + zona + sufijo);
      if (!p || /^(locality|administrative_area|country|political)/.test(p.tipo)) continue;
      if (centro && km(p, centro) > (esCap ? 2.5 : 8)) continue;   // un punto lejos del barrio elegido es un error del geocodificador
      return {lat: p.lat, lon: p.lon, ref: q[i]};
    }
  }
  if (centro) return {lat: centro.lat, lon: centro.lon, ref: zona + ', centro del barrio o localidad'};
  return null;
}

function susc_() {
  var ss = hoja_().getParent(), h = ss.getSheetByName('Suscripciones');
  if (!h) {
    h = ss.insertSheet('Suscripciones');
    h.appendRow(['Alta', 'Endpoint', 'p256dh', 'auth', 'Departamentos', 'Tipos de aviso', 'Dispositivo', 'Última actualización', 'Barrio', 'Modelo y sistema', 'Navegador', 'Cómo se activó', 'Llegó al tablero desde', 'Confirmaciones', 'Ubicación aproximada (privada)']);
    h.setFrozenRows(1);
  }
  return h;
}

/* Zona a partir de las coordenadas que el vecino eligió compartir al activar las alertas: departamento, localidad y barrio
   (geocodificación inversa de Google). No se guarda nada aquí; solo sirve para proponerle su zona en el panel de alertas. */
function zona_(p) {
  var la = Number(p.lat), lo = Number(p.lon);
  if (!isFinite(la) || !isFinite(lo)) return json_({ok: false, error: 'coordenadas'});
  var cache = CacheService.getScriptCache(), ck = 'z' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH'), n = Number(cache.get(ck) || 0);
  if (n >= 300) return json_({ok: false, error: 'intente más tarde'});
  cache.put(ck, String(n + 1), 3700);
  var r = Maps.newGeocoder().setLanguage('es').reverseGeocode(la, lo), o = {ok: true};
  if (!r || r.status !== 'OK') return json_({ok: false, error: 'sin resultado'});
  (r.results || []).slice(0, 6).forEach(function (x) {
    (x.address_components || []).forEach(function (c) {
      var t = c.types || [];
      if (t.indexOf('administrative_area_level_1') >= 0 && !o.provincia) o.provincia = c.long_name;
      if (t.indexOf('administrative_area_level_2') >= 0 && !o.depto) o.depto = c.long_name;
      if (t.indexOf('locality') >= 0 && !o.localidad) o.localidad = c.long_name;
      if ((t.indexOf('neighborhood') >= 0 || t.indexOf('sublocality') >= 0 || t.indexOf('sublocality_level_1') >= 0) && !o.barrio) o.barrio = c.long_name;
    });
  });
  if (!/corrientes/i.test(o.provincia || '')) { o.depto = ''; o.fuera = true; }
  if (o.depto) o.depto = String(o.depto).replace(/^Departamento (de )?/i, '');
  if (/^corrientes$/i.test(o.localidad || '') && !/capital/i.test(o.depto || '')) o.depto = o.depto || 'Capital';
  return json_(o);
}

/* Informe de usuarios, sin identificadores: lo pide una vez por día la automatización de GitHub (con la clave),
   que guarda el resumen en el repositorio; además lo envía por correo al autor. */
function informe_(d) {
  if (!clave_ok_(d.clave)) return json_({ok: false, error: 'clave'});
  var suma = function (o, k) { k = k || 'sin dato'; o[k] = (o[k] || 0) + 1; };
  var iv = inst_().getDataRange().getValues(), I = {total: 0, instalados: 0, solo_navegador: 0, dentro_de_redes: 0, aperturas_totales: 0, con_alertas: 0, sin_alertas: 0, sin_dato_aun: 0, activas_7_dias: 0,
      por_ubicacion: {}, por_zona_elegida_sin_ubicacion: {}, por_dispositivo: {}}, ahora = Date.now(), DET = [];
  for (var i = 1; i < iv.length; i++) {
    if (!iv[i][1]) continue; I.total++; suma(I.por_dispositivo, String(iv[i][2] || 'otro').split(',')[0]);
    var pl = String(iv[i][2] || ''); if (/instalada/.test(pl)) I.instalados++; else I.solo_navegador++; if (/dentro de/.test(pl)) I.dentro_de_redes++;
    I.aperturas_totales += Number(iv[i][7]) || 1;
    DET.push([iv[i][0] instanceof Date ? Utilities.formatDate(iv[i][0], 'GMT-3', 'dd/MM HH:mm') : '', pl, iv[i][3] instanceof Date ? Utilities.formatDate(iv[i][3], 'GMT-3', 'dd/MM HH:mm') : '', iv[i][4] || 'sin dato', iv[i][5] || 'sin zona', iv[i][6] || '', Number(iv[i][7]) || 1]);
    var ua = iv[i][3] instanceof Date ? iv[i][3].getTime() : 0; if (ua && ahora - ua < 7 * 864e5) I.activas_7_dias++;
    var al = String(iv[i][4] || '');
    if (al === 'Sí') { I.con_alertas++; var ub = String(iv[i][6] || ''); if (ub) suma(I.por_ubicacion, ub); else suma(I.por_zona_elegida_sin_ubicacion, String(iv[i][5] || 'sin zona')); }
    else if (al === 'No') I.sin_alertas++; else I.sin_dato_aun++;
  }
  var sv = susc_().getDataRange().getValues(), S = {total: 0, por_ubicacion: {}, por_zona_elegida_sin_ubicacion: {}, por_dispositivo: {}};
  for (var j = 1; j < sv.length; j++) {
    if (!sv[j][1]) continue; S.total++; suma(S.por_dispositivo, String(sv[j][6] || 'otro'));
    var zu = String(sv[j][14] || ''), zl = zu.indexOf(':') > 0 ? zu.slice(0, zu.indexOf(':')) : '';
    var ze = sv[j][4] === 'todos' || !sv[j][4] ? 'Toda la provincia' : sv[j][4] === 'Capital' ? 'Capital' + (sv[j][8] ? ', ' + sv[j][8] : '') : String(sv[j][4]);
    if (zl) suma(S.por_ubicacion, zl); else suma(S.por_zona_elegida_sin_ubicacion, ze);
  }
  var res = {ok: true, generado: Utilities.formatDate(new Date(), 'GMT-3', 'dd/MM/yyyy HH:mm') + ' h', instalaciones: I, suscripciones_alertas: S};
  if (d.correo) {
    var esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var TH = 'style="background:#1f6f8b;color:#fff;text-align:left;padding:6px 8px;border:1px solid #c9d6db;font-size:13px"';
    var TD = 'style="padding:5px 8px;border:1px solid #c9d6db;font-size:13px"', TDN = 'style="padding:5px 8px;border:1px solid #c9d6db;font-size:13px;text-align:right"';
    var tabla = function (titulo, cab, filas) {
      return '<h3 style="font-family:Arial,sans-serif;color:#0c3f52;margin:18px 0 6px">' + esc(titulo) + '</h3><table style="border-collapse:collapse;font-family:Arial,sans-serif">' +
        '<tr>' + cab.map(function (c) { return '<th ' + TH + '>' + esc(c) + '</th>'; }).join('') + '</tr>' +
        (filas.length ? filas.map(function (f) { return '<tr>' + f.map(function (c) { return '<td ' + (typeof c === 'number' ? TDN : TD) + '>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('')
                      : '<tr><td ' + TD + ' colspan="' + cab.length + '">(sin datos)</td></tr>') + '</table>';
    };
    var conteo = function (o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).map(function (k) { return [k, o[k]]; }); };
    var html = '<div style="font-family:Arial,sans-serif;color:#13262d"><h2 style="color:#0c3f52;margin:0 0 4px">Tablero Ciudadano, informe diario de usuarios</h2><p style="margin:0 0 8px;color:#555">' + esc(res.generado) + '</p>' +
      tabla('Resumen', ['Indicador', 'Cantidad'], [
        ['Dispositivos que usan el tablero', I.total], ['Con el tablero instalado', I.instalados], ['Solo desde el navegador', I.solo_navegador],
        ['De ellos, dentro de Facebook o Instagram', I.dentro_de_redes], ['Veces que se abrió el tablero (total)', I.aperturas_totales],
        ['Abrieron el tablero en los últimos 7 días', I.activas_7_dias], ['Con alertas activadas', I.con_alertas], ['Sin alertas', I.sin_alertas],
        ['Sin dato todavía (no volvieron a abrirlo desde el registro diario)', I.sin_dato_aun], ['Dispositivos con alertas (incluye los del navegador)', S.total]]) +
      tabla('Con alertas, por localidad o barrio según su ubicación', ['Localidad o barrio', 'Dispositivos'], conteo(S.por_ubicacion)) +
      tabla('Con alertas, sin ubicación compartida, por zona elegida', ['Zona de los avisos', 'Dispositivos'], conteo(S.por_zona_elegida_sin_ubicacion)) +
      tabla('Por tipo de dispositivo', ['Dispositivo', 'Cantidad'], conteo(I.por_dispositivo)) +
      tabla('Registro completo', ['Alta', 'Dispositivo', 'Última apertura', 'Alertas', 'Zona de los avisos', 'Localidad por ubicación', 'Aperturas'], DET) +
      '<p style="margin-top:14px;font-size:12px;color:#555">Se adjunta el registro completo en una planilla (CSV) para abrir con Excel o Google Sheets. Detalle en las pestañas Instalaciones y Suscripciones de la <a href="' + SpreadsheetApp.openById(prop_('HOJA')).getUrl() + '">planilla de reportes</a>.</p></div>';
    var csv = '﻿' + [['Alta', 'Dispositivo', 'Ultima apertura', 'Alertas', 'Zona de los avisos', 'Localidad por ubicacion', 'Aperturas']].concat(DET)
      .map(function (f) { return f.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Tablero Ciudadano: informe diario de usuarios (' + res.generado + ')',
      'Informe diario de usuarios del Tablero Ciudadano. Dispositivos: ' + I.total + ', con alertas: ' + S.total + '. Abra este correo en formato HTML para ver las tablas.',
      {htmlBody: html, attachments: [Utilities.newBlob(csv, 'text/csv', 'usuarios_tablero_' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyy-MM-dd') + '.csv')]});
  }
  return json_(res);
}

function ubicSusc_(u) {
  u = u || {}; var la = Number(u.lat), lo = Number(u.lon);
  if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 || (!la && !lo)) return '';
  return (u.zona ? txt_(u.zona, 120) + ': ' : '') + la.toFixed(3) + ', ' + lo.toFixed(3) + (Number(u.precision) > 0 ? ' (±' + Math.round(Number(u.precision)) + ' m)' : '') + ', ' + Utilities.formatDate(new Date(), 'GMT-3', 'dd/MM/yyyy');
}

function clave_ok_(c) { return CLAVE_PUSH && CLAVE_PUSH !== 'PEGAR_AQUI_LA_CLAVE' && String(c || '') === CLAVE_PUSH; }

function probar() {
  var c = carpeta_(), h = hoja_();
  Logger.log('Carpeta de fotos: ' + c.getUrl());
  Logger.log('Planilla de reportes: ' + h.getParent().getUrl());
  Logger.log('Correo de aviso: ' + Session.getEffectiveUser().getEmail());
  Logger.log('Suscripciones a alertas: ' + (susc_().getLastRow() - 1) + ' (pestaña "Suscripciones" de la misma planilla)');
  Logger.log('Instalaciones registradas: ' + (inst_().getLastRow() - 1) + ' (pestaña "Instalaciones")');
  Logger.log('Permiso para videos: ' + (ScriptApp.getOAuthToken() ? 'listo' : 'pendiente') + ', ' + UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user', {headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions: true}).getResponseCode());
}

function carpeta_() {
  var id = prop_('CARPETA');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var c = DriveApp.createFolder('Tablero Ciudadano, fotos de reportes');
  PropertiesService.getScriptProperties().setProperty('CARPETA', c.getId());
  return c;
}

function hoja_() {
  var id = prop_('HOJA');
  if (id) { try { return SpreadsheetApp.openById(id).getSheets()[0]; } catch (e) {} }
  var ss = SpreadsheetApp.create('Tablero Ciudadano, reportes recibidos'), h = ss.getSheets()[0];
  h.appendRow(['Recibido', 'Identificador', 'Fecha informada', 'Nombre o alias', 'Lugar', 'Qué está pasando', 'Descripción',
               'Contacto', 'Página', 'Fotos', 'Enlaces de las fotos', 'Verificación', 'Publicado (enlace)', 'Ubicación (privada)']);
  h.setFrozenRows(1);
  PropertiesService.getScriptProperties().setProperty('HOJA', ss.getId());
  return h;
}

function cabeceraReclamos_(h) {
  if (String(h.getRange(1, 16).getValue()) === 'Estado del reclamo') return;
  h.getRange(1, 15, 1, 6).setValues([['Cómo responder', 'Estado del reclamo', 'Organismo ante el que reclamó el vecino', 'Fecha del reclamo formal', 'Nota pública (sin datos personales)', 'Aviso al celular (privado)']]);
}

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function txt_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
