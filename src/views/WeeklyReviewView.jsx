import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot, addDoc, getDocs, orderBy, limit } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { startOfWeek, endOfWeek, format, isWithinInterval, differenceInDays } from 'date-fns';
import { HiCheckCircle, HiXCircle, HiLightBulb, HiTrendingUp, HiTrendingDown } from 'react-icons/hi';
import { buildWeeklyAdjustment, saveWeeklyAdjustment, loadWeeklyAdjustment } from '../services/taskBehaviorEngine';

const WeeklyReviewView = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [strategicQuestion, setStrategicQuestion] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [lastReview, setLastReview] = useState(null);
  const [weeklyAdjustment, setWeeklyAdjustment] = useState(null);

  // Get current week
  const weekStart = useMemo(() => startOfWeek(new Date(), { weekStartsOn: 1 }), []);
  const weekEnd = useMemo(() => endOfWeek(new Date(), { weekStartsOn: 1 }), []);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  // Fetch tasks
  useEffect(() => {
    if (currentUser) {
      const tasksQuery = query(
        collection(db, 'tasks'),
        where('userId', '==', currentUser.uid)
      );
      
      const unsubscribe = onSnapshot(tasksQuery, (snapshot) => {
        const fetched = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setTasks(fetched);
      });
      
      return () => unsubscribe();
    }
  }, [currentUser]);

  // Fetch sessions
  useEffect(() => {
    if (currentUser) {
      const sessionsQuery = query(
        collection(db, 'pomodoro_sessions'),
        where('userId', '==', currentUser.uid),
        orderBy('createdAt', 'desc')
      );
      
      const unsubscribe = onSnapshot(sessionsQuery, (snapshot) => {
        const fetched = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setSessions(fetched);
      });
      
      return () => unsubscribe();
    }
  }, [currentUser]);

  // Fetch projects
  useEffect(() => {
    if (currentUser) {
      const projectsQuery = query(
        collection(db, 'projects'),
        where('userId', '==', currentUser.uid)
      );
      
      const unsubscribe = onSnapshot(projectsQuery, (snapshot) => {
        const fetched = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setProjects(fetched);
      });
      
      return () => unsubscribe();
    }
  }, [currentUser]);

  // Check for existing review
  useEffect(() => {
    if (currentUser) {
      const reviewsQuery = query(
        collection(db, 'weekly_reviews'),
        where('userId', '==', currentUser.uid),
        orderBy('createdAt', 'desc'),
        limit(1)
      );
      
      getDocs(reviewsQuery).then((snapshot) => {
        if (!snapshot.empty) {
          const review = snapshot.docs[0].data();
          const reviewDate = new Date(review.weekStart);
          
          // Check if review is for current week
          if (isWithinInterval(reviewDate, { start: weekStart, end: weekEnd })) {
            setLastReview(review);
            setStrategicQuestion(review.strategicQuestion || '');
            setSubmitted(true);
          }
        }
        setLoading(false);
      });
    }
  }, [currentUser, weekStart, weekEnd]);

  // Calculate insights
  const insights = useMemo(() => {
    if (tasks.length === 0 && sessions.length === 0) {
      return [];
    }

    const weekTasks = tasks.filter(task => {
      const taskDate = new Date(task.createdAt);
      return isWithinInterval(taskDate, { start: weekStart, end: weekEnd });
    });

    const weekSessions = sessions.filter(session => {
      const sessionDate = new Date(session.createdAt);
      return isWithinInterval(sessionDate, { start: weekStart, end: weekEnd });
    });

    const completedTasks = weekTasks.filter(t => t.completed);
    const plannedTasks = weekTasks.length;
    const completionRate = plannedTasks > 0 ? (completedTasks.length / plannedTasks) * 100 : 0;

    const completedSessions = weekSessions.filter(s => s.completed);
    const sessionSuccessRate = weekSessions.length > 0 
      ? (completedSessions.length / weekSessions.length) * 100 
      : 0;

    // Find stalled projects
    const stalledProjects = projects.filter(project => {
      if (!project.taskIds || project.taskIds.length === 0) return false;
      
      const projectTasks = tasks.filter(t => project.taskIds.includes(t.id));
      const recentActivity = projectTasks.some(task => {
        const updated = new Date(task.updatedAt || task.createdAt);
        const daysSinceUpdate = differenceInDays(new Date(), updated);
        return daysSinceUpdate <= 7;
      });
      
      return !recentActivity && projectTasks.some(t => !t.completed);
    });

    // Calculate time leakage (sessions that were interrupted or not completed)
    const interruptedSessions = weekSessions.filter(s => s.interrupted || !s.completed);
    const timeLeakage = interruptedSessions.length;

    const insightsList = [];

    // Insight 1: Completion rate
    if (plannedTasks > 0) {
      if (completionRate >= 80) {
        insightsList.push({
          type: 'success',
          icon: HiCheckCircle,
          text: `You completed ${completedTasks.length} out of ${plannedTasks} tasks this week (${completionRate.toFixed(0)}% completion rate)`,
        });
      } else if (completionRate < 50) {
        insightsList.push({
          type: 'warning',
          icon: HiTrendingDown,
          text: `Completion rate was ${completionRate.toFixed(0)}% - consider reducing planned tasks or adjusting expectations`,
        });
      } else {
        insightsList.push({
          type: 'info',
          icon: HiTrendingUp,
          text: `You completed ${completedTasks.length} out of ${plannedTasks} tasks this week`,
        });
      }
    }

    // Insight 2: Session success rate
    if (weekSessions.length > 0) {
      if (sessionSuccessRate >= 80) {
        insightsList.push({
          type: 'success',
          icon: HiCheckCircle,
          text: `High focus session success rate: ${sessionSuccessRate.toFixed(0)}% of sessions completed`,
        });
      } else if (sessionSuccessRate < 50) {
        insightsList.push({
          type: 'warning',
          icon: HiTrendingDown,
          text: `Focus sessions struggled: only ${sessionSuccessRate.toFixed(0)}% were completed`,
        });
      }
    }

    // Insight 3: Stalled projects
    if (stalledProjects.length > 0) {
      insightsList.push({
        type: 'warning',
        icon: HiXCircle,
        text: `${stalledProjects.length} project(s) have stalled - no activity in the last 7 days`,
      });
    }

    // Insight 4: Time leakage
    if (timeLeakage > 0) {
      insightsList.push({
        type: 'info',
        icon: HiLightBulb,
        text: `${timeLeakage} focus session(s) were interrupted - consider blocking distractions`,
      });
    }

    // Insight 5: High-effort task completion
    const highEffortCompleted = completedTasks.filter(t => 
      (t.estimatedEffort || t.effort_level) === 'high'
    ).length;
    if (highEffortCompleted > 0) {
      insightsList.push({
        type: 'success',
        icon: HiCheckCircle,
        text: `You completed ${highEffortCompleted} high-effort task(s) this week - great work!`,
      });
    }

    // Limit to 5 insights
    return insightsList.slice(0, 5);
  }, [tasks, sessions, projects, weekStart, weekEnd]);

  useEffect(() => {
    const previousAdjustment = loadWeeklyAdjustment();
    const adjustment = buildWeeklyAdjustment({
      tasks,
      sessions,
      previousAdjustment,
    });
    setWeeklyAdjustment(adjustment);
    saveWeeklyAdjustment(adjustment);
  }, [tasks, sessions]);

  const handleSubmit = async () => {
    if (!currentUser || !strategicQuestion.trim()) return;

    try {
      await addDoc(collection(db, 'weekly_reviews'), {
        userId: currentUser.uid,
        weekStart: weekStart.toISOString(),
        weekEnd: weekEnd.toISOString(),
        insights: insights.map(i => i.text),
        strategicQuestion: strategicQuestion.trim(),
        priorityWeights: {
          deadlineProximity: 1.0,
          personalImportance: 1.0,
          projectImportance: 1.0,
          postponementFrequency: 1.0,
          effortVsTime: 1.0,
          energyCompatibility: 1.0,
        },
        createdAt: new Date().toISOString(),
      });

      setSubmitted(true);
    } catch (error) {
      console.error('Error submitting weekly review:', error);
    }
  };

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100%',
        color: 'var(--text-color-light)',
      }}>
        Loading weekly review...
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: '100%',
        backgroundColor: 'var(--bg-color)',
        maxWidth: '800px',
        margin: '0 auto',
      }}
    >
      {/* Header */}
      <div style={{
        marginBottom: 'var(--spacing-6)',
        paddingBottom: 'var(--spacing-4)',
        borderBottom: '1px solid var(--border-color)',
      }}>
        <h1 style={{
          fontSize: '32px',
          fontWeight: 700,
          color: 'var(--text-color-dark)',
          margin: '0 0 var(--spacing-2) 0',
          letterSpacing: '-0.03em',
        }}>
          Weekly Review
        </h1>
        <p style={{
          fontSize: '15px',
          color: 'var(--text-color-light)',
          margin: 0,
        }}>
          {format(weekStart, 'MMM d')} - {format(weekEnd, 'MMM d, yyyy')}
        </p>
      </div>

      {weeklyAdjustment && (
        <div style={{
          marginBottom: 'var(--spacing-6)',
          padding: 'var(--spacing-4)',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'rgba(35, 131, 226, 0.08)',
          border: '1px solid rgba(35, 131, 226, 0.2)',
        }}>
          <h2 style={{
            fontSize: '20px',
            fontWeight: 600,
            color: 'var(--text-color-dark)',
            margin: '0 0 var(--spacing-2) 0',
          }}>
            Weekly Auto Review
          </h2>
          <p style={{ margin: 0, color: 'var(--text-color-light)' }}>
            Completion rate {weeklyAdjustment.completion_rate}% • Momentum {weeklyAdjustment.momentum_score}/100 • Trend {weeklyAdjustment.trend}
          </p>
          <p style={{ margin: 'var(--spacing-2) 0 0 0', color: 'var(--text-color-light)' }}>
            Next-week workload factor {weeklyAdjustment.workload_factor} • focus blocks/day {weeklyAdjustment.recommended_daily_focus_blocks}
          </p>
        </div>
      )}

      {/* Insights */}
      <div style={{ marginBottom: 'var(--spacing-6)' }}>
        <h2 style={{
          fontSize: '20px',
          fontWeight: 600,
          color: 'var(--text-color-dark)',
          marginBottom: 'var(--spacing-4)',
        }}>
          Key Insights
        </h2>
        
        {insights.length === 0 ? (
          <div style={{
            padding: 'var(--spacing-6)',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'var(--secondary-bg)',
            border: '1px solid var(--border-color)',
            textAlign: 'center',
            color: 'var(--text-color-light)',
          }}>
            No data available for this week yet. Start working to see insights!
          </div>
        ) : (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--spacing-3)',
          }}>
            {insights.map((insight, index) => {
              const Icon = insight.icon;
              const colorMap = {
                success: '#10b981',
                warning: '#fbbf24',
                info: 'var(--primary-color)',
              };
              
              return (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.1 }}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 'var(--spacing-3)',
                    padding: 'var(--spacing-4)',
                    borderRadius: 'var(--radius-lg)',
                    backgroundColor: 'var(--secondary-bg)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <Icon style={{
                    fontSize: '24px',
                    color: colorMap[insight.type],
                    flexShrink: 0,
                    marginTop: '2px',
                  }} />
                  <p style={{
                    fontSize: '14px',
                    color: 'var(--text-color)',
                    margin: 0,
                    lineHeight: 1.6,
                  }}>
                    {insight.text}
                  </p>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Strategic Question */}
      <div style={{ marginBottom: 'var(--spacing-6)' }}>
        <h2 style={{
          fontSize: '20px',
          fontWeight: 600,
          color: 'var(--text-color-dark)',
          marginBottom: 'var(--spacing-4)',
        }}>
          Strategic Focus
        </h2>
        
        {submitted ? (
          <div style={{
            padding: 'var(--spacing-6)',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.3)',
          }}>
            <p style={{
              fontSize: '16px',
              fontWeight: 500,
              color: 'var(--text-color-dark)',
              marginBottom: 'var(--spacing-2)',
            }}>
              What matters most next week?
            </p>
            <p style={{
              fontSize: '14px',
              color: 'var(--text-color)',
              margin: 0,
              lineHeight: 1.6,
            }}>
              {strategicQuestion}
            </p>
          </div>
        ) : (
          <div style={{
            padding: 'var(--spacing-6)',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'var(--secondary-bg)',
            border: '1px solid var(--border-color)',
          }}>
            <label style={{
              display: 'block',
              fontSize: '16px',
              fontWeight: 500,
              color: 'var(--text-color-dark)',
              marginBottom: 'var(--spacing-3)',
            }}>
              What matters most next week?
            </label>
            <textarea
              value={strategicQuestion}
              onChange={(e) => setStrategicQuestion(e.target.value)}
              placeholder="e.g., Finish the project proposal, improve focus session consistency, reduce task overload..."
              rows={4}
              style={{
                width: '100%',
                padding: 'var(--spacing-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--input-border)',
                backgroundColor: 'var(--input-bg)',
                color: 'var(--text-color)',
                fontSize: '14px',
                fontFamily: 'inherit',
                resize: 'vertical',
                transition: 'all var(--transition-fast)',
                marginBottom: 'var(--spacing-4)',
              }}
              onFocus={(e) => {
                e.target.style.borderColor = 'var(--input-focus)';
                e.target.style.boxShadow = '0 0 0 1px var(--input-focus)';
              }}
              onBlur={(e) => {
                e.target.style.borderColor = 'var(--input-border)';
                e.target.style.boxShadow = 'none';
              }}
            />
            <button
              onClick={handleSubmit}
              disabled={!strategicQuestion.trim()}
              style={{
                padding: 'var(--spacing-2) var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                backgroundColor: strategicQuestion.trim() ? 'var(--primary-color)' : 'var(--border-color)',
                color: 'white',
                fontSize: '14px',
                fontWeight: 500,
                cursor: strategicQuestion.trim() ? 'pointer' : 'not-allowed',
                transition: 'all var(--transition-fast)',
              }}
              onMouseEnter={(e) => {
                if (strategicQuestion.trim()) {
                  e.currentTarget.style.backgroundColor = 'var(--primary-hover)';
                }
              }}
              onMouseLeave={(e) => {
                if (strategicQuestion.trim()) {
                  e.currentTarget.style.backgroundColor = 'var(--primary-color)';
                }
              }}
            >
              Save Review
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
};

export default WeeklyReviewView;
