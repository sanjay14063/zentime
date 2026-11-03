import { describe, expect, it } from 'vitest';
import {
  calculatePriority,
  getPriorityBand,
  getPriorityLabel,
  getUserPriorityLabel,
  normalizeUserPriority,
} from './priorityEngine.js';

describe('priorityEngine user priority', () => {
  it('normalizes numeric priority', () => {
    expect(normalizeUserPriority(5)).toBe(5);
    expect(normalizeUserPriority('4')).toBe(4);
    expect(normalizeUserPriority(0)).toBe(1);
    expect(normalizeUserPriority(99)).toBe(5);
  });

  it('normalizes legacy string priorities', () => {
    expect(normalizeUserPriority('high')).toBe(4);
    expect(normalizeUserPriority('medium')).toBe(3);
    expect(normalizeUserPriority('critical')).toBe(5);
  });

  it('falls back for invalid values', () => {
    expect(normalizeUserPriority('not-a-priority')).toBe(3);
    expect(normalizeUserPriority(null)).toBe(3);
  });

  it('maps user priority 5 to Critical label', () => {
    expect(getUserPriorityLabel(5)).toBe('Critical');
    expect(getUserPriorityLabel(4)).toBe('High');
    expect(getUserPriorityLabel(3)).toBe('Medium');
    expect(getUserPriorityLabel(2)).toBe('Low');
    expect(getUserPriorityLabel(1)).toBe('Background');
  });

  it('maps computed scores separately from user priority', () => {
    expect(getPriorityLabel(50)).toBe('Medium');
    expect(getPriorityLabel(90)).toBe('Critical');
    expect(getUserPriorityLabel(5)).toBe('Critical');
  });

  it('collapses engine scores to Low, Medium, or High', () => {
    expect(getPriorityBand(0)).toBe('Low');
    expect(getPriorityBand(24)).toBe('Low');
    expect(getPriorityBand(25)).toBe('Low');
    expect(getPriorityBand(44)).toBe('Low');
    expect(getPriorityBand(45)).toBe('Medium');
    expect(getPriorityBand(67)).toBe('Medium');
    expect(getPriorityBand(68)).toBe('High');
    expect(getPriorityBand(84)).toBe('High');
    expect(getPriorityBand(85)).toBe('High');
    expect(getPriorityBand(100)).toBe('High');
  });

  it('includes user priority in calculatePriority importance factor', () => {
    const low = calculatePriority(
      { id: 'a', title: 'Low', priority: 1 },
      { currentEnergy: 'medium', currentTime: new Date(), projects: new Map(), recentSessions: [] }
    );
    const high = calculatePriority(
      { id: 'b', title: 'High', priority: 5 },
      { currentEnergy: 'medium', currentTime: new Date(), projects: new Map(), recentSessions: [] }
    );

    expect(high.priorityScore).toBeGreaterThan(low.priorityScore);
    const lowImportance = low.factors.find((f) => f.name === 'importance')?.score;
    const highImportance = high.factors.find((f) => f.name === 'importance')?.score;
    expect(highImportance).toBe(100);
    expect(lowImportance).toBe(20);
  });
});
