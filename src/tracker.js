// Global Typing Tracker
// Receives key NAME strings from node-global-key-listener (e.g., "A", "BACKSPACE", "SPACE")

const MODIFIERS = new Set([
  'LEFT SHIFT', 'RIGHT SHIFT', 'LEFT CTRL', 'RIGHT CTRL',
  'LEFT ALT', 'RIGHT ALT', 'LEFT META', 'RIGHT META',
  'CAPS LOCK', 'TAB', 'ESCAPE', 'PRINT SCREEN', 'SCROLL LOCK',
  'PAUSE BREAK', 'NUM LOCK', 'INSERT', 'HOME', 'END',
  'PAGE UP', 'PAGE DOWN', 'UP', 'DOWN', 'LEFT', 'RIGHT',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9',
  'F10', 'F11', 'F12'
]);

const WORD_SEPARATORS = new Set(['SPACE', 'RETURN', 'ENTER']);
const BACKSPACE_KEYS = new Set(['BACKSPACE', 'DELETE']);

class TypingTracker {
  constructor() {
    this.keyTimestamps = [];      // all printable key timestamps (sliding window)
    this.recentKeys = [];         // { name, time } for last 10 seconds
    this.totalKeys = 0;
    this.backspaces = 0;
    this.charKeys = 0;
    this.wordCount = 0;
    this.charCount = 0;
    this.typos = 0;               // char followed quickly by backspace
    this.lastKeyName = '';
    this.lastKeyTime = 0;
    this.lastPrintableTime = 0;
    this.sessionStart = Date.now();
    this.capsLockPresses = 0;

    // Computed metrics
    this.wpm = 0;
    this.accuracy = 100;
    this.burstSpeed = 0;
    this.backspaceRate = 0;
    this.rageScore = 0;
  }

  recordKey(keyName) {
    if (!keyName) return;
    const name = keyName.toUpperCase().trim();
    const now = Date.now();

    this.totalKeys++;
    this.lastKeyTime = now;

    // Push to recent keys buffer
    this.recentKeys.push({ name, time: now });
    this._pruneRecentKeys(now);

    if (name === 'CAPS LOCK') {
      this.capsLockPresses++;
    }

    if (BACKSPACE_KEYS.has(name)) {
      this.backspaces++;
      // Typo detection: if last key was printable and within 800ms
      if (this.lastPrintableTime && (now - this.lastPrintableTime < 800)) {
        this.typos++;
      }
    } else if (WORD_SEPARATORS.has(name)) {
      this.wordCount++;
      this.charKeys++;
      this.charCount++;
      this.keyTimestamps.push(now);
    } else if (!MODIFIERS.has(name)) {
      // Printable key
      this.charKeys++;
      this.charCount++;
      this.lastPrintableTime = now;
      this.keyTimestamps.push(now);
    }

    this.lastKeyName = name;
    this._computeMetrics(now);
  }

  _pruneRecentKeys(now) {
    // Keep last 10 seconds
    this.recentKeys = this.recentKeys.filter(k => now - k.time < 10000);
    // Prune key timestamps to 10s window
    this.keyTimestamps = this.keyTimestamps.filter(t => now - t < 10000);
  }

  _computeMetrics(now) {
    // WPM: chars in 10s window / 5 (word length) * 6 (scale to 60s)
    const charsInWindow = this.keyTimestamps.length;
    this.wpm = Math.min(200, Math.round((charsInWindow / 5) * 6));

    // Accuracy: printable keys / total keys
    if (this.totalKeys > 10) {
      this.accuracy = Math.round((this.charKeys / this.totalKeys) * 100);
    }

    // Burst speed: max keys in any 2-second sub-window of recent keys
    const recentPrintable = this.recentKeys.filter(
      k => !MODIFIERS.has(k.name) && !BACKSPACE_KEYS.has(k.name) && now - k.time < 5000
    );
    if (recentPrintable.length >= 2) {
      let maxBurst = 0;
      for (let i = 0; i < recentPrintable.length; i++) {
        const windowEnd = recentPrintable[i].time + 2000;
        let count = 0;
        for (let j = i; j < recentPrintable.length && recentPrintable[j].time <= windowEnd; j++) {
          count++;
        }
        maxBurst = Math.max(maxBurst, count);
      }
      this.burstSpeed = (maxBurst / 2) * 60 / 5; // convert to WPM-like
    } else {
      this.burstSpeed = 0;
    }

    // Backspace rate: backspaces in last 5 seconds / total keys in last 5 seconds
    const recent5s = this.recentKeys.filter(k => now - k.time < 5000);
    const recentBackspaces = recent5s.filter(k => BACKSPACE_KEYS.has(k.name)).length;
    this.backspaceRate = recent5s.length > 0 ? recentBackspaces / recent5s.length : 0;

    // Rage score (0-100)
    this._computeRageScore();
  }

  _computeRageScore() {
    let score = 0;

    // High WPM = frantic typing
    if (this.wpm > 80) score += Math.min((this.wpm - 80) * 0.4, 20);

    // Low accuracy = frustration
    if (this.accuracy < 90) score += Math.min((90 - this.accuracy) * 1.5, 25);
    if (this.accuracy < 70) score += 10;

    // High backspace rate = rage deleting
    if (this.backspaceRate > 0.15) score += Math.min(this.backspaceRate * 80, 30);
    if (this.backspaceRate > 0.4) score += 15;

    // Burst speed spikes
    if (this.burstSpeed > 100) score += Math.min((this.burstSpeed - 100) * 0.2, 15);

    // Caps lock spam
    if (this.capsLockPresses > 3) score += Math.min(this.capsLockPresses * 2, 10);

    this.rageScore = Math.min(Math.round(score), 100);
  }

  getSnapshot() {
    const elapsed = Math.floor((Date.now() - this.sessionStart) / 1000);
    const mins = Math.floor(elapsed / 60);
    const secs = elapsed % 60;

    return {
      wpm: this.wpm,
      accuracy: this.accuracy,
      burstSpeed: Math.round(this.burstSpeed),
      backspaceRate: Math.round(this.backspaceRate * 100),
      rageScore: this.rageScore,
      totalKeys: this.totalKeys,
      backspaces: this.backspaces,
      charCount: this.charCount,
      wordCount: this.wordCount,
      sessionTime: `${mins}:${secs.toString().padStart(2, '0')}`
    };
  }
}

module.exports = { TypingTracker };
