import {
  HiUser,
  HiLockClosed,
  HiMoon,
  HiSun,
  HiViewList,
  HiClock,
  HiCalendar,
  HiLightBulb,
} from 'react-icons/hi';

export const getSettingsNav = (isDarkMode) => [
  { id: 'profile', label: 'Profile', icon: HiUser, path: '/settings' },
  { id: 'security', label: 'Security', icon: HiLockClosed, path: '/settings' },
  { id: 'scheduling', label: 'Scheduling', icon: HiCalendar, path: '/settings' },
  { id: 'pomodoro', label: 'Pomodoro', icon: HiClock, path: '/settings' },
  { id: 'datetime', label: 'Date & Time', icon: HiClock, path: '/settings' },
  { id: 'shortcuts', label: 'Shortcuts', icon: HiViewList, path: '/settings/shortcuts' },
  { id: 'appearance', label: 'Appearance', icon: isDarkMode ? HiMoon : HiSun, path: '/settings' },
  { id: 'help', label: 'Learn ZenTime', icon: HiLightBulb, path: '/settings/help' },
];

/** Sections with their own route (shortcuts, help) rather than a `?tab=` on /settings. */
export const isSettingsSubRoute = (pathname) => /^\/settings\/.+/.test(pathname);
