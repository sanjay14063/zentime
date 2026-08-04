import { startOfWeek } from 'date-fns';
import { generateWeeklySchedule, getDayScheduleFromWeekly } from './weeklyPlanner';
import { estimateTaskDuration as estimateDurationRich } from './taskBehaviorEngine';
import { normalizeTaskFromDb, normalizeTimetableBlock, timeStringToMinutes } from './normalization';
import { computeProjectBlocking } from './executionOrdering';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const toLocalDateKey = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const addDays = (date, days) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const minutesFromDate = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return (date.getHours() * 60) + date.getMinutes();
};

const normalizeEnergy = (value) => {
  if (value === 'high' || value === 'low') return value;
  return 'medium';
};

const taskEnergy = (task) => normalizeEnergy(task.difficulty === 'high' ? 'high' : task.difficulty === 'low' ? 'low' : 'medium');

const parsePeakRanges = (peakHours = []) =>
  peakHours
    .map((range) => {
      const [start, end] = String(range).split('-');
      return {
        start: timeStringToMinutes(start),
        end: timeStringToMinutes(end),
      };
    })
    .filter((range) => range.end > range.start);

const getWindowEnergy = (window, peakRanges) => {
  const midpoint = window.startMinutes + ((window.endMinutes - window.startMinutes) / 2);
  return peakRanges.some((range) => midpoint >= range.start && midpoint < range.end) ? 'high' : 'medium';
};

const energyFit = (task, window, peakRanges) => {
  const energy = taskEnergy(task);
  const windowEnergy = getWindowEnergy(window, peakRanges);
  if (energy === windowEnergy) return 3;
  if (energy === 'low' && windowEnergy !== 'high') return 2;
  if (energy === 'high' && windowEnergy === 'high') return 3;
  return 1;
};

const normalizeDifficulty = (value) => {
  if (typeof value === 'number') return Math.max(1, Math.min(10, value));
  const map = { low: 3, medium: 5, high: 8 };
  return map[value] || 5;
};

const normalizePriority = (task) => {
  if (typeof task.priority === 'number') return Math.max(1, Math.min(10, task.priority));
  if (typeof task.personalImportance === 'number') return Math.max(1, Math.min(10, task.personalImportance * 2));
  const fromScore = Number(task.priorityScore || 0);
  if (fromScore > 0) return Math.max(1, Math.min(10, Math.round(fromScore / 10)));
  return 5;
};

export const estimateTaskDuration = (task = {}, completedTasks = [], projects = new Map()) => {
  const rich = estimateDurationRich(task, completedTasks, projects);
  if (rich?.duration > 0 && !rich.isEstimate) return rich.duration;
  if (rich?.duration > 0) return rich.duration;

  const explicit = Number(
    task.duration ??
    task.estimatedDuration ??
    task.estimated_duration ??
    task.durationMinutes
  );
  if (Number.isFinite(explicit) && explicit > 0) return explicit;

  const text = `${task.title || ''} ${task.name || ''} ${task.rawInput || ''} ${Array.isArray(task.tags) ? task.tags.join(' ') : ''}`.toLowerCase();
  if (/\b(quick|small|tiny|minor|email|call|reply|fix)\b/.test(text)) return 15;
  if (/\b(homework|assignment|worksheet|problem set|practice)\b/.test(text)) return 45;
  if (/\b(study|revise|review|prepare|exam|quiz)\b/.test(text)) return 60;
  if (/\b(project|research|essay|paper|presentation|build|implement)\b/.test(text)) return 90;
  return 30;
};

const getTaskIdentity = (task = {}) => task.id || task.taskId || task.linkedTaskId || null;

export const mapTaskForScheduler = (task) => ({
  id: getTaskIdentity(task),
  name: task.title || task.name || task.rawInput || 'Untitled task',
  priority: normalizePriority(task),
  difficulty: normalizeDifficulty(task.difficulty),
  duration: estimateTaskDuration(task),
  deadline: task.deadline || task.hardDeadline || task.softDeadline || null,
  taskId: getTaskIdentity(task),
  completed: task.completed,
  status: task.status,
  projectId: task.projectId || null,
  sortOrder: task.sortOrder ?? task.projectOrder ?? null,
  blockedByTaskId: task.blockedByTaskId || null,
  blockedByTitle: task.blockedByTitle || null,
});

export const buildBlockedRanges = (events = []) =>
  events
    .filter((event) => event.start && event.end)
    .map((event) => ({
      start: event.start,
      end: event.end,
      title: event.title || event.name || 'Commitment',
      sourceType: event.sourceType || event.type || 'commitment',
      id: event.id,
    }));

const normalizeBlockedRange = (event, targetDate) => {
  const start = event.start instanceof Date ? event.start : new Date(event.start);
  const end = event.end instanceof Date ? event.end : new Date(event.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (toLocalDateKey(start) !== toLocalDateKey(targetDate)) return null;

  const startMinutes = minutesFromDate(start);
  const endMinutes = toLocalDateKey(end) !== toLocalDateKey(start) && end > start
    ? 24 * 60
    : minutesFromDate(end);
  if (startMinutes == null || endMinutes == null || endMinutes <= startMinutes) return null;

  return normalizeTimetableBlock({
    id: event.id || `${event.title || 'commitment'}-${start.toISOString()}`,
    name: event.title || event.name || 'Commitment',
    startMinutes,
    endMinutes,
    priority: 0,
    difficulty: 'low',
    type: 'unscheduled',
    sourceType: event.sourceType || 'commitment',
    readOnly: true,
  });
};

const normalizeTasksForScheduler = (tasks = []) =>
  tasks
    .map((task) => {
      const normalized = normalizeTaskFromDb({
        ...task,
        id: getTaskIdentity(task),
        title: task.title || task.name || task.rawInput || '',
        estimatedDuration: task.estimatedDuration ?? task.estimated_duration ?? task.duration ?? null,
      });
      return {
        ...task,
        ...normalized,
        id: getTaskIdentity(normalized) || getTaskIdentity(task),
        title: normalized.title || task.title || task.name || task.rawInput || 'Untitled task',
        estimatedDuration: estimateTaskDuration({ ...task, ...normalized }),
      };
    })
    .filter((task) => task.id && task.title);

export const auditTaskExecutability = (tasks = [], projects = new Map()) => {
  const normalizedTasks = normalizeTasksForScheduler(tasks);
  const blockingMeta = computeProjectBlocking(normalizedTasks, projects);
  const completedTasks = [];
  const blockedTasks = [];
  const executableTasks = [];

  normalizedTasks.forEach((task) => {
    if (task.completed || task.status === 'completed') {
      completedTasks.push({ ...task, blockedReason: 'Task is completed.' });
      return;
    }

    const meta = blockingMeta.get(task.id);
    if (meta?.isBlocked || task.isBlocked) {
      blockedTasks.push({
        ...task,
        blockedByTaskId: meta?.blockedByTaskId || task.blockedByTaskId || null,
        blockedByTitle: meta?.blockedByTitle || task.blockedByTitle || 'Previous task',
        blockedReason: `Blocked by ${meta?.blockedByTitle || task.blockedByTitle || 'a previous task'}.`,
      });
      return;
    }

    executableTasks.push(task);
  });

  return { normalizedTasks, executableTasks, blockedTasks, completedTasks };
};

export const buildWindows = ({ startMinutes, endMinutes, blockedBlocks, nowMinutes, targetDate }) => {
  const isToday = toLocalDateKey(targetDate) === toLocalDateKey(new Date());
  const effectiveStart = isToday
    ? Math.max(startMinutes, Math.ceil((nowMinutes + 10) / 15) * 15)
    : startMinutes;
  const windows = [];
  let cursor = effectiveStart;

  blockedBlocks
    .filter((block) => block.endMinutes > effectiveStart && block.startMinutes < endMinutes)
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .forEach((block) => {
      const blockStart = clamp(block.startMinutes, effectiveStart, endMinutes);
      const blockEnd = clamp(block.endMinutes, effectiveStart, endMinutes);
      if (blockStart - cursor >= 25) {
        windows.push({ startMinutes: cursor, endMinutes: blockStart });
      }
      cursor = Math.max(cursor, blockEnd);
    });

  if (endMinutes - cursor >= 25) {
    windows.push({ startMinutes: cursor, endMinutes });
  }

  return windows;
};

const scoreTaskForDay = (task, targetDate) => {
  const base = Number(task.priority || 5) * 10;
  const deadline = task.deadline ? new Date(task.deadline) : null;
  if (!deadline || Number.isNaN(deadline.getTime())) return base;

  const targetStart = new Date(targetDate);
  targetStart.setHours(0, 0, 0, 0);
  const deadlineStart = new Date(deadline);
  deadlineStart.setHours(0, 0, 0, 0);
  const days = Math.ceil((deadlineStart - targetStart) / 86400000);
  if (days < 0) return base + 60;
  if (days === 0) return base + 50;
  if (days === 1) return base + 35;
  if (days <= 3) return base + 20;
  return base;
};

const orderTasks = (tasks, targetDate) =>
  [...tasks]
    .filter((task) => task.taskId && task.name && !task.completed && task.status !== 'completed')
    .sort((a, b) => {
      const scoreDiff = scoreTaskForDay(b, targetDate) - scoreTaskForDay(a, targetDate);
      if (scoreDiff !== 0) return scoreDiff;
      return String(a.name).localeCompare(String(b.name));
    });

const placeTasks = ({ tasks, windows, targetDate, peakRanges, maxFocusMinutes = 300 }) => {
  const scheduled = [];
  const deferred = [];
  let usedFocusMinutes = 0;

  orderTasks(tasks, targetDate).forEach((task) => {
    const desiredDuration = clamp(Number(task.duration || 60), 25, 120);
    const duration = desiredDuration <= 35 ? 30 : desiredDuration <= 65 ? 60 : 90;

    if (usedFocusMinutes + duration > maxFocusMinutes) {
      deferred.push({ ...task, unscheduledReason: 'Focus capacity reached for this day.' });
      return;
    }

    const rankedWindows = windows
      .map((window, index) => ({ window, index, fit: energyFit(task, window, peakRanges) }))
      .filter(({ window }) => window.endMinutes - window.startMinutes >= duration)
      .sort((a, b) => {
        if (b.fit !== a.fit) return b.fit - a.fit;
        return a.window.startMinutes - b.window.startMinutes;
      });

    const candidate = rankedWindows[0];
    if (!candidate) {
      deferred.push({ ...task, unscheduledReason: 'No open time block is large enough.' });
      return;
    }

    const startMinutes = candidate.window.startMinutes;
    const endMinutes = startMinutes + duration;
    scheduled.push(normalizeTimetableBlock({
      id: `${task.taskId}-${toLocalDateKey(targetDate)}-${startMinutes}`,
      taskId: task.taskId,
      name: task.name,
      startMinutes,
      endMinutes,
      priority: task.priority,
      difficulty: task.difficulty,
      type: 'scheduled',
      sourceType: 'task',
      why: task.deadline ? 'Placed around your commitments and deadline.' : 'Fits available focus time.',
    }));

    usedFocusMinutes += duration;
    const window = windows[candidate.index];
    const nextStart = endMinutes + 10;
    if (window.endMinutes - nextStart >= 25) {
      windows[candidate.index] = { ...window, startMinutes: nextStart };
    } else {
      windows.splice(candidate.index, 1);
    }
  });

  return { scheduled, deferred, usedFocusMinutes };
};

const logScheduleDiagnostics = (diagnostics) => {
  if (!import.meta.env?.DEV) return;
  console.groupCollapsed(`[ZenTime schedule] ${diagnostics.date}`);
  console.table({
    tasks: diagnostics.taskCount,
    commitments: diagnostics.commitmentCount,
    executable: diagnostics.executableTaskCount,
    blocked: diagnostics.blockedTaskCount,
    scheduled: diagnostics.scheduledTaskCount,
    deferred: diagnostics.deferredTaskCount,
  });
  if (diagnostics.blockedTasks.length > 0) {
    console.table(diagnostics.blockedTasks.map((task) => ({
      id: task.id,
      title: task.title,
      reason: task.blockedReason,
      blockedBy: task.blockedByTitle,
    })));
  }
  if (diagnostics.deferredTasks.length > 0) {
    console.table(diagnostics.deferredTasks.map((task) => ({
      id: task.taskId || task.id,
      title: task.name || task.title,
      reason: task.unscheduledReason,
      duration: task.duration,
    })));
  }
  console.groupEnd();
};

export const generateSchedule = ({
  tasks,
  projects = new Map(),
  startTime = '08:00',
  endTime = '20:00',
  blockedTimes = [],
  peakHours = [],
  targetDate = new Date(),
  focusCapacityMinutes = 300,
  autoPlanTomorrow = true,
  // Weekly planner inputs (optional — enables unified engine)
  weekStart = null,
  userBlocks = [],
  recurringAnchors = [],
  oneOffEvents = [],
  googleCalendarEvents = [],
} = {}) => {
  const now = new Date();
  const requestedDate = targetDate instanceof Date ? targetDate : new Date(targetDate);
  const dayEndMinutes = timeStringToMinutes(endTime);
  const nowMinutes = (now.getHours() * 60) + now.getMinutes();
  const isLateInDay =
    autoPlanTomorrow &&
    toLocalDateKey(requestedDate) === toLocalDateKey(now) &&
    dayEndMinutes - nowMinutes < 45;

  const planDate = requestedDate;
  const resolvedWeekStart = weekStart || startOfWeek(planDate, { weekStartsOn: 1 });

  const weeklyPlan = generateWeeklySchedule({
    tasks,
    projects,
    weekStart: resolvedWeekStart,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    peakHours,
    startTime,
    endTime,
    baseFocusCapacityMinutes: focusCapacityMinutes,
    planFromDate: now,
  });

  const daySchedule = getDayScheduleFromWeekly(weeklyPlan, planDate);

  return {
    ...daySchedule,
    weeklyPlan,
    strategy: {
      ...weeklyPlan.strategy,
      isLateInDay,
      recommendation: isLateInDay
        ? `${weeklyPlan.strategy?.recommendation || 'Plan ready.'} It's late — wrap up or preview tomorrow.`
        : weeklyPlan.strategy?.recommendation,
    },
  };
};

export const generateDayPlan = async (options) => generateSchedule(options);
