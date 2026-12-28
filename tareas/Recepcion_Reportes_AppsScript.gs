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
var CLAVE_PROPUESTAS = 'PEGAR_AQUI_LA_CLAVE_DE_PROPUESTAS';   // clave propia de la tarea que redacta las respuestas; solo permite escribir las columnas U e Y vacías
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
    if (d.accion === 'propuesta') return propuesta_(d);
    if (d.accion === 'opinion') return opinion_(d);
    if (d.accion === 'acuse') return acuse_(d);
    if (d.accion === 'publicacion') return publicacionTarea_(d);
    if (d.accion === 'sugerencia') return sugerencia_(d);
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
                    resp || 'no hace falta', 'Recibido', '', '', '', txt_(d.push, 600),
                    '', '', resp && resp !== 'no hace falta' ? 'Registro con consulta' : 'Registro', 'Formulario del tablero', ambito_(tipo), 'Vecino']);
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
        '\n\nPara verlo y responder: https://tablerocorrientes.github.io/panel (entrar con la cuenta de Google del Tablero Ciudadano)' + '\n\nPlanilla de reportes: ' + SpreadsheetApp.openById(prop_('HOJA')).getUrl());
    }
    return json_({ok: true, id: id});
  } catch (err) {
    return json_({ok: false, error: String(err).slice(0, 120)});
  }
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.panel !== undefined) return panel_();
  if (p.accion === 'reclamos') {
    if (!clave_ok_(p.clave)) return json_({ok: false, error: 'clave'});
    var hr = hoja_(), vr = hr.getDataRange().getValues(), rec = [];
    for (var r = 1; r < vr.length; r++) {
      var f = vr[r];
      if (!f[1] || /PRUEBA/i.test(String(f[4])) || /Prueba técnica/i.test(String(f[5]))) continue;
      if (String(f[25] || '') === 'Administrador') continue;   // registros cargados por el administrador: nunca salen del panel y la planilla
      // solo datos no personales: nunca nombre, contacto, descripción completa ni ubicación exacta
      rec.push({id: String(f[1]), recibido: f[0] instanceof Date ? Utilities.formatDate(f[0], 'GMT-3', 'yyyy-MM-dd HH:mm') : String(f[0]), tipo: String(f[5] || ''),
                lugar: String(f[4] || ''), verificacion: String(f[11] || ''), estado: String(f[15] || 'Recibido'), organismo: String(f[16] || ''),
                canalizado: f[17] instanceof Date ? Utilities.formatDate(f[17], 'GMT-3', 'yyyy-MM-dd') : String(f[17] || ''), nota: String(f[18] || '').slice(0, 300),
                respuesta: String(f[14] || ''), push: String(f[19] || ''), op: !!f[26],
                // privados: solo viajan al ciclo protegido con clave, que los publica CIFRADOS con el número de reclamo
                desc: String(f[6] || '').slice(0, 800), hecho: String(f[2] || ''), fotos: Number(f[9]) || 0});
    }
    return json_({ok: true, reclamos: rec});
  }
  if (p.accion === 'publicaciones') {
    var lp = listarPubs_(false);
    lp.forEach(function (x) { delete x.fila; delete x.mostrar; });
    return json_({ok: true, publicaciones: lp});
  }
  if (p.accion === 'acuses') {
    if (!CLAVE_PUSH || /^PEGAR_AQUI/.test(CLAVE_PUSH) || p.clave !== CLAVE_PUSH) return json_({ok: false, error: 'clave'});
    return json_({ok: true, acuses: contarAcuses_(), dev: devAcuses_()});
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
    if (!/asesorad|registrad|respondid|resuelt|presentad|canalizad/i.test(String(ult[15] || ''))) return json_({ok: false, error: 'pendiente', consultas: n});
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
                    orig[14] || 'no hace falta', 'Recibido', '', '', '', txt_(d.push, 600) || orig[19] || '',
                    '', '', 'Registro con consulta', 'Consulta adicional desde el tablero', orig[24] || ambito_(orig[5]), orig[25] || 'Vecino']);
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
        '\n\nPara verlo y responder: https://tablerocorrientes.github.io/panel (entrar con la cuenta de Google del Tablero Ciudadano)' + '\n\nPlanilla de reportes: ' + SpreadsheetApp.openById(prop_('HOJA')).getUrl());
    }
    return json_({ok: true, id: id, consulta: n + 1, maximo: MAX_CONSULTAS});
  } catch (err) {
    try { lock.releaseLock(); } catch (e2) {}
    return json_({ok: false, error: String(err).slice(0, 120)});
  }
}

// la tarea de respuestas deja la propuesta en la columna U (solo si está vacía) y el ámbito en la Y (solo si está vacío)
function propuesta_(d) {
  if (!CLAVE_PROPUESTAS || /^PEGAR_AQUI/.test(CLAVE_PROPUESTAS) || String(d.clave || '') !== CLAVE_PROPUESTAS) return json_({ok: false, error: 'clave'});
  var h = hoja_(); cabeceraReclamos_(h);
  var ids = h.getRange(1, 2, h.getLastRow(), 1).getValues(), id = String(d.id || ''), fila = 0;
  for (var i = 1; i < ids.length; i++) if (String(ids[i][0]) === id) { fila = i + 1; break; }
  if (!fila) return json_({ok: false, error: 'no existe'});
  var r = {ok: true, fila: fila, propuesta: false, ambito: false}, texto = String(d.texto || '').slice(0, 5000), amb = String(d.ambito || '');
  if (texto && !String(h.getRange(fila, 21).getValue())) { h.getRange(fila, 21).setValue(texto); r.propuesta = true; }
  if (/^(Municipal|Provincial|Nacional)$/.test(amb) && !String(h.getRange(fila, 25).getValue())) { h.getRange(fila, 25).setValue(amb); r.ambito = true; }
  return json_(r);
}

// Vecino 24: opinión opcional del vecino sobre el asesoramiento recibido (una por consulta, solo si ya fue asesorada)
function opinion_(d) {
  var id = txt_(d.id, 40).replace(/^N°\s*/i, ''), valor = txt_(d.valor, 20), com = txt_(d.comentario, 500);
  if (!/^\d{8}-\d{6}-\d{1,3}(-c\d+)?$/.test(id) || !/^(Sí|Más o menos|No)$/.test(valor)) return json_({ok: false, error: 'datos'});
  var cache = CacheService.getScriptCache(), k = 'op' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH'), n0 = Number(cache.get(k) || 0);
  if (n0 >= MAX_POR_HORA) return json_({ok: false, error: 'demasiados envíos, intente más tarde'});
  cache.put(k, String(n0 + 1), 3700);
  var h = hoja_(); cabeceraReclamos_(h);
  var ids = h.getRange(1, 2, h.getLastRow(), 1).getValues(), fila = 0;
  for (var i = 1; i < ids.length; i++) if (String(ids[i][0]) === id) { fila = i + 1; break; }
  if (!fila) return json_({ok: false, error: 'no existe'});
  if (!/asesorad|respondid|resuelt/i.test(String(h.getRange(fila, 16).getValue()))) return json_({ok: false, error: 'todavía no fue asesorado'});
  if (String(h.getRange(fila, 27).getValue())) return json_({ok: false, error: 'ya enviada'});
  var texto = valor + (com ? ': ' + com : '') + ' (' + Utilities.formatDate(new Date(), 'GMT-3', 'dd/MM/yyyy HH:mm') + ')';
  h.getRange(fila, 27).setValue(texto);
  if (AVISAR_POR_CORREO) {
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Vecino 24: opinión del vecino sobre el caso N° ' + id + ' (' + valor + ')',
        'Caso N° ' + id + ': ' + h.getRange(fila, 6).getValue() + ', ' + h.getRange(fila, 5).getValue() + '\n¿Le sirvió el asesoramiento? ' + valor + (com ? '\nComentario: ' + com : '') + '\n\nPara verlo y responder: https://tablerocorrientes.github.io/panel (entrar con la cuenta de Google del Tablero Ciudadano)');
    } catch (e) {}
  }
  return json_({ok: true});
}

// Acuse de recibo de los avisos: cada celular avisa que recibió una notificación (sin datos personales).
// Sirve para comprobar que los avisos que Google acepta llegan de verdad a los teléfonos.
function acuses_() {
  var ss = hoja_().getParent(), h = ss.getSheetByName('Acuses');
  if (!h) { h = ss.insertSheet('Acuses'); h.appendRow(['Recibido', 'Envío', 'Aviso', 'Dispositivo']); h.setFrozenRows(1); }
  return h;
}
function acuse_(d) {
  var env = txt_(d.envio, 40), tag = txt_(d.tag, 60), dev = /^[0-9a-f]{16}$/.test(String(d.dev || '')) ? String(d.dev) : '';
  if (!/^[\w|:.-]{4,40}$/.test(env)) return json_({ok: false});
  var cache = CacheService.getScriptCache(), k = 'ac' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH'), n0 = Number(cache.get(k) || 0);
  if (n0 >= 3000) return json_({ok: false});
  cache.put(k, String(n0 + 1), 3700);
  acuses_().appendRow([new Date(), env, tag, dev]);
  return json_({ok: true});
}
// confirmaciones por dispositivo (identificador anónimo de 16 caracteres) de los últimos 2 días, para el reenvío automático
function devAcuses_() {
  var h = acuses_(), v = h.getDataRange().getValues(), lim = Date.now() - 2 * 864e5, c = {};
  for (var i = 1; i < v.length; i++) if (v[i][0] instanceof Date && v[i][0].getTime() > lim && v[i][3]) {
    var e = String(v[i][1]); (c[e] = c[e] || []); if (c[e].indexOf(String(v[i][3])) < 0) c[e].push(String(v[i][3]));
  }
  return c;
}
function contarAcuses_() {
  var h = acuses_(), v = h.getDataRange().getValues(), lim = Date.now() - 3 * 864e5, c = {};
  for (var i = 1; i < v.length; i++) if (v[i][0] instanceof Date && v[i][0].getTime() > lim) c[v[i][1]] = (c[v[i][1]] || 0) + 1;
  if (v.length > 5000) h.deleteRows(2, v.length - 4000);   // se conservan los últimos días
  return c;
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
    /* indicadores del día y variación respecto del informe anterior */
    var dia = 864e5, nuevos = 0, act24 = 0;
    for (var i2 = 1; i2 < iv.length; i2++) { if (!iv[i2][1]) continue; if (iv[i2][0] instanceof Date && ahora - iv[i2][0].getTime() < dia) nuevos++; if (iv[i2][3] instanceof Date && ahora - iv[i2][3].getTime() < dia) act24++; }
    var altas = 0; for (var j2 = 1; j2 < sv.length; j2++) if (sv[j2][1] && sv[j2][0] instanceof Date && ahora - sv[j2][0].getTime() < dia) altas++;
    var av = acuses_().getDataRange().getValues(), conf = 0, devs = {}, porEnv = {};
    for (var k2 = 1; k2 < av.length; k2++) if (av[k2][0] instanceof Date && ahora - av[k2][0].getTime() < dia) { conf++; if (av[k2][3]) devs[av[k2][3]] = 1; porEnv[av[k2][1]] = (porEnv[av[k2][1]] || 0) + 1; }
    var envios = 0, entregas = 0, detEnv = [], zonaDia = {};
    try {
      var ne = JSON.parse(UrlFetchApp.fetch('https://tablerocorrientes.github.io/data/notif_estado.json?t=' + ahora, {muteHttpExceptions: true}).getContentText());
      var zd = ne.zona_dia || {}, fHoy = Utilities.formatDate(new Date(), 'GMT-3', 'yyyy-MM-dd'), fAyer = Utilities.formatDate(new Date(ahora - dia), 'GMT-3', 'yyyy-MM-dd');
      [fAyer, fHoy].forEach(function (f) { Object.keys(zd[f] || {}).forEach(function (z) { var zn = z === 'todos' ? 'Toda la provincia' : z; zonaDia[zn] = zonaDia[zn] || [0, 0]; zonaDia[zn][f === fHoy ? 1 : 0] += zd[f][z]; }); });
      Object.keys(ne.envios || {}).forEach(function (k) { var e = ne.envios[k], t = Date.parse(e.hora); if (t && ahora - t < dia) { envios++; entregas += Number(e.dispositivos) || 0; detEnv.push([Utilities.formatDate(new Date(t), 'GMT-3', 'dd/MM HH:mm'), /\|d$/.test(k) ? 'Aviso diario' : 'Alerta', Number(e.dispositivos) || 0, porEnv[k] || 0]); } });
    } catch (eNe) {}
    var aportes = Math.max(0, hoja_().getLastRow() - 1);
    /* seguidores del canal de WhatsApp: la página pública del canal muestra la cifra ("139 followers") */
    var canal = null;
    try {
      var wa = UrlFetchApp.fetch('https://www.whatsapp.com/channel/0029VbEak6FLikg6MmUR651l', {muteHttpExceptions: true, headers: {'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en'}}).getContentText();
      var mw = /([\d.,]+)\s*(K|mil)?\s*(followers|seguidores)/i.exec(wa);
      if (mw) { canal = Number(mw[1].replace(/[.,]/g, '')); if (mw[2]) canal = Math.round(parseFloat(mw[1].replace(',', '.')) * 1000); }
    } catch (eWa) {}
    if (canal == null) {   // respaldo: la cifra que GitHub lee cada hora de la página del canal
      try { var cj = JSON.parse(UrlFetchApp.fetch('https://tablerocorrientes.github.io/data/canal.json?t=' + ahora, {muteHttpExceptions: true}).getContentText()); if (cj && cj.seguidores) canal = Number(cj.seguidores); } catch (eCj) {}
    }
    /* casos nuevos de Vecino 24 en las últimas 24 h (solo para el autor: este correo es privado) */
    var hv = hoja_().getDataRange().getValues(), casos = [];
    for (var c2 = 1; c2 < hv.length; c2++) {
      var fv = hv[c2];
      if (!fv[1] || !(fv[0] instanceof Date) || ahora - fv[0].getTime() >= dia) continue;
      if (/PRUEBA/i.test(String(fv[4])) || /Prueba técnica/i.test(String(fv[5])) || String(fv[25] || '') === 'Administrador') continue;
      casos.push([Utilities.formatDate(fv[0], 'GMT-3', 'dd/MM HH:mm'), String(fv[1]), String(fv[5] || ''), String(fv[4] || ''), String(fv[6] || '').slice(0, 220), String(fv[15] || 'Recibido')]);
    }
    var hoyV = {canal: canal, total: I.total, nuevos: nuevos, act24: act24, act7: I.activas_7_dias, inst: I.instalados, redes: I.dentro_de_redes, alertas: S.total, altas: altas, envios: envios, entregas: entregas, conf: conf, devs: Object.keys(devs).length, aportes: aportes, aperturas: I.aperturas_totales};
    var pp = PropertiesService.getScriptProperties(), prev = JSON.parse(pp.getProperty('INF_PREV') || 'null');
    var hist = JSON.parse(pp.getProperty('INF_HIST') || '[]');   // últimos 7 informes, para comparar con el promedio semanal
    var bajas = prev ? Math.max(0, prev.alertas + altas - S.total) : 0;
    /* Los indicadores que dependen del clima (avisos, entregas, confirmaciones, aperturas) se comparan con el promedio de
       los últimos 7 días y sus bajas se muestran como normales, no como falla: un día sin alertas tiene menos avisos. */
    var CLIMA = {envios: 1, entregas: 1, conf: 1, devs: 1, act24: 1, nuevos: 1};
    var vr = function (k) {
      if (hoyV[k] == null) return 'sin dato hoy';
      var base = hist.filter(function (h) { return h && h[k] != null; });
      if (!base.length) { if (!prev || prev[k] == null) return '(primer informe)'; base = [prev]; }
      var prom = base.reduce(function (a, h) { return a + Number(h[k]); }, 0) / base.length, d0 = Math.round(hoyV[k] - prom);
      var txt = (base.length > 1 ? ' vs. promedio de ' + base.length + ' días' : ' vs. informe anterior');
      if (d0 === 0) return '= sin cambio' + txt;
      if (CLIMA[k]) return (d0 > 0 ? '● +' : '● ') + d0 + txt + (d0 < 0 ? ' (normal en días con menos alertas)' : '');
      return (d0 > 0 ? '▲ +' : '▼ ') + d0 + txt;
    };
    pp.setProperty('INF_PREV', JSON.stringify(hoyV));
    hist.push(hoyV); pp.setProperty('INF_HIST', JSON.stringify(hist.slice(-7)));
    var pctConf = entregas ? Math.round(100 * conf / entregas) : null;
    var promK = function (k) { var b = hist.slice(0, -1).filter(function (h) { return h && h[k] != null; }); return b.length ? b.reduce(function (x, h) { return x + Number(h[k]); }, 0) / b.length : null; };
    var difK = function (k) { var p = promK(k); return p == null || hoyV[k] == null ? null : Math.round(hoyV[k] - p); };
    var diagnostico_ = function () {
      var L = [], dA = difK('alertas'), dT = difK('total'), dC = difK('canal'), d7 = difK('act7');
      /* crecimiento */
      var crece = (dA || 0) > 0 || (dT || 0) > 0;
      L.push('<b>Crecimiento:</b> ' + (dA == null ? 'todavía no hay historial para comparar.' :
        (crece ? 'el tablero está creciendo. ' : 'el tablero no creció en el último día. ') + 'Hay ' + S.total + ' dispositivos con alertas (' + (dA >= 0 ? '+' : '') + dA + ' respecto del promedio de la semana) y ' + I.total + ' dispositivos que lo abrieron alguna vez (' + (dT >= 0 ? '+' : '') + dT + ').' +
        (d7 != null && d7 < 0 ? ' En los últimos 7 días lo abrieron ' + I.activas_7_dias + ' dispositivos, ' + (-d7) + ' menos que el promedio: es normal cuando no hay alertas, pero conviene publicar.' : '')));
      L.push('<b>Canal de WhatsApp:</b> ' + (canal == null ? 'no se pudo leer la cifra de seguidores hoy.' : canal + ' seguidores' + (dC == null ? ' (desde mañana se compara).' : ' (' + (dC >= 0 ? '+' : '') + dC + ' respecto del promedio de la semana).')));
      /* notificaciones */
      var nt;
      if (!envios) nt = 'en las últimas 24 h no salió ningún aviso. Si hubo alertas del SMN, es una falla: revisar el correo de errores o el panel de publicar.';
      else if (pctConf >= 80) nt = 'funcionan bien: salieron ' + envios + ' avisos y ' + pctConf + ' % de las entregas fueron confirmadas por los celulares.';
      else if (pctConf >= 60) nt = 'funcionan: salieron ' + envios + ' avisos y ' + pctConf + ' % de las entregas fueron confirmadas. El resto suele confirmar recién cuando el celular vuelve a conectarse o sale del ahorro de batería; no es una falla.';
      else nt = 'hay que revisar: salieron ' + envios + ' avisos, pero solo ' + (pctConf || 0) + ' % de las entregas fueron confirmadas por los celulares.';
      L.push('<b>Notificaciones:</b> ' + nt);
      /* vecinos */
      L.push('<b>Vecino 24:</b> ' + (casos.length ? casos.length + (casos.length === 1 ? ' caso nuevo' : ' casos nuevos') + ' en las últimas 24 h (detalle abajo).' : 'sin casos nuevos en las últimas 24 h.') +
        ' Panel de los vecinos: <a href="https://tablerocorrientes.github.io/panel">tablerocorrientes.github.io/panel</a> (entrar con la cuenta de Google del Tablero Ciudadano).');
      return '<div style="background:#eef7f9;border:1px solid #b9dbe3;border-radius:8px;padding:10px 12px;margin:6px 0 10px;font-size:14px;line-height:1.45"><div style="font-weight:bold;color:#0c3f52;margin-bottom:4px">Diagnóstico del día</div>' + L.map(function (x) { return '<div style="margin:3px 0">' + x + '</div>'; }).join('') + '</div>' +
        (casos.length ? tabla('Casos nuevos de Vecino 24 (últimas 24 h)', ['Recibido', 'Caso', 'Qué pasa', 'Lugar', 'Descripción', 'Estado'], casos) : '');
    };
    var html = '<div style="font-family:Arial,sans-serif;color:#13262d"><h2 style="color:#0c3f52;margin:0 0 4px">Tablero Ciudadano, informe diario de usuarios</h2><p style="margin:0 0 8px;color:#555">' + esc(res.generado) + (prev ? '' : ' (desde mañana se muestra la variación de cada indicador)') + '</p>' +
      diagnostico_() +
      tabla('Lo más importante del día', ['Indicador', 'Hoy', 'Variación (▲▼ crecimiento real; ● depende del clima)'], [
        ['Dispositivos con ALERTAS ACTIVADAS (salud principal)', S.total, vr('alertas')],
        ['Entregas confirmadas por los celulares (salud del envío)', pctConf == null ? 'sin envíos' : pctConf + ' %', pctConf == null ? '' : pctConf >= 80 ? 'bien' : pctConf >= 60 ? 'aceptable (confirman al conectarse)' : 'revisar'], ['Altas de alertas en las últimas 24 h', altas, ''], ['Bajas de alertas en las últimas 24 h', prev ? bajas : '(primer informe)', ''],
        ['Avisos enviados en las últimas 24 h', envios, vr('envios')], ['Entregas a dispositivos (aviso × dispositivo)', entregas, vr('entregas')],
        ['Confirmaciones de recepción en 24 h', conf, vr('conf')], ['Dispositivos distintos que confirmaron', Object.keys(devs).length, vr('devs')],
        ['Dispositivos que abrieron el tablero (total)', I.total, vr('total')], ['Nuevos en las últimas 24 h', nuevos, vr('nuevos')],
        ['Abrieron el tablero en las últimas 24 h', act24, vr('act24')], ['Abrieron el tablero en los últimos 7 días', I.activas_7_dias, vr('act7')],
        ['Con el tablero instalado como aplicación', I.instalados, vr('inst')], ['Abrieron desde Facebook o Instagram (sin alertas posibles allí)', I.dentro_de_redes, vr('redes')],
        ['Aportes y consultas de vecinos (total)', aportes, vr('aportes')], ['Seguidores del canal de WhatsApp', canal == null ? 'sin dato' : canal, vr('canal')]]) +
      tabla('Entregas por zona elegida (ayer y hoy)', ['Zona de los avisos', 'Ayer', 'Hoy'], Object.keys(zonaDia).sort(function (a, b) { return (zonaDia[b][0] + zonaDia[b][1]) - (zonaDia[a][0] + zonaDia[a][1]); }).map(function (z) { return [z, zonaDia[z][0], zonaDia[z][1]]; })) +
      tabla('Avisos de las últimas 24 h y confirmaciones', ['Hora', 'Tipo', 'Dispositivos', 'Confirmaron'], detEnv) +
      tabla('Detalle', ['Indicador', 'Cantidad'], [
        ['Dispositivos que usan el tablero', I.total], ['Con el tablero instalado', I.instalados], ['Solo desde el navegador', I.solo_navegador],
        ['De ellos, dentro de Facebook o Instagram', I.dentro_de_redes], ['Veces que se abrió el tablero (total)', I.aperturas_totales],
        ['Abrieron el tablero en los últimos 7 días', I.activas_7_dias], ['Con alertas activadas', I.con_alertas], ['Sin alertas', I.sin_alertas],
        ['Sin dato todavía (no volvieron a abrirlo desde el registro diario)', I.sin_dato_aun], ['Dispositivos con alertas (incluye los del navegador)', S.total]]) +
      tabla('Con alertas, por localidad o barrio según su ubicación', ['Localidad o barrio', 'Dispositivos'], conteo(S.por_ubicacion)) +
      tabla('Con alertas, sin ubicación compartida, por zona elegida', ['Zona de los avisos', 'Dispositivos'], conteo(S.por_zona_elegida_sin_ubicacion)) +
      tabla('Por tipo de dispositivo', ['Dispositivo', 'Cantidad'], conteo(I.por_dispositivo)) +
      tabla('Últimos 40 dispositivos nuevos (el registro completo va en el archivo adjunto)', ['Alta', 'Dispositivo', 'Última apertura', 'Alertas', 'Zona de los avisos', 'Localidad por ubicación', 'Aperturas'], DET.slice(-40).reverse()) +
      '<p style="margin-top:14px;font-size:12px;color:#555">Se adjunta el registro completo en una planilla (CSV) para abrir con Excel o Google Sheets. Detalle en las pestañas Instalaciones y Suscripciones de la <a href="' + SpreadsheetApp.openById(prop_('HOJA')).getUrl() + '">planilla de reportes</a>.</p></div>';
    var csv = '﻿' + [['Alta', 'Dispositivo', 'Ultima apertura', 'Alertas', 'Zona de los avisos', 'Localidad por ubicacion', 'Aperturas']].concat(DET)
      .map(function (f) { return f.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Tablero Ciudadano: informe diario de usuarios (' + res.generado + ')' + (casos.length ? ', ' + casos.length + (casos.length === 1 ? ' caso nuevo' : ' casos nuevos') + ' de Vecino 24' : ''),
      'Informe diario de usuarios del Tablero Ciudadano. Dispositivos: ' + I.total + ', con alertas: ' + S.total + '. Abra este correo en formato HTML para ver las tablas.',
      {htmlBody: html, attachments: [Utilities.newBlob(csv, 'text/csv', 'usuarios_tablero_' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyy-MM-dd') + '.csv')]});
  }
  return json_(res);
}

/* Ejecutar una vez desde el editor después de instalar la versión: autoriza la lectura del estado de los avisos
   y envía un informe de prueba (fija la base para la variación del informe de mañana). */
function probarInforme() { informe_({clave: CLAVE_PUSH, correo: true}); }

/* Buzón de sugerencias del tablero: anónimo, no es un reclamo. Se guarda en la pestaña Sugerencias y llega por correo. */
function sugerencia_(d) {
  var tema = txt_(d.tema, 80) || 'Otro', texto = String(d.texto == null ? '' : d.texto).trim().slice(0, 3000), contacto = txt_(d.contacto, 120);
  if (texto.length < 3) return json_({ok: false, error: 'falta el texto'});
  var cache = CacheService.getScriptCache(), k = 'sg' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMddHH'), n0 = Number(cache.get(k) || 0);
  if (n0 >= MAX_POR_HORA) return json_({ok: false, error: 'demasiados envíos, intente más tarde'});
  cache.put(k, String(n0 + 1), 3700);
  var ss = hoja_().getParent(), h = ss.getSheetByName('Sugerencias');
  if (!h) { h = ss.insertSheet('Sugerencias'); h.appendRow(['Recibida', 'Tema', 'Sugerencia', 'Contacto (opcional)', 'Desde', 'Dispositivo', 'Alertas en ese dispositivo', 'Estado']); h.setFrozenRows(1); }
  var ahora = new Date();
  h.appendRow([ahora, tema, texto, contacto, txt_(d.pagina, 80), txt_(d.plataforma, 80), txt_(d.alertas, 40), 'nueva']);
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Tablero Ciudadano: nueva sugerencia (' + tema + ')',
      'Tema: ' + tema + '\n\n' + texto + '\n\n' + (contacto ? 'Contacto que dejó: ' + contacto + '\n' : 'Sin contacto (anónima).\n') +
      'Desde: ' + txt_(d.pagina, 80) + ', ' + txt_(d.plataforma, 80) + ', alertas: ' + (txt_(d.alertas, 40) || 'sin dato') + '\nRecibida: ' + Utilities.formatDate(ahora, 'GMT-3', 'dd/MM/yyyy HH:mm') + ' h' + '\n\nTodas las sugerencias: pestaña Sugerencias de la planilla de reportes.',
      {name: 'Buzón de sugerencias, Tablero Ciudadano'});
  } catch (e) {}
  return json_({ok: true});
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
  if (String(h.getRange(1, 27).getValue()) !== 'Opinión del vecino') h.getRange(1, 27).setValue('Opinión del vecino');
  if (String(h.getRange(1, 21).getValue()) !== 'Respuesta propuesta')
    h.getRange(1, 21, 1, 6).setValues([['Respuesta propuesta', 'Respuesta enviada (medio y fecha)', 'Tipo de entrada', 'Fuente', 'Ámbito', 'Cargado por']]);
  if (String(h.getRange(1, 16).getValue()) === 'Estado del reclamo') return;
  h.getRange(1, 15, 1, 6).setValues([['Cómo responder', 'Estado del reclamo', 'Organismo ante el que reclamó el vecino', 'Fecha del reclamo formal', 'Nota pública (sin datos personales)', 'Aviso al celular (privado)']]);
}

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function txt_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// =====================================================================================================
// PANEL DE ADMINISTRADOR DE VECINO 24
// Se abre con la implementación "Panel Vecino 24" (acceso: Solo yo), con la cuenta de Google del autor.
// Cada función del panel vuelve a comprobar que quien la usa es el dueño del programa.
// =====================================================================================================
var COL = {recibido: 1, id: 2, fecha: 3, nombre: 4, lugar: 5, tipo: 6, desc: 7, contacto: 8, pagina: 9, nfotos: 10, fotos: 11, verif: 12,
           publicado: 13, ubic: 14, responder: 15, estado: 16, organismo: 17, formal: 18, nota: 19, push: 20,
           propuesta: 21, enviada: 22, entrada: 23, fuente: 24, ambito: 25, carga: 26, opinion: 27};
var ESTADOS_PANEL = ['Recibido', 'En análisis', 'Asesorado', 'Registrado'];

function admin_() {
  var a = '', b = '';
  try { a = Session.getActiveUser().getEmail(); b = Session.getEffectiveUser().getEmail(); } catch (e) {}
  return !!a && a === b;
}
function ambito_(tipo) {
  tipo = String(tipo || '');
  if (/Municipio/i.test(tipo)) return 'Municipal';
  if (/Provincia/i.test(tipo)) return 'Provincial';
  return '';
}
function fecha_(v, f) { return v instanceof Date ? Utilities.formatDate(v, 'GMT-3', f || 'yyyy-MM-dd HH:mm') : String(v == null ? '' : v); }
function filaOk_(h, fila, id) { return fila >= 2 && fila <= h.getLastRow() && String(h.getRange(fila, COL.id).getValue()) === String(id); }

function panel_() {
  if (!admin_()) return HtmlService.createHtmlOutput('<p style="font-family:sans-serif;padding:20px">Acceso restringido. Este panel solo se abre con la cuenta de Google del Tablero Ciudadano, desde la implementación privada del panel.</p>').setTitle('Vecino 24');
  return HtmlService.createHtmlOutput(PANEL_HTML_()).setTitle('Vecino 24, panel de administración')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function panelDatos() {
  if (!admin_()) throw new Error('acceso restringido');
  var h = hoja_(); cabeceraReclamos_(h); try { pubs_(); } catch (e0) {}
  var v = h.getDataRange().getValues(), out = [];
  for (var r = 1; r < v.length; r++) {
    var f = v[r]; if (!f[1]) continue;
    var fotos = String(f[10] || '').split('\n').filter(String).map(function (u) {
      var m = /\/d\/([\w-]{20,})/.exec(u) || /[?&]id=([\w-]{20,})/.exec(u);
      return {url: u.replace(/^Video:\s*/, ''), id: m ? m[1] : '', video: /^Video:/.test(u)};
    });
    out.push({fila: r + 1, recibido: fecha_(f[0]), id: String(f[1]), fecha: fecha_(f[2], 'yyyy-MM-dd'), nombre: String(f[3] || ''), lugar: String(f[4] || ''),
              tipo: String(f[5] || ''), desc: String(f[6] || ''), contacto: String(f[7] || ''), pagina: String(f[8] || ''), fotos: fotos,
              verif: String(f[11] || ''), ubic: String(f[13] || ''), responder: String(f[14] || ''), estado: String(f[15] || 'Recibido'),
              nota: String(f[18] || ''), propuesta: String(f[20] || ''), enviada: String(f[21] || ''),
              entrada: String(f[22] || (/no hace falta/i.test(String(f[14] || '')) || !f[14] ? 'Registro' : 'Registro con consulta')),
              fuente: String(f[23] || (f[8] ? 'Formulario del tablero' : '')), ambito: String(f[24] || ambito_(f[5])), carga: String(f[25] || 'Vecino'), opinion: String(f[26] || ''),
              prueba: /PRUEBA/i.test(String(f[4])) || /Prueba técnica/i.test(String(f[5]))});
  }
  var ac = {}; try { ac = contarAcuses_(); } catch (e) {}
  return {yo: Session.getActiveUser().getEmail(), max: MAX_CONSULTAS, filas: out.reverse(), acuses: ac};
}

function panelGuardar(fila, id, campos) {
  if (!admin_()) throw new Error('acceso restringido');
  var h = hoja_(); if (!filaOk_(h, fila, id)) throw new Error('la fila cambió, recargá el panel');
  var permitidos = {estado: 1, propuesta: 1, entrada: 1, ambito: 1, nota: 1, enviada: 1, fuente: 1};
  Object.keys(campos || {}).forEach(function (k) { if (permitidos[k]) h.getRange(fila, COL[k]).setValue(String(campos[k]).slice(0, 5000)); });
  return {ok: true};
}

function pie_(id, max, usadas) {
  var caso = String(id).replace(/-c\d+$/, ''), quedan = Math.max(0, max - usadas);
  return '\n\nPuede ver su caso en: https://tablerocorrientes.github.io/reclamo/?n=' + caso +
    (quedan > 0 ? '\nSi tiene novedades o una nueva duda sobre este mismo caso, puede hacer una nueva consulta desde esa página (le ' + (quedan === 1 ? 'queda 1 consulta' : 'quedan ' + quedan + ' consultas') + ' de ' + max + ').'
                : '\nCon esta respuesta el caso queda cerrado. Si se presenta otro problema, puede registrar un caso nuevo en el tablero.') +
    '\n\nVecino 24 es un servicio de consulta y asesoramiento: el reclamo formal lo presenta usted ante el organismo, que es quien debe responderlo.\n\nVecino 24, Tablero Ciudadano de Corrientes\nhttps://tablerocorrientes.github.io';
}

function panelEnviar(fila, id, texto, medio) {
  if (!admin_()) throw new Error('acceso restringido');
  var h = hoja_(); if (!filaOk_(h, fila, id)) throw new Error('la fila cambió, recargá el panel');
  texto = String(texto || '').trim(); if (!texto) throw new Error('la respuesta está vacía');
  var f = h.getRange(fila, 1, 1, COL.carga).getValues()[0], caso = String(id).replace(/-c\d+$/, '');
  var usadas = h.getRange(2, COL.id, Math.max(1, h.getLastRow() - 1), 1).getValues().filter(function (x) { var b = String(x[0]); return b === caso || b.indexOf(caso + '-c') === 0; }).length;
  var ahora = Utilities.formatDate(new Date(), 'GMT-3', 'dd/MM/yyyy HH:mm');
  if (medio === 'Correo') {
    var cv = String(f[COL.contacto - 1] || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cv)) throw new Error('el contacto no es un correo');
    MailApp.sendEmail(cv, 'Vecino 24: respuesta a su consulta N° ' + id, texto + pie_(id, MAX_CONSULTAS, usadas), {name: 'Vecino 24, Tablero Ciudadano de Corrientes'});
  }
  h.getRange(fila, COL.propuesta).setValue(texto);
  h.getRange(fila, COL.enviada).setValue((medio || 'Otro medio') + ', ' + ahora);
  h.getRange(fila, COL.estado).setValue('Asesorado');
  return {ok: true, enviada: (medio || 'Otro medio') + ', ' + ahora};
}

function panelPie(id) {
  if (!admin_()) throw new Error('acceso restringido');
  var h = hoja_(), caso = String(id).replace(/-c\d+$/, '');
  var usadas = h.getRange(2, COL.id, Math.max(1, h.getLastRow() - 1), 1).getValues().filter(function (x) { var b = String(x[0]); return b === caso || b.indexOf(caso + '-c') === 0; }).length;
  return pie_(id, MAX_CONSULTAS, usadas);
}

function panelNuevo(d) {
  if (!admin_()) throw new Error('acceso restringido');
  var lugar = txt_(d.lugar, 120), tipo = txt_(d.tipo, 120), desc = txt_(d.descripcion, 3000);
  if (!lugar || !tipo || !desc) throw new Error('faltan el lugar, el tema o la descripción');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var h = hoja_(); cabeceraReclamos_(h);
  var id = Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 1000), enlaces = [], carpeta = carpeta_();
  (d.fotos || []).slice(0, 10).forEach(function (x, i) {
    if (!x || !x.datos) return;
    var bytes = Utilities.base64Decode(String(x.datos)); if (bytes.length > MAX_BYTES_FOTO) return;
    enlaces.push(carpeta.createFile(Utilities.newBlob(bytes, 'image/jpeg', id + '-foto' + (i + 1) + '.jpg')).getUrl());
  });
  var entrada = d.entrada === 'Registro con consulta' ? 'Registro con consulta' : 'Registro';
  h.appendRow([new Date(), id, txt_(d.fecha, 40), txt_(d.nombre, 60) || 'Carga del administrador', lugar, tipo, desc,
               txt_(d.contacto, 80), 'Panel de administración', enlaces.length, enlaces.join('\n'), 'registro propio', '', txt_(d.ubicacion, 80),
               entrada === 'Registro' ? 'no hace falta' : (txt_(d.responder, 20) || 'no hace falta'), entrada === 'Registro' ? 'Registrado' : 'Recibido', '', '', '', '',
               '', '', entrada, txt_(d.fuente, 120) || 'Sin indicar', txt_(d.ambito, 30) || ambito_(tipo), 'Administrador']);
  lock.releaseLock();
  return {ok: true, id: id};
}

function PANEL_HTML_() {
  var tipos = ['Calle anegada', 'Agua dentro de viviendas', 'Desagüe tapado o colapsado', 'Calle que se inunda siempre o corre como un tobogán', 'Evacuados o autoevacuados',
    'Corte de calle o ruta', 'Crecida del río', 'Otro, vinculado a lluvias o crecida', 'Bache o calle rota', 'Luminaria apagada', 'Basura o microbasural', 'Cloaca desbordada',
    'Obra abandonada o sin cartel', 'Obra pública que afecta mi casa o mi construcción', 'Problema con un servicio (luz, agua, transporte)',
    'Irregularidad del Municipio (obras, servicios o faltas de control)', 'Irregularidad de la Provincia (obras, organismos o servicios provinciales)',
    'Presupuesto, contrataciones o gasto público', 'Otro problema del barrio'];
  return '<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"><style>' +
  ':root{--bg:#eef3f4;--card:#fff;--ink:#13262d;--soft:#5b7179;--line:#d3dfe2;--w:#1f6f8b;--ok:#2f9e5b;--warn:#d98a00;--red:#c0392b}' +
  '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,Segoe UI,Roboto,sans-serif}' +
  'header{background:linear-gradient(135deg,#0c3f52,#1f6f8b);color:#fff;padding:14px 16px}header b{font-size:1.2rem}header small{display:block;opacity:.85}' +
  'main{max-width:1000px;margin:0 auto;padding:12px}.bar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px;align-items:center}' +
  'select,input,textarea{font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink)}textarea{width:100%;min-height:150px}' +
  '.btn{border:0;border-radius:999px;padding:8px 14px;font:inherit;font-weight:700;background:var(--w);color:#fff;cursor:pointer;text-decoration:none;display:inline-block}' +
  '.btn.g{background:#25d366;color:#06301a}.btn.o{background:#fff;color:var(--w);border:1px solid var(--w)}.btn:disabled{opacity:.5}' +
  '.k{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}.k div{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px 12px;min-width:120px;cursor:pointer}.k b{display:block;font-size:1.4rem}' +
  '.c{background:var(--card);border:1px solid var(--line);border-left:5px solid var(--line);border-radius:14px;padding:12px 14px;margin:0 0 12px}' +
  '.c.Recibido,.c.En{border-left-color:var(--warn)}.c.Asesorado{border-left-color:var(--ok)}.c.Registrado{border-left-color:#7a8c93}' +
  '.c h3{margin:0 0 2px;font-size:1.02rem}.m{color:var(--soft);font-size:.85rem}.p{display:inline-block;font-size:.72rem;font-weight:800;border:1px solid var(--line);border-radius:999px;padding:1px 8px;margin:0 4px 4px 0}' +
  '.d{white-space:pre-wrap;background:#f6f9fa;border-radius:10px;padding:8px 10px;margin:8px 0}.ph{display:flex;gap:6px;flex-wrap:wrap}.ph img{width:110px;height:82px;object-fit:cover;border-radius:8px;border:1px solid var(--line)}' +
  '.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}details{margin-top:6px}summary{cursor:pointer;font-weight:700;color:var(--w)}' +
  '.pie{font-size:.8rem;color:var(--soft);white-space:pre-wrap;border-top:1px dashed var(--line);margin-top:6px;padding-top:6px}#nuevo{display:none}#nuevo.on{display:block}' +
  '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}.grid label{display:block;font-size:.8rem;font-weight:700;color:var(--soft)}.grid label *{width:100%;margin-top:2px}' +
  '.op{margin:8px 0;padding:6px 10px;border-radius:10px;background:#fff8e6;border:1px solid #f0c060;font-size:.88rem}' +
  '#msg{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:#13262d;color:#fff;padding:8px 14px;border-radius:999px;display:none}' +
  '</style></head><body><header><b>Vecino 24, panel de administración</b><small id="yo">Cargando…</small></header><main>' +
  '<div class="k" id="kp"></div>' +
  '<div class="bar"><select id="fe"><option value="pend">Esperan respuesta</option><option value="">Todos los estados</option><option value="op">Con opinión del vecino</option>' + ESTADOS_PANEL.map(function (e) { return '<option>' + e + '</option>'; }).join('') + '</select>' +
  '<select id="fn"><option value="">Todas las entradas</option><option>Registro con consulta</option><option>Registro</option></select>' +
  '<select id="fa"><option value="">Todos los ámbitos</option><option>Municipal</option><option>Provincial</option><option>Nacional</option><option value="-">Sin ámbito</option></select>' +
  '<select id="fc"><option value="">Vecinos y propios</option><option>Vecino</option><option>Administrador</option></select>' +
  '<input id="fq" placeholder="Buscar texto, barrio o número" style="flex:1 1 200px"><label class="m"><input type="checkbox" id="fp"> Ver pruebas</label>' +
  '<button class="btn" id="bn">➕ Cargar un registro propio</button> <button class="btn" id="bpub" style="background:#1877f2">📰 Cargar una publicación</button> <button class="btn o" id="br">↻ Recargar</button></div>' +
  '<section class="c" id="npub" style="display:none;border-left-color:#1877f2"><h3>📰 Cargar una publicación</h3><p class="m">Tus publicaciones de Facebook e Instagram, para que queden en el apartado "Publicaciones del autor" del tablero. También podés cargarlas en la pestaña "Publicaciones" de la planilla.</p><div class="grid">' +
  '<label>Fecha<input id="pf" type="date"></label><label>Red<select id="pr"><option>Facebook</option><option>Instagram</option><option>Facebook e Instagram</option></select></label>' +
  '<label>Tema<input id="pt" placeholder="Ej.: Desagües, LUSA, Presupuesto"></label><label>Enlace a la publicación<input id="pe" placeholder="https://www.facebook.com/…"></label></div>' +
  '<label class="m" style="display:block;margin-top:8px">Título (opcional)<input id="pti" style="width:100%"></label>' +
  '<label class="m" style="display:block;margin-top:8px">Texto de la publicación<textarea id="ptx" style="min-height:200px"></textarea></label>' +
  '<input type="file" id="pfo" accept="image/*" multiple> <span class="m">Hasta 6 fotos (se muestran en el tablero).</span>' +
  '<label class="m" style="display:block;margin-top:6px">O enlaces a fotos (uno por línea, públicos)<textarea id="pfl" style="min-height:50px"></textarea></label>' +
  '<label class="m"><input type="checkbox" id="pmo" checked> Mostrar en el tablero</label>' +
  '<div class="row"><button class="btn" id="pgu" style="background:#1877f2">Guardar publicación</button><button class="btn o" id="pca">Cancelar</button></div><div id="plis" class="m" style="margin-top:10px"></div></section>' +
  '<section class="c" id="nuevo"><h3>Cargar un registro propio</h3><p class="m">Para lo que te llega por Facebook, Messenger, comentarios o en persona. Queda en la bitácora privada, nunca se publica en el tablero.</p><div class="grid">' +
  '<label>Tipo de entrada<select id="ne"><option>Registro</option><option>Registro con consulta</option></select></label>' +
  '<label>Fuente<select id="nf"><option>Facebook, mensaje directo</option><option>Facebook, comentario</option><option>Instagram, mensaje directo</option><option>WhatsApp</option><option>En persona</option><option>Observación propia</option><option>Otra</option></select></label>' +
  '<label>Ámbito<select id="na"><option>Municipal</option><option>Provincial</option><option>Nacional</option><option value="">Sin definir</option></select></label>' +
  '<label>Tema<select id="nt">' + tipos.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></label>' +
  '<label>Lugar (barrio o localidad)<input id="nl" placeholder="Ej.: Barrio Jardín, Corrientes Capital"></label>' +
  '<label>Fecha del hecho<input id="nd" type="date"></label>' +
  '<label>Nombre o alias de quien lo informa<input id="nm" placeholder="Ej.: Marcelo Cerdán, o el alias del vecino"></label>' +
  '<label>Contacto (opcional, privado)<input id="nc"></label>' +
  '<label>Cómo responder (solo con consulta)<select id="nr"><option>no hace falta</option><option>WhatsApp</option><option>Correo</option><option>Llamada</option></select></label>' +
  '</div><label class="m" style="display:block;margin-top:8px">Descripción y evidencia (copiá el mensaje, enlaces, datos)<textarea id="nx"></textarea></label>' +
  '<input type="file" id="ni" accept="image/*" multiple> <span class="m">Hasta 10 fotos o capturas.</span><div class="row"><button class="btn" id="ng">Guardar registro</button><button class="btn o" id="nk">Cancelar</button></div></section>' +
  '<details id="envs" class="c" style="border-left-color:#1f6f8b"><summary><b>📡 Avisos enviados y recibidos</b> <span class="m" id="envr"></span></summary><div id="envl" class="m">Cargando…</div></details>' +
  '<div id="lst"><p class="m">Cargando…</p></div></main><div id="msg"></div><script>' +
  'var D=null,MAX=3;function $(i){return document.getElementById(i);}' +
  'function esc(t){return String(t==null?"":t).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c];});}' +
  'function aviso(t){var m=$("msg");m.textContent=t;m.style.display="block";clearTimeout(aviso.t);aviso.t=setTimeout(function(){m.style.display="none";},3500);}' +
  'function err(e){aviso("Error: "+(e&&e.message||e));}' +
  'function cargar(){google.script.run.withSuccessHandler(function(d){D=d;MAX=d.max||3;$("yo").textContent="Sesión: "+d.yo+". "+d.filas.length+" entradas en la bitácora.";pintar();envios();}).withFailureHandler(err).panelDatos();}' +
  'function envios(){fetch("https://tablerocorrientes.github.io/data/notif_estado.json?v="+Date.now()).then(function(r){return r.json();}).then(function(e){var E=e.envios||{},A=D.acuses||{},K=Object.keys(E).sort().reverse().slice(0,15),NOM={a:"Alertas",d:"Resumen diario",p:"Prueba"};' +
  'if(!K.length){$("envl").textContent="Todavía no hay envíos registrados.";return;}var u=E[K[0]],ru=A[K[0]]||0;$("envr").textContent="Último: "+u.hora.slice(11,16)+" h, "+ru+" de "+u.dispositivos+" confirmados";' +
  '$("envl").innerHTML="<table style=\\"width:100%;border-collapse:collapse;margin-top:8px\\"><tr><th align=left>Fecha</th><th align=left>Aviso</th><th>Enviados</th><th>Recibidos</th></tr>"+K.map(function(k){var v=E[k],r=A[k]||0,p=v.dispositivos?Math.round(100*r/v.dispositivos):0;return "<tr><td>"+v.hora.slice(8,10)+"/"+v.hora.slice(5,7)+" "+v.hora.slice(11,16)+"</td><td>"+(NOM[k.split("|")[1]]||"")+"</td><td align=center>"+v.dispositivos+"</td><td align=center style=\\"color:"+(p>=50?"#2f9e5b":p>0?"#d98a00":"#c0392b")+";font-weight:800\\">"+r+" ("+p+" %)</td></tr>";}).join("")+"</table><p class=m>Recibidos: celulares que confirmaron que el aviso les llegó. Los que no abren el tablero hace días pueden tardar en confirmar.</p>";}).catch(function(){$("envl").textContent="No se pudo leer el registro de envíos.";});}' +
  'function pend(x){return x.entrada==="Registro con consulta"&&!/asesorad|registrad/i.test(x.estado)&&!/no hace falta/i.test(x.responder);}' +
  'function wa(c,t){var d=String(c||"").replace(/\\D/g,"");if(d.length<10||String(c).indexOf("@")>=0)return "";if(d.indexOf("549")!==0){d=d.replace(/^0/,"").replace(/^54/,"");if(d.length===10)d="549"+d;}return "https://wa.me/"+d+"?text="+encodeURIComponent(t);}' +
  'function kpis(){var F=D.filas.filter(function(x){return !x.prueba;}),c=function(f){return F.filter(f).length;};' +
  '$("kp").innerHTML=[["pend","Esperan respuesta",c(pend)],["Asesorado","Asesorados",c(function(x){return /asesorad/i.test(x.estado);})],["Registrado","Solo registro",c(function(x){return x.entrada==="Registro";})],["op","Opiniones ("+c(function(x){return /^Sí/.test(x.opinion);})+" 👍)",c(function(x){return !!x.opinion;})],["","Total",F.length]].map(function(k){return "<div data-f=\\""+k[0]+"\\"><b>"+k[2]+"</b>"+k[1]+"</div>";}).join("");' +
  '[].forEach.call($("kp").children,function(d){d.onclick=function(){$("fe").value=d.dataset.f;pintar();};});}' +
  'function pintar(){kpis();var fe=$("fe").value,fn=$("fn").value,fa=$("fa").value,fc=$("fc").value,q=$("fq").value.toLowerCase(),fp=$("fp").checked;' +
  'var L=D.filas.filter(function(x){if(x.prueba&&!fp)return false;if(fe==="pend"&&!pend(x))return false;if(fe==="op"&&!x.opinion)return false;if(fe&&fe!=="pend"&&fe!=="op"&&x.estado.toLowerCase()!==fe.toLowerCase())return false;if(fn&&x.entrada!==fn)return false;if(fa&&(fa==="-"?x.ambito:x.ambito!==fa))return false;if(fc&&x.carga!==fc)return false;' +
  'if(q&&(x.id+" "+x.lugar+" "+x.tipo+" "+x.desc+" "+x.nombre+" "+x.fuente).toLowerCase().indexOf(q)<0)return false;return true;});' +
  '$("lst").innerHTML=L.length?L.map(tarjeta).join(""):"<p class=m>No hay entradas con ese filtro.</p>";' +
  'L.forEach(function(x){var g=function(s){return document.querySelector("[data-r=\\""+x.fila+"\\"] ."+s);};var t=g("tx");' +
  'g("es").onchange=function(){guardar(x,{estado:this.value});};g("en").onchange=function(){guardar(x,{entrada:this.value});};g("am").onchange=function(){guardar(x,{ambito:this.value});};' +
  'if(t){g("gu").onclick=function(){guardar(x,{propuesta:t.value});};' +
  'var bc=g("bc");if(bc)bc.onclick=function(){if(!confirm("¿Enviar la respuesta por correo a "+x.contacto+"?"))return;bc.disabled=true;google.script.run.withSuccessHandler(function(r){aviso("Respuesta enviada por correo");x.estado="Asesorado";x.enviada=r.enviada;x.propuesta=t.value;pintar();}).withFailureHandler(function(e){bc.disabled=false;err(e);}).panelEnviar(x.fila,x.id,t.value,"Correo");};' +
  'var bw=g("bw");if(bw)bw.onclick=function(){var v=window.open("about:blank","_blank");google.script.run.withSuccessHandler(function(pie){var u=wa(x.contacto,t.value+pie);if(v)v.location.href=u;else window.open(u,"_blank");}).withFailureHandler(function(e){if(v)v.close();err(e);}).panelPie(x.id);};' +
  '[].forEach.call(document.querySelectorAll("[data-r=\\""+x.fila+"\\"] .mk"),function(b){b.onclick=function(){google.script.run.withSuccessHandler(function(r){aviso("Marcado como asesorado");x.estado="Asesorado";x.enviada=r.enviada;x.propuesta=t.value;pintar();}).withFailureHandler(err).panelEnviar(x.fila,x.id,t.value,b.dataset.m);};});' +
  'var vp=g("vp");if(vp)vp.ontoggle=function(){if(vp.open&&!vp.dataset.ok)google.script.run.withSuccessHandler(function(p){vp.querySelector(".pie").textContent=p;vp.dataset.ok=1;}).panelPie(x.id);};}});}' +
  'function tarjeta(x){var con=x.entrada==="Registro con consulta",mail=/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(x.contacto.trim()),w=wa(x.contacto,"x");' +
  'return "<article class=\\"c "+esc(x.estado.split(" ")[0])+"\\" data-r=\\""+x.fila+"\\"><h3>"+esc(x.tipo)+", "+esc(x.lugar.split(";")[0])+"</h3>"+' +
  '"<div class=m>N° "+esc(x.id)+" · recibido "+esc(x.recibido)+(x.fecha?" · hecho "+esc(x.fecha):"")+" · "+esc(x.nombre||"Anónimo")+(x.contacto?" · "+esc(x.contacto):"")+"</div>"+' +
  '"<div style=\\"margin-top:4px\\"><span class=p>"+esc(x.carga)+"</span><span class=p>"+esc(x.fuente||"Formulario")+"</span>"+(x.verif?"<span class=p>Verificación: "+esc(x.verif)+"</span>":"")+(con?"<span class=p>Responder por: "+esc(x.responder)+"</span>":"")+(x.enviada?"<span class=p>Enviada: "+esc(x.enviada)+"</span>":"")+"</div>"+(x.opinion?"<div class=op>"+(/^Sí/.test(x.opinion)?"👍":/^No/.test(x.opinion)?"👎":"😐")+" <b>Opinión del vecino:</b> "+esc(x.opinion)+"</div>":"")+' +
  '"<div class=d>"+esc(x.desc)+"</div>"+(x.fotos.length?"<div class=ph>"+x.fotos.map(function(f){return "<a href=\\""+esc(f.url)+"\\" target=_blank>"+(f.id&&!f.video?"<img src=\\"https://drive.google.com/thumbnail?id="+f.id+"&sz=w400\\" alt=foto>":"🎬 Video")+"</a>";}).join("")+"</div>":"")+(x.ubic?"<div class=m>📍 "+esc(x.ubic)+"</div>":"")+' +
  '"<div class=row><label class=m>Estado <select class=es>"+["Recibido","En análisis","Asesorado","Registrado"].map(function(e){return "<option"+(e.toLowerCase()===x.estado.toLowerCase()?" selected":"")+">"+e+"</option>";}).join("")+"</select></label>"+' +
  '"<label class=m>Entrada <select class=en>"+["Registro con consulta","Registro"].map(function(e){return "<option"+(e===x.entrada?" selected":"")+">"+e+"</option>";}).join("")+"</select></label>"+' +
  '"<label class=m>Ámbito <select class=am>"+["","Municipal","Provincial","Nacional"].map(function(e){return "<option value=\\""+e+"\\""+(e===x.ambito?" selected":"")+">"+(e||"Sin definir")+"</option>";}).join("")+"</select></label></div>"+' +
  '(con?"<details "+(pend(x)?"open":"")+"><summary>✉️ Respuesta"+(x.propuesta?"":" (todavía sin propuesta)")+"</summary><textarea class=tx placeholder=\\"Escribí o corregí la respuesta. La propuesta de la tarea aparece aquí cuando está lista.\\">"+esc(x.propuesta)+"</textarea>"+' +
  '"<details class=vp><summary class=m>Ver el pie que se agrega al enviar</summary><div class=pie>Cargando…</div></details>"+' +
  '"<div class=row><button class=\\"btn o gu\\">Guardar sin enviar</button>"+(mail?"<button class=\\"btn bc\\">📧 Enviar por correo</button>":"")+(w?"<button class=\\"btn g bw\\">💬 Abrir en WhatsApp</button><button class=\\"btn o mk\\" data-m=WhatsApp>Ya lo envié por WhatsApp</button>":"")+' +
  '"<button class=\\"btn o mk\\" data-m=Llamada>Lo asesoré por llamada</button><button class=\\"btn o mk\\" data-m=\\"Otro medio\\">Lo asesoré por otro medio</button></div></details>":"")+"</article>";}' +
  'function guardar(x,c){google.script.run.withSuccessHandler(function(){Object.keys(c).forEach(function(k){x[k]=c[k];});aviso("Guardado");pintar();}).withFailureHandler(err).panelGuardar(x.fila,x.id,c);}' +
  'function reducir(f){return new Promise(function(ok){var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){var k=Math.min(1,1600/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext("2d").drawImage(im,0,0,c.width,c.height);ok(c.toDataURL("image/jpeg",.8).split(",")[1]);};im.onerror=function(){ok(null);};im.src=r.result;};r.onerror=function(){ok(null);};r.readAsDataURL(f);});}' +
  '$("bn").onclick=function(){$("nuevo").classList.add("on");$("nd").value=new Date().toISOString().slice(0,10);$("nuevo").scrollIntoView();};$("nk").onclick=function(){$("nuevo").classList.remove("on");};$("br").onclick=cargar;' +
  '$("ng").onclick=function(){var b=this;b.disabled=true;aviso("Guardando…");Promise.all([].slice.call($("ni").files||[],0,10).map(reducir)).then(function(F){' +
  'google.script.run.withSuccessHandler(function(r){b.disabled=false;aviso("Registro guardado: N° "+r.id);["nl","nx","nc","nm"].forEach(function(i){$(i).value="";});$("ni").value="";$("nuevo").classList.remove("on");cargar();}).withFailureHandler(function(e){b.disabled=false;err(e);})' +
  '.panelNuevo({entrada:$("ne").value,fuente:$("nf").value,ambito:$("na").value,tipo:$("nt").value,lugar:$("nl").value,fecha:$("nd").value,nombre:$("nm").value,contacto:$("nc").value,responder:$("nr").value,descripcion:$("nx").value,fotos:F.filter(Boolean).map(function(d){return {datos:d};})});});};' +
  '$("bpub").onclick=function(){$("npub").style.display="block";$("pf").value=new Date().toISOString().slice(0,10);$("npub").scrollIntoView();listaPubs();};$("pca").onclick=function(){$("npub").style.display="none";};' +
  'function listaPubs(){google.script.run.withSuccessHandler(function(L){$("plis").innerHTML="<b>Últimas publicaciones cargadas ("+L.length+")</b>"+L.map(function(p){return "<div style=\\"border-top:1px solid #d3dfe2;padding:6px 0\\">"+esc(p.fecha)+" · "+esc(p.red)+" · <b>"+esc(p.titulo||p.texto.slice(0,70))+"</b> <label><input type=checkbox data-f=\\""+p.fila+"\\""+(p.mostrar?" checked":"")+"> en el tablero</label></div>";}).join("");' +
  '[].forEach.call($("plis").querySelectorAll("input[data-f]"),function(c){c.onchange=function(){google.script.run.withSuccessHandler(function(){aviso("Guardado");}).withFailureHandler(err).panelPubMostrar(Number(c.dataset.f),c.checked);};});}).withFailureHandler(err).panelPubs();}' +
  '$("pgu").onclick=function(){var b=this;b.disabled=true;aviso("Guardando…");Promise.all([].slice.call($("pfo").files||[],0,6).map(reducir)).then(function(F){google.script.run.withSuccessHandler(function(){b.disabled=false;aviso("Publicación guardada. Aparece en el tablero en unos minutos.");["pti","ptx","pe","pt","pfl"].forEach(function(i){$(i).value="";});$("pfo").value="";listaPubs();}).withFailureHandler(function(e){b.disabled=false;err(e);})' +
  '.panelPublicacion({fecha:$("pf").value,red:$("pr").value,tema:$("pt").value,enlace:$("pe").value,titulo:$("pti").value,texto:$("ptx").value,fotosEnlaces:$("pfl").value,mostrar:$("pmo").checked,fotos:F.filter(Boolean).map(function(d){return {datos:d};})});});};' +
  '["fe","fn","fa","fc","fp"].forEach(function(i){$(i).onchange=pintar;});$("fq").oninput=pintar;cargar();' +
  '</script></body></html>';
}

// =====================================================================================================
// PUBLICACIONES DEL AUTOR: bitácora de sus publicaciones en Facebook e Instagram, que el tablero muestra.
// Se cargan desde el panel o directamente en la pestaña "Publicaciones" de la planilla.
// =====================================================================================================
var CAB_PUBS = ['Fecha', 'Red', 'Título', 'Texto', 'Enlace a la publicación', 'Fotos (enlaces, uno por línea)', 'Tema', 'Mostrar en el tablero', 'Cargada'];
function pubs_() {
  var ss = hoja_().getParent(), h = ss.getSheetByName('Publicaciones');
  if (!h) { h = ss.insertSheet('Publicaciones'); h.appendRow(CAB_PUBS); h.setFrozenRows(1); h.setColumnWidth(4, 420); }
  return h;
}
function fotoPublica_(u) {
  u = String(u || '').trim(); if (!u) return '';
  var m = /\/d\/([\w-]{20,})/.exec(u) || /[?&]id=([\w-]{20,})/.exec(u);
  return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1000' : (/^https:\/\//.test(u) ? u : '');
}
function listarPubs_(todas) {
  var v = pubs_().getDataRange().getValues(), out = [];
  for (var i = 1; i < v.length; i++) {
    var f = v[i]; if (!f[3] && !f[2]) continue;
    if (!todas && /^no$/i.test(String(f[7] || '').trim())) continue;
    out.push({fila: i + 1, fecha: fecha_(f[0], 'yyyy-MM-dd'), red: String(f[1] || ''), titulo: String(f[2] || ''), texto: String(f[3] || ''),
              enlace: String(f[4] || ''), fotos: String(f[5] || '').split(/\n|,\s*(?=https)/).map(fotoPublica_).filter(String).slice(0, 6),
              tema: String(f[6] || ''), mostrar: !/^no$/i.test(String(f[7] || '').trim())});
  }
  out.sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.fila - a.fila; });
  return out;
}
function panelPublicacion(d) {
  if (!admin_()) throw new Error('acceso restringido');
  var texto = String(d.texto || '').slice(0, 8000), titulo = txt_(d.titulo, 160);
  if (!texto && !titulo) throw new Error('falta el texto');
  var carpeta, it = DriveApp.getFoldersByName('Publicaciones del autor, tablero');
  carpeta = it.hasNext() ? it.next() : DriveApp.createFolder('Publicaciones del autor, tablero');
  var fotos = [];
  (d.fotos || []).slice(0, 6).forEach(function (x, i) {
    if (!x || !x.datos) return;
    var bytes = Utilities.base64Decode(String(x.datos)); if (bytes.length > MAX_BYTES_FOTO) return;
    var f = carpeta.createFile(Utilities.newBlob(bytes, 'image/jpeg', 'publicacion-' + Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMdd-HHmmss') + '-' + (i + 1) + '.jpg'));
    f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);   // la foto se muestra en el tablero público
    fotos.push(f.getUrl());
  });
  String(d.fotosEnlaces || '').split(/\n/).map(function (u) { return u.trim(); }).filter(String).forEach(function (u) { fotos.push(u); });
  pubs_().appendRow([txt_(d.fecha, 20) || Utilities.formatDate(new Date(), 'GMT-3', 'yyyy-MM-dd'), txt_(d.red, 30) || 'Facebook', titulo, texto,
                     txt_(d.enlace, 400), fotos.join('\n'), txt_(d.tema, 80), d.mostrar === false ? 'No' : 'Sí', new Date()]);
  return {ok: true};
}
function panelPubs() {
  if (!admin_()) throw new Error('acceso restringido');
  return listarPubs_(true).slice(0, 30);
}
function panelPubMostrar(fila, valor) {
  if (!admin_()) throw new Error('acceso restringido');
  pubs_().getRange(fila, 8).setValue(valor ? 'Sí' : 'No');
  return {ok: true};
}

// =====================================================================================================
// PUBLICACIONES POR CORREO: un correo a la cuenta del tablero con el asunto "Publicación" se carga solo
// en la pestaña "Publicaciones". Solo se aceptan correos de los remitentes autorizados (el autor).
// Para activarlo: en el editor, ejecutar una vez la función activarPublicacionesPorCorreo y autorizar.
// =====================================================================================================
var REMITENTES_PUB = [];   // correos del autor autorizados además de la cuenta del tablero (se completan en la copia privada)
function activarPublicacionesPorCorreo() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'revisarCorreoPublicaciones') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarCorreoPublicaciones').timeBased().everyMinutes(10).create();
  pubs_();
  revisarCorreoPublicaciones();
  return 'Listo: el tablero revisa el correo cada 10 minutos.';
}
function revisarCorreoPublicaciones() {
  var permitidos = [Session.getEffectiveUser().getEmail()].concat(REMITENTES_PUB).map(function (x) { return String(x).toLowerCase(); });
  var etiqueta = GmailApp.getUserLabelByName('Tablero, publicación cargada') || GmailApp.createLabel('Tablero, publicación cargada');
  // dirección exclusiva para publicar (cualquier asunto) o asunto "Publicación" a la dirección común
  var hilos = GmailApp.search('{to:tablerocorrientes+publicar@gmail.com subject:(Publicación OR Publicacion)} -label:"Tablero, publicación cargada" newer_than:14d', 0, 20);
  var props = PropertiesService.getScriptProperties(), vistos = JSON.parse(props.getProperty('PUB_VISTOS') || '[]');
  hilos.forEach(function (h) {
    h.getMessages().forEach(function (m) {
      if (vistos.indexOf(m.getId()) >= 0) return;
      vistos.push(m.getId());
      var de = (String(m.getFrom()).match(/[\w.+-]+@[\w.-]+/) || [''])[0].toLowerCase();
      var exclusiva = /tablerocorrientes\+publicar@/i.test(m.getTo() + ' ' + m.getCc());
      if (permitidos.indexOf(de) < 0 || (!exclusiva && !/^\s*(fwd?:\s*|rv:\s*)?publicaci[oó]n/i.test(m.getSubject()))) return;
      if (/\bchat\b/i.test(m.getSubject())) return;   // "Publicación (chat)": la procesa la tarea que lee el chat completo
      var cuerpo = String(m.getPlainBody() || '').replace(/\r/g, '').replace(/\n-- \n[\s\S]*$/, '').trim();
      cuerpo = cuerpo.replace(/\*([^*\n]+)\*/g, '$1');
      // enlace seguido de la firma al final ("Link" / "Enlace" + URL): se separa y se descarta lo que sigue
      var fin = cuerpo.match(/\n\s*(link|enlace)s?\s*:?\s*\n+\s*(https?:\/\/\S+)[\s\S]*$/i);
      if (fin) cuerpo = cuerpo.slice(0, fin.index).trim() + '\n\n' + fin[2];
      var tema = '', red = '', titulo = '', fecha = '';
      cuerpo = cuerpo.replace(/^\s*Tema:\s*(.+)$/im, function (_, t) { tema = t.trim(); return ''; })
                     .replace(/^\s*Red:\s*(.+)$/im, function (_, t) { red = t.trim(); return ''; })
                     .replace(/^\s*T[ií]tulo:\s*(.+)$/im, function (_, t) { titulo = t.trim(); return ''; })
                     .replace(/^\s*Fecha:\s*(.+)$/im, function (_, t) { fecha = t.trim(); return ''; }).trim();
      // bloque inicial (y final) con enlaces y fecha: se separa del texto; los enlaces dentro del texto quedan como parte de él
      var lineas = cuerpo.split('\n'), cab = [], RX = /https?:\/\/(?:www\.|m\.|web\.|l\.)?(?:facebook\.com|fb\.watch|fb\.me|instagram\.com|instagr\.am)\/\S+/ig;
      function esDato(x) { x = x.trim(); return !x || /^(enlace|link|facebook|instagram|fb|ig|fecha|publicaci[oó]n)?\s*[:\-]?\s*(https?:\/\/\S+)?\s*$/i.test(x) || /^(fecha\s*:?\s*)?\d{1,2}\/\d{1,2}\/\d{2,4}$/i.test(x); }
      while (lineas.length && esDato(lineas[0])) cab.push(lineas.shift());
      var pie = [];
      while (lineas.length && esDato(lineas[lineas.length - 1]) && /https?:|\d\/\d/.test(lineas[lineas.length - 1])) pie.unshift(lineas.pop());
      var bloque = cab.concat(pie).join('\n');
      var enl = (bloque.match(RX) || cuerpo.match(RX) || []).filter(function (u, i, a) { return a.indexOf(u) === i; });
      var fb = enl.filter(function (u) { return !/instagr/i.test(u); })[0] || '', ig = enl.filter(function (u) { return /instagr/i.test(u); })[0] || '';
      var enlace = [fb, ig].filter(String).join('\n');
      if (!enlace) {   // sin enlace de Facebook o Instagram no se publica: se avisa al remitente
        m.reply('No se cargó en el tablero porque el correo no trae el enlace de la publicación en Facebook o Instagram' +
          (/chatgpt\.com|chat\.openai/i.test(cuerpo) ? ' (los enlaces de conversaciones de ChatGPT no se pueden abrir)' : '') +
          '.\n\nReenviala a tablerocorrientes+publicar@gmail.com con este formato:\n\nAsunto: Publicación: título\n\nFecha: dd/mm/aaaa\nFacebook: enlace de la publicación\nInstagram: enlace (si corresponde)\n\nY debajo, el texto completo. Las fotos van adjuntas.');
        return;
      }
      if (!fecha) { var fd0 = bloque.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (fd0) fecha = fd0[0]; }
      if (fecha && /\/\d{2}$/.test(fecha)) fecha = fecha.replace(/\/(\d{2})$/, '/20$1');
      cuerpo = lineas.join('\n').trim();
      if (!red) red = fb && ig ? 'Facebook e Instagram' : ig ? 'Instagram' : 'Facebook';
      if (!titulo) titulo = String(m.getSubject()).replace(/^\s*(fwd?:\s*|rv:\s*)?(publicaci[oó]n)?\s*[:,.-]?\s*/i, '').trim();
      titulo = titulo.replace(/^(en\s+)?(facebook|instagram)(\s+e\s+instagram)?\s*[:,.-]?\s*/i, '').trim();
      cuerpo = cuerpo.replace(/^\s*fecha\b[^\n]{0,30}\n/i, '').trim();
      if (!titulo) { var pl = cuerpo.split('\n').filter(function (x) { return x.trim() && !/^https?:/.test(x.trim()); }).slice(0, 3).filter(function (x) { return x.length <= 140 && x === x.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(x); })[0] || ''; if (pl) { titulo = pl.trim(); cuerpo = cuerpo.replace(pl, '').trim(); } }
      cuerpo = cuerpo.replace(RX, '').replace(/\n{3,}/g, '\n\n').trim();
      var f = fecha.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      fecha = f ? f[3] + '-' + ('0' + f[2]).slice(-2) + '-' + ('0' + f[1]).slice(-2) : Utilities.formatDate(m.getDate(), 'GMT-3', 'yyyy-MM-dd');
      var fotos = [];
      m.getAttachments().filter(function (a) { return /^image\//.test(a.getContentType()) && a.getSize() < 12e6; }).slice(0, 6).forEach(function (a, i) {
        var it = DriveApp.getFoldersByName('Publicaciones del autor, tablero');
        var carpeta = it.hasNext() ? it.next() : DriveApp.createFolder('Publicaciones del autor, tablero');
        var fi = carpeta.createFile(a.copyBlob().setName('publicacion-' + fecha + '-' + (i + 1) + '-' + a.getName()));
        fi.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        fotos.push(fi.getUrl());
      });
      var hp = pubs_(), ya = hp.getDataRange().getValues().some(function (r) { return String(r[4]).split('\n').indexOf(fb || ig) >= 0; });
      if (ya) return;   // esa publicación ya está cargada
      hp.appendRow([fecha, red, titulo, cuerpo.slice(0, 8000), enlace, fotos.join('\n'), tema, 'Sí', new Date()]);
    });
    h.addLabel(etiqueta);
  });
  props.setProperty('PUB_VISTOS', JSON.stringify(vistos.slice(-300)));
}

// publicación cargada por la tarea que procesa los chats completos (misma clave limitada que las respuestas propuestas)
function publicacionTarea_(d) {
  if (!CLAVE_PROPUESTAS || /^PEGAR_AQUI/.test(CLAVE_PROPUESTAS) || String(d.clave || '') !== CLAVE_PROPUESTAS) return json_({ok: false, error: 'clave'});
  var enlace = txt_(d.enlace, 400), texto = String(d.texto || '').slice(0, 8000);
  if (!/^https:\/\/(www\.|m\.|web\.)?(facebook\.com|fb\.watch|instagram\.com)\//i.test(enlace)) return json_({ok: false, error: 'falta el enlace de Facebook o Instagram'});
  if (!texto) return json_({ok: false, error: 'falta el texto'});
  var h = pubs_(), v = h.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][4]).trim() === enlace) return json_({ok: true, duplicada: true});
  h.appendRow([txt_(d.fecha, 20) || Utilities.formatDate(new Date(), 'GMT-3', 'yyyy-MM-dd'), txt_(d.red, 30) || (/instagram/i.test(enlace) ? 'Instagram' : 'Facebook'),
               txt_(d.titulo, 160), texto, enlace, String(d.fotos || '').slice(0, 2000), txt_(d.tema, 80), 'Sí', new Date()]);
  return json_({ok: true});
}
