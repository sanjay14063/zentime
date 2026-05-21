import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { HiMoon, HiSun, HiUserCircle, HiLogout } from 'react-icons/hi';
import { motion } from 'framer-motion';
import { useAppState } from '../state/appState';
import ConfirmPopover from './ConfirmPopover';

const Header = () => {
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { user, logout } = useAuth();
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const logoutBtnRef = useRef(null);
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
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.3 }}
      style={{
        minHeight: '72px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 var(--spacing-6)',
        backgroundColor: 'var(--secondary-bg)',
        borderBottom: '1px solid var(--border-color)',
        position: 'sticky',
        top: 0,
        zIndex: 100,
      }}
    >
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--spacing-4)',
      }}>
        <h1 style={{
          fontSize: '16px',
          fontWeight: 600,
          color: 'var(--text-color-dark)',
          margin: 0,
        }}>
          {user?.displayName || 'ZenTime'}
        </h1>
        {actionCue?.label && (
          <div style={{
            padding: 'var(--spacing-1) var(--spacing-3)',
            borderRadius: '999px',
            backgroundColor: actionCue.type === 'current' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(35, 131, 226, 0.12)',
            color: actionCue.type === 'current' ? '#059669' : 'var(--primary-color)',
            fontSize: '12px',
            fontWeight: 600,
          }}>
            {actionCue.type === 'current' ? 'Current:' : 'Next:'} {actionCue.label}
          </div>
        )}
      </div>

      <form
        onSubmit={handleSearchSubmit}
        style={{
          flex: 1,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '0 var(--spacing-4)',
        }}
      >
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search tasks, projects, timetable..."
          aria-label="Global search"
          style={{
            width: '100%',
            maxWidth: '420px',
            padding: 'var(--spacing-2) var(--spacing-3)',
            borderRadius: '999px',
            border: '1px solid var(--border-color)',
            backgroundColor: 'var(--input-bg)',
            color: 'var(--text-color)',
            fontSize: '13px',
          }}
        />
      </form>

      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--spacing-3)',
      }}>
        {/* Theme Toggle */}
        <button
          onClick={toggleDarkMode}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '36px',
            height: '36px',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            backgroundColor: 'transparent',
            color: 'var(--text-color-light)',
            cursor: 'pointer',
            transition: 'all var(--transition-fast)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
            e.currentTarget.style.color = 'var(--text-color-dark)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent';
            e.currentTarget.style.color = 'var(--text-color-light)';
          }}
          aria-label="Toggle theme"
        >
          {isDarkMode ? (
            <HiSun style={{ fontSize: '20px' }} />
          ) : (
            <HiMoon style={{ fontSize: '20px' }} />
          )}
        </button>

        <div style={{ position: 'relative' }}>
          <button
            ref={logoutBtnRef}
            type="button"
            onClick={() => setConfirmLogout(true)}
            disabled={logoutBusy}
            aria-label="Log out"
            title="Log out"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 36,
              height: 36,
              borderRadius: 'var(--radius-md)',
              border: 'none',
              background: 'transparent',
              color: 'var(--text-color-light)',
              cursor: logoutBusy ? 'not-allowed' : 'pointer',
            }}
          >
            <HiLogout style={{ fontSize: 18 }} />
          </button>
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
              }
            }}
            anchorRef={logoutBtnRef}
            busy={logoutBusy}
          />
        </div>

        {/* User Profile → Settings */}
        <button
          type="button"
          onClick={() => navigate('/settings')}
          aria-label="Open profile and settings"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-2)',
            padding: 'var(--spacing-1) var(--spacing-2)',
            borderRadius: 'var(--radius-md)',
            cursor: 'pointer',
            transition: 'all var(--transition-fast)',
            border: 'none',
            background: 'transparent',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent';
          }}
        >
          <HiUserCircle style={{
            fontSize: '24px',
            color: 'var(--text-color-light)',
          }} />
          {user?.photoURL && (
            <img
              src={user.photoURL}
              alt={user.displayName || 'User'}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                objectFit: 'cover',
              }}
            />
          )}
        </button>
      </div>
    </motion.header>
  );
};

export default Header;
