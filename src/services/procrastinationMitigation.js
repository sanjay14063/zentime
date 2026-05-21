/**
 * Procrastination Mitigation Logic
 * 
 * Detects avoidance via:
 * - Repeated rescheduling
 * - Session aborts
 * - Skipped planned blocks
 * 
 * When detected:
 * - Pull task earlier (not later)
 * - Shrink scope
 * - Trigger task decomposition
 * - Insert starter session
 * 
 * NEVER:
 * - Shame
 * - Hide tasks
 * - Push everything to the deadline
 */

import { decomposeTask } from './taskDecomposition';
import { db } from '../firebase/config';
import { doc, updateDoc } from 'firebase/firestore';

/**
 * Detect procrastination signals for a task
 * 
 * @param {Object} task - Task object
 * @param {Array} dailyPlans - Recent daily plans
 * @param {Array} sessions - Recent Pomodoro sessions
 * @returns {Object} - { isProcrastinating: boolean, signals: string[], severity: 'low' | 'medium' | 'high' }
 */
export const detectProcrastination = (task, dailyPlans = [], sessions = []) => {
  const signals = [];
  let severity = 'low';

  // Signal 1: Repeated rescheduling (task appears in multiple plans but never completed)
  const taskAppearances = dailyPlans.filter(plan => 
    plan.focusBlocks?.some(block => block.taskId === task.id)
  ).length;
  
  const taskCompletions = dailyPlans.filter(plan =>
    plan.completedBlocks?.includes(task.id)
  ).length;

  if (taskAppearances > 2 && taskCompletions === 0) {
    signals.push('repeated_rescheduling');
    severity = 'medium';
  }

  // Signal 2: Session aborts (sessions started but not completed)
  const taskSessions = sessions.filter(s => s.taskId === task.id);
  const abortRate = taskSessions.length > 0
    ? taskSessions.filter(s => !s.completed).length / taskSessions.length
    : 0;

  if (abortRate > 0.5 && taskSessions.length >= 2) {
    signals.push('high_abort_rate');
    severity = severity === 'low' ? 'medium' : 'high';
  }

  // Signal 3: Skipped planned blocks (task in plan but not started)
  const skippedBlocks = dailyPlans.filter(plan => {
    const hasBlock = plan.focusBlocks?.some(block => block.taskId === task.id);
    const wasCompleted = plan.completedBlocks?.includes(task.id);
    return hasBlock && !wasCompleted;
  }).length;

  if (skippedBlocks >= 2) {
    signals.push('skipped_blocks');
    severity = severity === 'low' ? 'medium' : 'high';
  }

  // Signal 4: Postponement count
  if ((task.postponedCount || 0) >= 3) {
    signals.push('high_postponements');
    severity = 'high';
  }

  return {
    isProcrastinating: signals.length > 0,
    signals,
    severity,
  };
};

/**
 * Apply procrastination mitigation strategies
 * 
 * @param {Object} task - Task showing procrastination
 * @param {Object} detection - Result from detectProcrastination
 * @param {Object} currentPlan - Current daily plan
 * @param {Array} upcomingPlans - Upcoming daily plans
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - { success: boolean, actions: string[], newPlan: Object }
 */
export const applyMitigation = async (task, detection, currentPlan, upcomingPlans, userId) => {
  const actions = [];
  let newPlan = { ...currentPlan };

  // Strategy 1: Pull task earlier (not later)
  if (detection.signals.includes('repeated_rescheduling') || detection.signals.includes('skipped_blocks')) {
    // Move task to today or tomorrow (earlier)
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // Find earliest available plan
    const targetPlan = upcomingPlans.find(plan => {
      const planDate = new Date(plan.date);
      return planDate >= today && plan.focusBlocks.length < 6;
    });

    if (targetPlan) {
      // Remove from current plan if present
      if (currentPlan.focusBlocks) {
        currentPlan.focusBlocks = currentPlan.focusBlocks.filter(
          block => block.taskId !== task.id
        );
      }

      // Add to target plan (earlier)
      const pomodorosNeeded = Math.ceil(task.averagePomodorosRequired || 2);
      const starterBlock = {
        taskId: task.id,
        taskTitle: task.title,
        startTime: new Date(targetPlan.date).toISOString(),
        endTime: new Date(new Date(targetPlan.date).getTime() + 15 * 60 * 1000).toISOString(),
        duration: 15,
        type: 'starter',
        priorityScore: 100, // High priority for pulled-forward tasks
      };

      targetPlan.focusBlocks = targetPlan.focusBlocks || [];
      targetPlan.focusBlocks.unshift(starterBlock); // Add at beginning

      actions.push('pulled_task_earlier');
      newPlan = currentPlan;
    }
  }

  // Strategy 2: Shrink scope (break into smaller chunks)
  if (detection.severity === 'high' && task.averagePomodorosRequired > 2) {
    // Trigger task decomposition
    try {
      const decompositionResult = await decomposeTask(task, [], userId);
      if (decompositionResult.success) {
        actions.push('decomposed_task');
      }
    } catch (error) {
      console.error('Error decomposing task:', error);
    }
  }

  // Strategy 3: Insert starter session (10-15 min)
  if (detection.signals.includes('high_abort_rate')) {
    // Already handled in Strategy 1, but ensure it's there
    if (!actions.includes('pulled_task_earlier')) {
      const starterBlock = {
        taskId: task.id,
        taskTitle: task.title,
        startTime: new Date().toISOString(),
        endTime: new Date(new Date().getTime() + 15 * 60 * 1000).toISOString(),
        duration: 15,
        type: 'starter',
        priorityScore: 100,
      };

      newPlan.focusBlocks = newPlan.focusBlocks || [];
      newPlan.focusBlocks.unshift(starterBlock);
      actions.push('inserted_starter_session');
    }
  }

  // Strategy 4: Reduce cognitive load (if high difficulty)
  if (detection.severity === 'high' && task.perceivedDifficulty === 'high') {
    // Mark task for easier scheduling
    await updateDoc(doc(db, 'tasks', task.id), {
      perceivedDifficulty: 'medium', // Temporarily reduce difficulty
      mitigationApplied: true,
      mitigationReason: 'procrastination_detected',
      updatedAt: new Date().toISOString(),
    });
    actions.push('reduced_cognitive_load');
  }

  return {
    success: actions.length > 0,
    actions,
    newPlan,
  };
};

/**
 * Check all tasks for procrastination and apply mitigation
 * 
 * @param {Array} tasks - All tasks
 * @param {Array} dailyPlans - Recent daily plans
 * @param {Array} sessions - Recent sessions
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of mitigation results
 */
export const checkAndMitigateProcrastination = async (tasks, dailyPlans, sessions, userId) => {
  const results = [];

  for (const task of tasks) {
    if (task.completed) continue;

    const detection = detectProcrastination(task, dailyPlans, sessions);
    
    if (detection.isProcrastinating) {
      const currentPlan = dailyPlans.find(p => 
        p.focusBlocks?.some(b => b.taskId === task.id)
      ) || dailyPlans[0];
      
      const upcomingPlans = dailyPlans.filter(p => 
        new Date(p.date) >= new Date()
      );

      const mitigation = await applyMitigation(
        task,
        detection,
        currentPlan,
        upcomingPlans,
        userId
      );

      if (mitigation.success) {
        results.push({
          taskId: task.id,
          taskTitle: task.title,
          detection,
          mitigation,
        });
      }
    }
  }

  return results;
};
