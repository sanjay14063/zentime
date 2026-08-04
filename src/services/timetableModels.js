/**
 * Timetable Data Models
 * 
 * Represents time-based calendar events, not tasks.
 * Compatible with Google Calendar API structure.
 * 
 * Core principle: Timetable blocks represent time allocations.
 * Tasks may be linked but are separate entities.
 */

/**
 * Timetable Block (Event) Schema
 * 
 * Represents a scheduled time block in the calendar.
 * 
 * Required fields:
 * - id: string (Firestore document ID)
 * - title: string
 * - startTime: number (minutes since midnight, 0-1440)
 * - endTime: number (minutes since midnight, 0-1440)
 * - day: number (0=Sunday, 1=Monday, ..., 6=Saturday)
 * - category: string (e.g., 'study', 'school', 'break', 'workout', 'work', 'other')
 * 
 * Optional fields:
 * - recurrenceRule: RecurrenceRule object (see below)
 * - linkedTaskId: string (reference to task, if any)
 * - description: string
 * - color: string (hex color code)
 * - userId: string
 * 
 * Metadata:
 * - createdAt: ISO string
 * - updatedAt: ISO string
 * - isRecurring: boolean (derived from recurrenceRule)
 */
export const TimetableBlockSchema = {
  id: '',
  taskId: null,
  name: '',
  startMinutes: 540, // 9:00 AM in minutes
  endMinutes: 1020, // 5:00 PM in minutes
  duration: 480,
  priority: 3,
  difficulty: 'medium',
  type: 'scheduled',
  day: 1, // Monday
  category: 'other',
  recurrenceRule: null,
  description: '',
  color: '#7c3aed',
  userId: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

/**
 * Recurrence Rule Schema
 * 
 * Compatible with RRULE-like structure for future Google Calendar sync.
 * 
 * Types:
 * - 'daily': Every day
 * - 'weekly': Specific days of week
 * - 'custom': Custom pattern (future expansion)
 * 
 * For 'weekly':
 * - daysOfWeek: number[] (0=Sunday, 1=Monday, ..., 6=Saturday)
 * 
 * For 'custom':
 * - pattern: string (future: RRULE string)
 */
export const RecurrenceRuleSchema = {
  type: 'weekly', // 'daily' | 'weekly' | 'custom'
  daysOfWeek: [1, 2, 3, 4, 5], // For weekly type
  pattern: null, // For custom type (future)
  endDate: null, // ISO string, null = no end
  occurrenceCount: null, // number, null = infinite
};

/**
 * Helper: Convert minutes to time string (HH:mm)
 */
export const minutesToTimeString = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
};

/**
 * Helper: Convert time string (HH:mm) to minutes
 */
export const timeStringToMinutes = (timeString) => {
  const [hours, minutes] = timeString.split(':').map(Number);
  return hours * 60 + (minutes || 0);
};

/**
 * Helper: Get day name from day number
 */
export const getDayName = (dayNumber) => {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[dayNumber];
};

/**
 * Helper: Get day abbreviation
 */
export const getDayAbbr = (dayNumber) => {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days[dayNumber];
};

/**
 * Generate occurrences for a recurring block
 * 
 * @param {Object} block - Timetable block with recurrenceRule
 * @param {Date} weekStart - Start of week to generate occurrences for (Monday)
 * @returns {Array} - Array of block occurrences for the week
 */
export const generateRecurringOccurrences = (block, weekStart) => {
  if (!block.recurrenceRule) {
    // For non-recurring blocks, check if they fall in this week
    const blockDay = block.day; // 0=Sunday, 1=Monday, ..., 6=Saturday
    const weekStartDay = weekStart.getDay(); // Should be 1 (Monday)
    
    // Calculate if this block's day falls within the week
    let dayOffset = 0;
    if (weekStartDay === 1) {
      // Week starts on Monday (day 1)
      dayOffset = blockDay === 0 ? 6 : blockDay - 1; // Sunday = day 6, Monday = day 0
    } else {
      dayOffset = (blockDay - weekStartDay + 7) % 7;
    }
    
    if (dayOffset >= 0 && dayOffset < 7) {
      const date = new Date(weekStart);
      date.setDate(date.getDate() + dayOffset);
      return [{
        ...block,
        day: date.getDay(), // Actual day of week (0-6)
      }];
    }
    return [];
  }

  const occurrences = [];
  const rule = block.recurrenceRule;

  // Generate occurrences for the week (7 days starting from weekStart)
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + dayOffset);
    const dayOfWeek = date.getDay(); // 0=Sunday, 1=Monday, ..., 6=Saturday

    let shouldInclude = false;

    if (rule.type === 'daily') {
      shouldInclude = true;
    } else if (rule.type === 'weekly') {
      // rule.daysOfWeek should contain day numbers (0-6)
      shouldInclude = rule.daysOfWeek.includes(dayOfWeek);
    } else if (rule.type === 'custom') {
      // Future: Parse RRULE pattern
      shouldInclude = false;
    }

    if (shouldInclude) {
      occurrences.push({
        ...block,
        id: `${block.id}_${dayOffset}`, // Unique ID for occurrence
        day: dayOfWeek, // 0-6 format
        isOccurrence: true,
        parentBlockId: block.id,
      });
    }
  }

  return occurrences;
};

/**
 * Create a new timetable block
 */
export const createTimetableBlock = (userInput, userId) => {
  const startMinutes = Number(userInput.startMinutes ?? userInput.startTime ?? TimetableBlockSchema.startMinutes);
  const endMinutes = Number(userInput.endMinutes ?? userInput.endTime ?? TimetableBlockSchema.endMinutes);
  return {
    ...TimetableBlockSchema,
    ...userInput,
    startMinutes,
    endMinutes,
    duration: Math.max(0, endMinutes - startMinutes),
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isRecurring: !!userInput.recurrenceRule,
  };
};

/**
 * Calculate overlapping blocks and assign columns for side-by-side rendering
 * 
 * @param {Array} blocks - Array of timetable blocks for a day
 * @returns {Array} - Blocks with assigned column and totalColumns properties
 */
export const calculateBlockLayout = (blocks) => {
  if (blocks.length === 0) return [];

  const getStart = (block) => Number(block.startMinutes ?? block.startTime ?? 0);
  const getEnd = (block) => Number(block.endMinutes ?? block.endTime ?? 0);
  const getKey = (block) => block.id || `${block.name}-${getStart(block)}-${getEnd(block)}`;

  const overlaps = (a, b) => getStart(a) < getEnd(b) && getEnd(a) > getStart(b);

  const sortedBlocks = [...blocks].sort((a, b) => getStart(a) - getStart(b) || getEnd(a) - getEnd(b));

  // Group into overlap clusters
  const clusters = [];
  let currentCluster = [];
  let clusterEnd = -Infinity;

  sortedBlocks.forEach((block) => {
    const start = getStart(block);
    const end = getEnd(block);
    if (currentCluster.length === 0 || start < clusterEnd) {
      currentCluster.push(block);
      clusterEnd = Math.max(clusterEnd, end);
    } else {
      clusters.push(currentCluster);
      currentCluster = [block];
      clusterEnd = end;
    }
  });
  if (currentCluster.length) clusters.push(currentCluster);

  const layoutMap = new Map();

  clusters.forEach((cluster) => {
    if (cluster.length === 1) {
      layoutMap.set(getKey(cluster[0]), { column: 0, totalColumns: 1 });
      return;
    }

    const columns = [];
    const blockColumns = new Map();

    cluster.forEach((block) => {
      let placed = false;
      for (let colIndex = 0; colIndex < columns.length; colIndex++) {
        const hasOverlap = columns[colIndex].some((existing) => overlaps(block, existing));
        if (!hasOverlap) {
          columns[colIndex].push(block);
          blockColumns.set(getKey(block), colIndex);
          placed = true;
          break;
        }
      }
      if (!placed) {
        columns.push([block]);
        blockColumns.set(getKey(block), columns.length - 1);
      }
    });

    const totalColumns = columns.length;
    cluster.forEach((block) => {
      layoutMap.set(getKey(block), {
        column: blockColumns.get(getKey(block)) ?? 0,
        totalColumns,
      });
    });
  });

  return sortedBlocks.map((block) => ({
    ...block,
    ...(layoutMap.get(getKey(block)) || { column: 0, totalColumns: 1 }),
  }));
};
