// Distintivos y notificaciones (lado del service worker).
// Rumbo revisa en segundo plano si se publicaron cambios en rutas.json:
// - Sincronización periódica (periodicsync, etiqueta 'rumbo-rutas'): cada varias horas con la app instalada.
// - Sincronización en segundo plano (sync, misma etiqueta): cuando el dispositivo recupera la conexión.
// - Mensaje 'RUTAS_REVISAR': lo manda el panel de administración justo después de publicar.
// Si hay cambios y la persona no está viendo Rumbo, se vuelve a llamar su atención con:
// - App Badging API: el número de rutas nuevas o modificadas en el icono (discreto, no interrumpe).
// - Notifications API: una notificación persistente con acciones (solo si dio permiso).
// Mensajes push (evento 'push'): el servidor los manda al publicar rutas o desde "Enviar aviso" del panel,
// y llegan aunque Rumbo esté cerrada. Siempre se muestra una notificación (userVisibleOnly).
// Además, durante un "aviso de bajada" se muestra un distintivo vacío y, al llegar, una notificación con acciones.
const AVISOS_CACHE = 'rumbo-avisos';
const AVISOS_CONTADOR = new URL('avisos/contador', self.registration.scope).href;
const AVISOS_VIAJE = new URL('avisos/viaje', self.registration.scope).href;
const AVISOS_GUARDADAS = new URL('avisos/guardadas', self.registration.scope).href;
const AVISOS_RUTAS = new URL('rutas.json', self.registration.scope).href;
const AVISOS_ICONO = new URL('icon-192.png', self.registration.scope).href;
const AVISOS_ETIQUETA = 'rumbo-rutas';

// El service worker se detiene cuando no se usa, así que el estado de los avisos se guarda en la caché.
async function leerAviso(url, inicial) {
  const respuesta = await (await caches.open(AVISOS_CACHE)).match(url);
  if (!respuesta) return inicial;
  try { return JSON.parse(await respuesta.text()); } catch { return inicial; }
}
async function guardarAviso(url, valor) {
  await (await caches.open(AVISOS_CACHE)).put(url, new Response(JSON.stringify(valor)));
}

// Número = rutas con cambios sin ver; vacío = aviso de bajada en curso; sin distintivo = nada pendiente.
async function actualizarDistintivo() {
  if (!self.navigator.setAppBadge) return; // El motor del navegador no admite la API.
  const [contador, viaje] = await Promise.all([leerAviso(AVISOS_CONTADOR, 0), leerAviso(AVISOS_VIAJE, false)]);
  try {
    if (contador > 0) await self.navigator.setAppBadge(contador);
    else if (viaje) await self.navigator.setAppBadge();
    else await self.navigator.clearAppBadge();
  } catch (error) {
    console.error('[avisos] No se pudo mostrar el distintivo', error);
  }
}

// Ventanas de la app pública (el panel de administración no cuenta como "ver Rumbo").
async function ventanasDeRumbo() {
  const ventanas = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  return ventanas.filter(ventana => ventana.url.startsWith(self.registration.scope) && !new URL(ventana.url).pathname.endsWith('/admin.html'));
}

const nombreRuta = r => (r.code ? 'Ruta ' + r.code : r.name || 'Una ruta');

// Compara las rutas que la persona vio por última vez con las publicadas ahora.
function cambiosEntre(antes, despues) {
  const previas = new Map(antes.map(r => [r.id, r]));
  const cambios = [];
  for (const r of despues) {
    const previa = previas.get(r.id);
    if (!previa) cambios.push({id: r.id, nombre: nombreRuta(r), tipo: 'nueva'});
    else if (JSON.stringify(previa) !== JSON.stringify(r)) cambios.push({id: r.id, nombre: nombreRuta(r), tipo: 'cambio'});
    previas.delete(r.id);
  }
  for (const r of previas.values()) cambios.push({id: r.id, nombre: nombreRuta(r), tipo: 'retirada'});
  return cambios;
}

function describirCambios(cambios) {
  const cuenta = tipo => cambios.filter(c => c.tipo === tipo).length;
  const partes = [];
  const nuevas = cuenta('nueva'), modificadas = cuenta('cambio'), retiradas = cuenta('retirada');
  if (nuevas) partes.push(nuevas === 1 ? '1 ruta nueva' : nuevas + ' rutas nuevas');
  if (modificadas) partes.push(modificadas === 1 ? '1 ruta con cambios' : modificadas + ' rutas con cambios');
  if (retiradas) partes.push(retiradas === 1 ? '1 ruta retirada' : retiradas + ' rutas retiradas');
  return partes.length > 1 ? partes.slice(0, -1).join(', ') + ' y ' + partes.at(-1) : partes[0];
}

// Descarga rutas.json, lo compara con la copia en caché (lo último que vio la persona) y la actualiza.
async function revisarRutas() {
  const anterior = await caches.match(AVISOS_RUTAS, {ignoreVary: true});
  const respuesta = await fetch(AVISOS_RUTAS, {cache: 'no-store'});
  if (!respuesta.ok) throw new Error('No se pudo descargar rutas.json (' + respuesta.status + ')');
  const nuevas = await respuesta.clone().json();
  await (await caches.open(CACHE)).put(AVISOS_RUTAS, respuesta); // CACHE es la caché de la app (sw.js).
  if (!anterior) return [];
  try { return cambiosEntre((await anterior.json()).rutas || [], nuevas.rutas || []); } catch { return []; }
}

async function revisarYAvisar() {
  const cambios = await revisarRutas();
  console.log('[avisos] Revisión de rutas: ' + cambios.length + ' cambios');
  if (cambios.length) await avisarCambios(cambios, false);
}

// Suma al número del distintivo solo si la persona no está viendo Rumbo.
async function sumarAlDistintivo(cantidad) {
  const total = (await leerAviso(AVISOS_CONTADOR, 0)) + cantidad;
  await guardarAviso(AVISOS_CONTADOR, total);
  await actualizarDistintivo();
}

// porPush: un mensaje push siempre debe mostrar una notificación, aunque Rumbo esté a la vista.
async function avisarCambios(cambios, porPush) {
  const ventanas = await ventanasDeRumbo();
  // Las ventanas abiertas recargan las rutas; si la persona está viendo Rumbo, con eso basta.
  ventanas.forEach(ventana => ventana.postMessage({type: 'RUTAS_ACTUALIZADAS', cambios}));
  const visible = ventanas.some(ventana => ventana.visibilityState === 'visible');
  if (visible && !porPush) return;
  if (!visible) await sumarAlDistintivo(cambios.length);

  if (self.Notification?.permission !== 'granted') return;
  const guardadas = await leerAviso(AVISOS_GUARDADAS, []);
  const mias = cambios.filter(c => c.tipo !== 'retirada' && guardadas.includes(c.id));
  const una = mias.length === 1 ? mias[0] : null;
  await self.registration.showNotification(mias.length ? 'Cambió una ruta que guardaste' : 'Rutas actualizadas', {
    body: mias.length
      ? mias.map(c => c.nombre).join(', ') + (mias.length === 1 ? ' se actualizó. ¿Quieres verla en Rumbo?' : ' se actualizaron. ¿Quieres verlas en Rumbo?')
      : 'Hay ' + describirCambios(cambios) + '. ¿Quieres verlas en Rumbo?',
    icon: AVISOS_ICONO,
    tag: 'rumbo-rutas', // Reemplaza la anterior en lugar de acumular notificaciones.
    renotify: true,
    data: {ruta: una?.id || null},
    actions: [
      {action: 'ver', title: una ? 'Ver ruta' : 'Ver rutas'},
      {action: 'despues', title: 'Más tarde'}
    ]
  });
}

// Paso 4 de la guía de push: mostrar una notificación al recibir un mensaje del servidor.
async function recibirPush(mensaje) {
  // Rutas publicadas: se comparan con lo que la persona vio para decir qué cambió (y si es una ruta guardada).
  if (mensaje.tipo === 'rutas') {
    let cambios = [];
    try { cambios = await revisarRutas(); } catch (error) { console.warn('[avisos]', error.message); }
    if (cambios.length) return avisarCambios(cambios, true);
  }
  // Aviso escrito en el panel (o rutas que ya se habían visto): se muestra el texto del servidor.
  const visible = (await ventanasDeRumbo()).some(ventana => ventana.visibilityState === 'visible');
  if (!visible) await sumarAlDistintivo(1);
  if (self.Notification?.permission !== 'granted') return;
  await self.registration.showNotification(mensaje.titulo || 'Rumbo', {
    body: mensaje.cuerpo || 'Hay novedades en Rumbo.',
    icon: AVISOS_ICONO,
    tag: mensaje.tipo === 'rutas' ? 'rumbo-rutas' : 'rumbo-push',
    renotify: true,
    data: {ruta: mensaje.ruta || null},
    actions: [
      {action: 'ver', title: 'Abrir Rumbo'},
      {action: 'despues', title: 'Más tarde'}
    ]
  });
}

self.addEventListener('push', event => {
  let mensaje = {};
  try { mensaje = event.data?.json() || {}; } catch { mensaje = {titulo: 'Rumbo', cuerpo: event.data?.text()}; }
  console.log('[avisos] Mensaje push recibido', mensaje);
  // Mantiene vivo el service worker hasta que la notificación se muestre.
  event.waitUntil(recibirPush(mensaje));
});

// Si el servicio push renueva la suscripción, se avisa al servidor con la nueva.
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    const {clave} = await (await fetch(new URL('api/push/clave', self.registration.scope), {cache: 'no-store'})).json();
    const llave = Uint8Array.from(atob(clave.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const nueva = await self.registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: llave});
    await fetch(new URL('api/push/suscribir', self.registration.scope), {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(nueva)});
  })().catch(error => console.warn('[avisos] No se pudo renovar la suscripción push', error)));
});

// Llegando a la parada: notificación persistente que se queda hasta que la persona la atienda.
async function avisoBajada(parada) {
  if (self.Notification?.permission !== 'granted') return;
  await self.registration.showNotification('Prepárate para bajar', {
    body: 'Ya casi llegas a ' + parada + '.',
    icon: AVISOS_ICONO,
    tag: 'rumbo-alerta',
    renotify: true,
    requireInteraction: true,
    vibrate: [400, 150, 400, 150, 400],
    actions: [
      {action: 'listo', title: 'Listo, ya bajé'},
      {action: 'ver', title: 'Ver mapa'}
    ]
  });
}

// Notificación de prueba al activar los avisos desde el botón de la barra.
async function avisoDePrueba() {
  await self.registration.showNotification('Avisos activados', {
    body: 'Te avisaremos cuando se publiquen cambios en las rutas y cuando estés por llegar a tu parada.',
    icon: AVISOS_ICONO,
    tag: 'rumbo-prueba',
    actions: [
      {action: 'ver', title: 'Abrir Rumbo'},
      {action: 'despues', title: 'Entendido'}
    ]
  });
}

async function abrirRumbo(ruta) {
  const existente = (await ventanasDeRumbo())[0];
  if (existente) {
    if (ruta) existente.postMessage({type: 'ABRIR_RUTA', id: ruta});
    return existente.focus();
  }
  return self.clients.openWindow(self.registration.scope + (ruta ? '?ruta=' + encodeURIComponent(ruta) : ''));
}

async function terminarViaje() {
  await guardarAviso(AVISOS_VIAJE, false);
  await actualizarDistintivo();
  (await ventanasDeRumbo()).forEach(ventana => ventana.postMessage({type: 'BAJADA_LISTA'}));
}

self.addEventListener('notificationclick', event => {
  // Cerrar la notificación.
  event.notification.close();

  // Reaccionar a la acción elegida.
  if (event.action === 'despues') {
    console.log('[avisos] Acción "Más tarde": el distintivo se queda para recordárselo');
    return;
  }
  if (event.action === 'listo') {
    console.log('[avisos] Acción "Listo, ya bajé"');
    event.waitUntil(terminarViaje());
    return;
  }
  // Acción "ver" o clic en el cuerpo de la notificación.
  console.log(event.action === 'ver' ? '[avisos] Acción "ver"' : '[avisos] Clic en el cuerpo de la notificación');
  const conNumero = event.notification.tag !== 'rumbo-alerta';
  event.waitUntil(Promise.all([
    conNumero ? guardarAviso(AVISOS_CONTADOR, 0).then(actualizarDistintivo) : null,
    abrirRumbo(event.notification.data?.ruta)
  ]));
}, false);

self.addEventListener('periodicsync', event => {
  if (event.tag === AVISOS_ETIQUETA) event.waitUntil(revisarYAvisar().catch(error => console.warn('[avisos]', error.message)));
});
self.addEventListener('sync', event => {
  // Si falla (sigue sin conexión), el navegador vuelve a intentarlo más tarde.
  if (event.tag === AVISOS_ETIQUETA) event.waitUntil(revisarYAvisar());
});

self.addEventListener('message', event => {
  const datos = event.data || {};
  if (datos.type === 'RUTAS_REVISAR') event.waitUntil(revisarYAvisar().catch(error => console.warn('[avisos]', error.message)));
  if (datos.type === 'AVISOS_PRUEBA') event.waitUntil(avisoDePrueba());
  if (datos.type === 'AVISOS_BAJADA') event.waitUntil(avisoBajada(datos.parada));
  if (datos.type === 'AVISOS_GUARDADAS') event.waitUntil(guardarAviso(AVISOS_GUARDADAS, datos.ids || []));
  // La página avisa si hay un viaje en curso y si la persona ya está viendo las rutas.
  if (datos.type === 'AVISOS_ESTADO') event.waitUntil((async () => {
    await guardarAviso(AVISOS_VIAJE, Boolean(datos.viaje));
    if (datos.vista) await guardarAviso(AVISOS_CONTADOR, 0);
    await actualizarDistintivo();
  })());
});
