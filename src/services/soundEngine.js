/**
 * Timer sounds that remain audible in a background tab or installed PWA.
 *
 * Web Audio oscillators are suspended when the page is hidden. HTMLAudio
 * elements primed on Start, plus a near-silent keep-alive while a session
 * is running, keep the media session active so the completion chime can play.
 * OS notifications (optional, requested on Start) cover the case where the
 * user has left the app entirely.
 */

const THEME_GAIN = {
  mild: 0.35,
  moderate: 0.55,
  loud: 0.85,
};

const SAMPLE_RATE = 22050;

let audioContext = null;
/** @type {HTMLAudioElement | null} */
let focusChime = null;
/** @type {HTMLAudioElement | null} */
let breakChime = null;
/** @type {HTMLAudioElement | null} */
let keepAlive = null;
let mediaReady = false;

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

function writeString(view, offset, value) {
  for (let i = 0; i < value.length; i += 1) {
    view.setUint8(offset + i, value.charCodeAt(i));
  }
}

export function encodePcmWav(samples, sampleRate = SAMPLE_RATE) {
  const count = samples.length;
  const buffer = new ArrayBuffer(44 + count * 2);
  const view = new DataView(buffer);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + count * 2, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, count * 2, true);
  let offset = 44;
  for (let i = 0; i < count; i += 1) {
    const clipped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function synthChime(notes, lengthSeconds = 0.72) {
  const total = Math.ceil(SAMPLE_RATE * lengthSeconds);
  const samples = new Float32Array(total);
  notes.forEach(({ frequency, start, duration, amplitude }) => {
    const from = Math.floor(start * SAMPLE_RATE);
    const count = Math.floor(duration * SAMPLE_RATE);
    for (let i = 0; i < count && from + i < total; i += 1) {
      const envelope = Math.exp(-3.2 * (i / count));
      samples[from + i] += amplitude * envelope * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
    }
  });
  return samples;
}

function synthKeepAlive() {
  const total = SAMPLE_RATE;
  const samples = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    samples[i] = Math.sin((2 * Math.PI * 18 * i) / SAMPLE_RATE) * 0.0008;
  }
  return samples;
}

function createAudio(samples) {
  if (typeof Audio === 'undefined' || typeof URL === 'undefined') return null;
  const url = URL.createObjectURL(encodePcmWav(samples));
  const el = new Audio(url);
  el.preload = 'auto';
  el.setAttribute('playsinline', 'true');
  return el;
}

function ensureMediaElements() {
  if (typeof window === 'undefined' || mediaReady) return;
  focusChime = createAudio(synthChime([
    { frequency: 523, start: 0, duration: 0.22, amplitude: 0.42 },
    { frequency: 659, start: 0.14, duration: 0.24, amplitude: 0.32 },
    { frequency: 784, start: 0.28, duration: 0.32, amplitude: 0.24 },
  ]));
  breakChime = createAudio(synthChime([
    { frequency: 392, start: 0, duration: 0.22, amplitude: 0.38 },
    { frequency: 494, start: 0.12, duration: 0.28, amplitude: 0.28 },
  ], 0.55));
  keepAlive = createAudio(synthKeepAlive());
  if (keepAlive) {
    keepAlive.loop = true;
  }
  mediaReady = true;
}

async function primeElement(el) {
  if (!el) return;
  const previous = el.volume;
  el.volume = 0.001;
  try {
    await el.play();
    el.pause();
    el.currentTime = 0;
  } catch {
    // Still locked; a later Start gesture will retry.
  } finally {
    el.volume = previous;
  }
}

const playTone = ({
  frequency = 440,
  duration = 0.12,
  type = 'sine',
  volume = 0.4,
  theme = 'moderate',
  delay = 0,
} = {}) => {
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

  const now = ctx.currentTime + Math.max(0, delay);
  gain.gain.setValueAtTime(gainValue, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
};

function playHtmlChime(el, volume = 0.4, theme = 'moderate') {
  if (!el) return;
  const themeMul = THEME_GAIN[theme] ?? THEME_GAIN.moderate;
  el.volume = Math.min(1, Math.max(0.05, volume * themeMul));
  try {
    el.pause();
    el.currentTime = 0;
  } catch {
    // Some browsers throw if currentTime is set before metadata.
  }
  const play = el.play();
  if (play && typeof play.catch === 'function') {
    play.catch(() => {});
  }
}

export async function unlockAudio() {
  ensureMediaElements();
  const ctx = getContext();
  if (ctx?.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Ignore; HTML audio may still work.
    }
  }
  await Promise.all([
    primeElement(focusChime),
    primeElement(breakChime),
    primeElement(keepAlive),
  ]);
  return (ctx?.state === 'running') || Boolean(focusChime);
}

export function startSessionAudioKeepAlive() {
  ensureMediaElements();
  if (!keepAlive) return;
  keepAlive.loop = true;
  keepAlive.volume = 0.001;
  const play = keepAlive.play();
  if (play && typeof play.catch === 'function') {
    play.catch(() => {});
  }
}

export function stopSessionAudioKeepAlive() {
  if (!keepAlive) return;
  try {
    keepAlive.pause();
    keepAlive.currentTime = 0;
  } catch {
    // Ignore.
  }
}

export function requestTimerAlertPermission() {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'default') return;
  try {
    const result = Notification.requestPermission();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Permission APIs are optional.
  }
}

export async function notifyTimerComplete(title, body) {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;
  const hidden = typeof document !== 'undefined' && document.visibilityState !== 'visible';
  if (!hidden) return false;

  const options = {
    body,
    silent: false,
    tag: 'zentime-pomodoro-complete',
    renotify: true,
    icon: '/icons/icon-192.png',
  };

  try {
    const registration = await navigator.serviceWorker?.ready;
    if (registration?.showNotification) {
      await registration.showNotification(title, options);
      return true;
    }
  } catch {
    // Fall through to page Notification.
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export const SOUND_EVENTS = {
  CLICK: 'click',
  TIMER_START: 'timer_start',
  TIMER_END: 'timer_end',
  SESSION_COMPLETE: 'session_complete',
  FOCUS_COMPLETE: 'focus_complete',
  BREAK_COMPLETE: 'break_complete',
  SUCCESS: 'success',
  CHECKLIST_COMPLETE: 'checklist_complete',
};

export const playSound = (event, options = {}) => {
  const { enabled = true, volume = 0.4, theme = 'moderate' } = options;
  if (!enabled) return;

  const base = { volume, theme };
  ensureMediaElements();

  switch (event) {
    case SOUND_EVENTS.CLICK:
      playTone({ ...base, frequency: 520, duration: 0.05, type: 'triangle' });
      break;
    case SOUND_EVENTS.TIMER_START:
      playTone({ ...base, frequency: 392, duration: 0.1 });
      break;
    case SOUND_EVENTS.TIMER_END:
    case SOUND_EVENTS.BREAK_COMPLETE:
      if (breakChime) {
        playHtmlChime(breakChime, volume, theme);
        break;
      }
      playTone({ ...base, frequency: 392, duration: 0.16, type: 'sine' });
      playTone({ ...base, frequency: 494, duration: 0.2, volume: volume * 0.7, delay: 0.12 });
      break;
    case SOUND_EVENTS.SESSION_COMPLETE:
    case SOUND_EVENTS.FOCUS_COMPLETE:
      if (focusChime) {
        playHtmlChime(focusChime, volume, theme);
        break;
      }
      playTone({ ...base, frequency: 523, duration: 0.16 });
      playTone({ ...base, frequency: 659, duration: 0.2, volume: volume * 0.75, delay: 0.14 });
      playTone({ ...base, frequency: 784, duration: 0.24, volume: volume * 0.55, delay: 0.28 });
      break;
    case SOUND_EVENTS.SUCCESS:
      playTone({ ...base, frequency: 587, duration: 0.1 });
      break;
    case SOUND_EVENTS.CHECKLIST_COMPLETE:
      playTone({ ...base, frequency: 880, duration: 0.055, type: 'sine', volume: volume * 0.32 });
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
