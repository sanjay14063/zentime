import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { buildPomodoroAnalytics } from '../services/pomodoroAnalytics';

const StatCard = ({ label, value, note }) => (
  <div
    style={{
      padding: 'var(--spacing-4)',
      borderRadius: 'var(--radius-md)',
      backgroundColor: 'var(--secondary-bg)',
      borderBottom: '1px solid var(--border-color)',
    }}
  >
    <div style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-color-light)' }}>
      {label}
    </div>
    <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-color-dark)', marginTop: 'var(--spacing-2)' }}>
      {value}
    </div>
    {note && (
      <div style={{ fontSize: '12px', color: 'var(--text-color-light)', marginTop: 'var(--spacing-1)' }}>{note}</div>
    )}
  </div>
);

const BarChart = ({ data, maxValue, barColor = 'var(--primary-color)' }) => (
  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 'var(--spacing-2)', height: 120, marginTop: 'var(--spacing-3)' }}>
    {data.map((item) => (
      <div key={item.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        <div
          style={{
            width: '100%',
            maxWidth: 40,
            height: `${Math.max(4, (item.count / maxValue) * 100)}%`,
            minHeight: item.count > 0 ? 8 : 4,
            borderRadius: '4px 4px 0 0',
            background: item.count > 0 ? barColor : 'var(--tertiary-bg)',
            transition: 'height 0.3s ease',
          }}
          title={`${item.count}`}
        />
        <span style={{ fontSize: '10px', color: 'var(--text-color-light)' }}>{item.label}</span>
      </div>
    ))}
  </div>
);

const Heatmap = ({ buckets, maxValue }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 4, marginTop: 'var(--spacing-3)' }}>
    {buckets.filter((b) => b.hour >= 6 && b.hour <= 22).map((b) => {
      const intensity = b.count / maxValue;
      return (
        <div
          key={b.hour}
          title={`${b.hour}:00 — ${b.count} sessions`}
          style={{
            aspectRatio: '1',
            borderRadius: 4,
            background: b.count === 0
              ? 'var(--tertiary-bg)'
              : `rgba(124, 58, 237, ${0.15 + intensity * 0.75})`,
            border: '1px solid var(--border-color)',
            fontSize: 9,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-color-light)',
          }}
        >
          {b.hour}
        </div>
      );
    })}
  </div>
);

const StatsView = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setTasks([]);
      setSessions([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const tasksQuery = query(collection(db, 'tasks'), where('userId', '==', currentUser.uid));
    const sessionsQuery = query(collection(db, 'pomodoro_sessions'), where('userId', '==', currentUser.uid));

    let tasksReady = false;
    let sessionsReady = false;
    const markReady = () => {
      if (tasksReady && sessionsReady) setLoading(false);
    };

    const unsubTasks = onSnapshot(tasksQuery, (snapshot) => {
      setTasks(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
      tasksReady = true;
      markReady();
    });

    const unsubSessions = onSnapshot(sessionsQuery, (snapshot) => {
      setSessions(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
      sessionsReady = true;
      markReady();
    });

    return () => {
      unsubTasks();
      unsubSessions();
    };
  }, [currentUser]);

  const pomodoro = useMemo(() => buildPomodoroAnalytics(sessions), [sessions]);

  const taskSummary = useMemo(() => {
    const completed = tasks.filter((t) => t.completed).length;
    return {
      total: tasks.length,
      completed,
      active: tasks.length - completed,
      rate: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
    };
  }, [tasks]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        backgroundColor: 'var(--bg-color)',
        padding: 'var(--spacing-4)',
        overflowY: 'auto',
      }}
    >
      <header style={{ marginBottom: 'var(--spacing-4)', paddingBottom: 'var(--spacing-3)', borderBottom: '1px solid var(--border-color)' }}>
        <h1 style={{ fontSize: '20px', fontWeight: 600, margin: '0 0 var(--spacing-1)', color: 'var(--text-color-dark)' }}>
          Productivity stats
        </h1>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-color-light)' }}>
          Focus sessions, completion, and timing patterns
        </p>
      </header>

      {loading ? (
        <div style={{ padding: 'var(--spacing-8)', color: 'var(--text-color-light)', fontSize: 14 }}>
          Loading analytics…
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-4)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--spacing-3)' }}>
            <StatCard label="Today" value={pomodoro.today} note="completed focus sessions" />
            <StatCard label="This week" value={pomodoro.week} note="Mon–Sun focus count" />
            <StatCard label="This month" value={pomodoro.month} note="calendar month" />
            <StatCard label="Focus minutes" value={pomodoro.totalMinutes} note="all-time logged" />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--spacing-3)' }}>
            <StatCard label="Tasks done" value={taskSummary.completed} note={`${taskSummary.rate}% of ${taskSummary.total}`} />
            <StatCard label="Active tasks" value={taskSummary.active} note="in your workspace" />
            <StatCard label="Total focus" value={pomodoro.totalFocus} note="completed pomodoros" />
          </div>

          <section
            style={{
              padding: 'var(--spacing-4)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--secondary-bg)',
              borderBottom: '1px solid var(--border-color)',
            }}
          >
            <h2 style={{ fontSize: '14px', fontWeight: 600, margin: 0, color: 'var(--text-color-dark)' }}>Last 7 days</h2>
            {pomodoro.hasData ? (
              <BarChart data={pomodoro.dailyCounts} maxValue={pomodoro.maxDaily} />
            ) : (
              <p style={{ fontSize: 13, color: 'var(--text-color-light)', marginTop: 'var(--spacing-3)' }}>
                Complete a focus session to see your daily rhythm.
              </p>
            )}
          </section>

          <section
            style={{
              padding: 'var(--spacing-4)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--secondary-bg)',
              borderBottom: '1px solid var(--border-color)',
            }}
          >
            <h2 style={{ fontSize: '14px', fontWeight: 600, margin: 0, color: 'var(--text-color-dark)' }}>Focus heatmap (by hour)</h2>
            <p style={{ fontSize: 12, color: 'var(--text-color-light)', margin: 'var(--spacing-1) 0 0' }}>
              When you tend to complete pomodoros (6am–10pm)
            </p>
            {pomodoro.hasData ? (
              <Heatmap buckets={pomodoro.hourBuckets} maxValue={pomodoro.maxHour} />
            ) : (
              <p style={{ fontSize: 13, color: 'var(--text-color-light)', marginTop: 'var(--spacing-3)' }}>
                No timing data yet — your heatmap will appear after a few sessions.
              </p>
            )}
          </section>

          <section
            style={{
              padding: 'var(--spacing-4)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--secondary-bg)',
              borderBottom: '1px solid var(--border-color)',
            }}
          >
            <h2 style={{ fontSize: '14px', fontWeight: 600, margin: 0, color: 'var(--text-color-dark)' }}>Recent completions</h2>
            {pomodoro.completionTimes.length > 0 ? (
              <ul style={{ margin: 'var(--spacing-3) 0 0', padding: 0, listStyle: 'none' }}>
                {pomodoro.completionTimes.map((item) => (
                  <li
                    key={item.label}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: 'var(--spacing-2) 0',
                      borderBottom: '1px solid var(--border-color)',
                      fontSize: 13,
                      color: 'var(--text-color)',
                    }}
                  >
                    <span>{item.label}</span>
                    <span style={{ color: 'var(--text-color-light)' }}>{item.minutes} min</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ fontSize: 13, color: 'var(--text-color-light)', marginTop: 'var(--spacing-3)' }}>
                Session timestamps will show here once you log focus time.
              </p>
            )}
          </section>

          {pomodoro.weekEntries.length > 0 && (
            <section
              style={{
                padding: 'var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--secondary-bg)',
                borderBottom: '1px solid var(--border-color)',
              }}
            >
              <h2 style={{ fontSize: '14px', fontWeight: 600, margin: 0, color: 'var(--text-color-dark)' }}>Weekly totals</h2>
              <BarChart
                data={pomodoro.weekEntries.map(([week, count]) => ({
                  label: week.slice(5),
                  count,
                }))}
                maxValue={Math.max(1, ...pomodoro.weekEntries.map(([, c]) => c))}
                barColor="var(--accent-color-blue)"
              />
            </section>
          )}
        </div>
      )}
    </motion.div>
  );
};

export default StatsView;
