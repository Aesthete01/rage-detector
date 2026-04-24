// Express + WebSocket server for web dashboard & Spotify integration
require('dotenv').config();
const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const axios = require('axios');
const querystring = require('querystring');
const path = require('path');

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI || 'http://localhost:3456/callback';
const PORT = process.env.PORT || 3456;

// Spotify tokens (in-memory, single user)
let accessToken = null;
let refreshToken = null;
let tokenExpiry = 0;

// Mood-based search queries (Spotify deprecated /recommendations - using search instead)
const MOOD_QUERIES = {
  chill: [
    'chill lofi', 'relaxing acoustic', 'ambient study', 'chillhop',
    'peaceful piano', 'calm instrumental', 'downtempo chill'
  ],
  focused: [
    'deep focus', 'study music', 'concentration electronic', 'lofi beats',
    'instrumental focus', 'coding music', 'productive'
  ],
  frustrated: [
    'alternative rock', 'indie rock', 'grunge', 'angsty rock',
    'post-punk', 'garage rock', 'energetic rock'
  ],
  rage: [
    'metal', 'heavy metal', 'hard rock', 'aggressive metal',
    'thrash metal', 'metalcore', 'punk rock'
  ]
};

async function ensureToken() {
  if (!refreshToken || Date.now() < tokenExpiry - 60000) return;
  try {
    const res = await axios.post('https://accounts.spotify.com/api/token',
      querystring.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }),
      {
        headers: {
          'Authorization': 'Basic ' + Buffer.from(CLIENT_ID + ':' + CLIENT_SECRET).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      }
    );
    accessToken = res.data.access_token;
    tokenExpiry = Date.now() + (res.data.expires_in * 1000);
  } catch (e) {
    console.error('Token refresh failed:', e.message);
  }
}

function startServer(sharedState, tracker) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'dashboard')));

  // Current state API
  app.get('/api/state', (req, res) => {
    res.json({
      snapshot: sharedState.snapshot,
      moodResult: sharedState.moodResult,
      nowPlaying: sharedState.nowPlaying,
      spotifyConnected: !!accessToken
    });
  });

  // Spotify OAuth - Login
  app.get('/login', (req, res) => {
    const scopes = 'user-read-playback-state user-modify-playback-state user-read-currently-playing streaming';
    const authUrl = 'https://accounts.spotify.com/authorize?' + querystring.stringify({
      response_type: 'code',
      client_id: CLIENT_ID,
      scope: scopes,
      redirect_uri: REDIRECT_URI,
      show_dialog: true
    });
    res.redirect(authUrl);
  });

  // Spotify OAuth - Callback
  app.get('/callback', async (req, res) => {
    const { code } = req.query;
    if (!code) return res.redirect('/?error=no_code');

    try {
      const tokenRes = await axios.post('https://accounts.spotify.com/api/token',
        querystring.stringify({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI
        }),
        {
          headers: {
            'Authorization': 'Basic ' + Buffer.from(CLIENT_ID + ':' + CLIENT_SECRET).toString('base64'),
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        }
      );

      accessToken = tokenRes.data.access_token;
      refreshToken = tokenRes.data.refresh_token;
      tokenExpiry = Date.now() + (tokenRes.data.expires_in * 1000);

      res.redirect('/?spotify=connected');
    } catch (err) {
      console.error('Spotify auth error:', err.response?.data || err.message);
      res.redirect('/?error=auth_failed');
    }
  });

  // Get tracks by mood (uses search API, since /recommendations is deprecated)
  app.get('/recommend/:mood', async (req, res) => {
    await ensureToken();
    if (!accessToken) {
      return res.status(401).json({
        error: 'not_authenticated',
        message: 'Spotify disconnected. Please reconnect at /login'
      });
    }

    const queries = MOOD_QUERIES[req.params.mood];
    if (!queries) return res.status(400).json({ error: 'invalid_mood' });

    const query = queries[Math.floor(Math.random() * queries.length)];

    try {
      const response = await axios.get('https://api.spotify.com/v1/search', {
        headers: { 'Authorization': `Bearer ${accessToken}` },
        params: {
          q: query,
          type: 'track',
          limit: 10,
          market: 'US'
        }
      });
      res.json({ tracks: response.data.tracks?.items || [] });
    } catch (err) {
      const status = err.response?.status;
      const spotifyError = err.response?.data?.error;
      console.error('===== Search error =====');
      console.error('Status:', status);
      console.error('Spotify error:', spotifyError);
      console.error('Full response:', err.response?.data);
      console.error('========================');

      if (status === 401) {
        accessToken = null; // force re-auth
        return res.status(401).json({
          error: 'token_expired',
          message: 'Spotify token expired. Please reconnect at http://127.0.0.1:3456/login'
        });
      }

      res.status(500).json({
        error: 'search_failed',
        message: spotifyError?.message || err.message,
        details: err.response?.data
      });
    }
  });

  // Play a track
  app.post('/play', async (req, res) => {
    await ensureToken();
    if (!accessToken) return res.status(401).json({ error: 'not_authenticated' });

    try {
      // First check for active devices
      const devicesRes = await axios.get('https://api.spotify.com/v1/me/player/devices', {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });

      const devices = devicesRes.data.devices || [];
      const activeDevice = devices.find(d => d.is_active) || devices[0];

      if (!activeDevice) {
        return res.status(404).json({
          error: 'no_device',
          message: 'No Spotify device found. Open Spotify on your phone, desktop, or web player (open.spotify.com) and play any song first.'
        });
      }

      await axios.put(`https://api.spotify.com/v1/me/player/play?device_id=${activeDevice.id}`,
        { uris: [req.body.uri] },
        { headers: { 'Authorization': `Bearer ${accessToken}` } }
      );
      res.json({ success: true, device: activeDevice.name });
    } catch (err) {
      const errorData = err.response?.data;
      console.error('Play error:', errorData || err.message);

      if (err.response?.status === 403) {
        return res.status(403).json({
          error: 'premium_required',
          message: 'Spotify Premium is required to control playback. Your account does not have Premium.'
        });
      }

      if (err.response?.status === 404) {
        return res.status(404).json({
          error: 'no_device',
          message: 'No active Spotify device. Open Spotify (phone, desktop, or open.spotify.com) and play any song first.'
        });
      }

      res.status(500).json({ error: 'play_failed', details: errorData });
    }
  });

  // Now playing
  app.get('/now-playing', async (req, res) => {
    await ensureToken();
    if (!accessToken) return res.status(401).json({ error: 'not_authenticated' });

    try {
      const response = await axios.get('https://api.spotify.com/v1/me/player/currently-playing', {
        headers: { 'Authorization': `Bearer ${accessToken}` },
        validateStatus: (status) => status < 500 // don't throw on 204
      });

      // 204 = nothing playing, 200 with body = playing
      if (response.status === 204 || !response.data || !response.data.item) {
        return res.json(null);
      }

      const track = {
        name: response.data.item.name,
        artist: response.data.item.artists.map(a => a.name).join(', '),
        albumArt: response.data.item.album.images[0]?.url,
        progress: response.data.progress_ms,
        duration: response.data.item.duration_ms,
        isPlaying: response.data.is_playing,
        uri: response.data.item.uri
      };
      res.json(track);
    } catch (err) {
      console.error('Now playing error:', err.response?.status, err.response?.data || err.message);
      res.json(null); // gracefully return null instead of 500
    }
  });

  // Spotify status
  app.get('/api/spotify-status', (req, res) => {
    res.json({ connected: !!accessToken });
  });

  // Clear tokens and force fresh login
  app.get('/logout', (req, res) => {
    accessToken = null;
    refreshToken = null;
    tokenExpiry = 0;
    res.redirect('/login');
  });

  // Debug endpoint - tests each Spotify API individually
  app.get('/api/debug', async (req, res) => {
    const report = {
      timestamp: new Date().toISOString(),
      token: {
        hasAccessToken: !!accessToken,
        hasRefreshToken: !!refreshToken,
        tokenPreview: accessToken ? accessToken.substring(0, 20) + '...' : null,
        expiresInSec: tokenExpiry ? Math.round((tokenExpiry - Date.now()) / 1000) : null
      },
      tests: {}
    };

    if (!accessToken) {
      report.message = 'Not authenticated. Visit /login first.';
      return res.json(report);
    }

    await ensureToken();

    // Test 1: /me - simplest call, tests if token is valid at all
    try {
      const r = await axios.get('https://api.spotify.com/v1/me', {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      report.tests.me = {
        ok: true,
        userId: r.data.id,
        email: r.data.email,
        product: r.data.product, // "premium" or "free"
        country: r.data.country,
        displayName: r.data.display_name
      };
    } catch (err) {
      report.tests.me = {
        ok: false,
        status: err.response?.status,
        error: err.response?.data?.error || err.message,
        hint: err.response?.status === 401 ? 'Token invalid. Reconnect at /login' :
              err.response?.status === 403 ? 'ACCESS DENIED. You must add your Spotify account to Users and Access in the developer dashboard.' :
              'Unexpected error'
      };
    }

    // Test 2: /search - the failing endpoint
    try {
      const r = await axios.get('https://api.spotify.com/v1/search', {
        headers: { 'Authorization': `Bearer ${accessToken}` },
        params: { q: 'lofi', type: 'track', limit: 10 }
      });
      report.tests.search = {
        ok: true,
        trackCount: r.data.tracks?.items?.length || 0,
        firstTrack: r.data.tracks?.items?.[0]?.name
      };
    } catch (err) {
      report.tests.search = {
        ok: false,
        status: err.response?.status,
        error: err.response?.data?.error || err.message,
        hint: err.response?.status === 403 ? 'Search blocked. Check Users and Access allowlist.' :
              err.response?.status === 401 ? 'Token expired. Reconnect at /login' :
              'Check the CLI for detailed error'
      };
    }

    // Test 3: Get devices
    try {
      const r = await axios.get('https://api.spotify.com/v1/me/player/devices', {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      report.tests.devices = {
        ok: true,
        count: r.data.devices?.length || 0,
        devices: r.data.devices?.map(d => ({
          name: d.name,
          type: d.type,
          active: d.is_active
        })) || []
      };
      if (!r.data.devices || r.data.devices.length === 0) {
        report.tests.devices.hint = 'No devices found. Open Spotify on a phone/desktop/web and play any song.';
      }
    } catch (err) {
      report.tests.devices = {
        ok: false,
        status: err.response?.status,
        error: err.response?.data?.error || err.message
      };
    }

    // Summary
    const allOk = Object.values(report.tests).every(t => t.ok);
    report.summary = allOk
      ? 'All tests passed! Playback should work if you have Premium.'
      : 'One or more tests failed. See details above.';

    res.json(report);
  });

  // Create HTTP server
  const server = http.createServer(app);

  // WebSocket server
  const wss = new WebSocketServer({ server });
  const clients = new Set();

  wss.on('connection', (ws) => {
    clients.add(ws);
    // Send current state immediately
    if (sharedState.snapshot) {
      ws.send(JSON.stringify({
        type: 'update',
        snapshot: sharedState.snapshot,
        moodResult: sharedState.moodResult
      }));
    }

    // Receive keystrokes from browser (fallback when global listener unavailable)
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data);
        if (msg.type === 'keystroke' && tracker) {
          tracker.recordKey(msg.key);
        }
      } catch (e) {}
    });

    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  function broadcast(msg) {
    for (const client of clients) {
      if (client.readyState === 1) { // WebSocket.OPEN
        client.send(msg);
      }
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Web dashboard: http://127.0.0.1:${PORT}`);
  });

  // Auto-play mood music (called by main process on mood change)
  async function autoPlayMood(mood) {
    if (!accessToken) return null;
    await ensureToken();

    const queries = MOOD_QUERIES[mood];
    if (!queries) return null;

    const query = queries[Math.floor(Math.random() * queries.length)];

    try {
      const response = await axios.get('https://api.spotify.com/v1/search', {
        headers: { 'Authorization': `Bearer ${accessToken}` },
        params: { q: query, type: 'track', limit: 10 }
      });

      const tracks = response.data.tracks?.items || [];
      if (tracks.length === 0) return null;

      const track = tracks[Math.floor(Math.random() * tracks.length)];
      await axios.put('https://api.spotify.com/v1/me/player/play',
        { uris: [track.uri] },
        { headers: { 'Authorization': `Bearer ${accessToken}` } }
      );

      // Fetch now playing after a delay
      setTimeout(async () => {
        try {
          const res = await axios.get('https://api.spotify.com/v1/me/player/currently-playing', {
            headers: { 'Authorization': `Bearer ${accessToken}` }
          });
          if (res.data && res.data.item) {
            const nowPlaying = {
              name: res.data.item.name,
              artist: res.data.item.artists.map(a => a.name).join(', '),
              albumArt: res.data.item.album.images[0]?.url,
              progress: res.data.progress_ms,
              duration: res.data.item.duration_ms,
              isPlaying: res.data.is_playing
            };
            // Broadcast to all clients
            broadcast(JSON.stringify({ type: 'now-playing', track: nowPlaying }));
            // Update shared state
            sharedState.nowPlaying = nowPlaying;
          }
        } catch (e) {}
      }, 1500);

      return track;
    } catch (err) {
      console.error('Auto-play error:', err.response?.data || err.message);
      return null;
    }
  }

  return {
    broadcast,
    autoPlayMood,
    close: () => {
      wss.close();
      server.close();
    }
  };
}

module.exports = { startServer };
