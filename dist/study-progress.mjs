export function dateKey(date = new Date()) {
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function offsetDay(date, offset) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

export function studyWeek(date = new Date()) {
  const monday = offsetDay(date, -((date.getDay() + 6) % 7));
  return Array.from({length: 7}, (_, index) => offsetDay(monday, index));
}

export function studyProgress(logs, today, range) {
  const days = Array.from({length: range}, (_, index) => ({date: offsetDay(today, index - range + 1), seconds: 0}));
  const daily = new Map();
  const subjects = new Map();
  const first = dateKey(days[0].date);
  const last = dateKey(today);
  const monday = dateKey(studyWeek(today)[0]);
  let weekSeconds = 0;
  let rangeSeconds = 0;

  for (const log of logs) {
    const key = dateKey(new Date(log.started));
    daily.set(key, (daily.get(key) ?? 0) + log.seconds);
    if (key >= monday && key <= last) weekSeconds += log.seconds;
    if (key < first || key > last) continue;
    rangeSeconds += log.seconds;
    const subject = log.subject?.name || 'Unassigned';
    subjects.set(subject, (subjects.get(subject) ?? 0) + log.seconds);
  }

  for (const day of days) day.seconds = daily.get(dateKey(day.date)) ?? 0;
  let cursor = daily.has(last) ? today : offsetDay(today, -1);
  let streak = 0;
  while (daily.get(dateKey(cursor)) > 0) {
    streak += 1;
    cursor = offsetDay(cursor, -1);
  }
  return {days, weekSeconds, rangeSeconds, streak, subjects: [...subjects].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))};
}
