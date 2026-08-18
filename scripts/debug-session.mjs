import { runSchedule } from '../src/execution/engine/runSchedule.js';

const BASE = '2026-08-04';
const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const tasks = [
  { id: 'thesis', title: 'Research thesis chapter', estimatedDuration: 180, energy: 'high', priority: 5, projectId: 'p1' },
  { id: 'design', title: 'Design system architecture', estimatedDuration: 90, energy: 'high', priority: 4, projectId: 'p1' },
  { id: 'essay', title: 'Write essay draft', estimatedDuration: 60, energy: 'medium', priority: 4, projectId: 'p2' },
  { id: 'review', title: 'Review lecture notes', estimatedDuration: 45, energy: 'medium', priority: 3, projectId: 'p2' },
  { id: 'email', title: 'Reply to emails', estimatedDuration: 20, energy: 'low', priority: 2 },
  { id: 'inbox', title: 'Sort inbox', estimatedDuration: 15, energy: 'low', priority: 2 },
  { id: 'errand', title: 'Errand: post office', estimatedDuration: 30, energy: 'low', priority: 2 },
  { id: 'file', title: 'File receipts', estimatedDuration: 15, energy: 'low', priority: 1 },
];

const result = runSchedule({
  tasks,
  projects: [
    { id: 'p1', name: 'Thesis' },
    { id: 'p2', name: 'Coursework' },
  ],
  now: new Date(`${BASE}T07:00:00.000Z`),
  planFromDate: BASE,
  timezone: 'UTC',
  startTime: '08:00',
  endTime: '20:00',
  peakHours: ['09:00-12:00', '14:00-17:00'],
  recurringAnchors: [{
    id: 'sleep', title: 'Sleep', daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    startTime: '23:00', endTime: '07:00', rigidityLevel: 'hard',
  }],
  googleCalendarEvents: [{
    id: 'standup', title: 'Team standup',
    start: `${BASE}T10:30:00.000Z`, end: `${BASE}T11:00:00.000Z`,
    eventDate: BASE, startMinutes: 630, endMinutes: 660,
  }],
}, { optimize: false });

for (const day of result.timeline.days) {
  if (day.blocks.filter((b) => b.type === 'TASK').length === 0) continue;
  console.log(`\n=== ${day.dateKey} (task minutes: ${day.taskMinutes}) ===`);
  for (const block of day.blocks) {
    if (block.type === 'COMMITMENT') continue;
    const label = block.type === 'TASK'
      ? `${block.title}  [${block.sessionKind} ${block.positionInSession + 1}/${block.sessionTaskCount}]`
      : `${block.title ?? block.type}${block.recoveryKind ? ` (${block.recoveryKind})` : ''}`;
    console.log(
      `${fmt(block.startMinutes)}–${fmt(block.endMinutes)}`.padEnd(14),
      block.type.padEnd(11),
      label
    );
  }
}

console.log('\n--- sessions ---');
for (const s of result.sessions) {
  console.log(
    s.dateKey,
    `${fmt(s.startMinutes)}–${fmt(s.endMinutes)}`.padEnd(14),
    `${s.kind}`.padEnd(9),
    `q=${String(s.slotQuality).padEnd(4)}`,
    `energy=${s.energy}`.padEnd(14),
    s.tasks.map((t) => t.taskId).join(' + '),
    s.recovery ? `→ ${s.recovery.kind} ${s.recovery.endMinutes - s.recovery.startMinutes}m` : ''
  );
}
console.log('\nunscheduled:', result.unscheduledTasks.map((t) => t.id));
