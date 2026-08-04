import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { HiCog, HiLockClosed, HiLogout, HiMoon, HiSearch, HiSun, HiUser } from 'react-icons/hi';
import { AnimatePresence, motion } from 'framer-motion';
import { useAppState } from '../state/appState';
import ConfirmPopover from './ConfirmPopover';
import '../Header.css';

const Header = () => {
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { user, logout } = useAuth();
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const logoutBtnRef = useRef(null);
  const profileMenuRef = useRef(null);
  const { state } = useAppState();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');

  const scheduleName = (taskId) =>
    state.scheduleData?.find((item) => item.taskId === taskId)?.name || null;

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setSearchQuery(params.get('q') || '');
  }, [location.search]);

  useEffect(() => {
    setAvatarError(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, [profileMenuOpen]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
  };

  const resolveCueLabel = (taskId, cueType) => {
    if (state.actionCue?.type === cueType && state.actionCue?.label) {
      return state.actionCue.label;
    }
    return scheduleName(taskId) || null;
  };

  let actionCue = null;
  if (state.currentTaskId) {
    const label = resolveCueLabel(state.currentTaskId, 'current');
    if (label) actionCue = { type: 'current', label };
  } else if (state.nextTaskId) {
    const label = resolveCueLabel(state.nextTaskId, 'next');
    if (label) actionCue = { type: 'next', label };
  } else if (state.actionCue?.type === 'next' && state.actionCue?.label) {
    actionCue = state.actionCue;
  }

  return (
    <motion.header
      initial={{ y: -8, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="app-header"
    >
      <div className="app-header__left">
        {actionCue?.label && (
          <div
            className={`app-header__cue app-header__cue--${actionCue.type}`}
            title={actionCue.label}
          >
            {actionCue.type === 'current' ? 'Now' : 'Next'}: {actionCue.label}
          </div>
        )}
      </div>

      <form onSubmit={handleSearchSubmit} className="app-header__search">
        <HiSearch className="icon icon-sm app-header__search-icon" aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search tasks, projects, timetable…"
          aria-label="Global search"
          className="input input-search"
          style={{ paddingLeft: 36 }}
        />
      </form>

      <div className="app-header__actions">
        <button
          onClick={toggleDarkMode}
          className="btn btn-icon"
          aria-label="Toggle theme"
          type="button"
        >
          {isDarkMode ? (
            <HiSun className="icon icon-md" />
          ) : (
            <HiMoon className="icon icon-md" />
          )}
        </button>

        <div ref={profileMenuRef} className="app-header__profile-wrap">
          <button
            type="button"
            onClick={() => setProfileMenuOpen((open) => !open)}
            aria-label="Open account menu"
            aria-expanded={profileMenuOpen}
            className={`app-header__avatar-btn${profileMenuOpen ? ' app-header__avatar-btn--open' : ''}`}
          >
            {user?.photoURL && !avatarError ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                className="app-header__avatar-img"
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
              />
            ) : (
              <span className="app-header__avatar-fallback">
                {(user?.displayName || user?.email || 'Z').charAt(0).toUpperCase()}
              </span>
            )}
          </button>

          <AnimatePresence>
            {profileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.18, ease: [0.25, 0.1, 0.25, 1] }}
                className="app-header__menu"
              >
                <div className="app-header__menu-profile">
                  {user?.photoURL && !avatarError ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      className="app-header__menu-avatar"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                    />
                  ) : (
                    <span className="app-header__menu-avatar-fallback">
                      {(user?.displayName || user?.email || 'Z').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="app-header__menu-identity">
                    <div className="app-header__menu-name">
                      {user?.displayName || 'ZenTime user'}
                    </div>
                    <div className="app-header__menu-email">
                      {user?.email || 'Signed in'}
                    </div>
                  </div>
                </div>

                <div className="app-header__menu-divider" />

                {[
                  { label: 'Profile', icon: HiUser, path: '/settings?tab=profile' },
                  { label: 'Security', icon: HiLockClosed, path: '/settings?tab=security' },
                  { label: 'Settings', icon: HiCog, path: '/settings' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        navigate(item.path);
                      }}
                      className="app-header__menu-item"
                    >
                      <Icon className="icon icon-sm" />
                      {item.label}
                    </button>
                  );
                })}

                <div className="app-header__menu-divider" />

                <button
                  ref={logoutBtnRef}
                  type="button"
                  onClick={() => setConfirmLogout(true)}
                  disabled={logoutBusy}
                  className="app-header__menu-item app-header__menu-item--danger"
                >
                  <HiLogout className="icon icon-sm" />
                  Log out
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <ConfirmPopover
            open={confirmLogout}
            title="Log out of ZenTime?"
            confirmLabel="Log out"
            onCancel={() => setConfirmLogout(false)}
            onConfirm={async () => {
              setLogoutBusy(true);
              try {
                await logout();
              } finally {
                setLogoutBusy(false);
                setConfirmLogout(false);
                setProfileMenuOpen(false);
              }
            }}
            anchorRef={logoutBtnRef}
            busy={logoutBusy}
          />
        </div>
      </div>
    </motion.header>
  );
};

export default Header;
