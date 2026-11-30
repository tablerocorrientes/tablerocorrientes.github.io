/**
 * Recepción de reportes ciudadanos con fotos, para el Tablero Ciudadano de Corrientes.
 *
 * Se instala en Google Apps Script con la cuenta del autor y se publica como aplicación web.
 * El formulario del tablero envía cada reporte aquí (texto y hasta 4 fotos reducidas).
 * Este programa:
 *   1. guarda las fotos en una carpeta privada de Google Drive ("Tablero Ciudadano, fotos de reportes");
 *   2. agrega una fila a una planilla privada ("Tablero Ciudadano, reportes recibidos");
 *   3. avisa por correo al autor (a su propia cuenta; la dirección no se publica en el sitio).
 * Nada de esto es público: las fotos y la planilla quedan solo en el Drive del autor.
 *
 * Primera vez: elegir la función "probar" y pulsar Ejecutar para dar los permisos y crear la carpeta y la planilla.
 */

var AVISAR_POR_CORREO = true;   // false para no recibir un correo por cada reporte
var MAX_FOTOS = 4;
var MAX_BYTES_FOTO = 4 * 1024 * 1024;
var MAX_POR_HORA = 40;          // límite de reportes por hora, contra envíos abusivos

function doPost(e) {
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.web) return json_({ok: true});                       // campo trampa contra robots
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
    hoja.appendRow([new Date(), id, txt_(d.fecha, 40), txt_(d.nombre, 60) || 'Anónimo', lugar, tipo, desc,
                    txt_(d.contacto, 80), txt_(d.pagina, 60), enlaces.length, enlaces.join('\n'), 'en revisión']);
    lock.releaseLock();

    if (AVISAR_POR_CORREO) {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
        'Tablero Ciudadano: nuevo reporte, ' + tipo + ', ' + lugar,
        'Lugar: ' + lugar + '\nQué está pasando: ' + tipo + '\nDescripción: ' + desc +
        '\nNombre o alias: ' + (txt_(d.nombre, 60) || 'Anónimo') + '\nContacto: ' + (txt_(d.contacto, 80) || 'no informado') +
        '\nFecha informada: ' + txt_(d.fecha, 40) + '\nFotos: ' + enlaces.length + (enlaces.length ? '\n' + enlaces.join('\n') : '') +
        '\n\nPlanilla de reportes: ' + SpreadsheetApp.openById(prop_('HOJA')).getUrl());
    }
    return json_({ok: true, id: id});
  } catch (err) {
    return json_({ok: false, error: String(err).slice(0, 120)});
  }
}

function doGet() { return json_({ok: true, servicio: 'recepción de reportes del Tablero Ciudadano'}); }

function probar() {
  var c = carpeta_(), h = hoja_();
  Logger.log('Carpeta de fotos: ' + c.getUrl());
  Logger.log('Planilla de reportes: ' + h.getParent().getUrl());
  Logger.log('Correo de aviso: ' + Session.getEffectiveUser().getEmail());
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
               'Contacto', 'Página', 'Fotos', 'Enlaces de las fotos', 'Verificación']);
  h.setFrozenRows(1);
  PropertiesService.getScriptProperties().setProperty('HOJA', ss.getId());
  return h;
}

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function txt_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
