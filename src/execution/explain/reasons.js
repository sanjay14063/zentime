import { parsePeakRanges } from '../scheduling/slotQuality.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/TaskPriorityScore.ts').TaskPriorityScore} TaskPriorityScore */
/** @typedef {import('../models/TaskScheduleExplanation.ts').SchedulingFactor} SchedulingFactor */

/** Morning window assumed to be peak when the user has configured no peak hours. */
const DEFAULT_PEAK_START_MINUTES = 8 * 60;
const DEFAULT_PEAK_END_MINUTES = 12 * 60;

/**
 * Derive scheduling reason bullets from priority score components.
 *
 * @param {TaskPriorityScore} score
 * @param {ExecutionContext} context
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @returns {SchedulingFactor[]}
 */
export function factorsFromPriorityScore(score, context, task) {
  /** @type {SchedulingFactor[]} */
  const factors = [];

  for (const component of score.components) {
    if (component.points <= 0) continue;

    switch (component.key) {
      case 'deadlineUrgency':
        if (component.points >= 14) {
          factors.push({ code: 'deadline_approaching', message: 'Deadline approaching' });
        } else if (task.dueDate) {
          factors.push({ code: 'deadline', message: 'Due date considered' });
        }
        break;
      case 'priority':
        if (component.points >= 10) {
          factors.push({ code: 'high_priority', message: 'High priority' });
        } else if (component.points >= 6) {
          factors.push({ code: 'priority', message: 'Elevated priority' });
        }
        break;
      case 'dependencyChain':
        if (component.points > 0) {
          factors.push({ code: 'dependency_ready', message: 'Dependencies completed' });
        }
        break;
      case 'overduePenalty':
        if (component.points > 0) {
          factors.push({ code: 'overdue', message: 'Overdue — prioritized for catch-up' });
        }
        break;
      case 'calendarPressure':
        if (component.points > 3) {
          factors.push({ code: 'calendar_pressure', message: 'Limited free time this week' });
        }
        break;
      case 'availableFocusTime':
        if (component.points > 3) {
          factors.push({ code: 'focus_fit', message: 'Good fit for available focus time' });
        }
        break;
      default:
        break;
    }
  }

  if (score.blocked) {
    factors.push({ code: 'blocked_score', message: 'Blocked — score reduced' });
  }

  void context;
  return factors;
}

/**
 * Describe a placement using only facts from the final schedule: final day,
 * final start time, final free window, and final neighbouring blocks.
 *
 * @param {import('./placementFactors.js').PlacementRecord} placement
 * @param {ExecutionContext} context
 * @returns {SchedulingFactor[]}
 */
export function factorsFromPlacement(placement, context) {
  /** @type {SchedulingFactor[]} */
  const factors = [];

  factors.push({
    code: 'final_slot',
    message: `Scheduled ${formatDayLabel(placement.dateKey, context.currentDate)} at ${formatTime(placement.startMinutes)}–${formatTime(placement.endMinutes)}`,
  });

  if (placement.windowStartMinutes != null && placement.windowEndMinutes != null) {
    factors.push({
      code: 'window_fit',
      message: `Fits the ${placement.windowMinutes}-minute open window from ${formatTime(placement.windowStartMinutes)} to ${formatTime(placement.windowEndMinutes)}`,
    });
  } else {
    factors.push({
      code: 'window_fit',
      message: `Fits available ${placement.windowMinutes}-minute block`,
    });
  }

  factors.push(...sessionFactors(placement));
  factors.push(...neighborFactors(placement));

  if (placement.dateKey === context.currentDate) {
    factors.push({
      code: 'today_boost',
      message: 'Scheduled today to keep the plan actionable',
    });
  }

  if (placement.forcedToday) {
    factors.push({
      code: 'today_fill',
      message: 'Placed on today because executable work should not leave today empty',
    });
  }

  if (placement.energyAlternation) {
    factors.push({
      code: 'energy_alternate',
      message: 'Alternates with previous block for cognitive balance',
    });
  }

  if (placement.projectMix) {
    factors.push({
      code: 'project_mix',
      message: 'Adds project variety to the day',
    });
  }

  if (placement.peakAligned && placement.slotQuality != null) {
    factors.push({
      code: 'energy_slot_fit',
      message: placement.energy === 'high'
        ? 'Placed in a peak focus window for demanding work'
        : placement.energy === 'low'
          ? 'Placed in a lower-energy gap — preserving peak time for deep work'
          : 'Placed in a well-matched focus window',
    });
  } else if (isInPeakWindow(placement.startMinutes, context)) {
    factors.push({
      code: 'peak_window',
      message: describeTimeOfDay(placement.startMinutes),
    });
  } else if (placement.slotQuality != null && placement.slotQuality >= 75) {
    factors.push({
      code: 'peak_window',
      message: describeTimeOfDay(placement.startMinutes),
    });
  } else {
    factors.push({
      code: 'time_of_day',
      message: describeTimeOfDay(placement.startMinutes),
    });
  }

  if (placement.segmentTotal > 1) {
    factors.push({
      code: 'split_task',
      message: `Part ${placement.segmentIndex + 1} of ${placement.segmentTotal} — long task split for focus`,
    });
  }

  return factors;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * @param {number} minutes
 * @returns {string}
 */
function formatTime(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * @param {string} dateKey
 * @param {string} currentDate
 * @returns {string}
 */
function formatDayLabel(dateKey, currentDate) {
  if (dateKey === currentDate) return 'today';
  const [y, m, d] = dateKey.split('-').map(Number);
  return `on ${DAY_NAMES[new Date(y, m - 1, d).getDay()]}`;
}

/**
 * Reasons describing the work session this block sits in.
 *
 * The scheduler plans in sessions, so "which session am I part of, and who am I
 * grouped with" is often the most useful thing to tell the user about a block.
 *
 * @param {import('./placementFactors.js').PlacementRecord} placement
 * @returns {SchedulingFactor[]}
 */
function sessionFactors(placement) {
  /** @type {SchedulingFactor[]} */
  const factors = [];

  const {
    sessionStartMinutes,
    sessionEndMinutes,
    sessionTaskCount,
    sessionLabel,
    sessionPeers,
  } = placement;

  if (sessionStartMinutes == null || sessionEndMinutes == null) return factors;

  const sessionMinutes = sessionEndMinutes - sessionStartMinutes;
  const label = sessionLabel ? sessionLabel.toLowerCase() : 'work';

  if ((sessionTaskCount ?? 1) > 1) {
    const peers = (sessionPeers ?? []).filter(Boolean);
    const peerList = peers.length > 0
      ? formatList(peers)
      : `${peers.length} other task${peers.length === 1 ? '' : 's'}`;

    factors.push({
      code: 'session_batch',
      message: `Batched with ${peerList} in a ${sessionMinutes}-minute ${label} session`,
    });
  } else {
    factors.push({
      code: 'session_solo',
      message: `Fills a ${sessionMinutes}-minute ${label} session on its own`,
    });
  }

  return factors;
}

/**
 * @param {string[]} items
 * @returns {string}
 */
function formatList(items) {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

/**
 * Reasons that reference the blocks immediately around the final placement.
 *
 * @param {import('./placementFactors.js').PlacementRecord} placement
 * @returns {SchedulingFactor[]}
 */
function neighborFactors(placement) {
  /** @type {SchedulingFactor[]} */
  const factors = [];
  const { previousBlock, nextBlock } = placement;

  if (previousBlock === undefined && nextBlock === undefined) return factors;

  if (previousBlock) {
    const label = previousBlock.title || (previousBlock.type === 'COMMITMENT' ? 'a commitment' : 'the previous block');
    const gap = placement.startMinutes - previousBlock.endMinutes;
    factors.push({
      code: previousBlock.type === 'COMMITMENT' ? 'after_commitment' : 'after_block',
      message: gap > 0
        ? `Starts ${gap} min after ${label} ends at ${formatTime(previousBlock.endMinutes)}`
        : `Starts right after ${label} ends at ${formatTime(previousBlock.endMinutes)}`,
    });
  } else {
    factors.push({
      code: 'first_of_day',
      message: `Opens the day at ${formatTime(placement.startMinutes)}`,
    });
  }

  if (nextBlock) {
    const label = nextBlock.title || (nextBlock.type === 'COMMITMENT' ? 'a commitment' : 'the next block');
    factors.push({
      code: nextBlock.type === 'COMMITMENT' ? 'before_commitment' : 'before_block',
      message: `Finishes before ${label} starts at ${formatTime(nextBlock.startMinutes)}`,
    });
  } else {
    factors.push({
      code: 'last_of_day',
      message: `Closes the day, ending at ${formatTime(placement.endMinutes)}`,
    });
  }

  return factors;
}

/**
 * @param {number} startMinutes
 * @param {ExecutionContext} context
 */
function isInPeakWindow(startMinutes, context) {
  const peaks = parsePeakRanges(context.constraints.peakHourRanges ?? []);
  for (const peak of peaks) {
    if (startMinutes >= peak.startMinutes && startMinutes < peak.endMinutes) return true;
  }
  if (peaks.length > 0) return false;
  return startMinutes >= DEFAULT_PEAK_START_MINUTES && startMinutes < DEFAULT_PEAK_END_MINUTES;
}

/**
 * @param {number} startMinutes
 * @returns {string}
 */
function describeTimeOfDay(startMinutes) {
  if (startMinutes < 720) return 'Morning focus window';
  if (startMinutes < 1020) return 'Afternoon work block';
  return 'Evening session';
}

/**
 * @param {SchedulingFactor[]} factors
 * @returns {string}
 */
export function buildSummaryFromFactors(factors) {
  const top = factors.slice(0, 3).map((f) => f.message);
  if (top.length === 0) return 'Scheduled for sustainable focus.';
  return top.join(' · ');
}

/**
 * @param {SchedulingFactor[]} factors
 * @returns {string[]}
 */
export function factorMessages(factors) {
  return factors.map((f) => f.message);
}

/**
 * @param {SchedulingFactor[]} factors
 * @returns {string[]}
 */
export function factorCodes(factors) {
  return factors.map((f) => f.code);
}
