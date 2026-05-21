/**
 * Burnout Prevention Mechanisms
 * 
 * Implements:
 * - Daily cognitive load scoring
 * - Automatic down-scaling on overload
 * - Enforced recovery blocks
 * - Hard stop times for evenings
 * 
 * If overload detected:
 * - "Tomorrow is overloaded. Moving one heavy task to Wednesday."
 */

import { addDays, format } from 'date-fns';
import { db } from '../firebase/config';
import { doc, updateDoc } from 'firebase/firestore';

/**
 * Calculate daily cognitive load score
 * 
 * @param {Array} focusBlocks - Focus blocks for the day
 * @param {Array} tasks - Task objects (for difficulty/effort)
 * @returns {number} - Cognitive load score (0-100)
 */
export const calculateCognitiveLoad = (focusBlocks, tasks) => {
  if (!focusBlocks || focusBlocks.length === 0) return 0;

  let totalLoad = 0;

  focusBlocks.forEach(block => {
    const task = tasks.find(t => t.id === block.taskId);
    if (!task) return;

    // Base load from effort
    const effortMap = { low: 10, medium: 25, high: 40 };
    const effortLoad = effortMap[task.estimatedEffort] || 25;

    // Additional load from difficulty
    const difficultyMap = { low: 10, medium: 25, high: 40 };
    const difficultyLoad = difficultyMap[task.perceivedDifficulty] || 25;

    // Duration multiplier (longer sessions = more load)
    const durationMultiplier = block.duration / 25; // Normalize to 25-min Pomodoro

    totalLoad += (effortLoad + difficultyLoad) * durationMultiplier;
  });

  // Normalize to 0-100 scale
  const maxPossibleLoad = 100; // Theoretical max for a day
  return Math.min(100, (totalLoad / maxPossibleLoad) * 100);
};

/**
 * Check if a day is overloaded
 * 
 * @param {Object} dailyPlan - Daily plan object
 * @param {Array} tasks - Task objects
 * @returns {Object} - { isOverloaded: boolean, loadScore: number, threshold: number }
 */
export const checkOverload = (dailyPlan, tasks) => {
  const loadScore = calculateCognitiveLoad(dailyPlan.focusBlocks || [], tasks);
  const threshold = 75; // Overload threshold

  return {
    isOverloaded: loadScore > threshold,
    loadScore,
    threshold,
  };
};

/**
 * Apply burnout prevention: down-scale overloaded days
 * 
 * @param {Array} dailyPlans - Array of daily plans
 * @param {Array} tasks - Task objects
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - { adjusted: boolean, changes: Array, warnings: Array }
 */
export const preventBurnout = async (dailyPlans, tasks, userId) => {
  const changes = [];
  const warnings = [];

  for (let i = 0; i < dailyPlans.length; i++) {
    const plan = dailyPlans[i];
    const overloadCheck = checkOverload(plan, tasks);

    if (overloadCheck.isOverloaded) {
      // Strategy 1: Move heavy tasks to later days
      const heavyBlocks = plan.focusBlocks
        .map(block => ({
          block,
          task: tasks.find(t => t.id === block.taskId),
        }))
        .filter(({ task }) => 
          task && (task.estimatedEffort === 'high' || task.perceivedDifficulty === 'high')
        )
        .sort((a, b) => {
          // Sort by priority (lower priority moves first)
          return (a.block.priorityScore || 0) - (b.block.priorityScore || 0);
        });

      // Move up to 2 heavy tasks to later days
      let movedCount = 0;
      for (let j = i + 1; j < dailyPlans.length && movedCount < 2 && heavyBlocks.length > 0; j++) {
        const laterPlan = dailyPlans[j];
        const laterOverload = checkOverload(laterPlan, tasks);

        // Only move if later day is not also overloaded
        if (!laterOverload.isOverloaded && (laterPlan.focusBlocks?.length || 0) < 6) {
          const blockToMove = heavyBlocks.shift();
          
          // Remove from current plan
          plan.focusBlocks = plan.focusBlocks.filter(
            b => b.taskId !== blockToMove.block.taskId
          );

          // Add to later plan
          laterPlan.focusBlocks = laterPlan.focusBlocks || [];
          laterPlan.focusBlocks.push(blockToMove.block);

          changes.push({
            type: 'task_moved',
            fromDate: plan.date,
            toDate: laterPlan.date,
            taskId: blockToMove.block.taskId,
            taskTitle: blockToMove.block.taskTitle,
          });

          movedCount++;
        }
      }

      // Strategy 2: Insert recovery blocks
      if (plan.focusBlocks.length > 3) {
        // Insert recovery block after 2nd focus block
        const recoveryBlock = {
          startTime: plan.focusBlocks[1]?.endTime || new Date(plan.date).toISOString(),
          endTime: new Date(new Date(plan.focusBlocks[1]?.endTime || new Date(plan.date)).getTime() + 30 * 60 * 1000).toISOString(),
          duration: 30,
          type: 'recovery',
        };

        plan.recoveryBlocks = plan.recoveryBlocks || [];
        plan.recoveryBlocks.push(recoveryBlock);

        changes.push({
          type: 'recovery_block_added',
          date: plan.date,
        });
      }

      // Strategy 3: Enforce hard stop time
      const eveningCutoff = 18; // 6 PM
      const lateBlocks = plan.focusBlocks.filter(block => {
        const blockHour = new Date(block.startTime).getHours();
        return blockHour >= eveningCutoff;
      });

      if (lateBlocks.length > 0) {
        // Move late blocks to next day
        const nextDayIndex = i + 1;
        if (nextDayIndex < dailyPlans.length) {
          const nextPlan = dailyPlans[nextDayIndex];
          
          lateBlocks.forEach(block => {
            plan.focusBlocks = plan.focusBlocks.filter(b => b.taskId !== block.taskId);
            nextPlan.focusBlocks = nextPlan.focusBlocks || [];
            nextPlan.focusBlocks.push(block);

            changes.push({
              type: 'late_block_moved',
              fromDate: plan.date,
              toDate: nextPlan.date,
              taskId: block.taskId,
            });
          });
        }
      }

      // Generate warning
      const movedTasks = changes
        .filter(c => c.type === 'task_moved' && c.fromDate === plan.date)
        .map(c => c.taskTitle);

      if (movedTasks.length > 0) {
        warnings.push({
          date: plan.date,
          type: 'overload_prevented',
          message: `${format(new Date(plan.date), 'EEEE')} was overloaded. Moved ${movedTasks.length} task(s) to later days.`,
          movedTasks,
        });
      }
    }
  }

  // Save adjusted plans to Firestore
  if (changes.length > 0) {
    for (const plan of dailyPlans) {
      if (plan.id) {
        await updateDoc(doc(db, 'daily_plans', plan.id), {
          focusBlocks: plan.focusBlocks,
          recoveryBlocks: plan.recoveryBlocks,
          warnings: warnings.filter(w => w.date === plan.date).map(w => w.message),
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  return {
    adjusted: changes.length > 0,
    changes,
    warnings,
  };
};

/**
 * Check for burnout patterns across multiple days
 * 
 * @param {Array} dailyPlans - Array of daily plans (week)
 * @param {Array} tasks - Task objects
 * @returns {Object} - { hasBurnoutRisk: boolean, riskLevel: 'low' | 'medium' | 'high', recommendations: Array }
 */
export const detectBurnoutRisk = (dailyPlans, tasks) => {
  const overloadedDays = dailyPlans.filter(plan => {
    const check = checkOverload(plan, tasks);
    return check.isOverloaded;
  }).length;

  const consecutiveHeavyDays = findConsecutiveHeavyDays(dailyPlans, tasks);
  const totalCognitiveLoad = dailyPlans.reduce((sum, plan) => {
    return sum + calculateCognitiveLoad(plan.focusBlocks || [], tasks);
  }, 0);

  const recommendations = [];

  // Risk assessment
  let riskLevel = 'low';
  let hasBurnoutRisk = false;

  if (overloadedDays >= 3) {
    riskLevel = 'high';
    hasBurnoutRisk = true;
    recommendations.push('Multiple overloaded days detected. Consider reducing workload.');
  } else if (overloadedDays >= 2) {
    riskLevel = 'medium';
    hasBurnoutRisk = true;
    recommendations.push('Some days are overloaded. Schedule lighter days between heavy ones.');
  }

  if (consecutiveHeavyDays >= 3) {
    riskLevel = 'high';
    hasBurnoutRisk = true;
    recommendations.push(`${consecutiveHeavyDays} consecutive heavy days. Insert a light day.`);
  }

  if (totalCognitiveLoad > 400) { // Average > 57 per day
    riskLevel = riskLevel === 'low' ? 'medium' : riskLevel;
    hasBurnoutRisk = true;
    recommendations.push('Weekly cognitive load is high. Consider spreading work more evenly.');
  }

  return {
    hasBurnoutRisk,
    riskLevel,
    recommendations,
    overloadedDays,
    consecutiveHeavyDays,
    totalCognitiveLoad,
  };
};

/**
 * Find consecutive heavy days
 */
const findConsecutiveHeavyDays = (dailyPlans, tasks) => {
  let maxConsecutive = 0;
  let currentConsecutive = 0;

  dailyPlans.forEach(plan => {
    const check = checkOverload(plan, tasks);
    if (check.loadScore > 60) { // Heavy day threshold
      currentConsecutive++;
      maxConsecutive = Math.max(maxConsecutive, currentConsecutive);
    } else {
      currentConsecutive = 0;
    }
  });

  return maxConsecutive;
};
