import React from 'react';
import { NavLink, Outlet, useLocation, useSearchParams, useNavigate } from 'react-router-dom';
import { useTheme } from '../ThemeContext';
import { getSettingsNav, isSettingsSubRoute } from '../settings/settingsNav';
import './SettingsLayout.css';

const SettingsLayout = () => {
  const { isDarkMode } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nav = getSettingsNav(isDarkMode);
  const onSubRoute = isSettingsSubRoute(location.pathname);
  const activeTab = searchParams.get('tab') || 'profile';

  const setTab = (tabId) => {
    navigate(`/settings?tab=${tabId}`);
  };

  return (
    <div className="settings-layout">
      <header className="settings-layout__header page-header page-header--sticky">
        <h1 className="page-header__title">
          Settings
        </h1>
        <p className="page-header__subtitle">
          Account, security, and preferences
        </p>
      </header>

      <div className="settings-layout__body">
        <nav
          aria-label="Settings sections"
          className="settings-layout__nav"
        >
          {nav.map((item) => {
            const Icon = item.icon;
            if (item.path !== '/settings') {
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
            const isActive = !onSubRoute && activeTab === item.id;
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

        <div className="settings-layout__panel">
          <Outlet context={{ activeTab, setTab }} />
        </div>
      </div>
    </div>
  );
};

export default SettingsLayout;
