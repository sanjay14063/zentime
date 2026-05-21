/**
 * Energy Profile Learning
 * 
 * Calculates energy patterns from historical check-ins
 * Used to match task difficulty to energy windows
 */

import { format, getDay, startOfDay, endOfDay, isWithinInterval } from 'date-fns';
import { db } from '../firebase/config';
import { collection, query, where, onSnapshot, doc, setDoc } from 'firebase/firestore';

/**
 * Calculate energy profiles from historical check-ins
 * 
 * @param {Array} energyCheckIns - Array of energy check-in objects
 * @param {string} userId - User ID
 * @returns {Array} - Array of energy profile objects
 */
export const calculateEnergyProfiles = (energyCheckIns, userId) => {
  if (!energyCheckIns || energyCheckIns.length === 0) {
    return [];
  }

  // Group check-ins by day of week and time window
  const profiles = new Map();
  const timeWindows = [
    { start: 6, end: 9, label: 'morning' },
    { start: 9, end: 12, label: 'mid-morning' },
    { start: 12, end: 14, label: 'midday' },
    { start: 14, end: 17, label: 'afternoon' },
    { start: 17, end: 20, label: 'evening' },
  ];

  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  energyCheckIns.forEach(checkIn => {
    const checkInDate = new Date(checkIn.timestamp);
    const dayOfWeek = dayNames[checkInDate.getDay()];
    const hour = checkInDate.getHours();

    // Find matching time window
    const window = timeWindows.find(w => hour >= w.start && hour < w.end);
    if (!window) return;

    const profileKey = `${dayOfWeek}_${window.start}_${window.end}`;

    if (!profiles.has(profileKey)) {
      profiles.set(profileKey, {
        dayOfWeek,
        startTime: `${window.start}:00`,
        endTime: `${window.end}:00`,
        energyLevels: [],
        userId,
      });
    }

    const profile = profiles.get(profileKey);
    const energyMap = { low: 1, medium: 2, high: 3 };
    profile.energyLevels.push(energyMap[checkIn.level] || 2);
  });

  // Calculate average energy for each profile
  const calculatedProfiles = Array.from(profiles.values()).map(profile => {
    const avgEnergy = profile.energyLevels.reduce((sum, level) => sum + level, 0) / profile.energyLevels.length;
    
    let averageEnergy = 'medium';
    if (avgEnergy >= 2.5) {
      averageEnergy = 'high';
    } else if (avgEnergy <= 1.5) {
      averageEnergy = 'low';
    }

    return {
      dayOfWeek: profile.dayOfWeek,
      startTime: profile.startTime,
      endTime: profile.endTime,
      averageEnergy,
      sampleSize: profile.energyLevels.length,
      userId: profile.userId,
    };
  });

  return calculatedProfiles;
};

/**
 * Save energy profiles to Firestore
 * 
 * @param {Array} profiles - Array of energy profile objects
 * @param {string} userId - User ID
 */
export const saveEnergyProfiles = async (profiles, userId) => {
  if (!profiles || profiles.length === 0) return;

  for (const profile of profiles) {
    const profileId = `${userId}_${profile.dayOfWeek}_${profile.startTime}_${profile.endTime}`;
    const profileRef = doc(db, 'energy_profiles', profileId);
    
    await setDoc(profileRef, {
      ...profile,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  }
};

/**
 * Get energy profile for a specific day and time
 * 
 * @param {Date} date - Date to check
 * @param {Array} energyProfiles - Array of energy profile objects
 * @returns {string} - 'low' | 'medium' | 'high'
 */
export const getEnergyForTime = (date, energyProfiles) => {
  const dayOfWeek = format(date, 'EEEE').toLowerCase();
  const hour = date.getHours();

  const matchingProfile = energyProfiles.find(profile => {
    if (profile.dayOfWeek !== dayOfWeek) return false;
    
    const [startHour] = profile.startTime.split(':').map(Number);
    const [endHour] = profile.endTime.split(':').map(Number);
    
    return hour >= startHour && hour < endHour;
  });

  return matchingProfile?.averageEnergy || 'medium';
};
