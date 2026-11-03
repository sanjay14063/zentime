/**
 * Data Models for ZenTime
 * 
 * Defines the structure for tasks, projects, and related entities.
 * Separates user-input data from AI-inferred metadata.
 */

import { normalizeRigidityLevel } from '../execution/scheduling/conflictPolicy.js';

/**
 * Task Data Model
 * 
 * User-visible fields:
 * - title: string (required)
 * - deadline: ISO string | null
 * - difficulty: 'low' | 'medium' | 'high'
 * - priority: number (1-5)
 * - estimatedDuration: number (minutes)
 * - actualDuration: number | null (minutes worked; null if never started)
 * - estimateSource: USER | KEYWORD_LIBRARY | CATEGORY_DEFAULT | PROJECT_DEFAULT | FALLBACK | UNKNOWN
 * - estimateConfidence: HIGH | MEDIUM | LOW
 * - scheduledStart: ISO string | null
 * - scheduledEnd: ISO string | null
 * - actualStart: ISO string | null
 * - actualEnd: ISO string | null
 * - estimationErrorMinutes: number | null (stored analytics: actual - estimated)
 * - status: 'pending' | 'scheduled' | 'active' | 'completed' | 'skipped'
 * - rawInput: string | null
 * - description: string (HTML, optional rich-text notes)
 * - subtasks: Subtask[] (embedded checklist items)
 * 
 * AI-inferred fields (hidden from user, calculated by Priority Engine):
 * - urgencyScore: number (0-100)
 * - procrastinationScore: number (0-100)
 * - cognitiveLoadScore: number (0-100)
 * - energyFitScore: number (0-100)
 * - priorityScore: number (0-100)
 * - averagePomodorosRequired: number
 * - completionSuccessRate: number (0-1)
 * 
 * Metadata:
 * - userId: string
 * - completed: boolean
 * - completedAt: ISO string | null
 * - createdAt: ISO string
 * - updatedAt: ISO string
 * - postponedCount: number (tracks how many times task was postponed)
 * - lastPostponedAt: ISO string | null
 */
export const TaskSchema = {
  // User input
  title: '',
  priority: 3,
  difficulty: 'medium',
  estimatedDuration: 60,
  actualDuration: null,
  estimateSource: null,
  estimateConfidence: null,
  scheduledStart: null,
  scheduledEnd: null,
  actualStart: null,
  actualEnd: null,
  estimationErrorMinutes: null,
  deadline: null,
  status: 'pending',
  rawInput: null,
  description: '',
  subtasks: [],
  
  // AI-inferred (hidden)
  urgencyScore: 0,
  procrastinationScore: 0,
  cognitiveLoadScore: 0,
  energyFitScore: 0,
  priorityScore: 0,
  averagePomodorosRequired: 0,
  completionSuccessRate: 0.5,
  
  // Metadata
  userId: '',
  completed: false,
  completedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  postponedCount: 0,
  lastPostponedAt: null,
};

/**
 * Project Data Model
 * 
 * User-visible fields:
 * - name: string (required)
 * - outcome: string (what success looks like)
 * 
 * AI-inferred fields:
 * - completionVelocity: number (tasks completed per week)
 * - stalledStatus: boolean (project has no activity in last 7 days)
 * - averageTaskPriority: number (average priority of tasks in project)
 * 
 * Metadata:
 * - userId: string
 * - createdAt: ISO string
 * - updatedAt: ISO string
 * - taskIds: string[] (references to tasks)
 */
export const ProjectSchema = {
  name: '',
  outcome: '',
  /** @type {'independent' | 'sequential'} */
  executionMode: 'independent',

  // AI-inferred
  completionVelocity: 0,
  stalledStatus: false,
  averageTaskPriority: 0,

  // Metadata
  userId: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  taskIds: [],
};

/**
 * Pomodoro Session Data Model
 * 
 * Tracks execution data for learning and adaptation:
 * - taskId: string
 * - duration: number (minutes)
 * - completed: boolean (did user complete planned work)
 * - perceivedDifficulty: 'easier' | 'as_expected' | 'harder'
 * - energyLevel: 'low' | 'medium' | 'high'
 * - interrupted: boolean
 * - createdAt: ISO string
 */
export const PomodoroSessionSchema = {
  taskId: '',
  duration: 25,
  completed: false,
  perceivedDifficulty: 'as_expected',
  energyLevel: 'medium',
  interrupted: false,
  createdAt: new Date().toISOString(),
};

/**
 * Energy Check-in Data Model
 * 
 * Simple energy tracking:
 * - level: 'low' | 'medium' | 'high'
 * - timestamp: ISO string
 * - userId: string
 */
export const EnergyCheckInSchema = {
  level: 'medium',
  timestamp: new Date().toISOString(),
  userId: '',
};

/**
 * Weekly Review Data Model
 * 
 * Stores weekly insights and strategic decisions:
 * - weekStart: ISO string
 * - insights: string[] (max 5)
 * - strategicQuestion: string (user's answer to "What matters most next week?")
 * - priorityWeights: object (adjusted weights for priority engine)
 * - createdAt: ISO string
 */
export const WeeklyReviewSchema = {
  weekStart: '',
  insights: [],
  strategicQuestion: '',
  priorityWeights: {
    deadlineProximity: 1.0,
    personalImportance: 1.0,
    projectImportance: 1.0,
    postponementFrequency: 1.0,
    effortVsTime: 1.0,
    energyCompatibility: 1.0,
  },
  createdAt: new Date().toISOString(),
};

/**
 * Helper function to create a new task with defaults
 */
export const createTask = (userInput, userId) => {
  return {
    ...TaskSchema,
    ...userInput,
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

/**
 * Recurring Anchor Data Model
 * 
 * For immovable commitments (school/work, sports/gym, commute, meals, sleep)
 * 
 * User-visible fields:
 * - title: string (e.g., "Work", "Gym", "Sleep")
 * - type: 'work' | 'school' | 'sports' | 'gym' | 'commute' | 'meal' | 'sleep' | 'other'
 * - startTime: string (HH:mm format, e.g., "09:00")
 * - endTime: string (HH:mm format, e.g., "17:00")
 * - daysOfWeek: number[] (0=Sunday, 1=Monday, ..., 6=Saturday)
 * - rigidityLevel: 'hard' | 'preferred' | 'soft'
 *   hard = cannot move (default)
 *   preferred = keep this time if possible
 *   soft = must stay on the calendar but time can move
 * 
 * Metadata:
 * - userId: string
 * - createdAt: ISO string
 * - updatedAt: ISO string
 */
export const RecurringAnchorSchema = {
  title: '',
  type: 'other',
  startTime: '09:00',
  endTime: '17:00',
  startMinutes: 540,
  endMinutes: 1020,
  durationMinutes: 480,
  daysOfWeek: [1, 2, 3, 4, 5], // Monday-Friday by default
  rigidityLevel: 'hard',
  userId: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

/**
 * One-off Event Data Model
 * 
 * For temporary commitments (exams, appointments, travel)
 * 
 * User-visible fields:
 * - title: string
 * - description: string (optional)
 * - start: ISO string (date + time)
 * - end: ISO string (date + time)
 * - type: 'exam' | 'appointment' | 'travel' | 'meeting' | 'other'
 * 
 * Metadata:
 * - userId: string
 * - createdAt: ISO string
 * - updatedAt: ISO string
 */
export const OneOffEventSchema = {
  title: '',
  description: '',
  start: new Date().toISOString(),
  end: new Date().toISOString(),
  type: 'other',
  userId: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

/**
 * Daily Plan Data Model
 * 
 * Generated execution plan for a specific day
 * 
 * User-visible fields:
 * - date: ISO string (date only, no time)
 * - committed: boolean (user has committed to this plan)
 * - committedAt: ISO string | null
 * 
 * Generated fields:
 * - focusBlocks: Array of { taskId, startTime, endTime, duration, type, priorityScore }
 * - bufferBlocks: Array of { startTime, endTime, duration }
 * - recoveryBlocks: Array of { startTime, endTime, duration }
 * - cognitiveLoadScore: number (0-100, calculated daily load)
 * - warnings: string[] (burnout warnings, overload alerts)
 * - tradeoffs: string[] (explicit tradeoffs made)
 * 
 * Execution tracking:
 * - completedBlocks: string[] (IDs of completed focus blocks)
 * - missedBlocks: string[] (IDs of missed focus blocks)
 * - actualStartTimes: Map<blockId, ISO string>
 * - actualEndTimes: Map<blockId, ISO string>
 * 
 * Metadata:
 * - userId: string
 * - createdAt: ISO string
 * - updatedAt: ISO string
 * - regeneratedAt: ISO string | null (when plan was last regenerated)
 */
export const DailyPlanSchema = {
  date: new Date().toISOString().split('T')[0],
  committed: false,
  committedAt: null,
  
  // Generated
  focusBlocks: [],
  bufferBlocks: [],
  recoveryBlocks: [],
  cognitiveLoadScore: 0,
  warnings: [],
  tradeoffs: [],
  
  // Execution tracking
  completedBlocks: [],
  missedBlocks: [],
  actualStartTimes: {},
  actualEndTimes: {},
  
  // Metadata
  userId: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  regeneratedAt: null,
};

/**
 * Energy Profile Data Model
 * 
 * Historical energy patterns (not mood tracking)
 * Used to match task difficulty to energy windows
 * 
 * Fields:
 * - dayOfWeek: string ('monday', 'tuesday', etc.)
 * - startTime: string (HH:mm)
 * - endTime: string (HH:mm)
 * - averageEnergy: 'low' | 'medium' | 'high' (calculated from check-ins)
 * - sampleSize: number (how many check-ins contributed)
 * 
 * Metadata:
 * - userId: string
 * - createdAt: ISO string
 * - updatedAt: ISO string
 */
export const EnergyProfileSchema = {
  dayOfWeek: 'monday',
  startTime: '09:00',
  endTime: '12:00',
  averageEnergy: 'medium',
  sampleSize: 0,
  userId: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

/**
 * Helper function to create a new project with defaults
 */
export const createProject = (userInput, userId) => {
  return {
    ...ProjectSchema,
    ...userInput,
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

/**
 * Helper function to create a new recurring anchor
 */
const IMMUTABLE_RECORD_FIELDS = new Set(['id', 'userId', 'createdAt']);

/**
 * Drop identity and creation fields so an edit can never rewrite them.
 * @param {Record<string, unknown>} fields
 */
export const withoutImmutableRecordFields = (fields = {}) => Object.fromEntries(
  Object.entries(fields).filter(([key]) => !IMMUTABLE_RECORD_FIELDS.has(key)),
);

const clockTimeToMinutes = (value) => {
  const [h, m] = String(value || '00:00').split(':').map(Number);
  return (h * 60) + (m || 0);
};

/**
 * Fields for editing an existing recurring anchor. Keeps `createdAt`, stamps `updatedAt`.
 */
export const buildRecurringAnchorUpdate = (userInput, now = new Date()) => {
  const fields = withoutImmutableRecordFields(userInput);
  const startMinutes = Number(fields.startMinutes ?? clockTimeToMinutes(fields.startTime));
  const endMinutes = Number(fields.endMinutes ?? clockTimeToMinutes(fields.endTime));
  return {
    ...fields,
    startMinutes,
    endMinutes,
    durationMinutes: Number(fields.durationMinutes ?? Math.max(0, endMinutes - startMinutes)),
    rigidityLevel: normalizeRigidityLevel(fields.rigidityLevel),
    updatedAt: now.toISOString(),
  };
};

/**
 * Fields for editing an existing one-off event. Keeps `createdAt`, stamps `updatedAt`.
 */
export const buildOneOffEventUpdate = (userInput, now = new Date()) => ({
  ...withoutImmutableRecordFields(userInput),
  updatedAt: now.toISOString(),
});

export const createRecurringAnchor = (userInput, userId) => {
  const startMinutes = Number(userInput.startMinutes ?? clockTimeToMinutes(userInput.startTime));
  const endMinutes = Number(userInput.endMinutes ?? clockTimeToMinutes(userInput.endTime));
  return {
    ...RecurringAnchorSchema,
    ...userInput,
    startMinutes,
    endMinutes,
    durationMinutes: Number(userInput.durationMinutes ?? Math.max(0, endMinutes - startMinutes)),
    rigidityLevel: normalizeRigidityLevel(userInput.rigidityLevel),
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

/**
 * Helper function to create a new one-off event
 */
export const createOneOffEvent = (userInput, userId) => {
  return {
    ...OneOffEventSchema,
    ...userInput,
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

/**
 * Helper function to create a new daily plan
 */
export const createDailyPlan = (userInput, userId) => {
  return {
    ...DailyPlanSchema,
    ...userInput,
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

