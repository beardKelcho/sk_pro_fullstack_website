import { dateInputValue } from '@/utils/dateRange';
import { projectDate, projectDates, projectDay, projectDays, moveProject } from '@/utils/projectDates';

describe('Proje günleri', () => {
  it('yeni kayıt ve düzenleme aynı takvim günlerini gösterir', () => {
    const dates = projectDates('2026-12-16', '2026-12-23');
    expect(dates.endDate).toBe('2026-12-23T23:59:59.999Z');
    expect(dateInputValue(projectDate(dates.endDate!))).toBe('2026-12-23');
    expect(projectDay('2026-12-23T00:00:00.000Z')).toBe('2026-12-23');
    expect(projectDays(dates.startDate, dates.endDate!)).toBe(8);
    expect(projectDays('2026-12-23', dates.endDate!)).toBe(1);
  });

  it('eski takvim sürüklemelerinin yerel gece yarısını korur', () => {
    expect(projectDay(new Date(2026, 11, 23).toISOString())).toBe('2026-12-23');
    expect(projectDay('')).toBe('');
    expect(projectDay('invalid')).toBe('');
    expect(projectDates('2026-12-23', '').endDate).toBeUndefined();
  });

  it('ay değişiminde ve yaz saati geçişinde aynı sayıda günü taşır', () => {
    expect(moveProject('2026-12-16', '2026-12-23T23:59:59.999Z', new Date(2027, 2, 26)))
      .toEqual(projectDates('2027-03-26', '2027-04-02'));
  });
});
