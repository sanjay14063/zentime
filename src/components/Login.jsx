import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext.jsx';
import AmbientCanvas from './AmbientCanvas';
import './Login.css';

const CAPABILITIES = [
  { title: 'Tasks', detail: 'Capture what matters' },
  { title: 'Timetable', detail: 'Protect focus hours' },
  { title: 'Focus', detail: 'Run calm Pomodoros' },
];

const Login = () => {
  const { signInWithGoogle } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleSignIn = async () => {
    try {
      setLoading(true);
      setError('');
      const outcome = await signInWithGoogle();
      if (outcome?.redirected) return;
    } catch (error) {
      console.error('Sign in error:', error);
      setError('Failed to sign in with Google. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <AmbientCanvas className="ambient-canvas--shell" themeKey="login" intensity={1.08} />
      <div className="login-page__atmosphere" aria-hidden="true">
        <span className="login-page__glow login-page__glow--a" />
        <span className="login-page__glow login-page__glow--b" />
      </div>

      <main className="login-page__stage">
        <p className="login-page__brand">ZenTime</p>
        <h1 className="login-page__headline">Plan the week. Keep the focus.</h1>
        <p className="login-page__lede">
          A calm productivity atelier—schedule around commitments and run deep focus sessions without the noise.
        </p>

        <ul className="login-page__capabilities" aria-label="What ZenTime includes">
          {CAPABILITIES.map((item) => (
            <li key={item.title} className="login-page__capability">
              <span className="login-page__capability-title">{item.title}</span>
              <span className="login-page__capability-detail">{item.detail}</span>
            </li>
          ))}
        </ul>

        {error && (
          <div className="error-message" role="alert">
            {error}
          </div>
        )}

        <button
          type="button"
          className="google-signin-btn"
          onClick={handleGoogleSignIn}
          disabled={loading}
        >
          {loading ? (
            <div className="loading-spinner" aria-hidden="true" />
          ) : (
            <>
              <svg className="google-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              Continue with Google
            </>
          )}
        </button>

        <div className="privacy-note">
          <p>
            By signing in, you agree to our{' '}
            <a href="/terms.html">Terms of Service</a>
            {' '}and{' '}
            <a href="/privacy.html">Privacy Policy</a>
          </p>
          <p>
            New to ZenTime?{' '}
            <a href="https://zentimeproductivity.vercel.app/" target="_blank" rel="noopener">
              See what it can do
            </a>
          </p>
        </div>
      </main>
    </div>
  );
};

export default Login;
