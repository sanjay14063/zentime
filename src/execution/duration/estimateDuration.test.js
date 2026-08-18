import { describe, expect, it } from 'vitest';
import {
  analyzeDurationSignals,
  estimateDurationFromTitle,
  formatDurationRangeLabel,
  formatDurationSourceLabel,
  matchDurationCategory,
  matchTokenToKeyword,
  normalizeTitle,
  resolveTaskDurationMeta,
  scoreCategoryMatch,
  tokenizeTitle,
} from './estimateDuration.js';
import { applyDurationCalibration } from './durationCalibration.js';
import { DURATION_CATEGORIES } from './durationRules.js';

describe('normalizeTitle and tokenizeTitle', () => {
  it('normalizes case and punctuation', () => {
    expect(normalizeTitle('Send Research Paper!!!')).toBe('send research paper');
    expect(tokenizeTitle('send research paper')).toEqual(['send', 'research', 'paper']);
  });
});

describe('matchTokenToKeyword', () => {
  it('matches exact and partial tokens', () => {
    expect(matchTokenToKeyword('email', 'email')).toBe('exact');
    expect(matchTokenToKeyword('debugging', 'debug')).toBe('partial');
  });
});

describe('range-based estimates', () => {
  it('estimates Complete CAS forms as 45–60 min with high confidence', () => {
    const result = estimateDurationFromTitle('Complete CAS forms');
    expect(result.minMinutes).toBeGreaterThanOrEqual(45);
    expect(result.maxMinutes).toBeLessThanOrEqual(60);
    expect(result.minutes).toBeGreaterThanOrEqual(45);
    expect(result.minutes).toBeLessThanOrEqual(60);
    expect(result.durationConfidence).toBe('HIGH');
    expect(result.reasoning?.some((line) => line.includes('admin'))).toBe(true);
  });

  it('estimates Fix bugs in Cali app as 90–150 min with medium confidence', () => {
    const result = estimateDurationFromTitle('Fix bugs in Cali app', { projectId: 'proj-1' });
    expect(result.minMinutes).toBeGreaterThanOrEqual(90);
    expect(result.maxMinutes).toBeLessThanOrEqual(150);
    expect(result.minutes).toBeGreaterThanOrEqual(90);
    expect(result.minutes).toBeLessThanOrEqual(150);
    expect(result.durationConfidence).toMatch(/HIGH|MEDIUM/);
    expect(result.ruleId).toBe('programming');
  });

  it('estimates Read Chapter 3 as 30–45 min with high confidence', () => {
    const result = estimateDurationFromTitle('Read Chapter 3');
    expect(result.minMinutes).toBeGreaterThanOrEqual(30);
    expect(result.maxMinutes).toBeLessThanOrEqual(45);
    expect(result.durationConfidence).toBe('HIGH');
    expect(result.ruleId).toBe('reading');
  });

  it('estimates quick email tasks in a low band', () => {
    const result = estimateDurationFromTitle('Reply to email');
    expect(result.maxMinutes).toBeLessThanOrEqual(20);
    expect(result.minutes).toBeLessThanOrEqual(20);
    expect(result.durationSource).toBe('HEURISTIC');
  });

  it('returns a range object with reasoning lines', () => {
    const result = estimateDurationFromTitle('Submit CAS form');
    expect(result.minMinutes).toBeLessThanOrEqual(result.minutes);
    expect(result.maxMinutes).toBeGreaterThanOrEqual(result.minutes);
    expect(result.reasoning?.length).toBeGreaterThan(0);
    expect(result.components?.categoryId).toBeTruthy();
  });

  it('falls back to default range with LOW confidence', () => {
    const result = estimateDurationFromTitle('xyz abc qwerty');
    expect(result.durationSource).toBe('DEFAULT');
    expect(result.durationConfidence).toBe('LOW');
    expect(result.minMinutes).toBeLessThan(result.maxMinutes);
  });

  it('uses meeting duration when provided', () => {
    const result = estimateDurationFromTitle('Team Zoom meeting', { meetingMinutes: 50 });
    expect(result.minutes).toBe(50);
    expect(result.minMinutes).toBe(50);
    expect(result.maxMinutes).toBe(50);
  });
});

describe('multi-signal analysis', () => {
  it('detects verb, category, and object modifiers', () => {
    const signals = analyzeDurationSignals({ title: 'Fix bugs in Cali app', projectId: 'p1' });
    expect(signals.verb?.verb).toBe('fix');
    expect(signals.categoryMatch?.category.id).toBe('programming');
    expect(signals.objectModifiers.length).toBeGreaterThan(0);
    expect(signals.projectContext).toBe(true);
  });

  it('prefers specific categories over broad ones', () => {
    expect(matchDurationCategory('NEET mock exam prep')?.category.id).toBe('exam-prep');
    expect(matchDurationCategory('Debug Python backend feature')?.category.id).toBe('programming');
  });
});

describe('scoreCategoryMatch', () => {
  it('scores phrase matches higher than single tokens', () => {
    const normalized = normalizeTitle('practice test for biology');
    const tokens = tokenizeTitle(normalized);
    const exam = DURATION_CATEGORIES.find((c) => c.id === 'exam-prep');
    const study = DURATION_CATEGORIES.find((c) => c.id === 'study');
    expect(exam).toBeTruthy();
    expect(study).toBeTruthy();

    const examScore = scoreCategoryMatch(normalized, tokens, exam).score;
    const studyScore = scoreCategoryMatch(normalized, tokens, study).score;
    expect(examScore).toBeGreaterThan(studyScore);
  });
});

describe('resolveTaskDurationMeta', () => {
  it('never overrides user-provided duration', () => {
    const result = resolveTaskDurationMeta({
      title: 'Reply to email',
      estimatedDuration: 90,
      durationSource: 'USER',
      durationConfidence: 'HIGH',
    });

    expect(result.minutes).toBe(90);
    expect(result.minMinutes).toBe(90);
    expect(result.maxMinutes).toBe(90);
    expect(result.durationSource).toBe('USER');
  });

  it('estimates when no duration is provided', () => {
    const result = resolveTaskDurationMeta({ title: 'Reply to email' });
    expect(result.maxMinutes).toBeLessThanOrEqual(20);
    expect(result.durationSource).toBe('HEURISTIC');
  });

  it('labels sources for UI', () => {
    expect(formatDurationSourceLabel('DEFAULT')).toBe('Default Estimate');
    expect(formatDurationRangeLabel(45, 60)).toBe('45–60 min');
  });
});

describe('durationCalibration hook', () => {
  it('returns neutral adjustments when no profile exists', () => {
    const adj = applyDurationCalibration(null, 'programming');
    expect(adj.minOffset).toBe(0);
    expect(adj.maxOffset).toBe(0);
  });

  it('applies category offsets when a profile is provided', () => {
    const adj = applyDurationCalibration({
      categoryAdjustments: {
        research: { minOffset: 15, maxOffset: 30, chosenOffset: 20 },
      },
    }, 'research');
    expect(adj.minOffset).toBe(15);
    expect(adj.maxOffset).toBe(30);
    expect(adj.chosenOffset).toBe(20);
  });
});
