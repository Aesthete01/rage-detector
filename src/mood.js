// Mood Detection Engine
// Maps rage score to mood tiers with smoothing, hysteresis, and decay

const MOODS = {
  chill:      { min: 0,  max: 25, emoji: '\u{1F60C}', color: '#4ade80', label: 'Chill' },
  focused:    { min: 25, max: 50, emoji: '\u{1F3AF}', color: '#60a5fa', label: 'Focused' },
  frustrated: { min: 50, max: 75, emoji: '\u{1F624}', color: '#fb923c', label: 'Frustrated' },
  rage:       { min: 75, max: 100, emoji: '\u{1F525}', color: '#ef4444', label: 'RAGE' }
};

class MoodEngine {
  constructor() {
    this.currentMood = 'chill';
    this.smoothedValue = 0;
    this.alpha = 0.25;         // smoothing factor
    this.hysteresis = 5;       // points past boundary before switching
  }

  update(snapshot) {
    // Exponential smoothing on rage score
    this.smoothedValue = this.alpha * snapshot.rageScore + (1 - this.alpha) * this.smoothedValue;
    this.smoothedValue = Math.max(0, Math.min(100, this.smoothedValue));

    const prevMood = this.currentMood;
    this.currentMood = this._classifyMood(this.smoothedValue, prevMood);
    const changed = prevMood !== this.currentMood;

    return {
      mood: this.currentMood,
      value: Math.round(this.smoothedValue),
      changed,
      config: MOODS[this.currentMood]
    };
  }

  _classifyMood(value, current) {
    // Apply hysteresis: only change if value is past boundary + buffer
    const h = this.hysteresis;

    if (current === 'chill') {
      if (value > 25 + h) return value > 50 + h ? (value > 75 + h ? 'rage' : 'frustrated') : 'focused';
      return 'chill';
    }
    if (current === 'focused') {
      if (value < 25 - h) return 'chill';
      if (value > 50 + h) return value > 75 + h ? 'rage' : 'frustrated';
      return 'focused';
    }
    if (current === 'frustrated') {
      if (value < 50 - h) return value < 25 - h ? 'chill' : 'focused';
      if (value > 75 + h) return 'rage';
      return 'frustrated';
    }
    if (current === 'rage') {
      if (value < 75 - h) return value < 50 - h ? (value < 25 - h ? 'chill' : 'focused') : 'frustrated';
      return 'rage';
    }

    // Fallback: simple threshold
    if (value < 25) return 'chill';
    if (value < 50) return 'focused';
    if (value < 75) return 'frustrated';
    return 'rage';
  }

  decay() {
    const prevMood = this.currentMood;
    this.smoothedValue = Math.max(0, this.smoothedValue - 2);
    this.currentMood = this._classifyMood(this.smoothedValue, prevMood);
    return prevMood !== this.currentMood;
  }
}

module.exports = { MoodEngine, MOODS };
