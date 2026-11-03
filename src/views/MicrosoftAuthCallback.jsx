import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase/config';
import { completeMicrosoftRedirect } from '../services/microsoftCalendar';

const MicrosoftAuthCallback = () => {
  const navigate = useNavigate();
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    completeMicrosoftRedirect()
      .then(() => {
        if (cancelled) return;
        navigate(auth.currentUser ? '/connections' : '/', { replace: true });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Microsoft Calendar callback failed:', err);
        setError(err?.message || 'Could not finish connecting Outlook Calendar.');
      });

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  if (error) {
    return (
      <div className="loading-screen">
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => navigate('/', { replace: true })}>
          Continue
        </button>
      </div>
    );
  }

  return (
    <div className="loading-screen">
      <div className="loading-spinner" />
      <p>Connecting Outlook Calendar…</p>
    </div>
  );
};

export default MicrosoftAuthCallback;
