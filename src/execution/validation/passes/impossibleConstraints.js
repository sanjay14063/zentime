import { createPassResult, issue } from '../helpers.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * Detect scheduling constraints that make planning impossible or degenerate.
 *
 * @param {ExecutionContext} context
 * @returns {{ context: ExecutionContext, result: import('../../models/ExecutionValidation.ts').ValidationPassResult }}
 */
export function validateImpossibleConstraints(context) {
  /** @type {import('../../models/ExecutionValidation.ts').ValidationIssue[]} */
  const issues = [];
  const { constraints } = context;
  const { workingHours } = constraints;
  const daySpan = workingHours.endMinutes - workingHours.startMinutes;

  if (workingHours.endMinutes <= workingHours.startMinutes) {
    issues.push(issue(
      'constraints.invalid_working_hours',
      'Working hours end must be after start.',
      'error',
      { path: 'constraints.workingHours' }
    ));
  }

  if (daySpan > 0 && constraints.bufferMinutes >= daySpan) {
    issues.push(issue(
      'constraints.buffer_exceeds_day',
      'Buffer minutes exceed available working hours.',
      'error',
      { path: 'constraints.bufferMinutes' }
    ));
  }

  if (constraints.weeklyTargetMinutes <= 0) {
    issues.push(issue(
      'constraints.invalid_weekly_target',
      'Weekly target must be greater than zero.',
      'error',
      { path: 'constraints.weeklyTargetMinutes' }
    ));
  }

  if (
    constraints.dailyMaxMinutes !== undefined &&
    constraints.dailyMaxMinutes <= 0
  ) {
    issues.push(issue(
      'constraints.invalid_daily_max',
      'Daily max minutes must be greater than zero when set.',
      'error',
      { path: 'constraints.dailyMaxMinutes' }
    ));
  }

  if (
    constraints.dailyMaxMinutes !== undefined &&
    daySpan > 0 &&
    constraints.dailyMaxMinutes > daySpan
  ) {
    issues.push(issue(
      'constraints.daily_max_exceeds_workday',
      'Daily max exceeds working hours span.',
      'warning',
      { path: 'constraints.dailyMaxMinutes' }
    ));
  }

  for (const range of constraints.peakHourRanges) {
    const [start, end] = String(range).split('-');
    const startMin = parseTime(start);
    const endMin = parseTime(end);
    if (startMin === null || endMin === null || endMin <= startMin) {
      issues.push(issue(
        'constraints.invalid_peak_hours',
        `Invalid peak hour range "${range}".`,
        'warning',
        { path: 'constraints.peakHourRanges' }
      ));
    }
  }

  return {
    context,
    result: createPassResult('impossibleConstraints', issues),
  };
}

/** @param {string|undefined} value @returns {number|null} */
function parseTime(value) {
  if (!value || !value.includes(':')) return null;
  const [h, m] = value.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return (h * 60) + m;
}
