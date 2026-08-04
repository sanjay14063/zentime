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
import '../Sidebar.css';

const Sidebar = () => {
  const location = useLocation();

  const navItems = [
    { path: '/', icon: HiHome, label: 'Home' },
    { path: '/search', icon: HiSearch, label: 'Search' },
    { path: '/plan', icon: HiLightningBolt, label: "Today's Plan" },
    { path: '/pomodoro', icon: HiClock, label: 'Pomodoro' },
    { path: '/tasks', icon: HiCheckCircle, label: 'Tasks' },
    { path: '/timetable', icon: HiCalendar, label: 'Timetable' },
  ];

  const bottomItems = [
    { path: '/stats', icon: HiChartBar, label: 'Stats' },
    { path: '/review', icon: HiClipboardList, label: 'Weekly Review' },
    { path: '/settings', icon: HiCog, label: 'Settings' },
  ];

  const linkClass = ({ isActive }) =>
    `sidebar__link${isActive ? ' sidebar__link--active' : ''}`;

  return (
    <motion.nav
      initial={{ x: -12, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="sidebar"
      aria-label="Main navigation"
    >
      <div className="sidebar__brand">
        <h2 className="sidebar__logo">ZenTime</h2>
      </div>

      <ul className="sidebar__nav">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.path}>
              <NavLink to={item.path} end={item.path === '/'} className={linkClass}>
                <Icon className="icon icon-md sidebar__icon" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>

      <hr className="sidebar__divider" />

      <ul className="sidebar__bottom">
        {bottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.path}>
              <NavLink
                to={item.path}
                className={linkClass}
                aria-current={location.pathname === item.path ? 'page' : undefined}
              >
                <Icon className="icon icon-md sidebar__icon" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </motion.nav>
  );
};

export default Sidebar;
