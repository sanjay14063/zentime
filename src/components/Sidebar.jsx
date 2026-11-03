import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  HiHome,
  HiClock,
  HiCheckCircle,
  HiCalendar,
  HiChartBar,
  HiCog,
  HiClipboardList,
  HiLightningBolt,
  HiSearch,
  HiLink,
  HiMenuAlt2,
  HiX,
} from 'react-icons/hi';
import '../Sidebar.css';

const NAV_ITEMS = [
  { path: '/', icon: HiHome, label: 'Home' },
  { path: '/search', icon: HiSearch, label: 'Search' },
  { path: '/plan', icon: HiLightningBolt, label: "Today's Plan" },
  { path: '/pomodoro', icon: HiClock, label: 'Pomodoro' },
  { path: '/tasks', icon: HiCheckCircle, label: 'Tasks' },
  { path: '/timetable', icon: HiCalendar, label: 'Timetable' },
  { path: '/connections', icon: HiLink, label: 'Connections' },
];

const BOTTOM_ITEMS = [
  { path: '/stats', icon: HiChartBar, label: 'Stats' },
  { path: '/review', icon: HiClipboardList, label: 'Weekly Review' },
  { path: '/settings', icon: HiCog, label: 'Settings' },
];

/** Curated bottom bar — deliberate mobile composition, not every desktop destination. */
const MOBILE_PRIMARY = [
  { path: '/', icon: HiHome, label: 'Home' },
  { path: '/tasks', icon: HiCheckCircle, label: 'Tasks' },
  { path: '/timetable', icon: HiCalendar, label: 'Schedule' },
  { path: '/pomodoro', icon: HiClock, label: 'Focus' },
];

const MOBILE_MORE = [
  { path: '/plan', icon: HiLightningBolt, label: "Today's Plan" },
  { path: '/search', icon: HiSearch, label: 'Search' },
  { path: '/connections', icon: HiLink, label: 'Connections' },
  { path: '/stats', icon: HiChartBar, label: 'Stats' },
  { path: '/review', icon: HiClipboardList, label: 'Weekly Review' },
  { path: '/settings', icon: HiCog, label: 'Settings' },
];

const MORE_PATHS = new Set(MOBILE_MORE.map((item) => item.path));

const linkClass = ({ isActive }) =>
  `sidebar__link${isActive ? ' sidebar__link--active' : ''}`;

function NavList({ items, location, endHome = false }) {
  const navRef = useRef(null);
  const [indicator, setIndicator] = useState({ top: 0, visible: false });

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return undefined;

    const updateIndicator = () => {
      const active = nav.querySelector('.sidebar__link--active');
      if (!active) {
        setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const navRect = nav.getBoundingClientRect();
      const linkRect = active.getBoundingClientRect();
      const top = linkRect.top - navRect.top + (linkRect.height - 16) / 2;
      setIndicator({ top, visible: true });
    };

    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [location.pathname, items]);

  return (
    <div className="sidebar__nav-wrap" ref={navRef}>
      <span
        className={`sidebar__active-bar${indicator.visible ? ' is-visible' : ''}`}
        aria-hidden="true"
        style={{ transform: `translateY(${indicator.top}px)` }}
      />
      <ul className="sidebar__nav">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.path}>
              <NavLink
                to={item.path}
                end={endHome && item.path === '/'}
                className={linkClass}
                aria-label={item.label}
                title={item.label}
                data-tooltip={item.label}
                aria-current={location.pathname === item.path ? 'page' : undefined}
              >
                <Icon className="icon sidebar__icon" aria-hidden="true" />
                <span className="sidebar__label">{item.label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const Sidebar = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreTitleId = useId();
  const moreActive = MORE_PATHS.has(location.pathname)
    || [...MORE_PATHS].some((path) => path !== '/' && location.pathname.startsWith(path));

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  const openDestination = (path) => {
    setMoreOpen(false);
    navigate(path);
  };

  return (
    <>
      <nav className="sidebar sidebar--rail" aria-label="Main navigation">
        <div className="sidebar__brand" title="ZenTime">
          <span className="sidebar__mark" aria-hidden="true">Z</span>
          <h2 className="sidebar__logo">ZenTime</h2>
        </div>
        <NavList items={NAV_ITEMS} location={location} endHome />
        <hr className="sidebar__divider" />
        <div className="sidebar__bottom">
          <NavList items={BOTTOM_ITEMS} location={location} />
        </div>
      </nav>

      <nav className="sidebar sidebar--mobile" aria-label="Mobile navigation">
        {MOBILE_PRIMARY.map((item) => {
          const Icon = item.icon;
          const active = item.path === '/'
            ? location.pathname === '/'
            : location.pathname.startsWith(item.path);
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={`sidebar__mobile-link${active ? ' is-active' : ''}`}
              aria-label={item.label}
            >
              <Icon className="icon" aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          className={`sidebar__mobile-link sidebar__mobile-more${moreActive || moreOpen ? ' is-active' : ''}`}
          aria-label="More destinations"
          aria-expanded={moreOpen}
          aria-controls="mobile-more-sheet"
          onClick={() => setMoreOpen((open) => !open)}
        >
          <HiMenuAlt2 className="icon" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="mobile-more" role="presentation">
          <button
            type="button"
            className="mobile-more__backdrop"
            aria-label="Close more menu"
            onClick={() => setMoreOpen(false)}
          />
          <div
            id="mobile-more-sheet"
            className="mobile-more__sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby={moreTitleId}
          >
            <div className="mobile-more__header">
              <h2 id={moreTitleId} className="mobile-more__title">More</h2>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close"
                onClick={() => setMoreOpen(false)}
              >
                <HiX aria-hidden="true" />
              </button>
            </div>
            <ul className="mobile-more__list">
              {MOBILE_MORE.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.path
                  || (item.path !== '/' && location.pathname.startsWith(item.path));
                return (
                  <li key={item.path}>
                    <button
                      type="button"
                      className={`mobile-more__item${active ? ' is-active' : ''}`}
                      onClick={() => openDestination(item.path)}
                    >
                      <Icon className="icon icon-md" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;
