type Mode = 'week' | 'month';

export function calendarRange(date: Date, mode: Mode) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  if (mode === 'month') start.setDate(1);
  else start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const end = new Date(start);
  if (mode === 'month') end.setMonth(start.getMonth() + 1, 0);
  else end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

export function moveCalendar(date: Date, mode: Mode, direction: 1 | -1) {
  const result = new Date(date);
  if (mode === 'week') result.setDate(date.getDate() + direction * 7);
  else {
    result.setMonth(date.getMonth() + direction, 1);
    const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(date.getDate(), lastDay));
  }
  return result;
}
