import { describe, expect, it } from 'vitest';
import {
  blockAllowsExecutionActions,
  classifyLegacyBlock,
  isExecutableTaskBlock,
  isSleepBlock,
} from './blockSemantics.js';

describe('blockSemantics', () => {
  it('identifies executable task blocks', () => {
    expect(isExecutableTaskBlock({ type: 'TASK', taskId: 't1' })).toBe(true);
    expect(isExecutableTaskBlock({ type: 'scheduled', taskId: 't1', sourceType: 'task' })).toBe(true);
    expect(isExecutableTaskBlock({ type: 'scheduled', sourceType: 'commitment' })).toBe(false);
  });

  it('identifies sleep blocks', () => {
    expect(isSleepBlock({ category: 'sleep', name: 'Sleep' })).toBe(true);
    expect(isSleepBlock({ name: 'Sleep (cont.)' })).toBe(true);
    expect(isSleepBlock({ name: 'Gym', category: 'gym' })).toBe(false);
  });

  it('denies execution actions for sleep and commitments', () => {
    expect(blockAllowsExecutionActions({ type: 'scheduled', category: 'sleep', name: 'Sleep' })).toBe(false);
    expect(blockAllowsExecutionActions({ type: 'scheduled', sourceType: 'commitment' })).toBe(false);
    expect(blockAllowsExecutionActions({ type: 'TASK', taskId: 'a' })).toBe(true);
  });

  it('classifies legacy blocks', () => {
    expect(classifyLegacyBlock({ type: 'scheduled', taskId: 'a' })).toBe('task');
    expect(classifyLegacyBlock({ type: 'scheduled', category: 'sleep', name: 'Sleep' })).toBe('sleep');
    expect(classifyLegacyBlock({ type: 'recovery' })).toBe('recovery');
  });
});
