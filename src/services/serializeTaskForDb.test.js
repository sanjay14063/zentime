import { describe, expect, it } from 'vitest';
import { serializeTaskForDb } from './normalization.js';

describe('serializeTaskForDb ownership', () => {
  it('writes the authenticated UID and ignores task.userId', () => {
    const payload = serializeTaskForDb(
      { title: 'Ship gate', userId: 'client-supplied-uid' },
      'auth-uid-123',
    );
    expect(payload.userId).toBe('auth-uid-123');
    expect(payload.title).toBe('Ship gate');
  });

  it('persists soft-delete fields', () => {
    const payload = serializeTaskForDb(
      { title: 'Removed', deleted: true, deletedAt: '2026-09-11T00:00:00.000Z' },
      'auth-uid-123',
    );
    expect(payload.deleted).toBe(true);
    expect(payload.deletedAt).toBe('2026-09-11T00:00:00.000Z');
  });

  it('fails closed when the authenticated UID is missing', () => {
    expect(() => serializeTaskForDb({ title: 'No owner', userId: 'spoof' })).toThrow(
      'Authenticated user id is required to save a task.',
    );
    expect(() => serializeTaskForDb({ title: 'No owner', userId: 'spoof' }, '')).toThrow(
      'Authenticated user id is required to save a task.',
    );
    expect(() => serializeTaskForDb({ title: 'No owner' }, '   ')).toThrow(
      'Authenticated user id is required to save a task.',
    );
  });
});
