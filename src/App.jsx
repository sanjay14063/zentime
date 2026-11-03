import React, { useState, useEffect, useRef, lazy, Suspense, useMemo } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { ThemeProvider } from './ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext.jsx';
import { PomodoroProvider } from './contexts/PomodoroContext.jsx';
import { ToastProvider } from './contexts/ToastContext.jsx';
import FocusSessionFeedbackHost from './components/FocusSessionFeedbackHost.jsx';
import { DialogProvider } from './contexts/DialogContext.jsx';
import { ScheduleConflictProvider } from './contexts/ScheduleConflictContext.jsx';
import ScheduleConflictHost from './components/ScheduleConflictHost';
import { AppStateProvider } from './state/appState';
import { ExecutionProvider } from './contexts/ExecutionContext';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import GlobalKeyboardShortcuts from './components/GlobalKeyboardShortcuts';
import ExecutionAssistant from './components/ExecutionAssistant';
import GlobalFocusHost from './components/GlobalFocusHost';
import WeeklyReviewReminder from './components/WeeklyReviewReminder';
import Login from './components/Login';
import AmbientCanvas from './components/AmbientCanvas';
import RouteTransition from './components/RouteTransition';
import MicrosoftAuthCallback from './views/MicrosoftAuthCallback';
import { isMicrosoftAuthCallbackPath } from './auth/msalConfig';
import { maybeFinishGoogleCalendarRedirect } from './services/googleCalendar';
import { TutorialProvider } from './contexts/TutorialProvider.jsx';
import { useTutorial } from './contexts/tutorialContext';
import { walkthroughNavigation } from './services/tutorialState';
import CoachMarkHost from './components/CoachMarkHost';
import { PwaInstallHost } from './components/PwaInstallControls';
import AnalyticsScreenTracker from './components/AnalyticsScreenTracker';
import { resolveAmbientThemeKey } from './ui/ambientThemes';
import { useAmbientScroll, useAmbientSection } from './hooks/useAmbientScroll';
import './App.css';
import './components/ZenDialog.css';
import './components/ProjectColorIndicator.css';

const HomeView = lazy(() => import('./views/HomeView'));
const PomodoroView = lazy(() => import('./views/PomodoroView'));
const TaskView = lazy(() => import('./views/TaskView'));
const TimetableView = lazy(() => import('./views/TimetableView'));
const ConnectionsView = lazy(() => import('./views/ConnectionsView'));
const SettingsLayout = lazy(() => import('./layouts/SettingsLayout'));
const SettingsView = lazy(() => import('./views/SettingsView'));
const KeyboardShortcutsPanel = lazy(() => import('./views/settings/KeyboardShortcutsPanel'));
const LearnZenTimePanel = lazy(() => import('./views/settings/LearnZenTimePanel'));
const StatsView = lazy(() => import('./views/StatsView'));
const WeeklyReviewView = lazy(() => import('./views/WeeklyReviewView'));
const TodaysPlan = lazy(() => import('./components/TodaysPlan'));
const SearchView = lazy(() => import('./views/SearchView'));
const OnboardingWizard = lazy(() => import('./components/OnboardingWizard'));
const LazyDecisionButton = lazy(() => import('./components/DecisionButton'));

// Protected Route Component
const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return (
      <div className="loading-screen">
        <div className="loading-spinner"></div>
        <p>Loading...</p>
      </div>
    );
  }
  
  if (!user) {
    return <Login />;
  }
  
  return children;
};

// This component now correctly contains the logic for the app's layout
const AppContent = () => {
    const { user } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const { wizardMode, finishWalkthrough, skipWalkthrough } = useTutorial();
    const walkthroughOriginRef = useRef(null);
    const mainRef = useRef(null);
    const ambientCanvasRef = useRef(null);
    const ambientThemeKey = useMemo(
      () => resolveAmbientThemeKey(location.pathname),
      [location.pathname],
    );
    useAmbientScroll(mainRef, {
      enabled: Boolean(user),
      canvasRef: ambientCanvasRef,
    });
    const ambientPhase = useAmbientSection(mainRef, {
      enabled: Boolean(user) && ambientThemeKey === 'home',
      observeKey: location.pathname,
    });

    useEffect(() => {
        if (!wizardMode) walkthroughOriginRef.current = null;
    }, [wizardMode]);

    // Reset scroll on navigation — instant (no hijack / long smooth travel).
    useEffect(() => {
        const main = mainRef.current;
        if (!main) return;
        main.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        main.style.setProperty('--page-scroll', '0');
        main.style.setProperty('--ambient-scroll', '0');
        ambientCanvasRef.current?.style.setProperty('--ambient-scroll', '0');
        document.documentElement.style.setProperty('--page-scroll', '0');
    }, [location.pathname]);

    useEffect(() => {
        const main = mainRef.current;
        if (!main) return undefined;
        const onScroll = () => {
            const scrolled = main.scrollTop > 8;
            document.documentElement.classList.toggle('app-scrolled', scrolled);
        };
        onScroll();
        main.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            main.removeEventListener('scroll', onScroll);
            document.documentElement.classList.remove('app-scrolled');
        };
    }, [user]);

    const showWalkthroughStep = (stepId) => {
        walkthroughOriginRef.current ??= `${location.pathname}${location.search}`;
        const target = walkthroughNavigation({
            stepId,
            origin: walkthroughOriginRef.current,
            pathname: location.pathname,
        });
        if (target) navigate(target, { replace: true });
    };

    const returnFromWalkthrough = () => {
        const origin = walkthroughOriginRef.current;
        walkthroughOriginRef.current = null;
        if (origin && origin !== `${location.pathname}${location.search}`) {
            navigate(origin, { replace: true });
        }
    };

    useEffect(() => {
        if (!user) return undefined;
        let cancelled = false;
        maybeFinishGoogleCalendarRedirect(user).catch((error) => {
            if (!cancelled) {
                console.error('Google Calendar redirect sync failed:', error);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [user]);
    
    if (isMicrosoftAuthCallbackPath(location.pathname)) {
        return <MicrosoftAuthCallback />;
    }

    if (!user) {
        return <Login />;
    }

    return (
        <div className="app-layout">
            <AmbientCanvas
              ref={ambientCanvasRef}
              className="ambient-canvas--shell"
              themeKey={ambientThemeKey}
              phase={ambientThemeKey === 'home' ? ambientPhase : 'default'}
              intensity={ambientThemeKey === 'pomodoro' ? 0.85 : 1}
            />
            <GlobalKeyboardShortcuts />
            <Sidebar />
            <div className="content-wrapper">
                <Header />
                <main ref={mainRef} id="app-main">
                    <Suspense
                      fallback={(
                        <div className="route-loading" role="status" aria-label="Loading">
                          <div className="route-pending" />
                          <div className="route-loading__shell" aria-hidden="true">
                            <div className="route-loading__line route-loading__line--title" />
                            <div className="route-loading__line" />
                            <div className="route-loading__line route-loading__line--short" />
                          </div>
                        </div>
                      )}
                    >
                      <RouteTransition>
                        {(routeLocation) => (
                          <Routes location={routeLocation}>
                            <Route path="/auth/microsoft/callback" element={<MicrosoftAuthCallback />} />
                            <Route path="/" element={<HomeView />} />
                            <Route path="/pomodoro" element={<PomodoroView />} />
                            <Route path="/tasks" element={<TaskView />} />
                            <Route path="/timetable" element={<TimetableView />} />
                            <Route path="/connections" element={<ConnectionsView />} />
                            <Route path="/plan" element={<TodaysPlan />} />
                            <Route path="/settings" element={<SettingsLayout />}>
                              <Route index element={<SettingsView />} />
                              <Route path="shortcuts" element={<KeyboardShortcutsPanel />} />
                              <Route path="help" element={<LearnZenTimePanel />} />
                            </Route>
                            <Route path="/stats" element={<StatsView />} />
                            <Route path="/search" element={<SearchView />} />
                            <Route path="/review" element={<WeeklyReviewView />} />
                          </Routes>
                        )}
                      </RouteTransition>
                    </Suspense>
                </main>
            </div>
            <Suspense fallback={null}>
              <LazyDecisionButton />
              {wizardMode && (
                <OnboardingWizard
                  key={user.uid}
                  mode={wizardMode}
                  onStepChange={showWalkthroughStep}
                  onFinish={(result) => {
                    returnFromWalkthrough();
                    finishWalkthrough(result);
                  }}
                  onSkip={() => {
                    returnFromWalkthrough();
                    skipWalkthrough();
                  }}
                />
              )}
            </Suspense>
            <CoachMarkHost />
            <ExecutionAssistant />
            <GlobalFocusHost />
            <WeeklyReviewReminder />
        </div>
    );
};

// This is the top-level component that provides the theme state
const applyThemeClass = (isDarkMode) => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;
  root.classList.toggle('dark-mode', isDarkMode);
  root.classList.toggle('light-mode', !isDarkMode);
  if (body) {
    body.classList.toggle('dark-mode', isDarkMode);
    body.classList.toggle('light-mode', !isDarkMode);
  }
  root.style.colorScheme = isDarkMode ? 'dark' : 'light';
};

const App = () => {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const dark = localStorage.getItem('theme') !== 'light';
    applyThemeClass(dark);
    return dark;
  });

  useEffect(() => {
    applyThemeClass(isDarkMode);
    localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);

  const toggleDarkMode = () => {
    setIsDarkMode(prevMode => !prevMode);
  };

  return (
    <AuthProvider>
      <AppStateProvider>
        <PomodoroProvider>
          <ExecutionProvider>
            <ThemeProvider value={{ isDarkMode, toggleDarkMode }}>
              <ToastProvider>
                <FocusSessionFeedbackHost />
                <DialogProvider>
                    <ScheduleConflictProvider>
                    <PwaInstallHost />
                    <AnalyticsScreenTracker />
                    <TutorialProvider>
                      <AppContent />
                    </TutorialProvider>
                    <ScheduleConflictHost />
                  </ScheduleConflictProvider>
                </DialogProvider>
              </ToastProvider>
            </ThemeProvider>
          </ExecutionProvider>
        </PomodoroProvider>
      </AppStateProvider>
    </AuthProvider>
  );
};

export default App;
