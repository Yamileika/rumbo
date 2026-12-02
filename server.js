const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const push = require('./push.js');
// Cada aplicación tiene su propio puerto (su propio origen), para que Windows y Edge las instalen
// como aplicaciones distintas, cada una con su widget, su service worker y sus datos.
const apps = [
  {name: 'Rumbo', port: 8090, root: __dirname},
  {name: 'Columna', port: 8091, root: path.resolve(__dirname, '..', 'columna')},
  {name: 'Temperatura', port: 8092, root: path.resolve(__dirname, '..', 'Demos', 'temperature-converter')}
];
const dataFile = path.join(__dirname, 'rutas.json');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2'};
// El panel de administración de Rumbo publica con PUT /rutas.json. Solo se acepta desde su propia página local.
function publish(request, response, port) {
  const origin = request.headers.origin;
  if (origin !== 'http://localhost:' + port && origin !== 'http://127.0.0.1:' + port) { response.writeHead(403); response.end('Origen no permitido'); return; }
  if (!String(request.headers['content-type']).startsWith('application/json')) { response.writeHead(415); response.end('Se esperaba JSON'); return; }
  let body = '';
  request.setEncoding('utf8');
  request.on('data', chunk => { body += chunk; if (body.length > 5e6) { response.writeHead(413); response.end('Archivo demasiado grande'); request.destroy(); } });
  request.on('end', () => {
    let data;
    try { data = JSON.parse(body); } catch { response.writeHead(400); response.end('JSON inválido'); return; }
    if (!data || !Array.isArray(data.rutas)) { response.writeHead(400); response.end('Falta la lista de rutas'); return; }
    let previas = [];
    try { previas = JSON.parse(fs.readFileSync(dataFile, 'utf8')).rutas || []; } catch {}
    try {
      if (fs.existsSync(dataFile)) fs.copyFileSync(dataFile, path.join(__dirname, 'rutas.respaldo.json'));
      fs.writeFileSync(dataFile, JSON.stringify(data, null, 1));
      response.writeHead(204); response.end();
      console.log(new Date().toLocaleString('es-MX') + ' · publicadas ' + data.rutas.length + ' rutas');
    } catch { response.writeHead(500); response.end('No se pudo escribir rutas.json'); return; }
    avisarRutasPublicadas(previas, data.rutas);
  });
}
// Mensaje push a los dispositivos suscritos cuando se publican cambios en las rutas.
function avisarRutasPublicadas(previas, nuevas) {
  const antes = new Map(previas.map(r => [r.id, JSON.stringify(r)]));
  const cambiadas = nuevas.filter(r => antes.get(r.id) !== JSON.stringify(r)).length;
  const retiradas = previas.filter(r => !nuevas.some(n => n.id === r.id)).length;
  const total = cambiadas + retiradas;
  if (!total) return;
  push.enviarATodos({
    tipo: 'rutas',
    titulo: 'Rutas actualizadas',
    cuerpo: (total === 1 ? 'Se publicó un cambio en 1 ruta.' : 'Se publicaron cambios en ' + total + ' rutas.') + ' ¿Quieres verlas en Rumbo?'
  }).catch(error => console.log('Push: ' + error.message));
}
// Temperatura envía su historial con POST /api/conversiones desde el service worker (sincronización en segundo plano).
function saveConversions(request, response, app) {
  const origin = request.headers.origin;
  if (origin !== 'http://localhost:' + app.port && origin !== 'http://127.0.0.1:' + app.port) { response.writeHead(403); response.end('Origen no permitido'); return; }
  let body = '';
  request.setEncoding('utf8');
  request.on('data', chunk => { body += chunk; if (body.length > 1e6) { response.writeHead(413); response.end('Demasiados datos'); request.destroy(); } });
  request.on('end', () => {
    let data;
    try { data = JSON.parse(body); } catch { response.writeHead(400); response.end('JSON inválido'); return; }
    if (!data || !Array.isArray(data.conversiones)) { response.writeHead(400); response.end('Falta la lista de conversiones'); return; }
    const file = path.join(app.root, 'conversiones.json');
    try {
      const history = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
      for (const c of data.conversiones) history.push({entrada: Number(c.entrada), de: String(c.de), a: String(c.a), resultado: String(c.resultado), fecha: String(c.fecha)});
      fs.writeFileSync(file, JSON.stringify(history.slice(-500), null, 1));
      response.writeHead(204); response.end();
      console.log(new Date().toLocaleString('es-MX') + ' · Temperatura: recibidas ' + data.conversiones.length + ' conversiones (sincronización en segundo plano)');
    } catch { response.writeHead(500); response.end('No se pudo escribir conversiones.json'); }
  });
}
for (const app of apps) {
  if (!fs.existsSync(app.root)) { console.log(app.name + ': no se encontró la carpeta ' + app.root); continue; }
  http.createServer((request, response) => {
    let target;
    try {
      target = path.resolve(app.root, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
    } catch {
      response.writeHead(400); response.end(); return;
    }
    if (target !== app.root && !target.startsWith(app.root + path.sep)) { response.writeHead(403); response.end(); return; }
    if (request.method === 'PUT' && target === dataFile) return publish(request, response, app.port);
    // Mensajes push de Rumbo (claves VAPID, suscripciones y envío): ver push.js.
    if (app.name === 'Rumbo' && target.startsWith(path.join(app.root, 'api', 'push') + path.sep)) return push.atender(request, response, '/api/push/' + path.basename(target), app.port);
    // La clave privada VAPID y las suscripciones nunca se sirven.
    if (/^push-.*\.json$/.test(path.basename(target))) { response.writeHead(404); response.end('No encontrado'); return; }
    if (request.method === 'POST' && app.name === 'Temperatura' && target === path.join(app.root, 'api', 'conversiones')) return saveConversions(request, response, app);
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405); response.end(); return; }
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
    fs.readFile(target, (error, content) => {
      if (error) { response.writeHead(404); response.end('No encontrado'); return; }
      response.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream');
      if (target === dataFile || ['sw.js', 'conversiones.json'].includes(path.basename(target))) response.setHeader('Cache-Control', 'no-cache');
      response.end(content);
    });
  }).listen(app.port, '127.0.0.1', () => console.log(app.name + ': http://localhost:' + app.port + '/' + (app.name === 'Rumbo' ? '   ·   Administración: http://localhost:' + app.port + '/admin.html' : '')));
}
