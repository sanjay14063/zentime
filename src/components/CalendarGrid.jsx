/**
 * Calendar Grid — week view with intelligent overlap stacking
 */

import React, { useState, useRef } from 'react';
import { motion } from 'framer-motion';
import { format, addDays } from 'date-fns';
import { minutesToTimeString, getDayAbbr } from '../services/timetableModels';
import './CalendarGrid.css';

const TIME_START = 360;
const TIME_END = 1380;
const GRID_INTERVAL = 60;
const HOUR_HEIGHT = 60;
const MINUTE_HEIGHT = HOUR_HEIGHT / 60;
const HEADER_HEIGHT = 46;
const COLUMN_GAP = 2;
const BLOCK_INSET = 4;

const CalendarGrid = ({
  weekStart,
  onCellClick,
  onCellDrag,
  blocksByDay,
  onBlockClick,
  onBlockDrag,
  onBlockResize,
}) => {
  const [dragging, setDragging] = useState(null);
  const [resizing, setResizing] = useState(null);
  const gridRef = useRef(null);

  const timeSlots = [];
  for (let minutes = TIME_START; minutes <= TIME_END; minutes += GRID_INTERVAL) {
    timeSlots.push(minutes);
  }

  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    const dayOfWeek = date.getDay();
    days.push({
      dayNumber: dayOfWeek,
      date,
      label: getDayAbbr(dayOfWeek),
    });
  }

  const getTopFromMinutes = (minutes) => (minutes - TIME_START) * MINUTE_HEIGHT;

  const getMinutesFromY = (y) => {
    const minutes = Math.round((y - HEADER_HEIGHT) / MINUTE_HEIGHT + TIME_START);
    return Math.max(TIME_START, Math.min(TIME_END, Math.round(minutes / 15) * 15));
  };

  const handleCellClick = (day, minutes) => {
    if (!dragging && !resizing) onCellClick(day, minutes);
  };

  const handleCellMouseDown = (e, day) => {
    if (e.button !== 0) return;

    const startY = e.clientY - gridRef.current.getBoundingClientRect().top;
    const startMinutesSnapped = getMinutesFromY(startY);

    const dragState = { day, startMinutes: startMinutesSnapped, currentMinutes: startMinutesSnapped };
    setDragging(dragState);

    const handleMouseMove = (ev) => {
      const currentY = ev.clientY - gridRef.current.getBoundingClientRect().top;
      const currentMinutes = Math.max(startMinutesSnapped, getMinutesFromY(currentY));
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
      const deltaMinutes = Math.round(deltaY / MINUTE_HEIGHT);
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
      const deltaMinutes = Math.round(deltaY / MINUTE_HEIGHT);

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

  const getBlockClasses = (block) => {
    const isCalendar = block.sourceType === 'google_calendar';
    const isCommitment = block.sourceType === 'commitment';
    const isGenerated = block.layer === 'generated' || block.isGeneratedSchedule || block.sourceType === 'task';
    const classes = ['calendar-grid__block'];

    if (block.readOnly && !isGenerated) classes.push('calendar-grid__block--readonly');
    if (block.status === 'cancelled') classes.push('calendar-grid__block--cancelled');

    if (isGenerated) classes.push('calendar-grid__block--generated');
    else if (isCalendar) classes.push('calendar-grid__block--calendar');
    else if (isCommitment) classes.push('calendar-grid__block--commitment');
    else classes.push('calendar-grid__block--commitment');

    return classes.join(' ');
  };

  const getBlockLabel = (block) => {
    if (block.layer === 'generated' || block.isGeneratedSchedule || block.sourceType === 'task') return 'Forecast';
    if (block.sourceType === 'google_calendar') return 'Calendar';
    if (block.sourceType === 'commitment') return 'Commitment';
    return 'Fixed';
  };

  const gridHeight = HEADER_HEIGHT + (TIME_END - TIME_START) * MINUTE_HEIGHT;

  return (
    <div
      ref={gridRef}
      className="calendar-grid"
      style={{
        height: `${gridHeight}px`,
        '--calendar-header-height': `${HEADER_HEIGHT}px`,
      }}
    >
      <div className="calendar-grid__times">
        {timeSlots.map((minutes) => (
          <div
            key={minutes}
            className="calendar-grid__time-label"
            style={{
              top: `${(minutes - TIME_START) * MINUTE_HEIGHT}px`,
              height: `${GRID_INTERVAL * MINUTE_HEIGHT}px`,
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
                    height: `${GRID_INTERVAL * MINUTE_HEIGHT}px`,
                  }}
                />
              ))}

              {blocksByDay[day.dayNumber]
                ?.filter((block) => {
                  const start = Number(block.startMinutes);
                  const end = Number(block.endMinutes);
                  return (
                    Number.isFinite(start) &&
                    Number.isFinite(end) &&
                    end > start &&
                    end > TIME_START &&
                    start < TIME_END
                  );
                })
                .map((block) => {
                  const startMinutes = Math.max(TIME_START, Number(block.startMinutes));
                  const endMinutes = Math.min(TIME_END, Number(block.endMinutes));
                  const top = getTopFromMinutes(startMinutes);
                  const durationMinutes = endMinutes - startMinutes;
                  const height = Math.max(22, durationMinutes * MINUTE_HEIGHT);
                  const layout = getBlockLayout(block);
                  const isCompact = height < 48 || durationMinutes <= 45;
                  const isMedium = !isCompact && (height < 72 || durationMinutes <= 75);

                  return (
                    <motion.div
                      key={block.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.15 }}
                      className={`${getBlockClasses(block)}${isCompact ? ' calendar-grid__block--compact' : isMedium ? ' calendar-grid__block--medium' : ''}`}
                      style={{
                        top: `${top}px`,
                        left: layout.left,
                        width: layout.width,
                        height: `${height}px`,
                        zIndex: layout.zIndex,
                        cursor: block.readOnly ? 'pointer' : 'move',
                      }}
                      onMouseDown={(e) => handleBlockMouseDown(e, block)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onBlockClick(block);
                      }}
                    >
                      <div className="calendar-grid__block-label">{getBlockLabel(block)}</div>
                      <div className="calendar-grid__block-title">
                        {block.name || block.title}
                      </div>
                      {!isCompact && (
                        <div className="calendar-grid__block-time">
                          {minutesToTimeString(startMinutes)} – {minutesToTimeString(endMinutes)}
                        </div>
                      )}

                      {!block.readOnly && (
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
                    height: `${(dragging.currentMinutes - dragging.startMinutes) * MINUTE_HEIGHT}px`,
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
  );
};

export default CalendarGrid;
