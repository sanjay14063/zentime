/**
 * Energy Awareness System
 * 
 * Tracks energy levels and learns correlations between:
 * - energy level
 * - task type
 * - success rate
 * 
 * Uses rolling averages and heuristics (no ML).
 */

/**
 * Record energy check-in
 * 
 * @param {string} userId
 * @param {string} level - 'low' | 'medium' | 'high'
 * @param {Object} db - Firestore instance
 */
export const recordEnergyCheckIn = async (userId, level, db) => {
  const { collection, addDoc } = await import('firebase/firestore');
  
  await addDoc(collection(db, 'energy_checkins'), {
    userId,
    level,
    timestamp: new Date().toISOString(),
  });
};

/**
 * Get current energy level from recent check-ins
 * 
 * @param {Array} checkIns - Array of energy check-in objects
 * @returns {string} - 'low' | 'medium' | 'high'
 */
export const getCurrentEnergy = (checkIns) => {
  if (!checkIns || checkIns.length === 0) {
    return 'medium'; // Default
  }

  // Get most recent check-in
  const sorted = [...checkIns].sort((a, b) => 
    new Date(b.timestamp) - new Date(a.timestamp)
  );
  
  return sorted[0].level;
};

/**
 * Calculate energy-task correlation
 * 
 * @param {Array} sessions - Pomodoro sessions with energyLevel and completed fields
 * @param {string} taskDifficulty - 'low' | 'medium' | 'high'
 * @returns {Object} - { low: successRate, medium: successRate, high: successRate }
 */
export const calculateEnergyTaskCorrelation = (sessions, taskDifficulty) => {
  const filtered = sessions.filter(s => {
    // Match by task difficulty if available
    // For now, use all sessions
    return true;
  });

  const byEnergy = {
    low: [],
    medium: [],
    high: [],
  };

  filtered.forEach(session => {
    if (session.energyLevel && byEnergy[session.energyLevel]) {
      byEnergy[session.energyLevel].push(session);
    }
  });

  const correlations = {};
  ['low', 'medium', 'high'].forEach(energy => {
    const sessionsForEnergy = byEnergy[energy];
    if (sessionsForEnergy.length === 0) {
      correlations[energy] = 0.5; // Default 50% success rate
    } else {
      const successRate = sessionsForEnergy.filter(s => s.completed).length / sessionsForEnergy.length;
      correlations[energy] = successRate;
    }
  });

  return correlations;
};

/**
 * Get recommended energy level for a task
 * 
 * @param {Object} task - Task object
 * @param {Object} correlations - Energy-task correlations
 * @returns {string} - Recommended energy level
 */
export const getRecommendedEnergyForTask = (task, correlations) => {
  const difficulty = task.perceivedDifficulty || 'medium';
  
  // For high difficulty tasks, recommend high energy
  // For low difficulty tasks, any energy works
  if (difficulty === 'high') {
    return 'high';
  } else if (difficulty === 'low') {
    return 'medium'; // Low energy tasks can be done with medium energy
  } else {
    return 'medium';
  }
};

/**
 * Adjust Pomodoro length based on energy and task
 * 
 * @param {Object} task - Task object
 * @param {string} currentEnergy - Current energy level
 * @param {Array} recentSessions - Recent sessions for this task
 * @returns {number} - Recommended Pomodoro length in minutes
 */
export const getAdaptivePomodoroLength = (task, currentEnergy, recentSessions) => {
  const baseLength = 25; // Standard Pomodoro
  
  const difficultyMap = { low: 1, medium: 2, high: 3 };
  const energyMap = { low: 1, medium: 2, high: 3 };
  
  const taskDifficulty = difficultyMap[task.perceivedDifficulty] || 2;
  const energyLevel = energyMap[currentEnergy] || 2;
  
  // If high difficulty + low energy, reduce length
  if (taskDifficulty === 3 && energyLevel === 1) {
    return 15; // Shorter sessions when energy is low
  }
  
  // If high difficulty + high energy, can do longer
  if (taskDifficulty === 3 && energyLevel === 3) {
    return 30; // Longer sessions when energy is high
  }
  
  // If low difficulty, can do longer regardless
  if (taskDifficulty === 1) {
    return 30;
  }
  
  // Use recent session performance to adjust
  if (recentSessions.length > 0) {
    const avgCompletion = recentSessions.filter(s => s.completed).length / recentSessions.length;
    
    // If user consistently completes, can try longer
    if (avgCompletion > 0.8) {
      return Math.min(35, baseLength + 5);
    }
    
    // If user struggles, shorten
    if (avgCompletion < 0.5) {
      return Math.max(15, baseLength - 5);
    }
  }
  
  return baseLength;
};

