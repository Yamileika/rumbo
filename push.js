// Mensajes push de Rumbo (lado del servidor), sin librerías: solo node:crypto y node:https.
// Implementa el protocolo Web Push, igual que la librería web-push:
// - Claves VAPID (RFC 8292): identifican a este servidor ante el servicio push del navegador (en Edge, WNS de Windows).
// - Cifrado aes128gcm (RFC 8291 y RFC 8188): solo el navegador suscrito puede leer el mensaje.
// Las claves se crean solas la primera vez en push-claves.json (la privada no se comparte ni se sube a git)
// y las suscripciones de cada dispositivo se guardan en push-suscripciones.json.
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');

const ARCHIVO_CLAVES = path.join(__dirname, 'push-claves.json');
const ARCHIVO_SUSCRIPCIONES = path.join(__dirname, 'push-suscripciones.json');
// Contacto del servidor para el servicio push (requisito de VAPID). Puedes cambiarlo por un correo tuyo.
const CONTACTO = 'mailto:avisos@rumbo.example';

const base64url = buffer => Buffer.from(buffer).toString('base64url');
const desdeBase64url = texto => Buffer.from(texto, 'base64url');

// Paso 3: claves VAPID. La pública (65 bytes, punto sin comprimir de P-256) se da a la app para suscribirse.
function claves() {
  if (fs.existsSync(ARCHIVO_CLAVES)) return JSON.parse(fs.readFileSync(ARCHIVO_CLAVES, 'utf8'));
  const {privateKey} = crypto.generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const jwk = privateKey.export({format: 'jwk'});
  const nuevas = {
    publica: base64url(Buffer.concat([Buffer.from([4]), desdeBase64url(jwk.x), desdeBase64url(jwk.y)])),
    privada: jwk.d
  };
  fs.writeFileSync(ARCHIVO_CLAVES, JSON.stringify(nuevas, null, 1));
  console.log('Push: se crearon las claves VAPID en push-claves.json');
  return nuevas;
}

// Encabezado Authorization: un JWT firmado con la clave privada VAPID (ES256).
function encabezadoVapid(endpoint) {
  const {publica, privada} = claves();
  const punto = desdeBase64url(publica);
  const llave = crypto.createPrivateKey({format: 'jwk', key: {kty: 'EC', crv: 'P-256', x: base64url(punto.subarray(1, 33)), y: base64url(punto.subarray(33, 65)), d: privada}});
  const encabezado = base64url(JSON.stringify({typ: 'JWT', alg: 'ES256'}));
  const cuerpo = base64url(JSON.stringify({aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: CONTACTO}));
  const firma = crypto.sign('sha256', Buffer.from(encabezado + '.' + cuerpo), {key: llave, dsaEncoding: 'ieee-p1363'});
  return 'vapid t=' + encabezado + '.' + cuerpo + '.' + base64url(firma) + ', k=' + publica;
}

const hmac = (llave, datos) => crypto.createHmac('sha256', llave).update(datos).digest();

// Cifra el mensaje para una suscripción (keys.p256dh y keys.auth que dio el navegador).
function cifrar(suscripcion, texto) {
  const publicaNavegador = desdeBase64url(suscripcion.keys.p256dh);
  const secreto = desdeBase64url(suscripcion.keys.auth);
  const efimera = crypto.createECDH('prime256v1');
  const publicaServidor = efimera.generateKeys();
  const compartido = efimera.computeSecret(publicaNavegador);
  const sal = crypto.randomBytes(16);

  const ikm = hmac(hmac(secreto, compartido), Buffer.concat([Buffer.from('WebPush: info\0'), publicaNavegador, publicaServidor, Buffer.from([1])]));
  const prk = hmac(sal, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);

  const aes = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const cifrado = Buffer.concat([aes.update(Buffer.concat([Buffer.from(texto, 'utf8'), Buffer.from([2])])), aes.final(), aes.getAuthTag()]);
  const tamanoRegistro = Buffer.alloc(4);
  tamanoRegistro.writeUInt32BE(4096);
  return Buffer.concat([sal, tamanoRegistro, Buffer.from([publicaServidor.length]), publicaServidor, cifrado]);
}

// Envía un mensaje push a una suscripción. Resuelve con el código HTTP del servicio push.
function enviar(suscripcion, mensaje) {
  const cuerpo = cifrar(suscripcion, JSON.stringify(mensaje));
  const url = new URL(suscripcion.endpoint);
  return new Promise((resolver, rechazar) => {
    const solicitud = https.request(url, {
      method: 'POST',
      headers: {
        Authorization: encabezadoVapid(suscripcion.endpoint),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        'Content-Length': cuerpo.length,
        TTL: String(24 * 60 * 60), // Si el dispositivo está apagado, el servicio guarda el mensaje hasta 24 h.
        Urgency: 'normal'
      },
      timeout: 15000
    }, respuesta => {
      let texto = '';
      respuesta.on('data', parte => { texto += parte; });
      respuesta.on('end', () => resolver({estado: respuesta.statusCode, texto}));
    });
    solicitud.on('timeout', () => solicitud.destroy(new Error('Tiempo de espera agotado')));
    solicitud.on('error', rechazar);
    solicitud.end(cuerpo);
  });
}

function leerSuscripciones() {
  try { return JSON.parse(fs.readFileSync(ARCHIVO_SUSCRIPCIONES, 'utf8')); } catch { return []; }
}
function guardarSuscripciones(lista) {
  fs.writeFileSync(ARCHIVO_SUSCRIPCIONES, JSON.stringify(lista, null, 1));
}

// Envía el mensaje a todos los dispositivos suscritos y quita los que ya no existen (404/410).
async function enviarATodos(mensaje) {
  const lista = leerSuscripciones();
  const vencidas = new Set();
  let enviados = 0, fallidos = 0;
  await Promise.all(lista.map(async suscripcion => {
    try {
      const {estado, texto} = await enviar(suscripcion, mensaje);
      if (estado >= 200 && estado < 300) enviados++;
      else {
        fallidos++;
        if (estado === 404 || estado === 410) vencidas.add(suscripcion.endpoint);
        console.log('Push: el servicio respondió ' + estado + ' ' + texto.slice(0, 120));
      }
    } catch (error) {
      fallidos++;
      console.log('Push: no se pudo enviar (' + error.message + ')');
    }
  }));
  if (vencidas.size) guardarSuscripciones(leerSuscripciones().filter(s => !vencidas.has(s.endpoint)));
  console.log(new Date().toLocaleString('es-MX') + ' · Push "' + mensaje.titulo + '": ' + enviados + ' enviados' + (fallidos ? ', ' + fallidos + ' fallidos' : ''));
  return {enviados, fallidos, vencidas: vencidas.size};
}

function leerCuerpo(request, limite) {
  return new Promise((resolver, rechazar) => {
    let cuerpo = '';
    request.setEncoding('utf8');
    request.on('data', parte => { cuerpo += parte; if (cuerpo.length > limite) { rechazar(new Error('Demasiado grande')); request.destroy(); } });
    request.on('end', () => { try { resolver(JSON.parse(cuerpo || '{}')); } catch { rechazar(new Error('JSON inválido')); } });
  });
}
function responderJSON(response, estado, datos) {
  response.writeHead(estado, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  response.end(JSON.stringify(datos));
}

// Rutas del servidor:
//   GET  /api/push/clave        → clave pública VAPID (la app la usa en pushManager.subscribe)
//   POST /api/push/suscribir    → guarda la suscripción de un dispositivo
//   POST /api/push/cancelar     → borra una suscripción
//   POST /api/push/enviar       → manda un aviso a todos (desde el panel de administración)
async function atender(request, response, pathname, port) {
  const origen = request.headers.origin;
  const origenLocal = origen === 'http://localhost:' + port || origen === 'http://127.0.0.1:' + port;
  try {
    if (request.method === 'GET' && pathname === '/api/push/clave') return responderJSON(response, 200, {clave: claves().publica, dispositivos: leerSuscripciones().length});
    if (request.method !== 'POST') return responderJSON(response, 405, {error: 'Método no permitido'});
    if (!origenLocal) return responderJSON(response, 403, {error: 'Origen no permitido'});
    const datos = await leerCuerpo(request, 1e5);
    if (pathname === '/api/push/suscribir') {
      if (typeof datos.endpoint !== 'string' || !datos.endpoint.startsWith('https://') || !datos.keys?.p256dh || !datos.keys?.auth) return responderJSON(response, 400, {error: 'Suscripción inválida'});
      const lista = leerSuscripciones().filter(s => s.endpoint !== datos.endpoint);
      lista.push({endpoint: datos.endpoint, keys: {p256dh: datos.keys.p256dh, auth: datos.keys.auth}, fecha: new Date().toISOString()});
      guardarSuscripciones(lista);
      return responderJSON(response, 201, {dispositivos: lista.length});
    }
    if (pathname === '/api/push/cancelar') {
      const lista = leerSuscripciones().filter(s => s.endpoint !== datos.endpoint);
      guardarSuscripciones(lista);
      return responderJSON(response, 200, {dispositivos: lista.length});
    }
    if (pathname === '/api/push/enviar') {
      const titulo = String(datos.titulo || '').trim().slice(0, 80);
      const cuerpo = String(datos.cuerpo || '').trim().slice(0, 300);
      if (!titulo || !cuerpo) return responderJSON(response, 400, {error: 'Escribe el título y el mensaje'});
      return responderJSON(response, 200, await enviarATodos({tipo: 'aviso', titulo, cuerpo}));
    }
    return responderJSON(response, 404, {error: 'No encontrado'});
  } catch (error) {
    return responderJSON(response, 400, {error: error.message});
  }
}

module.exports = {atender, enviarATodos, cifrar, encabezadoVapid, claves};
