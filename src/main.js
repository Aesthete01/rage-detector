require('dotenv').config();
const { execSync } = require('child_process');
const { TypingTracker } = require('./tracker');
const { MoodEngine } = require('./mood');
const { startServer } = require('./server');

const tracker = new TypingTracker();
const moodEngine = new MoodEngine();

// Shared state accessible by web dashboard
const sharedState = {
  snapshot: null,
  moodResult: null,
  nowPlaying: null
};

// Start Express + WebSocket server (also handles browser keystroke capture)
const server = startServer(sharedState, tracker);

// Check if global key listener can work on this system
let globalListenerActive = false;

function canUseGlobalListener() {
  // On Windows, it works out of the box
  if (process.platform === 'win32') return true;
  // On macOS, it works (may need accessibility permissions)
  if (process.platform === 'darwin') return true;
  // On Linux, needs pkexec or kdesudo, or running as root
  if (process.getuid && process.getuid() === 0) return true;
  try {
    execSync('which pkexec', { stdio: 'ignore' });
    return true;
  } catch (e) {}
  try {
    execSync('which kdesudo', { stdio: 'ignore' });
    return true;
  } catch (e) {}
  return false;
}

if (canUseGlobalListener()) {
  try {
    const { GlobalKeyboardListener } = require('node-global-key-listener');
    const keyListener = new GlobalKeyboardListener();

    keyListener.addListener((e) => {
      if (e.state === 'DOWN') {
        tracker.recordKey(e.name);
      }
    });

    globalListenerActive = true;

    process.on('SIGINT', () => {
      keyListener.kill();
      shutdown();
    });
  } catch (err) {
    globalListenerActive = false;
    process.on('SIGINT', shutdown);
  }
} else {
  process.on('SIGINT', shutdown);
}

console.log('');
console.log('  ======================================');
console.log('       RAGE DETECTOR is running!');
console.log('  ======================================');
console.log('');
if (globalListenerActive) {
  console.log('  Mode: SYSTEM-WIDE (tracking all apps)');
} else {
  console.log('  Mode: BROWSER (type in the dashboard)');
  console.log('');
  console.log('  Tip: To enable system-wide tracking:');
  console.log('    sudo apt install policykit-1 && sudo npm start');
}
console.log('');
console.log('  Dashboard:  http://127.0.0.1:' + (process.env.PORT || 3456));
console.log('  Spotify:    http://127.0.0.1:' + (process.env.PORT || 3456) + '/login');
console.log('');
console.log('  Press Ctrl+C to stop.');
console.log('');

// Main update loop - 5 times per second
let lastMoodForSpotify = null;
let moodChangeTimeout = null;

setInterval(() => {
  const snapshot = tracker.getSnapshot();
  const moodResult = moodEngine.update(snapshot);

  sharedState.snapshot = snapshot;
  sharedState.moodResult = moodResult;

  // Broadcast to web dashboard via WebSocket
  if (server.broadcast) {
    server.broadcast(JSON.stringify({ type: 'update', snapshot, moodResult }));
  }

  // Auto-play Spotify on mood change (debounced 3s)
  if (moodResult.changed && moodResult.mood !== lastMoodForSpotify) {
    if (moodChangeTimeout) clearTimeout(moodChangeTimeout);
    moodChangeTimeout = setTimeout(() => {
      lastMoodForSpotify = moodResult.mood;
      if (server.autoPlayMood) {
        server.autoPlayMood(moodResult.mood).then(track => {
          if (track) {
            console.log(`  Mood: ${moodResult.mood.toUpperCase()} -> Now playing: ${track.name}`);
          }
        });
      }
    }, 3000);
  }

  // Terminal status line
  const moodColors = { chill: '\x1b[32m', focused: '\x1b[34m', frustrated: '\x1b[33m', rage: '\x1b[31m' };
  const color = moodColors[moodResult.mood] || '';
  const reset = '\x1b[0m';
  process.stdout.write(
    `\r  ${color}${moodResult.config.emoji} ${moodResult.config.label.padEnd(12)}${reset} | ` +
    `WPM: ${String(snapshot.wpm).padStart(3)} | ` +
    `Accuracy: ${String(snapshot.accuracy).padStart(3)}% | ` +
    `Rage: ${String(snapshot.rageScore).padStart(3)} | ` +
    `Keys: ${snapshot.totalKeys}   `
  );
}, 200);

// Idle decay
setInterval(() => {
  if (Date.now() - tracker.lastKeyTime > 5000) {
    moodEngine.decay();
  }
}, 1000);

function shutdown() {
  console.log('\n\n  Rage Detector stopped. Stay chill!');
  if (server.close) server.close();
  process.exit(0);
}
