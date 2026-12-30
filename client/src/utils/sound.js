const CHIME_DEDUP_MS = 450;
let lastChimeVariant = '';
let lastChimeAt = 0;

export function resetAlertChimeCooldown() {
  lastChimeVariant = '';
  lastChimeAt = 0;
}

/**
 * Play a short subtle chime via Web Audio API for live staff alerts.
 * Deduplicates identical rapid chimes within 450ms and fails silently if
 * browser autoplay is blocked before user interaction.
 */
export function playAlertChime(variant = 'info') {
  const now = Date.now();
  if (lastChimeVariant === variant && now - lastChimeAt < CHIME_DEDUP_MS) {
    return false;
  }
  lastChimeVariant = variant;
  lastChimeAt = now;

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    const freq = variant === 'ready' ? 880 : variant === 'urgent' ? 740 : 620;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (variant === 'ready') {
      osc.frequency.setValueAtTime(1046, ctx.currentTime + 0.12);
    }

    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
    return true;
  } catch {
    // Autoplay or audio device unavailable — ignore safely
    return false;
  }
}
