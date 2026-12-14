import { Request } from 'express';
import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog';
import logger from './logger';

export interface AuditLogData {
  user: string | null; // User ID (null for system actions)
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'VIEW' | 'EXPORT' | 'IMPORT' | 'LOGIN' | 'LOGOUT' | 'PERMISSION_CHANGE';
  resource: 'Equipment' | 'Project' | 'Task' | 'User' | 'Client' | 'Maintenance' | 'SiteImage' | 'SiteContent' | 'QRCode' | 'Notification' | 'PushSubscription' | 'NotificationSettings' | 'Widget' | 'System' | 'ReportSchedule' | 'SavedSearch' | 'Session';
  resourceId: string;
  changes?: Array<{
    field: string;
    oldValue: unknown;
    newValue: unknown;
  }>;
  metadata?: {
    ipAddress?: string;
    userAgent?: string;
    method?: string;
    endpoint?: string;
    [key: string]: unknown;
  };
}

/**
 * Create an audit log entry
 */
export const createAuditLog = async (data: AuditLogData): Promise<void> => {
  try {
    // resourceId'yi ObjectId'ye çevir (string ise)
    let resourceIdObjectId: mongoose.Types.ObjectId | undefined;
    if (typeof data.resourceId === 'string') {
      if (mongoose.Types.ObjectId.isValid(data.resourceId)) {
        resourceIdObjectId = new mongoose.Types.ObjectId(data.resourceId);
      } else if (!['bulk', 'all', 'default'].includes(data.resourceId)) {
        logger.warn('Geçersiz resourceId formatı:', data.resourceId);
        return; // Geçersiz ID ise audit log oluşturma
      }
    } else {
      resourceIdObjectId = data.resourceId as mongoose.Types.ObjectId;
    }

    // user field'ını ObjectId'ye çevir (string ise) veya null bırak
    let userObjectId: mongoose.Types.ObjectId | null = null;
    if (data.user) {
      if (typeof data.user === 'string') {
        // "system" veya geçersiz string'ler için null kullan
        if (data.user.toLowerCase() === 'system' || !mongoose.Types.ObjectId.isValid(data.user)) {
          logger.warn('Geçersiz user ID formatı (system veya invalid):', data.user);
          userObjectId = null; // System action olarak işaretle
        } else {
          userObjectId = new mongoose.Types.ObjectId(data.user);
        }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } else if (typeof data.user === 'object' && mongoose.Types.ObjectId.isValid(data.user as any)) {
        userObjectId = data.user as unknown as mongoose.Types.ObjectId;
      }
    }

    await AuditLog.create({
      user: userObjectId, // ObjectId veya null
      action: data.action,
      resource: data.resource,
      resourceId: resourceIdObjectId,
      changes: data.changes || [],
      metadata: resourceIdObjectId ? data.metadata || {} : { ...data.metadata, scope: data.resourceId },
    });
  } catch (error) {
    // Log error but don't throw - audit logging should not break the main flow
    logger.error('Audit log oluşturma hatası:', error);
  }
};

/**
 * Login işlemi için özel audit log fonksiyonu
 * Login sırasında req.user henüz yok, bu yüzden user ID'yi direkt alır
 */
export const logLoginAction = async (
  userId: string,
  req: Request
): Promise<void> => {
  try {
    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      logger.warn('Geçersiz user ID for login audit log:', userId);
      return;
    }

    await createAuditLog({
      user: userId,
      action: 'LOGIN',
      resource: 'User',
      resourceId: userId,
      metadata: {
        ipAddress: req.ip || req.socket?.remoteAddress || undefined,
        userAgent: req.get?.('user-agent') || undefined,
        method: req.method,
        endpoint: req.originalUrl || req.url,
      },
    });
  } catch (error) {
    // Audit log hatası ana işlemi engellemesin - sadece logla
    logger.error('Login audit log oluşturma hatası:', error);
  }
};

/**
 * Express request'ten audit log oluşturur
 * @param req - Express request objesi
 * @param action - Yapılan işlem (CREATE, UPDATE, DELETE, vb.)
 * @param resource - Kaynak tipi (Equipment, Project, vb.)
 * @param resourceId - Kaynak ID
 * @param changes - Değişiklikler (opsiyonel)
 * @example
 * await logAction(req, 'CREATE', 'Equipment', equipmentId, changes);
 */
export const logAction = async (
  req: Request,
  action: AuditLogData['action'],
  resource: AuditLogData['resource'],
  resourceId: string,
  changes?: AuditLogData['changes']
): Promise<void> => {
  try {
    // User ID'yi al, yoksa null kullan (system actions için)
    const userId = req.user?.id || req.user?._id?.toString() || null;
    
    // userId'nin geçerli bir ObjectId olup olmadığını kontrol et
    let validUserId: string | null = null;
    if (userId && typeof userId === 'string' && /^[0-9a-f]{24}$/i.test(userId)) {
      validUserId = userId;
    }
    
    await createAuditLog({
      user: validUserId || null, // null olabilir (system actions için)
      action,
      resource,
      resourceId,
      changes,
      metadata: {
        ipAddress: req.ip || req.socket?.remoteAddress || undefined,
        userAgent: req.get('user-agent') || undefined,
        method: req.method,
        endpoint: req.originalUrl || req.url,
      },
    });
  } catch (error) {
    // Audit log hatası ana işlemi engellemesin - sadece logla
    logger.error('Audit log oluşturma hatası:', error);
  }
};

/**
 * İki objeyi karşılaştırır ve değişiklikleri çıkarır
 * @param oldData - Eski veri
 * @param newData - Yeni veri
 * @returns Değişiklikler dizisi
 * @example
 * const changes = extractChanges(oldEquipment, newEquipment);
 * // [{ field: 'name', oldValue: 'Old Name', newValue: 'New Name' }]
 */
export const extractChanges = (oldData: unknown, newData: unknown): AuditLogData['changes'] => {
  const changes: AuditLogData['changes'] = [];
  
  if (!oldData || !newData) {
    return changes;
  }

  const allKeys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);
  
  allKeys.forEach((key) => {
    // Skip internal fields
    if (['_id', '__v', 'createdAt', 'updatedAt', 'password'].includes(key)) {
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const oldValue = (oldData as any)[key];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const newValue = (newData as any)[key];

    // Deep comparison for objects
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      changes.push({
        field: key,
        oldValue: oldValue !== undefined ? oldValue : null,
        newValue: newValue !== undefined ? newValue : null,
      });
    }
  });

  return changes;
};

/**
 * Filtrelenmiş audit log'ları getirir
 * @param filters - Filtre seçenekleri
 * @param filters.user - Kullanıcı ID (opsiyonel)
 * @param filters.resource - Kaynak tipi (opsiyonel)
 * @param filters.resourceId - Kaynak ID (opsiyonel)
 * @param filters.action - İşlem tipi (opsiyonel)
 * @param filters.startDate - Başlangıç tarihi (opsiyonel)
 * @param filters.endDate - Bitiş tarihi (opsiyonel)
 * @param filters.page - Sayfa numarası (default: 1)
 * @param filters.limit - Sayfa başına kayıt (default: 50)
 * @returns Filtrelenmiş audit log'ları ve pagination bilgisi
 * @example
 * const { logs, total, page, totalPages } = await getAuditLogs({ user: '123', page: 1, limit: 20 });
 */
export const getAuditLogs = async (filters: {
  user?: string;
  resource?: string;
  resourceId?: string;
  action?: string;
  startDate?: Date;
  endDate?: Date;
  page?: number;
  limit?: number;
}) => {
  const query: Record<string, unknown> = {};

  if (filters.user) {
    query.user = filters.user;
  }

  if (filters.resource) {
    query.resource = filters.resource;
  }

  if (filters.resourceId) {
    if (['bulk', 'all', 'default'].includes(filters.resourceId)) query['metadata.scope'] = filters.resourceId;
    else query.resourceId = filters.resourceId;
  }

  if (filters.action) {
    query.action = filters.action;
  }

  if (filters.startDate || filters.endDate) {
    query.createdAt = {};
    if (filters.startDate) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (query.createdAt as any).$gte = filters.startDate;
    }
    if (filters.endDate) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (query.createdAt as any).$lte = filters.endDate;
    }
  }

  const page = filters.page || 1;
  const limit = filters.limit || 50;
  const skip = (page - 1) * limit;

  // Performans optimizasyonu: lean() kullan ve populate'i optimize et
  const [logs, total] = await Promise.all([
    AuditLog.find(query)
      .populate('user', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(), // Lean query - daha hızlı
    AuditLog.countDocuments(query),
  ]);

  return {
    logs,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
};

