import { describe, expect, it } from 'vitest';
import {
  ESTIMATE_SOURCES,
  buildTaskCompletionMetadata,
  captureEstimateMetadataForTask,
  computeActualDurationMinutes,
  dateKeyAndMinutesToISO,
  mapDurationSourceToEstimateSource,
  migrateTaskExecutionMetadata,
  scheduledPlacementFromBlock,
} from './taskExecutionMetadata.js';

describe('taskExecutionMetadata', () => {
  it('maps engine duration sources to estimate sources', () => {
    expect(mapDurationSourceToEstimateSource('USER')).toBe(ESTIMATE_SOURCES.USER);
    expect(mapDurationSourceToEstimateSource('HEURISTIC')).toBe(ESTIMATE_SOURCES.KEYWORD_LIBRARY);
    expect(mapDurationSourceToEstimateSource('DEFAULT', { ruleId: 'admin' }))
      .toBe(ESTIMATE_SOURCES.CATEGORY_DEFAULT);
    expect(mapDurationSourceToEstimateSource('DEFAULT', { projectContext: true }))
      .toBe(ESTIMATE_SOURCES.PROJECT_DEFAULT);
    expect(mapDurationSourceToEstimateSource('DEFAULT')).toBe(ESTIMATE_SOURCES.FALLBACK);
  });

  it('migrates legacy started_at into actualStart', () => {
    const migrated = migrateTaskExecutionMetadata({
      id: 't1',
      estimatedDuration: 60,
      started_at: '2026-08-05T09:00:00.000Z',
      actualEnd: '2026-08-05T10:12:00.000Z',
      durationSource: 'HEURISTIC',
      durationConfidence: 'MEDIUM',
    });

    expect(migrated.actualStart).toBe('2026-08-05T09:00:00.000Z');
    expect(migrated.actualDuration).toBe(72);
    expect(migrated.estimateSource).toBe(ESTIMATE_SOURCES.KEYWORD_LIBRARY);
    expect(migrated.estimateConfidence).toBe('MEDIUM');
    expect(migrated.estimationErrorMinutes).toBe(12);
  });

  it('leaves actualDuration null when task was never started', () => {
    const completion = buildTaskCompletionMetadata(
      { estimatedDuration: 60 },
      { completed: true, completedAt: '2026-08-05T10:00:00.000Z' }
    );

    expect(completion.actualDuration).toBeNull();
    expect(completion.estimationErrorMinutes).toBeNull();
  });

  it('computes actualDuration from actualStart and actualEnd on completion', () => {
    const completion = buildTaskCompletionMetadata(
      {
        estimatedDuration: 60,
        actualStart: '2026-08-05T09:00:00.000Z',
      },
      {
        completed: true,
        actualEnd: '2026-08-05T10:12:00.000Z',
      }
    );

    expect(completion.actualDuration).toBe(72);
    expect(completion.estimationErrorMinutes).toBe(12);
  });

  it('preserves execution history when restoring a completed task', () => {
    const restored = buildTaskCompletionMetadata(
      {
        estimatedDuration: 60,
        completed: true,
        completedAt: '2026-08-05T10:12:00.000Z',
        actualEnd: '2026-08-05T10:12:00.000Z',
        actualDuration: 72,
        estimationErrorMinutes: 12,
      },
      { completed: false, completedAt: '2026-08-06T08:00:00.000Z' }
    );

    expect(restored.completed).toBe(false);
    expect(restored.status).toBe('pending');
    expect(restored.completedAt).toBeNull();
    expect(restored.lastCompletedAt).toBe('2026-08-05T10:12:00.000Z');
    expect(restored.actualDuration).toBe(72);
    expect(restored.estimationErrorMinutes).toBe(12);
  });

  it('captures estimate metadata for heuristic tasks', () => {
    const meta = captureEstimateMetadataForTask({ title: 'Reply to email' });
    expect(meta.estimatedDuration).toBeGreaterThan(0);
    expect(meta.estimateSource).toBe(ESTIMATE_SOURCES.KEYWORD_LIBRARY);
    expect(meta.estimateConfidence).toMatch(/HIGH|MEDIUM|LOW/);
  });

  it('captures user estimate metadata unchanged', () => {
    const meta = captureEstimateMetadataForTask({
      title: 'Write essay',
      estimatedDuration: 45,
      durationSource: 'USER',
    });

    expect(meta.estimatedDuration).toBe(45);
    expect(meta.estimateSource).toBe(ESTIMATE_SOURCES.USER);
    expect(meta.estimateConfidence).toBe('HIGH');
  });

  it('derives scheduled placement ISO timestamps from blocks', () => {
    const placement = scheduledPlacementFromBlock({
      taskId: 't1',
      dateKey: '2026-08-05',
      startMinutes: 540,
      endMinutes: 600,
      type: 'TASK',
    });

    expect(placement?.scheduledStart).toBe(dateKeyAndMinutesToISO('2026-08-05', 540));
    expect(placement?.scheduledEnd).toBe(dateKeyAndMinutesToISO('2026-08-05', 600));
  });

  it('computes minute durations between ISO timestamps', () => {
    expect(computeActualDurationMinutes(
      '2026-08-05T09:00:00.000Z',
      '2026-08-05T10:12:00.000Z'
    )).toBe(72);
  });
});
