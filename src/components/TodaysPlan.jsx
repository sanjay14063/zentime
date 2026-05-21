/**
 * Today's Plan Component
 * 
 * Primary view showing 3-6 focus blocks max
 * Ordered, minimal, actionable
 * 
 * Features:
 * - Commitment flow ("I commit to today's plan")
 * - Execution tracking
 * - Regeneration on slip
 */

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { format } from 'date-fns';
import { HiCheckCircle, HiClock, HiLightningBolt, HiLink, HiPlay, HiRefresh } from 'react-icons/hi';
import FocusMode from './FocusMode';
import { minutesToTimeString } from '../services/normalization';
import { useAppState } from '../state/appState';
import { useTodaysPlanController } from '../state/useTodaysPlanController';
import './TodaysPlan.css';

const TodaysPlan = () => {
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [showFocusMode, setShowFocusMode] = useState(false);
  const { dispatch } = useAppState();
  const {
    loading,
    planning,
    calendarActionLoading,
    calendarConnection,
    calendarMessage,
    planMessage,
    timetableWithCalendar,
    forecast,
    nextBestTask,
    currentEnergy,
    planDay,
    syncCalendar,
    startFromBlock,
    resolveTaskExecution,
  } = useTodaysPlanController();

  const startTaskExecution = (block) => {
    const task = startFromBlock(block);
    if (!task) return;
    setSelectedTask(task);
    setShowFocusMode(true);
    setSelectedBlock(null);
  };

  if (loading) {
    return <div style={{ padding: 'var(--spacing-8)', textAlign: 'center' }}>Loading plan...</div>;
  }
  const pxPerMinute = 1;
  const dayStart = 8 * 60;
  const dayEnd = 23 * 60;
  const hourCount = Math.floor((dayEnd - dayStart) / 60) + 1;
  const visibleBlocks = timetableWithCalendar.filter(
    (block) => block.endMinutes > dayStart && block.startMinutes < dayEnd
  );

  return (
    <div className="today-plan-shell" style={{ padding: 'var(--spacing-6)', minHeight: '100%' }}>
      <div style={{ marginBottom: 'var(--spacing-4)', display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 'var(--spacing-3)', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '30px' }}>Today&apos;s Plan</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--text-color-light)' }}>{format(new Date(), 'EEEE, MMM d')}</p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
          <button className="today-plan-btn today-plan-btn-secondary" onClick={syncCalendar} disabled={calendarActionLoading} style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '10px 12px', background: 'var(--secondary-bg)', cursor: 'pointer' }}>
            {calendarConnection?.status === 'connected' ? <HiRefresh /> : <HiLink />} {calendarConnection?.status === 'connected' ? 'Sync' : 'Connect Google Calendar'}
          </button>
          <button className="today-plan-btn today-plan-btn-primary" onClick={planDay} disabled={planning} style={{ border: 'none', borderRadius: 'var(--radius-md)', padding: '10px 14px', background: 'var(--primary-color)', color: '#fff', cursor: 'pointer' }}>
            <HiLightningBolt /> Plan My Day
          </button>
        </div>
      </div>

      <div className="today-plan-hero" style={{ marginBottom: 'var(--spacing-4)', padding: 'var(--spacing-4)', borderRadius: 'var(--radius-lg)', background: 'rgba(35,131,226,0.08)', border: '1px solid rgba(35,131,226,0.2)' }}>
        <div style={{ fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-color-light)' }}>Next Task</div>
        <div style={{ fontWeight: 700, marginTop: 4 }}>{nextBestTask?.name || 'Generate a plan to get a recommendation'}</div>
        <div style={{ marginTop: 4, fontSize: '13px', color: 'var(--text-color-light)' }}>{forecast.bestMove}</div>
      </div>

      {(planMessage || calendarMessage) && (
        <div style={{ marginBottom: 'var(--spacing-4)', padding: 'var(--spacing-3)', borderRadius: 'var(--radius-md)', background: 'var(--secondary-bg)', border: '1px solid var(--border-color)' }}>
          {planMessage || calendarMessage}
        </div>
      )}

      <div className="today-plan-timeline" style={{ display: 'grid', gridTemplateColumns: '72px 1fr', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-lg)', overflow: 'hidden', minHeight: `${(dayEnd - dayStart) * pxPerMinute}px`, background: 'var(--secondary-bg)' }}>
        <div style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-color)' }}>
          {Array.from({ length: hourCount }, (_, i) => (dayStart / 60) + i).map((hour) => (
            <div key={hour} style={{ height: `${60 * pxPerMinute}px`, padding: '4px 8px', fontSize: '12px', color: 'var(--text-color-light)', borderTop: '1px solid var(--border-color)' }}>
              {String(hour).padStart(2, '0')}:00
            </div>
          ))}
        </div>
        <div style={{ position: 'relative' }}>
          {visibleBlocks.length === 0 && (
            <div
              className="today-plan-empty"
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 'var(--spacing-6)',
                color: 'var(--text-color-light)',
                fontSize: 14,
                textAlign: 'center',
              }}
            >
              No scheduled items yet. Use Plan My Day to build your timeline.
            </div>
          )}
          {visibleBlocks.map((block, idx) => {
            const top = (block.startMinutes - dayStart) * pxPerMinute;
            const blockHeight = Math.max(24, block.duration * pxPerMinute);
            const background = block.type === 'scheduled' ? 'linear-gradient(135deg, #1d4ed8, #0ea5e9)' : (block.sourceType === 'calendar' ? 'linear-gradient(135deg, #7c3aed, #ef4444)' : '#e5e7eb');
            const color = block.type !== 'scheduled' && block.sourceType !== 'calendar' ? '#374151' : '#fff';
            return (
              <motion.div className="today-plan-block" key={`${block.name}-${idx}`} whileHover={{ scale: 1.01 }} onClick={() => {
                setSelectedBlock(block);
                dispatch({ type: 'SET_SELECTED_BLOCK', payload: block });
              }} style={{ position: 'absolute', top, left: 12, right: 12, minHeight: blockHeight, borderRadius: 12, padding: '10px 12px', background, color, cursor: 'pointer', boxShadow: 'var(--shadow-sm)', overflow: 'hidden' }}>
                <div style={{ fontSize: 11, opacity: 0.9 }}>{minutesToTimeString(block.startMinutes)} - {minutesToTimeString(block.endMinutes)}</div>
                <div style={{ fontWeight: 700 }}>{block.name}</div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {showFocusMode && selectedTask && (
        <FocusMode
          task={selectedTask}
          currentEnergy={currentEnergy}
          onExit={() => {
            setShowFocusMode(false);
            setSelectedTask(null);
          }}
          onComplete={async (task) => {
            await resolveTaskExecution(task);
            setShowFocusMode(false);
            setSelectedTask(null);
          }}
        />
      )}

      <AnimatePresence>
        {selectedBlock && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedBlock(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200 }}>
            <motion.div className="today-plan-modal-card" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} onClick={(e) => e.stopPropagation()} style={{ width: 'min(460px, 92vw)', background: 'var(--secondary-bg)', borderRadius: 16, border: '1px solid var(--border-color)', padding: 'var(--spacing-5)' }}>
              <div style={{ fontSize: 12, color: 'var(--text-color-light)' }}>{minutesToTimeString(selectedBlock.startMinutes)} - {minutesToTimeString(selectedBlock.endMinutes)} • {selectedBlock.duration}m</div>
              <h3 style={{ marginTop: 6, marginBottom: 8 }}>{selectedBlock.name}</h3>
              <div style={{ color: 'var(--text-color-light)', marginBottom: 'var(--spacing-4)' }}>{selectedBlock.why || 'Scheduled to keep your day balanced.'}</div>
              {selectedBlock.type === 'scheduled' ? (
                <button className="today-plan-btn today-plan-btn-primary" onClick={() => startTaskExecution(selectedBlock)} style={{ width: '100%', border: 'none', borderRadius: 'var(--radius-md)', padding: '10px 14px', background: 'var(--primary-color)', color: '#fff', cursor: 'pointer' }}>
                  <HiPlay /> Start Session
                </button>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', color: 'var(--text-color-light)', gap: 8 }}><HiClock /> No focus session for this block.</div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TodaysPlan;
