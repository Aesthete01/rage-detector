// Web Dashboard - connects via WebSocket for live updates
(function() {
  let ws = null;
  let reconnectDelay = 2000;
  let currentMood = 'chill';

  const typingArea = document.getElementById('typing-area');
  const typingCard = document.querySelector('.typing-card');

  const els = {
    connectionDot: document.getElementById('connection-dot'),
    connectionText: document.getElementById('connection-text'),
    moodEmoji: document.getElementById('mood-emoji'),
    moodLabel: document.getElementById('mood-label'),
    rageScoreText: document.getElementById('rage-score-text'),
    moodBarIndicator: document.getElementById('mood-bar-indicator'),
    moodCard: document.querySelector('.mood-card'),
    speedGauge: document.getElementById('speed-gauge'),
    wpmValue: document.getElementById('wpm-value'),
    accuracyCircle: document.getElementById('accuracy-circle'),
    accuracyValue: document.getElementById('accuracy-value'),
    statTotalKeys: document.getElementById('stat-total-keys'),
    statBackspaces: document.getElementById('stat-backspaces'),
    statBsRate: document.getElementById('stat-bs-rate'),
    statWords: document.getElementById('stat-words'),
    statChars: document.getElementById('stat-chars'),
    statBurst: document.getElementById('stat-burst'),
    statRage: document.getElementById('stat-rage'),
    statSession: document.getElementById('stat-session'),
    spotifyDisconnected: document.getElementById('spotify-disconnected'),
    spotifyConnected: document.getElementById('spotify-connected'),
    npTrackName: document.getElementById('np-track-name'),
    npTrackArtist: document.getElementById('np-track-artist'),
    npAlbumArt: document.getElementById('np-album-art'),
    npProgressFill: document.getElementById('np-progress-fill'),
    moodPlayBtn: document.getElementById('mood-play-btn')
  };

  const ctx = els.speedGauge.getContext('2d');
  const circumference = 2 * Math.PI * 52; // accuracy ring circumference

  // Check Spotify connection on load
  checkSpotify();

  // Check URL params for Spotify callback
  const params = new URLSearchParams(window.location.search);
  if (params.get('spotify') === 'connected') {
    window.history.replaceState({}, '', '/');
    checkSpotify();
  }

  // Capture keystrokes from typing area and send to server
  const KEY_MAP = {
    'Backspace': 'BACKSPACE', 'Delete': 'DELETE', ' ': 'SPACE',
    'Enter': 'RETURN', 'Shift': 'LEFT SHIFT', 'Control': 'LEFT CTRL',
    'Alt': 'LEFT ALT', 'Meta': 'LEFT META', 'CapsLock': 'CAPS LOCK',
    'Tab': 'TAB', 'Escape': 'ESCAPE',
    'ArrowUp': 'UP', 'ArrowDown': 'DOWN', 'ArrowLeft': 'LEFT', 'ArrowRight': 'RIGHT'
  };

  typingArea.addEventListener('keydown', (e) => {
    if (!ws || ws.readyState !== 1) return;
    const keyName = KEY_MAP[e.key] || e.key.toUpperCase();
    ws.send(JSON.stringify({ type: 'keystroke', key: keyName }));
  });

  // Also capture keystrokes globally on the page (even outside textarea)
  document.addEventListener('keydown', (e) => {
    if (e.target === typingArea) return; // already handled above
    if (!ws || ws.readyState !== 1) return;
    const keyName = KEY_MAP[e.key] || e.key.toUpperCase();
    ws.send(JSON.stringify({ type: 'keystroke', key: keyName }));
  });

  // Connect WebSocket
  connectWS();

  // Initial state fetch
  fetch('/api/state')
    .then(r => r.json())
    .then(data => {
      if (data.snapshot && data.moodResult) {
        renderUpdate(data.snapshot, data.moodResult);
      }
      if (data.spotifyConnected) showSpotifyConnected();
    })
    .catch(() => {});

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);

    ws.onopen = () => {
      els.connectionDot.classList.add('connected');
      els.connectionText.textContent = 'Live';
      reconnectDelay = 2000;
    };

    ws.onclose = () => {
      els.connectionDot.classList.remove('connected');
      els.connectionText.textContent = 'Reconnecting...';
      setTimeout(connectWS, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 1.5, 30000);
    };

    ws.onerror = () => ws.close();

    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'update') {
        renderUpdate(msg.snapshot, msg.moodResult);
      }
      if (msg.type === 'now-playing') {
        renderNowPlaying(msg.track);
      }
    };
  }

  function renderUpdate(snapshot, moodResult) {
    if (!moodResult || !moodResult.config) return;
    const { config, value, mood } = moodResult;
    currentMood = mood;

    // Mood display
    els.moodEmoji.textContent = config.emoji;
    els.moodLabel.textContent = config.label;
    els.moodLabel.style.color = config.color;
    els.rageScoreText.textContent = 'Rage Score: ' + snapshot.rageScore;

    // Mood bar
    els.moodBarIndicator.style.left = value + '%';
    els.moodBarIndicator.style.borderColor = config.color;

    // Mood card class
    els.moodCard.className = 'card mood-card mood-' + mood;

    // Typing card mood class (changes border glow)
    typingCard.className = 'card typing-card mood-' + mood;

    // Speed gauge
    drawGauge(snapshot.wpm);
    els.wpmValue.textContent = snapshot.wpm;

    // Accuracy ring
    const acc = snapshot.accuracy / 100;
    const offset = circumference * (1 - acc);
    els.accuracyCircle.setAttribute('stroke-dashoffset', offset);
    els.accuracyValue.textContent = snapshot.accuracy + '%';

    // Accuracy color
    if (snapshot.accuracy < 70) {
      els.accuracyCircle.setAttribute('stroke', '#ef4444');
    } else if (snapshot.accuracy < 85) {
      els.accuracyCircle.setAttribute('stroke', '#fb923c');
    } else {
      els.accuracyCircle.setAttribute('stroke', '#4ade80');
    }

    // Stats grid
    els.statTotalKeys.textContent = snapshot.totalKeys.toLocaleString();
    els.statBackspaces.textContent = snapshot.backspaces.toLocaleString();
    els.statBsRate.textContent = snapshot.backspaceRate + '%';
    els.statWords.textContent = snapshot.wordCount.toLocaleString();
    els.statChars.textContent = snapshot.charCount.toLocaleString();
    els.statBurst.textContent = snapshot.burstSpeed;
    els.statRage.textContent = snapshot.rageScore;
    els.statSession.textContent = snapshot.sessionTime;
  }

  function renderNowPlaying(track) {
    if (track && track.name) {
      els.npTrackName.textContent = track.name;
      els.npTrackArtist.textContent = track.artist || '';
      if (track.albumArt) {
        els.npAlbumArt.src = track.albumArt;
        els.npAlbumArt.classList.add('visible');
      }
      if (track.duration > 0) {
        els.npProgressFill.style.width = ((track.progress / track.duration) * 100) + '%';
      }
    }
  }

  function drawGauge(wpm) {
    const w = els.speedGauge.width;
    const h = els.speedGauge.height;
    const cx = w / 2;
    const cy = h - 5;
    const radius = 90;
    const maxWpm = 150;
    const ratio = Math.min(wpm / maxWpm, 1);

    ctx.clearRect(0, 0, w, h);

    // Background arc
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, 0, false);
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Colored arc
    if (ratio > 0) {
      const endAngle = Math.PI + (Math.PI * ratio);
      const grad = ctx.createLinearGradient(cx - radius, cy, cx + radius, cy);
      grad.addColorStop(0, '#4ade80');
      grad.addColorStop(0.4, '#60a5fa');
      grad.addColorStop(0.7, '#fb923c');
      grad.addColorStop(1, '#ef4444');

      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI, endAngle, false);
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.strokeStyle = grad;
      ctx.stroke();
    }

    // Needle
    const needleAngle = Math.PI + (Math.PI * ratio);
    const nl = radius - 22;
    const nx = cx + nl * Math.cos(needleAngle);
    const ny = cy + nl * Math.sin(needleAngle);

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(nx, ny);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.stroke();

    // Center dot
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();

    // Labels
    ctx.fillStyle = '#64748b';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('0', cx - radius + 5, cy + 16);
    ctx.fillText('150', cx + radius - 5, cy + 16);
    ctx.fillText('75', cx, cy - radius + 8);
  }

  async function checkSpotify() {
    try {
      const res = await fetch('/api/spotify-status');
      const data = await res.json();
      if (data.connected) showSpotifyConnected();
    } catch (e) {}
  }

  function showSpotifyConnected() {
    els.spotifyDisconnected.style.display = 'none';
    els.spotifyConnected.style.display = 'block';

    // Start polling now playing
    setInterval(async () => {
      try {
        const res = await fetch('/now-playing');
        const track = await res.json();
        if (track) renderNowPlaying(track);
      } catch (e) {}
    }, 5000);
  }

  // Show a message under the button
  function showSpotifyMessage(msg, isError = false) {
    let msgEl = document.getElementById('spotify-message');
    if (!msgEl) {
      msgEl = document.createElement('div');
      msgEl.id = 'spotify-message';
      msgEl.style.marginTop = '12px';
      msgEl.style.padding = '12px';
      msgEl.style.borderRadius = '8px';
      msgEl.style.fontSize = '13px';
      els.moodPlayBtn.parentNode.appendChild(msgEl);
    }
    msgEl.textContent = msg;
    msgEl.style.background = isError ? 'rgba(239, 68, 68, 0.1)' : 'rgba(74, 222, 128, 0.1)';
    msgEl.style.color = isError ? '#fca5a5' : '#86efac';
    msgEl.style.border = '1px solid ' + (isError ? 'rgba(239, 68, 68, 0.3)' : 'rgba(74, 222, 128, 0.3)');
  }

  // Mood play button
  els.moodPlayBtn.addEventListener('click', async () => {
    els.moodPlayBtn.textContent = 'Finding music...';
    els.moodPlayBtn.disabled = true;

    try {
      const res = await fetch('/recommend/' + currentMood);
      const data = await res.json();

      if (!data.tracks || data.tracks.length === 0) {
        showSpotifyMessage('No tracks found for this mood. Try again!', true);
        els.moodPlayBtn.textContent = 'Play Mood Music';
        els.moodPlayBtn.disabled = false;
        return;
      }

      const track = data.tracks[Math.floor(Math.random() * data.tracks.length)];
      const playRes = await fetch('/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri: track.uri })
      });
      const playData = await playRes.json();

      if (!playRes.ok) {
        showSpotifyMessage(playData.message || 'Playback failed. Try again.', true);
        els.moodPlayBtn.textContent = 'Play Mood Music';
        els.moodPlayBtn.disabled = false;
        return;
      }

      showSpotifyMessage(`Now playing: ${track.name} by ${track.artists.map(a => a.name).join(', ')}`);
      els.moodPlayBtn.textContent = 'Playing!';
      setTimeout(() => {
        els.moodPlayBtn.textContent = 'Play Mood Music';
        els.moodPlayBtn.disabled = false;
      }, 2000);

      // Refresh now playing after a delay
      setTimeout(async () => {
        try {
          const r = await fetch('/now-playing');
          const t = await r.json();
          if (t) renderNowPlaying(t);
        } catch (e) {}
      }, 1500);
    } catch (e) {
      showSpotifyMessage('Error: ' + e.message, true);
      els.moodPlayBtn.textContent = 'Play Mood Music';
      els.moodPlayBtn.disabled = false;
    }
  });
})();
