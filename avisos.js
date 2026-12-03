// Distintivos y notificaciones (lado de la página).
// - Botón "Activar avisos" en la barra: el permiso de notificaciones solo se pide al hacer clic.
// - Se suscribe a los mensajes push del servidor (Push API) en cuanto hay permiso.
// - Programa la revisión de rutas en segundo plano (sincronización periódica y al recuperar la conexión).
// - Al ver la aplicación se borra el número del distintivo; durante un aviso de bajada queda un distintivo vacío.
// Nota: en app.js `alert` es el aviso de bajada, por eso aquí se usa toast() y no window.alert().
(() => {
  const ayuda = $('#tb-help');
  if (!ayuda) return;

  if (navigator.setAppBadge) console.log('La API App Badging es compatible.');
  const notificacionesCompatibles = 'Notification' in window;
  if (notificacionesCompatibles) console.log('La API de notificaciones es compatible.');

  const ETIQUETA = 'rumbo-rutas';
  const CAMPANA_OFF = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 5.1A6 6 0 0 1 18 11v4M6 11v5l-2 2h13"/><path d="M10 21h4M3 3l18 18"/></svg>';
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.id = 'tb-avisos';
  ayuda.before(boton);
  // Con la barra llena el botón queda solo con la campana, para que Ayuda siga a la vista.
  const estilo = document.createElement('style');
  estilo.textContent = '@media (max-width: 1400px){#tb-avisos span{display:none}#tb-avisos{padding:0 9px}}';
  document.head.append(estilo);

  let viajeActivo = false;
  const registro = () => ('serviceWorker' in navigator && isSecureContext ? navigator.serviceWorker.ready : new Promise(() => {}));
  async function alServiceWorker(mensaje) {
    (await registro()).active?.postMessage(mensaje);
  }

  function pintarBoton() {
    const permiso = notificacionesCompatibles ? Notification.permission : 'unsupported';
    const activo = permiso === 'granted';
    const texto = activo ? 'Avisos activados' : 'Activar avisos';
    boton.innerHTML = (activo || permiso === 'default' ? icon('bell') : CAMPANA_OFF) + '<span>Avisos</span>';
    boton.setAttribute('aria-pressed', String(activo));
    boton.setAttribute('aria-label', texto);
    boton.title = {
      granted: 'Te avisaremos cuando cambien las rutas, cuando haya avisos de Rumbo y cuando estés por llegar a tu parada.',
      denied: 'Bloqueaste las notificaciones. Puedes permitirlas en la configuración del sitio del navegador.',
      default: 'Recibe un aviso cuando cambien las rutas y cuando estés por llegar a tu parada.',
      unsupported: 'Este navegador no admite notificaciones.'
    }[permiso];
  }

  // Mensajes push (pasos 1 y 2 de la guía): con el permiso concedido, se suscribe con la clave VAPID
  // pública del servidor y le envía la suscripción para que pueda mandar avisos aunque Rumbo esté cerrada.
  const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  function urlBase64ToUint8Array(base64String) {
    const base64 = (base64String + '='.repeat((4 - base64String.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  }
  async function suscribirPush() {
    if (!('PushManager' in window) || !notificacionesCompatibles || Notification.permission !== 'granted') return;
    const reg = await registro();
    try {
      // En un hosting estático (Vercel) no existe api/push: los avisos locales siguen funcionando sin push.
      const respuesta = await fetch('api/push/clave', {cache: 'no-store'});
      if (!respuesta.ok || !(respuesta.headers.get('content-type') || '').includes('json')) return;
      const {clave} = await respuesta.json();
      let suscripcion = await reg.pushManager.getSubscription();
      // Si el servidor cambió de claves VAPID, la suscripción anterior ya no sirve.
      if (suscripcion && base64url(suscripcion.options.applicationServerKey) !== clave) {
        await suscripcion.unsubscribe();
        suscripcion = null;
      }
      if (!suscripcion) {
        suscripcion = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(clave)});
        console.log('Suscripción a mensajes push creada.');
      }
      // Se envía siempre: el servidor la guarda una sola vez aunque llegue repetida.
      await fetch('api/push/suscribir', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(suscripcion)});
    } catch (error) {
      console.warn('No se pudo suscribir a los mensajes push', error);
    }
  }

  async function avisoDePrueba() {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg?.active) {
      // Notificación persistente con acciones, mostrada por el service worker.
      reg.active.postMessage({type: 'AVISOS_PRUEBA'});
    } else {
      // Sin service worker: notificación simple desde la página.
      new Notification('Avisos activados', {
        body: 'Te avisaremos cuando cambien las rutas y cuando estés por llegar a tu parada.',
        icon: 'icon-192.png'
      });
    }
  }

  boton.addEventListener('click', async () => {
    if (!notificacionesCompatibles) return toast('Este navegador no admite notificaciones.');
    if (Notification.permission === 'granted') return avisoDePrueba();
    if (Notification.permission === 'denied') {
      return toast('Las notificaciones están bloqueadas. Permítelas en la configuración del sitio (icono junto a la dirección).');
    }
    const permiso = await Notification.requestPermission();
    pintarBoton();
    if (permiso === 'granted') {
      console.log('La persona aceptó las notificaciones.');
      await avisoDePrueba();
      suscribirPush();
    }
  });

  // Aviso de bajada (lo llama app.js al llegar a la parada): notificación con acciones desde el service worker.
  window.avisarBajada = async parada => {
    if (!notificacionesCompatibles || Notification.permission !== 'granted') return;
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg?.active) reg.active.postMessage({type: 'AVISOS_BAJADA', parada});
    else new Notification('Prepárate para bajar', {body: 'Ya casi llegas a ' + parada + '.', icon: 'icon-192.png', tag: 'rumbo-alerta'});
  };

  // Estado del distintivo: al ver Rumbo se borra el número de rutas con cambios;
  // mientras hay un aviso de bajada en curso queda un distintivo vacío en el icono.
  async function enviarEstado() {
    const vista = document.visibilityState === 'visible';
    await alServiceWorker({type: 'AVISOS_ESTADO', viaje: viajeActivo, vista});
    if (vista) (await registro()).getNotifications?.({tag: ETIQUETA}).then(lista => lista.forEach(n => n.close())).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => enviarEstado().catch(() => {}));
  window.addEventListener('rumbo-viaje', event => { viajeActivo = event.detail; enviarEstado().catch(() => {}); });

  // El service worker no puede leer localStorage: se le pasa qué rutas están guardadas
  // para decir "Cambió una ruta que guardaste" en la notificación.
  let guardadasEnviadas = '';
  window.addEventListener('rumbo-change', () => {
    const ids = JSON.stringify([...saved]);
    if (ids === guardadasEnviadas) return;
    guardadasEnviadas = ids;
    alServiceWorker({type: 'AVISOS_GUARDADAS', ids: [...saved]}).catch(() => {});
  });

  // Recarga las rutas cuando el service worker encontró cambios con la aplicación abierta.
  async function recargarRutas() {
    try { routes = geo.validate(await (await fetch('rutas.json', {cache: 'no-cache'})).json()); } catch { return; }
    routes.sort((a, b) => a.code.localeCompare(b.code, 'es', {numeric: true}) || a.name.localeCompare(b.name, 'es'));
    if (selectedId && !routeById(selectedId)) return setTab('routes');
    if (selectedId) renderDetail(); else renderList();
    drawMap(); publish();
  }
  navigator.serviceWorker?.addEventListener('message', async event => {
    const datos = event.data || {};
    if (datos.type === 'RUTAS_ACTUALIZADAS') {
      await recargarRutas();
      if (document.visibilityState === 'visible') toast('Se actualizaron las rutas: ' + datos.cambios.map(c => c.nombre).join(', ') + '.');
    }
    if (datos.type === 'ABRIR_RUTA') {
      if (!routeById(datos.id)) await recargarRutas();
      openRoute(datos.id);
    }
    if (datos.type === 'BAJADA_LISTA' && alert) stopAlert();
  });

  // Enlace de la notificación (?ruta=id): abre esa ruta cuando terminen de cargar las rutas.
  const enlace = new URL(location.href), rutaPedida = enlace.searchParams.get('ruta');
  if (rutaPedida) {
    enlace.searchParams.delete('ruta');
    history.replaceState(null, '', enlace.pathname + enlace.search);
    const abrir = () => { if (routeById(rutaPedida)) { window.removeEventListener('rumbo-change', abrir); openRoute(rutaPedida); } };
    window.addEventListener('rumbo-change', abrir);
  }

  // Revisión de rutas en segundo plano.
  async function programarRevision() {
    const reg = await registro();
    // Sincronización periódica: solo con la app instalada y si el navegador da el permiso.
    if ('periodicSync' in reg) {
      try {
        const estado = await navigator.permissions.query({name: 'periodic-background-sync'});
        if (estado.state === 'granted') {
          await reg.periodicSync.register(ETIQUETA, {minInterval: 6 * 60 * 60 * 1000});
          console.log('Revisión periódica de rutas programada (cada 6 h como mínimo).');
        }
      } catch (error) { console.warn('No se pudo programar la revisión periódica', error); }
    }
  }
  // Sin conexión: se pide revisar las rutas cuando vuelva (sincronización en segundo plano).
  async function revisarAlVolverLaConexion() {
    const reg = await registro();
    if ('sync' in reg) await reg.sync.register(ETIQUETA).catch(() => {});
  }
  window.addEventListener('offline', () => revisarAlVolverLaConexion().catch(() => {}));
  if (!navigator.onLine) revisarAlVolverLaConexion().catch(() => {});

  // Si el permiso cambia desde la configuración del navegador, se actualiza el botón.
  navigator.permissions?.query({name: 'notifications'}).then(estado => { estado.onchange = () => { pintarBoton(); suscribirPush(); }; }).catch(() => {});

  pintarBoton();
  programarRevision().catch(() => {});
  suscribirPush();
  enviarEstado().catch(() => {});
})();
