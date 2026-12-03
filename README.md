# Rumbo · Colectivas de Tulancingo

PWA en español para ver por dónde pasan las rutas de colectivas de Tulancingo de Bravo, Hgo. Reemplaza a Yomi (manga).

## Abrir

Con Node.js instalado:

```powershell
node C:\PWA\rumbo\server.js
```

- Rumbo: http://localhost:8090/
- Administración de rutas: http://localhost:8090/admin.html
- Columna: http://localhost:8091/
- Temperatura: http://localhost:8092/

Cada aplicación usa su propio puerto para que Windows las instale como aplicaciones separadas, cada una con su widget. Usa Instalar en Edge o Chrome.

## Aplicación (index.html)

Mapa a pantalla completa con un panel flotante (hoja inferior en el celular):

- **Rutas:** lista con la clave, el nombre y de dónde a dónde va. El buscador encuentra por clave, colonia, calle o parada.
- **Detalle:** la ruta resaltada en el mapa con su salida (A), su llegada (B) y sus paradas; tarifa, horario, frecuencia y la línea de paradas.
- **Cerca de mí:** toca el mapa o usa tu ubicación y ve qué rutas pasan a 200, 400 u 800 m.
- **Guardadas:** la estrella guarda rutas en este dispositivo.
- Compartir la ruta como texto o como imagen PNG, vista satélite y widget de escritorio (en Acerca de).

## Distintivos y notificaciones (avisos.js, avisos-sw.js)

- **Avisos** (campana en la barra): el permiso de notificaciones solo se pide al tocarlo; luego muestra una notificación de prueba.
- **Rutas actualizadas:** el service worker compara `rutas.json` con lo último que viste. Revisa al publicar desde el panel, cada 6 h como mínimo con la app instalada (sincronización periódica) y al recuperar la conexión (sincronización en segundo plano). Si Rumbo no está a la vista, pone en el icono el número de rutas nuevas, modificadas o retiradas y muestra una notificación con **Ver rutas / Más tarde** (si cambió una ruta guardada, lo dice y abre esa ruta). Con Rumbo a la vista solo recarga las rutas y avisa abajo.
- **Aviso de bajada:** mientras está activo, el icono lleva un distintivo vacío; al llegar, notificación persistente con **Listo, ya bajé / Ver mapa**.
- Al volver a Rumbo se borra el número del distintivo.

### Mensajes push (push.js)

- Al activar **Avisos**, la app se suscribe con la Push API (`pushManager.subscribe`, `userVisibleOnly: true`) usando la clave VAPID pública del servidor y le envía su suscripción.
- `server.js` crea las claves VAPID la primera vez en `push-claves.json` y guarda las suscripciones en `push-suscripciones.json`. Ninguno de los dos se sirve por HTTP ni se sube a git.
- El servidor manda un push **al publicar rutas** con cambios y desde **Enviar aviso** (campana del panel de administración). El cifrado (aes128gcm) y la firma VAPID están hechos con `node:crypto`, sin instalar la librería web-push.
- En el service worker, el evento `push` muestra la notificación aunque Rumbo esté cerrada (si cambió una ruta guardada, lo dice) y suma al distintivo.
- Edge entrega los push a través del servicio de notificaciones de Windows, así que el equipo necesita internet.

Para probar: instala Rumbo, toca Avisos, minimiza la app y publica un cambio desde admin.html. En Edge DevTools → Application → Periodic background sync / Background sync puedes disparar la etiqueta `rumbo-rutas`.

## Panel de administración (admin.html)

1. **Nueva ruta:** escribe la clave y el nombre y elige el color.
2. **Trazo:** toca el mapa en el orden del recorrido. Con "Seguir las calles" activado, cada tramo se calcula por las calles (servicio público OSRM, necesita internet). Arrastra un punto para moverlo, tócalo para quitarlo y toca la línea para agregar un punto en medio. También hay Deshacer, Invertir sentido y Borrar trazo.
3. **Paradas:** toca el mapa para agregar paradas y ponles nombre; se ordenan solas según el recorrido.
4. **Datos:** sale de, llega a, calles por donde pasa, tarifa, frecuencia, horario, notas y estado (capturada, verificada o ejemplo).
5. **Publicar:** escribe `rutas.json` directamente (guarda el anterior como `rutas.respaldo.json`). La aplicación lo muestra al recargar.

Los cambios se guardan como borrador en el navegador mientras no publiques. Si el panel no está abierto desde `server.js`, Publicar descarga `rutas.json` para copiarlo a esta carpeta. El servidor solo acepta publicar desde http://localhost:8090.

El trazo por calles usa el perfil de automóvil de OSRM, que respeta los sentidos de circulación; revisa los tramos donde la colectiva tome calles que el mapa no tenga.

## Datos

No hay un listado público oficial de recorridos (la Dirección de Movilidad municipal estima al menos 22 rutas; Criterio Hidalgo, 11/11/2024). `rutas.json` trae tres rutas de EJEMPLO (punteadas): edítalas o elimínalas desde el panel.

## Mapas

Mapa blanco vectorial de OpenFreeMap (estilo Positron, sin clave de API, con MapLibre GL en vendor/maplibre) y satélite de Esri. Se descartaron los servidores de OpenStreetMap (bloqueo por política de uso) y de CARTO (piden clave de API). Sin internet se ven las rutas pero no las calles.

Pruebas: `node geo.test.js`

## Publicar en Vercel

La aplicación pública es estática y funciona en Vercel tal cual (con HTTPS, que necesitan la ubicación y las notificaciones en el celular).

1. En vercel.com entra con GitHub → **Add New → Project** → importa el repositorio `rumbo`.
2. **Framework Preset:** Other. No hay que poner comando de build: `vercel.json` ya lo indica.
3. **Deploy.** Cada `git push` a la rama principal vuelve a publicar.

`vercel.json` hace que `sw.js`, `rutas.json` y el manifiesto no se queden en caché, y `.vercelignore` deja fuera las claves y suscripciones push, `server.js` y `push.js`.

### Publicar rutas desde el panel en línea

`api/publicar.js` (función de Vercel) guarda `rutas.json` en GitHub; con eso Vercel vuelve a desplegar solo, en un minuto aproximadamente. El panel en línea está en `https://<tu-proyecto>.vercel.app/admin.html` (el enlace solo se muestra en la computadora) y pide contraseña al publicar.

Configúralo una sola vez:

1. **Token de GitHub:** github.com → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token. Repository access: **Only select repositories → rumbo**. Permissions → Repository permissions → **Contents: Read and write**. Copia el token (empieza con `github_pat_`).
2. **Variables en Vercel:** tu proyecto → Settings → Environment Variables → agrega `GITHUB_TOKEN` (el token) y `ADMIN_PASSWORD` (la contraseña que quieras para el panel). Opcionales: `GITHUB_REPO` (por omisión `Yamileika/rumbo`) y `GITHUB_BRANCH` (por omisión `main`).
3. **Redeploy** (Deployments → … → Redeploy) para que tome las variables.

En tu computadora, con `node server.js`, Publicar sigue escribiendo `rutas.json` en la carpeta; ahí haz `git push` para que llegue a Vercel. Antes de editar en tu computadora haz `git pull`, porque lo publicado en línea queda como commit en GitHub.

Lo que **no** funciona en Vercel (porque `server.js` no corre ahí):

- **Mensajes push** (`api/push/...`) y **Enviar aviso**. El botón Avisos sigue funcionando para el aviso de bajada, la revisión de rutas en segundo plano y los distintivos.
