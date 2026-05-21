/**
 * Lightweight Web Audio sounds — calm, non-intrusive.
 */

const THEME_GAIN = {
  mild: 0.35,
  moderate: 0.55,
  loud: 0.85,
};

let audioContext = null;

const getContext = () => {
  if (typeof window === 'undefined') return null;
  if (!audioContext) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioContext = new Ctx();
  }
  if (audioContext.state === 'suspended') {
    audioContext.resume().catch(() => {});
  }
  return audioContext;
};

const playTone = ({ frequency = 440, duration = 0.12, type = 'sine', volume = 0.4, theme = 'moderate' }) => {
  const ctx = getContext();
  if (!ctx) return;

  const themeMul = THEME_GAIN[theme] ?? THEME_GAIN.moderate;
  const gainValue = Math.min(1, Math.max(0, volume * themeMul));

  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();

  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.value = gainValue;

  oscillator.connect(gain);
  gain.connect(ctx.destination);

  const now = ctx.currentTime;
  gain.gain.setValueAtTime(gainValue, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
};

export const SOUND_EVENTS = {
  CLICK: 'click',
  TIMER_START: 'timer_start',
  TIMER_END: 'timer_end',
  SESSION_COMPLETE: 'session_complete',
  SUCCESS: 'success',
};

export const playSound = (event, options = {}) => {
  const { enabled = true, volume = 0.4, theme = 'moderate' } = options;
  if (!enabled) return;

  const base = { volume, theme };

  switch (event) {
    case SOUND_EVENTS.CLICK:
      playTone({ ...base, frequency: 520, duration: 0.05, type: 'triangle' });
      break;
    case SOUND_EVENTS.TIMER_START:
      playTone({ ...base, frequency: 392, duration: 0.1 });
      break;
    case SOUND_EVENTS.TIMER_END:
      playTone({ ...base, frequency: 523, duration: 0.14 });
      playTone({ ...base, frequency: 659, duration: 0.18, volume: volume * 0.7 });
      break;
    case SOUND_EVENTS.SESSION_COMPLETE:
      playTone({ ...base, frequency: 440, duration: 0.12 });
      playTone({ ...base, frequency: 554, duration: 0.16, volume: volume * 0.8 });
      playTone({ ...base, frequency: 659, duration: 0.2, volume: volume * 0.6 });
      break;
    case SOUND_EVENTS.SUCCESS:
      playTone({ ...base, frequency: 587, duration: 0.1 });
      break;
    default:
      playTone({ ...base, frequency: 440, duration: 0.08 });
  }
};

export const attachClickSounds = (options = {}) => {
  if (typeof window === 'undefined') return () => {};

  const handler = (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-sound="off"]')) return;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const btn = target.closest('button, [role="button"], .zen-btn, .control-btn');
    if (btn) playSound(SOUND_EVENTS.CLICK, options);
  };

  document.addEventListener('click', handler, true);
  return () => document.removeEventListener('click', handler, true);
};
