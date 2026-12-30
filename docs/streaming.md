# Desktop music accounts

Open your avatar → Connected accounts, choose Spotify or YouTube Music, and complete sign-in in your browser. Select a playlist to open it in that service. The browser may use a different account, so check which account is active there.

The profile shows the first 50 Spotify playlists. Google exposes playlists owned by your YouTube channel through YouTube Data API v3. Some may contain videos or be unavailable in YouTube Music. Saved playlists from other channels, listening history and the full Music library are outside this integration. These connections do not provide audio streams to the local player or change existing search providers.

## Spotify Connect playback

Reconnect Spotify to grant playback control and playback state access. Spotify Premium and an active Spotify device are required. Start playback in Spotify on the intended device, then click Play on an imported Spotify track in Yorushika Player. The app sends the track ID to Spotify Connect and checks the currently playing track. Entries without a Spotify ID require a unique matching title, artist and, when supplied, album. Use Spotify for transport controls, volume and queue management. The local progress bar only tracks local player sessions.

## Configure before launching

Configure either or both services. Keep credentials out of source control.

- Spotify is preconfigured. Register both `http://127.0.0.1:3000/callback` and `http://127.0.0.1/callback` under Redirect URIs in the Spotify dashboard. If port 3000 is unavailable, the player uses a free local port with Spotify’s dynamic loopback redirect. Access depends on the Spotify app’s tier and authorized users.
- Optional custom Spotify client — In the [Spotify dashboard](https://developer.spotify.com/dashboard), create a Web API app. Register `http://127.0.0.1/callback` without a port for Spotify's dynamic loopback redirect. Set `SPOTIFY_CLIENT_ID`. Add authorized users if your app is in development mode.
- In [Google Cloud](https://console.cloud.google.com/), enable YouTube Data API v3, configure the OAuth consent screen and create a **Desktop app** OAuth client. Download its JSON file and select it when prompted by Connect account. The profile shares the existing playlist importer’s encrypted Google connection. Add test users while in testing mode. Google may require verification before public use.

Run `npm start` from that environment for development. Both services use browser authorization with PKCE and a local callback. Spotify sign-in times out after two minutes. Spotify access stays in memory until disconnect, expiry or app exit. Google sign-in persists using system encryption. Disconnect clears local access. To revoke permission, remove the app from your provider's account settings.
