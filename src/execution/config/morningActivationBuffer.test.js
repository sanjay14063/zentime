import { describe, it, expect } from 'vitest';
import {
  DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES,
  MORNING_ACTIVATION_BUFFER_OPTIONS,
  MORNING_ROUTINE_BLOCK_TITLE,
  normalizeMorningActivationBufferMinutes,
  morningActivationBufferSettingLabel,
} from './morningActivationBuffer.js';

describe('morningActivationBuffer', () => {
  it('exposes allowed preset durations', () => {
    expect(MORNING_ACTIVATION_BUFFER_OPTIONS).toEqual([0, 15, 30, 45, 60]);
    expect(DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES).toBe(45);
  });

  it('normalizes preset values', () => {
    expect(normalizeMorningActivationBufferMinutes(0)).toBe(0);
    expect(normalizeMorningActivationBufferMinutes(45)).toBe(45);
    expect(normalizeMorningActivationBufferMinutes('30')).toBe(30);
  });

  it('snaps legacy free-form values to nearest preset', () => {
    expect(normalizeMorningActivationBufferMinutes(40)).toBe(45);
    expect(normalizeMorningActivationBufferMinutes(20)).toBe(15);
  });

  it('labels settings for UI', () => {
    expect(morningActivationBufferSettingLabel(0)).toBe('None');
    expect(morningActivationBufferSettingLabel(45)).toBe('45 minutes');
    expect(MORNING_ROUTINE_BLOCK_TITLE).toBe('Morning Routine');
  });
});
