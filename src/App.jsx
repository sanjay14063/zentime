import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import { ThemeProvider } from './ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext.jsx';
import { PomodoroProvider } from './contexts/PomodoroContext.jsx';
import { ToastProvider } from './contexts/ToastContext.jsx';
import { AppStateProvider } from './state/appState';
import { ExecutionProvider } from './contexts/ExecutionContext';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import GlobalKeyboardShortcuts from './components/GlobalKeyboardShortcuts';
import ExecutionAssistant from './components/ExecutionAssistant';
import GlobalFocusHost from './components/GlobalFocusHost';
import WeeklyReviewReminder from './components/WeeklyReviewReminder';
import Login from './components/Login';
import { db } from './firebase/config';
import { doc, getDoc } from 'firebase/firestore';

import './App.css';

const HomeView = lazy(() => import('./views/HomeView'));
const PomodoroView = lazy(() => import('./views/PomodoroView'));
const TaskView = lazy(() => import('./views/TaskView'));
const TimetableView = lazy(() => import('./views/TimetableView'));
const SettingsLayout = lazy(() => import('./layouts/SettingsLayout'));
const SettingsView = lazy(() => import('./views/SettingsView'));
const KeyboardShortcutsPanel = lazy(() => import('./views/settings/KeyboardShortcutsPanel'));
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
    const [showOnboarding, setShowOnboarding] = useState(false);
    const [checkingOnboarding, setCheckingOnboarding] = useState(true);
    
    useEffect(() => {
        if (user) {
            // Check if onboarding is needed
            const checkOnboarding = async () => {
                try {
                    const prefsRef = doc(db, 'user_preferences', user.uid);
                    const prefsSnap = await getDoc(prefsRef);
                    
                    if (!prefsSnap.exists() || !prefsSnap.data().onboardingCompleted) {
                        setShowOnboarding(true);
                    }
                    setCheckingOnboarding(false);
                } catch (error) {
                    console.error('Error checking onboarding:', error);
                    setCheckingOnboarding(false);
                }
            };
            checkOnboarding();
        }
    }, [user]);
    
    if (!user) {
        return <Login />;
    }
    
    if (checkingOnboarding) {
        return (
            <div className="loading-screen">
                <div className="loading-spinner"></div>
                <p>Loading...</p>
            </div>
        );
    }
    
    return (
        <div className="app-layout">
            <GlobalKeyboardShortcuts />
            <Sidebar />
            <div className="content-wrapper">
                <Header />
                <main>
                    <Suspense fallback={
                      <div className="loading-screen">
                        <div className="loading-spinner"></div>
                        <p>Loading workspace...</p>
                      </div>
                    }>
                      <Routes>
                        <Route path="/" element={<HomeView />} />
                        <Route path="/pomodoro" element={<PomodoroView />} />
                        <Route path="/tasks" element={<TaskView />} />
                        <Route path="/timetable" element={<TimetableView />} />
                        <Route path="/plan" element={<TodaysPlan />} />
                        <Route path="/settings" element={<SettingsLayout />}>
                          <Route index element={<SettingsView />} />
                          <Route path="shortcuts" element={<KeyboardShortcutsPanel />} />
                        </Route>
                        <Route path="/stats" element={<StatsView />} />
                        <Route path="/search" element={<SearchView />} />
                        <Route path="/review" element={<WeeklyReviewView />} />
                      </Routes>
                    </Suspense>
                </main>
            </div>
            <Suspense fallback={null}>
              <LazyDecisionButton />
              {showOnboarding && (
                <OnboardingWizard onComplete={() => setShowOnboarding(false)} />
              )}
            </Suspense>
            <ExecutionAssistant />
            <GlobalFocusHost />
            <WeeklyReviewReminder />
        </div>
    );
};

// This is the top-level component that provides the theme state
const App = () => {
  const [isDarkMode, setIsDarkMode] = useState(
    () => localStorage.getItem('theme') !== 'light'
  );

  useEffect(() => {
    if (isDarkMode) {
      document.body.classList.add('dark-mode');
      document.body.classList.remove('light-mode');
      localStorage.setItem('theme', 'dark');
    } else {
      document.body.classList.remove('dark-mode');
      document.body.classList.add('light-mode');
      localStorage.setItem('theme', 'light');
    }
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
                <AppContent />
              </ToastProvider>
            </ThemeProvider>
          </ExecutionProvider>
        </PomodoroProvider>
      </AppStateProvider>
    </AuthProvider>
  );
};

export default App;
