import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import Pomodoro from '../components/Pomodoro';
import ZenForecast from '../components/ZenForecast';
import { HiLightningBolt, HiCheckCircle, HiClock, HiSparkles, HiArrowRight } from 'react-icons/hi';
import { buildZenForecast } from '../services/zenForecast';
import { usePomodoro } from '../contexts/PomodoroContext';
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
  const [upcomingCommitments, setUpcomingCommitments] = useState([]);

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

  // Fetch upcoming commitments
  useEffect(() => {
    if (currentUser) {
      const commitmentsRef = collection(db, 'commitments');
      const q = query(commitmentsRef, where('userId', '==', currentUser.uid));
      
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetched = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }))
        .filter(c => {
          const start = new Date(c.start);
          const now = new Date();
          return start >= now;
        })
        .sort((a, b) => new Date(a.start) - new Date(b.start))
        .slice(0, 3);
        
        setUpcomingCommitments(fetched);
      });
      
      return () => unsubscribe();
    }
  }, [currentUser]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 18) return 'Good Afternoon';
    return 'Good Evening';
  };

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };

  const forecast = buildZenForecast({
    currentEnergy,
    tasks,
    nextTask,
    commitments: upcomingCommitments,
    now: new Date(),
  });

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      className="home-view"
      style={{
        padding: 'var(--spacing-6)',
        backgroundColor: 'var(--bg-color)',
        minHeight: '100%',
      }}
    >
      {/* Welcome Header */}
      <div className="welcome-header" style={{
        marginBottom: 'var(--spacing-8)',
      }}>
        <h2 style={{
          fontSize: '32px',
          fontWeight: 700,
          color: 'var(--text-color-dark)',
          margin: '0 0 var(--spacing-2) 0',
          letterSpacing: '-0.03em',
          fontFamily: 'var(--font-display)',
        }}>
          {getGreeting()}, {currentUser?.displayName || 'there'}
        </h2>
        <p style={{
          fontSize: '16px',
          color: 'var(--text-color-light)',
          margin: 0,
        }}>
          Here's your Zen overview for today. Let's make it a great one.
        </p>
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
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="dashboard-widget pomodoro-widget"
          style={{
            backgroundColor: 'var(--secondary-bg)',
            borderRadius: 'var(--radius-xl)',
            padding: 'var(--spacing-6)',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-sm)',
            transition: 'all var(--transition-base)',
            cursor: 'pointer',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-md)';
            e.currentTarget.style.transform = 'translateY(-2px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
            e.currentTarget.style.transform = 'translateY(0)';
          }}
          onClick={(e) => {
            if (e.target.closest('.pomodoro-container, button, .control-btn')) return;
            quickStartFocus();
            navigate('/pomodoro');
          }}
        >
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 'var(--spacing-4)',
            paddingBottom: 'var(--spacing-4)',
            borderBottom: '1px solid var(--border-color)',
          }}>
            <h3 style={{
              fontSize: '20px',
              fontWeight: 600,
              color: 'var(--text-color-dark)',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}>
              <HiLightningBolt style={{ color: 'var(--primary-color)' }} />
              Quick Start
            </h3>
            <HiArrowRight style={{ color: 'var(--text-color-light)', fontSize: '20px' }} />
          </div>
          <div onClick={(e) => e.stopPropagation()}>
            <Pomodoro />
          </div>
          {isRunning && (
            <p style={{ marginTop: 'var(--spacing-2)', fontSize: '12px', color: 'var(--success-color)', fontWeight: 600 }}>
              Session running · {currentSessionType} · {Math.floor(timeRemaining / 60)}:{String(timeRemaining % 60).padStart(2, '0')}
            </p>
          )}
          {nextTask && (
            <div style={{
              marginTop: 'var(--spacing-4)',
              padding: 'var(--spacing-3)',
              backgroundColor: 'rgba(35, 131, 226, 0.1)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(35, 131, 226, 0.2)',
            }}>
              <p style={{
                fontSize: '13px',
                color: 'var(--text-color)',
                margin: 0,
                fontWeight: 500,
              }}>
                Next: {nextTask.task.title}
              </p>
            </div>
          )}
        </motion.div>

        {/* Today's Focus Widget */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="dashboard-widget tasks-widget"
          style={{
            backgroundColor: 'var(--secondary-bg)',
            borderRadius: 'var(--radius-xl)',
            padding: 'var(--spacing-6)',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-sm)',
            transition: 'all var(--transition-base)',
            cursor: 'pointer',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-md)';
            e.currentTarget.style.transform = 'translateY(-2px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
            e.currentTarget.style.transform = 'translateY(0)';
          }}
          onClick={() => navigate('/tasks')}
        >
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 'var(--spacing-4)',
            paddingBottom: 'var(--spacing-4)',
            borderBottom: '1px solid var(--border-color)',
          }}>
            <h3 style={{
              fontSize: '20px',
              fontWeight: 600,
              color: 'var(--text-color-dark)',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}>
              <HiCheckCircle style={{ color: 'var(--primary-color)' }} />
              Today's Focus
            </h3>
            <HiArrowRight style={{ color: 'var(--text-color-light)', fontSize: '20px' }} />
          </div>
          
          {priorityLoading ? (
            <div style={{
              padding: 'var(--spacing-8)',
              textAlign: 'center',
              color: 'var(--text-color-light)',
            }}>
              Loading tasks...
            </div>
          ) : todayFocusTasks.length > 0 ? (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--spacing-3)',
            }}>
              {todayFocusTasks.map((task, index) => (
                <motion.div
                  key={task.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.3 + index * 0.1 }}
                  style={{
                    padding: 'var(--spacing-3)',
                    backgroundColor: 'var(--bg-color)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-3)',
                  }}
                >
                  <div style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: index === 0 ? 'var(--primary-color)' : 'var(--text-color-light)',
                  }} />
                  <div style={{ flex: 1 }}>
                    <p style={{
                      fontSize: '14px',
                      fontWeight: 500,
                      color: 'var(--text-color-dark)',
                      margin: 0,
                    }}>
                      {task.title}
                    </p>
                    {task.outcome && (
                      <p style={{
                        fontSize: '12px',
                        color: 'var(--text-color-light)',
                        margin: 'var(--spacing-1) 0 0 0',
                      }}>
                        {task.outcome}
                      </p>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          ) : (
            <div style={{
              padding: 'var(--spacing-8)',
              textAlign: 'center',
              color: 'var(--text-color-light)',
            }}>
              <p style={{ margin: 0 }}>No tasks yet. Add one to get started!</p>
            </div>
          )}
        </motion.div>

        {/* Upcoming Widget */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="dashboard-widget timetable-widget"
          style={{
            backgroundColor: 'var(--secondary-bg)',
            borderRadius: 'var(--radius-xl)',
            padding: 'var(--spacing-6)',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-sm)',
            transition: 'all var(--transition-base)',
            cursor: 'pointer',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-md)';
            e.currentTarget.style.transform = 'translateY(-2px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
            e.currentTarget.style.transform = 'translateY(0)';
          }}
          onClick={() => navigate('/timetable')}
        >
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 'var(--spacing-4)',
            paddingBottom: 'var(--spacing-4)',
            borderBottom: '1px solid var(--border-color)',
          }}>
            <h3 style={{
              fontSize: '20px',
              fontWeight: 600,
              color: 'var(--text-color-dark)',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}>
              <HiClock style={{ color: 'var(--primary-color)' }} />
              Upcoming
            </h3>
            <HiArrowRight style={{ color: 'var(--text-color-light)', fontSize: '20px' }} />
          </div>
          
          {upcomingCommitments.length > 0 ? (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--spacing-3)',
            }}>
              {upcomingCommitments.map((commitment, index) => (
                <div
                  key={commitment.id}
                  style={{
                    padding: 'var(--spacing-3)',
                    backgroundColor: 'var(--bg-color)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <p style={{
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-color-dark)',
                    margin: '0 0 var(--spacing-1) 0',
                  }}>
                    {commitment.title}
                  </p>
                  <p style={{
                    fontSize: '12px',
                    color: 'var(--text-color-light)',
                    margin: 0,
                  }}>
                    {formatTime(commitment.start)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div style={{
              padding: 'var(--spacing-8)',
              textAlign: 'center',
              color: 'var(--text-color-light)',
            }}>
              <p style={{ margin: 0 }}>No upcoming events scheduled.</p>
            </div>
          )}
        </motion.div>

        {/* Daily Zen Widget */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="dashboard-widget affirmation-widget"
          style={{
            backgroundColor: 'var(--secondary-bg)',
            borderRadius: 'var(--radius-xl)',
            padding: 'var(--spacing-6)',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-sm)',
            transition: 'all var(--transition-base)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            minHeight: '200px',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-md)';
            e.currentTarget.style.transform = 'translateY(-2px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
            e.currentTarget.style.transform = 'translateY(0)';
          }}
        >
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-2)',
            marginBottom: 'var(--spacing-4)',
            paddingBottom: 'var(--spacing-4)',
            borderBottom: '1px solid var(--border-color)',
          }}>
            <HiSparkles style={{ color: 'var(--primary-color)', fontSize: '24px' }} />
            <h3 style={{
              fontSize: '20px',
              fontWeight: 600,
              color: 'var(--text-color-dark)',
              margin: 0,
            }}>
              Daily Zen
            </h3>
          </div>
          <div style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
          }}>
            <p style={{
              fontSize: '18px',
              fontWeight: 500,
              color: 'var(--text-color-dark)',
              margin: 0,
              lineHeight: 1.6,
              fontStyle: 'italic',
            }}>
              "{dailyQuote}"
            </p>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
};

export default HomeView;
