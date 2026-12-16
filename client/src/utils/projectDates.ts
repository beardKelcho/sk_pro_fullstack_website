import { dateInputValue } from './dateRange';

// Project form values are calendar days. Older forms wrote UTC midnight or
// 23:59:59.999Z while calendar drag-and-drop wrote local midnight.
export function projectDay(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const iso = date.toISOString();
  return /T(?:00:00:00\.000|23:59:59\.999)Z$/.test(iso) ? iso.slice(0, 10) : dateInputValue(date);
}

export const projectDate = (value: string) => new Date(projectDay(value) + 'T00:00:00');

export const projectDates = (start: string, end: string) => ({
  startDate: start + 'T00:00:00.000Z',
  endDate: end ? end + 'T23:59:59.999Z' : undefined,
});

export function projectDays(start: string, end: string) {
  const difference = Date.parse(projectDay(end || start)) - Date.parse(projectDay(start));
  return Number.isFinite(difference) ? Math.max(1, difference / 86400000 + 1) : 0;
}

export function moveProject(start: string, end: string, target: Date) {
  const last = new Date(target);
  last.setDate(last.getDate() + Math.max(0, projectDays(start, end) - 1));
  const dates = projectDates(dateInputValue(target), dateInputValue(last));
  return { ...dates, endDate: dates.endDate ?? dates.startDate };
}
