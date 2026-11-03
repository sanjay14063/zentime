import { describe, expect, it, beforeEach } from 'vitest';
import { auth } from '../firebase/config.js';
import {
  dismissAssistantPrompt,
  isAssistantDismissed,
  snoozeAssistantPrompt,
  isAssistantSnoozed,
  assistantBlockKey,
} from './executionAssistantStorage.js';
import { resolveAssistantPrompt } from './executionAssistantEngine.js';

describe('executionAssistantEngine', () => {
  beforeEach(() => {
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      get: () => ({ uid: 'test-user' }),
    });
    const store = new Map();
    globalThis.localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    };
    globalThis.window = globalThis;
  });

  const block = {
    id: 'b1',
    type: 'TASK',
    taskId: 't1',
    dateKey: '2026-08-05',
    startMinutes: 600,
    endMinutes: 660,
    title: 'Complete CAS Forms',
  };

  it('shows a start prompt when a scheduled block begins', () => {
    const prompt = resolveAssistantPrompt({
      currentBlock: block,
      nextBlock: null,
      nowMinutes: 605,
      executionState: {},
      currentTaskId: null,
      interruptible: true,
    });

    expect(prompt?.type).toBe('start');
    expect(prompt?.block.taskId).toBe('t1');
  });

  it('shows a late prompt after 10 minutes without starting', () => {
    const prompt = resolveAssistantPrompt({
      currentBlock: block,
      nextBlock: null,
      nowMinutes: 612,
      executionState: {},
      currentTaskId: null,
      interruptible: true,
    });

    expect(prompt?.type).toBe('late');
    expect(prompt?.minutesLate).toBe(12);
  });

  it('shows an upcoming prompt five minutes before start', () => {
    const prompt = resolveAssistantPrompt({
      currentBlock: null,
      nextBlock: block,
      nowMinutes: 596,
      executionState: {},
      currentTaskId: null,
      interruptible: true,
    });

    expect(prompt?.type).toBe('upcoming');
    expect(prompt?.minutesUntil).toBe(4);
  });

  it('does not interrupt when not interruptible', () => {
    const prompt = resolveAssistantPrompt({
      currentBlock: block,
      nextBlock: null,
      nowMinutes: 605,
      executionState: {},
      interruptible: false,
    });

    expect(prompt).toBeNull();
  });

  it('respects dismiss and snooze storage', () => {
    const key = assistantBlockKey(block);
    dismissAssistantPrompt(key);
    expect(isAssistantDismissed(key)).toBe(true);

    snoozeAssistantPrompt(`${key}-snooze`, 10);
    expect(isAssistantSnoozed(`${key}-snooze`)).toBe(true);
  });
});
