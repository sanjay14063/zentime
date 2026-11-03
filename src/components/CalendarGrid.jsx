/**
 * Calendar Grid — week view with strict time-based block sizing
 */

import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import { format, addDays } from 'date-fns';
import { minutesToTimeString, formatDisplayTimeRange, getDayAbbr } from '../services/timetableModels';
import {
  aggregateVisibleExecutionRange,
  getExecutionWindowForDay,
} from '../execution/input/deriveExecutionWindow.js';
import { isSleepBlock } from '../execution/adapters/blockSemantics.js';
import {
  auditCalendarBlocks,
  blockSizeTier,
  CALENDAR_MINUTE_HEIGHT_PX,
  computeBlockGeometry,
  formatBlockDuration,
  isRecoveryBlock,
  validateBlockTimes,
} from '../services/calendarBlockLayout';
import {
  getProjectAccentStyle,
  getProjectBlockStyle,
  resolveBlockProjectColor,
} from '../services/projectColor';
import './CalendarGrid.css';

const DEFAULT_TIME_START = 360;
const DEFAULT_TIME_END = 1380;
const FULL_DAY_START = 0;
const FULL_DAY_END = 1440;
const GRID_INTERVAL = 60;
const HEADER_HEIGHT = 40;
const COLUMN_GAP = 1;
const BLOCK_INSET = 2;
const FULL_DAY_MINUTE_HEIGHT = CALENDAR_MINUTE_HEIGHT_PX;

/**
 * @param {Record<string, unknown>} block
 */
function isMorningBufferBlock(block) {
  return String(block.category ?? '').toLowerCase() === 'morning_buffer';
}

/**
 * @param {Record<string, unknown>} block
 */
function isWindDownBlock(block) {
  return String(block.category ?? '').toLowerCase() === 'wind_down';
}

/**
 * @param {Record<string, unknown>} block
 */
function isBufferBlock(block) {
  return isMorningBufferBlock(block) || isWindDownBlock(block);
}

function shouldHideSleepBlock(block, showFullDay) {
  if (showFullDay) return false;
  return isSleepBlock(block);
}

/**
 * @param {Record<number, unknown[]>} blocksByDay
 * @param {Record<string, { sleepStart?: number, wakeTime?: number }>|null} executionWindowsByDay
 * @param {import('date-fns').Date} weekStart
 */
function buildSleepIndicator(blocksByDay, executionWindowsByDay, weekStart) {
  if (executionWindowsByDay) {
    for (let i = 0; i < 7; i += 1) {
      const date = addDays(weekStart, i);
      const dateKey = format(date, 'yyyy-MM-dd');
      const window = getExecutionWindowForDay(executionWindowsByDay, dateKey);
      if (window?.sleepStart != null && window?.wakeTime != null) {
        const sleepStart = minutesToTimeString(window.sleepStart);
        const wake = minutesToTimeString(window.wakeTime);
        return `Sleep protected · ${sleepStart}–${wake}`;
      }
    }
  }

  for (const dayBlocks of Object.values(blocksByDay ?? {})) {
    for (const block of dayBlocks ?? []) {
      if (!isSleepBlock(block)) continue;
      const start = minutesToTimeString(Number(block.startMinutes ?? 0));
      const end = minutesToTimeString(Number(block.endMinutes ?? 0));
      if (block.continuedFromPreviousDay) {
        return `Sleep protected · until ${end}`;
      }
      if (block.continuesNextDay) {
        return `Sleep protected · ${start}–08:00`;
      }
      return `Sleep protected · ${start}–${end}`;
    }
  }

  return null;
}

/**
 * Sleep and buffer blocks should not expand the visible timetable range.
 *
 * @param {Record<string, unknown>} block
 */
function shouldExcludeFromRange(block) {
  if (isBufferBlock(block)) return true;
  const category = String(block.category ?? '').toLowerCase();
  if (category === 'sleep') return true;
  if (block.continuedFromPreviousDay && Number(block.startMinutes) === 0) return true;
  const title = String(block.name ?? block.title ?? '').trim().toLowerCase();
  if (title === 'sleep' || title.startsWith('sleep (cont.)')) return true;
  return false;
}

/**
 * @param {Record<number, unknown[]>} blocksByDay
 * @param {number} fallbackStart
 * @param {number} fallbackEnd
 */
function rangeFromBlocks(blocksByDay, fallbackStart, fallbackEnd) {
  let earliest = fallbackStart;
  let latest = fallbackEnd;

  Object.values(blocksByDay ?? {}).forEach((dayBlocks) => {
    (dayBlocks ?? []).forEach((block) => {
      if (shouldExcludeFromRange(block)) return;
      const start = Number(block.startMinutes ?? block.startTime);
      const end = Number(block.endMinutes ?? block.endTime);
      if (Number.isFinite(start)) earliest = Math.min(earliest, start);
      if (Number.isFinite(end)) latest = Math.max(latest, end);
    });
  });

  return [
    Math.max(0, Math.floor(earliest / GRID_INTERVAL) * GRID_INTERVAL),
    Math.min(1440, Math.ceil(latest / GRID_INTERVAL) * GRID_INTERVAL),
  ];
}

const CalendarGrid = ({
  weekStart,
  onCellClick,
  onCellDrag,
  blocksByDay,
  onBlockClick,
  onBlockDrag,
  onBlockResize,
  showFullDay = true,
  executionWindowsByDay = null,
  projects = null,
  tasksById = null,
}) => {
  const [dragging, setDragging] = useState(null);
  const [resizing, setResizing] = useState(null);
  const shellRef = useRef(null);
  const bodyRef = useRef(null);
  const [fillMinuteHeight, setFillMinuteHeight] = useState(FULL_DAY_MINUTE_HEIGHT);

  const executionRange = useMemo(
    () => aggregateVisibleExecutionRange(executionWindowsByDay),
    [executionWindowsByDay],
  );

  const sleepIndicator = useMemo(
    () => (showFullDay ? null : buildSleepIndicator(blocksByDay, executionWindowsByDay, weekStart)),
    [blocksByDay, executionWindowsByDay, weekStart, showFullDay],
  );

  const visibleBlocksForDay = useCallback((dayBlocks) => (
    (dayBlocks ?? []).filter((block) => {
      if (validateBlockTimes(block).length > 0) return false;
      if (shouldHideSleepBlock(block, showFullDay)) return false;
      return true;
    })
  ), [showFullDay]);

  const useExecutionWindowView = !showFullDay && executionRange != null;

  const [TIME_START, TIME_END] = useMemo(() => {
    if (useExecutionWindowView && executionRange) {
      return [
        Math.max(0, Math.floor(executionRange.startMinutes / GRID_INTERVAL) * GRID_INTERVAL),
        Math.min(1440, Math.ceil(executionRange.endMinutes / GRID_INTERVAL) * GRID_INTERVAL),
      ];
    }

    if (showFullDay) {
      return rangeFromBlocks(blocksByDay, FULL_DAY_START, FULL_DAY_END);
    }

    return rangeFromBlocks(blocksByDay, DEFAULT_TIME_START, DEFAULT_TIME_END);
  }, [blocksByDay, showFullDay, useExecutionWindowView, executionRange]);

  const timeSpanMinutes = Math.max(GRID_INTERVAL, TIME_END - TIME_START);

  const estimateFillMinuteHeight = useCallback(() => {
    if (typeof window === 'undefined') return FULL_DAY_MINUTE_HEIGHT;
    const estimatedBody = Math.max(400, window.innerHeight - 320) - HEADER_HEIGHT;
    if (estimatedBody <= 0 || timeSpanMinutes <= 0) return FULL_DAY_MINUTE_HEIGHT;
    return estimatedBody / timeSpanMinutes;
  }, [timeSpanMinutes]);

  useEffect(() => {
    if (!useExecutionWindowView) {
      setFillMinuteHeight(FULL_DAY_MINUTE_HEIGHT);
      return undefined;
    }

    setFillMinuteHeight(estimateFillMinuteHeight());

    const body = bodyRef.current;
    if (!body) return undefined;

    const updateHeight = () => {
      let availableBody = body.clientHeight - HEADER_HEIGHT;

      if (availableBody <= 0) {
        const shell = shellRef.current;
        const indicatorEl = shell?.querySelector('.calendar-grid__sleep-indicator');
        const indicatorHeight = indicatorEl?.getBoundingClientRect().height ?? 0;
        const shellBody = (shell?.clientHeight ?? 0) - indicatorHeight - HEADER_HEIGHT;
        if (shellBody > 0) availableBody = shellBody;
      }

      if (availableBody <= 0 && typeof window !== 'undefined') {
        availableBody = Math.max(400, window.innerHeight - 320) - HEADER_HEIGHT;
      }

      if (availableBody <= 0 || timeSpanMinutes <= 0) return;

      const next = availableBody / timeSpanMinutes;
      setFillMinuteHeight((prev) => (Math.abs(prev - next) < 0.01 ? prev : next));
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(body);
    if (shellRef.current) observer.observe(shellRef.current);
    return () => observer.disconnect();
  }, [useExecutionWindowView, timeSpanMinutes, estimateFillMinuteHeight]);

  const minuteHeightPx = useExecutionWindowView ? fillMinuteHeight : FULL_DAY_MINUTE_HEIGHT;
  const gridBodyHeight = timeSpanMinutes * minuteHeightPx;
  const gridHeight = HEADER_HEIGHT + gridBodyHeight;

  const visibleBlocksByDay = useMemo(() => {
    /** @type {Record<number, Record<string, unknown>[]>} */
    const result = {};
    Object.entries(blocksByDay ?? {}).forEach(([day, dayBlocks]) => {
      result[Number(day)] = visibleBlocksForDay(dayBlocks);
    });
    return result;
  }, [blocksByDay, visibleBlocksForDay]);

  useEffect(() => {
    auditCalendarBlocks(visibleBlocksByDay, {
      timeStart: TIME_START,
      timeEnd: TIME_END,
      minuteHeightPx,
    });
  }, [visibleBlocksByDay, TIME_START, TIME_END, minuteHeightPx]);

  const timeSlots = useMemo(() => {
    const slots = [];
    for (let minutes = TIME_START; minutes < TIME_END; minutes += GRID_INTERVAL) {
      slots.push(minutes);
    }
    return slots;
  }, [TIME_START, TIME_END]);

  const days = useMemo(() => {
    const result = [];
    for (let i = 0; i < 7; i += 1) {
      const date = addDays(weekStart, i);
      const dayOfWeek = date.getDay();
      result.push({
        dayNumber: dayOfWeek,
        date,
        label: getDayAbbr(dayOfWeek),
      });
    }
    return result;
  }, [weekStart]);

  const getTopFromMinutes = useCallback(
    (minutes) => (minutes - TIME_START) * minuteHeightPx,
    [TIME_START, minuteHeightPx]
  );

  const getMinutesFromClientY = useCallback((clientY, cellsEl) => {
    if (!cellsEl) return TIME_START;
    const rect = cellsEl.getBoundingClientRect();
    const yInCells = clientY - rect.top;
    const minutes = Math.round(yInCells / minuteHeightPx + TIME_START);
    return Math.max(TIME_START, Math.min(TIME_END, Math.round(minutes / 15) * 15));
  }, [TIME_START, TIME_END, minuteHeightPx]);

  const handleCellClick = (day, minutes) => {
    if (!dragging && !resizing) onCellClick(day, minutes);
  };

  const handleCellMouseDown = (e, day) => {
    if (e.button !== 0) return;

    const cellsEl = e.currentTarget.closest('.calendar-grid__cells');
    if (!cellsEl) return;

    const startMinutesSnapped = getMinutesFromClientY(e.clientY, cellsEl);

    const dragState = { day, startMinutes: startMinutesSnapped, currentMinutes: startMinutesSnapped };
    setDragging(dragState);

    const handleMouseMove = (ev) => {
      const currentMinutes = Math.max(startMinutesSnapped, getMinutesFromClientY(ev.clientY, cellsEl));
      setDragging((prev) => (prev ? { ...prev, currentMinutes } : null));
    };

    const handleMouseUp = () => {
      setDragging((prev) => {
        if (prev) {
          const duration = prev.currentMinutes - prev.startMinutes;
          if (duration >= 15) onCellDrag(prev.day, prev.startMinutes, prev.currentMinutes);
        }
        return null;
      });
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleBlockMouseDown = (e, block) => {
    if (block.readOnly || e.button !== 0) return;
    e.stopPropagation();

    const startY = e.clientY;
    const startMinutes = block.startMinutes;

    const handleMouseMove = (ev) => {
      const deltaY = ev.clientY - startY;
      const deltaMinutes = Math.round(deltaY / minuteHeightPx);
      const newMinutes = Math.max(
        TIME_START,
        Math.min(TIME_END - (block.endMinutes - block.startMinutes), startMinutes + deltaMinutes)
      );
      onBlockDrag(block, Math.round(newMinutes / 15) * 15);
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleResizeMouseDown = (e, block, resizeType) => {
    if (block.readOnly || e.button !== 0) return;
    e.stopPropagation();

    const startY = e.clientY;
    const startTime = resizeType === 'top' ? block.startMinutes : block.endMinutes;
    setResizing({ block, resizeType, startTime });

    const handleMouseMove = (ev) => {
      const deltaY = ev.clientY - startY;
      const deltaMinutes = Math.round(deltaY / minuteHeightPx);

      if (resizeType === 'top') {
        const newStart = Math.max(TIME_START, Math.min(block.endMinutes - 15, startTime + deltaMinutes));
        onBlockResize(block, Math.round(newStart / 15) * 15, block.endMinutes);
      } else {
        const newEnd = Math.max(block.startMinutes + 15, Math.min(TIME_END, startTime + deltaMinutes));
        onBlockResize(block, block.startMinutes, Math.round(newEnd / 15) * 15);
      }
    };

    const handleMouseUp = () => {
      setResizing(null);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const getBlockLayout = (block) => {
    const totalColumns = Math.max(1, Number(block.totalColumns) || 1);
    const column = Math.max(0, Number(block.column) || 0);
    const widthPct = 100 / totalColumns;

    if (totalColumns === 1) {
      return {
        left: `${BLOCK_INSET}px`,
        width: `calc(100% - ${BLOCK_INSET * 2}px)`,
        zIndex: 20,
      };
    }

    const gapTotal = COLUMN_GAP * (totalColumns - 1);
    const insetShare = (BLOCK_INSET * 2) / totalColumns;
    return {
      left: `calc(${column * widthPct}% + ${BLOCK_INSET + column * COLUMN_GAP}px)`,
      width: `calc(${widthPct}% - ${insetShare + gapTotal / totalColumns}px)`,
      zIndex: 20 + column,
    };
  };

  const getBlockClasses = (block, tier, recovery) => {
    const isCalendar = block.sourceType === 'google_calendar'
      || block.sourceType === 'microsoft_calendar'
      || block.sourceType === 'outlook'
      || block.sourceType === 'calendar';
    const isCommitment = block.sourceType === 'commitment';
    const isGenerated = !recovery
      && (block.layer === 'generated' || block.isGeneratedSchedule || block.sourceType === 'task');
    const buffer = isBufferBlock(block);
    const morningRoutine = isMorningBufferBlock(block);
    const classes = ['calendar-grid__block', `calendar-grid__block--${tier}`];

    if (recovery) classes.push('calendar-grid__block--recovery');
    if (morningRoutine) classes.push('calendar-grid__block--morning-routine');
    else if (buffer) classes.push('calendar-grid__block--buffer');
    if (recovery && block.sourceType === 'lunch') classes.push('calendar-grid__block--lunch');
    if (block.readOnly && !isGenerated) classes.push('calendar-grid__block--readonly');
    if (block.status === 'cancelled') classes.push('calendar-grid__block--cancelled');

    if (!recovery && !buffer) {
      if (isGenerated) classes.push('calendar-grid__block--generated');
      else if (isCalendar) classes.push('calendar-grid__block--calendar');
      else if (isCommitment) classes.push('calendar-grid__block--commitment');
      else classes.push('calendar-grid__block--commitment');
    }

    return classes.join(' ');
  };

  const getBlockLabel = (block, recovery) => {
    if (isMorningBufferBlock(block)) return 'Protected';
    if (isWindDownBlock(block)) return 'Protected';
    if (recovery) return block.sourceType === 'lunch' ? 'Meal' : 'Recovery';
    if (block.layer === 'generated' || block.isGeneratedSchedule || block.sourceType === 'task') return 'Forecast';
    if (block.sourceType === 'microsoft_calendar' || block.sourceType === 'outlook') return 'Outlook';
    if (block.sourceType === 'google_calendar' || block.sourceType === 'calendar') return 'Google Calendar';
    if (block.sourceType === 'commitment') return 'Commitment';
    return 'Fixed';
  };

  return (
    <div
      ref={shellRef}
      className={`calendar-grid-shell${useExecutionWindowView ? ' calendar-grid-shell--fit' : ' calendar-grid-shell--scroll'}`}
    >
      {sleepIndicator && (
        <div className="calendar-grid__sleep-indicator" aria-label={sleepIndicator}>
          {sleepIndicator}
        </div>
      )}
      <div ref={bodyRef} className="calendar-grid-shell__body">
        <div
          className={`calendar-grid${useExecutionWindowView ? ' calendar-grid--execution-window' : ''}`}
          style={{
            height: `${gridHeight}px`,
            '--calendar-header-height': `${HEADER_HEIGHT}px`,
            '--calendar-body-height': `${gridBodyHeight}px`,
            '--calendar-minute-height': `${minuteHeightPx}px`,
          }}
        >
        <div className="calendar-grid__times">
          {timeSlots.map((minutes) => (
            <div
              key={minutes}
              className="calendar-grid__time-label"
              style={{
                top: `${(minutes - TIME_START) * minuteHeightPx}px`,
                height: `${GRID_INTERVAL * minuteHeightPx}px`,
              }}
            >
              {minutesToTimeString(minutes)}
            </div>
          ))}
        </div>

        <div className="calendar-grid__days">
          {days.map((day) => (
            <div key={day.dayNumber} className="calendar-grid__day">
              <div className="calendar-grid__day-header">
                <div className="calendar-grid__day-name">{day.label}</div>
                <div className="calendar-grid__day-date">{format(day.date, 'd')}</div>
              </div>

              <div className="calendar-grid__cells">
                {timeSlots.map((minutes) => (
                  <div
                    key={minutes}
                    className="calendar-grid__cell"
                    onClick={() => handleCellClick(day.dayNumber, minutes)}
                    onMouseDown={(e) => handleCellMouseDown(e, day.dayNumber)}
                    style={{
                      top: `${getTopFromMinutes(minutes)}px`,
                      height: `${GRID_INTERVAL * minuteHeightPx}px`,
                    }}
                  />
                ))}

                {visibleBlocksForDay(blocksByDay[day.dayNumber])
                  .map((block) => {
                    const geometry = computeBlockGeometry(block, TIME_START, TIME_END, minuteHeightPx);
                    if (!geometry) return null;

                    const layout = getBlockLayout(block);
                    const recovery = isRecoveryBlock(block);
                  const buffer = isBufferBlock(block);
                  const morningRoutine = isMorningBufferBlock(block);
                  const tier = recovery || buffer
                    ? 'recovery'
                    : blockSizeTier(geometry.height);
                  const showLabel = tier !== 'micro';
                  const showDuration = recovery
                    ? tier !== 'micro'
                    : (tier === 'normal' || tier === 'medium');
                  const projectColor = resolveBlockProjectColor(block, projects, tasksById);
                  const projectBlockStyle = projectColor ? getProjectBlockStyle(projectColor) : null;
                  const title = morningRoutine
                    ? (block.name || block.title || 'Morning Routine')
                    : (block.name || block.title || '');
                    const durationLabel = formatBlockDuration(geometry.duration);
                    const timeRange = formatDisplayTimeRange(geometry.start, geometry.end);

                    return (
                      <motion.div
                        key={block.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.12 }}
                        className={`${getBlockClasses(block, tier, recovery)}${projectColor ? ' calendar-grid__block--project-colored' : ''}`}
                        style={{
                          top: `${geometry.top}px`,
                          left: layout.left,
                          width: layout.width,
                          height: `${geometry.height}px`,
                          zIndex: layout.zIndex,
                          cursor: block.readOnly ? 'pointer' : 'move',
                          ...(projectBlockStyle ?? {}),
                        }}
                        title={`${title} · ${timeRange} (${durationLabel})`}
                        onMouseDown={(e) => handleBlockMouseDown(e, block)}
                        onClick={(e) => {
                          e.stopPropagation();
                          onBlockClick(block);
                        }}
                      >
                        {showLabel && (
                          <div className="calendar-grid__block-label">{getBlockLabel(block, recovery)}</div>
                        )}
                        {recovery ? (
                          <>
                            {tier !== 'micro' && (
                              <div className="calendar-grid__block-title">{timeRange}</div>
                            )}
                            {showDuration && (
                              <div className="calendar-grid__block-time">{durationLabel}</div>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="calendar-grid__block-title">{title}</div>
                            {showDuration && (
                              <div className="calendar-grid__block-time">{durationLabel}</div>
                            )}
                          </>
                        )}

                        {!block.readOnly && tier !== 'micro' && (
                          <>
                            <div
                              className="calendar-grid__resize-handle calendar-grid__resize-handle--top"
                              onMouseDown={(e) => handleResizeMouseDown(e, block, 'top')}
                            />
                            <div
                              className="calendar-grid__resize-handle calendar-grid__resize-handle--bottom"
                              onMouseDown={(e) => handleResizeMouseDown(e, block, 'bottom')}
                            />
                          </>
                        )}
                      </motion.div>
                    );
                  })}

                {dragging && dragging.day === day.dayNumber && (
                  <div
                    className="calendar-grid__drag-preview"
                    style={{
                      top: `${getTopFromMinutes(dragging.startMinutes)}px`,
                      height: `${(dragging.currentMinutes - dragging.startMinutes) * minuteHeightPx}px`,
                      left: `${BLOCK_INSET}px`,
                      right: `${BLOCK_INSET}px`,
                    }}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
        </div>
      </div>
    </div>
  );
};

export default CalendarGrid;
