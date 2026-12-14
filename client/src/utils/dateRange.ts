// A date input represents a local calendar day. Preserve exact timestamps from other callers.
export const dayBoundary = (date: string, end = false) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(date + (end ? 'T23:59:59.999' : 'T00:00:00.000')).toISOString()
    : date;

export const dateInputValue = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

export const recentDays = (days: number, today = new Date()) => {
  const start = new Date(today);
  start.setDate(start.getDate() - days + 1);
  return { from: dateInputValue(start), to: dateInputValue(today) };
};
