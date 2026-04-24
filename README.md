# Rage Detector

**Detect your mood from your typing patterns and auto-play Spotify music to match.**

Are you chill? Focused? Frustrated? Full-on RAGE? Rage Detector watches your keystrokes in real-time and picks the perfect Spotify track to match your vibe. Backspace spamming while typing at 150 WPM? Here comes some metal. Cruising through your code at a relaxed pace? Enjoy some lofi.

## Features

- **Real-time typing analysis** - WPM, accuracy, backspace rate, burst speed, and a composite "rage score"
- **4 mood tiers** - Chill → Focused → Frustrated → RAGE, with smooth transitions and hysteresis
- **Auto Spotify playback** - Music automatically changes when your mood shifts (requires Spotify Premium)
- **Live web dashboard** - Beautiful glassmorphism UI with gauges, meters, and mood indicators
- **Built-in typing area** - Type directly in the dashboard for mood tracking
- **System-wide tracking** (optional) - On systems with proper permissions, tracks keystrokes across ALL applications
- **WebSocket live updates** - Every metric updates 5 times per second
- **Built-in diagnostics** - `/api/debug` endpoint tests Spotify API and tells you exactly what's wrong

## Screenshots

The dashboard shows your mood emoji, a gradient mood meter, a speed gauge, accuracy ring, live stats grid, and Spotify now-playing card — all updating in real-time as you type.

## Stack

- **Node.js + Express** - Lightweight server, no Electron needed
- **WebSocket (ws)** - Real-time browser updates
- **Spotify Web API** - OAuth + Search + Playback control
- **node-global-key-listener** - System-wide keystroke capture (optional)
- **Vanilla JS + Canvas** - Zero-framework frontend with hand-drawn gauges

## Quick Start

### 1. Clone & install

```bash
git clone https://github.com/Aesthete01/rage-detector.git
cd rage-detector
npm install
```

### 2. Set up Spotify

1. Go to https://developer.spotify.com/dashboard and create a new app
2. Set the redirect URI to: `http://127.0.0.1:3456/callback`
3. **Important**: Add your own Spotify account to **Users and Access** in the app settings (required for dev-mode apps as of Feb 2026)
4. Copy your Client ID and Client Secret

### 3. Configure `.env`

```bash
cp .env.example .env
```

Edit `.env` and fill in:

```
SPOTIFY_CLIENT_ID=your_client_id_here
SPOTIFY_CLIENT_SECRET=your_client_secret_here
SPOTIFY_REDIRECT_URI=http://127.0.0.1:3456/callback
PORT=3456
```

### 4. Run it

```bash
npm start
```

### 5. Use it

1. Open `http://127.0.0.1:3456` in your browser
2. Click **Connect Spotify**
3. Have Spotify open somewhere (phone, desktop, or open.spotify.com) and play any song to wake up a device
4. Start typing in the dashboard — watch your mood, speed, and stats update live
5. Click **Play Mood Music** to manually trigger, or let mood changes auto-trigger playback

## How Mood Detection Works

The tracker computes a composite **rage score** (0-100) from:

- **WPM** - Faster typing = slightly higher rage
- **Accuracy** - Below 90% bumps the score up
- **Backspace rate** - Backspaces in last 5 seconds / total keys. Strong rage signal.
- **Burst speed** - Fastest 2-second keystroke sprint
- **Caps Lock spam** - Self-explanatory

The mood engine applies **exponential smoothing** (alpha = 0.25) and **hysteresis** (5-point buffer) to prevent the mood from flickering between tiers. Idle for 5+ seconds? Mood decays toward chill.

## Mood → Music Mapping

| Mood | Search Queries |
|------|---------------|
| Chill (0-25) | chill lofi, relaxing acoustic, ambient study, chillhop |
| Focused (25-50) | deep focus, study music, concentration electronic |
| Frustrated (50-75) | alternative rock, indie rock, grunge, post-punk |
| RAGE (75-100) | metal, hard rock, thrash metal, metalcore, punk rock |

Customize these in `src/server.js` → `MOOD_QUERIES`.

## Project Structure

```
src/
  main.js        Entry point - sets up tracker, mood engine, server
  tracker.js     Typing tracker (WPM, accuracy, rage score)
  mood.js        Mood engine (classification, smoothing, decay)
  server.js     Express + WebSocket server + Spotify integration
  dashboard/
    index.html   Main UI
    style.css    Dark glassmorphism theme
    app.js       Frontend logic, WebSocket, keystroke capture, Spotify controls
```

## API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /` | The dashboard |
| `GET /login` | Start Spotify OAuth |
| `GET /callback` | OAuth callback (Spotify redirects here) |
| `GET /logout` | Clear tokens, force fresh re-auth |
| `GET /api/state` | Current snapshot + mood |
| `GET /api/spotify-status` | Whether Spotify is connected |
| `GET /api/debug` | Runs diagnostics on all Spotify endpoints |
| `GET /recommend/:mood` | Returns 10 tracks matching the mood |
| `POST /play` | Play a track (requires active Spotify device) |
| `GET /now-playing` | Currently playing track info |

## Troubleshooting

### "Play Mood Music" returns 403
Your Spotify account isn't on the app's allowlist. As of **Feb 2026**, new Spotify developer apps are restricted to 5 explicitly-added users.

**Fix**: Developer Dashboard → your app → Settings → User Management → add your Spotify email.

### "No active device" error
Spotify needs an active device to send music to.

**Fix**: Open Spotify on your phone, desktop app, or https://open.spotify.com — play and pause any song to wake up the device. Then click Play Mood Music.

### Premium required
Spotify's playback API requires a **Premium account**. Free accounts cannot be controlled via the API.

### 500 errors on search
Usually means the access token was issued before you were added to the allowlist.

**Fix**: Visit `http://127.0.0.1:3456/logout` then reconnect at `/login`.

### Visit `/api/debug`
When in doubt, open `http://127.0.0.1:3456/api/debug` — it runs test calls to `/me`, `/search`, and `/me/player/devices` and tells you exactly what's wrong.

## Platform Support

- **Windows/macOS** - Full system-wide tracking + dashboard
- **Linux** - Dashboard mode works out of the box; system-wide tracking requires `sudo` or `pkexec`
- **WSL** - Dashboard mode works perfectly; system-wide tracking is limited

## Known Limitations

- **Spotify Premium required** for playback control
- **5 users max** in developer mode (Spotify's Feb 2026 limitation)
- **Search limit capped at 10** per query (Spotify's Feb 2026 limitation)
- **Browser keystroke mode** only tracks keystrokes while the dashboard tab is focused

## Tech Notes

The typing tracker uses a **10-second sliding window** for WPM calculations — responsive but not jittery. The mood engine's exponential smoothing factor (0.25) and hysteresis buffer (5 points) were tuned to feel natural without mood-ping-pong.

Spotify OAuth tokens are kept in memory only (not persisted to disk) — security by simplicity. Restarting the server requires re-authentication.

## License

MIT

## Credits

Built with assistance from [Claude Code](https://claude.com/claude-code).
