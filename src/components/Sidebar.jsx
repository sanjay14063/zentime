import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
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
} from 'react-icons/hi';
import { motion } from 'framer-motion';

const Sidebar = () => {
  const location = useLocation();

  const navItems = [
    { path: '/', icon: HiHome, label: 'Home' },
    { path: '/search', icon: HiSearch, label: 'Search' },
    { path: '/plan', icon: HiLightningBolt, label: "Today's Plan" },
    { path: '/weekly', icon: HiCalendar, label: 'Weekly Plan' },
    { path: '/pomodoro', icon: HiClock, label: 'Pomodoro' },
    { path: '/tasks', icon: HiCheckCircle, label: 'Tasks' },
    { path: '/timetable', icon: HiCalendar, label: 'Timetable' },
  ];

  const bottomItems = [
    { path: '/stats', icon: HiChartBar, label: 'Stats' },
    { path: '/review', icon: HiClipboardList, label: 'Weekly Review' },
    { path: '/settings', icon: HiCog, label: 'Settings' },
  ];

  return (
    <motion.nav
      initial={{ x: -20, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.3 }}
      className="sidebar"
      style={{
        width: '240px',
        minWidth: '240px',
        height: '100vh',
        backgroundColor: 'var(--secondary-bg)',
        borderRight: '1px solid var(--border-color)',
        display: 'flex',
        flexDirection: 'column',
        padding: 'var(--spacing-4)',
        overflowY: 'auto',
        overflowX: 'hidden',
      }}
    >
      {/* Logo */}
      <div style={{
        padding: 'var(--spacing-4) var(--spacing-3)',
        marginBottom: 'var(--spacing-6)',
        borderBottom: '1px solid var(--border-color)',
      }}>
        <h2 style={{
          fontSize: '20px',
          fontWeight: 600,
          color: 'var(--text-color-dark)',
          margin: 0,
          letterSpacing: '-0.02em',
        }}>
          ZenTime
        </h2>
      </div>

      {/* Main Navigation */}
      <div style={{ flex: 1 }}>
        <ul style={{
          listStyle: 'none',
          padding: 0,
          margin: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--spacing-1)',
        }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            
            return (
              <li key={item.path}>
                <NavLink
                  to={item.path}
                  end={item.path === '/'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-3)',
                    padding: 'var(--spacing-2) var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    textDecoration: 'none',
                    color: isActive ? 'var(--text-color-dark)' : 'var(--text-color-light)',
                    backgroundColor: isActive ? 'var(--hover-bg)' : 'transparent',
                    fontWeight: isActive ? 500 : 400,
                    fontSize: '14px',
                    transition: 'all var(--transition-fast)',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }
                  }}
                >
                  <Icon style={{
                    fontSize: '20px',
                    flexShrink: 0,
                  }} />
                  <span>{item.label}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Divider */}
      <hr style={{
        border: 'none',
        borderTop: '1px solid var(--border-color)',
        margin: 'var(--spacing-4) 0',
      }} />

      {/* Bottom Navigation */}
      <div>
        <ul style={{
          listStyle: 'none',
          padding: 0,
          margin: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--spacing-1)',
        }}>
          {bottomItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            
            return (
              <li key={item.path}>
                <NavLink
                  to={item.path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-3)',
                    padding: 'var(--spacing-2) var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    textDecoration: 'none',
                    color: isActive ? 'var(--text-color-dark)' : 'var(--text-color-light)',
                    backgroundColor: isActive ? 'var(--hover-bg)' : 'transparent',
                    fontWeight: isActive ? 500 : 400,
                    fontSize: '14px',
                    transition: 'all var(--transition-fast)',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }
                  }}
                >
                  <Icon style={{
                    fontSize: '20px',
                    flexShrink: 0,
                  }} />
                  <span>{item.label}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </div>
    </motion.nav>
  );
};

export default Sidebar;
