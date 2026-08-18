import {
  formatDurationConfidenceLabel,
  formatDurationRangeLabel,
  formatDurationSourceLabel,
  resolveTaskDurationMeta,
} from '../execution/duration/estimateDuration.js';

/**
 * Resolve duration display metadata for a UI task document.
 *
 * Uses stored values when present, otherwise applies the same deterministic
 * heuristics as the scheduler.
 *
 * @param {Object} task
 * @returns {{
 *   minutes: number,
 *   minMinutes: number,
 *   maxMinutes: number,
 *   rangeLabel: string,
 *   durationSource: string,
 *   durationConfidence: string,
 *   sourceLabel: string,
 *   isEstimated: boolean,
 *   chipLabel: string,
 *   chipTitle: string,
 *   reasoning: string[],
 * }}
 */
export function resolveDurationDisplay(task = {}) {
  const hasUserDuration = Number(task.estimatedDuration) > 0
    && (task.durationSource === 'USER' || !task.durationSource);

  const meta = hasUserDuration
    ? {
      minutes: Number(task.estimatedDuration),
      minMinutes: Number(task.estimatedDuration),
      maxMinutes: Number(task.estimatedDuration),
      durationSource: 'USER',
      durationConfidence: task.durationConfidence ?? 'HIGH',
      sourceLabel: formatDurationSourceLabel('USER'),
      reasoning: ['+ user provided duration'],
    }
    : resolveTaskDurationMeta({
      title: task.title ?? '',
      estimatedMinutes: task.estimatedDuration,
      estimatedDuration: task.estimatedDuration,
      durationSource: task.durationSource,
      durationConfidence: task.durationConfidence,
      projectId: task.projectId,
    });

  const isEstimated = meta.durationSource !== 'USER';
  const rangeLabel = formatDurationRangeLabel(meta.minMinutes, meta.maxMinutes);
  const prefix = isEstimated ? '≈' : '';

  return {
    minutes: meta.minutes,
    minMinutes: meta.minMinutes,
    maxMinutes: meta.maxMinutes,
    rangeLabel,
    durationSource: meta.durationSource,
    durationConfidence: meta.durationConfidence,
    sourceLabel: meta.sourceLabel ?? formatDurationSourceLabel(meta.durationSource),
    isEstimated,
    chipLabel: isEstimated && meta.minMinutes !== meta.maxMinutes
      ? `${prefix}${rangeLabel}`
      : `${prefix}${meta.minutes}m`.replace(/^≈(?=\d)/, '≈'),
    chipTitle: isEstimated
      ? `${meta.sourceLabel} · ${formatDurationConfidenceLabel(meta.durationConfidence)} confidence · uses ${meta.minutes} min`
      : 'User-provided duration',
    reasoning: meta.reasoning ?? [],
  };
}
