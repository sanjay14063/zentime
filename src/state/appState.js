import React, { createContext, useContext, useEffect, useMemo, useReducer } from 'react';
import { AUTH_UID_CHANGED_EVENT } from '../services/authSession';

/** @typedef {'idle'|'working'|'paused'|'break'|'completed'} ExecutionPhase */

const AppStateContext = createContext(null);

const initialState = {
  activeTask: null,
  scheduleData: [],
  actionCue: null,
  selectedBlock: null,
  executionState: {},
  currentTaskId: null,
  nextTaskId: null,
  session: {
    phase: /** @type {ExecutionPhase} */ ('idle'),
    activeTaskId: null,
    activeBlockId: null,
    focusOverlayOpen: false,
  },
  blockAwareness: {
    dateKey: null,
    nowMinutes: 0,
    currentBlock: null,
    nextBlock: null,
    upcomingBreak: null,
    upcomingCommitment: null,
  },
  focusRequest: null,
  assistantAway: false,
};

const reducer = (state, action) => {
  switch (action.type) {
    case 'SET_ACTIVE_TASK':
      return { ...state, activeTask: action.payload };
    case 'SET_SCHEDULE':
      return { ...state, scheduleData: action.payload || [] };
    case 'SET_ACTION_CUE':
      return { ...state, actionCue: action.payload || null };
    case 'SET_SELECTED_BLOCK':
      return { ...state, selectedBlock: action.payload || null };
    case 'SET_EXECUTION_STATE':
      return {
        ...state,
        executionState: action.payload?.executionState || {},
        currentTaskId: action.payload?.currentTaskId || null,
        nextTaskId: action.payload?.nextTaskId || null,
        activeTask: action.payload?.activeTask ?? state.activeTask,
      };
    case 'SET_SESSION':
      return {
        ...state,
        session: {
          ...state.session,
          ...(action.payload || {}),
        },
      };
    case 'SET_BLOCK_AWARENESS':
      return {
        ...state,
        blockAwareness: {
          ...state.blockAwareness,
          ...(action.payload || {}),
        },
      };
    case 'SET_FOCUS_REQUEST':
      return {
        ...state,
        focusRequest: action.payload ?? null,
      };
    case 'SET_ASSISTANT_AWAY':
      return {
        ...state,
        assistantAway: Boolean(action.payload),
      };
    case 'RESET_AUTH_STATE':
      return {
        ...initialState,
        session: { ...initialState.session },
        blockAwareness: { ...initialState.blockAwareness },
      };
    case 'UPDATE_TASK_STATUS': {
      const { id, status, startedAt = null, completedAt = null } = action.payload || {};
      if (!id) return state;
      return {
        ...state,
        executionState: {
          ...state.executionState,
          [id]: {
            id,
            status,
            startedAt,
            completedAt,
          },
        },
      };
    }
    default:
      return state;
  }
};

export const AppStateProvider = ({ children }) => {
  const [state, dispatch] = useReducer(reducer, initialState);

  useEffect(() => {
    const reset = () => {
      dispatch({ type: 'RESET_AUTH_STATE' });
    };
    window.addEventListener(AUTH_UID_CHANGED_EVENT, reset);
    return () => window.removeEventListener(AUTH_UID_CHANGED_EVENT, reset);
  }, []);

  const value = useMemo(() => ({ state, dispatch }), [state]);
  return React.createElement(AppStateContext.Provider, { value }, children);
};

export const useAppState = () => {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
};

export const EXECUTION_PHASES = Object.freeze({
  IDLE: 'idle',
  WORKING: 'working',
  PAUSED: 'paused',
  BREAK: 'break',
  COMPLETED: 'completed',
});
