import { Request, Response } from 'express';
import { AppError } from '../types/common';
import { ReportSchedule } from '../models';
import logger from '../utils/logger';
import { logAction } from '../utils/auditLogger';
import { generateCronExpression, calculateNextRun, startScheduledReport, stopScheduledReport } from '../services/reportSchedule.service';

/**
 * Tüm rapor zamanlamalarını getir
 */
export const getReportSchedules = async (req: Request, res: Response) => {
  try {
    const schedules = await ReportSchedule.find({ createdBy: req.user?.id })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      schedules,
    });
  } catch (error) {
    logger.error('Rapor zamanlamaları getirme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Rapor zamanlamaları getirilemedi',
    });
  }
};

/**
 * Tek bir rapor zamanlamasını getir
 */
export const getReportScheduleById = async (req: Request, res: Response) => {
  try {
    const schedule = await ReportSchedule.findOne({
      _id: req.params.id,
      createdBy: req.user?.id,
    });

    if (!schedule) {
      return res.status(404).json({
        success: false,
        message: 'Rapor zamanlaması bulunamadı',
      });
    }

    res.status(200).json({
      success: true,
      schedule,
    });
  } catch (error) {
    logger.error('Rapor zamanlaması getirme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Rapor zamanlaması getirilemedi',
    });
  }
};

/**
 * Yeni rapor zamanlaması oluştur
 */
export const createReportSchedule = async (req: Request, res: Response) => {
  try {
    const { name, type, reportType, recipients, schedule, filters, format } = req.body;

    if (!name || !type || !reportType || !recipients || !schedule) {
      return res.status(400).json({
        success: false,
        message: 'Gerekli alanlar eksik',
      });
    }

    // Cron expression oluştur
    const cronExpression = generateCronExpression(schedule);
    if (!cronExpression) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz zamanlama ayarları',
      });
    }

    // Next run date hesapla
    const nextRun = calculateNextRun(schedule);

    const reportSchedule = await ReportSchedule.create({
      name,
      type,
      reportType,
      recipients: Array.isArray(recipients) ? recipients : [recipients],
      schedule: {
        ...schedule,
        cronExpression,
      },
      filters: filters || {},
      format: format || 'PDF',
      isActive: req.body.isActive ?? true,
      nextRun: req.body.isActive === false ? undefined : nextRun,
      createdBy: req.user?.id,
    });

    // Scheduled task'ı başlat
    startScheduledReport(reportSchedule);

    await logAction(req, 'CREATE', 'ReportSchedule', reportSchedule._id.toString());

    res.status(201).json({
      success: true,
      schedule: reportSchedule,
    });
  } catch (error: unknown) {
    const appError = error as AppError;
    logger.error('Rapor zamanlaması oluşturma hatası:', error);
    res.status(appError.statusCode || 400).json({
      success: false,
      message: appError?.message || (error as Error)?.message || 'Rapor zamanlaması oluşturulamadı',
    });
  }
};

/**
 * Rapor zamanlamasını güncelle
 */
export const updateReportSchedule = async (req: Request, res: Response) => {
  try {
    const schedule = await ReportSchedule.findOne({
      _id: req.params.id,
      createdBy: req.user?.id,
    });

    if (!schedule) {
      return res.status(404).json({
        success: false,
        message: 'Rapor zamanlaması bulunamadı',
      });
    }

    const { name, recipients, reportType, schedule: scheduleData, filters, format, isActive } = req.body;

    if (scheduleData) {
      const cronExpression = generateCronExpression({ ...schedule.schedule, ...scheduleData });
      if (!cronExpression) {
        return res.status(400).json({
          success: false,
          message: 'Geçersiz zamanlama ayarları',
        });
      }

      schedule.schedule = {
        ...schedule.schedule,
        ...scheduleData,
        cronExpression,
      };
      schedule.type = schedule.schedule.frequency;

    }

    if (name !== undefined) schedule.name = name;
    if (reportType !== undefined) schedule.reportType = reportType;
    if (recipients) schedule.recipients = Array.isArray(recipients) ? recipients : [recipients];
    if (filters) schedule.filters = filters;
    if (format) schedule.format = format;
    if (typeof isActive === 'boolean') schedule.isActive = isActive;

    if (!schedule.isActive) schedule.nextRun = undefined;
    else if (scheduleData || isActive === true) schedule.nextRun = calculateNextRun(schedule.schedule);
    await schedule.save();

    // Scheduled task'ı yeniden başlat
    startScheduledReport(schedule);

    await logAction(req, 'UPDATE', 'ReportSchedule', schedule._id.toString());

    res.status(200).json({
      success: true,
      schedule,
    });
  } catch (error: unknown) {
    const appError = error as AppError;
    logger.error('Rapor zamanlaması güncelleme hatası:', error);
    res.status(appError.statusCode || 400).json({
      success: false,
      message: appError?.message || (error as Error)?.message || 'Rapor zamanlaması güncellenemedi',
    });
  }
};

/**
 * Rapor zamanlamasını sil
 */
export const deleteReportSchedule = async (req: Request, res: Response) => {
  try {
    const schedule = await ReportSchedule.findOne({
      _id: req.params.id,
      createdBy: req.user?.id,
    });

    if (!schedule) {
      return res.status(404).json({
        success: false,
        message: 'Rapor zamanlaması bulunamadı',
      });
    }

    await ReportSchedule.deleteOne({ _id: schedule._id });
    stopScheduledReport(String(schedule._id));

    await logAction(req, 'DELETE', 'ReportSchedule', schedule._id.toString());

    res.status(200).json({
      success: true,
      message: 'Rapor zamanlaması silindi',
    });
  } catch (error) {
    logger.error('Rapor zamanlaması silme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Rapor zamanlaması silinemedi',
    });
  }
};

/**
 * Tüm aktif rapor zamanlamalarını başlat (server başlangıcında)
 */
export const startAllScheduledReports = async () => {
  try {
    const activeSchedules = await ReportSchedule.find({ isActive: true });

    for (const schedule of activeSchedules) {
      startScheduledReport(schedule);
    }

    logger.info(`${activeSchedules.length} aktif rapor zamanlaması başlatıldı`);
  } catch (error) {
    logger.error('Rapor zamanlamaları başlatma hatası:', error);
  }
};
