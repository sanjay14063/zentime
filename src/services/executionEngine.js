const stateStore = {
  executionState: {},
  currentTaskId: null,
  nextTaskId: null,
  scheduleData: [],
};

const clone = (value) => JSON.parse(JSON.stringify(value));

const getOrderedTasks = (schedule = []) =>
  [...schedule]
    .filter((item) => item?.taskId)
    .sort((a, b) => {
      const startDiff = Number(a.startMinutes || 0) - Number(b.startMinutes || 0);
      if (startDiff !== 0) return startDiff;
      return Number(a.endMinutes || 0) - Number(b.endMinutes || 0);
    });

const ensureTaskState = (taskId) => {
  if (!stateStore.executionState[taskId]) {
    stateStore.executionState[taskId] = {
      id: taskId,
      status: 'pending',
      startedAt: null,
      completedAt: null,
    };
  }
  return stateStore.executionState[taskId];
};

const computeNextTaskId = (orderedTasks, currentTaskId = null) => {
  const ids = orderedTasks.map((item) => item.taskId);
  const currentIndex = currentTaskId ? ids.indexOf(currentTaskId) : -1;
  const scan = currentIndex >= 0 ? ids.slice(currentIndex + 1) : ids;
  const candidate = scan.find((id) => {
    const task = ensureTaskState(id);
    return task.status !== 'completed' && task.status !== 'skipped';
  });
  if (candidate) return candidate;
  return ids.find((id) => {
    const task = ensureTaskState(id);
    return task.status !== 'completed' && task.status !== 'skipped';
  }) || null;
};

const refreshPointers = (scheduleArg) => {
  const ordered = getOrderedTasks(scheduleArg || stateStore.scheduleData);
  const activeEntry = Object.values(stateStore.executionState).find((task) => task.status === 'active');
  stateStore.currentTaskId = activeEntry?.id || null;
  stateStore.nextTaskId = computeNextTaskId(ordered, stateStore.currentTaskId);
};

export const getCurrentTask = (schedule, state = {}) => {
  if (schedule) stateStore.scheduleData = getOrderedTasks(schedule);
  if (state?.executionState) stateStore.executionState = clone(state.executionState);
  if (state?.currentTaskId !== undefined) stateStore.currentTaskId = state.currentTaskId;
  refreshPointers(schedule);
  if (!stateStore.currentTaskId) return null;
  return stateStore.executionState[stateStore.currentTaskId] || null;
};

export const getNextTask = (schedule, state = {}) => {
  if (schedule) stateStore.scheduleData = getOrderedTasks(schedule);
  if (state?.executionState) stateStore.executionState = clone(state.executionState);
  if (state?.currentTaskId !== undefined) stateStore.currentTaskId = state.currentTaskId;
  refreshPointers(schedule);
  if (!stateStore.nextTaskId) return null;
  return stateStore.executionState[stateStore.nextTaskId] || ensureTaskState(stateStore.nextTaskId);
};

export const startTask = (taskId) => {
  Object.values(stateStore.executionState).forEach((task) => {
    if (task.status === 'active') task.status = 'pending';
  });
  const task = ensureTaskState(taskId);
  task.status = 'active';
  task.startedAt = task.startedAt || new Date().toISOString();
  task.completedAt = null;
  stateStore.currentTaskId = taskId;
  refreshPointers();
  return getExecutionState();
};

export const completeTask = (taskId) => {
  const task = ensureTaskState(taskId);
  task.status = 'completed';
  task.completedAt = new Date().toISOString();
  if (stateStore.currentTaskId === taskId) stateStore.currentTaskId = null;
  refreshPointers();
  return getExecutionState();
};

export const skipTask = (taskId) => {
  const task = ensureTaskState(taskId);
  task.status = 'skipped';
  if (stateStore.currentTaskId === taskId) stateStore.currentTaskId = null;
  refreshPointers();
  return getExecutionState();
};

export const restoreTask = (taskId) => {
  const task = ensureTaskState(taskId);
  task.status = 'pending';
  task.completedAt = null;
  if (stateStore.currentTaskId === taskId) stateStore.currentTaskId = null;
  refreshPointers();
  return getExecutionState();
};

export const getExecutionState = () => ({
  executionState: clone(stateStore.executionState),
  currentTaskId: stateStore.currentTaskId,
  nextTaskId: stateStore.nextTaskId,
  activeTask: stateStore.currentTaskId ? stateStore.executionState[stateStore.currentTaskId] || null : null,
});

