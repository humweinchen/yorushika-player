import { createServer } from 'node:net';
import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerSpotify } from '../src/main/online/spotify.cjs';

const frame = {url:'file:///app'};
const event = {senderFrame:frame, sender:{mainFrame:frame}};
for (const occupied of [false, true]) {
  test('Spotify PKCE and playlist session with port 3000 ' + (occupied ? 'busy' : 'free'), async t => {
    if (occupied) {
      const blocker = createServer();
      blocker.listen(3000, '127.0.0.1');
      await once(blocker, 'listening');
      t.after(() => blocker.close());
    }
    let redirect;
    const trackId='0123456789ABCDEFGHIJKL';
    let playStatus=204, confirmedId=trackId, plays=0;
    const item={id:'spotify:'+trackId};
    const localFetch = globalThis.fetch;
    let handler, challenge, opened, invalidState;
    const shell = {async openExternal(target) {
      const url = new URL(target);
      const query = url.searchParams;
      if (!query.has('redirect_uri')) {
        opened = target;
        return;
      }
      assert.equal(query.get('client_id'), 'a69101b6626f47cc829dacc4df5a0f75');
      assert.ok(query.get('scope').split(' ').includes('user-modify-playback-state'));
      assert.ok(query.get('scope').split(' ').includes('user-read-playback-state'));
      redirect = query.get('redirect_uri');
      assert.match(redirect, /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
      assert.equal(new URL(redirect).port === '3000', !occupied);
      challenge = query.get('code_challenge');
      const callback = new URL(query.get('redirect_uri'));
      callback.searchParams.set('code','test');
      invalidState = (await localFetch(callback)).status;
      callback.searchParams.set('state',query.get('state'));
      await localFetch(callback);
    }};
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      if (url.startsWith('https://api.spotify.com/v1/')) {
        assert.equal(options.headers.Authorization,'Bearer mock');
        if (url.endsWith('/me/player/play')) {
          assert.equal(options.method,'PUT');
          assert.deepEqual(JSON.parse(options.body), {uris:['spotify:track:'+trackId]});
          plays++;
          return new Response(null,{status:playStatus});
        }
        if (url.endsWith('/me/player')) return Response.json({is_playing:true,item:{id:confirmedId}});
        if (url.includes('/search?')) return Response.json({tracks:{items:[
          {name:'Test',artists:[{name:'Artist'}],id:trackId,album:{name:'Studio'}},
          {name:'Test',artists:[{name:'Artist'}],id:'0123456789012345678901',album:{name:'Live'}}
        ]}});
      }
      if (options.body) {
        assert.equal(options.body.has('client_secret'), false);
        assert.equal(options.body.get('redirect_uri'), redirect);
        assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'), challenge);
        return Response.json({access_token:'mock', expires_in:3600});
      }
      assert.equal(options.headers.Authorization,'Bearer mock');
      return Response.json({items:[{id:'abc',name:'A'}]});
    });
    registerSpotify({handle:(_,fn)=>handler=fn},shell,frame.url,{});
    const call = (action,id) => handler(event,action,id);
    await assert.rejects(handler({},'connect'));
    assert.deepEqual(await call('connect'),{status:'connected'});
    assert.equal(invalidState,400);
    if (!occupied) {
      const catalog={id:'catalog-audio:test',title:'Test',artist:'Artist'};
      assert.equal(await call('play',catalog),'unmatched');
      assert.equal(plays,0);
      assert.equal(await call('play',{...catalog,album:'Studio'}),'playing');
      assert.equal(await call('play',item),'playing');
      assert.equal(plays,2);
      confirmedId='different';
      assert.equal(await call('play',item),'unconfirmed');
      for (const [code,reason] of [[404,'device'],[403,'forbidden'],[429,'limit']]) {
        playStatus=code;
        assert.equal(await call('play',item),reason);
      }
    }
    assert.deepEqual(await call('list'),{status:'connected',lists:[{id:'abc',name:'A'}]});
    assert.equal((await call('open','../bad')).status,'error');
    await call('open','abc');
    assert.equal(opened, 'https://open.spotify.com/playlist/abc');
    await call('disconnect');
    assert.equal((await call('list')).status,'offline');
  });
}

test('profile reuses the YouTube Music importer account', async () => {
  const {runInNewContext} = await import('node:vm');
  const {readFileSync} = await import('node:fs');
  const exposed = {};
  let linked = false, opened;
  const electron = {
    contextBridge: {exposeInMainWorld(name, api) { exposed[name] = api; }},
    ipcRenderer: {async invoke(channel,id) {
      switch (channel) {
        case 'youtube-music:info': return linked;
        case 'youtube-music:link': return linked = true;
        case 'youtube-music:unlink': return linked = false;
        case 'youtube-music:playlists': return [{id:'PL123',title:'Test'}];
        case 'youtube-music:open-playlist': opened = id; return;
        default: throw Error(channel);
      }
    }}
  };
  runInNewContext(readFileSync(new URL('../dist/main/preload.js',import.meta.url),'utf8'), {
    process:{platform:'linux',argv:[],env:{}}, exports:{}, require:()=>electron
  });
  const call = (action,id) => exposed.streaming.account('youtube',action,id);
  assert.equal((await call('status')).status,'offline');
  assert.equal((await call('connect')).status,'connected');
  assert.equal(await exposed.youtubeMusic.info(),true);
  assert.equal((await call('list')).lists[0].name,'Test');
  await call('open','PL123');
  assert.equal(opened,'PL123');
  assert.equal((await call('disconnect')).status,'offline');
});

test('Spotify reports browser launch failures and releases the callback port',async()=>{
  let handler;
  registerSpotify({handle:(_,fn)=>handler=fn},{async openExternal(){throw Error('failed');}},frame.url,{});
  for(let i=0;i<2;i++) assert.equal((await handler(event,'connect')).status,'browser');
});
