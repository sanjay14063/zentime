/**
 * Automatic Task Decomposition Engine
 * 
 * Triggers when:
 * - avgPomodoros > 4
 * - postponementCount >= 3
 * - session abort rate high
 * 
 * Behavior:
 * - Suggest splitting task
 * - Generate subtasks
 * - Preserve parent task
 * - Re-inject subtasks into Priority Engine
 * 
 * Use logic triggers first, AI only for subtask text generation.
 */

import { db } from '../firebase/config';
import { collection, addDoc, updateDoc, doc } from 'firebase/firestore';

/**
 * Check if a task should be decomposed
 * 
 * @param {Object} task - Task object
 * @param {Array} recentSessions - Recent Pomodoro sessions for this task
 * @returns {Object} - { shouldDecompose: boolean, reason: string }
 */
export const shouldDecomposeTask = (task, recentSessions = []) => {
  const taskSessions = recentSessions.filter(s => s.taskId === task.id);
  
  // Check 1: Average Pomodoros > 4
  if (task.averagePomodorosRequired > 4) {
    return {
      shouldDecompose: true,
      reason: 'Task requires more than 4 Pomodoros on average',
      trigger: 'high_pomodoros',
    };
  }

  // Check 2: Postponement count >= 3
  if ((task.postponedCount || 0) >= 3) {
    return {
      shouldDecompose: true,
      reason: 'Task has been postponed 3 or more times',
      trigger: 'high_postponements',
    };
  }

  // Check 3: High session abort rate (>50% incomplete)
  if (taskSessions.length > 0) {
    const abortRate = taskSessions.filter(s => !s.completed).length / taskSessions.length;
    if (abortRate > 0.5 && taskSessions.length >= 2) {
      return {
        shouldDecompose: true,
        reason: 'High session abort rate (>50% incomplete)',
        trigger: 'high_abort_rate',
      };
    }
  }

  // Check 4: High effort + high difficulty combination
  if (task.estimatedEffort === 'high' && task.perceivedDifficulty === 'high') {
    // Only suggest if it's been attempted at least once
    if (taskSessions.length > 0) {
      return {
        shouldDecompose: true,
        reason: 'High effort and high difficulty task',
        trigger: 'high_complexity',
      };
    }
  }

  return {
    shouldDecompose: false,
    reason: null,
    trigger: null,
  };
};

/**
 * Generate subtasks for a task
 * 
 * Uses heuristic-based decomposition (no LLM calls)
 * 
 * @param {Object} task - Parent task
 * @param {Object} decompositionInfo - Info from shouldDecomposeTask
 * @returns {Array} - Array of subtask objects
 */
export const generateSubtasks = (task, decompositionInfo) => {
  const subtasks = [];
  const pomodorosNeeded = Math.ceil(task.averagePomodorosRequired || 2);
  const numSubtasks = Math.min(5, Math.max(2, Math.ceil(pomodorosNeeded / 2)));

  // Extract key action words from title
  const titleWords = task.title.toLowerCase().split(' ');
  const actionWords = ['build', 'create', 'design', 'implement', 'write', 'develop', 'complete', 'finish'];
  const actionWord = titleWords.find(word => actionWords.includes(word)) || 'complete';

  // Generate subtasks based on effort level
  if (task.estimatedEffort === 'high') {
    // High effort: break into phases
    subtasks.push({
      title: `${actionWord.charAt(0).toUpperCase() + actionWord.slice(1)} ${task.title.replace(/^(build|create|design|implement|write|develop|complete|finish)\s+/i, '')} - Planning & Setup`,
      outcome: `Plan and set up the foundation for ${task.title}`,
      estimatedEffort: 'medium',
      perceivedDifficulty: 'low',
      personalImportance: task.personalImportance,
      projectId: task.projectId,
      softDeadline: task.softDeadline,
      parentTaskId: task.id,
    });

    subtasks.push({
      title: `${actionWord.charAt(0).toUpperCase() + actionWord.slice(1)} ${task.title.replace(/^(build|create|design|implement|write|develop|complete|finish)\s+/i, '')} - Core Implementation`,
      outcome: `Implement the core functionality for ${task.title}`,
      estimatedEffort: 'high',
      perceivedDifficulty: 'medium',
      personalImportance: task.personalImportance,
      projectId: task.projectId,
      softDeadline: task.softDeadline,
      parentTaskId: task.id,
    });

    if (numSubtasks > 2) {
      subtasks.push({
        title: `${actionWord.charAt(0).toUpperCase() + actionWord.slice(1)} ${task.title.replace(/^(build|create|design|implement|write|develop|complete|finish)\s+/i, '')} - Testing & Refinement`,
        outcome: `Test and refine ${task.title}`,
        estimatedEffort: 'medium',
        perceivedDifficulty: 'low',
        personalImportance: task.personalImportance,
        projectId: task.projectId,
        softDeadline: task.softDeadline,
        parentTaskId: task.id,
      });
    }
  } else {
    // Medium/Low effort: break into logical steps
    for (let i = 0; i < numSubtasks; i++) {
      const stepNames = ['Research & Preparation', 'Initial Implementation', 'Testing & Refinement', 'Final Polish', 'Review & Complete'];
      const stepName = stepNames[i] || `Step ${i + 1}`;
      
      subtasks.push({
        title: `${task.title} - ${stepName}`,
        outcome: `Complete ${stepName.toLowerCase()} for ${task.title}`,
        estimatedEffort: task.estimatedEffort === 'medium' ? 'low' : 'low',
        perceivedDifficulty: i === 0 ? 'low' : i === numSubtasks - 1 ? 'low' : 'medium',
        personalImportance: task.personalImportance,
        projectId: task.projectId,
        softDeadline: task.softDeadline,
        parentTaskId: task.id,
      });
    }
  }

  return subtasks;
};

/**
 * Decompose a task into subtasks and save to Firestore
 * 
 * @param {Object} task - Parent task
 * @param {Array} recentSessions - Recent sessions
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - { success: boolean, subtasks: Array, message: string }
 */
export const decomposeTask = async (task, recentSessions, userId) => {
  try {
    // Check if should decompose
    const decompositionCheck = shouldDecomposeTask(task, recentSessions);
    
    if (!decompositionCheck.shouldDecompose) {
      return {
        success: false,
        subtasks: [],
        message: 'Task does not meet decomposition criteria',
      };
    }

    // Generate subtasks
    const subtasks = generateSubtasks(task, decompositionCheck);

    // Save subtasks to Firestore
    const savedSubtasks = [];
    for (const subtask of subtasks) {
      const subtaskData = {
        ...subtask,
        userId,
        completed: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        postponedCount: 0,
        isSubtask: true,
        parentTaskId: task.id,
      };

      const docRef = await addDoc(collection(db, 'tasks'), subtaskData);
      savedSubtasks.push({
        id: docRef.id,
        ...subtaskData,
      });
    }

    // Mark parent task as decomposed
    await updateDoc(doc(db, 'tasks', task.id), {
      isDecomposed: true,
      decomposedAt: new Date().toISOString(),
      decompositionReason: decompositionCheck.reason,
      subtaskIds: savedSubtasks.map(s => s.id),
      updatedAt: new Date().toISOString(),
    });

    return {
      success: true,
      subtasks: savedSubtasks,
      message: `Task decomposed into ${savedSubtasks.length} subtasks`,
      reason: decompositionCheck.reason,
    };
  } catch (error) {
    console.error('Error decomposing task:', error);
    return {
      success: false,
      subtasks: [],
      message: 'Failed to decompose task',
      error: error.message,
    };
  }
};

/**
 * Check all tasks and suggest decomposition for eligible ones
 * 
 * @param {Array} tasks - All tasks
 * @param {Array} recentSessions - All recent sessions
 * @returns {Array} - Array of tasks that should be decomposed
 */
export const getTasksNeedingDecomposition = (tasks, recentSessions) => {
  return tasks
    .filter(task => !task.completed && !task.isDecomposed && !task.isSubtask)
    .map(task => {
      const check = shouldDecomposeTask(task, recentSessions);
      if (check.shouldDecompose) {
        return {
          task,
          reason: check.reason,
          trigger: check.trigger,
        };
      }
      return null;
    })
    .filter(Boolean);
};
