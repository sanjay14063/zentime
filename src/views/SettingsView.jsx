import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useTheme } from '../ThemeContext';
import { auth } from '../firebase/config';
import { updateProfile, updatePassword, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import {
  HiUser,
  HiLockClosed,
  HiMoon,
  HiSun,
  HiMail,
  HiCheckCircle,
  HiXCircle,
  HiClock,
} from 'react-icons/hi';
import MfaPhoneSection from '../components/MfaPhoneSection';
import {
  loadLocalePreferences,
  saveLocalePreferences,
  defaultLocalePreferences,
} from '../services/userPreferences';
import {
  loadSchedulingPreferences,
  saveSchedulingPreferences,
  schedulingPreferencesToEngineSettings,
} from '../services/schedulingPreferences';
import ExecutionIntensitySelector from '../components/ExecutionIntensitySelector';
import { playSound, SOUND_EVENTS } from '../services/soundEngine';

const SettingsView = () => {
  const { user, logout } = useAuth();
  const { isDarkMode, toggleDarkMode } = useTheme();
  const [searchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'profile';
  const [loading, setLoading] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const { settings: pomodoroSettingsState, setSettings: setPomodoroSettingsState } = usePomodoro();
  const [pomodoroSettings, setPomodoroSettings] = useState({
    focusDuration: Math.round(pomodoroSettingsState.focusDuration / 60),
    shortBreakDuration: Math.round(pomodoroSettingsState.shortBreakDuration / 60),
    longBreakDuration: Math.round(pomodoroSettingsState.longBreakDuration / 60),
    longBreakInterval: pomodoroSettingsState.longBreakInterval,
    autoStartBreaks: pomodoroSettingsState.autoStartBreaks,
    autoStartPomodoros: pomodoroSettingsState.autoStartPomodoros,
    soundEnabled: pomodoroSettingsState.soundEnabled,
    soundVolume: pomodoroSettingsState.soundVolume ?? 0.4,
    soundTheme: pomodoroSettingsState.soundTheme || 'moderate',
  });

  const [localePrefs, setLocalePrefs] = useState(() => loadLocalePreferences());
  const [schedulingPrefs, setSchedulingPrefs] = useState(() => loadSchedulingPreferences());
  const [savedSchedulingPrefs, setSavedSchedulingPrefs] = useState(() => loadSchedulingPreferences());

  const schedulingDirty = useMemo(
    () => JSON.stringify(schedulingPrefs) !== JSON.stringify(savedSchedulingPrefs),
    [schedulingPrefs, savedSchedulingPrefs],
  );

  useEffect(() => {
    if (activeTab !== 'scheduling') return;
    const persisted = loadSchedulingPreferences();
    setSchedulingPrefs(persisted);
    setSavedSchedulingPrefs(persisted);
  }, [activeTab]);

  useEffect(() => {
    setPomodoroSettings({
      focusDuration: Math.round(pomodoroSettingsState.focusDuration / 60),
      shortBreakDuration: Math.round(pomodoroSettingsState.shortBreakDuration / 60),
      longBreakDuration: Math.round(pomodoroSettingsState.longBreakDuration / 60),
      longBreakInterval: pomodoroSettingsState.longBreakInterval,
      autoStartBreaks: pomodoroSettingsState.autoStartBreaks,
      autoStartPomodoros: pomodoroSettingsState.autoStartPomodoros,
      soundEnabled: pomodoroSettingsState.soundEnabled,
      soundVolume: pomodoroSettingsState.soundVolume ?? 0.4,
      soundTheme: pomodoroSettingsState.soundTheme || 'moderate',
    });
  }, [pomodoroSettingsState]);

  // Profile state
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [email, setEmail] = useState(user?.email || '');

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName || '');
      setEmail(user.email || '');
    }
  }, [user]);

  const showMessage = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    if (!user) return;

    setLoading(true);
    try {
      await updateProfile(auth.currentUser, {
        displayName: displayName,
      });
      showMessage('success', 'Profile updated successfully!');
    } catch (error) {
      console.error('Error updating profile:', error);
      showMessage('error', error.message || 'Failed to update profile');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    if (!user || !user.email) return;

    if (newPassword !== confirmPassword) {
      showMessage('error', 'New passwords do not match');
      return;
    }

    if (newPassword.length < 6) {
      showMessage('error', 'Password must be at least 6 characters');
      return;
    }

    setLoading(true);
    try {
      // Re-authenticate user
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credential);
      
      // Update password
      await updatePassword(auth.currentUser, newPassword);
      
      showMessage('success', 'Password updated successfully!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      console.error('Error updating password:', error);
      showMessage('error', error.message || 'Failed to update password');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLogoutBusy(true);
    try {
      await logout();
      showMessage('success', 'Signed out.');
    } catch (error) {
      console.error('Logout error:', error);
      showMessage('error', error?.message || 'Could not sign out.');
    } finally {
      setLogoutBusy(false);
    }
  };

  const handlePomodoroSettingChange = (key, value) => {
    setPomodoroSettings((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const savePomodoroSettings = () => {
    setPomodoroSettingsState({
      focusDuration: Number(pomodoroSettings.focusDuration || 25) * 60,
      shortBreakDuration: Number(pomodoroSettings.shortBreakDuration || 5) * 60,
      longBreakDuration: Number(pomodoroSettings.longBreakDuration || 15) * 60,
      longBreakInterval: Number(pomodoroSettings.longBreakInterval || 4),
      autoStartBreaks: Boolean(pomodoroSettings.autoStartBreaks),
      autoStartPomodoros: Boolean(pomodoroSettings.autoStartPomodoros),
      soundEnabled: Boolean(pomodoroSettings.soundEnabled),
      soundVolume: Number(pomodoroSettings.soundVolume ?? 0.4),
      soundTheme: pomodoroSettings.soundTheme || 'moderate',
    }, { syncTimeRemaining: true });
    showMessage('success', 'Pomodoro settings saved');
  };

  const saveLocaleSettings = () => {
    saveLocalePreferences(localePrefs);
    showMessage('success', 'Date & time preferences saved');
  };

  const saveSchedulingSettings = () => {
    saveSchedulingPreferences(schedulingPrefs);
    setSavedSchedulingPrefs({ ...schedulingPrefs });
    showMessage('success', 'Scheduling preferences saved');
  };

  const previewSound = () => {
    playSound(SOUND_EVENTS.SESSION_COMPLETE, {
      enabled: pomodoroSettings.soundEnabled,
      volume: pomodoroSettings.soundVolume,
      theme: pomodoroSettings.soundTheme,
    });
  };

  const isPasswordUser = Boolean(user?.providerData?.some((p) => p.providerId === 'password'));

  return (
    <div className="settings-panel-content">
      {message.text && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          style={{
            padding: 'var(--spacing-3) var(--spacing-4)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: message.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            border: `1px solid ${message.type === 'success' ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
            color: message.type === 'success' ? '#10b981' : '#ef4444',
            fontSize: '14px',
            marginBottom: 'var(--spacing-4)',
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-2)',
          }}
        >
          {message.type === 'success' ? (
            <HiCheckCircle style={{ fontSize: '18px' }} />
          ) : (
            <HiXCircle style={{ fontSize: '18px' }} />
          )}
          {message.text}
        </motion.div>
      )}

      {activeTab === 'profile' && (
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3 }}
            >
              <h2 style={{
                fontSize: '20px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: '0 0 var(--spacing-6) 0',
              }}>
                Profile Information
              </h2>
              <form onSubmit={handleUpdateProfile}>
                <div style={{ marginBottom: 'var(--spacing-4)' }}>
                  <label style={{
                    display: 'block',
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-color-dark)',
                    marginBottom: 'var(--spacing-2)',
                  }}>
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    style={{
                      width: '100%',
                      padding: 'var(--spacing-3)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--input-border)',
                      backgroundColor: 'var(--input-bg)',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      transition: 'all var(--transition-fast)',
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
                </div>
                <div style={{ marginBottom: 'var(--spacing-6)' }}>
                  <label style={{
                    display: 'block',
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-color-dark)',
                    marginBottom: 'var(--spacing-2)',
                  }}>
                    Email
                  </label>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-2)',
                    padding: 'var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--input-border)',
                    backgroundColor: 'var(--tertiary-bg)',
                    color: 'var(--text-color-light)',
                    fontSize: '14px',
                  }}>
                    <HiMail style={{ fontSize: '18px' }} />
                    {email}
                  </div>
                  <p style={{
                    fontSize: '12px',
                    color: 'var(--text-color-light)',
                    marginTop: 'var(--spacing-1)',
                  }}>
                    Email cannot be changed
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: 'var(--spacing-2) var(--spacing-4)',
                    borderRadius: 'var(--radius-md)',
                    border: 'none',
                    backgroundColor: 'var(--primary-color)',
                    color: 'white',
                    fontSize: '14px',
                    fontWeight: 500,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    opacity: loading ? 0.6 : 1,
                    transition: 'all var(--transition-fast)',
                  }}
                  onMouseEnter={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = 'var(--primary-hover)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = 'var(--primary-color)';
                    }
                  }}
                >
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </form>

              <div
                style={{
                  marginTop: 'var(--spacing-8)',
                  paddingTop: 'var(--spacing-6)',
                  borderTop: '1px solid var(--border-color)',
                }}
              >
                <h3
                  style={{
                    fontSize: '16px',
                    fontWeight: 600,
                    color: 'var(--text-color-dark)',
                    margin: '0 0 var(--spacing-2) 0',
                  }}
                >
                  Sign out
                </h3>
                <p
                  style={{
                    fontSize: '14px',
                    color: 'var(--text-color-light)',
                    margin: '0 0 var(--spacing-4) 0',
                  }}
                >
                  Ends your session on this device (Google or email & password).
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={logoutBusy}
                  style={{
                    padding: 'var(--spacing-2) var(--spacing-4)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'transparent',
                    color: 'var(--text-color-dark)',
                    fontSize: '14px',
                    fontWeight: 500,
                    cursor: logoutBusy ? 'not-allowed' : 'pointer',
                    opacity: logoutBusy ? 0.7 : 1,
                  }}
                >
                  {logoutBusy ? 'Signing out…' : 'Log out'}
                </button>
              </div>
            </motion.div>
          )}

          {/* Security Tab */}
          {activeTab === 'security' && (
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3 }}
            >
              <h2 style={{
                fontSize: '20px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: '0 0 var(--spacing-6) 0',
              }}>
                Security
              </h2>
              <h3 style={{
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: '0 0 var(--spacing-4) 0',
              }}>
                Change password
              </h3>
              {!isPasswordUser ? (
                <p style={{ fontSize: '14px', color: 'var(--text-color-light)', margin: '0 0 var(--spacing-6) 0' }}>
                  Password management applies to email & password sign-in. Google-only accounts use
                  Google security settings.
                </p>
              ) : null}
              {isPasswordUser ? (
              <form onSubmit={handleUpdatePassword}>
                <div style={{ marginBottom: 'var(--spacing-4)' }}>
                  <label style={{
                    display: 'block',
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-color-dark)',
                    marginBottom: 'var(--spacing-2)',
                  }}>
                    Current Password
                  </label>
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    style={{
                      width: '100%',
                      padding: 'var(--spacing-3)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--input-border)',
                      backgroundColor: 'var(--input-bg)',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      transition: 'all var(--transition-fast)',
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
                </div>
                <div style={{ marginBottom: 'var(--spacing-4)' }}>
                  <label style={{
                    display: 'block',
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-color-dark)',
                    marginBottom: 'var(--spacing-2)',
                  }}>
                    New Password
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{
                      width: '100%',
                      padding: 'var(--spacing-3)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--input-border)',
                      backgroundColor: 'var(--input-bg)',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      transition: 'all var(--transition-fast)',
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
                </div>
                <div style={{ marginBottom: 'var(--spacing-6)' }}>
                  <label style={{
                    display: 'block',
                    fontSize: '14px',
                    fontWeight: 500,
                    color: 'var(--text-color-dark)',
                    marginBottom: 'var(--spacing-2)',
                  }}>
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{
                      width: '100%',
                      padding: 'var(--spacing-3)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--input-border)',
                      backgroundColor: 'var(--input-bg)',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      transition: 'all var(--transition-fast)',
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
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: 'var(--spacing-2) var(--spacing-4)',
                    borderRadius: 'var(--radius-md)',
                    border: 'none',
                    backgroundColor: 'var(--primary-color)',
                    color: 'white',
                    fontSize: '14px',
                    fontWeight: 500,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    opacity: loading ? 0.6 : 1,
                    transition: 'all var(--transition-fast)',
                  }}
                  onMouseEnter={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = 'var(--primary-hover)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = 'var(--primary-color)';
                    }
                  }}
                >
                  {loading ? 'Updating...' : 'Update Password'}
                </button>
              </form>
              ) : null}

              <div
                style={{
                  marginTop: isPasswordUser ? 'var(--spacing-8)' : 0,
                  paddingTop: isPasswordUser ? 'var(--spacing-6)' : 0,
                  borderTop: isPasswordUser ? '1px solid var(--border-color)' : 'none',
                }}
              >
                <h3
                  style={{
                    fontSize: '16px',
                    fontWeight: 600,
                    color: 'var(--text-color-dark)',
                    margin: '0 0 var(--spacing-2) 0',
                  }}
                >
                  Two-step verification (SMS)
                </h3>
                <p
                  style={{
                    fontSize: '14px',
                    color: 'var(--text-color-light)',
                    margin: '0 0 var(--spacing-4) 0',
                  }}
                >
                  Protect your email & password sign-in with a phone code. Not used for Google-only
                  sign-in.
                </p>
                <MfaPhoneSection
                  user={user}
                  isPasswordUser={isPasswordUser}
                  showMessage={showMessage}
                />
              </div>
            </motion.div>
          )}

          {activeTab === 'pomodoro' && (
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3 }}
            >
              <h2 style={{
                fontSize: '20px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: '0 0 var(--spacing-6) 0',
              }}>
                Pomodoro Preferences
              </h2>

              <div style={{ display: 'grid', gap: 'var(--spacing-6)' }}>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 'var(--spacing-4)',
                }}>
                  <label style={{ display: 'block', color: 'var(--text-color-dark)' }}>
                    <span style={{ display: 'block', marginBottom: '0.5rem', fontSize: '14px', fontWeight: 500 }}>Focus session (minutes)</span>
                    <input
                      type="number"
                      min="5"
                      max="90"
                      value={pomodoroSettings.focusDuration}
                      onChange={(e) => handlePomodoroSettingChange('focusDuration', Number(e.target.value))}
                      style={{
                        width: '100%',
                        padding: 'var(--spacing-3)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--input-border)',
                        backgroundColor: 'var(--input-bg)',
                        color: 'var(--text-color)',
                        fontSize: '14px',
                      }}
                    />
                  </label>

                  <label style={{ display: 'block', color: 'var(--text-color-dark)' }}>
                    <span style={{ display: 'block', marginBottom: '0.5rem', fontSize: '14px', fontWeight: 500 }}>Short break (minutes)</span>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={pomodoroSettings.shortBreakDuration}
                      onChange={(e) => handlePomodoroSettingChange('shortBreakDuration', Number(e.target.value))}
                      style={{
                        width: '100%',
                        padding: 'var(--spacing-3)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--input-border)',
                        backgroundColor: 'var(--input-bg)',
                        color: 'var(--text-color)',
                        fontSize: '14px',
                      }}
                    />
                  </label>

                  <label style={{ display: 'block', color: 'var(--text-color-dark)' }}>
                    <span style={{ display: 'block', marginBottom: '0.5rem', fontSize: '14px', fontWeight: 500 }}>Long break (minutes)</span>
                    <input
                      type="number"
                      min="5"
                      max="60"
                      value={pomodoroSettings.longBreakDuration}
                      onChange={(e) => handlePomodoroSettingChange('longBreakDuration', Number(e.target.value))}
                      style={{
                        width: '100%',
                        padding: 'var(--spacing-3)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--input-border)',
                        backgroundColor: 'var(--input-bg)',
                        color: 'var(--text-color)',
                        fontSize: '14px',
                      }}
                    />
                  </label>

                  <label style={{ display: 'block', color: 'var(--text-color-dark)' }}>
                    <span style={{ display: 'block', marginBottom: '0.5rem', fontSize: '14px', fontWeight: 500 }}>Long break interval</span>
                    <input
                      type="number"
                      min="2"
                      max="8"
                      value={pomodoroSettings.longBreakInterval}
                      onChange={(e) => handlePomodoroSettingChange('longBreakInterval', Number(e.target.value))}
                      style={{
                        width: '100%',
                        padding: 'var(--spacing-3)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--input-border)',
                        backgroundColor: 'var(--input-bg)',
                        color: 'var(--text-color)',
                        fontSize: '14px',
                      }}
                    />
                  </label>
                </div>

                <div style={{
                  display: 'grid',
                  gap: 'var(--spacing-4)',
                  padding: 'var(--spacing-4)',
                  borderRadius: 'var(--radius-lg)',
                  backgroundColor: 'var(--bg-color)',
                  border: '1px solid var(--border-color)',
                }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', color: 'var(--text-color-dark)' }}>
                    <input
                      type="checkbox"
                      checked={pomodoroSettings.autoStartPomodoros}
                      onChange={(e) => handlePomodoroSettingChange('autoStartPomodoros', e.target.checked)}
                    />
                    Auto-start focus sessions
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', color: 'var(--text-color-dark)' }}>
                    <input
                      type="checkbox"
                      checked={pomodoroSettings.autoStartBreaks}
                      onChange={(e) => handlePomodoroSettingChange('autoStartBreaks', e.target.checked)}
                    />
                    Auto-start breaks
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', color: 'var(--text-color-dark)' }}>
                    <input
                      type="checkbox"
                      checked={pomodoroSettings.soundEnabled}
                      onChange={(e) => handlePomodoroSettingChange('soundEnabled', e.target.checked)}
                    />
                    Enable timer sound notifications
                  </label>
                  <label style={{ display: 'grid', gap: '0.5rem', color: 'var(--text-color-dark)' }}>
                    <span>Notification volume</span>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={pomodoroSettings.soundVolume}
                      onChange={(e) => handlePomodoroSettingChange('soundVolume', Number(e.target.value))}
                      style={{ width: '100%' }}
                    />
                    <div style={{ fontSize: '13px', color: 'var(--text-color-light)' }}>{Math.round((pomodoroSettings.soundVolume ?? 0.4) * 100)}%</div>
                  </label>
                  <label style={{ display: 'grid', gap: '0.5rem', color: 'var(--text-color-dark)' }}>
                    <span>Sound intensity</span>
                    <select
                      value={pomodoroSettings.soundTheme}
                      onChange={(e) => handlePomodoroSettingChange('soundTheme', e.target.value)}
                      style={{
                        padding: 'var(--spacing-2) var(--spacing-3)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--input-border)',
                        backgroundColor: 'var(--input-bg)',
                        color: 'var(--text-color)',
                      }}
                    >
                      <option value="mild">Mild</option>
                      <option value="moderate">Moderate</option>
                      <option value="loud">Loud</option>
                    </select>
                  </label>
                  <button type="button" className="zen-btn zen-btn--ghost zen-btn--sm" onClick={previewSound}>
                    Preview sound
                  </button>
                </div>

                <button
                  type="button"
                  onClick={savePomodoroSettings}
                  style={{
                    width: 'fit-content',
                    padding: 'var(--spacing-3) var(--spacing-5)',
                    borderRadius: 'var(--radius-md)',
                    border: 'none',
                    backgroundColor: 'var(--primary-color)',
                    color: 'white',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Save Pomodoro settings
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'datetime' && (
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
              <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-color-dark)', margin: '0 0 var(--spacing-4) 0' }}>
                Date & time
              </h2>
              <div style={{ display: 'grid', gap: 'var(--spacing-4)', maxWidth: 480 }}>
                <label style={{ display: 'grid', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                  Timezone
                  <input
                    className="zen-input"
                    value={localePrefs.timezone}
                    onChange={(e) => setLocalePrefs((p) => ({ ...p, timezone: e.target.value }))}
                    placeholder={defaultLocalePreferences.timezone}
                  />
                </label>
                <label style={{ display: 'grid', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                  Time format
                  <select
                    className="zen-input"
                    value={localePrefs.timeFormat}
                    onChange={(e) => setLocalePrefs((p) => ({ ...p, timeFormat: e.target.value }))}
                  >
                    <option value="12h">12-hour</option>
                    <option value="24h">24-hour</option>
                  </select>
                </label>
                <label style={{ display: 'grid', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                  Date format
                  <select
                    className="zen-input"
                    value={localePrefs.dateFormat}
                    onChange={(e) => setLocalePrefs((p) => ({ ...p, dateFormat: e.target.value }))}
                  >
                    <option value="MMM d, yyyy">Jan 5, 2026</option>
                    <option value="dd/MM/yyyy">05/01/2026</option>
                    <option value="yyyy-MM-dd">2026-01-05</option>
                  </select>
                </label>
                <label style={{ display: 'grid', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                  Locale
                  <input
                    className="zen-input"
                    value={localePrefs.locale}
                    onChange={(e) => setLocalePrefs((p) => ({ ...p, locale: e.target.value }))}
                    placeholder="en-US"
                  />
                </label>
                <button type="button" className="zen-btn zen-btn--primary" onClick={saveLocaleSettings} style={{ width: 'fit-content' }}>
                  Save preferences
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'scheduling' && (
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
              <div style={{ display: 'grid', gap: 'var(--spacing-6)', maxWidth: 520 }}>
                <section style={{ display: 'grid', gap: 'var(--spacing-3)' }}>
                  <div>
                    <h2 style={{
                      fontSize: '20px',
                      fontWeight: 600,
                      color: 'var(--text-color-dark)',
                      margin: '0 0 var(--spacing-2) 0',
                    }}>
                      Execution intensity
                    </h2>
                    <p style={{
                      fontSize: 13,
                      color: 'var(--text-color-light)',
                      margin: 0,
                      lineHeight: 1.5,
                    }}>
                      Controls how aggressively ZenTime plans your available time.
                    </p>
                  </div>
                  <ExecutionIntensitySelector
                    value={schedulingPrefs.executionIntensity}
                    onChange={(executionIntensity) => {
                      setSchedulingPrefs((prefs) => ({ ...prefs, executionIntensity }));
                    }}
                  />
                </section>

                <section style={{
                  display: 'grid',
                  gap: 'var(--spacing-4)',
                  paddingTop: 'var(--spacing-2)',
                  borderTop: '1px solid var(--border-color)',
                }}>
                  <div>
                    <h2 style={{
                      fontSize: '20px',
                      fontWeight: 600,
                      color: 'var(--text-color-dark)',
                      margin: '0 0 var(--spacing-2) 0',
                    }}>
                      Execution window
                    </h2>
                    <p style={{
                      fontSize: 13,
                      color: 'var(--text-color-light)',
                      margin: 0,
                      lineHeight: 1.5,
                    }}>
                      Derived from your Sleep commitment. Morning and wind-down buffers protect time before and after your usable execution hours.
                    </p>
                  </div>
              <label style={{ display: 'grid', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                Morning Activation Buffer
                  <select
                    className="zen-input"
                    value={schedulingPrefs.morningBufferMinutes}
                    onChange={(e) => setSchedulingPrefs((p) => ({
                      ...p,
                      morningBufferMinutes: Number(e.target.value),
                    }))}
                  >
                    <option value={0}>None</option>
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={45}>45 minutes (default)</option>
                    <option value={60}>60 minutes</option>
                  </select>
                </label>
                <p style={{ fontSize: 13, color: 'var(--text-color-light)', margin: 0, maxWidth: 480 }}>
                  Protected time after wake for breakfast, hygiene, and planning. Focus work begins when this buffer ends.
                </p>
                <label style={{ display: 'grid', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                  Wind-down buffer (minutes before sleep)
                  <input
                    className="zen-input"
                    type="number"
                    min={0}
                    max={180}
                    value={schedulingPrefs.windDownMinutes}
                    onChange={(e) => setSchedulingPrefs((p) => ({
                      ...p,
                      windDownMinutes: Number(e.target.value),
                    }))}
                  />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                  <input
                    type="checkbox"
                    checked={schedulingPrefs.enableWindDown}
                    onChange={(e) => setSchedulingPrefs((p) => ({
                      ...p,
                      enableWindDown: e.target.checked,
                    }))}
                  />
                  Protect wind-down period before sleep
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: 14, color: 'var(--text-color-dark)' }}>
                  <input
                    type="checkbox"
                    checked={schedulingPrefs.showFullDay}
                    onChange={(e) => setSchedulingPrefs((p) => ({
                      ...p,
                      showFullDay: e.target.checked,
                    }))}
                  />
                  Show full day on timetable (24h-style range)
                </label>
                <button
                  type="button"
                  className="zen-btn zen-btn--primary"
                  onClick={saveSchedulingSettings}
                  disabled={!schedulingDirty}
                  style={{
                    width: 'fit-content',
                    opacity: schedulingDirty ? 1 : 0.55,
                  }}
                >
                  {schedulingDirty ? 'Save scheduling preferences' : 'Scheduling preferences saved'}
                </button>
                </section>
              </div>
            </motion.div>
          )}

          {/* Appearance Tab */}
          {activeTab === 'appearance' && (
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3 }}
            >
              <h2 style={{
                fontSize: '20px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: '0 0 var(--spacing-6) 0',
              }}>
                Appearance
              </h2>
              <div style={{
                padding: 'var(--spacing-6)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--bg-color)',
                border: '1px solid var(--border-color)',
              }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}>
                  <div>
                    <h3 style={{
                      fontSize: '16px',
                      fontWeight: 600,
                      color: 'var(--text-color-dark)',
                      margin: '0 0 var(--spacing-1) 0',
                    }}>
                      Theme
                    </h3>
                    <p style={{
                      fontSize: '14px',
                      color: 'var(--text-color-light)',
                      margin: 0,
                    }}>
                      {isDarkMode ? 'Dark mode' : 'Light mode'} is currently active
                    </p>
                  </div>
                  <button
                    onClick={toggleDarkMode}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--spacing-2)',
                      padding: 'var(--spacing-2) var(--spacing-4)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--secondary-bg)',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'all var(--transition-fast)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
                      e.currentTarget.style.borderColor = 'var(--border-hover)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--secondary-bg)';
                      e.currentTarget.style.borderColor = 'var(--border-color)';
                    }}
                  >
                    {isDarkMode ? (
                      <>
                        <HiSun style={{ fontSize: '18px' }} />
                        Switch to Light
                      </>
                    ) : (
                      <>
                        <HiMoon style={{ fontSize: '18px' }} />
                        Switch to Dark
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
    </div>
  );
};

export default SettingsView;
