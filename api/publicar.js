// Vercel: publica rutas.json en el repositorio de GitHub desde el panel de administración.
// Al guardar el archivo en GitHub, Vercel vuelve a desplegar la aplicación sola (≈1 minuto).
// Variables de entorno (Vercel → Settings → Environment Variables):
//   ADMIN_PASSWORD  contraseña del panel
//   GITHUB_TOKEN    token "fine-grained" con permiso Contents: Read and write SOLO en el repositorio de Rumbo
//   GITHUB_REPO     opcional, por omisión Yamileika/rumbo
//   GITHUB_BRANCH   opcional, por omisión main
const crypto = require('node:crypto');
const geo = require('../geo.js');

const igual = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
const esperar = ms => new Promise(ok => setTimeout(ok, ms));

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const {ADMIN_PASSWORD, GITHUB_TOKEN} = process.env;
  const repo = process.env.GITHUB_REPO || 'Yamileika/rumbo';
  const branch = process.env.GITHUB_BRANCH || 'main';
  if (!ADMIN_PASSWORD || !GITHUB_TOKEN) return res.status(503).json({error: 'Falta configurar ADMIN_PASSWORD y GITHUB_TOKEN en Vercel.'});
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({error: 'Método no permitido'});
  if (!igual(req.headers['x-rumbo-clave'] || '', ADMIN_PASSWORD)) {
    await esperar(800); // frena intentos repetidos
    return res.status(401).json({error: 'Contraseña incorrecta.'});
  }
  // GET solo comprueba la contraseña.
  if (req.method === 'GET') return res.status(204).end();

  let data = req.body;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return res.status(400).json({error: 'JSON inválido'}); } }
  if (!data || !Array.isArray(data.rutas)) return res.status(400).json({error: 'Falta la lista de rutas'});
  try { geo.validate(data); } catch (error) { return res.status(400).json({error: 'Rutas no válidas: ' + error.message}); }
  const texto = JSON.stringify(data, null, 1);
  if (texto.length > 3e6) return res.status(413).json({error: 'Archivo demasiado grande'});

  const api = 'https://api.github.com/repos/' + repo + '/contents/rutas.json';
  const cabeceras = {Authorization: 'Bearer ' + GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'rumbo-panel'};
  try {
    const actual = await fetch(api + '?ref=' + encodeURIComponent(branch), {headers: cabeceras});
    if (!actual.ok && actual.status !== 404) throw Error('GitHub respondió ' + actual.status + ' al leer rutas.json');
    const sha = actual.ok ? (await actual.json()).sha : undefined;
    const guardar = await fetch(api, {
      method: 'PUT',
      headers: {...cabeceras, 'Content-Type': 'application/json'},
      body: JSON.stringify({message: 'Actualizar rutas desde el panel (' + data.rutas.length + ' rutas)', content: Buffer.from(texto + '\n').toString('base64'), branch, sha})
    });
    if (!guardar.ok) {
      const detalle = await guardar.json().catch(() => ({}));
      throw Error('GitHub respondió ' + guardar.status + (detalle.message ? ': ' + detalle.message : ''));
    }
    const {commit} = await guardar.json();
    return res.status(200).json({ok: true, commit: commit && commit.html_url});
  } catch (error) {
    return res.status(502).json({error: error.message});
  }
};
