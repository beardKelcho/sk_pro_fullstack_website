import mongoose from 'mongoose';
import Category from '../models/Category';
import cron, { ScheduledTask } from 'node-cron';
import { ReportSchedule, IReportSchedule } from '../models/ReportSchedule';
import { getDataByType } from './export.service';
import { renderTable } from '../utils/reportDocument';
import { sendEmail } from '../utils/emailService';
import logger from '../utils/logger';
import { AppError } from '../types/common';

type Schedule = { frequency?: string; dayOfWeek?: number; dayOfMonth?: number; time?: string; cronExpression?: string };
const tasks = new Map<string, ScheduledTask>();
export function generateCronExpression(schedule: Schedule): string | null {
  let expression = schedule.frequency === 'CUSTOM' ? schedule.cronExpression : undefined;
  if (schedule.frequency !== 'CUSTOM') {
    if (!schedule.time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) return null;
    const [hour, minute] = schedule.time.split(':').map(Number);
    if (schedule.frequency === 'WEEKLY' && typeof schedule.dayOfWeek === 'number' && Number.isInteger(schedule.dayOfWeek) && schedule.dayOfWeek >= 0 && schedule.dayOfWeek <= 6) expression = `${minute} ${hour} * * ${schedule.dayOfWeek}`;
    if (schedule.frequency === 'MONTHLY' && typeof schedule.dayOfMonth === 'number' && Number.isInteger(schedule.dayOfMonth) && schedule.dayOfMonth >= 1 && schedule.dayOfMonth <= 31) expression = `${minute} ${hour} ${schedule.dayOfMonth} * *`;
  }
  return expression && cron.validate(expression) ? expression : null;
}
export function calculateNextRun(schedule: Schedule): Date {
  const expression = generateCronExpression(schedule);
  if (!expression) throw new AppError('Geçersiz rapor zamanlaması', 400);
  const task = cron.createTask(expression, () => undefined, { timezone: 'Europe/Istanbul' });
  // getNextRun is available only while a task is started.
  task.start();
  const next = task.getNextRun();
  task.destroy();
  if (!next) throw new AppError('Zamanlamanın bir sonraki çalışması hesaplanamadı', 400);
  return next;
}
export function stopScheduledReport(id: string) {
  tasks.get(id)?.destroy();
  tasks.delete(id);
}
export async function runScheduledReport(id: string) {
  const schedule = await ReportSchedule.findById(id);
  if (!schedule?.isActive) return;
  const types = schedule.reportType === 'ALL' || schedule.reportType === 'DASHBOARD'
    ? ['equipment', 'projects', 'tasks', 'maintenance'] : [schedule.reportType.toLowerCase()];
  const attachments = [];
  for (const type of types) {
    const filter: Record<string, unknown> = {};
    if (type === 'projects' && schedule.filters?.projectStatus) filter.status = schedule.filters.projectStatus;
    if (type === 'equipment' && schedule.filters?.equipmentType) {
      const category = schedule.filters.equipmentType;
      filter.category = mongoose.isValidObjectId(category) ? category :
        (await Category.findOne({ $or: [{ name: category }, { slug: category }] }).select('_id'))?._id || null;
    }
    if (schedule.filters?.dateRange?.start || schedule.filters?.dateRange?.end) {
      filter.createdAt = {
        ...(schedule.filters.dateRange.start ? { $gte: schedule.filters.dateRange.start } : {}),
        ...(schedule.filters.dateRange.end ? { $lte: schedule.filters.dateRange.end } : {}),
      };
    }
    const file = await renderTable(await getDataByType(type, filter), schedule.format.toLowerCase());
    attachments.push({ filename: `${type}.${file.extension}`, content: file.content, contentType: file.contentType });
  }
  const delivered = await sendEmail(schedule.recipients, `SK Production - ${schedule.name}`, '<p>İstediğiniz rapor dosyaları ektedir.</p>', undefined, attachments);
  if (!delivered) throw new Error('Rapor e-postası gönderilemedi');
  await ReportSchedule.updateOne({ _id: id }, { lastSent: new Date(), nextRun: calculateNextRun(schedule.schedule) });
}
export function startScheduledReport(schedule: IReportSchedule) {
  const id = String(schedule._id);
  stopScheduledReport(id);
  if (!schedule.isActive) return;
  const expression = generateCronExpression(schedule.schedule);
  if (!expression) throw new AppError('Geçersiz rapor zamanlaması', 400);
  tasks.set(id, cron.schedule(expression, async () => {
    try { await runScheduledReport(id); }
    catch (error) { logger.error(`Rapor zamanlaması hatası: ${id}`, error); }
  }, { timezone: 'Europe/Istanbul', noOverlap: true }));
}
