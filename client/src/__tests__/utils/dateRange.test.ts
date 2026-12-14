import { dateInputValue, dayBoundary, recentDays } from '@/utils/dateRange';

describe('Yerel takvim filtreleri', () => {
  it('tek günün ilk ve son milisaniyelerini kapsar', () => {
    const start = new Date(2026, 11, 14);
    const end = new Date(2026, 11, 14, 23, 59, 59, 999);
    expect(dayBoundary('2026-12-14')).toBe(start.toISOString());
    expect(dayBoundary('2026-12-14', true)).toBe(end.toISOString());
    expect(dateInputValue(start)).toBe('2026-12-14');
    expect(dateInputValue(end)).toBe('2026-12-14');
  });

  it('30 günlük aralık bugünü de içerir', () => {
    expect(recentDays(30, new Date(2026, 0, 7, 0, 1))).toEqual({ from: '2025-12-09', to: '2026-01-07' });
  });

  it('zaman damgası zaten verilmişse korur', () => {
    const timestamp = '2026-12-14T16:01:00+03:00';
    expect(dayBoundary(timestamp, true)).toBe(timestamp);
  });
});
