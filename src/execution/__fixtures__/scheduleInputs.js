/**
 * Shared schedule input fixtures for tests.
 */

const BASE = '2026-08-04';

/**
 * @param {number} count
 * @param {Record<string, unknown>} [overrides]
 */
export function makeTasks(count, overrides = {}) {
  return Array.from({ length: count }, (_, i) => ({
    id: `task-${i + 1}`,
    title: overrides.titleOnly ? `Task ${i + 1}` : `Work item ${i + 1}`,
    priority: overrides.noPriority ? undefined : ((i % 5) + 1),
    estimatedDuration: overrides.noDuration ? undefined : (30 + (i % 4) * 15),
    deadline: overrides.noDeadline ? undefined : `2026-08-${String(5 + (i % 20)).padStart(2, '0')}`,
    projectId: overrides.singleProject ? 'p1' : (i % 3 === 0 ? 'p1' : i % 3 === 1 ? 'p2' : null),
    ...overrides.taskFields,
  }));
}

/**
 * @param {Record<string, unknown>} [overrides]
 */
export function baseScheduleInput(overrides = {}) {
  return {
    tasks: makeTasks(overrides.taskCount ?? 4),
    projects: overrides.projects ?? [],
    // Pinned so "today" always has capacity regardless of when tests run.
    planFromDate: new Date(`${BASE}T10:00:00.000Z`),
    targetDate: new Date(`${BASE}T10:00:00.000Z`),
    weekStart: new Date(`${BASE}T00:00:00.000Z`),
    recurringAnchors: overrides.recurringAnchors ?? [],
    oneOffEvents: overrides.oneOffEvents ?? [],
    googleCalendarEvents: overrides.googleCalendarEvents ?? [],
    peakHours: ['09:00-12:00'],
    startTime: '08:00',
    endTime: '20:00',
    timezone: overrides.timezone ?? 'UTC',
    ...overrides,
  };
}

export function commitmentOnlyInput() {
  return baseScheduleInput({
    tasks: [],
    googleCalendarEvents: [{
      id: 'meet-1',
      title: 'Standup',
      start: `${BASE}T09:00:00.000Z`,
      end: `${BASE}T09:30:00.000Z`,
      eventDate: BASE,
      startMinutes: 540,
      endMinutes: 570,
    }],
  });
}

export function recurringAnchorInput() {
  return baseScheduleInput({
    tasks: makeTasks(3),
    recurringAnchors: [{
      id: 'anchor-1',
      title: 'Daily review',
      daysOfWeek: [2],
      startTime: '08:00',
      endTime: '08:30',
      startMinutes: 480,
      endMinutes: 510,
      rigidityLevel: 'hard',
    }],
  });
}

export function calendarConflictInput() {
  const events = [];
  for (let day = 0; day < 7; day += 1) {
    const date = new Date(`${BASE}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + day);
    const dateKey = date.toISOString().slice(0, 10);
    events.push({
      id: `block-${day}`,
      title: 'All-hands',
      start: `${dateKey}T08:00:00.000Z`,
      end: `${dateKey}T12:00:00.000Z`,
      eventDate: dateKey,
      startMinutes: 480,
      endMinutes: 720,
    });
  }
  return baseScheduleInput({
    tasks: makeTasks(10),
    googleCalendarEvents: events,
  });
}

/**
 * Working hours that reach into the small hours, so an overnight commitment
 * genuinely overlaps the schedulable range on both sides of midnight.
 *
 * @param {Record<string, unknown>} [overrides]
 */
export function overnightCommitmentInput(overrides = {}) {
  return baseScheduleInput({
    tasks: makeTasks(6),
    startTime: '06:00',
    endTime: '23:00',
    recurringAnchors: [{
      id: 'sleep',
      title: 'Sleep',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      startTime: '23:00',
      endTime: '08:00',
      rigidityLevel: 'hard',
    }],
    ...overrides,
  });
}

export function dependencyChainInput(length = 8) {
  const tasks = Array.from({ length }, (_, i) => ({
    id: `dep-${i + 1}`,
    title: `Step ${i + 1}`,
    estimatedDuration: 30,
    dependsOn: i === 0 ? [] : [`dep-${i}`],
  }));
  return baseScheduleInput({ tasks, taskCount: undefined });
}

export function stressInput(taskCount = 60) {
  return baseScheduleInput({
    taskCount,
    tasks: makeTasks(taskCount, { titleOnly: false }),
  });
}

export { BASE };
