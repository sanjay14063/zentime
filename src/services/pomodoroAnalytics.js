import {
  startOfDay,
  startOfWeek,
  startOfMonth,
  format,
  parseISO,
  isValid,
} from 'date-fns';
import { normalizeSessionDurationMinutes } from './focusSessionMetrics.js';

const toDate = (value) => {
  if (!value) return null;
  if (typeof value?.toDate === 'function') return value.toDate();
  const d = typeof value === 'string' ? parseISO(value) : new Date(value);
  return isValid(d) ? d : null;
};

const hourKey = (date) => date.getHours();

export const buildPomodoroAnalytics = (sessions = [], now = new Date()) => {
  const normalized = sessions
    .map((s) => ({
      ...s,
      _date: toDate(s.createdAt || s.completedAt),
      sessionType: s.sessionType || (s.completed ? 'focus' : 'focus'),
      duration: normalizeSessionDurationMinutes(s),
      completed: s.completed !== false,
    }))
    .filter((s) => s._date);

  const todayStart = startOfDay(now);
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const monthStart = startOfMonth(now);

  const focusSessions = normalized.filter(
    (s) => s.sessionType === 'focus' && s.completed && !s.skipped
  );

  const today = focusSessions.filter((s) => s._date >= todayStart);
  const thisWeek = focusSessions.filter((s) => s._date >= weekStart);
  const thisMonth = focusSessions.filter((s) => s._date >= monthStart);

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(todayStart);
    d.setDate(d.getDate() - (6 - i));
    return startOfDay(d);
  });

  const dailyCounts = last7Days.map((day) => {
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    const count = focusSessions.filter(
      (s) => s._date >= day && s._date < next
    ).length;
    return {
      label: format(day, 'EEE'),
      date: format(day, 'yyyy-MM-dd'),
      count,
    };
  });

  const maxDaily = Math.max(1, ...dailyCounts.map((d) => d.count));

  const hourBuckets = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }));
  focusSessions.forEach((s) => {
    const h = hourKey(s._date);
    hourBuckets[h].count += 1;
  });
  const maxHour = Math.max(1, ...hourBuckets.map((b) => b.count));

  const completionTimes = focusSessions
    .slice(-20)
    .reverse()
    .map((s) => ({
      label: format(s._date, 'MMM d HH:mm'),
      minutes: s.duration,
    }));

  const weeklyByWeek = {};
  focusSessions.forEach((s) => {
    const key = format(startOfWeek(s._date, { weekStartsOn: 1 }), 'yyyy-MM-dd');
    weeklyByWeek[key] = (weeklyByWeek[key] || 0) + 1;
  });

  const weekEntries = Object.entries(weeklyByWeek)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-8);

  return {
    hasData: focusSessions.length > 0,
    today: today.length,
    week: thisWeek.length,
    month: thisMonth.length,
    totalFocus: focusSessions.length,
    dailyCounts,
    maxDaily,
    hourBuckets,
    maxHour,
    completionTimes,
    weekEntries,
    totalMinutes: focusSessions.reduce((sum, s) => sum + s.duration, 0),
  };
};
