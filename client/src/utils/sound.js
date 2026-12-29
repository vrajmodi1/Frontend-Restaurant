/**
 * Play a short subtle chime via Web Audio API for live staff alerts.
 * Silently fails if the browser blocks autoplay before user interaction.
 */
export function playAlertChime(variant = 'info') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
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
  } catch {
    // Autoplay or audio device unavailable — ignore safely
  }
}

