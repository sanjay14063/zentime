const functions = require("firebase-functions");
const admin = require("firebase-admin");

admin.initializeApp();

exports.test = functions.https.onRequest((req, res) => {
  res.json({ status: "working" });
});

const MINUTES_IN_DAY = 24 * 60;
const MAX_CHUNK_MINUTES = 60;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const parseTimeToMinutes = (value, fallback) => {
  if (!value || typeof value !== "string" || !value.includes(":")) return fallback;
  const [hours, minutes] = value.split(":").map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return fallback;
  return clamp((hours * 60) + minutes, 0, MINUTES_IN_DAY);
};

const formatMinutes = (totalMinutes) => {
  const normalized = clamp(Math.floor(totalMinutes), 0, MINUTES_IN_DAY);
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

const toMinuteRange = (range) => {
  if (!range) return null;
  if (typeof range.start === "string" && typeof range.end === "string") {
    const start = parseTimeToMinutes(range.start, null);
    const end = parseTimeToMinutes(range.end, null);
    if (start === null || end === null || end <= start) return null;
    return { start, end };
  }
  if (range.start && range.end) {
    const startDate = new Date(range.start);
    const endDate = new Date(range.end);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return null;
    const start = (startDate.getHours() * 60) + startDate.getMinutes();
    const end = (endDate.getHours() * 60) + endDate.getMinutes();
    if (end <= start) return null;
    return { start, end };
  }
  return null;
};

const mergeRanges = (ranges) => {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  if (sorted.length === 0) return [];
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
};

const invertRanges = (start, end, blockedRanges) => {
  const clipped = blockedRanges
    .map((range) => ({ start: clamp(range.start, start, end), end: clamp(range.end, start, end) }))
    .filter((range) => range.end > range.start);
  const merged = mergeRanges(clipped);
  const windows = [];
  let cursor = start;
  merged.forEach((range) => {
    if (range.start > cursor) windows.push({ start: cursor, end: range.start });
    cursor = Math.max(cursor, range.end);
  });
  if (cursor < end) windows.push({ start: cursor, end });
  return windows;
};

const parsePeakHours = (peakHours = []) => {
  const ranges = [];
  peakHours.forEach((item) => {
    if (typeof item === "string" && item.includes("-")) {
      const [start, end] = item.split("-");
      const parsed = toMinuteRange({ start, end });
      if (parsed) ranges.push(parsed);
      return;
    }
    if (typeof item === "number") {
      const start = clamp(item * 60, 0, MINUTES_IN_DAY);
      ranges.push({ start, end: clamp(start + 60, 0, MINUTES_IN_DAY) });
    }
    if (item && typeof item === "object") {
      const parsed = toMinuteRange(item);
      if (parsed) ranges.push(parsed);
    }
  });
  return mergeRanges(ranges);
};

const getUrgency = (deadline) => {
  if (!deadline) return 25;
  const now = new Date();
  const deadlineDate = new Date(deadline);
  if (Number.isNaN(deadlineDate.getTime())) return 25;
  const dayDiff = (deadlineDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  if (dayDiff <= 0) return 100;
  if (dayDiff <= 1) return 95;
  if (dayDiff <= 2) return 85;
  if (dayDiff <= 4) return 70;
  if (dayDiff <= 7) return 55;
  return clamp(45 - (dayDiff * 1.5), 15, 45);
};

const overlapMinutes = (rangeA, rangeB) => Math.max(0, Math.min(rangeA.end, rangeB.end) - Math.max(rangeA.start, rangeB.start));

exports.generateTimetable = functions.https.onRequest(async (req, res) => {
  try {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      return res.status(204).send("");
    }

    const { tasks, constraints = {}, energyProfile = {} } = req.body || {};

    if (!tasks || !Array.isArray(tasks)) {
      return res.status(400).json({ error: "No tasks provided" });
    }

    const startLimit = parseTimeToMinutes(constraints.startTime || "08:00", 8 * 60);
    const endLimit = parseTimeToMinutes(constraints.endTime || "20:00", 20 * 60);
    if (endLimit <= startLimit) {
      return res.status(400).json({ error: "Invalid time window in constraints" });
    }

    const blockedTimeRanges = Array.isArray(constraints.blockedTimes) ?
      constraints.blockedTimes.map(toMinuteRange).filter(Boolean) :
      [];
    const availableWindows = invertRanges(startLimit, endLimit, blockedTimeRanges);
    const peakRanges = parsePeakHours(energyProfile.peakHours || []);

    const normalizedTasks = tasks.map((task) => {
      const priority = clamp(Number(task.priority ?? 5), 1, 10);
      const difficulty = clamp(Number(task.difficulty ?? 5), 1, 10);
      const duration = Math.max(15, Number(task.duration || 60));
      const urgency = getUrgency(task.deadline);
      const score = (priority * 0.5) + (difficulty * 0.2) + (urgency * 0.3);
      return {
        ...task,
        name: task.name || "Untitled task",
        priority,
        difficulty,
        duration,
        urgency,
        score: Number(score.toFixed(2)),
      };
    }).sort((a, b) => b.score - a.score);

    const taskChunks = normalizedTasks.flatMap((task) => {
      const chunkCount = Math.ceil(task.duration / MAX_CHUNK_MINUTES);
      const chunks = [];
      let remaining = task.duration;
      for (let i = 0; i < chunkCount; i += 1) {
        const chunkDuration = Math.min(MAX_CHUNK_MINUTES, remaining);
        remaining -= chunkDuration;
        chunks.push({
          taskName: task.name,
          duration: chunkDuration,
          score: task.score,
          difficulty: task.difficulty,
          urgency: task.urgency,
          priority: task.priority,
          taskRef: task,
          isLastChunk: i === chunkCount - 1,
        });
      }
      return chunks;
    });

    const mutableWindows = availableWindows.map((w) => ({ ...w }));
    const timetable = [];
    const unscheduled = [];
    const scheduledTaskNames = [];
    const unscheduledByTask = new Map();

    const consumeWindow = (windowIndex, usedStart, usedEnd) => {
      const window = mutableWindows[windowIndex];
      const nextWindows = [];
      if (usedStart > window.start) nextWindows.push({ start: window.start, end: usedStart });
      if (usedEnd < window.end) nextWindows.push({ start: usedEnd, end: window.end });
      mutableWindows.splice(windowIndex, 1, ...nextWindows);
    };

    const insertBreakAfter = (workEnd) => {
      for (let i = 0; i < mutableWindows.length; i += 1) {
        const window = mutableWindows[i];
        if (window.start > workEnd + 10) continue;
        if (window.end <= workEnd) continue;
        const breakStart = Math.max(window.start, workEnd);
        const maxBreak = Math.min(10, window.end - breakStart);
        const breakDuration = maxBreak >= 10 ? 10 : maxBreak >= 5 ? 5 : 0;
        if (breakDuration === 0) return;
        const breakEnd = breakStart + breakDuration;
        timetable.push({
          id: `break-${breakStart}-${breakEnd}`,
          taskId: null,
          name: "Break",
          startMinutes: breakStart,
          endMinutes: breakEnd,
          duration: breakEnd - breakStart,
          priority: 0,
          difficulty: "low",
          type: "unscheduled",
        });
        consumeWindow(i, breakStart, breakEnd);
        return;
      }
    };

    taskChunks.forEach((chunk) => {
      let bestIndex = -1;
      let bestStart = null;
      let bestEnergyScore = -1;

      for (let i = 0; i < mutableWindows.length; i += 1) {
        const window = mutableWindows[i];
        if ((window.end - window.start) < chunk.duration) continue;
        const proposed = { start: window.start, end: window.start + chunk.duration };
        const energyScore = peakRanges.reduce((sum, peakRange) => sum + overlapMinutes(proposed, peakRange), 0);
        const shouldPreferPeak = chunk.difficulty >= 7 && peakRanges.length > 0;
        if (!shouldPreferPeak && bestIndex === -1) {
          bestIndex = i;
          bestStart = window.start;
          break;
        }
        if (shouldPreferPeak) {
          if (energyScore > bestEnergyScore) {
            bestEnergyScore = energyScore;
            bestIndex = i;
            bestStart = window.start;
          }
        }
      }

      if (bestIndex === -1 || bestStart === null) {
        const previous = unscheduledByTask.get(chunk.taskName) || {
          ...chunk.taskRef,
          remainingDuration: 0,
        };
        previous.remainingDuration += chunk.duration;
        unscheduledByTask.set(chunk.taskName, previous);
        return;
      }

      const start = bestStart;
      const end = start + chunk.duration;
      timetable.push({
        id: `${chunk.taskName}-${start}-${end}`,
        taskId: chunk.taskRef.taskId || null,
        name: chunk.taskName,
        startMinutes: start,
        endMinutes: end,
        duration: end - start,
        priority: chunk.priority,
        difficulty: chunk.difficulty,
        type: "scheduled",
      });
      consumeWindow(bestIndex, start, end);
      scheduledTaskNames.push(chunk.taskName);

      if (!chunk.isLastChunk) {
        insertBreakAfter(end);
      }
    });

    normalizedTasks.forEach((task) => {
      if (unscheduledByTask.has(task.name)) {
        const unscheduledTask = unscheduledByTask.get(task.name);
        const reason = task.score < 45 ?
          "Low priority" :
          unscheduledTask.remainingDuration > (endLimit - startLimit) / 2 ?
            "Better scheduled another day" :
            "Exceeds available time";
        unscheduled.push({
          id: `unscheduled-${task.name}`,
          taskId: task.taskId || null,
          name: task.name,
          startMinutes: null,
          endMinutes: null,
          duration: task.duration,
          priority: task.priority,
          difficulty: task.difficulty,
          deadline: task.deadline || null,
          score: task.score,
          remainingDuration: unscheduledTask.remainingDuration,
          reason,
          type: "unscheduled",
        });
      }
    });

    timetable.sort((a, b) => a.startMinutes - b.startMinutes);
    const focusOrder = [...new Set(scheduledTaskNames)];
    const overload = unscheduled.length > 0;
    const recommendation = overload ?
      "Trim low-priority tasks or expand your available window. Keep only focus-critical tasks today." :
      "Plan is balanced. Start with the first block and follow breaks to sustain energy.";

    res.json({
      timetable,
      unscheduled,
      strategy: {
        focusOrder,
        overload,
        recommendation,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
