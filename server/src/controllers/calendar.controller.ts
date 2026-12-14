import type { Request, Response } from 'express';
import { AppError } from '../types/common';
import { Maintenance, Project } from '../models';
import { hasPermission, Permission, Role } from '../config/permissions';
import logger from '../utils/logger';
import User from '../models/User';
import { calendarAuthUrl, exchangeCalendarToken, validCalendarState, Provider } from '../services/calendarOAuth';

const parseDate = (raw: unknown): Date | null => {
  if (typeof raw !== 'string' || !raw) return null;
  const d = new Date(raw);
  // Invalid date
  if (Number.isNaN(d.getTime())) return null;
  return d;
};

const parseCsv = (raw: unknown): string[] => {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
};

export const getCalendarEvents = async (req: Request, res: Response) => {
  try {
    const startDate = parseDate(req.query.startDate);
    const endDate = parseDate(req.query.endDate);
    const statuses = parseCsv(req.query.status);

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: 'startDate ve endDate parametreleri zorunludur',
      });
    }

    // Permissions: project view şart; maintenance opsiyonel
    const user = req.user;
    const role = user?.role as string;
    const userPermissions = (user?.permissions || []) as string[];
    const canViewMaintenance =
      role === Role.ADMIN ||
      role === Role.FIRMA_SAHIBI ||
      hasPermission(role, Permission.MAINTENANCE_VIEW, userPermissions);

    // Proje filtreleri (tarih aralığı ile overlap)
    const projectQuery: Record<string, unknown> = {
      $or: [
        { startDate: { $gte: startDate, $lte: endDate } },
        { endDate: { $gte: startDate, $lte: endDate } },
        { startDate: { $lte: startDate }, endDate: { $gte: endDate } },
      ],
    };
    if (statuses.length > 0) {
      // legacy -> yeni statü
      const normalized = statuses.flatMap(s => ['PLANNING', 'PENDING_APPROVAL'].includes(s) ? ['PLANNING', 'PENDING_APPROVAL'] : [s]);
      projectQuery.status = { $in: normalized };
    }

    const projects = req.query.projects === 'false' ? [] : await Project.find(projectQuery)
      .select('name status startDate endDate')
      .sort({ startDate: 1 })
      .lean();

    const maintenances = canViewMaintenance && req.query.maintenance !== 'false'
      ? await Maintenance.find({
        scheduledDate: { $gte: startDate, $lte: endDate },
        status: { $in: ['SCHEDULED', 'IN_PROGRESS'] },
      })
        .populate('equipment', 'name')
        .select('scheduledDate status equipment type')
        .sort({ scheduledDate: 1 })
        .lean()
      : [];

    const events = [
      ...projects.map((p: unknown) => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        id: (p as any)._id.toString(),
        type: 'project' as const,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        name: (p as any).name,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        status: (p as any).status,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        startDate: (p as any).startDate,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        endDate: (p as any).endDate || (p as any).startDate,
      })),
      ...maintenances.map((m: unknown) => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        id: (m as any)._id.toString(),
        type: 'maintenance' as const,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        name: typeof (m as any).equipment === 'object' && (m as any).equipment ? ((m as any).equipment as any).name || 'Bakım' : 'Bakım',
        status: (m as { status: string }).status,
        maintenanceType: (m as { type: string }).type,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        startDate: (m as any).scheduledDate,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        endDate: (m as any).scheduledDate,
      })),
    ];

    return res.status(200).json({
      success: true,
      events,
      range: { startDate, endDate },
      counts: {
        projects: projects.length,
        maintenances: maintenances.length,
        events: events.length,
      },
    });
  } catch (error) {
    logger.error('Calendar events hatası:', error);
    return res.status(500).json({ success: false, message: 'Takvim verileri alınamadı' });
  }
};

const toIcsDateTime = (d: Date) => {
  // YYYYMMDDTHHMMSSZ (UTC)
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  const mm = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const hh = pad(d.getUTCHours());
  const mi = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
};

const toIcsDate = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  const mm = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  return `${yyyy}${mm}${dd}`;
};

const escapeIcsText = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');

/**
 * iCal export (ICS)
 * GET /api/calendar/ics?startDate=...&endDate=...
 */
export const exportCalendarIcs = async (req: Request, res: Response) => {
  try {
    const startDate = parseDate(req.query.startDate);
    const endDate = parseDate(req.query.endDate);
    const statuses = parseCsv(req.query.status);

    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate ve endDate parametreleri zorunludur' });
    }

    const user = req.user;
    const role = user?.role as string;
    const userPermissions = (user?.permissions || []) as string[];
    const canViewMaintenance =
      role === Role.ADMIN ||
      role === Role.FIRMA_SAHIBI ||
      hasPermission(role, Permission.MAINTENANCE_VIEW, userPermissions);

    const projectQuery: Record<string, unknown> = {
      $or: [
        { startDate: { $gte: startDate, $lte: endDate } },
        { endDate: { $gte: startDate, $lte: endDate } },
        { startDate: { $lte: startDate }, endDate: { $gte: endDate } },
      ],
    };
    if (statuses.length > 0) {
      const normalized = statuses.flatMap(s => ['PLANNING', 'PENDING_APPROVAL'].includes(s) ? ['PLANNING', 'PENDING_APPROVAL'] : [s]);
      projectQuery.status = { $in: normalized };
    }

    const projects = req.query.projects === 'false' ? [] : await Project.find(projectQuery).select('name status startDate endDate').sort({ startDate: 1 }).lean();

    const maintenances = canViewMaintenance && req.query.maintenance !== 'false'
      ? await Maintenance.find({
        scheduledDate: { $gte: startDate, $lte: endDate },
        status: { $in: ['SCHEDULED', 'IN_PROGRESS'] },
      })
        .populate('equipment', 'name')
        .select('scheduledDate status equipment type')
        .sort({ scheduledDate: 1 })
        .lean()
      : [];

    const now = new Date();
    const calName = 'SK Production Takvim';
    const lines: string[] = [];
    lines.push('BEGIN:VCALENDAR');
    lines.push('VERSION:2.0');
    lines.push('PRODID:-//SKPRO//Calendar//TR');
    lines.push(`X-WR-CALNAME:${escapeIcsText(calName)}`);
    lines.push('CALSCALE:GREGORIAN');
    lines.push('METHOD:PUBLISH');

    const addAllDayEvent = (uid: string, summary: string, start: Date, endInclusive: Date, description?: string) => {
      // ICS'de DTEND non-inclusive; endInclusive +1 day
      const dtStart = toIcsDate(start);
      const dtEnd = toIcsDate(new Date(Date.UTC(endInclusive.getUTCFullYear(), endInclusive.getUTCMonth(), endInclusive.getUTCDate() + 1)));
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${uid}`);
      lines.push(`DTSTAMP:${toIcsDateTime(now)}`);
      lines.push(`SUMMARY:${escapeIcsText(summary)}`);
      lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
      lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
      if (description) lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
      lines.push('END:VEVENT');
    };

    projects.forEach((p: unknown) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const start = new Date((p as any).startDate as any);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const end = new Date(((p as any).endDate || (p as any).startDate) as any);
      addAllDayEvent(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        `project-${(p as any)._id}@skpro`,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        `[Proje] ${(p as any).name}`,
        start,
        end,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        `Durum: ${(p as any).status}`
      );
    });

    maintenances.forEach((m: unknown) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const date = new Date((m as any).scheduledDate as any);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const eqName = typeof (m as any).equipment === 'object' && (m as any).equipment ? ((m as any).equipment as any).name || 'Ekipman' : 'Ekipman';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      addAllDayEvent(`maintenance-${(m as any)._id}@skpro`, `[Bakım] ${eqName}`, date, date, `Tip: ${(m as any).type || ''}`);
    });

    lines.push('END:VCALENDAR');

    const body = lines.join('\r\n');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="skpro-calendar.ics"');
    return res.status(200).send(body);
  } catch (error) {
    logger.error('Calendar iCal export hatası:', error);
    return res.status(500).json({ success: false, message: 'iCal export başarısız' });
  }
};

/**
 * iCal import (ICS)
 * POST /api/calendar/import
 * Body: { file: File (multipart/form-data) }
 */
export const importCalendarIcs = async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'iCal dosyası yüklenmedi' });
    }

    const fileContent = req.file.buffer.toString('utf-8');
    const lines = fileContent.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
    const events: Array<{ summary: string; startDate: Date; endDate: Date; description?: string; type: 'project' | 'maintenance' }> = [];
    const parseErrors: string[] = [];
    let event: { summary?: string; startDate?: Date; endDate?: Date; description?: string; allDay?: boolean } | undefined;
    for (const line of lines) {
      if (line.trim() === 'BEGIN:VEVENT') {
        event = {};
        continue;
      }
      if (!event) continue;
      if (line.trim() === 'END:VEVENT') {
        const { summary, startDate, endDate, description, allDay } = event;
        event = undefined;
        if (!summary || !startDate || !Number.isFinite(startDate.getTime()) ||
            (endDate && (!Number.isFinite(endDate.getTime()) || endDate < startDate || (allDay && +endDate === +startDate)))) {
          parseErrors.push(`${summary || 'İsimsiz etkinlik'} için başlık veya tarih geçersiz`);
          continue;
        }
        // In iCalendar the end of an all-day event is exclusive. Projects store an inclusive end.
        const end = endDate ? new Date(endDate.getTime() - (allDay ? 86400000 : 0)) : startDate;
        const type = /^\[(Bakım|Maintenance)\]/i.test(summary) ? 'maintenance' : 'project';
        events.push({ type, summary: summary.replace(/^\[(Proje|Project|Bakım|Maintenance)\]/i, '').trim(), startDate, endDate: end, description });
        continue;
      }
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const property = line.slice(0, colon).split(';')[0].toUpperCase();
      const value = line.slice(colon + 1).trim();
      if (property === 'SUMMARY') event.summary = unescapeIcsText(value);
      if (property === 'DESCRIPTION') event.description = unescapeIcsText(value);
      if (property === 'DTSTART') {
        event.allDay = /^\d{8}$/.test(value);
        event.startDate = parseIcsDate(value);
      }
      if (property === 'DTEND') event.endDate = parseIcsDate(value);
    }

    if (events.length === 0) {
      return res.status(400).json({ success: false, message: 'iCal dosyasında geçerli etkinlik bulunamadı' });
    }

    // Permissions kontrolü
    const user = req.user;
    const role = user?.role as string;
    const userPermissions = (user?.permissions || []) as string[];
    const canCreateProject =
      role === Role.ADMIN ||
      role === Role.FIRMA_SAHIBI ||
      hasPermission(role, Permission.PROJECT_CREATE, userPermissions);
    const canCreateMaintenance =
      role === Role.ADMIN ||
      role === Role.FIRMA_SAHIBI ||
      hasPermission(role, Permission.MAINTENANCE_CREATE, userPermissions);

    const result = {
      success: 0,
      failed: parseErrors.length,
      errors: parseErrors,
      projects: [] as unknown[],
      maintenances: [] as unknown[],
    };

    // Client model'ini import et (proje oluşturmak için)
    const Client = (await import('../models')).Client;

    // Varsayılan client bul veya oluştur (iCal import için)
    let defaultClient = canCreateProject && events.some(item => item.type === 'project')
      ? await Client.findOne({ name: 'iCal Import' }) : null;

    for (const event of events) {
      try {
        if (event.type === 'project' && canCreateProject) {
          // Proje oluştur
          if (!defaultClient) {
            defaultClient = await Client.create({ name: 'iCal Import', email: 'import@example.com', notes: 'iCal ile oluşturuldu' });
          }
          const project = await Project.create({
            name: event.summary || 'İsimsiz Proje',
            description: event.description || 'iCal import ile oluşturuldu',
            startDate: event.startDate,
            endDate: event.endDate,
            status: 'APPROVED', // Import edilen projeler onaylanmış olarak eklenir
            location: '',
            client: defaultClient._id,
            team: [],
            equipment: [],
          });
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          result.projects.push(project as any);
          result.success++;
        } else if (event.type === 'maintenance' && canCreateMaintenance) {
          // Bakım oluştur (ekipman bulunamazsa atlanır)
          // Bakım için ekipman gerekli, bu yüzden sadece proje oluşturuyoruz
          // İleride ekipman eşleştirme eklenebilir
          result.failed++;
          result.errors.push(`${event.summary}: Bakım için ekipman gerekli (şimdilik atlandı)`);
        } else {
          result.failed++;
          result.errors.push(`${event.summary}: Yetki yetersiz`);
        }
      } catch (error: unknown) {
        const appError = error as AppError;
        result.failed++;
        result.errors.push(`${event.summary}: ${appError?.message || (error as Error)?.message || 'Bilinmeyen hata'}`);
        logger.error('iCal import event oluşturma hatası:', error);
      }
    }

    return res.status(200).json({
      success: result.success > 0,
      message: `${result.success} etkinlik başarıyla içe aktarıldı, ${result.failed} etkinlik başarısız`,
      result,
    });
  } catch (error) {
    logger.error('Calendar iCal import hatası:', error);
    return res.status(500).json({ success: false, message: 'iCal import başarısız' });
  }
};

/**
 * iCal date parse (YYYYMMDD veya YYYYMMDDTHHMMSSZ formatı)
 */
const parseIcsDate = (dateStr: string): Date => {
  const fields = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(dateStr);
  if (!fields) return new Date(NaN);
  const [, year, month, day, hour = '0', minute = '0', second = '0'] = fields;
  const date = new Date(Date.UTC(+year, +month - 1, +day, +hour, +minute, +second));
  const expected = dateStr.length === 8 ? toIcsDate(date) : toIcsDateTime(date).slice(0, dateStr.length);
  return dateStr === expected ? date : new Date(NaN);
};

/**
 * iCal text unescape
 */
const unescapeIcsText = (text: string): string => {
  return text
    .replace(/\\n/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
};

// --- Google & Outlook OAuth API ---

const authUrl = (provider: Provider) => (req: Request, res: Response) => {
  if (!req.user?.id) return res.status(401).json({ message: 'Oturum gerekli' });
  try {
    return res.json(calendarAuthUrl(provider, String(req.user.id)));
  } catch (error) {
    if (error instanceof AppError) return res.status(error.statusCode).json({ message: error.message });
    return res.status(503).json({ message: 'Takvim bağlantı ayarlarını kontrol edin.' });
  }
};

const calendarCallback = (provider: Provider) => async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { code, state } = req.body;
  if (!userId || typeof code !== 'string' || !code) return res.status(400).json({ message: 'Geçersiz istek' });
  if (!validCalendarState(state, provider, String(userId))) {
    return res.status(403).json({ message: 'Bağlantı isteği geçersiz veya süresi dolmuş. Tekrar bağlanın.' });
  }
  try {
    const tokens = await exchangeCalendarToken(provider, { code });
    // Some providers omit the refresh token on reauthorization. Preserve the stored one.
    const fields = Object.fromEntries(Object.entries(tokens).map(([key, value]) => [`${provider}Tokens.${key}`, value]));
    const user = await User.findByIdAndUpdate(userId, { $set: fields });
    if (!user) return res.status(404).json({ message: 'Kullanıcı bulunamadı' });
    return res.json({ success: true });
  } catch {
    logger.error('Takvim sağlayıcısına bağlanılamadı', { provider });
    return res.status(502).json({ message: 'Takvim bağlantısı tamamlanamadı. Tekrar bağlanın.' });
  }
};

export const getGoogleAuthUrl = authUrl('google');
export const getOutlookAuthUrl = authUrl('outlook');
export const googleCallback = calendarCallback('google');
export const outlookCallback = calendarCallback('outlook');

export const getCalendarStatus = async (req: Request, res: Response) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const userId = req.user!.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const user = await User.findById(userId).select('+googleTokens.refreshToken +outlookTokens.refreshToken +googleTokens.expiryDate +outlookTokens.expiryDate');
    if (!user) {
      return res.status(404).json({ message: 'Kullanıcı bulunamadı' });
    }

    res.json({
      googleConnected: !!user.googleTokens?.refreshToken || (user.googleTokens?.expiryDate || 0) > Date.now(),
      outlookConnected: !!user.outlookTokens?.refreshToken || (user.outlookTokens?.expiryDate || 0) > Date.now()
    });
  } catch (error: unknown) {
    logger.error('Status Error', { error: (error as Error).message });
    res.status(500).json({ message: 'Sunucu hatası' });
  }
};
