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

// Control the user's active Spotify device. Only metadata crosses this boundary.
async function playSpotify(config, item) {
  if (!item || typeof item.id !== 'string' || item.id.length > 300) return 'unmatched';
  if (!config.access || config.expires <= Date.now()) return 'offline';
  const access = config.access;
  const sequence = config.sequence = (config.sequence ?? 0) + 1;
  const current = () => sequence === config.sequence && access === config.access;
  const call = async (path, body) => {
    const res = await fetch('https://api.spotify.com/v1/' + path, {
      method: body ? 'PUT' : 'GET', redirect:'error', signal:AbortSignal.timeout(10000),
      headers: {Authorization:'Bearer ' + access, 'Content-Type':'application/json'},
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) throw Object.assign(new Error('Spotify'), {status:res.status});
    return res.status === 204 ? null : res.json();
  };
  try {
    let id = /^spotify:([a-zA-Z0-9]{22})$/.exec(item.id)?.[1];
    if (!id) {
      const {title, artist, album} = item;
      if (![title,artist].every(v => typeof v === 'string' && v.trim() && v.length <= 200)) return 'unmatched';
      const query = new URLSearchParams({type:'track', limit:'10', q:title+' '+artist});
      const data = await call('search?' + query);
      const key = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
      const matches = data.tracks.items.filter(track => track && track.is_playable !== false &&
        key(track.name) === key(title) && track.artists.some(a => key(a.name) === key(artist)) &&
        (!album || key(track.album?.name) === key(album)));
      if (matches.length !== 1 || !/^[a-zA-Z0-9]{22}$/.test(matches[0].id)) return 'unmatched';
      id = matches[0].id;
    }
    if (!current()) return 'stale';
    await call('me/player/play', {uris:['spotify:track:' + id]});
    for (const delay of [300, 700, 1200]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      if (!current()) return 'stale';
      const state = await call('me/player');
      if (state?.is_playing && (state.item?.id === id || state.item?.linked_from?.id === id)) return 'playing';
    }
    return 'unconfirmed';
  } catch (error) {
    if (error.status === 401 && current()) delete config.access;
    return ({401:'offline',403:'forbidden',404:'device',429:'limit'})[error.status] ?? 'error';
  }
}

function registerSpotify(ipcMain, shell, entryUrl, env = process.env) {
  const config = {
    id: env.SPOTIFY_CLIENT_ID || 'a69101b6626f47cc829dacc4df5a0f75',
    // Custom clients retain their existing dynamic loopback registration.
    port: env.SPOTIFY_CLIENT_ID ? 0 : 3000,
    auth: 'https://accounts.spotify.com/authorize', token: 'https://accounts.spotify.com/api/token',
    scope: 'playlist-read-private playlist-read-collaborative user-modify-playback-state user-read-playback-state',
    api: 'https://api.spotify.com/v1/me/playlists?limit=50',
    link: 'https://open.spotify.com/playlist/'
  };
  ipcMain.handle('spotify:account', async (event, action, id) => {
    if (!['status','connect','disconnect','list','open','play'].includes(action) || !event.senderFrame || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== entryUrl)
      throw new Error('Invalid request');
    if (action === 'play') return playSpotify(config, id);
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
