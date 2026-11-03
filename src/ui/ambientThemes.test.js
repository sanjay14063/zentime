import { describe, expect, it } from 'vitest';
import {
  getAmbientSwatch,
  normalizeAmbientPath,
  resolveAmbientThemeKey,
} from './ambientThemes';

describe('ambientThemes', () => {
  it('normalizes trailing slashes', () => {
    expect(normalizeAmbientPath('/tasks/')).toBe('/tasks');
    expect(normalizeAmbientPath('')).toBe('/');
  });

  it('resolves route themes', () => {
    expect(resolveAmbientThemeKey('/')).toBe('home');
    expect(resolveAmbientThemeKey('/tasks')).toBe('tasks');
    expect(resolveAmbientThemeKey('/timetable')).toBe('timetable');
    expect(resolveAmbientThemeKey('/pomodoro')).toBe('pomodoro');
    expect(resolveAmbientThemeKey('/settings/help')).toBe('settings');
    expect(resolveAmbientThemeKey('/unknown')).toBe('default');
  });

  it('returns swatches for dark and light', () => {
    const dark = getAmbientSwatch('home');
    const light = getAmbientSwatch('home', { light: true });
    expect(dark.a).toMatch(/rgba/);
    expect(light.a).toMatch(/rgba/);
    expect(dark.a).not.toBe(light.a);
  });
});
