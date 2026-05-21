import app from '../firebase/config';
import { normalizeTimetableBlock, timeStringToMinutes } from './normalization';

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

export const mapTaskForScheduler = (task) => ({
  name: task.title || task.name || 'Untitled task',
  priority: normalizePriority(task),
  difficulty: normalizeDifficulty(task.difficulty),
  duration: Number(task.estimatedDuration || task.estimated_duration || 60),
  deadline: task.deadline || null,
  taskId: task.id,
});

export const buildBlockedRanges = (events = []) =>
  events
    .filter((event) => event.start && event.end)
    .map((event) => ({ start: event.start, end: event.end }));

export const generateDayPlan = async ({
  tasks,
  startTime = '08:00',
  endTime = '20:00',
  blockedTimes = [],
  peakHours = [],
}) => {
  const projectId = app.options.projectId;
  const endpoint = `https://us-central1-${projectId}.cloudfunctions.net/generateTimetable`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tasks,
      constraints: { startTime, endTime, blockedTimes },
      energyProfile: { peakHours },
    }),
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || 'Failed to generate day plan.');
  }

  const payload = await response.json();
  const timetable = (payload.timetable || []).map((item, index) => normalizeTimetableBlock({
    id: item.id || `${item.name}-${index}-${item.start}`,
    taskId: item.taskId || null,
    name: item.name,
    startMinutes: Number(item.startMinutes ?? timeStringToMinutes(item.start)),
    endMinutes: Number(item.endMinutes ?? timeStringToMinutes(item.end)),
    priority: Number(item.priority || 3),
    difficulty: item.difficulty || 'medium',
    type: item.type === 'break' ? 'unscheduled' : 'scheduled',
  }));

  return {
    ...payload,
    timetable,
  };
};
