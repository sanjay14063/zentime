/**
 * Calendar Grid Component
 * 
 * Time-based calendar grid (06:00-23:00)
 * Week view (Mon-Sun)
 * 1-hour visual grid lines
 * Handles click/drag to create blocks
 */

import React, { useState, useRef } from 'react';
import { motion } from 'framer-motion';
import { format, addDays } from 'date-fns';
import { minutesToTimeString, getDayAbbr } from '../services/timetableModels';

const TIME_START = 360; // 6:00 AM in minutes
const TIME_END = 1380; // 11:00 PM in minutes
const GRID_INTERVAL = 60; // 1 hour
const HOUR_HEIGHT = 60; // 60px per hour
const MINUTE_HEIGHT = HOUR_HEIGHT / 60; // 1px per minute

const CalendarGrid = ({ weekStart, onCellClick, onCellDrag, blocksByDay, onBlockClick, onBlockDrag, onBlockResize }) => {
  const [dragging, setDragging] = useState(null);
  const [resizing, setResizing] = useState(null);
  const gridRef = useRef(null);

  // Generate time slots
  const timeSlots = [];
  for (let minutes = TIME_START; minutes <= TIME_END; minutes += GRID_INTERVAL) {
    timeSlots.push(minutes);
  }

  // Generate days (Monday=1 to Sunday=0 for consistency with date-fns)
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    const dayOfWeek = date.getDay(); // 0=Sunday, 1=Monday, ..., 6=Saturday
    days.push({
      dayNumber: dayOfWeek, // Keep 0-6 format
      date,
      label: getDayAbbr(dayOfWeek),
      fullLabel: format(date, 'EEE, MMM d'),
    });
  }

  // Calculate position from minutes
  const getTopFromMinutes = (minutes) => {
    return ((minutes - TIME_START) * MINUTE_HEIGHT);
  };

  // Calculate minutes from Y position
  const getMinutesFromY = (y) => {
    const minutes = Math.round((y / MINUTE_HEIGHT) + TIME_START);
    // Snap to 15-minute intervals
    return Math.round(minutes / 15) * 15;
  };

  // Handle cell click
  const handleCellClick = (day, minutes) => {
    if (!dragging && !resizing) {
      onCellClick(day, minutes);
    }
  };

  // Handle cell drag start
  const handleCellMouseDown = (e, day, startMinutes) => {
    if (e.button !== 0) return; // Only left mouse button
    
    const startY = e.clientY - gridRef.current.getBoundingClientRect().top;
    const startMinutesSnapped = getMinutesFromY(startY);
    
    setDragging({
      day,
      startMinutes: startMinutesSnapped,
      currentMinutes: startMinutesSnapped,
    });

    const handleMouseMove = (e) => {
      if (!dragging) return;
      
      const currentY = e.clientY - gridRef.current.getBoundingClientRect().top;
      const currentMinutes = Math.max(startMinutesSnapped, getMinutesFromY(currentY));
      
      setDragging(prev => ({
        ...prev,
        currentMinutes,
      }));
    };

    const handleMouseUp = () => {
      if (dragging) {
        const duration = dragging.currentMinutes - dragging.startMinutes;
        if (duration >= 15) { // Minimum 15 minutes
          onCellDrag(dragging.day, dragging.startMinutes, dragging.currentMinutes);
        }
      }
      setDragging(null);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Handle block drag
  const handleBlockMouseDown = (e, block) => {
    if (block.readOnly) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    
    const startY = e.clientY;
    const startMinutes = block.startMinutes;
    
    const handleMouseMove = (e) => {
      const deltaY = e.clientY - startY;
      const deltaMinutes = Math.round(deltaY / MINUTE_HEIGHT);
      const newMinutes = Math.max(TIME_START, Math.min(TIME_END - (block.endMinutes - block.startMinutes), startMinutes + deltaMinutes));
      
      // Snap to 15-minute intervals
      const snappedMinutes = Math.round(newMinutes / 15) * 15;
      
      onBlockDrag(block, snappedMinutes);
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Handle block resize
  const handleResizeMouseDown = (e, block, resizeType) => {
    if (block.readOnly) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    
    const startY = e.clientY;
    const startTime = resizeType === 'top' ? block.startMinutes : block.endMinutes;
    
    setResizing({ block, resizeType, startTime });

    const handleMouseMove = (e) => {
      const deltaY = e.clientY - startY;
      const deltaMinutes = Math.round(deltaY / MINUTE_HEIGHT);
      
      if (resizeType === 'top') {
        const newStartTime = Math.max(TIME_START, Math.min(block.endMinutes - 15, startTime + deltaMinutes));
        const snapped = Math.round(newStartTime / 15) * 15;
        onBlockResize(block, snapped, block.endMinutes);
      } else {
        const newEndTime = Math.max(block.startMinutes + 15, Math.min(TIME_END, startTime + deltaMinutes));
        const snapped = Math.round(newEndTime / 15) * 15;
        onBlockResize(block, block.startMinutes, snapped);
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

  return (
    <div
      ref={gridRef}
      style={{
        position: 'relative',
        width: '100%',
        height: `${(TIME_END - TIME_START) * MINUTE_HEIGHT}px`,
        border: '1px solid var(--border-color)',
        borderRadius: 'var(--radius-lg)',
        backgroundColor: 'var(--bg-color)',
        overflow: 'hidden',
      }}
    >
      {/* Time labels (left side) */}
      <div style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: '60px',
        height: '100%',
        borderRight: '1px solid var(--border-color)',
        backgroundColor: 'var(--secondary-bg)',
        zIndex: 10,
      }}>
        {timeSlots.map((minutes) => (
          <div
            key={minutes}
            style={{
              position: 'absolute',
              top: `${getTopFromMinutes(minutes)}px`,
              left: 0,
              right: 0,
              height: `${GRID_INTERVAL * MINUTE_HEIGHT}px`,
              display: 'flex',
              alignItems: 'center',
              paddingLeft: 'var(--spacing-2)',
              fontSize: '12px',
              color: 'var(--text-color-light)',
              borderTop: '1px solid var(--border-color)',
            }}
          >
            {minutesToTimeString(minutes)}
          </div>
        ))}
      </div>

      {/* Day columns */}
      <div style={{
        position: 'absolute',
        left: '60px',
        top: 0,
        right: 0,
        bottom: 0,
        display: 'grid',
        gridTemplateColumns: 'repeat(7, 1fr)',
      }}>
        {days.map((day, dayIndex) => (
          <div
            key={day.dayNumber}
            style={{
              position: 'relative',
              borderRight: dayIndex < 6 ? '1px solid var(--border-color)' : 'none',
            }}
          >
            {/* Day header */}
            <div style={{
              position: 'sticky',
              top: 0,
              zIndex: 5,
              padding: 'var(--spacing-2)',
              backgroundColor: 'var(--secondary-bg)',
              borderBottom: '1px solid var(--border-color)',
              textAlign: 'center',
            }}>
              <div style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
              }}>
                {day.label}
              </div>
              <div style={{
                fontSize: '10px',
                color: 'var(--text-color-light)',
                marginTop: 'var(--spacing-1)',
              }}>
                {format(day.date, 'd')}
              </div>
            </div>

            {/* Grid cells */}
            <div style={{ position: 'relative', height: '100%' }}>
              {timeSlots.map((minutes) => (
                <div
                  key={minutes}
                  onClick={() => handleCellClick(day.dayNumber, minutes)}
                  onMouseDown={(e) => handleCellMouseDown(e, day.dayNumber, minutes)}
                  style={{
                    position: 'absolute',
                    top: `${getTopFromMinutes(minutes)}px`,
                    left: 0,
                    right: 0,
                    height: `${GRID_INTERVAL * MINUTE_HEIGHT}px`,
                    borderTop: '1px solid var(--border-color)',
                    cursor: 'pointer',
                    transition: 'background-color var(--transition-fast)',
                  }}
                  onMouseEnter={(e) => {
                    if (!dragging && !resizing) {
                      e.currentTarget.style.backgroundColor = 'rgba(35, 131, 226, 0.05)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                />
              ))}

              {/* Render blocks for this day */}
              {blocksByDay[day.dayNumber]?.map((block) => {
                const top = getTopFromMinutes(block.startMinutes);
                const height = (block.endMinutes - block.startMinutes) * MINUTE_HEIGHT;
                const width = `calc(${100 / block.totalColumns}% - ${(block.totalColumns - 1) * 2}px)`;
                const left = `${(block.column * 100) / block.totalColumns}%`;
                const marginLeft = block.column > 0 ? '2px' : '0';

                return (
                  <motion.div
                    key={block.id}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    style={{
                      position: 'absolute',
                      top: `${top}px`,
                      left,
                      width,
                      marginLeft,
                      height: `${height}px`,
                      backgroundColor: block.readOnly ? 'rgba(52, 168, 83, 0.18)' : (block.color || 'var(--primary-color)'),
                      borderRadius: 'var(--radius-sm)',
                      border: block.readOnly ? '1px dashed rgba(52, 168, 83, 0.8)' : '1px solid rgba(255, 255, 255, 0.2)',
                      cursor: block.readOnly ? 'pointer' : 'move',
                      zIndex: 20,
                      padding: 'var(--spacing-1)',
                      overflow: 'hidden',
                      boxShadow: 'var(--shadow-sm)',
                      color: block.readOnly ? '#166534' : '#ffffff',
                      opacity: block.status === 'cancelled' ? 0.55 : 1,
                    }}
                    onMouseDown={(e) => handleBlockMouseDown(e, block)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onBlockClick(block);
                    }}
                  >
                    <div style={{
                      fontSize: '9px',
                      fontWeight: 700,
                      color: block.readOnly ? '#166534' : 'rgba(255, 255, 255, 0.8)',
                      marginBottom: '2px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}>
                      {block.readOnly ? 'Google Calendar' : 'Scheduled'}
                    </div>
                    <div style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: block.readOnly ? '#14532d' : 'white',
                      marginBottom: 'var(--spacing-1)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}>
                      {block.name || block.title}
                    </div>
                    <div style={{
                      fontSize: '10px',
                      color: block.readOnly ? '#166534' : 'rgba(255, 255, 255, 0.8)',
                    }}>
                      {minutesToTimeString(block.startMinutes)} - {minutesToTimeString(block.endMinutes)}
                    </div>

                    {/* Resize handles */}
                    {!block.readOnly && (
                      <div
                        onMouseDown={(e) => handleResizeMouseDown(e, block, 'top')}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          height: '4px',
                          cursor: 'ns-resize',
                          backgroundColor: 'rgba(255, 255, 255, 0.3)',
                        }}
                      />
                    )}
                    {!block.readOnly && (
                      <div
                        onMouseDown={(e) => handleResizeMouseDown(e, block, 'bottom')}
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          left: 0,
                          right: 0,
                          height: '4px',
                          cursor: 'ns-resize',
                          backgroundColor: 'rgba(255, 255, 255, 0.3)',
                        }}
                      />
                    )}
                  </motion.div>
                );
              })}

              {/* Dragging preview */}
              {dragging && dragging.day === day.dayNumber && (
                <div
                  style={{
                    position: 'absolute',
                    top: `${getTopFromMinutes(dragging.startMinutes)}px`,
                    left: 0,
                    right: 0,
                    height: `${(dragging.currentMinutes - dragging.startMinutes) * MINUTE_HEIGHT}px`,
                    backgroundColor: 'rgba(35, 131, 226, 0.3)',
                    border: '2px dashed var(--primary-color)',
                    borderRadius: 'var(--radius-sm)',
                    pointerEvents: 'none',
                    zIndex: 30,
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
