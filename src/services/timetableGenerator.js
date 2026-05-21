/**
 * Timetable Generation Engine
 * 
 * Core design principles:
 * - Front-load work, not push toward deadlines
 * - Burnout prevention enforced by system
 * - Procrastination treated as behavioral signal
 * - Planning → Execution → Review closed loop
 * 
 * Generation runs in 5 layers:
 * 1. Non-negotiable blocking (sleep, anchors, events)
 * 2. Burnout guardrails (max deep-work, breaks, cutoffs)
 * 3. Anti-procrastination front-loading (distribute early, starter sessions)
 * 4. Energy matching (high-load → high-energy, low-load → low-energy)
 * 5. Flexibility buffers (unallocated blocks for overruns)
 */

import { getNextBestTask } from './priorityEngine';
import { sortTasksByBehavior, getMinimumViableDayTasks, loadWeeklyAdjustment } from './taskBehaviorEngine';
import { addDays, addMinutes, setHours, setMinutes, startOfDay, endOfDay, isSameDay, format, parse, startOfWeek } from 'date-fns';

/**
 * Generate weekly execution plan
 * 
 * @param {Object} params
 *   - weekStart: Date (start of week)
 *   - tasks: Array of incomplete tasks
 *   - recurringAnchors: Array of recurring commitments
 *   - oneOffEvents: Array of one-off events
 *   - energyCheckIns: Array of energy check-ins (for pattern learning)
 *   - energyProfiles: Array of learned energy patterns
 *   - context: Priority engine context
 *   - userPreferences: { dayStartHour, dayEndHour, eveningCutoff, maxDeepWorkBlocks, minBreakBetweenSessions }
 * @returns {Object} - { dailyPlans, warnings, tradeoffs }
 */
export const generateWeeklyPlan = (params) => {
  const {
    weekStart = startOfWeek(new Date(), { weekStartsOn: 1 }),
    tasks = [],
    recurringAnchors = [],
    oneOffEvents = [],
    fixedEvents = [],
    energyCheckIns = [],
    energyProfiles = [],
    context = {},
    userPreferences = {
      dayStartHour: 8,
      dayEndHour: 20,
      eveningCutoff: 18, // No scheduling after 6 PM
      maxDeepWorkBlocks: 4, // Max 4 deep-work blocks per day
      minBreakBetweenSessions: 15, // 15 min break between heavy sessions
    },
  } = params;
  const adaptiveSettings = params.adaptiveSettings || loadWeeklyAdjustment() || {};
  const resolvedPreferences = {
    ...userPreferences,
    maxDeepWorkBlocks: adaptiveSettings.recommended_daily_focus_blocks || userPreferences.maxDeepWorkBlocks,
  };

  const dailyPlans = [];
  const warnings = [];
  const tradeoffs = [];

  // Generate plan for each day of the week
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const date = addDays(weekStart, dayOffset);
    const dayPlan = generateDailyPlan({
      date,
      tasks,
      recurringAnchors,
      oneOffEvents,
      fixedEvents,
      energyCheckIns,
      energyProfiles,
      context,
      userPreferences: resolvedPreferences,
    });

    dailyPlans.push(dayPlan);
    
    // Collect warnings and tradeoffs
    if (dayPlan.warnings.length > 0) {
      warnings.push(...dayPlan.warnings.map(w => ({ ...w, date: date.toISOString() })));
    }
    if (dayPlan.tradeoffs.length > 0) {
      tradeoffs.push(...dayPlan.tradeoffs.map(t => ({ ...t, date: date.toISOString() })));
    }
  }

  // Apply anti-procrastination front-loading across the week
  const frontLoadedPlans = applyFrontLoading(dailyPlans, tasks, context);

  return {
    dailyPlans: frontLoadedPlans,
    warnings,
    tradeoffs,
    weekStart: weekStart.toISOString(),
  };
};

/**
 * Generate daily execution plan (single day)
 * 
 * Implements all 5 layers of generation
 */
export const generateDailyPlan = (params) => {
  const {
    date,
    tasks = [],
    recurringAnchors = [],
    oneOffEvents = [],
    fixedEvents = [],
    energyCheckIns = [],
    energyProfiles = [],
    context = {},
    userPreferences = {},
  } = params;
  const adaptiveSettings = params.adaptiveSettings || loadWeeklyAdjustment() || {};
  const resolvedUserPreferences = {
    ...userPreferences,
    maxDeepWorkBlocks: adaptiveSettings.recommended_daily_focus_blocks || userPreferences.maxDeepWorkBlocks,
  };

  // LAYER 1: Non-negotiable blocking
  const availableWindows = getAvailableWindows(date, recurringAnchors, oneOffEvents, fixedEvents, resolvedUserPreferences);
  
  // LAYER 2: Burnout guardrails
  const guardrails = applyBurnoutGuardrails(availableWindows, resolvedUserPreferences);
  
  // LAYER 3: Anti-procrastination front-loading (handled at weekly level)
  // LAYER 4: Energy matching
  // LAYER 5: Flexibility buffers
  
  // Get tasks for this day (prioritized)
  const prioritizedTasks = getPrioritizedTasks(tasks, context);
  const mvdTasks = getMinimumViableDayTasks(tasks, { now: date });

  const availableCapacity = guardrails.availableWindows.reduce((sum, window) => sum + window.duration, 0);
  const workloadMinutes = prioritizedTasks.reduce((sum, item) => {
    const task = item.task;
    const taskMinutes = Number(task.estimatedDuration || task.estimated_duration || estimatePomodoros(task) * 25);
    return sum + taskMinutes;
  }, 0);

  let tasksForScheduling = prioritizedTasks;
  const deferredTasks = [];

  if (workloadMinutes > availableCapacity) {
    const capacityLimit = Math.max(0, availableCapacity * 0.9);
    let runningTotal = 0;

    tasksForScheduling = prioritizedTasks.filter((item) => {
      const taskMinutes = Number(item.task.estimatedDuration || item.task.estimated_duration || estimatePomodoros(item.task) * 25);
      if (runningTotal + taskMinutes <= capacityLimit) {
        runningTotal += taskMinutes;
        return true;
      }

      deferredTasks.push(item.task);
      return false;
    });
  }
  
  // Place tasks with energy matching
  const { focusBlocks, bufferBlocks, recoveryBlocks, cognitiveLoadScore } = placeTasksWithEnergyMatching(
    guardrails.availableWindows,
    tasksForScheduling,
    energyProfiles,
    date,
    resolvedUserPreferences
  );

  // Generate warnings
  const warnings = generateWarnings(focusBlocks, cognitiveLoadScore, resolvedUserPreferences, {
    overloaded: workloadMinutes > availableCapacity,
    availableCapacity,
    workloadMinutes,
    deferredTasks,
  });
  
  // Generate tradeoffs
  const tradeoffs = generateTradeoffs(focusBlocks, tasksForScheduling, deferredTasks);

  return {
    date: date.toISOString().split('T')[0],
    focusBlocks,
    bufferBlocks,
    recoveryBlocks,
    cognitiveLoadScore,
    warnings,
    tradeoffs,
    committed: false,
    committedAt: null,
    completedBlocks: [],
    missedBlocks: [],
    mvdTasks,
    overloadDetected: workloadMinutes > availableCapacity,
    overloadedMinutes: Math.max(0, workloadMinutes - availableCapacity),
    deferredTasks: deferredTasks.map((task) => task.id),
  };
};

/**
 * LAYER 1: Get available time windows after blocking non-negotiable commitments
 */
const getAvailableWindows = (date, recurringAnchors, oneOffEvents, fixedEvents, userPreferences) => {
  const windows = [];
  const dayOfWeek = format(date, 'EEEE').toLowerCase();
  const dayIndex = date.getDay(); // 0=Sunday, 1=Monday, etc.
  
  // Start with full day
  let currentTime = setMinutes(setHours(new Date(date), userPreferences.dayStartHour || 8), 0);
  const dayEnd = setMinutes(setHours(new Date(date), userPreferences.dayEndHour || 20), 0);
  const eveningCutoff = setMinutes(setHours(new Date(date), userPreferences.eveningCutoff || 18), 0);

  // Collect all blocked times
  const blockedRanges = [];

  // Add recurring anchors for this day
  recurringAnchors.forEach(anchor => {
    // Check if anchor applies to this day
    const anchorDayIndex = anchor.daysOfWeek.includes(dayIndex === 0 ? 7 : dayIndex); // Convert Sunday=0 to Sunday=7
    if (anchorDayIndex || anchor.daysOfWeek.includes(dayIndex)) {
      const [startHour, startMin] = anchor.startTime.split(':').map(Number);
      const [endHour, endMin] = anchor.endTime.split(':').map(Number);
      
      const blockStart = setMinutes(setHours(new Date(date), startHour), startMin);
      const blockEnd = setMinutes(setHours(new Date(date), endHour), endMin);
      
      blockedRanges.push({
        start: blockStart,
        end: blockEnd,
        type: 'anchor',
        rigidity: anchor.rigidityLevel,
      });
    }
  });

  // Add one-off events for this day
  oneOffEvents.forEach(event => {
    const eventStart = new Date(event.start);
    const eventEnd = new Date(event.end);
    
    if (isSameDay(eventStart, date)) {
      blockedRanges.push({
        start: eventStart,
        end: eventEnd,
        type: 'event',
        rigidity: 'hard',
      });
    }
  });

  // Add hard calendar constraints, including Google Calendar imports
  fixedEvents.forEach(event => {
    const eventStart = new Date(event.start);
    const eventEnd = new Date(event.end);

    if (isSameDay(eventStart, date)) {
      blockedRanges.push({
        start: eventStart,
        end: eventEnd,
        type: event.type || 'fixed',
        rigidity: 'hard',
      });
    }
  });

  // Sort blocked ranges by start time
  blockedRanges.sort((a, b) => a.start - b.start);

  // Extract available windows
  blockedRanges.forEach(block => {
    if (currentTime < block.start) {
      // Available window before this block
      const windowEnd = currentTime < eveningCutoff ? Math.min(block.start, eveningCutoff) : block.start;
      if (windowEnd > currentTime) {
        windows.push({
          start: new Date(currentTime),
          end: new Date(windowEnd),
          duration: (windowEnd - currentTime) / (1000 * 60), // minutes
        });
      }
    }
    currentTime = block.end > currentTime ? block.end : currentTime;
  });

  // Add remaining window after last block
  if (currentTime < eveningCutoff) {
    windows.push({
      start: new Date(currentTime),
      end: new Date(eveningCutoff),
      duration: (eveningCutoff - currentTime) / (1000 * 60),
    });
  }

  return windows;
};

/**
 * LAYER 2: Apply burnout guardrails
 */
const applyBurnoutGuardrails = (availableWindows, userPreferences) => {
  const maxDeepWorkBlocks = userPreferences.maxDeepWorkBlocks || 4;
  const minBreakBetweenSessions = userPreferences.minBreakBetweenSessions || 15;
  
  // Split windows to enforce breaks between heavy sessions
  const guardedWindows = [];
  let deepWorkCount = 0;

  availableWindows.forEach(window => {
    const windowDuration = window.duration;
    
    // If window is long enough for deep work (>60 min), enforce breaks
    if (windowDuration > 60 && deepWorkCount < maxDeepWorkBlocks) {
      // Split into deep-work block + break
      const deepWorkDuration = Math.min(90, windowDuration - minBreakBetweenSessions);
      const breakDuration = windowDuration - deepWorkDuration;
      
      guardedWindows.push({
        ...window,
        start: new Date(window.start),
        end: new Date(window.start.getTime() + deepWorkDuration * 60 * 1000),
        duration: deepWorkDuration,
        type: 'deep-work',
      });
      
      deepWorkCount++;
      
      // Add break window if significant
      if (breakDuration >= minBreakBetweenSessions) {
        guardedWindows.push({
          start: new Date(window.start.getTime() + deepWorkDuration * 60 * 1000),
          end: new Date(window.end),
          duration: breakDuration,
          type: 'break',
        });
      }
    } else {
      // Regular window (not deep work)
      guardedWindows.push({
        ...window,
        type: 'regular',
      });
    }
  });

  return {
    availableWindows: guardedWindows,
    deepWorkBlocksUsed: deepWorkCount,
    maxDeepWorkBlocks,
  };
};

/**
 * LAYER 3: Anti-procrastination front-loading (applied at weekly level)
 * 
 * Distributes work across multiple earlier days instead of pushing to deadline
 */
const applyFrontLoading = (dailyPlans, tasks, context) => {
  // Group tasks by deadline
  const tasksByDeadline = {};
  
  tasks.forEach(task => {
    const deadline = task.hardDeadline || task.softDeadline;
    if (!deadline) return;
    
    const deadlineDate = new Date(deadline).toISOString().split('T')[0];
    if (!tasksByDeadline[deadlineDate]) {
      tasksByDeadline[deadlineDate] = [];
    }
    tasksByDeadline[deadlineDate].push(task);
  });

  // For each deadline, distribute work across earlier days
  Object.entries(tasksByDeadline).forEach(([deadlineDate, deadlineTasks]) => {
    deadlineTasks.forEach(task => {
      const pomodorosNeeded = task.averagePomodorosRequired || estimatePomodoros(task);
      const deadline = new Date(deadlineDate);
      
      // Find days before deadline
      const daysBeforeDeadline = dailyPlans.filter(plan => {
        const planDate = new Date(plan.date);
        return planDate < deadline && planDate >= new Date().setHours(0, 0, 0, 0);
      });
      
      if (daysBeforeDeadline.length === 0) return;
      
      // Distribute Pomodoros across earlier days
      const pomodorosPerDay = Math.ceil(pomodorosNeeded / daysBeforeDeadline.length);
      let remainingPomodoros = pomodorosNeeded;
      
      daysBeforeDeadline.forEach((dayPlan, index) => {
        if (remainingPomodoros <= 0) return;
        
        const pomodorosForThisDay = Math.min(pomodorosPerDay, remainingPomodoros);
        
        // Add starter session if first day and task is large
        if (index === 0 && pomodorosNeeded > 4) {
          // Add 10-15 min starter session
          const starterBlock = {
            taskId: task.id,
            taskTitle: task.title,
            startTime: dayPlan.focusBlocks.length > 0 
              ? dayPlan.focusBlocks[0].startTime 
              : new Date(dayPlan.date).toISOString(),
            endTime: addMinutes(new Date(dayPlan.focusBlocks[0]?.startTime || new Date(dayPlan.date)), 15).toISOString(),
            duration: 15,
            type: 'starter',
            priorityScore: context.priorityScore || 0,
          };
          
          dayPlan.focusBlocks.unshift(starterBlock);
          remainingPomodoros -= 0.25; // 15 min = 0.25 Pomodoro
        }
        
        // Add main work blocks
        for (let i = 0; i < pomodorosForThisDay && remainingPomodoros > 0; i++) {
          // Find available window in day plan
          const availableWindow = dayPlan.focusBlocks.length < 6 
            ? findNextAvailableWindow(dayPlan, 25) 
            : null;
          
          if (availableWindow) {
            const block = {
              taskId: task.id,
              taskTitle: task.title,
              startTime: availableWindow.start.toISOString(),
              endTime: addMinutes(availableWindow.start, 25).toISOString(),
              duration: 25,
              type: 'focus',
              priorityScore: context.priorityScore || 0,
            };
            
            dayPlan.focusBlocks.push(block);
            remainingPomodoros -= 1;
          }
        }
      });
    });
  });

  return dailyPlans;
};

/**
 * LAYER 4: Place tasks with energy matching
 */
const placeTasksWithEnergyMatching = (availableWindows, prioritizedTasks, energyProfiles, date, userPreferences) => {
  const focusBlocks = [];
  const bufferBlocks = [];
  const recoveryBlocks = [];
  
  let cognitiveLoad = 0;
  const usedWindows = new Set();

  // Get energy profile for this day
  const dayOfWeek = format(date, 'EEEE').toLowerCase();
  const dayEnergyProfiles = energyProfiles.filter(ep => ep.dayOfWeek === dayOfWeek);

  prioritizedTasks.forEach(({ task, priorityScore }) => {
    const pomodorosNeeded = Math.ceil(task.averagePomodorosRequired || estimatePomodoros(task));
    const taskDifficulty = task.perceivedDifficulty || 'medium';
    
    // Find best energy-matched window
    for (let i = 0; i < availableWindows.length && pomodorosNeeded > 0; i++) {
      if (usedWindows.has(i)) continue;
      
      const window = availableWindows[i];
      const windowEnergy = getWindowEnergy(window, dayEnergyProfiles);
      
      // Energy matching: high difficulty → high energy, low difficulty → low energy
      const energyMatch = calculateEnergyMatch(taskDifficulty, windowEnergy);
      
      if (energyMatch > 0.5 && window.duration >= 25) {
        // Place task in this window
        const blocksToPlace = Math.min(pomodorosNeeded, Math.floor(window.duration / 25));
        
        for (let j = 0; j < blocksToPlace; j++) {
          const blockStart = addMinutes(window.start, j * 25);
          const blockEnd = addMinutes(blockStart, 25);
          
          focusBlocks.push({
            taskId: task.id,
            taskTitle: task.title,
            startTime: blockStart.toISOString(),
            endTime: blockEnd.toISOString(),
            duration: 25,
            type: 'focus',
            priorityScore,
            energyLevel: windowEnergy,
          });
          
          cognitiveLoad += getCognitiveLoad(task);
        }
        
        usedWindows.add(i);
        break;
      }
    }
  });

  // Add buffer blocks (1-2 per day)
  const bufferCount = Math.min(2, Math.floor(availableWindows.length * 0.2));
  for (let i = 0; i < bufferCount; i++) {
    const bufferWindow = availableWindows.find((w, idx) => !usedWindows.has(idx) && w.duration >= 30);
    if (bufferWindow) {
      bufferBlocks.push({
        startTime: bufferWindow.start.toISOString(),
        endTime: addMinutes(bufferWindow.start, 30).toISOString(),
        duration: 30,
        type: 'buffer',
      });
    }
  }

  // Calculate cognitive load score (0-100)
  const maxCognitiveLoad = 100; // Theoretical max
  const cognitiveLoadScore = Math.min(100, (cognitiveLoad / maxCognitiveLoad) * 100);

  return {
    focusBlocks: focusBlocks.slice(0, 6), // Max 6 focus blocks per day
    bufferBlocks,
    recoveryBlocks,
    cognitiveLoadScore,
  };
};

/**
 * Helper: Get energy level for a time window
 */
const getWindowEnergy = (window, energyProfiles) => {
  const windowHour = window.start.getHours();
  
  const matchingProfile = energyProfiles.find(ep => {
    const [startHour] = ep.startTime.split(':').map(Number);
    const [endHour] = ep.endTime.split(':').map(Number);
    return windowHour >= startHour && windowHour < endHour;
  });
  
  return matchingProfile?.averageEnergy || 'medium';
};

/**
 * Helper: Calculate energy match score (0-1)
 */
const calculateEnergyMatch = (taskDifficulty, windowEnergy) => {
  const difficultyMap = { low: 1, medium: 2, high: 3 };
  const energyMap = { low: 1, medium: 2, high: 3 };
  
  const taskLevel = difficultyMap[taskDifficulty] || 2;
  const energyLevel = energyMap[windowEnergy] || 2;
  
  // Perfect match: high difficulty + high energy, low difficulty + low energy
  const diff = Math.abs(taskLevel - energyLevel);
  return 1 - (diff / 2); // 0 = perfect match, 1 = worst match
};

/**
 * Helper: Get cognitive load for a task
 */
const getCognitiveLoad = (task) => {
  const effortMap = { low: 10, medium: 25, high: 40 };
  const difficultyMap = { low: 10, medium: 25, high: 40 };
  
  return (effortMap[task.estimatedEffort] || 25) + (difficultyMap[task.perceivedDifficulty] || 25);
};

/**
 * Helper: Find next available window in day plan
 */
const findNextAvailableWindow = (dayPlan, duration) => {
  // Simple implementation: find gap between existing blocks
  // In production, would use actual available windows
  const lastBlock = dayPlan.focusBlocks[dayPlan.focusBlocks.length - 1];
  if (!lastBlock) {
    return {
      start: new Date(dayPlan.date),
      duration: 120, // 2 hours default
    };
  }
  
  return {
    start: addMinutes(new Date(lastBlock.endTime), 15), // 15 min break
    duration: 60,
  };
};

/**
 * Get prioritized tasks for a day
 */
const getPrioritizedTasks = (tasks, context) => {
  const incompleteTasks = tasks.filter(t => !t.completed);

  return sortTasksByBehavior(incompleteTasks)
    .map(task => {
      const result = getNextBestTask([task], context);
      return {
        task,
        priorityScore: result?.priorityScore || 0,
        explanation: result?.explanation || '',
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore);
};

/**
 * Estimate Pomodoros needed for a task
 */
const estimatePomodoros = (task) => {
  const effortMap = { low: 1, medium: 2, high: 4 };
  return effortMap[task.estimatedEffort] || 2;
};

/**
 * Generate warnings for the schedule
 */
const generateWarnings = (focusBlocks, cognitiveLoadScore, userPreferences, overloadInfo = {}) => {
  const warnings = [];
  
  // Cognitive overload warning
  if (cognitiveLoadScore > 80) {
    warnings.push({
      type: 'cognitive_overload',
      message: 'Today is overloaded. Consider moving one heavy task to tomorrow.',
      severity: 'high',
    });
  }
  
  // Too many focus blocks
  if (focusBlocks.length > 5) {
    warnings.push({
      type: 'too_many_blocks',
      message: `${focusBlocks.length} focus blocks scheduled. Consider reducing to prevent burnout.`,
      severity: 'medium',
    });
  }

  if (overloadInfo.overloaded) {
    warnings.push({
      type: 'overloaded',
      message: `Workload exceeds available time by roughly ${Math.round(overloadInfo.workloadMinutes - overloadInfo.availableCapacity)} minutes. Low priority tasks were shifted.`,
      severity: 'high',
    });
  }
  
  return warnings;
};

/**
 * Generate tradeoffs
 */
const generateTradeoffs = (focusBlocks, prioritizedTasks, deferredTasks = []) => {
  const tradeoffs = [];
  
  // Check if high-priority tasks are unplaced
  const placedTaskIds = new Set(focusBlocks.map(b => b.taskId));
  const unplacedHighPriority = prioritizedTasks
    .filter(({ task, priorityScore }) => !placedTaskIds.has(task.id) && priorityScore > 70)
    .slice(0, 3);
  
  if (unplacedHighPriority.length > 0) {
    tradeoffs.push({
      type: 'high_priority_unplaced',
      message: `${unplacedHighPriority.length} high-priority task(s) couldn't be scheduled today`,
      tasks: unplacedHighPriority.map(({ task }) => task.title),
    });
  }

  if (deferredTasks.length > 0) {
    tradeoffs.push({
      type: 'deferred_for_capacity',
      message: `${deferredTasks.length} task(s) were shifted out of today to protect the plan`,
      tasks: deferredTasks.map((task) => task.title),
    });
  }
  
  return tradeoffs;
};

/**
 * Regenerate schedule when context changes
 */
export const regenerateSchedule = (currentSchedule, changes, params) => {
  if (changes.type === 'task_completed' || changes.type === 'task_removed') {
    return generateWeeklyPlan(params);
  }
  
  if (changes.type === 'task_delayed') {
    // Trigger procrastination mitigation: pull task earlier
    return generateWeeklyPlan(params);
  }
  
  return currentSchedule;
};
