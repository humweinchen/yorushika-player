const http = require('node:http');
const { randomBytes, createHash } = require('node:crypto');

async function request(url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Service unavailable');
  return response.json();
}

async function authorize(config, openExternal) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const server = http.createServer();
  let timer;
  let redirect_uri;
  try {
    const code = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Timeout')), 120000);
      // Keep the registered fixed port when available. Only retry a failed bind.
      server.once('error', error => {
        if (!config.port || server.listening || !['EADDRINUSE', 'EACCES'].includes(error.code)) {
          reject(error);
          return;
        }
        server.once('error', reject);
        server.listen(0, '127.0.0.1');
      });
      server.on('request', (req, res) => {
        if (!req.url.startsWith('/callback?')) return res.writeHead(400).end();
        const url = new URL(req.url, 'http://127.0.0.1');
        if (req.method !== 'GET' || url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
          res.writeHead(400).end();
          return;
        }
        res.writeHead(200, {'Content-Type':'text/plain', 'Cache-Control':'no-store'}).end('Return to Yorushika Player.');
        const code = url.searchParams.get('code');
        if (code) resolve(code);
        else reject(new Error('Cancelled'));
      });
      server.once('listening', () => {
        redirect_uri = 'http://127.0.0.1:' + server.address().port + '/callback';
        const query = new URLSearchParams({
          client_id: config.id, redirect_uri, state, response_type: 'code', scope: config.scope,
          code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')
        });
        openExternal(config.auth + '?' + query).catch(() => reject(new Error('Browser')));
      });
      server.listen(config.port, '127.0.0.1');
    });
    return await request(config.token, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri, code_verifier: verifier,
        client_id: config.id
      })
    });
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}

function registerSpotify(ipcMain, shell, entryUrl, env = process.env) {
  const config = {
    id: env.SPOTIFY_CLIENT_ID || 'a69101b6626f47cc829dacc4df5a0f75',
    // Custom clients retain their existing dynamic loopback registration.
    port: env.SPOTIFY_CLIENT_ID ? 0 : 3000,
    auth: 'https://accounts.spotify.com/authorize', token: 'https://accounts.spotify.com/api/token',
    scope: 'playlist-read-private playlist-read-collaborative',
    api: 'https://api.spotify.com/v1/me/playlists?limit=50',
    link: 'https://open.spotify.com/playlist/'
  };
  ipcMain.handle('spotify:account', async (event, action, id) => {
    if (!['status','connect','disconnect','list','open'].includes(action) || !event.senderFrame || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== entryUrl)
      throw new Error('Invalid request');
    if (!config.id) return {status:'unconfigured'};
    if (config.expires <= Date.now() || action === 'disconnect') delete config.access;
    try {
      if (action === 'connect' && !config.pending) {
        config.pending = authorize(config, url => shell.openExternal(url));
        try {
          const token = await config.pending;
          if (!token.access_token || !(token.expires_in > 0)) throw new Error('Invalid response');
          config.access = token.access_token;
          config.expires = Date.now() + token.expires_in * 1000;
        } finally {
          delete config.pending;
        }
      }
      if (config.pending) return {status:'pending'};
      if (!config.access) return {status:'offline'};
      if (action === 'open') {
        if (typeof id !== 'string' || !/^[\w-]{1,150}$/.test(id)) throw new Error('Invalid playlist');
        await shell.openExternal(config.link + id);
      }
      if (action === 'list') {
        const data = await request(config.api, {headers:{Authorization:'Bearer ' + config.access}});
        return {status:'connected', lists:data.items.filter(item => item?.id).map(item => ({
          id:item.id, name:item.name ?? item.id
        }))};
      }
      return {status:'connected'};
    } catch (error) {
      if (error.code === 'EADDRINUSE' && config.port === 3000) return {status:'busy'};
      if (error.message === 'Browser') return {status:'browser'};
      if (error.message === 'Timeout') return {status:'timeout'};
      if (error.message === 'Cancelled') return {status:'offline'};
      return {status:'error'};
    }
  });
}
module.exports = { registerSpotify };
