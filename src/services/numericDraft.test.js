import { describe, expect, it } from 'vitest';
import {
  commitIntegerDraft,
  isAllowedNumericDraft,
  parseIntegerDraft,
  toNumericDraftValue,
} from './numericDraft';

describe('numericDraft', () => {
  it('allows a temporarily empty field instead of forcing 0', () => {
    expect(toNumericDraftValue('')).toBe('');
    expect(toNumericDraftValue(null)).toBe('');
    expect(parseIntegerDraft('').empty).toBe(true);
    expect(parseIntegerDraft('').value).toBeNull();
    expect(parseIntegerDraft('').ok).toBe(false);
  });

  it('lets the user replace 25 with 45 without an intermediate 0', () => {
    expect(isAllowedNumericDraft('')).toBe(true);
    expect(isAllowedNumericDraft('4')).toBe(true);
    expect(isAllowedNumericDraft('45')).toBe(true);
    expect(parseIntegerDraft('45').value).toBe(45);
  });

  it('does not coerce Number("") into a committed 0', () => {
    expect(Number('')).toBe(0);
    expect(parseIntegerDraft('').value).not.toBe(0);
  });

  it('validates on commit rather than every keystroke', () => {
    expect(parseIntegerDraft('2', { min: 5, max: 90 }).ok).toBe(false);
    expect(commitIntegerDraft('25', { min: 5, max: 90 }).ok).toBe(true);
    expect(commitIntegerDraft('', { min: 5, max: 90 }).ok).toBe(false);
    expect(commitIntegerDraft('', { min: 5, max: 90, restoreValue: 25 }).value).toBe(25);
  });
});
