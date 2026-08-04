import { addDays, format, isAfter, isBefore, parseISO, startOfDay } from 'date-fns';

const DAY_NAME_TO_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const PRIORITY_WEIGHT = {
  low: 1,
  medium: 2,
  high: 3,
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const toDateOrNull = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDayIndex = (date) => date.getDay();

const inferDifficulty = (durationMinutes, title = '') => {
  const normalizedTitle = title.toLowerCase();
  if (durationMinutes >= 150 || /research|project|essay|presentation|exam|build|implement/.test(normalizedTitle)) {
    return 'high';
  }
  if (durationMinutes >= 60 || /write|finish|prepare|study|review/.test(normalizedTitle)) {
    return 'medium';
  }
  return 'low';
};

const parseDeadline = (source, now = new Date()) => {
  if (!source) return null;
  const normalized = source.trim().toLowerCase();

  if (normalized === 'today') {
    return startOfDay(now).toISOString();
  }

  if (normalized === 'tomorrow') {
    return addDays(startOfDay(now), 1).toISOString();
  }

  if (DAY_NAME_TO_INDEX[normalized] !== undefined) {
    const targetDay = DAY_NAME_TO_INDEX[normalized];
    const result = startOfDay(now);
    const diff = (targetDay - result.getDay() + 7) % 7 || 7;
    return addDays(result, diff).toISOString();
  }

  const parsed = toDateOrNull(source);
  return parsed ? parsed.toISOString() : null;
};

const extractDeadline = (input) => {
  const deadlineMatch = input.match(/\b(?:by|due)\s+([^,.;]+)(?:,|\.|;|$)/i);
  if (!deadlineMatch) return null;
  return deadlineMatch[1].trim();
};

const extractDuration = (input) => {
  const durationMatch = input.match(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i);
  if (!durationMatch) return null;

  const value = parseFloat(durationMatch[1]);
  const unit = durationMatch[2].toLowerCase();
  if (unit.startsWith('h')) {
    return Math.round(value * 60);
  }

  return Math.round(value);
};

const extractPriority = (input) => {
  const normalized = input.toLowerCase();
  if (/\b(p1|urgent|critical|asap)\b/.test(normalized)) return 5;
  if (/\b(high priority|high prio|!{2,}|p2)\b/.test(normalized)) return 4;
  if (/\b(low priority|low prio|p4)\b/.test(normalized)) return 2;
  if (/\b(p3|medium priority)\b/.test(normalized)) return 3;
  return null;
};

const extractTags = (input) => {
  const tagMatches = input.match(/#([\w-]+)/g);
  if (!tagMatches) return [];
  return tagMatches.map((t) => t.slice(1).toLowerCase());
};

const extractTitle = (input) => {
  const cleaned = input
    .replace(/\b(?:takes?|needs?|estimated\s+time\s+is)\b[\s\S]*$/i, '')
    .replace(/\b(?:by|due)\b[\s\S]*$/i, '')
    .replace(/[,.;]+$/g, '')
    .trim();

  return cleaned || input.trim();
};

export const parseNaturalLanguageTaskInput = (input, defaults = {}) => {
  const raw = (input || '').trim();
  if (!raw) {
    return {
      title: defaults.title || '',
      deadline: defaults.deadline || null,
      estimatedDuration: defaults.estimatedDuration ?? defaults.estimated_duration ?? null,
      difficulty: defaults.difficulty || 'medium',
      priority: defaults.priority ?? null,
      tags: defaults.tags || [],
      confidence: 0,
      rawInput: '',
    };
  }

  const parsedDuration = extractDuration(raw);
  const duration =
    parsedDuration ??
    defaults.estimatedDuration ??
    defaults.estimated_duration ??
    null;
  const deadlineSource = extractDeadline(raw);
  const parsedDeadline = parseDeadline(deadlineSource || '', new Date());
  const parsedPriority = extractPriority(raw);
  const parsedTags = extractTags(raw);

  return {
    title: extractTitle(raw),
    deadline: parsedDeadline || defaults.deadline || null,
    estimatedDuration: duration,
    difficulty: inferDifficulty(duration || 30, raw),
    priority: parsedPriority ?? defaults.priority ?? null,
    tags: parsedTags.length > 0 ? parsedTags : defaults.tags || [],
    confidence: deadlineSource || parsedDuration || parsedPriority ? 0.9 : 0.5,
    rawInput: raw,
  };
};

/**
 * Fill only empty / unset fields — never overwrite explicit user input.
 */
export const mergeAutofillFields = (current, parsed) => {
  if (!parsed) return current;

  const next = { ...current };

  if (!String(next.title || '').trim() && parsed.title) {
    next.title = parsed.title;
  }
  if (!next.deadline && parsed.deadline) {
    next.deadline = parsed.deadline;
  }
  if (
    (next.estimatedDuration === '' ||
      next.estimatedDuration === null ||
      next.estimatedDuration === undefined) &&
    parsed.estimatedDuration != null
  ) {
    next.estimatedDuration = parsed.estimatedDuration;
  }
  if (!next.difficulty && parsed.difficulty) {
    next.difficulty = parsed.difficulty;
  }
  if (
    (next.priority === '' || next.priority === null || next.priority === undefined) &&
    parsed.priority != null
  ) {
    next.priority = parsed.priority;
  }
  if ((!next.tags || next.tags.length === 0) && parsed.tags?.length > 0) {
    next.tags = parsed.tags;
  }

  return next;
};

export const normalizeTaskBehavior = (task = {}) => {
  const urgencyScore = Number(task.urgency_score ?? task.urgencyScore ?? 0);
  const missedCount = Number(task.missed_count ?? task.missedCount ?? 0);
  const delayedCount = Number(task.delayed_count ?? task.delayedCount ?? 0);

  return {
    start_time: task.start_time || task.startTime || null,
    urgency_score: Number.isFinite(urgencyScore) ? urgencyScore : 0,
    missed_count: Number.isFinite(missedCount) ? missedCount : 0,
    delayed_count: Number.isFinite(delayedCount) ? delayedCount : 0,
    consecutive_misses: Number(task.consecutive_misses ?? task.consecutiveMisses ?? 0) || 0,
  };
};

export const buildTaskBehaviorUpdate = (task = {}, action, options = {}) => {
  const now = new Date();
  const behavior = normalizeTaskBehavior(task);
  const urgencyDelta = Number(options.urgencyDelta ?? (action === 'delay' ? 1 : action === 'skip' ? 2 : 0));
  const delayMinutes = Number(options.delayMinutes ?? 0);
  const nextStartTime = delayMinutes > 0 ? new Date(now.getTime() + delayMinutes * 60 * 1000).toISOString() : null;

  if (action === 'start') {
    return {
      start_time: behavior.start_time || now.toISOString(),
      started_at: now.toISOString(),
      last_started_at: now.toISOString(),
      urgency_score: behavior.urgency_score,
      consecutive_misses: 0,
      missed_count: behavior.missed_count,
      delayed_count: behavior.delayed_count,
      status: 'active',
      updatedAt: now.toISOString(),
    };
  }

  if (action === 'delay') {
    return {
      start_time: nextStartTime || behavior.start_time,
      scheduled_start_at: nextStartTime || behavior.start_time,
      delayed_count: behavior.delayed_count + 1,
      urgency_score: behavior.urgency_score + urgencyDelta,
      last_delayed_at: now.toISOString(),
      status: 'scheduled',
      updatedAt: now.toISOString(),
    };
  }

  if (action === 'skip') {
    return {
      missed_count: behavior.missed_count + 1,
      consecutive_misses: behavior.consecutive_misses + 1,
      urgency_score: behavior.urgency_score + urgencyDelta,
      last_missed_at: now.toISOString(),
      status: 'skipped',
      needs_reschedule: true,
      updatedAt: now.toISOString(),
    };
  }

  return {
    updatedAt: now.toISOString(),
  };
};

const getDeadlineWeight = (task, now = new Date()) => {
  const deadline = task.deadline || task.hardDeadline || task.softDeadline;
  const parsed = toDateOrNull(deadline);
  if (!parsed) return 10;

  const diffDays = Math.ceil((startOfDay(parsed) - startOfDay(now)) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 100;
  if (diffDays === 0) return 95;
  if (diffDays === 1) return 80;
  if (diffDays <= 3) return 65;
  if (diffDays <= 7) return 45;
  return 25;
};

const getManageabilityWeight = (task) => {
  const effort = (task.difficulty || task.estimatedEffort || task.effort_level || 'medium').toLowerCase();
  const duration = Number(task.estimatedDuration || task.estimated_duration || 60);
  const effortScore = effort === 'low' ? 90 : effort === 'medium' ? 70 : 45;
  const durationScore = duration <= 30 ? 90 : duration <= 60 ? 80 : duration <= 120 ? 60 : 35;
  return Math.round((effortScore + durationScore) / 2);
};

export const getMinimumViableDayTasks = (tasks = [], options = {}) => {
  const now = options.now || new Date();
  return [...tasks]
    .filter((task) => task.status !== 'completed' && !task.completed)
    .map((task) => {
      const behavior = normalizeTaskBehavior(task);
      const deadlineWeight = getDeadlineWeight(task, now);
      const manageabilityWeight = getManageabilityWeight(task);
      const urgencyWeight = clamp(behavior.urgency_score * 10, 0, 100);
      const priorityScore = clamp(
        (Number(task.priorityScore || 0) * 0.35) +
        (behavior.urgency_score * 8) +
        (deadlineWeight * 0.35) +
        (manageabilityWeight * 0.2) +
        (behavior.missed_count * 10),
        0,
        100
      );

      return {
        ...task,
        behaviorPriorityScore: priorityScore,
        behaviorDeadlineScore: deadlineWeight,
        behaviorManageabilityScore: manageabilityWeight,
        behaviorUrgencyScore: urgencyWeight,
      };
    })
    .sort((a, b) => {
      const scoreDiff = (b.behaviorPriorityScore || 0) - (a.behaviorPriorityScore || 0);
      if (scoreDiff !== 0) return scoreDiff;

      const aDeadline = getDeadlineWeight(a, now);
      const bDeadline = getDeadlineWeight(b, now);
      if (aDeadline !== bDeadline) return bDeadline - aDeadline;

      const aDuration = Number(a.estimatedDuration || a.estimated_duration || 60);
      const bDuration = Number(b.estimatedDuration || b.estimated_duration || 60);
      return aDuration - bDuration;
    })
    .slice(0, 3);
};

export const calculateMomentumScore = ({
  tasks = [],
  sessions = [],
  deepWorkMinutes = null,
  previousScore = null,
} = {}) => {
  const incompleteTasks = tasks.filter((task) => !task.completed);
  const completedTasks = tasks.filter((task) => task.completed);

  const startedOnTimeCount = tasks.filter((task) => {
    const behavior = normalizeTaskBehavior(task);
    return behavior.start_time && behavior.delayed_count === 0;
  }).length;

  const startedRate = tasks.length > 0 ? startedOnTimeCount / tasks.length : 0;
  const completedRate = tasks.length > 0 ? completedTasks.length / tasks.length : 0;
  const deepWork = deepWorkMinutes ?? sessions.reduce((sum, session) => sum + Number(session.duration || 0), 0);

  const deepWorkScore = clamp((deepWork / 180) * 100, 0, 100);
  const score = clamp(
    Math.round((startedRate * 35) + (completedRate * 35) + (deepWorkScore * 0.3)),
    0,
    100
  );

  const trend = typeof previousScore === 'number'
    ? score > previousScore + 3
      ? 'up'
      : score < previousScore - 3
        ? 'down'
        : 'stable'
    : 'stable';

  return {
    momentum_score: score,
    trend,
    started_on_time_rate: Math.round(startedRate * 100),
    completed_rate: Math.round(completedRate * 100),
    deep_work_minutes: Math.round(deepWork),
    incomplete_tasks: incompleteTasks.length,
  };
};

export const loadPreviousMomentumScore = (userId) => {
  if (typeof window === 'undefined' || !userId) return null;

  try {
    const raw = window.localStorage.getItem(`zen_momentum_${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Number(parsed?.score ?? null);
  } catch (error) {
    return null;
  }
};

export const saveMomentumScore = (userId, score) => {
  if (typeof window === 'undefined' || !userId) return;

  try {
    window.localStorage.setItem(`zen_momentum_${userId}`, JSON.stringify({
      score,
      savedAt: new Date().toISOString(),
    }));
  } catch (error) {
    // Ignore persistence errors in constrained environments.
  }
};

export const buildEndOfDayRescheduleList = (tasks = []) => {
  return tasks
    .filter((task) => task.status !== 'completed' && !task.completed)
    .sort((a, b) => {
      const aUrgency = Number(a.urgency_score || a.urgencyScore || 0);
      const bUrgency = Number(b.urgency_score || b.urgencyScore || 0);
      if (bUrgency !== aUrgency) return bUrgency - aUrgency;

      const aMisses = Number(a.missed_count || a.missedCount || 0);
      const bMisses = Number(b.missed_count || b.missedCount || 0);
      if (bMisses !== aMisses) return bMisses - aMisses;

      const aDeadline = getDeadlineWeight(a);
      const bDeadline = getDeadlineWeight(b);
      if (bDeadline !== aDeadline) return bDeadline - aDeadline;

      return Number(a.estimatedDuration || a.estimated_duration || 60) - Number(b.estimatedDuration || b.estimated_duration || 60);
    })
    .map((task) => ({
      ...task,
      urgency_score: Number(task.urgency_score || task.urgencyScore || 0) + 1,
    }));
};

export const getBehaviorSummary = (tasks = [], sessions = []) => {
  const momentum = calculateMomentumScore({ tasks, sessions });
  const mvdTasks = getMinimumViableDayTasks(tasks);
  const failedSlots = tasks
    .filter((task) => (task.missed_count || task.missedCount || 0) >= 3 || (task.consecutive_misses || task.consecutiveMisses || 0) >= 3)
    .length;

  return {
    momentum,
    mvdTasks,
    failedSlots,
    needsAdjustment: failedSlots > 0 || momentum.momentum_score < 60,
  };
};

export const formatTaskDuration = (task) => {
  const duration = Number(task.estimatedDuration || task.estimated_duration || task.averagePomodorosRequired || 60);
  if (!duration) return '60 min';
  if (duration >= 60) {
    const hours = Math.floor(duration / 60);
    const mins = duration % 60;
    return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
  }
  return `${duration} min`;
};

export const updateEstimatedDuration = (task = {}, actualMinutes) => {
  const actual = Number(actualMinutes);
  if (!Number.isFinite(actual) || actual <= 0) {
    return {
      estimatedDuration: Number(task.estimatedDuration || task.estimated_duration || 60),
      averageActualDuration: Number(task.averageActualDuration || actualMinutes || 0) || 0,
      estimationSamples: Number(task.estimationSamples || 0),
    };
  }

  const previousEstimate = Number(task.estimatedDuration || task.estimated_duration || actual);
  const sampleCount = Number(task.estimationSamples || 0);
  const nextEstimate = sampleCount <= 0
    ? actual
    : Math.round((previousEstimate * 0.7) + (actual * 0.3));

  const averageActualDuration = sampleCount <= 0
    ? actual
    : Math.round(((Number(task.averageActualDuration || previousEstimate) * sampleCount) + actual) / (sampleCount + 1));

  return {
    estimatedDuration: clamp(nextEstimate, 5, 600),
    averageActualDuration: clamp(averageActualDuration, 5, 600),
    estimationSamples: sampleCount + 1,
    lastActualDuration: actual,
  };
};

export const buildWeeklyAdjustment = ({ tasks = [], sessions = [], previousAdjustment = null } = {}) => {
  const completedTasks = tasks.filter((task) => task.completed);
  const completionRate = tasks.length > 0 ? completedTasks.length / tasks.length : 0;
  const deepWorkMinutes = sessions.reduce((sum, session) => sum + Number(session.duration || 0), 0);
  const momentum = calculateMomentumScore({ tasks, sessions, deepWorkMinutes, previousScore: previousAdjustment?.momentum_score });

  const workloadFactor = completionRate < 0.6
    ? 0.8
    : completionRate < 0.8
      ? 0.9
      : 1;

  const difficultyBias = momentum.trend === 'down'
    ? { high: 0.8, medium: 0.95, low: 1.15 }
    : momentum.trend === 'up'
      ? { high: 1.1, medium: 1, low: 0.95 }
      : { high: 1, medium: 1, low: 1 };

  return {
    completion_rate: Math.round(completionRate * 100),
    momentum_score: momentum.momentum_score,
    trend: momentum.trend,
    workload_factor: workloadFactor,
    difficulty_bias: difficultyBias,
    deep_work_minutes: momentum.deep_work_minutes,
    recommended_daily_focus_blocks: completionRate < 0.6 ? 3 : completionRate < 0.8 ? 4 : 5,
    generatedAt: new Date().toISOString(),
  };
};

export const loadWeeklyAdjustment = () => {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem('zen_weekly_adjustment');
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
};

export const saveWeeklyAdjustment = (adjustment) => {
  if (typeof window === 'undefined' || !adjustment) return;

  try {
    window.localStorage.setItem('zen_weekly_adjustment', JSON.stringify(adjustment));
  } catch (error) {
    // Ignore storage failures.
  }
};

export const saveActionCue = (cue) => {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem('zen_action_cue', JSON.stringify({
      ...cue,
      updatedAt: new Date().toISOString(),
    }));
  } catch (error) {
    // Ignore storage failures.
  }
};

export const loadActionCue = () => {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem('zen_action_cue');
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
};

export const summarizePlanLoad = (tasks = []) => {
  const totalMinutes = tasks.reduce((sum, task) => sum + Number(task.estimatedDuration || task.estimated_duration || 60), 0);
  return {
    totalMinutes,
    totalHours: Math.round((totalMinutes / 60) * 10) / 10,
  };
};

export const sortTasksByBehavior = (tasks = []) => {
  return [...tasks].sort((a, b) => {
    const aBehavior = normalizeTaskBehavior(a);
    const bBehavior = normalizeTaskBehavior(b);

    if ((bBehavior.urgency_score || 0) !== (aBehavior.urgency_score || 0)) {
      return (bBehavior.urgency_score || 0) - (aBehavior.urgency_score || 0);
    }

    if ((bBehavior.missed_count || 0) !== (aBehavior.missed_count || 0)) {
      return (bBehavior.missed_count || 0) - (aBehavior.missed_count || 0);
    }

    const aDeadline = getDeadlineWeight(a);
    const bDeadline = getDeadlineWeight(b);
    if (bDeadline !== aDeadline) return bDeadline - aDeadline;

    return PRIORITY_WEIGHT[(b.estimatedEffort || b.effort_level || 'medium').toLowerCase()] -
      PRIORITY_WEIGHT[(a.estimatedEffort || a.effort_level || 'medium').toLowerCase()];
  });
};

export const getDayLabel = (date) => format(toDateOrNull(date) || new Date(), 'EEE');

export const estimateTaskDuration = (task, allCompletedTasks = [], projects = new Map()) => {
  // If user has already provided a duration, use that
  if (task.estimatedDuration || task.estimated_duration) {
    return {
      duration: Number(task.estimatedDuration || task.estimated_duration),
      isEstimate: false
    };
  }

  // Heuristic 1: Use historical completion times for similar tasks
  if (allCompletedTasks.length > 0) {
    // First, check by project
    const projectTasks = allCompletedTasks.filter(t => t.projectId === task.projectId);
    // Then check by similar keywords in title
    const taskTitleLower = task.title?.toLowerCase() || '';
    const similarTasks = allCompletedTasks.filter(t => {
      const tTitleLower = t.title?.toLowerCase() || '';
      // Check if they share keywords
      const keywords = ['read', 'review', 'revise', 'study', 'homework', 'project', 'email', 'meeting', 'workout', 'gym', 'research', 'write'];
      const hasMatchingKeyword = keywords.some(kw => 
        (taskTitleLower.includes(kw) && tTitleLower.includes(kw))
      );
      return hasMatchingKeyword || t.projectId === task.projectId;
    });
    
    if (similarTasks.length > 0) {
      const total = similarTasks.reduce((sum, t) => {
        return sum + Number(t.averageActualDuration || t.estimatedDuration || 60);
      }, 0);
      const avg = Math.round(total / similarTasks.length);
      return {
        duration: clamp(avg, 5, 600),
        isEstimate: true
      };
    }
  }

  // Heuristic 2: Use keyword-based estimation
  const titleLower = task.title?.toLowerCase() || '';
  const keywordDurations = [
    { keywords: ['meeting'], duration: 30 },
    { keywords: ['email'], duration: 15 },
    { keywords: ['read', 'review', 'revise', 'study', 'homework'], duration: 45 },
    { keywords: ['workout', 'gym'], duration: 60 },
    { keywords: ['research', 'project'], duration: 90 },
    { keywords: ['write'], duration: 60 }
  ];

  for (const { keywords, duration } of keywordDurations) {
    if (keywords.some(kw => titleLower.includes(kw))) {
      return {
        duration,
        isEstimate: true
      };
    }
  }

  // Default estimate
  return {
    duration: 30,
    isEstimate: true
  };
};

export const getTaskWindowKey = (task) => {
  const parsed = toDateOrNull(task.start_time || task.startTime || task.scheduled_start_at);
  if (!parsed) return null;
  return `${formatDayIndex(parsed)}_${parsed.getHours()}`;
};
