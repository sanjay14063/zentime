/**
 * Unified weekly execution planner — executive-assistant quality.
 *
 * Optimizes for execution quality, not earliest free slot:
 * - Balanced daily workload with cognitive load awareness
 * - Full slot scoring (deadline, priority, energy, batching, recovery)
 * - Project batching to reduce context switching
 * - Intentional buffer time and week variety
 * - Multi-candidate generation with internal quality scoring
 * - Stability from previous allocations
 */

import { compareTasksForExecution, computeProjectBlocking } from './executionOrdering';
import {
  auditTaskExecutability,
  buildWindows,
  mapTaskForScheduler,
  toLocalDateKey,
} from './dayPlanner';
import { estimateTaskDuration as estimateDurationRich } from './taskBehaviorEngine';
import { normalizeTimetableBlock, timeStringToMinutes } from './normalization';
import { buildWeekFixedBlocks } from './scheduleCommitments';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const CAPACITY_UTILIZATION = 0.55;
const TRANSITION_MINUTES = 18;
const RECOVERY_AFTER_HARD_MINUTES = 25;
const DAY_FOCUS_TARGETS = [150, 180, 150, 180, 150, 90, 60];
const MAX_BLOCKS_PER_DAY = [3, 4, 3, 4, 3, 2, 1];
const DEFAULT_WEEKLY_TARGET_MINUTES = 18 * 60;
const MAX_HARD_BLOCKS_PER_DAY = 2;
const HARD_DIFFICULTY_THRESHOLD = 7;

/** Preferred start offset from window open — adds natural week variety (minutes). */
const DAY_START_OFFSETS = [0, 45, 90, 30, 60, 120, 75];

const addDays = (date, days) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const parsePeakRanges = (peakHours = []) =>
  peakHours
    .map((range) => {
      const [start, end] = String(range).split('-');
      return { start: timeStringToMinutes(start), end: timeStringToMinutes(end) };
    })
    .filter((range) => range.end > range.start);

const normalizeDifficulty = (task) => {
  const d = task.difficulty;
  if (typeof d === 'number') return clamp(d, 1, 10);
  if (d === 'high') return 8;
  if (d === 'low') return 3;
  return 5;
};

const inferDifficultyFromTitle = (name = '') => {
  const text = String(name).toLowerCase();
  if (/\b(research|thesis|architect|design|strategy|analysis|implement|build)\b/.test(text)) return 8;
  if (/\b(review|write|draft|plan|organize|prepare|study)\b/.test(text)) return 6;
  if (/\b(email|call|reply|quick|admin|organize inbox|schedule)\b/.test(text)) return 3;
  return 5;
};

const taskDifficulty = (task) => {
  const d = normalizeDifficulty(task);
  if (d === 5 && !task.difficulty) return inferDifficultyFromTitle(task.name || task.title);
  return d;
};

const taskEnergy = (task) => {
  const d = taskDifficulty(task);
  if (d >= HARD_DIFFICULTY_THRESHOLD) return 'high';
  if (d <= 4) return 'low';
  return 'medium';
};

const getWindowEnergy = (window, peakRanges) => {
  const midpoint = window.startMinutes + (window.endMinutes - window.startMinutes) / 2;
  return peakRanges.some((r) => midpoint >= r.start && midpoint < r.end) ? 'high' : 'medium';
};

const energyFit = (task, window, peakRanges) => {
  const energy = taskEnergy(task);
  const windowEnergy = getWindowEnergy(window, peakRanges);
  if (energy === windowEnergy) return 3;
  if (energy === 'low' && windowEnergy !== 'high') return 2;
  if (energy === 'high' && windowEnergy === 'high') return 3;
  if (energy === 'high' && windowEnergy !== 'high') return 0;
  return 1;
};

const scoreTaskForScheduling = (task, referenceDate) => {
  const base = Number(task.priority || 5) * 10;
  const deadline = task.deadline ? new Date(task.deadline) : null;
  if (!deadline || Number.isNaN(deadline.getTime())) return base;

  const ref = new Date(referenceDate);
  ref.setHours(0, 0, 0, 0);
  const deadlineStart = new Date(deadline);
  deadlineStart.setHours(0, 0, 0, 0);
  const days = Math.ceil((deadlineStart - ref) / 86400000);
  if (days < 0) return base + 100;
  if (days === 0) return base + 80;
  if (days === 1) return base + 55;
  if (days <= 3) return base + 30;
  if (days <= 7) return base + 12;
  return base;
};

const computeRealisticCapacity = (windows, dayOffset) => {
  if (!windows.length) return 0;
  const rawFree = windows.reduce((sum, w) => sum + Math.max(0, w.endMinutes - w.startMinutes), 0);
  const fromWindows = Math.floor(rawFree * CAPACITY_UTILIZATION);
  const target = DAY_FOCUS_TARGETS[dayOffset] ?? 120;
  return clamp(Math.min(fromWindows, target), 0, target);
};

const snapDuration = (minutes) => {
  const d = clamp(Number(minutes || 30), 15, 120);
  if (d <= 35) return 30;
  if (d <= 65) return 60;
  return 90;
};

export const buildSchedulingOrder = (tasks, projects, referenceDate = new Date()) => {
  const blocking = computeProjectBlocking(tasks, projects);
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const executable = tasks.filter((t) => {
    if (t.completed || t.status === 'completed') return false;
    const meta = blocking.get(t.id);
    return !meta?.isBlocked && !t.isBlocked;
  });

  const explicitDeps = new Map();
  executable.forEach((task) => {
    const deps = [];
    if (task.dependsOn) {
      (Array.isArray(task.dependsOn) ? task.dependsOn : [task.dependsOn]).forEach((d) => deps.push(d));
    }
    const meta = blocking.get(task.id);
    if (meta?.blockedByTaskId) deps.push(meta.blockedByTaskId);
    explicitDeps.set(task.id, [...new Set(deps.filter(Boolean))]);
  });

  const ordered = [];
  const placed = new Set();
  const visiting = new Set();

  const visit = (taskId) => {
    if (placed.has(taskId)) return;
    if (visiting.has(taskId)) return;
    visiting.add(taskId);
    (explicitDeps.get(taskId) || []).forEach((depId) => {
      if (taskMap.has(depId) && !taskMap.get(depId)?.completed) visit(depId);
    });
    visiting.delete(taskId);
    if (taskMap.has(taskId) && executable.some((t) => t.id === taskId)) {
      placed.add(taskId);
      ordered.push(taskMap.get(taskId));
    }
  };

  const sorted = [...executable].sort((a, b) => {
    const scoreDiff = scoreTaskForScheduling(b, referenceDate) - scoreTaskForScheduling(a, referenceDate);
    if (scoreDiff !== 0) return scoreDiff;
    if (a.projectId !== b.projectId) {
      return String(a.projectId || '').localeCompare(String(b.projectId || ''));
    }
    return compareTasksForExecution(a, b);
  });

  sorted.forEach((task) => visit(task.id));
  return { orderedTasks: ordered, blockingMeta: blocking, explicitDeps };
};

/** Order tasks to batch same-project work together. */
const buildProjectBatchedOrder = (tasks, referenceDate) => {
  const byProject = new Map();
  tasks.forEach((task) => {
    const key = task.projectId || '__none__';
    if (!byProject.has(key)) byProject.set(key, []);
    byProject.get(key).push(task);
  });

  const projectGroups = [...byProject.entries()]
    .map(([projectId, groupTasks]) => ({
      projectId,
      tasks: [...groupTasks].sort(
        (a, b) => scoreTaskForScheduling(b, referenceDate) - scoreTaskForScheduling(a, referenceDate)
      ),
      topScore: Math.max(...groupTasks.map((t) => scoreTaskForScheduling(t, referenceDate))),
    }))
    .sort((a, b) => b.topScore - a.topScore);

  return projectGroups.flatMap((g) => g.tasks);
};

/** Stable-first: tasks previously allocated sort earlier within priority tiers. */
const buildStableOrder = (tasks, referenceDate, stableAllocations) => {
  if (!stableAllocations?.size) {
    return buildProjectBatchedOrder(tasks, referenceDate);
  }
  return [...tasks].sort((a, b) => {
    const aStable = stableAllocations.has(a.id) ? 1 : 0;
    const bStable = stableAllocations.has(b.id) ? 1 : 0;
    if (bStable !== aStable) return bStable - aStable;
    return scoreTaskForScheduling(b, referenceDate) - scoreTaskForScheduling(a, referenceDate);
  });
};

export const estimateTaskDurationSmart = (task, completedTasks = [], projects = new Map()) => {
  const rich = estimateDurationRich(task, completedTasks, projects);
  if (rich?.duration > 0) return clamp(Math.round(rich.duration), 15, 120);
  return clamp(mapTaskForScheduler(task).duration, 15, 120);
};

const cloneDayPlans = (dayPlans) => {
  const cloned = {};
  Object.keys(dayPlans).forEach((key) => {
    const d = dayPlans[key];
    cloned[key] = {
      ...d,
      windows: d.windows.map((w) => ({ ...w })),
      generatedBlocks: [],
      projectIds: new Set(),
      blockDifficulties: [],
      usedFocusMinutes: 0,
      blockCount: 0,
    };
  });
  return cloned;
};

const enumerateSlotsOnDay = ({
  task,
  dayPlan,
  peakRanges,
  explicitDeps,
  scheduledSlots,
  minStartMinutes = null,
}) => {
  const snapped = snapDuration(task.duration);
  const deps = explicitDeps.get(task.taskId || task.id) || [];
  const slots = [];

  let earliestStart = minStartMinutes ?? 0;
  deps.forEach((depId) => {
    const slot = scheduledSlots.get(depId);
    if (slot && slot.dateKey === dayPlan.dateKey) {
      earliestStart = Math.max(earliestStart, slot.endMinutes + TRANSITION_MINUTES);
    }
  });

  dayPlan.windows.forEach((window, index) => {
    const effectiveStart = Math.max(window.startMinutes, earliestStart);
    const remaining = window.endMinutes - effectiveStart;
    if (remaining < snapped) return;

    const fit = energyFit(task, window, peakRanges);
    const candidates = [effectiveStart];

    // Offer staggered starts within window for variety (not always earliest)
    if (remaining >= snapped + 45) {
      candidates.push(effectiveStart + 30);
      candidates.push(effectiveStart + 60);
    }

    candidates.forEach((startMinutes) => {
      if (startMinutes + snapped <= window.endMinutes) {
        slots.push({
          startMinutes,
          endMinutes: startMinutes + snapped,
          duration: snapped,
          windowIndex: index,
          energyFit: fit,
        });
      }
    });
  });

  return slots;
};

const scorePlacement = (task, dayPlan, slot, ctx) => {
  const {
    todayKey,
    todayOffset,
    minDayOffset,
    idealDailyMinutes,
    peakRanges,
    stableAllocations,
    lastProjectId,
  } = ctx;

  if (dayPlan.dayOffset < minDayOffset) return -Infinity;

  let score = 0;
  const difficulty = taskDifficulty(task);
  const loadRatio = dayPlan.usedFocusMinutes / Math.max(1, dayPlan.idealTarget || dayPlan.focusCapacity);

  // 1. Balanced workload — strongly prefer under-target days
  const idealGap = (dayPlan.idealTarget || idealDailyMinutes) - dayPlan.usedFocusMinutes;
  score += clamp(idealGap / 15, -40, 80);

  // Penalize exceeding ideal target
  if (dayPlan.usedFocusMinutes + slot.duration > (dayPlan.idealTarget || dayPlan.focusCapacity)) {
    score -= 50;
  }

  // Variance balancing — prefer days furthest below weekly average load
  score += (1 - loadRatio) * 45;

  // 2. Today bonus (meaningful, not overwhelming)
  if (dayPlan.dateKey === todayKey) score += 35;

  // 3. Deadline proximity
  if (task.deadline) {
    const deadlineKey = toLocalDateKey(new Date(task.deadline));
    if (deadlineKey === dayPlan.dateKey) score += 85;
    else if (deadlineKey < dayPlan.dateKey) score -= 60;
    else {
      const daysToDeadline = Math.ceil(
        (new Date(deadlineKey) - new Date(dayPlan.dateKey)) / 86400000
      );
      if (daysToDeadline <= 2) score += 25;
    }
  }

  // 4. Priority
  score += (Number(task.priority || 5) - 5) * 4;

  // 5. Project batching — same project on same day
  if (task.projectId) {
    if (dayPlan.projectIds.has(task.projectId)) score += 35;
    else if (lastProjectId === task.projectId) score += 20;
    else if (dayPlan.blockCount > 0) score -= 22; // context switch penalty
  }

  // 6. Energy fit for slot
  score += slot.energyFit * 12;

  // 7. Cognitive load — avoid hard-after-hard, limit hard blocks per day
  const hardCount = dayPlan.blockDifficulties.filter((d) => d >= HARD_DIFFICULTY_THRESHOLD).length;
  if (difficulty >= HARD_DIFFICULTY_THRESHOLD) {
    if (hardCount >= MAX_HARD_BLOCKS_PER_DAY) score -= 70;
    const lastDiff = dayPlan.blockDifficulties[dayPlan.blockDifficulties.length - 1];
    if (lastDiff >= HARD_DIFFICULTY_THRESHOLD) score -= 45;
  } else if (difficulty <= 4 && hardCount > 0) {
    score += 15; // easy task after hard — recovery
  }

  // Recovery spacing after hard block on same day
  const lastBlock = dayPlan.generatedBlocks[dayPlan.generatedBlocks.length - 1];
  if (lastBlock && taskDifficulty({ difficulty: lastBlock.difficulty }) >= HARD_DIFFICULTY_THRESHOLD) {
    const gap = slot.startMinutes - lastBlock.endMinutes;
    if (gap < RECOVERY_AFTER_HARD_MINUTES) score -= 30;
    else if (gap >= RECOVERY_AFTER_HARD_MINUTES) score += 10;
  }

  // 8. Week variety — prefer day-specific start offsets, not always earliest
  const dayOffset = dayPlan.dayOffset;
  const preferredOffset = DAY_START_OFFSETS[dayOffset] ?? 0;
  const window = dayPlan.windows[slot.windowIndex];
  if (window) {
    const offsetFromOpen = slot.startMinutes - window.startMinutes;
    const offsetDiff = Math.abs(offsetFromOpen - preferredOffset);
    score += clamp(20 - offsetDiff / 5, 0, 20);
    // Slight penalty for always picking earliest slot
    if (offsetFromOpen < 15 && dayPlan.blockCount === 0) score -= 5;
  }

  // 9. Stability
  if (stableAllocations?.get(task.taskId) === dayPlan.dateKey) score += 40;

  // 10. Buffer — leave headroom; don't fill day to 100%
  const afterLoad = (dayPlan.usedFocusMinutes + slot.duration) / Math.max(1, dayPlan.focusCapacity);
  if (afterLoad > 0.85) score -= 25;
  if (afterLoad < 0.6) score += 8;

  return score;
};

const placeTaskOnDay = (task, dayPlan, slot, state) => {
  const { dateKey } = dayPlan;
  const difficulty = taskDifficulty(task);
  const block = normalizeTimetableBlock({
    id: `gen-${task.taskId}-${dateKey}-${slot.startMinutes}`,
    taskId: task.taskId,
    name: task.name,
    dateKey,
    startMinutes: slot.startMinutes,
    endMinutes: slot.endMinutes,
    day: dayPlan.dayOfWeek,
    priority: task.priority,
    difficulty,
    type: 'scheduled',
    sourceType: 'task',
    layer: 'generated',
    isGeneratedSchedule: true,
    readOnly: true,
    why: buildWhyText(task, dayPlan, difficulty),
  });

  dayPlan.generatedBlocks.push(block);
  dayPlan.usedFocusMinutes += slot.duration;
  dayPlan.blockCount += 1;
  dayPlan.blockDifficulties.push(difficulty);
  if (task.projectId) dayPlan.projectIds.add(task.projectId);

  state.generatedBlocks.push(block);
  state.allocatedTaskIds.add(task.taskId);

  state.scheduledSlots.set(task.taskId, {
    dateKey,
    dayOffset: dayPlan.dayOffset,
    startMinutes: slot.startMinutes,
    endMinutes: slot.endMinutes,
    name: task.name,
    projectId: task.projectId,
  });

  const window = dayPlan.windows[slot.windowIndex];
  const nextStart = slot.endMinutes + TRANSITION_MINUTES;
  if (window && window.endMinutes - nextStart >= 25) {
    dayPlan.windows[slot.windowIndex] = { ...window, startMinutes: nextStart };
  } else if (window) {
    dayPlan.windows.splice(slot.windowIndex, 1);
  }
};

const buildWhyText = (task, dayPlan, difficulty) => {
  if (dayPlan.dateKey === toLocalDateKey(new Date())) {
    return 'Planned for today — your best next step.';
  }
  if (task.deadline) return 'Scheduled before your deadline with room to breathe.';
  if (difficulty >= HARD_DIFFICULTY_THRESHOLD) return 'Deep work block — paced for sustainable focus.';
  if (difficulty <= 4) return 'Lighter block — balances heavier work this week.';
  return 'Balanced across the week for realistic progress.';
};

const computeBalancedDailyTargets = (dayPlans, dateKeys, minDayOffset, weeklyTargetMinutes) => {
  const activeKeys = dateKeys.slice(minDayOffset);
  const totalCapacity = activeKeys.reduce((s, k) => s + (dayPlans[k]?.focusCapacity || 0), 0);
  if (totalCapacity === 0) return;

  activeKeys.forEach((key) => {
    const day = dayPlans[key];
    const share = day.focusCapacity / totalCapacity;
    day.idealTarget = Math.floor(weeklyTargetMinutes * share);
    day.idealTarget = Math.min(day.idealTarget, day.focusCapacity);
  });

  // Smooth toward even distribution where capacity allows
  const idealEven = Math.floor(weeklyTargetMinutes / activeKeys.length);
  activeKeys.forEach((key) => {
    const day = dayPlans[key];
    const blended = Math.floor((day.idealTarget + idealEven) / 2);
    day.idealTarget = clamp(blended, 0, day.focusCapacity);
  });
};

/** Score a complete schedule for internal quality comparison. */
const scoreScheduleQuality = (dayPlans, dateKeys, minDayOffset, stableAllocations, mappedTasks) => {
  let score = 0;
  const activeKeys = dateKeys.slice(minDayOffset);
  const loads = activeKeys.map((k) => dayPlans[k].usedFocusMinutes);
  const capacities = activeKeys.map((k) => dayPlans[k].focusCapacity || 1);

  if (loads.length > 1) {
    const ratios = loads.map((l, i) => l / capacities[i]);
    const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    const variance = ratios.reduce((s, r) => s + (r - avg) ** 2, 0) / ratios.length;
    score += clamp(100 - variance * 400, 0, 100);
  }

  let contextSwitches = 0;
  let hardStreaks = 0;
  const startTimes = [];

  activeKeys.forEach((key) => {
    const blocks = [...dayPlans[key].generatedBlocks].sort((a, b) => a.startMinutes - b.startMinutes);
    if (blocks.length > 0) startTimes.push(blocks[0].startMinutes);

    let lastProject = null;
    let consecutiveHard = 0;
    blocks.forEach((block) => {
      const task = mappedTasks.find((t) => t.taskId === block.taskId);
      const projectId = task?.projectId;
      if (lastProject && projectId && lastProject !== projectId) contextSwitches += 1;
      lastProject = projectId;

      const diff = taskDifficulty(task || { difficulty: block.difficulty });
      if (diff >= HARD_DIFFICULTY_THRESHOLD) {
        consecutiveHard += 1;
        if (consecutiveHard >= 3) hardStreaks += 1;
      } else {
        consecutiveHard = 0;
      }
    });
  });

  score -= contextSwitches * 12;
  score -= hardStreaks * 25;

  // Variety — reward different start times across days
  if (startTimes.length > 1) {
    const startVariance = startTimes.reduce((s, t, _, arr) => {
      const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
      return s + Math.abs(t - avg);
    }, 0) / startTimes.length;
    score += clamp(startVariance / 3, 0, 25);
  }

  // Stability
  if (stableAllocations?.size) {
    score += countStableMatches(stableAllocations, dayPlans) * 8;
  }

  // Deadline satisfaction
  mappedTasks.forEach((task) => {
    if (!task.deadline) return;
    const deadlineKey = toLocalDateKey(new Date(task.deadline));
    const placed = findTaskDay(dayPlans, task.taskId);
    if (placed && placed <= deadlineKey) score += 15;
    else if (placed) score -= 30;
  });

  const totalScheduled = loads.reduce((a, b) => a + b, 0);
  const totalCapacity = capacities.reduce((a, b) => a + b, 0);
  if (totalCapacity > 0) {
    const utilization = totalScheduled / totalCapacity;
    if (utilization > 0.9) score -= 20;
    if (utilization >= 0.5 && utilization <= 0.78) score += 15;
  }

  return score;
};

const findTaskDay = (dayPlans, taskId) => {
  for (const key of Object.keys(dayPlans)) {
    if (dayPlans[key].generatedBlocks.some((b) => b.taskId === taskId)) return key;
  }
  return null;
};

const countStableMatches = (stableAllocations, dayPlans) => {
  if (!stableAllocations?.size) return 0;
  let matches = 0;
  stableAllocations.forEach((dateKey, taskId) => {
    const day = dayPlans[dateKey];
    if (day?.generatedBlocks.some((b) => b.taskId === taskId)) matches += 1;
  });
  return matches;
};

const runPlacementPass = ({
  mappedTasks,
  dayPlansTemplate,
  dateKeys,
  explicitDeps,
  normalizedTasks,
  peakRanges,
  minDayOffset,
  todayKey,
  todayOffset,
  weeklyTargetMinutes,
  stableAllocations,
  taskOrder,
  forceTodayForEmpty = true,
}) => {
  const dayPlans = cloneDayPlans(dayPlansTemplate);
  computeBalancedDailyTargets(dayPlans, dateKeys, minDayOffset, weeklyTargetMinutes);

  const state = {
    scheduledSlots: new Map(),
    generatedBlocks: [],
    allocatedTaskIds: new Set(),
    unscheduledTasks: [],
    weeklyScheduledMinutes: 0,
  };

  const idealDailyMinutes = weeklyTargetMinutes / Math.max(1, dateKeys.length - minDayOffset);

  const tryPlaceTask = (task, { forceToday = false, ignoreWeeklyCap = false } = {}) => {
    if (state.allocatedTaskIds.has(task.taskId)) return true;

    const deps = explicitDeps.get(task.taskId) || [];
    for (const depId of deps) {
      const depTask = normalizedTasks.find((t) => t.id === depId);
      if (depTask && !depTask.completed && !state.scheduledSlots.has(depId)) {
        if (!state.unscheduledTasks.some((u) => u.taskId === task.taskId)) {
          state.unscheduledTasks.push({
            taskId: task.taskId,
            title: task.name,
            reason: `Waiting for "${depTask.title || 'prerequisite'}" first.`,
            bucket: 'blocked',
          });
        }
        return false;
      }
    }

    const snappedDuration = snapDuration(task.duration);
    if (!ignoreWeeklyCap && !forceToday && state.weeklyScheduledMinutes + snappedDuration > weeklyTargetMinutes) {
      return false;
    }

    let bestScore = -Infinity;
    let bestDay = null;
    let bestSlot = null;

    for (let dayOffset = minDayOffset; dayOffset < 7; dayOffset++) {
      const dateKey = dateKeys[dayOffset];
      const dayPlan = dayPlans[dateKey];

      if (forceToday && dateKey !== todayKey) continue;

      let minDepDayOffset = minDayOffset;
      deps.forEach((depId) => {
        const slot = state.scheduledSlots.get(depId);
        if (slot && slot.dayOffset > minDepDayOffset) minDepDayOffset = slot.dayOffset;
      });
      if (dayOffset < minDepDayOffset) continue;
      if (dayPlan.usedFocusMinutes >= dayPlan.focusCapacity) continue;
      if (dayPlan.blockCount >= dayPlan.maxBlocks) continue;
      if (dayPlan.usedFocusMinutes + snappedDuration > dayPlan.focusCapacity) continue;

      const minStart = deps.reduce((min, depId) => {
        const slot = state.scheduledSlots.get(depId);
        if (slot && slot.dateKey === dateKey) {
          return Math.max(min ?? 0, slot.endMinutes + TRANSITION_MINUTES);
        }
        return min;
      }, null);

      const lastSlot = [...state.scheduledSlots.values()]
        .filter((s) => s.dateKey === dateKey)
        .sort((a, b) => b.startMinutes - a.startMinutes)[0];
      const lastProjectId = lastSlot?.projectId ?? null;

      const slots = enumerateSlotsOnDay({
        task,
        dayPlan,
        peakRanges,
        explicitDeps,
        scheduledSlots: state.scheduledSlots,
        minStartMinutes: minStart,
      });

      slots.forEach((slot) => {
        const score = forceToday
          ? 1000 + slot.startMinutes
          : scorePlacement(task, dayPlan, slot, {
            todayKey,
            todayOffset,
            minDayOffset,
            idealDailyMinutes,
            peakRanges,
            stableAllocations,
            lastProjectId,
          });

        if (score > bestScore) {
          bestScore = score;
          bestDay = dayPlan;
          bestSlot = slot;
        }
      });
    }

    if (!bestDay || !bestSlot) return false;

    placeTaskOnDay(task, bestDay, bestSlot, state);
    state.weeklyScheduledMinutes += bestSlot.duration;
    return true;
  };

  taskOrder.forEach((task) => {
    const mapped = mappedTasks.find((t) => t.taskId === task.id || t.taskId === task.taskId);
    if (!mapped) return;
    const placed = tryPlaceTask(mapped);
    if (!placed && !state.unscheduledTasks.some((u) => u.taskId === mapped.taskId)) {
      const beyondTarget = state.weeklyScheduledMinutes >= weeklyTargetMinutes;
      state.unscheduledTasks.push({
        taskId: mapped.taskId,
        title: mapped.name,
        reason: beyondTarget
          ? 'Beyond this week\'s target — a realistic plan, not a promise to finish everything.'
          : 'No realistic open block this week — try reducing commitments or splitting the task.',
        bucket: beyondTarget ? 'backlog' : 'unscheduled',
      });
    }
  });

  if (forceTodayForEmpty && todayOffset >= 0) {
    const todayPlan = dayPlans[todayKey];
    if (
      todayPlan &&
      todayPlan.blockCount === 0 &&
      todayPlan.focusCapacity > 0 &&
      todayPlan.windows.length > 0 &&
      mappedTasks.length > 0
    ) {
      const candidate = mappedTasks.find((t) => !state.allocatedTaskIds.has(t.taskId)) || mappedTasks[0];
      if (candidate) {
        state.unscheduledTasks.splice(
          state.unscheduledTasks.findIndex((u) => u.taskId === candidate.taskId),
          1
        );
        tryPlaceTask(candidate, { forceToday: true, ignoreWeeklyCap: true });
      }
    }
  }

  const qualityScore = scoreScheduleQuality(
    dayPlans,
    dateKeys,
    minDayOffset,
    stableAllocations,
    mappedTasks
  );

  return { dayPlans, state, qualityScore };
};

const buildDayPlansTemplate = ({
  weekStartDate,
  dateKeys,
  fixedByDay,
  startMinutes,
  endMinutes,
  now,
  todayKey,
}) => {
  const dayPlans = {};
  let todayOffset = -1;

  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const date = addDays(weekStartDate, dayOffset);
    const dateKey = toLocalDateKey(date);
    if (dateKey === todayKey) todayOffset = dayOffset;

    const dayOfWeek = date.getDay();
    const dayFixed = (fixedByDay[dayOfWeek] || []).map((b) => normalizeTimetableBlock(b));
    const nowMinutes = (now.getHours() * 60) + now.getMinutes();

    const windows = buildWindows({
      startMinutes,
      endMinutes,
      blockedBlocks: dayFixed,
      nowMinutes,
      targetDate: date,
    });

    dayPlans[dateKey] = {
      dateKey,
      dayOfWeek,
      dayOffset,
      fixedBlocks: dayFixed,
      generatedBlocks: [],
      windows: windows.map((w) => ({ ...w })),
      usedFocusMinutes: 0,
      focusCapacity: computeRealisticCapacity(windows, dayOffset),
      idealTarget: 0,
      maxBlocks: MAX_BLOCKS_PER_DAY[dayOffset] ?? 3,
      blockCount: 0,
      projectIds: new Set(),
      blockDifficulties: [],
    };
  }

  return { dayPlans, todayOffset };
};

const assembleWeeklyResult = ({
  dayPlans,
  state,
  dateKeys,
  fixedBlocks,
  blockedTasks,
  normalizedTasks,
  mappedTasks,
  todayKey,
  todayOffset,
  weeklyTargetMinutes,
  qualityScore,
}) => {
  const { generatedBlocks, allocatedTaskIds, unscheduledTasks, weeklyScheduledMinutes } = state;

  const days = {};
  dateKeys.forEach((dateKey) => {
    const dayPlan = dayPlans[dateKey];
    const timetable = [...dayPlan.fixedBlocks, ...dayPlan.generatedBlocks]
      .sort((a, b) => a.startMinutes - b.startMinutes);

    days[dateKey] = {
      dateKey,
      dayOfWeek: dayPlan.dayOfWeek,
      fixedBlocks: dayPlan.fixedBlocks,
      generatedBlocks: dayPlan.generatedBlocks,
      scheduledTasks: dayPlan.generatedBlocks,
      scheduledCommitments: dayPlan.fixedBlocks,
      timetable,
      diagnostics: {
        date: dateKey,
        fixedCount: dayPlan.fixedBlocks.length,
        generatedCount: dayPlan.generatedBlocks.length,
        focusMinutes: dayPlan.usedFocusMinutes,
        focusCapacity: dayPlan.focusCapacity,
        idealTarget: dayPlan.idealTarget,
        blockCount: dayPlan.blockCount,
      },
    };
  });

  const backlogTasks = unscheduledTasks.filter((t) => t.bucket === 'backlog');
  const blockedUnscheduled = unscheduledTasks.filter((t) => t.bucket !== 'backlog');

  const warnings = [];
  if (backlogTasks.length > 0) {
    warnings.push({
      type: 'backlog',
      message: `${backlogTasks.length} task${backlogTasks.length === 1 ? '' : 's'} held in backlog — this week's plan is full.`,
      severity: 'low',
    });
  }
  if (blockedUnscheduled.length > 0) {
    warnings.push({
      type: 'unscheduled',
      message: `${blockedUnscheduled.length} task${blockedUnscheduled.length === 1 ? '' : 's'} could not be placed this week.`,
      severity: 'medium',
    });
  }

  const todayBlocks = todayOffset >= 0 ? (days[todayKey]?.generatedBlocks?.length || 0) : 0;
  if (todayOffset >= 0 && mappedTasks.length > 0 && todayBlocks === 0) {
    warnings.push({
      type: 'today_empty',
      message: 'Today has no focus blocks despite pending tasks — commitments may be filling the day.',
      severity: 'high',
    });
  }

  if (import.meta.env?.DEV) {
    console.groupCollapsed(`[ZenTime weekly plan] quality=${Math.round(qualityScore)} ${dateKeys[0]} → ${dateKeys[6]}`);
    dateKeys.forEach((k) => {
      const d = days[k];
      console.log(
        k,
        `${d.generatedBlocks.length} blocks, ${d.diagnostics.focusMinutes}/${d.diagnostics.idealTarget || d.diagnostics.focusCapacity}m target`
      );
    });
    console.groupEnd();
  }

  return {
    weekStart: dateKeys[0],
    weekEnd: dateKeys[6],
    days,
    dateKeys,
    fixedBlocks,
    generatedBlocks,
    unscheduledTasks,
    backlogTasks,
    blockedTasks,
    allocatedTaskIds: [...allocatedTaskIds],
    strategy: {
      recommendation: backlogTasks.length
        ? `${allocatedTaskIds.size} tasks committed (${Math.round(weeklyScheduledMinutes / 60)}h of ~${Math.round(weeklyTargetMinutes / 60)}h). ${backlogTasks.length} in backlog.`
        : todayBlocks > 0
          ? `Today has ${todayBlocks} focus block${todayBlocks === 1 ? '' : 's'}. Work is balanced for sustainable progress.`
          : `Week plan ready — ${allocatedTaskIds.size} focus blocks distributed with intentional pacing.`,
      scheduledTaskCount: allocatedTaskIds.size,
      unscheduledTaskIds: unscheduledTasks.map((t) => t.taskId),
      backlogTaskIds: backlogTasks.map((t) => t.taskId),
      todayBlockCount: todayBlocks,
      weeklyTargetMinutes,
      weeklyScheduledMinutes,
      weeklyTargetHours: Math.round(weeklyTargetMinutes / 60),
      weeklyScheduledHours: Math.round(weeklyScheduledMinutes / 60),
      qualityScore: Math.round(qualityScore),
    },
    warnings,
    diagnostics: {
      taskCount: normalizedTasks.length,
      blockedTaskCount: blockedTasks.length,
      scheduledTaskCount: allocatedTaskIds.size,
      unscheduledTaskCount: unscheduledTasks.length,
      qualityScore: Math.round(qualityScore),
      blockedTasks,
      unscheduledTasks,
      distribution: dateKeys.map((k) => ({
        date: k,
        blocks: days[k].generatedBlocks.length,
        minutes: days[k].diagnostics.focusMinutes,
        idealTarget: days[k].diagnostics.idealTarget,
      })),
    },
  };
};

/**
 * Generate the highest-quality weekly schedule via multi-candidate optimization.
 */
export const generateWeeklySchedule = ({
  tasks = [],
  projects = new Map(),
  weekStart = new Date(),
  userBlocks = [],
  recurringAnchors = [],
  oneOffEvents = [],
  googleCalendarEvents = [],
  peakHours = [],
  startTime = '08:00',
  endTime = '20:00',
  planFromDate = null,
  stableAllocations = null,
} = {}) => {
  const weekStartDate = new Date(weekStart);
  weekStartDate.setHours(0, 0, 0, 0);
  const startMinutes = timeStringToMinutes(startTime);
  const endMinutes = timeStringToMinutes(endTime);
  const peakRanges = parsePeakRanges(peakHours);
  const now = planFromDate instanceof Date ? planFromDate : new Date();
  const todayKey = toLocalDateKey(now);

  const { blocks: fixedBlocks } = buildWeekFixedBlocks({
    weekStart: weekStartDate,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
  });

  const fixedByDay = {};
  fixedBlocks.forEach((block) => {
    const day = Number(block.day);
    if (!fixedByDay[day]) fixedByDay[day] = [];
    fixedByDay[day].push(block);
  });

  const completedTasks = tasks.filter((t) => t.completed || t.status === 'completed');
  const { blockedTasks, normalizedTasks } = auditTaskExecutability(tasks, projects);
  const { orderedTasks, blockingMeta, explicitDeps: depsFromOrder } = buildSchedulingOrder(
    normalizedTasks,
    projects,
    now
  );

  const explicitDeps = depsFromOrder || new Map();
  orderedTasks.forEach((task) => {
    if (explicitDeps.has(task.id)) return;
    const deps = [];
    if (task.dependsOn) {
      (Array.isArray(task.dependsOn) ? task.dependsOn : [task.dependsOn]).forEach((d) => deps.push(d));
    }
    const meta = blockingMeta.get(task.id);
    if (meta?.blockedByTaskId) deps.push(meta.blockedByTaskId);
    explicitDeps.set(task.id, [...new Set(deps.filter(Boolean))]);
  });

  const mappedTasks = orderedTasks.map((task) => ({
    ...mapTaskForScheduler(task),
    duration: estimateTaskDurationSmart(task, completedTasks, projects),
    difficulty: taskDifficulty(mapTaskForScheduler(task)),
  }));

  const dateKeys = [];
  for (let i = 0; i < 7; i++) {
    dateKeys.push(toLocalDateKey(addDays(weekStartDate, i)));
  }

  const { dayPlans: dayPlansTemplate, todayOffset } = buildDayPlansTemplate({
    weekStartDate,
    dateKeys,
    fixedByDay,
    startMinutes,
    endMinutes,
    now,
    todayKey,
  });

  const minDayOffset = todayOffset >= 0 ? todayOffset : 0;
  const computedWeeklyCapacity = dateKeys
    .slice(minDayOffset)
    .reduce((sum, k) => sum + (dayPlansTemplate[k]?.focusCapacity || 0), 0);
  const totalTaskMinutes = mappedTasks.reduce((s, t) => s + snapDuration(t.duration), 0);
  const weeklyTargetMinutes = Math.min(
    computedWeeklyCapacity,
    DEFAULT_WEEKLY_TARGET_MINUTES,
    totalTaskMinutes
  );

  const placementBase = {
    mappedTasks,
    dayPlansTemplate,
    dateKeys,
    explicitDeps,
    normalizedTasks,
    peakRanges,
    minDayOffset,
    todayKey,
    todayOffset,
    weeklyTargetMinutes,
    stableAllocations,
  };

  const candidates = [
    {
      name: 'balanced',
      order: orderedTasks,
    },
    {
      name: 'batched',
      order: buildProjectBatchedOrder(orderedTasks, now),
    },
    {
      name: 'stable',
      order: buildStableOrder(orderedTasks, now, stableAllocations),
    },
  ];

  let bestResult = null;
  let bestQuality = -Infinity;

  candidates.forEach(({ order }) => {
    const result = runPlacementPass({ ...placementBase, taskOrder: order });
    const scheduledCount = result.state.allocatedTaskIds.size;
    const adjustedQuality = result.qualityScore + scheduledCount * 2;

    if (adjustedQuality > bestQuality) {
      bestQuality = adjustedQuality;
      bestResult = result;
    }
  });

  if (!bestResult) {
    bestResult = runPlacementPass({ ...placementBase, taskOrder: orderedTasks });
  }

  return assembleWeeklyResult({
    dayPlans: bestResult.dayPlans,
    state: bestResult.state,
    dateKeys,
    fixedBlocks,
    blockedTasks,
    normalizedTasks,
    mappedTasks,
    todayKey,
    todayOffset,
    weeklyTargetMinutes,
    qualityScore: bestResult.qualityScore,
  });
};

export const getDayScheduleFromWeekly = (weeklyPlan, targetDate) => {
  const dateKey = toLocalDateKey(targetDate);
  const day = weeklyPlan.days[dateKey];
  if (!day) {
    return {
      date: dateKey,
      timetable: [],
      scheduledTasks: [],
      scheduledCommitments: [],
      blockedTasks: weeklyPlan.blockedTasks || [],
      unscheduledTasks: weeklyPlan.unscheduledTasks || [],
      diagnostics: weeklyPlan.diagnostics,
      strategy: weeklyPlan.strategy,
      warnings: weeklyPlan.warnings,
    };
  }

  return {
    date: dateKey,
    timetable: day.timetable,
    scheduledTasks: day.generatedBlocks,
    scheduledCommitments: day.fixedBlocks,
    blockedTasks: weeklyPlan.blockedTasks,
    unscheduledTasks: weeklyPlan.unscheduledTasks,
    freeTimeBlocks: [],
    diagnostics: { ...weeklyPlan.diagnostics, ...day.diagnostics, date: dateKey },
    strategy: weeklyPlan.strategy,
    warnings: weeklyPlan.warnings,
  };
};

export const getWeekBlocksFromPlan = (weeklyPlan) => {
  const blocksByDay = {};
  weeklyPlan.dateKeys.forEach((dateKey) => {
    const day = weeklyPlan.days[dateKey];
    if (!day) return;
    const dayNum = day.dayOfWeek;
    blocksByDay[dayNum] = [...day.fixedBlocks, ...day.generatedBlocks].map((block) => ({
      ...block,
      id: block.layer === 'generated' || block.isGeneratedSchedule
        ? `generated-${block.id}`
        : block.id,
    }));
  });
  return blocksByDay;
};

export const extractStableAllocations = (weeklyPlan) => {
  const map = new Map();
  if (!weeklyPlan?.generatedBlocks) return map;
  weeklyPlan.generatedBlocks.forEach((block) => {
    if (block.taskId && block.dateKey) map.set(block.taskId, block.dateKey);
  });
  return map;
};
