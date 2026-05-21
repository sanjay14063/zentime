const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const getCommitmentWindow = (commitments, now) => {
  const nextCommitment = commitments.find((commitment) => new Date(commitment.start) > now);

  if (!nextCommitment) {
    return {
      label: 'Open canvas',
      detail: 'No hard stops on your radar yet.',
      minutesUntil: null,
    };
  }

  const minutesUntil = Math.max(
    0,
    Math.round((new Date(nextCommitment.start).getTime() - now.getTime()) / 60000)
  );

  if (minutesUntil < 45) {
    return {
      label: 'Tight window',
      detail: `${minutesUntil} min until ${nextCommitment.title || 'your next commitment'}.`,
      minutesUntil,
    };
  }

  if (minutesUntil < 120) {
    return {
      label: 'Short focus pocket',
      detail: `${minutesUntil} min of usable space before ${nextCommitment.title || 'your next commitment'}.`,
      minutesUntil,
    };
  }

  return {
    label: 'Prime focus window',
    detail: `${Math.floor(minutesUntil / 60)}h ${minutesUntil % 60}m before ${nextCommitment.title || 'your next commitment'}.`,
    minutesUntil,
  };
};

const buildMantra = (currentEnergy, workloadSignal) => {
  if (currentEnergy === 'high' && workloadSignal < 3) {
    return 'You have lift. Use it on the thing that actually moves the story.';
  }

  if (currentEnergy === 'low') {
    return 'Quiet progress still counts. Protect momentum before you chase intensity.';
  }

  if (workloadSignal >= 4) {
    return 'Reduce the surface area. A calm yes is stronger than five rushed maybes.';
  }

  return 'Stay deliberate. One well-finished block will beat a scattered day.';
};

export const buildZenForecast = ({
  currentEnergy = 'medium',
  tasks = [],
  nextTask = null,
  commitments = [],
  now = new Date(),
}) => {
  const incompleteTasks = tasks.filter((task) => !task.completed);
  const focusCandidates = incompleteTasks.slice(0, 3);
  const highEffortCount = incompleteTasks.filter((task) => {
    const effort = task.estimatedEffort || task.effort_level;
    return effort === 'high';
  }).length;

  const commitmentWindow = getCommitmentWindow(commitments, now);
  const workloadSignal = focusCandidates.length + highEffortCount + (commitmentWindow.minutesUntil !== null && commitmentWindow.minutesUntil < 90 ? 1 : 0);

  let score = 60;
  score += currentEnergy === 'high' ? 18 : currentEnergy === 'low' ? -12 : 6;
  score -= clamp((focusCandidates.length - 2) * 6, 0, 18);
  score -= clamp(highEffortCount * 4, 0, 12);
  score -= commitmentWindow.minutesUntil !== null && commitmentWindow.minutesUntil < 45 ? 12 : 0;
  score += nextTask ? 8 : -6;
  score = clamp(score, 24, 96);

  let phase = 'Steady Flow';
  let weather = 'Clear';
  let auraClass = 'zen-forecast--clear';
  let bestMove = 'Start your next best task and ride the existing momentum.';
  let protect = 'Keep notifications and side quests out of the first focus block.';

  if (currentEnergy === 'high' && score >= 75) {
    phase = 'Deep Current';
    weather = 'Electric';
    auraClass = 'zen-forecast--electric';
    bestMove = nextTask
      ? `Go deep on "${nextTask.task.title}" while your energy is peaking.`
      : 'Capture one meaningful task and convert the energy into a real win.';
    protect = 'Avoid small admin tasks until after the first major push.';
  } else if (currentEnergy === 'low') {
    phase = 'Recovery Orbit';
    weather = 'Soft Haze';
    auraClass = 'zen-forecast--recovery';
    bestMove = nextTask
      ? `Shrink the start: open "${nextTask.task.title}" and do a five-minute entry move.`
      : 'Pick one low-friction task and let completion rebuild confidence.';
    protect = 'Do not schedule heavy cognitive work until your energy rises.';
  } else if (score < 55 || workloadSignal >= 4) {
    phase = 'Storm Guard';
    weather = 'Charged';
    auraClass = 'zen-forecast--storm';
    bestMove = 'Trim the plan before you execute. The strongest move is simplification.';
    protect = 'Too many competing priorities will dilute the day.';
  }

  return {
    score,
    phase,
    weather,
    auraClass,
    bestMove,
    protect,
    mantra: buildMantra(currentEnergy, workloadSignal),
    nextTaskTitle: nextTask?.task?.title || 'No clear task yet',
    windowLabel: commitmentWindow.label,
    windowDetail: commitmentWindow.detail,
    pulseLabel:
      currentEnergy === 'high'
        ? 'High energy'
        : currentEnergy === 'low'
          ? 'Low energy'
          : 'Balanced energy',
    pulseDetail:
      currentEnergy === 'high'
        ? 'This is a strong moment for difficult or creative work.'
        : currentEnergy === 'low'
          ? 'Protect the day with shorter starts and lower switching cost.'
          : 'You have enough fuel for steady progress without overreaching.',
  };
};
