import React from 'react';
import { NavLink, Outlet, useLocation, useSearchParams, useNavigate } from 'react-router-dom';
import { useTheme } from '../ThemeContext';
import { getSettingsNav, isShortcutsRoute } from '../settings/settingsNav';

const SettingsLayout = () => {
  const { isDarkMode } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nav = getSettingsNav(isDarkMode);
  const onShortcuts = isShortcutsRoute(location.pathname);
  const activeTab = searchParams.get('tab') || 'profile';

  const setTab = (tabId) => {
    navigate(`/settings?tab=${tabId}`);
  };

  return (
    <div
      className="settings-layout"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        backgroundColor: 'var(--bg-color)',
        padding: 'var(--spacing-4)',
        overflow: 'hidden',
      }}
    >
      <header className="settings-layout__header page-header" style={{ flexShrink: 0, marginBottom: 'var(--spacing-4)', paddingBottom: 0, borderBottom: 'none' }}>
        <h1 className="page-header__title" style={{ fontSize: 'var(--font-size-xl)', marginBottom: 'var(--spacing-1)' }}>
          Settings
        </h1>
        <p className="page-header__subtitle">
          Account, security, and preferences
        </p>
      </header>

      <div style={{ display: 'flex', gap: 'var(--spacing-4)', flex: 1, minHeight: 0 }}>
        <nav
          aria-label="Settings sections"
          className="settings-layout__nav"
          style={{
            width: '168px',
            minWidth: '168px',
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            borderRight: '1px solid var(--border-color)',
            paddingRight: 'var(--spacing-3)',
          }}
        >
          {nav.map((item) => {
            const Icon = item.icon;
            if (item.path === '/settings/shortcuts') {
              return (
                <NavLink
                  key={item.id}
                  to={item.path}
                  className={({ isActive }) =>
                    `zen-settings-nav__item${isActive ? ' zen-settings-nav__item--active' : ''}`
                  }
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </NavLink>
              );
            }
            const isActive = !onShortcuts && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`zen-settings-nav__item${isActive ? ' zen-settings-nav__item--active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="settings-layout__panel" style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto' }}>
          <Outlet context={{ activeTab, setTab }} />
        </div>
      </div>
    </div>
  );
};

export default SettingsLayout;
