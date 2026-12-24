import { VersionHistory, Equipment } from '../models';
import { AppError } from '../types/common';
import mongoose from 'mongoose';
import logger from './logger';

/**
 * Versiyon geçmişi oluşturur
 * Resource'un değişikliklerini kaydeder ve versiyon numarası atar
 * @param resource - Kaynak tipi (Equipment, Project, vb.)
 * @param resourceId - Kaynak ID
 * @param oldData - Eski veri
 * @param newData - Yeni veri
 * @param changedBy - Değişikliği yapan kullanıcı ID
 * @param comment - Değişiklik yorumu (opsiyonel)
 * @example
 * await createVersionHistory('Equipment', equipmentId, oldData, newData, userId, 'Status güncellendi');
 */
export const createVersionHistory = async (
  resource: 'Equipment' | 'Project' | 'Task' | 'Client' | 'Maintenance',
  resourceId: mongoose.Types.ObjectId,
  oldData: unknown,
  newData: unknown,
  changedBy: mongoose.Types.ObjectId,
  comment?: string,
  session?: mongoose.ClientSession
): Promise<void> => {
  const lastVersion = await VersionHistory.findOne({ resource, resourceId })
    .sort({ version: -1 }).session(session || null).lean();
  let nextVersion = lastVersion ? lastVersion.version + 1 : 1;
  // Preserve the pre-update state for records created before history was enabled.
  if (!lastVersion && oldData) {
    await VersionHistory.create([{ resource, resourceId, version: nextVersion++, data: oldData,
      changes: [], changedBy, comment: 'İlk kayıtlı durum' }], { session });
  }
  await VersionHistory.create([{ resource, resourceId, version: nextVersion, data: newData,
    changes: extractChanges(oldData, newData), changedBy, comment }], { session });
};

/**
 * İki objeyi karşılaştır ve değişiklikleri çıkar
 */
const extractChanges = (oldData: unknown, newData: unknown): Array<{ field: string; oldValue: unknown; newValue: unknown }> => {
  const changes: Array<{ field: string; oldValue: unknown; newValue: unknown }> = [];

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

    // Deep comparison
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
 * Belirli bir versiyona rollback yapar
 * Resource'u seçilen versiyonun verisine geri döndürür
 * @param resource - Kaynak tipi
 * @param resourceId - Kaynak ID
 * @param version - Rollback yapılacak versiyon numarası
 * @param rolledBackBy - Rollback yapan kullanıcı ID
 * @returns Rollback başarılı mı?
 * @throws Versiyon bulunamadı veya resource bulunamadı hatası
 * @example
 * await rollbackToVersion('Equipment', equipmentId, 3, userId);
 */
export const rollbackToVersion = async (
  resource: 'Equipment' | 'Project' | 'Task' | 'Client' | 'Maintenance',
  resourceId: mongoose.Types.ObjectId,
  version: number,
  rolledBackBy: mongoose.Types.ObjectId
): Promise<boolean> => {
  if (!Number.isSafeInteger(version) || version < 1) throw new AppError('Geçersiz versiyon numarası', 400);
  const session = await mongoose.startSession();
  const effects: Array<() => Promise<unknown>> = [];
  try {
    await session.withTransaction(async () => {
      effects.length = 0;
      const snapshot = await VersionHistory.findOne({ resource, resourceId, version }).session(session);
      if (!snapshot) throw new AppError('Versiyon bulunamadı', 404);
      const data = snapshot.data as Record<string, unknown>;
      if (resource === 'Project') {
        // Reuse the normal transactional workflow, including stock returns and validation.
        const { default: service } = await import('../services/project.service');
        const fields = ['name', 'description', 'client', 'location', 'startDate', 'endDate', 'status',
          'budget', 'manager', 'contactPerson', 'contactEmail', 'contactPhone', 'team', 'equipment'];
        const restored: Record<string, unknown> = {};
        for (const field of fields) restored[field] = data[field] ?? (['team', 'equipment'].includes(field) ? [] : null);
        const referenceId = (value: unknown): string => String((value as { _id?: unknown })?._id || value);
        for (const field of ['client', 'manager']) if (restored[field]) restored[field] = referenceId(restored[field]);
        for (const field of ['team', 'equipment']) restored[field] = (restored[field] as unknown[]).map(referenceId);
        await service.updateProject(String(resourceId), { ...restored, userId: String(rolledBackBy) }, session, effects);
      } else if (resource === 'Equipment') {
        const current = await Equipment.findById(resourceId).session(session);
        if (!current) throw new AppError('Ekipman bulunamadı', 404);
        // Historical stock assignments cannot be replayed as plain document writes.
        for (const field of ['status', 'quantity', 'currentProject', 'currentCase', 'sourceEquipment', 'location', 'trackingType']) {
          if (JSON.stringify(current.get(field) ?? null) !== JSON.stringify(data[field] ?? null)) {
            throw new AppError('Stok durumu değişmiş. Atama, iade veya sayım işlemini envanter ekranından yapın.', 409);
          }
        }
        const oldData = current.toObject();
        for (const field of ['name', 'brand', 'model', 'description', 'notes', 'criticalStock']) current.set(field, data[field]);
        await current.save({ session });
        await createVersionHistory(resource, resourceId, oldData, current.toObject(), rolledBackBy, `Versiyon ${version} geri yüklendi`, session);
      } else {
        throw new AppError('Bu kayıt türü için sürüm geri yükleme desteklenmiyor', 400);
      }
      await VersionHistory.updateOne({ _id: snapshot._id }, { isRolledBack: true }, { session });
    });
    for (const effect of effects) {
      try { await effect(); } catch (error) { logger.error('Sürüm geri yüklendi; senkronizasyon başarısız', error); }
    }
    return true;
  } finally { await session.endSession(); }
};

/**
 * Resource'un versiyon geçmişini getirir
 * @param resource - Kaynak tipi
 * @param resourceId - Kaynak ID
 * @param page - Sayfa numarası (default: 1)
 * @param limit - Sayfa başına kayıt (default: 50)
 * @returns Versiyon geçmişi ve pagination bilgisi
 * @example
 * const { versions, total, page, totalPages } = await getVersionHistory('Equipment', equipmentId);
 */
export const getVersionHistory = async (
  resource: 'Equipment' | 'Project' | 'Task' | 'Client' | 'Maintenance',
  resourceId: mongoose.Types.ObjectId,
  page: number = 1,
  limit: number = 50
) => {
  const skip = (page - 1) * limit;

  const [versions, total] = await Promise.all([
    VersionHistory.find({
      resource,
      resourceId,
    })
      .populate('changedBy', 'name email')
      .sort({ version: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    VersionHistory.countDocuments({
      resource,
      resourceId,
    }),
  ]);

  return {
    versions,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
};

