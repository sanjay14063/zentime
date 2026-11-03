/** Curated Daily Zen lines. Keep concise; selection is day-of-year modulo. */

export const ZEN_QUOTES = [
  'The journey of a thousand miles begins with a single step.',
  'Focus on progress, not perfection.',
  'Small steps lead to big achievements.',
  'Your future is created by what you do today.',
  'Productivity is not about doing more, it\'s about doing what matters.',
  'Clarity comes from action, not thought.',
  'The best time to start was yesterday. The second best time is now.',
  'Excellence is not a skill, it\'s an attitude.',
  'Protect the next hour. The rest of the day will follow.',
  'One finished block is worth more than five half-starts.',
  'Quiet work still counts.',
  'Begin before you feel ready.',
  'Leave room between tasks. Space is part of the work.',
  'Do the next honest thing, not the most impressive one.',
  'Attention is a limited resource. Spend it on purpose.',
  'A short session kept is better than a long one abandoned.',
  'You do not need the whole day. You need the next twenty minutes.',
  'Finish the current thought before opening a new tab.',
  'Rest is a tool, not a reward you have to earn first.',
  'Reduce the list until it fits the hours you actually have.',
  'Stillness before starting prevents thrashing after.',
  'Make the task smaller until it can start.',
  'Consistency outruns intensity when the week gets long.',
  'The work is rarely the hard part. Starting is.',
  'Keep the promise you made this morning.',
  'If it matters, put it on the calendar. If it doesn\'t, let it go.',
  'A clear desk and a single focus beat a crowded plan.',
  'Study like you are building something, not proving something.',
  'Return to the page. The mind will settle after you sit down.',
  'Stop optimizing the plan and use the time in front of you.',
  'Good enough today compounds. Perfect later often never arrives.',
  'Let the timer hold the boundary so you don\'t have to.',
  'You can revise a draft. You cannot revise an empty page.',
  'Choose one outcome for this sitting. Ignore the rest until it ends.',
  'When energy is low, lower the bar and keep the streak.',
  'When energy is high, spend it on the difficult thing first.',
  'Walking away on time is also discipline.',
  'The day is not ruined because the morning slipped. Start now.',
  'Name the next action in a sentence you could actually do.',
  'Unread notifications are not assignments.',
  'A closed loop is calmer than an open one.',
  'Write it down so your head can stop rehearsing it.',
  'Depth needs uninterrupted minutes, not extra hours.',
  'Treat recovery as scheduled, not accidental.',
  'Tomorrow\'s self will thank you for ending on a clean stop.',
  'Skip the performance of busyness. Do the work.',
  'Patience with slow progress is still progress.',
  'The syllabus is a map. Today is one road.',
  'If you are stuck, change the size of the step, not the destination.',
  'Leave a breadcrumb for when you return: one line, one next move.',
  'Breathe once. Then open the file.',
  'You are allowed to do one thing at a time.',
  'Empty time is not wasted if it restores the next block.',
  'Prefer a boring method you will use over a clever one you won\'t.',
  'The point is not to fill the day. The point is to finish what you chose.',
  'Stay with the problem a little longer than is comfortable.',
];

/**
 * Day-of-year index matching the original homepage formula
 * (`new Date(year, 0, 0)` → Jan 1 is day 1).
 *
 * @param {Date} [date]
 * @returns {number}
 */
export function getDayOfYear(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 0);
  return Math.floor((date.getTime() - start.getTime()) / 86400000);
}

/**
 * @param {Date} [date]
 * @returns {string}
 */
export function getDailyZenQuote(date = new Date()) {
  const index = getDayOfYear(date) % ZEN_QUOTES.length;
  return ZEN_QUOTES[index];
}
