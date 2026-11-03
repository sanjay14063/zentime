import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  signInWithPopup,
  signInWithRedirect,
  signOut,
  onAuthStateChanged,
  getAdditionalUserInfo,
} from 'firebase/auth';
import { auth, authPersistenceReady, googleProvider } from '../firebase/config';
import {
  clearGoogleCalendarAccessToken,
  completePendingGoogleCalendarRedirect,
} from '../services/googleCalendar';
import { clearMicrosoftCalendarAssociation } from '../services/microsoftCalendar';
import { clearRemindLater } from '../services/scheduleConflicts';
import {
  clearLegacyUnscopedUserStorage,
  notifyAuthUidChanged,
} from '../services/authSession';
import MsalRedirectHost from '../auth/MsalRedirectHost';
import { shouldUseRedirectOAuth } from '../auth/oauthEnvironment';
import { processFirebaseGoogleRedirectOnce } from '../auth/firebaseGoogleRedirect';
import { identifyAuthenticatedUser, resetAnalyticsUser, trackSignUp } from '../services/analytics';

const AuthContext = createContext();

function captureAuthCredential(credential) {
  const user = credential?.user;
  if (!user) return;
  identifyAuthenticatedUser(user.uid);
  try {
    if (getAdditionalUserInfo(credential)?.isNewUser) {
      trackSignUp({ method: 'google' });
    }
  } catch (error) {
    if (import.meta.env.DEV) {
      console.warn('[analytics] sign_up detection skipped', error);
    }
  }
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const prevUidRef = React.useRef(undefined);

  useEffect(() => {
    let unsubscribe = () => {};
    let cancelled = false;

    const start = async () => {
      await authPersistenceReady;
      try {
        await processFirebaseGoogleRedirectOnce(async (result) => {
          captureAuthCredential(result);
          return completePendingGoogleCalendarRedirect(result);
        });
      } catch (error) {
        console.error('Google redirect completion failed:', error);
      }
      if (cancelled) return;

      unsubscribe = onAuthStateChanged(auth, (nextUser) => {
        const nextUid = nextUser?.uid ?? null;
        const prevUid = prevUidRef.current;
        if (prevUid !== undefined && prevUid !== nextUid) {
          if (prevUid) {
            clearGoogleCalendarAccessToken(prevUid);
            clearMicrosoftCalendarAssociation(prevUid);
            clearRemindLater(prevUid);
          }
          clearLegacyUnscopedUserStorage();
          notifyAuthUidChanged(prevUid, nextUid);
        }
        prevUidRef.current = nextUid;
        if (nextUser) {
          identifyAuthenticatedUser(nextUser.uid);
        } else if (prevUid) {
          resetAnalyticsUser();
        }
        setUser(nextUser);
        setLoading(false);
      });
    };

    start().catch((error) => {
      console.error('Auth startup failed:', error);
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = async () => {
    try {
      await authPersistenceReady;
      if (shouldUseRedirectOAuth()) {
        await signInWithRedirect(auth, googleProvider);
        return { redirected: true };
      }
      const result = await signInWithPopup(auth, googleProvider);
      captureAuthCredential(result);
      return result.user;
    } catch (error) {
      console.error('Error signing in with Google:', error);
      throw error;
    }
  };

  const logout = async () => {
    const uid = auth.currentUser?.uid;
    try {
      if (uid) {
        clearGoogleCalendarAccessToken(uid);
        await clearMicrosoftCalendarAssociation(uid);
        clearRemindLater(uid);
      }
      await signOut(auth);
      resetAnalyticsUser();
    } catch (error) {
      console.error('Error signing out:', error);
      throw error;
    }
  };

  const value = {
    user,
    loading,
    signInWithGoogle,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      <MsalRedirectHost />
      {!loading && (
        <React.Fragment key={user?.uid ?? 'signed-out'}>
          {children}
        </React.Fragment>
      )}
    </AuthContext.Provider>
  );
};
