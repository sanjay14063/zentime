import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { auth, db } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import Pomodoro from '../components/Pomodoro';
import ZenForecast from '../components/ZenForecast';
import { HiLightningBolt, HiCheckCircle, HiClock, HiSparkles, HiArrowRight } from 'react-icons/hi';
import { buildZenForecast } from '../services/zenForecast';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useExecution } from '../contexts/ExecutionContext';
import {
  getForecastCommitmentsFromTimetable,
  getUpcomingFromTimetable,
} from '../services/upcomingSchedule';
import './HomeView.css';

// Daily Zen quotes
const zenQuotes = [
  "The journey of a thousand miles begins with a single step.",
  "Focus on progress, not perfection.",
  "Small steps lead to big achievements.",
  "Your future is created by what you do today.",
  "Productivity is not about doing more, it's about doing what matters.",
  "Clarity comes from action, not thought.",
  "The best time to start was yesterday. The second best time is now.",
  "Excellence is not a skill, it's an attitude.",
];

const HomeView = () => {
  const navigate = useNavigate();
  const { quickStartFocus, isRunning, timeRemaining, currentSessionType } = usePomodoro();
  const [currentUser, setCurrentUser] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [dailyQuote, setDailyQuote] = useState('');
  const { timetableWithCalendar } = useExecution();

  // Get current energy
  const currentEnergy = getCurrentEnergy(energyCheckIns);

  // Use Priority Engine
  const { nextTask, tasks, loading: priorityLoading } = usePriorityEngine({
    currentEnergy,
  });

  // Get today's focus tasks (top 3 by priority)
  const todayFocusTasks = tasks
    .filter(t => !t.completed)
    .slice(0, 3);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  // Set daily quote (based on day of year for consistency)
  useEffect(() => {
    const dayOfYear = Math.floor((new Date() - new Date(new Date().getFullYear(), 0, 0)) / 1000 / 60 / 60 / 24);
    setDailyQuote(zenQuotes[dayOfYear % zenQuotes.length]);
  }, []);

  // Fetch energy check-ins
  useEffect(() => {
    if (currentUser) {
      const checkInsRef = collection(db, 'energy_checkins');
      const q = query(checkInsRef, where('userId', '==', currentUser.uid));
      
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetched = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        setEnergyCheckIns(fetched);
      });
      
      return () => unsubscribe();
    }
  }, [currentUser]);

  const upcomingItems = useMemo(
    () => getUpcomingFromTimetable(timetableWithCalendar, { now: new Date(), limit: 3 }),
    [timetableWithCalendar],
  );

  const forecastCommitments = useMemo(
    () => getForecastCommitmentsFromTimetable(timetableWithCalendar, new Date()),
    [timetableWithCalendar],
  );

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 18) return 'Good Afternoon';
    return 'Good Evening';
  };

  const forecast = buildZenForecast({
    currentEnergy,
    tasks,
    nextTask,
    commitments: forecastCommitments,
    now: new Date(),
  });

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      className="home-view"
    >
      <div className="welcome-header">
        <h2>{getGreeting()}, {currentUser?.displayName || 'there'}</h2>
        <p>Here's your Zen overview for today.</p>
      </div>

      <ZenForecast
        forecast={forecast}
        currentEnergy={currentEnergy}
        onPrimaryAction={() => navigate(nextTask ? '/tasks' : '/plan')}
      />

      {/* Dashboard Grid */}
      <div className="dashboard-grid">
        {/* Quick Start Widget */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="dashboard-widget pomodoro-widget"
          onClick={(e) => {
            if (e.target.closest('.pomodoro-container, button, .control-btn')) return;
            quickStartFocus();
            navigate('/pomodoro');
          }}
        >
          <div className="dashboard-widget__header">
            <h3>
              <HiLightningBolt style={{ color: 'var(--primary-color)' }} />
              Quick Start
            </h3>
            <HiArrowRight className="dashboard-widget__arrow" />
          </div>
          <div onClick={(e) => e.stopPropagation()}>
            <Pomodoro compact />
          </div>
          {isRunning && (
            <p className="dashboard-widget__session-status">
              Session running · {currentSessionType} · {Math.floor(timeRemaining / 60)}:{String(timeRemaining % 60).padStart(2, '0')}
            </p>
          )}
          {nextTask && (
            <div className="dashboard-widget__next-hint">
              <p>Next: {nextTask.task.title}</p>
            </div>
          )}
        </motion.div>

        {/* Today's Focus Widget */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="dashboard-widget tasks-widget"
          onClick={() => navigate('/tasks')}
        >
          <div className="dashboard-widget__header">
            <h3>
              <HiCheckCircle style={{ color: 'var(--primary-color)' }} />
              Today's Focus
            </h3>
            <HiArrowRight className="dashboard-widget__arrow" />
          </div>
          
          {priorityLoading ? (
            <div className="dashboard-widget__empty">
              Loading tasks...
            </div>
          ) : todayFocusTasks.length > 0 ? (
            <div className="dashboard-widget__list">
              {todayFocusTasks.map((task, index) => (
                <motion.div
                  key={task.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.3 + index * 0.1 }}
                  className="dashboard-widget__list-item"
                >
                  <div className={`dashboard-widget__list-item-dot ${index === 0 ? 'dashboard-widget__list-item-dot--primary' : 'dashboard-widget__list-item-dot--muted'}`} />
                  <div style={{ flex: 1 }}>
                    <p className="dashboard-widget__list-item-title">{task.title}</p>
                    {task.outcome && (
                      <p className="dashboard-widget__list-item-meta">{task.outcome}</p>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="dashboard-widget__empty">
              <p>No tasks yet. Add one to get started!</p>
            </div>
          )}
        </motion.div>

        {/* Upcoming Widget */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="dashboard-widget timetable-widget"
          onClick={() => navigate('/plan')}
        >
          <div className="dashboard-widget__header">
            <h3>
              <HiClock style={{ color: 'var(--primary-color)' }} />
              Upcoming
            </h3>
            <HiArrowRight className="dashboard-widget__arrow" />
          </div>

          {upcomingItems.length > 0 ? (
            <div className="dashboard-widget__list">
              {upcomingItems.map((item) => (
                <div key={item.id} className="dashboard-widget__list-item" style={{ display: 'block' }}>
                  <p className="dashboard-widget__event-title">{item.title}</p>
                  <p className="dashboard-widget__event-time">{item.kind} · {item.time}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="dashboard-widget__empty">
              <p>Nothing else scheduled for the rest of today.</p>
            </div>
          )}
        </motion.div>

        {/* Daily Zen Widget */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="dashboard-widget affirmation-widget"
        >
          <div className="dashboard-widget__header">
            <h3>
              <HiSparkles style={{ color: 'var(--primary-color)' }} />
              Daily Zen
            </h3>
          </div>
          <div className="dashboard-widget__quote">
            <p>&ldquo;{dailyQuote}&rdquo;</p>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
};

export default HomeView;
