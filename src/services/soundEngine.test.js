import { describe, expect, it } from 'vitest';
import { SOUND_EVENTS, playSound, unlockAudio } from './soundEngine.js';

describe('soundEngine', () => {
  it('exposes distinct focus and break completion events', () => {
    expect(SOUND_EVENTS.FOCUS_COMPLETE).toBe('focus_complete');
    expect(SOUND_EVENTS.BREAK_COMPLETE).toBe('break_complete');
    expect(typeof playSound).toBe('function');
    expect(typeof unlockAudio).toBe('function');
  });

  it('encodes a wav blob for html playback', async () => {
    const { encodePcmWav } = await import('./soundEngine.js');
    const blob = encodePcmWav(new Float32Array(8), 22050);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBeGreaterThan(44);
  });

  it('is a no-op when sounds are disabled', () => {
    expect(() => playSound(SOUND_EVENTS.FOCUS_COMPLETE, { enabled: false })).not.toThrow();
    expect(() => playSound(SOUND_EVENTS.BREAK_COMPLETE, { enabled: false })).not.toThrow();
  });
});
