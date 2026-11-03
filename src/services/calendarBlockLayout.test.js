import { describe, expect, it } from 'vitest';
import {
  CALENDAR_MINUTE_HEIGHT_PX,
  blockDurationMinutes,
  computeBlockGeometry,
  formatBlockDuration,
  validateBlockTimes,
} from './calendarBlockLayout.js';

describe('calendarBlockLayout', () => {
  it('computes height strictly from end − start', () => {
    const geometry = computeBlockGeometry(
      { id: 'a', startMinutes: 540, endMinutes: 630 },
      360,
      1380
    );

    expect(geometry).toMatchObject({
      duration: 90,
      top: 180,
      height: 90 * CALENDAR_MINUTE_HEIGHT_PX,
    });
  });

  it('rejects invalid spans', () => {
    expect(validateBlockTimes({ id: 'bad', startMinutes: 600, endMinutes: 600 })).toHaveLength(1);
    expect(validateBlockTimes({ id: 'bad', startMinutes: 700, endMinutes: 600 })).toHaveLength(1);
  });

  it('flags duration field mismatches', () => {
    const errors = validateBlockTimes({
      id: 'x',
      startMinutes: 600,
      endMinutes: 645,
      duration: 60,
    });
    expect(errors.some((e) => e.includes('duration field'))).toBe(true);
  });

  it('formats readable durations', () => {
    expect(formatBlockDuration(45)).toBe('45 min');
    expect(formatBlockDuration(75)).toBe('1h 15m');
    expect(formatBlockDuration(120)).toBe('2h');
  });

  it('derives recovery duration from actual start and end', () => {
    expect(blockDurationMinutes({
      type: 'recovery',
      startMinutes: 12 * 60,
      endMinutes: 12 * 60 + 17,
      duration: 15,
    })).toBe(17);
    expect(blockDurationMinutes({
      sourceType: 'lunch',
      startTime: 13 * 60,
      endTime: 13 * 60 + 45,
    })).toBe(45);
  });
});
