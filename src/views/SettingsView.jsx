import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useTheme } from '../ThemeContext';
import { auth } from '../firebase/config';
import { updateProfile } from 'firebase/auth';
import {
  HiMoon,
  HiSun,
  HiMail,
  HiCheckCircle,
  HiXCircle,
} from 'react-icons/hi';
import ExecutionIntensitySelector from '../components/ExecutionIntensitySelector';
import GlideSelect from '../components/GlideSelect';
import { PwaInstallControls } from '../components/PwaInstallControls';
import { NumericDraftInput } from '../components/NumericDraftInput';
import {
  loadLocalePreferences,
  saveLocalePreferences,
  defaultLocalePreferences,
  loadUiPreferences,
  saveUiPreferences,
} from '../services/userPreferences';
import {
  loadSchedulingPreferences,
  saveSchedulingPreferences,
} from '../services/schedulingPreferences';
import { playSound, SOUND_EVENTS } from '../services/soundEngine';
import { parseIntegerDraft } from '../services/numericDraft';
import './SettingsView.css';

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
  const [uiPrefs, setUiPrefs] = useState(() => loadUiPreferences());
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
    const focus = parseIntegerDraft(pomodoroSettings.focusDuration, { min: 5, max: 90 });
    const shortBreak = parseIntegerDraft(pomodoroSettings.shortBreakDuration, { min: 1, max: 30 });
    const longBreak = parseIntegerDraft(pomodoroSettings.longBreakDuration, { min: 5, max: 60 });
    const interval = parseIntegerDraft(pomodoroSettings.longBreakInterval, { min: 2, max: 8 });
    if (!focus.ok || !shortBreak.ok || !longBreak.ok || !interval.ok) {
      showMessage('error', 'Enter valid Pomodoro durations before saving.');
      return;
    }
    setPomodoroSettingsState({
      focusDuration: focus.value * 60,
      shortBreakDuration: shortBreak.value * 60,
      longBreakDuration: longBreak.value * 60,
      longBreakInterval: interval.value,
      autoStartBreaks: Boolean(pomodoroSettings.autoStartBreaks),
      autoStartPomodoros: Boolean(pomodoroSettings.autoStartPomodoros),
      soundEnabled: Boolean(pomodoroSettings.soundEnabled),
      soundVolume: Number(pomodoroSettings.soundVolume ?? 0.4),
      soundTheme: pomodoroSettings.soundTheme || 'moderate',
    });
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

  return (
    <div className="settings-panel-content">
      {message.text && (
        <div className={`alert ${message.type === 'success' ? 'alert--success' : 'alert--error'}`} role="status">
          {message.type === 'success' ? (
            <HiCheckCircle className="icon icon-md" />
          ) : (
            <HiXCircle className="icon icon-md" />
          )}
          {message.text}
        </div>
      )}

      {activeTab === 'profile' && (
            <div>
              <h2 className="settings-heading">Profile</h2>
              <form onSubmit={handleUpdateProfile}>
                <div className="settings-field">
                  <label className="settings-label" htmlFor="settings-display-name">
                    Display name
                    <input
                      id="settings-display-name"
                      type="text"
                      className="input"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </label>
                </div>
                <div className="settings-field">
                  <span className="settings-label">Email</span>
                  <div className="settings-readonly">
                    <HiMail className="icon icon-md" />
                    {email}
                  </div>
                  <p className="settings-hint">Email is managed by your Google account.</p>
                </div>
                <button type="submit" disabled={loading} className="btn btn-primary">
                  {loading ? 'Saving…' : 'Save changes'}
                </button>
              </form>

              <PwaInstallControls />

              <div className="settings-divider">
                <h3 className="settings-heading settings-heading--tight">Sign out</h3>
                <p className="settings-copy">
                  Ends your session on this device.
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={logoutBusy}
                  className="btn btn-secondary"
                >
                  {logoutBusy ? 'Signing out…' : 'Log out'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div>
              <h2 className="settings-heading">Security</h2>
              <p className="settings-copy">
                You sign in to ZenTime with Google. ZenTime does not create or store a ZenTime
                password, and it cannot change your Google password.
              </p>
              <p className="settings-copy">
                Password changes, account recovery, and two-step verification are managed in your
                Google Account.
              </p>
              <a
                href="https://myaccount.google.com/security"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
              >
                Manage Google Account
              </a>
            </div>
          )}

          {activeTab === 'pomodoro' && (
            <div>
              <h2 className="settings-heading">Pomodoro</h2>

              <div className="settings-stack">
                <div className="settings-grid-2">
                  <label className="settings-label">
                    Focus session (minutes)
                    <NumericDraftInput
                      min={5}
                      max={90}
                      className="input"
                      restoreOnEmpty={false}
                      value={pomodoroSettings.focusDuration}
                      onDraftChange={(next) => handlePomodoroSettingChange('focusDuration', next)}
                      onCommit={(value) => handlePomodoroSettingChange('focusDuration', value ?? '')}
                    />
                  </label>
                  <label className="settings-label">
                    Short break (minutes)
                    <NumericDraftInput
                      min={1}
                      max={30}
                      className="input"
                      restoreOnEmpty={false}
                      value={pomodoroSettings.shortBreakDuration}
                      onDraftChange={(next) => handlePomodoroSettingChange('shortBreakDuration', next)}
                      onCommit={(value) => handlePomodoroSettingChange('shortBreakDuration', value ?? '')}
                    />
                  </label>
                  <label className="settings-label">
                    Long break (minutes)
                    <NumericDraftInput
                      min={5}
                      max={60}
                      className="input"
                      restoreOnEmpty={false}
                      value={pomodoroSettings.longBreakDuration}
                      onDraftChange={(next) => handlePomodoroSettingChange('longBreakDuration', next)}
                      onCommit={(value) => handlePomodoroSettingChange('longBreakDuration', value ?? '')}
                    />
                  </label>
                  <label className="settings-label">
                    Long break interval
                    <NumericDraftInput
                      min={2}
                      max={8}
                      className="input"
                      restoreOnEmpty={false}
                      value={pomodoroSettings.longBreakInterval}
                      onDraftChange={(next) => handlePomodoroSettingChange('longBreakInterval', next)}
                      onCommit={(value) => handlePomodoroSettingChange('longBreakInterval', value ?? '')}
                    />
                  </label>
                </div>

                <div className="settings-pref-list">
                  <label className="settings-check">
                    <input
                      type="checkbox"
                      checked={pomodoroSettings.autoStartPomodoros}
                      onChange={(e) => handlePomodoroSettingChange('autoStartPomodoros', e.target.checked)}
                    />
                    Auto-start focus sessions
                  </label>
                  <label className="settings-check">
                    <input
                      type="checkbox"
                      checked={pomodoroSettings.autoStartBreaks}
                      onChange={(e) => handlePomodoroSettingChange('autoStartBreaks', e.target.checked)}
                    />
                    Auto-start breaks
                  </label>
                  <label className="settings-check">
                    <input
                      type="checkbox"
                      checked={pomodoroSettings.soundEnabled}
                      onChange={(e) => handlePomodoroSettingChange('soundEnabled', e.target.checked)}
                    />
                    Timer sounds
                  </label>
                  <p className="settings-hint">
                    Allow notifications when prompted on Start so the chime still reaches you if you leave the app.
                  </p>
                  <label className="settings-label">
                    Notification volume
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={pomodoroSettings.soundVolume}
                      onChange={(e) => handlePomodoroSettingChange('soundVolume', Number(e.target.value))}
                    />
                    <span className="settings-hint">{Math.round((pomodoroSettings.soundVolume ?? 0.4) * 100)}%</span>
                  </label>
                  <label className="settings-label">
                    Sound intensity
                    <GlideSelect
                      fullWidth
                      ariaLabel="Sound intensity"
                      value={pomodoroSettings.soundTheme}
                      options={[
                        { value: 'mild', label: 'Mild' },
                        { value: 'moderate', label: 'Moderate' },
                        { value: 'loud', label: 'Loud' },
                      ]}
                      onChange={(next) => handlePomodoroSettingChange('soundTheme', next)}
                      rememberPosition
                    />
                  </label>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={previewSound}>
                    Preview sound
                  </button>
                </div>

                <div className="settings-actions">
                  <button type="button" onClick={savePomodoroSettings} className="btn btn-primary">
                    Save Pomodoro settings
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'datetime' && (
            <div>
              <h2 className="settings-heading">Date & time</h2>
              <div className="settings-stack">
                <label className="settings-label">
                  Timezone
                  <input
                    className="input"
                    value={localePrefs.timezone}
                    onChange={(e) => setLocalePrefs((p) => ({ ...p, timezone: e.target.value }))}
                    placeholder={defaultLocalePreferences.timezone}
                  />
                </label>
                <label className="settings-label">
                  Time format
                  <GlideSelect
                    fullWidth
                    ariaLabel="Time format"
                    value={localePrefs.timeFormat}
                    options={[
                      { value: '12h', label: '12-hour' },
                      { value: '24h', label: '24-hour' },
                    ]}
                    onChange={(next) => setLocalePrefs((p) => ({ ...p, timeFormat: next }))}
                    rememberPosition
                  />
                </label>
                <label className="settings-label">
                  Date format
                  <GlideSelect
                    fullWidth
                    ariaLabel="Date format"
                    value={localePrefs.dateFormat}
                    options={[
                      { value: 'MMM d, yyyy', label: 'Jan 5, 2026' },
                      { value: 'dd/MM/yyyy', label: '05/01/2026' },
                      { value: 'yyyy-MM-dd', label: '2026-01-05' },
                    ]}
                    onChange={(next) => setLocalePrefs((p) => ({ ...p, dateFormat: next }))}
                    rememberPosition
                  />
                </label>
                <label className="settings-label">
                  Locale
                  <input
                    className="input"
                    value={localePrefs.locale}
                    onChange={(e) => setLocalePrefs((p) => ({ ...p, locale: e.target.value }))}
                    placeholder="en-US"
                  />
                </label>
                <div className="settings-actions">
                  <button type="button" className="btn btn-primary" onClick={saveLocaleSettings}>
                    Save preferences
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'scheduling' && (
            <div className="settings-stack">
                <section className="settings-stack">
                  <div>
                    <h2 className="settings-heading settings-heading--tight">
                      Execution intensity
                    </h2>
                    <p className="settings-copy">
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

                <section className="settings-divider settings-stack">
                  <div>
                    <h2 className="settings-heading settings-heading--tight">
                      Execution window
                    </h2>
                    <p className="settings-copy">
                      Derived from your Sleep commitment. Morning and wind-down buffers protect time before and after your usable execution hours.
                    </p>
                  </div>
              <label className="settings-label">
                Morning activation buffer
                  <GlideSelect
                    fullWidth
                    ariaLabel="Morning activation buffer"
                    value={schedulingPrefs.morningBufferMinutes}
                    options={[
                      { value: 0, label: 'None' },
                      { value: 15, label: '15 minutes' },
                      { value: 30, label: '30 minutes' },
                      { value: 45, label: '45 minutes (default)' },
                      { value: 60, label: '60 minutes' },
                    ]}
                    onChange={(next) => setSchedulingPrefs((p) => ({
                      ...p,
                      morningBufferMinutes: Number(next),
                    }))}
                    rememberPosition
                  />
                </label>
                <p className="settings-copy">
                  Protected time after wake for breakfast, hygiene, and planning. Focus work begins when this buffer ends.
                </p>
                <label className="settings-label">
                  Wind-down buffer (minutes before sleep)
                  <NumericDraftInput
                    className="input"
                    min={0}
                    max={180}
                    restoreOnEmpty
                    value={schedulingPrefs.windDownMinutes}
                    onCommit={(value) => setSchedulingPrefs((p) => ({
                      ...p,
                      windDownMinutes: value ?? p.windDownMinutes,
                    }))}
                  />
                </label>
                <label className="settings-check">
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
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={schedulingPrefs.showFullDay}
                    onChange={(e) => setSchedulingPrefs((p) => ({
                      ...p,
                      showFullDay: e.target.checked,
                    }))}
                  />
                  Show full day on timetable
                </label>
                <div className="settings-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={saveSchedulingSettings}
                    disabled={!schedulingDirty}
                  >
                    {schedulingDirty ? 'Save scheduling preferences' : 'Scheduling preferences saved'}
                  </button>
                </div>
                </section>
            </div>
          )}

          {activeTab === 'appearance' && (
            <div>
              <h2 className="settings-heading">Appearance</h2>
              <div className="settings-row">
                  <div className="settings-row__copy">
                    <h3>Theme</h3>
                    <p>
                      {isDarkMode ? 'Dark mode' : 'Light mode'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleDarkMode}
                    className="btn btn-secondary"
                  >
                    {isDarkMode ? (
                      <>
                        <HiSun className="icon icon-sm" />
                        Light
                      </>
                    ) : (
                      <>
                        <HiMoon className="icon icon-sm" />
                        Dark
                      </>
                    )}
                  </button>
              </div>
              <div className="settings-divider settings-row">
                  <div className="settings-row__copy">
                    <h3>Checklist completion sound</h3>
                    <p>
                      Play a short confirmation when you check a checklist item.
                    </p>
                  </div>
                  <label className="settings-check">
                    <input
                      type="checkbox"
                      aria-label="Play checklist completion sounds"
                      checked={uiPrefs.checklistSounds !== false}
                      onChange={(e) => {
                        const next = { ...uiPrefs, checklistSounds: e.target.checked };
                        setUiPrefs(next);
                        saveUiPreferences(next);
                      }}
                    />
                    Enabled
                  </label>
              </div>
            </div>
          )}
    </div>
  );
};

export default SettingsView;
