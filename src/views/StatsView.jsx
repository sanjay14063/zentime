import React, { useEffect, useMemo, useState } from 'react';
import { addDays, format, startOfWeek } from 'date-fns';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import {
  buildMonthlyFocusSessionCounts,
  buildPomodoroAnalytics,
  shiftMonthKey,
} from '../services/pomodoroAnalytics';
import { computeProjectTime, formatFocusHoursLabel } from '../services/focusSessionMetrics';
import { formatFocusClock, parseSessionDate } from '../services/focusSessionRecord';
import { toLocalDateKey } from '../execution/utils/dates.js';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import MonthlyFocusSessionsChart from '../components/MonthlyFocusSessionsChart';
import ScrollReveal from '../components/ScrollReveal';
import './StatsView.css';

const PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'all', label: 'All time' },
];

function isTaskMarkedComplete(task) {
  return Boolean(task?.completed || task?.status === 'completed');
}

function taskCompletionDateKey(task) {
  const date = parseSessionDate(task.completedAt || task.lastCompletedAt);
  return date ? toLocalDateKey(date) : null;
}

function countTasksCompletedInPeriod(tasks, period, { todayKey, weekStartKey, monthPrefix }) {
  return tasks.filter((task) => {
    if (!isTaskMarkedComplete(task)) return false;
    if (period === 'all') return true;
    const key = taskCompletionDateKey(task);
    if (!key) return false;
    if (period === 'today') return key === todayKey;
    if (period === 'week') return key >= weekStartKey && key <= todayKey;
    if (period === 'month') return key.startsWith(monthPrefix);
    return false;
  }).length;
}

function entryInPeriod(entry, period, { todayKey, weekStartKey, monthPrefix }) {
  const key = entry.dateKey;
  if (period === 'all') return true;
  if (period === 'today') return key === todayKey;
  if (period === 'week') return key >= weekStartKey && key <= todayKey;
  if (period === 'month') return key.startsWith(monthPrefix) && key <= todayKey;
  return false;
}

function monthLabel(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return format(new Date(year, month - 1, 1), 'MMMM yyyy');
}

function spokenDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rem = total % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (rem > 0 || hours === 0) parts.push(`${rem} minute${rem === 1 ? '' : 's'}`);
  return parts.join(' ');
}

const StatsView = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('week');

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    if (!currentUser) {
      setTasks([]);
      setProjects([]);
      setSessions([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    let tasksReady = false;
    let projectsReady = false;
    let sessionsReady = false;
    const markReady = () => {
      if (tasksReady && projectsReady && sessionsReady) setLoading(false);
    };

    const unsubTasks = onSnapshot(
      query(collection(db, 'tasks'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setTasks(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        tasksReady = true;
        markReady();
      }
    );

    const unsubProjects = onSnapshot(
      query(collection(db, 'projects'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setProjects(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        projectsReady = true;
        markReady();
      }
    );

    const unsubSessions = onSnapshot(
      query(collection(db, 'pomodoro_sessions'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setSessions(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        sessionsReady = true;
        markReady();
      }
    );

    return () => {
      unsubTasks();
      unsubProjects();
      unsubSessions();
    };
  }, [currentUser]);

  const localDateKey = useLocalDateKey();
  const nowForPeriod = useMemo(() => {
    const [year, month, day] = localDateKey.split('-').map(Number);
    return new Date(year, month - 1, day, 12);
  }, [localDateKey]);

  const pomodoro = useMemo(
    () => buildPomodoroAnalytics(sessions, nowForPeriod),
    [sessions, nowForPeriod],
  );

  const periodKeys = {
    todayKey: pomodoro.todayKey,
    weekStartKey: pomodoro.weekStartKey,
    monthPrefix: pomodoro.todayKey.slice(0, 7),
  };

  const periodRecords = useMemo(() => {
    const keys = {
      todayKey: pomodoro.todayKey,
      weekStartKey: pomodoro.weekStartKey,
      monthPrefix: pomodoro.todayKey.slice(0, 7),
    };
    return pomodoro.entries
      .filter((entry) => entryInPeriod(entry, period, keys))
      .map((entry) => entry.record);
  }, [pomodoro, period]);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const projectTime = useMemo(
    () => computeProjectTime(periodRecords, tasks, projectMap),
    [periodRecords, tasks, projectMap],
  );

  const currentMonthKey = pomodoro.todayKey.slice(0, 7);
  const earliestMonthKey = pomodoro.entries
    .reduce((earliest, entry) => (entry.dateKey < earliest ? entry.dateKey : earliest), pomodoro.todayKey)
    .slice(0, 7);
  const [selectedMonthKey, setSelectedMonthKey] = useState(null);
  const chartMonthKey = selectedMonthKey && selectedMonthKey <= currentMonthKey
    ? selectedMonthKey
    : currentMonthKey;
  const monthly = useMemo(
    () => buildMonthlyFocusSessionCounts(pomodoro.entries, chartMonthKey),
    [pomodoro, chartMonthKey],
  );
  const previousMonthKey = shiftMonthKey(chartMonthKey, -1);
  const nextMonthKey = shiftMonthKey(chartMonthKey, 1);
  const maxProjectMinutes = Math.max(1, ...projectTime.map((p) => p.minutes));

  const periodLabel = PERIODS.find((item) => item.id === period)?.label ?? 'This week';
  const periodRangeLabel = useMemo(() => {
    if (period === 'today') {
      return format(nowForPeriod, 'EEEE, MMM d');
    }
    if (period === 'week') {
      const start = startOfWeek(nowForPeriod, { weekStartsOn: 1 });
      const end = addDays(start, 6);
      return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;
    }
    if (period === 'month') {
      return format(nowForPeriod, 'MMMM yyyy');
    }
    return 'All completed focus sessions and tasks';
  }, [period, nowForPeriod]);

  const periodStats = {
    today: { sessions: pomodoro.today, minutes: pomodoro.todayMinutes },
    week: { sessions: pomodoro.week, minutes: pomodoro.weekMinutes },
    month: { sessions: pomodoro.month, minutes: pomodoro.monthMinutes },
    all: { sessions: pomodoro.totalFocus, minutes: pomodoro.totalMinutes },
  }[period] ?? { sessions: 0, minutes: 0 };

  const { lifetime } = pomodoro;
  const tasksCompleted = countTasksCompletedInPeriod(tasks, period, periodKeys);
  const hasFocusData = periodStats.sessions > 0 || periodStats.minutes > 0;
  const hasWeekChartData = pomodoro.dailyCounts.some((day) => day.minutes > 0 || day.count > 0);

  if (loading) {
    return (
      <div className="stats-loading stats-page">
        <div className="skeleton skeleton-title" />
        <div className="skeleton" style={{ height: 160 }} />
        <div className="skeleton" style={{ height: 200 }} />
      </div>
    );
  }

  return (
    <div className="stats-page page-shell">
      <header className="page-header page-header--sticky stats-header">
        <div className="page-header__copy">
          <h1 className="page-header__title">Insights</h1>
          <p className="page-header__subtitle">Completed focus sessions and tasks, by period</p>
        </div>
      </header>

      <div className="stats-period" role="tablist" aria-label="Analytics period">
        {PERIODS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={period === item.id}
            className={`stats-period__btn${period === item.id ? ' stats-period__btn--active' : ''}`}
            onClick={() => setPeriod(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="stats-period__range">{periodRangeLabel}</p>

      <ScrollReveal
        as="section"
        className="stats-cards"
        aria-label={`${periodLabel} summary`}
        stagger
        staggerDelay={0.04}
        intensity="soft"
      >
        <article className="stats-card stats-card--sessions">
          <h2 className="stats-card__label">Focus sessions</h2>
          <p className="stats-card__value">{periodStats.sessions}</p>
          <p className="stats-card__period">{periodLabel}</p>
          <p className="stats-card__hint">Completed Pomodoros only</p>
        </article>
        <article className="stats-card stats-card--time">
          <h2 className="stats-card__label">Focus time</h2>
          <p className="stats-card__value" aria-label={spokenDuration(periodStats.minutes)}>
            {formatFocusClock(periodStats.minutes)}
          </p>
          <p className="stats-card__period">{periodLabel}</p>
          <p className="stats-card__hint">Hours and minutes of completed focus, excluding pauses</p>
        </article>
        <article className="stats-card stats-card--tasks">
          <h2 className="stats-card__label">Tasks completed</h2>
          <p className="stats-card__value">{tasksCompleted}</p>
          <p className="stats-card__period">{periodLabel}</p>
          <p className="stats-card__hint">Separate from focus sessions</p>
        </article>
      </ScrollReveal>

      {period === 'all' && (hasFocusData || lifetime.unverifiableRecords > 0) && (
        <ScrollReveal as="section" className="stats-lifetime" aria-labelledby="stats-lifetime-title" intensity="soft">
          <h2 id="stats-lifetime-title" className="stats-lifetime__title">How lifetime focus is counted</h2>
          <ul className="stats-lifetime__list">
            <li>
              <span className="stats-lifetime__label">Verified</span>
              {lifetime.verifiedSessions} session{lifetime.verifiedSessions === 1 ? '' : 's'}
              {' · '}
              {formatFocusClock(lifetime.verifiedMinutes)} measured as active time
            </li>
            {lifetime.legacySessions > 0 && (
              <li>
                <span className="stats-lifetime__label">Older records</span>
                {lifetime.legacySessions} session{lifetime.legacySessions === 1 ? '' : 's'}
                {' · '}
                {formatFocusClock(lifetime.legacyMinutes)} from the length saved by earlier app versions,
                which may include pauses
              </li>
            )}
            {lifetime.unverifiableRecords > 0 && (
              <li>
                <span className="stats-lifetime__label">Not counted</span>
                {lifetime.unverifiableRecords} older record{lifetime.unverifiableRecords === 1 ? '' : 's'} missing
                a session type, completion state, time, or believable duration
              </li>
            )}
            {lifetime.duplicateRecords > 0 && (
              <li>
                <span className="stats-lifetime__label">Duplicates ignored</span>
                {lifetime.duplicateRecords} extra cop{lifetime.duplicateRecords === 1 ? 'y' : 'ies'} of sessions
                already counted
              </li>
            )}
          </ul>
        </ScrollReveal>
      )}

      {!hasFocusData && (
        <p className="stats-empty">
          {period === 'today'
            ? '0 focus sessions. Start a session to begin building today’s focus record.'
            : `No completed focus sessions for ${periodLabel.toLowerCase()}.`}
        </p>
      )}

      <ScrollReveal as="section" className="stats-section" intensity="soft">
        <h2 className="stats-section__title">Focus time by day</h2>
        <p className="stats-section__desc">Last 7 local days · completed focus time</p>
        {hasWeekChartData ? (
          <div className="stats-bars" role="list" aria-label="Focus time by day">
            {pomodoro.dailyCounts.map((item) => (
              <div
                key={item.date}
                className="stats-bar-col"
                role="listitem"
                tabIndex={0}
                aria-label={`${item.label}: ${formatFocusClock(item.minutes)} · ${item.count} session${item.count === 1 ? '' : 's'}`}
              >
                <span className="stats-bar__count">{item.minutes > 0 ? formatFocusClock(item.minutes) : '0m'}</span>
                <div
                  className={`stats-bar${item.minutes === 0 ? ' stats-bar--empty' : ''}`}
                  style={{ height: `${Math.max(item.minutes === 0 ? 3 : 8, (item.minutes / pomodoro.maxDailyMinutes) * 100)}%` }}
                />
                <span className="stats-bar__label">{item.label}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="stats-empty stats-empty--inline">
            No completed focus time in the last 7 days.
          </p>
        )}
      </ScrollReveal>

      <ScrollReveal intensity="soft">
        <MonthlyFocusSessionsChart
          monthly={monthly}
          todayKey={pomodoro.todayKey}
          previousLabel={monthLabel(previousMonthKey)}
          nextLabel={monthLabel(nextMonthKey)}
          canGoPrevious={chartMonthKey > earliestMonthKey}
          canGoNext={chartMonthKey < currentMonthKey}
          onPrevious={() => setSelectedMonthKey(previousMonthKey)}
          onNext={() => setSelectedMonthKey(nextMonthKey)}
        />
      </ScrollReveal>

      <ScrollReveal as="section" className="stats-section" intensity="soft">
        <h2 className="stats-section__title">Time by project</h2>
        <p className="stats-section__desc">
          Completed focus time {periodLabel.toLowerCase()}. Standalone sessions appear as No project.
        </p>
        {projectTime.length > 0 ? (
          <div className="stats-projects">
            {projectTime.map((project) => (
              <div key={project.id} className="stats-project-row">
                <span className="stats-project-row__name">{project.name}</span>
                <div className="stats-project-row__bar-wrap">
                  <div
                    className="stats-project-row__bar"
                    style={{ width: `${(project.minutes / maxProjectMinutes) * 100}%` }}
                  />
                </div>
                <span className="stats-project-row__time">{formatFocusHoursLabel(project.minutes)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="stats-empty stats-empty--inline">No project activity yet.</p>
        )}
      </ScrollReveal>
    </div>
  );
};

export default StatsView;
