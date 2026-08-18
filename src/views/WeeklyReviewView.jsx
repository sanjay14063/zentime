import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot, addDoc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { format } from 'date-fns';
import { HiCheckCircle, HiXCircle, HiLightBulb, HiTrendingUp, HiTrendingDown } from 'react-icons/hi';
import { loadPreviousMomentumScore, saveWeeklyAdjustment } from '../services/taskBehaviorEngine';
import { useExecution } from '../contexts/ExecutionContext';
import {
  buildWeeklyReviewInsightList,
  computeWeeklyReviewMetrics,
  formatCompletionRateLabel,
  metricsToWeeklyAdjustment,
  resolveWeeklyReviewNotification,
  resolveWeeklyReviewPeriod,
  selectCurrentWeekReview,
} from '../services/weeklyReview.js';
import './WeeklyReviewView.css';

const WeeklyReviewView = () => {
  const { weeklyPlan } = useExecution();
  const [currentUser, setCurrentUser] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [projects, setProjects] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [strategicQuestion, setStrategicQuestion] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const todayKey = format(new Date(), 'yyyy-MM-dd');
  const reviewPeriod = useMemo(
    () => resolveWeeklyReviewPeriod(new Date()),
    [todayKey],
  );
  const { weekStart, weekEnd } = reviewPeriod;

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    if (!currentUser) {
      setTasks([]);
      setSessions([]);
      setProjects([]);
      setReviews([]);
      setLoadError(null);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setLoadError(null);

    let tasksReady = false;
    let sessionsReady = false;
    let projectsReady = false;
    let reviewsReady = false;
    /** @type {string | null} */
    let firstError = null;

    const markReady = () => {
      if (tasksReady && sessionsReady && projectsReady && reviewsReady) {
        setLoading(false);
        setLoadError(firstError);
      }
    };

    const handleSnapshotError = (label) => (error) => {
      console.error(`Weekly review ${label} listener failed:`, error);
      if (!firstError) {
        firstError = `Could not load ${label}. ${error?.message || 'Please try again.'}`;
      }
      if (label === 'tasks') tasksReady = true;
      if (label === 'sessions') sessionsReady = true;
      if (label === 'projects') projectsReady = true;
      if (label === 'reviews') reviewsReady = true;
      markReady();
    };

    const unsubTasks = onSnapshot(
      query(collection(db, 'tasks'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setTasks(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        tasksReady = true;
        markReady();
      },
      handleSnapshotError('tasks'),
    );

    const unsubSessions = onSnapshot(
      query(collection(db, 'pomodoro_sessions'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setSessions(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        sessionsReady = true;
        markReady();
      },
      handleSnapshotError('sessions'),
    );

    const unsubProjects = onSnapshot(
      query(collection(db, 'projects'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setProjects(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        projectsReady = true;
        markReady();
      },
      handleSnapshotError('projects'),
    );

    const unsubReviews = onSnapshot(
      query(collection(db, 'weekly_reviews'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setReviews(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        reviewsReady = true;
        markReady();
      },
      handleSnapshotError('reviews'),
    );

    return () => {
      unsubTasks();
      unsubSessions();
      unsubProjects();
      unsubReviews();
    };
  }, [currentUser]);

  const lastReview = useMemo(
    () => selectCurrentWeekReview(reviews, weekStart, weekEnd),
    [reviews, weekStart, weekEnd],
  );

  const metrics = useMemo(() => computeWeeklyReviewMetrics({
    tasks,
    sessions,
    weeklyPlan,
    weekStart,
    weekEnd,
    previousMomentumScore: currentUser
      ? loadPreviousMomentumScore(currentUser.uid)
      : null,
  }), [tasks, sessions, weeklyPlan, weekStart, weekEnd, currentUser]);

  const weeklyAdjustment = useMemo(
    () => metricsToWeeklyAdjustment(metrics),
    [metrics],
  );

  useEffect(() => {
    saveWeeklyAdjustment(weeklyAdjustment);
  }, [weeklyAdjustment]);

  useEffect(() => {
    if (lastReview) {
      setStrategicQuestion(lastReview.strategicQuestion || '');
      setSubmitted(true);
    } else if (!loading) {
      setSubmitted(false);
    }
  }, [lastReview, loading]);

  const insights = useMemo(() => buildWeeklyReviewInsightList({
    metrics,
    projects,
    tasks,
    sessions,
    weekStart,
    weekEnd,
    icons: {
      success: HiCheckCircle,
      warning: HiTrendingDown,
      info: HiTrendingUp,
      down: HiTrendingDown,
      lightbulb: HiLightBulb,
      cancel: HiXCircle,
    },
  }), [metrics, projects, tasks, sessions, weekStart, weekEnd]);

  const notification = useMemo(
    () => resolveWeeklyReviewNotification({ metrics, reviewSaved: Boolean(lastReview) }),
    [metrics, lastReview],
  );

  const handleSubmit = async () => {
    if (!currentUser || !strategicQuestion.trim()) return;

    setSubmitError(null);
    try {
      await addDoc(collection(db, 'weekly_reviews'), {
        userId: currentUser.uid,
        weekStart: weekStart.toISOString(),
        weekEnd: weekEnd.toISOString(),
        insights: insights.map((i) => i.text),
        strategicQuestion: strategicQuestion.trim(),
        metrics: {
          plannedTaskCount: metrics.plannedTaskCount,
          completedTaskCount: metrics.completedTaskCount,
          completionRate: metrics.completionRate,
          completionRateStatus: metrics.completionRateStatus,
          momentumScore: metrics.momentumScore,
          trend: metrics.trend,
        },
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
      setSubmitError(error?.message || 'Could not save your review. Please try again.');
    }
  };

  if (loading) {
    return (
      <div className="weekly-review-page weekly-review-page--loading page-shell">
        <div className="weekly-review-loading">
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-text" style={{ width: '40%' }} />
          <div className="skeleton" style={{ height: 120, marginTop: 24 }} />
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="weekly-review-page page-shell">
        <div className="weekly-review-empty card">
          <p className="type-section-title">Sign in required</p>
          <p className="type-body-sm">Sign in to view and save your weekly review.</p>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      className="weekly-review-page page-shell"
    >
      <header className="weekly-review-header">
        <span className="weekly-review-header__eyebrow">Reflection</span>
        <h1 className="page-header__title">Weekly Review</h1>
        <p className="page-header__subtitle">
          {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d, yyyy')}
        </p>
      </header>

      {notification && (
        <div
          className={`weekly-review-notice weekly-review-notice--${notification.type}`}
          role="status"
        >
          <div>
            <strong>{notification.title}</strong>
            <p>{notification.message}</p>
          </div>
        </div>
      )}

      {loadError && (
        <div className="alert alert--warning weekly-review-alert" role="status">
          {loadError} Showing partial data where available.
        </div>
      )}

      <section className="weekly-review-adjustment">
        <h2 className="type-card-title">Weekly auto review</h2>
        <p className="type-body-sm">
          Completion rate {formatCompletionRateLabel(metrics)} · Momentum {metrics.momentumScore}/100 · Trend {metrics.trend}
        </p>
        <p className="type-caption">
          {metrics.plannedTaskCount} planned task{metrics.plannedTaskCount === 1 ? '' : 's'} this week
          {metrics.completionRateStatus === 'available'
            ? ` · ${metrics.completedTaskCount} completed`
            : ''}
          {' · '}Next-week workload factor {metrics.workloadFactor} · focus blocks/day {metrics.recommendedDailyFocusBlocks}
        </p>
      </section>

      <section className="weekly-review-section">
        <h2 className="type-section-title">Key insights</h2>

        {insights.length === 0 ? (
          <div className="weekly-review-empty card">
            <p className="type-body-sm">
              No focus sessions or planned tasks yet for this week. Activity will appear here as you plan and execute work.
            </p>
          </div>
        ) : (
          <div className="weekly-review-insights">
            {insights.map((insight, index) => {
              const Icon = insight.icon;
              return (
                <motion.div
                  key={insight.text}
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.06 }}
                  className={`weekly-review-insight weekly-review-insight--${insight.type}`}
                >
                  {Icon && <Icon className="weekly-review-insight__icon" aria-hidden="true" />}
                  <p className="type-body-sm weekly-review-insight__text">{insight.text}</p>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>

      <section className="weekly-review-section">
        <h2 className="type-section-title">Strategic focus</h2>

        {submitted ? (
          <div className="weekly-review-submitted card">
            <p className="type-card-title">What matters most next week?</p>
            <p className="type-body">{strategicQuestion}</p>
          </div>
        ) : (
          <div className="weekly-review-form card">
            <label className="type-card-title" htmlFor="weekly-review-question">
              What matters most next week?
            </label>
            <textarea
              id="weekly-review-question"
              value={strategicQuestion}
              onChange={(e) => setStrategicQuestion(e.target.value)}
              placeholder="e.g., Finish the project proposal, improve focus session consistency, reduce task overload..."
              rows={4}
              className="weekly-review-form__textarea notion-input"
            />
            {submitError && (
              <div className="alert alert--error weekly-review-alert">{submitError}</div>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSubmit}
              disabled={!strategicQuestion.trim()}
            >
              Save review
            </button>
          </div>
        )}
      </section>
    </motion.div>
  );
};

export default WeeklyReviewView;
