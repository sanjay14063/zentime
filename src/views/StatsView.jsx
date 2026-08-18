import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { buildPomodoroAnalytics } from '../services/pomodoroAnalytics';
import {
  calculateMomentumScore,
  loadPreviousMomentumScore,
  saveMomentumScore,
} from '../services/taskBehaviorEngine';
import {
  computeProjectTime,
  formatFocusHoursLabel,
  normalizeSessionDurationMinutes,
} from '../services/focusSessionMetrics';
import './StatsView.css';

const computeStreak = (sessions) => {
  const focusDays = new Set(
    sessions
      .filter((s) => s.completed !== false && !s.skipped && (s.sessionType || 'focus') === 'focus')
      .map((s) => {
        const d = s.createdAt?.toDate?.() || new Date(s.createdAt);
        return d.toISOString().slice(0, 10);
      })
  );
  let streak = 0;
  const today = new Date();
  for (let i = 0; i < 365; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    if (focusDays.has(key)) streak += 1;
    else if (i > 0) break;
  }
  return streak;
};

const StatsView = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);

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

  const pomodoro = useMemo(() => buildPomodoroAnalytics(sessions), [sessions]);

  const momentumSummary = useMemo(() => {
    if (!currentUser) return { momentum_score: 0, trend: 'stable' };
    const previousScore = loadPreviousMomentumScore(currentUser.uid);
    const summary = calculateMomentumScore({ tasks, sessions, previousScore });
    saveMomentumScore(currentUser.uid, summary.momentum_score);
    return summary;
  }, [tasks, sessions, currentUser]);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const streak = useMemo(() => computeStreak(sessions), [sessions]);
  const projectTime = useMemo(
    () => computeProjectTime(sessions, tasks, projectMap),
    [sessions, tasks, projectMap],
  );
  const maxProjectMinutes = Math.max(1, ...projectTime.map((p) => p.minutes));

  const weekMinutes = useMemo(() => {
    const weekSessions = sessions.filter((s) => {
      const d = s.createdAt?.toDate?.() || new Date(s.createdAt);
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      return d >= weekAgo && s.completed !== false && !s.skipped;
    });
    return weekSessions.reduce(
      (sum, s) => sum + normalizeSessionDurationMinutes(s),
      0,
    );
  }, [sessions]);

  const completionRate = useMemo(() => {
    const completed = tasks.filter((t) => t.completed).length;
    return tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  }, [tasks]);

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
    <motion.div
      className="stats-page"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <header className="stats-header">
        <h1 className="stats-header__title">Insights</h1>
        <p className="stats-header__subtitle">Your focus patterns, at a glance</p>
      </header>

      <section className="stats-hero">
        <div className="stats-hero__primary">
          <div>
            <span className="stats-hero__value">{Math.round(weekMinutes / 60)}</span>
            <span className="stats-hero__unit">h</span>
          </div>
          <div className="stats-hero__label">Focus time this week</div>
        </div>

        <div className="stats-hero__secondary">
          <div className="stats-metric">
            <div className="stats-streak">
              <span className="stats-streak__days">{streak}</span>
              <span className="stats-metric__label">day streak</span>
            </div>
          </div>
          <div className="stats-metric">
            <div className="stats-metric__value">{pomodoro.week}</div>
            <div className="stats-metric__label">Sessions this week</div>
          </div>
          <div className="stats-metric">
            <div className="stats-metric__value">{momentumSummary.momentum_score}</div>
            <div className="stats-metric__label">Momentum</div>
            <div className={`stats-metric__trend${momentumSummary.trend === 'down' ? ' stats-metric__trend--down' : ''}`}>
              {momentumSummary.trend === 'up' ? 'Trending up' : momentumSummary.trend === 'down' ? 'Trending down' : 'Stable'}
            </div>
          </div>
        </div>
      </section>

      <section className="stats-section">
        <h2 className="stats-section__title">Daily rhythm</h2>
        <p className="stats-section__desc">Focus sessions over the last 7 days</p>
        {pomodoro.hasData ? (
          <div className="stats-bars">
            {pomodoro.dailyCounts.map((item) => (
              <div key={item.date} className="stats-bar-col">
                <span className="stats-bar__count">{item.count || ''}</span>
                <div
                  className={`stats-bar${item.count === 0 ? ' stats-bar--empty' : ''}`}
                  style={{ height: `${Math.max(3, (item.count / pomodoro.maxDaily) * 100)}%` }}
                  title={`${item.count} sessions`}
                />
                <span className="stats-bar__label">{item.label}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="stats-empty">Complete a focus session to see your rhythm.</p>
        )}
      </section>

      <section className="stats-section">
        <h2 className="stats-section__title">Peak hours</h2>
        <p className="stats-section__desc">When you tend to focus (6am – 10pm)</p>
        {pomodoro.hasData ? (
          <div className="stats-heatmap">
            {pomodoro.hourBuckets.filter((b) => b.hour >= 6 && b.hour <= 22).map((b) => {
              const intensity = b.count / pomodoro.maxHour;
              return (
                <div
                  key={b.hour}
                  className="stats-heatmap__cell"
                  title={`${b.hour}:00 — ${b.count} sessions`}
                  style={{
                    background: b.count === 0
                      ? undefined
                      : `rgba(124, 58, 237, ${0.12 + intensity * 0.55})`,
                  }}
                >
                  {b.hour}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="stats-empty">Your heatmap will appear after a few sessions.</p>
        )}
      </section>

      {projectTime.length > 0 && (
        <section className="stats-section">
          <h2 className="stats-section__title">Time by project</h2>
          <p className="stats-section__desc">Where your focus goes</p>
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
        </section>
      )}

      <section className="stats-section">
        <h2 className="stats-section__title">Completion</h2>
        <p className="stats-section__desc">{completionRate}% of tasks completed · {pomodoro.totalFocus} total focus sessions</p>
      </section>
    </motion.div>
  );
};

export default StatsView;
