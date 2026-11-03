import { describe, expect, it } from 'vitest';
import { googleCalendarEventDocId } from './googleCalendar.js';

describe('googleCalendarEventDocId', () => {
  it('namespaces event documents by user to prevent cross-user overwrites', () => {
    const userA = googleCalendarEventDocId('userA', 'primary', 'event-1');
    const userB = googleCalendarEventDocId('userB', 'primary', 'event-1');
    expect(userA).toBe('userA__primary__event-1');
    expect(userB).toBe('userB__primary__event-1');
    expect(userA).not.toBe(userB);
  });

  it('sanitizes unsafe calendar and event id characters', () => {
    expect(googleCalendarEventDocId('uid', 'cal/id', 'ev@1')).toBe('uid__cal_id__ev_1');
  });
});
