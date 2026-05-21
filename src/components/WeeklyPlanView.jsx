/**
 * Weekly Plan View Component
 * 
 * Expandable weekly overview (secondary to Today's Plan)
 * Shows all days with focus blocks
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { format, startOfWeek, addDays, isSameDay } from 'date-fns';
import { HiChevronDown, HiChevronUp, HiCalendar } from 'react-icons/hi';
import { useWeeklyPlanController } from '../state/useWeeklyPlanController';

const WeeklyPlanView = () => {
  const [expandedDays, setExpandedDays] = useState(new Set());
  const { weeklyPlan, loading } = useWeeklyPlanController();

  const toggleDay = (date) => {
    const dateStr = date.toISOString().split('T')[0];
    const newExpanded = new Set(expandedDays);
    if (newExpanded.has(dateStr)) {
      newExpanded.delete(dateStr);
    } else {
      newExpanded.add(dateStr);
    }
    setExpandedDays(newExpanded);
  };

  if (loading) {
    return (
      <div style={{
        padding: 'var(--spacing-8)',
        textAlign: 'center',
        color: 'var(--text-color-light)',
      }}>
        Generating weekly plan...
      </div>
    );
  }

  const plan = weeklyPlan || { weekStart: new Date().toISOString().split('T')[0], dailyPlans: [], warnings: [] };
  const weekStart = new Date(plan.weekStart);
  const dailyPlans = plan.dailyPlans?.length
    ? plan.dailyPlans
    : Array.from({ length: 7 }, (_, index) => {
        const date = addDays(weekStart, index);
        return { date: date.toISOString().split('T')[0], focusBlocks: [], cognitiveLoadScore: 0 };
      });

  return (
    <div style={{
      padding: 'var(--spacing-6)',
      backgroundColor: 'var(--bg-color)',
      minHeight: '100%',
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 'var(--spacing-6)',
        paddingBottom: 'var(--spacing-4)',
        borderBottom: '1px solid var(--border-color)',
      }}>
        <div>
          <h1 style={{
            fontSize: '32px',
            fontWeight: 700,
            color: 'var(--text-color-dark)',
            margin: '0 0 var(--spacing-2) 0',
            letterSpacing: '-0.03em',
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-3)',
          }}>
            <HiCalendar style={{ fontSize: '28px', color: 'var(--primary-color)' }} />
            Weekly Plan
          </h1>
          <p style={{
            fontSize: '15px',
            color: 'var(--text-color-light)',
            margin: 0,
          }}>
            {format(weekStart, 'MMM d')} - {format(addDays(weekStart, 6), 'MMM d, yyyy')}
          </p>
        </div>
      </div>

      {/* Warnings */}
      {plan.warnings && plan.warnings.length > 0 && (
        <div style={{
          marginBottom: 'var(--spacing-4)',
          padding: 'var(--spacing-3)',
          backgroundColor: 'rgba(239, 68, 68, 0.1)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
        }}>
          {plan.warnings.map((warning, index) => (
            <p key={index} style={{
              fontSize: '14px',
              color: 'var(--text-color-dark)',
              margin: 0,
            }}>
              ⚠️ {warning.message}
            </p>
          ))}
        </div>
      )}

      {/* Daily Plans */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--spacing-3)',
      }}>
        {dailyPlans.map((dayPlan, index) => {
          const date = new Date(dayPlan.date);
          const dateStr = dayPlan.date;
          const isExpanded = expandedDays.has(dateStr);
          const isToday = isSameDay(date, new Date());
          const focusBlocks = dayPlan.focusBlocks || [];

          return (
            <motion.div
              key={dateStr}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
              style={{
                backgroundColor: isToday 
                  ? 'rgba(35, 131, 226, 0.05)' 
                  : 'var(--secondary-bg)',
                borderRadius: 'var(--radius-lg)',
                border: `1px solid ${isToday ? 'rgba(35, 131, 226, 0.3)' : 'var(--border-color)'}`,
                overflow: 'hidden',
              }}
            >
              <button
                onClick={() => toggleDay(date)}
                style={{
                  width: '100%',
                  padding: 'var(--spacing-4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-2)',
                    marginBottom: 'var(--spacing-1)',
                  }}>
                    <h3 style={{
                      fontSize: '18px',
                      fontWeight: 600,
                      color: 'var(--text-color-dark)',
                      margin: 0,
                    }}>
                      {format(date, 'EEEE, MMMM d')}
                    </h3>
                    {isToday && (
                      <span style={{
                        padding: 'var(--spacing-1) var(--spacing-2)',
                        backgroundColor: 'var(--primary-color)',
                        color: 'white',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '12px',
                        fontWeight: 500,
                      }}>
                        Today
                      </span>
                    )}
                  </div>
                  <p style={{
                    fontSize: '14px',
                    color: 'var(--text-color-light)',
                    margin: 0,
                  }}>
                    {focusBlocks.length} focus block{focusBlocks.length !== 1 ? 's' : ''}
                    {dayPlan.cognitiveLoadScore > 0 && (
                      <span> • Load: {dayPlan.cognitiveLoadScore.toFixed(0)}%</span>
                    )}
                  </p>
                </div>
                {isExpanded ? (
                  <HiChevronUp style={{ fontSize: '20px', color: 'var(--text-color-light)' }} />
                ) : (
                  <HiChevronDown style={{ fontSize: '20px', color: 'var(--text-color-light)' }} />
                )}
              </button>

              <AnimatePresence>
                {isExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    style={{ overflow: 'hidden' }}
                  >
                    <div style={{
                      padding: '0 var(--spacing-4) var(--spacing-4) var(--spacing-4)',
                    }}>
                      {focusBlocks.length > 0 ? (
                        <div style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 'var(--spacing-2)',
                          marginTop: 'var(--spacing-3)',
                        }}>
                          {focusBlocks.map((block, blockIndex) => (
                            <div
                              key={blockIndex}
                              style={{
                                padding: 'var(--spacing-3)',
                                backgroundColor: 'var(--bg-color)',
                                borderRadius: 'var(--radius-md)',
                                border: '1px solid var(--border-color)',
                              }}
                            >
                              <div style={{
                                fontSize: '14px',
                                fontWeight: 500,
                                color: 'var(--text-color-dark)',
                                marginBottom: 'var(--spacing-1)',
                              }}>
                                {block.taskTitle}
                              </div>
                              <div style={{
                                fontSize: '12px',
                                color: 'var(--text-color-light)',
                              }}>
                                {format(new Date(block.startTime), 'h:mm a')} - {format(new Date(block.endTime), 'h:mm a')} • {block.duration} min
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p style={{
                          color: 'var(--text-color-light)',
                          fontSize: '14px',
                          textAlign: 'center',
                          padding: 'var(--spacing-4)',
                        }}>
                          No scheduled items yet
                        </p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};

export default WeeklyPlanView;
