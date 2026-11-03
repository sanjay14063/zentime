import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import ScrollReveal from '../components/ScrollReveal';
import TypewriterText from '../components/TypewriterText';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { auth, db } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import ZenForecast from '../components/ZenForecast';
import {
  HiLightningBolt,
  HiSparkles,
  HiCalendar,
  HiClipboardList,
  HiViewGrid,
  HiArrowRight,
  HiX,
} from 'react-icons/hi';
import { buildZenForecast } from '../services/zenForecast';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useExecution } from '../contexts/ExecutionContext';
import { POMODORO_PHASE, POMODORO_STATUS } from '../services/pomodoroTimer';
import {
  getForecastCommitmentsFromTimetable,
  getUpcomingFromTimetable,
} from '../services/upcomingSchedule';
import { getDailyZenQuote } from '../data/zenQuotes';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import { isTaskCompleted } from '../services/taskScope';
import './HomeView.css';

const PHASE_LABEL = {
  [POMODORO_PHASE.FOCUS]: 'Focus',
  [POMODORO_PHASE.SHORT_BREAK]: 'Short break',
  [POMODORO_PHASE.LONG_BREAK]: 'Long break',
};

const FEATURE_ENTRIES = [
  {
    id: 'tasks',
    title: 'Tasks',
    copy: 'Capture work, sort by what matters, and open a clear next action.',
    path: '/tasks',
    icon: HiClipboardList,
    action: 'Open tasks',
    tone: 'primary',
  },
  {
    id: 'timetable',
    title: 'Timetable',
    copy: 'Protect focus blocks around commitments so your week stays honest.',
    path: '/timetable',
    icon: HiCalendar,
    action: 'Open timetable',
    tone: 'accent',
  },
  {
    id: 'pomodoro',
    title: 'Focus',
    copy: 'Run a Pomodoro session with a calm timer and a single target.',
    path: '/pomodoro',
    icon: HiLightningBolt,
    action: 'Start focus',
    tone: 'focus',
  },
  {
    id: 'plan',
    title: "Today's plan",
    copy: 'See the day as an execution sequence—not a scattered checklist.',
    path: '/plan',
    icon: HiViewGrid,
    action: 'View plan',
    tone: 'plan',
  },
];

const START_STEPS = [
  {
    id: 'capture',
    step: '01',
    title: 'Capture one task',
    copy: 'Write down what matters—ZenTime keeps the noise out of the way.',
    path: '/tasks',
    action: 'Add a task',
    icon: HiClipboardList,
  },
  {
    id: 'protect',
    step: '02',
    title: 'Protect the hours',
    copy: 'Place commitments on the timetable so focus time stays real.',
    path: '/timetable',
    action: 'Open timetable',
    icon: HiCalendar,
  },
  {
    id: 'execute',
    step: '03',
    title: 'Run a quiet session',
    copy: 'Start Focus when you are ready—one timer, one target.',
    path: '/pomodoro',
    action: 'Start focus',
    icon: HiLightningBolt,
  },
];

const formatRemaining = (seconds) => {
  const safe = Math.max(0, Number(seconds) || 0);
  const mm = Math.floor(safe / 60);
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
};

const firstNameFrom = (displayName) => {
  const raw = typeof displayName === 'string' ? displayName.trim() : '';
  if (!raw) return null;
  return raw.split(/\s+/)[0];
};

const tipStorageKey = (uid) => `zentime.homeTip.dismissed.${uid || 'anon'}`;

const HomeView = () => {
  const navigate = useNavigate();
  const {
    quickStartFocus,
    pauseTimer,
    resumeTimer,
    isRunning,
    timeRemaining,
    currentSessionType,
    status,
  } = usePomodoro();
  const [currentUser, setCurrentUser] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [tipDismissed, setTipDismissed] = useState(true);
  const { timetableWithCalendar } = useExecution();
  const localDateKey = useLocalDateKey();

  const currentEnergy = getCurrentEnergy(energyCheckIns);
  const { nextTask, tasks } = usePriorityEngine({
    currentEnergy,
  });

  const dailyQuote = useMemo(() => {
    const [year, month, day] = localDateKey.split('-').map(Number);
    return getDailyZenQuote(new Date(year, month - 1, day));
  }, [localDateKey]);
  const todayLabel = useMemo(() => {
    const [year, month, day] = localDateKey.split('-').map(Number);
    return format(new Date(year, month - 1, day), 'EEEE, MMMM d');
  }, [localDateKey]);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setTipDismissed(true);
      return;
    }
    try {
      setTipDismissed(localStorage.getItem(tipStorageKey(currentUser.uid)) === '1');
    } catch {
      setTipDismissed(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setEnergyCheckIns([]);
      return undefined;
    }

    const checkInsRef = collection(db, 'energy_checkins');
    const q = query(checkInsRef, where('userId', '==', currentUser.uid));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetched = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      setEnergyCheckIns(fetched);
    });

    return () => unsubscribe();
  }, [currentUser]);

  const nextUp = useMemo(
    () => getUpcomingFromTimetable(timetableWithCalendar, { now: new Date(), limit: 1 })[0] || null,
    [timetableWithCalendar],
  );

  const forecastCommitments = useMemo(
    () => getForecastCommitmentsFromTimetable(timetableWithCalendar, new Date()),
    [timetableWithCalendar],
  );

  const openTasks = useMemo(
    () => (Array.isArray(tasks) ? tasks.filter((task) => !isTaskCompleted(task)) : []),
    [tasks],
  );

  const firstName = firstNameFrom(currentUser?.displayName);
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const forecast = buildZenForecast({
    currentEnergy,
    tasks,
    nextTask,
    commitments: forecastCommitments,
    now: new Date(),
  });

  const sessionActive = status === POMODORO_STATUS.RUNNING || status === POMODORO_STATUS.PAUSED;
  const phaseLabel = PHASE_LABEL[currentSessionType] || 'Focus';
  const isFreshStart = openTasks.length === 0 && !nextUp && !sessionActive;

  const contextLine = (() => {
    if (sessionActive) {
      return {
        label: phaseLabel,
        detail: `${formatRemaining(timeRemaining)}${isRunning ? '' : ' · paused'}`,
      };
    }
    if (nextUp) {
      return { label: 'Up next', detail: `${nextUp.time} · ${nextUp.title}` };
    }
    if (nextTask?.task?.title) {
      return { label: 'Prime target', detail: nextTask.task.title };
    }
    if (openTasks.length > 0) {
      return {
        label: 'Ready',
        detail: `${openTasks.length} open task${openTasks.length === 1 ? '' : 's'} waiting`,
      };
    }
    return {
      label: 'Atelier open',
      detail: 'Capture · protect time · focus—start with one clear move.',
    };
  })();

  const handleStartFocus = () => {
    if (status === POMODORO_STATUS.PAUSED) {
      resumeTimer();
    } else if (!isRunning) {
      quickStartFocus();
    }
    navigate('/pomodoro');
  };

  const handleTogglePause = (event) => {
    event.stopPropagation();
    if (isRunning) {
      pauseTimer();
    }
  };

  const dismissTip = () => {
    setTipDismissed(true);
    if (!currentUser?.uid) return;
    try {
      localStorage.setItem(tipStorageKey(currentUser.uid), '1');
    } catch {
      /* ignore quota / private mode */
    }
  };

  const goFeature = (entry) => {
    if (entry.id === 'pomodoro' || entry.id === 'execute') {
      handleStartFocus();
      return;
    }
    navigate(entry.path);
  };

  const primaryCtaLabel = isRunning
    ? 'Continue session'
    : status === POMODORO_STATUS.PAUSED
      ? 'Resume focus'
      : isFreshStart
        ? 'Start your first focus'
        : 'Start focus';

  return (
    <div className={`home-view page-shell${isFreshStart ? ' home-view--fresh' : ''}`}>
      <ScrollReveal
        as="section"
        intensity="soft"
        className="home-welcome home-band home-band--hero home-welcome--parallax"
        aria-labelledby="home-welcome-title"
        data-ambient-section="welcome"
      >
        <div className="home-welcome__atmosphere" aria-hidden="true">
          <span className="home-welcome__glow home-welcome__glow--a" />
          <span className="home-welcome__glow home-welcome__glow--b" />
          <span className="home-welcome__veil" />
        </div>

        <div className="home-welcome__inner">
          <div className="home-welcome__copy">
            <div className="home-welcome__brand-row">
              <span className="home-welcome__mark" aria-hidden="true">Z</span>
              <p className="home-welcome__date">{todayLabel}</p>
            </div>
            <h1 id="home-welcome-title" className="home-welcome__greeting">
              <TypewriterText
                text={`${greeting}${firstName ? `, ${firstName}` : ''}`}
                onceKey="home-welcome-greeting"
                charMs={20}
                startDelayMs={40}
              />
            </h1>
            <p className="home-welcome__lede">
              {isFreshStart
                ? 'ZenTime is a focused work atelier—capture what matters, protect the hours that count, then execute without noise.'
                : 'Capture what matters, protect the hours that count, and run focused sessions without noise.'}
            </p>
            <div className="home-welcome__context" role="status">
              <span className="home-welcome__context-label">{contextLine.label}</span>
              <span className="home-welcome__context-detail">{contextLine.detail}</span>
            </div>
          </div>

          <div className="home-welcome__panel">
            <p className="home-welcome__panel-kicker">
              {isFreshStart ? 'Begin here' : 'Primary action'}
            </p>
            <div className="home-welcome__actions">
              <button
                type="button"
                className="btn btn-lg btn-primary home-welcome__cta"
                onClick={handleStartFocus}
              >
                <HiLightningBolt aria-hidden="true" />
                {primaryCtaLabel}
              </button>
              {isRunning && (
                <button type="button" className="btn btn-lg btn-secondary" onClick={handleTogglePause}>
                  Pause
                </button>
              )}
              <button
                type="button"
                className="btn btn-lg btn-secondary"
                onClick={() => navigate(isFreshStart ? '/tasks' : '/plan')}
              >
                {isFreshStart ? 'Add a task' : "Today's Plan"}
              </button>
            </div>
            {isFreshStart && (
              <p className="home-welcome__panel-hint">
                No forced tour—three quiet steps below if you want a path.
              </p>
            )}
          </div>
        </div>
      </ScrollReveal>

      {!tipDismissed && (
        <ScrollReveal intensity="soft" className="home-tip-wrap" delay={0.04}>
          <aside className="home-tip" aria-label="Getting started tip">
            <HiSparkles className="home-tip__icon" aria-hidden="true" />
            <p className="home-tip__copy">
              {isFreshStart
                ? 'Optional tip: add one task, then reserve a focus block on Timetable. Dismiss anytime.'
                : 'Use Focus when you are ready to execute; Timetable keeps commitments from colliding with deep work.'}
            </p>
            <button type="button" className="btn-icon home-tip__dismiss" onClick={dismissTip} aria-label="Dismiss tip">
              <HiX aria-hidden="true" />
            </button>
          </aside>
        </ScrollReveal>
      )}

      {isFreshStart ? (
        <ScrollReveal
          as="section"
          intensity="lift"
          className="home-empty home-band home-band--split"
          aria-labelledby="home-empty-title"
          data-ambient-section="empty"
        >
          <div className="home-empty__intro">
            <p className="home-empty__eyebrow">First session</p>
            <h2 id="home-empty-title" className="home-empty__title">
              <TypewriterText
                text="Your atelier is ready"
                onceKey="home-empty-title"
                charMs={24}
                startDelayMs={120}
              />
            </h2>
            <p className="home-empty__body">
              Nothing here yet—by design. Start with one clear step. ZenTime stays calm while you build the day.
            </p>
          </div>

          <ol className="home-start-path" aria-label="Suggested first steps">
            {START_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <li key={step.id} className="home-start-path__item">
                  <button
                    type="button"
                    className="home-start-path__card"
                    onClick={() => goFeature(step)}
                  >
                    <span className="home-start-path__step" aria-hidden="true">{step.step}</span>
                    <span className="home-start-path__icon" aria-hidden="true">
                      <Icon />
                    </span>
                    <span className="home-start-path__copy">
                      <span className="home-start-path__title">{step.title}</span>
                      <span className="home-start-path__desc">{step.copy}</span>
                    </span>
                    <span className="home-start-path__action">
                      {step.action}
                      <HiArrowRight aria-hidden="true" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </ScrollReveal>
      ) : (
        <ScrollReveal
          intensity="standard"
          className="home-band home-band--feature"
          data-ambient-section="forecast"
        >
          <ZenForecast
            forecast={forecast}
            currentEnergy={currentEnergy}
            onPrimaryAction={() => navigate(nextTask ? '/tasks' : '/plan')}
          />
        </ScrollReveal>
      )}

      <ScrollReveal
        as="section"
        intensity="soft"
        className="home-discover home-band home-band--grid"
        aria-labelledby="home-discover-title"
        data-ambient-section="discover"
      >
        <div className="home-discover__header">
          <h2 id="home-discover-title" className="home-discover__title">
            {isFreshStart ? 'Four spaces, one workflow' : 'Explore ZenTime'}
          </h2>
          <p className="home-discover__subtitle">
            {isFreshStart
              ? 'Capture, schedule, focus, and review the day—open any space when you need it.'
              : 'Four spaces that cover capture, schedule, focus, and the day\'s plan.'}
          </p>
        </div>
        <ScrollReveal
          className="home-discover__grid"
          stagger
          staggerDelay={0.045}
          itemClassName="home-discover__cell"
        >
          {FEATURE_ENTRIES.map((entry, index) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.id}
                type="button"
                className={`home-discover__card home-discover__card--${entry.tone}${index === 0 ? ' home-discover__card--lead' : ''}`}
                onClick={() => goFeature(entry)}
              >
                <span className="home-discover__top">
                  <span className="home-discover__icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="home-discover__index" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </span>
                <span className="home-discover__card-title">{entry.title}</span>
                <span className="home-discover__card-copy">{entry.copy}</span>
                <span className="home-discover__card-action">
                  {entry.action}
                  <HiArrowRight aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </ScrollReveal>
      </ScrollReveal>

      <ScrollReveal
        as="footer"
        intensity="soft"
        className="home-footer home-band home-band--quiet"
        aria-label="Daily note"
      >
        <HiSparkles aria-hidden="true" />
        <p>&ldquo;{dailyQuote}&rdquo;</p>
      </ScrollReveal>
    </div>
  );
};

export default HomeView;
