import { Request, Response } from 'express';
import { Equipment, Maintenance, User } from '../models';
import mongoose from 'mongoose';
import logger from '../utils/logger';
import maintenanceService from '../services/maintenance.service';
import { Permission, hasPermission } from '../config/permissions';
import { AppError } from '../types/common';

function maintenanceError(res: Response, error: unknown, message: string) {
  if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, message: error.message });
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return res.status(400).json({ success: false, message: 'Bakım alanlarını kontrol edin.' });
  }
  return res.status(500).json({ success: false, message });
}

// Do not require access to the full user directory to assign maintenance.
export const getMaintenanceAssignees = async (req: Request, res: Response) => {
  try {
    const user = req.user;
    if (!user || ![Permission.MAINTENANCE_CREATE, Permission.MAINTENANCE_UPDATE].some(
      permission => hasPermission(user.role, permission, user.permissions)
    )) {
      return res.status(403).json({ success: false, message: 'Bakım atama yetkiniz yok.' });
    }
    const users = await User.find({
      isActive: true,
      ...(req.user?.role === 'ADMIN' ? {} : { role: { $ne: 'ADMIN' } }),
    }).select('_id name role').sort({ name: 1 }).lean();
    res.json({ success: true, users });
  } catch (error) {
    maintenanceError(res, error, 'Bakım sorumluları yüklenemedi');
  }
};

// Tüm bakımları listele
export const getAllMaintenances = async (req: Request, res: Response) => {
  try {
    const {
      status,
      type,
      equipment,
      priority,
      search,
      startDate,
      endDate,
      sort = '-scheduledDate',
      page = 1,
      limit = 10,
    } = req.query;

    const filters: Record<string, unknown> = {};

    if (status) {
      filters.status = status;
    }

    if (type) {
      filters.type = type;
    }

    if (equipment) {
      filters.equipment = equipment;
    }

    if (priority) {
      filters.priority = priority;
    }

    // Tarih filtresi - scheduledDate aralığı
    if (startDate || endDate) {
      filters.scheduledDate = {};
      if (startDate) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (filters.scheduledDate as any).$gte = new Date(startDate as string);
      }
      if (endDate) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (filters.scheduledDate as any).$lte = new Date(endDate as string);
      }
    }

    const pageNumber = parseInt(page as string, 10);
    const limitNumber = parseInt(limit as string, 10);
    const skip = (pageNumber - 1) * limitNumber;

    const sortField = (sort as string).startsWith('-')
      ? (sort as string).substring(1)
      : (sort as string);
    const sortOrder = (sort as string).startsWith('-') ? -1 : 1;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sortOptions: any = {};
    sortOptions[sortField] = sortOrder;

    if (typeof search === 'string' && search.trim().length > 0) {
      const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escapedSearch, 'i');
      const matchingEquipment = await Equipment.find({ name: searchRegex }).select('_id').lean();
      const matchingEquipmentIds = matchingEquipment.map((item) => item._id);

      filters.$or = [
        { description: searchRegex },
        ...(matchingEquipmentIds.length > 0 ? [{ equipment: { $in: matchingEquipmentIds } }] : []),
      ];
    }

    const [maintenances, total] = await Promise.all([
      Maintenance.find(filters)
        .sort(sortOptions)
        .skip(skip)
        .limit(limitNumber)
        .populate('equipment', 'name type model')
        .populate('assignedTo', 'name email'),
      Maintenance.countDocuments(filters)
    ]);

    res.status(200).json({
      success: true,
      count: maintenances.length,
      total,
      page: pageNumber,
      totalPages: Math.ceil(total / limitNumber),
      maintenances,
    });
  } catch (error) {
    logger.error('Bakımları listeleme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Bakımlar listelenirken bir hata oluştu',
    });
  }
};

// Tek bir bakımın detaylarını getir
export const getMaintenanceById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz bakım ID',
      });
    }

    const maintenance = await Maintenance.findById(id)
      .populate('equipment', 'name type model serialNumber status')
      .populate('assignedTo', 'name email role');

    if (!maintenance) {
      return res.status(404).json({
        success: false,
        message: 'Bakım bulunamadı',
      });
    }

    res.status(200).json({
      success: true,
      maintenance,
    });
  } catch (error) {
    logger.error('Bakım detayları hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Bakım detayları alınırken bir hata oluştu',
    });
  }
};

// Yeni bakım oluştur
export const createMaintenance = async (req: Request, res: Response) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { equipment, type, priority, description, scheduledDate, status, assignedTo, cost, notes, parts, plannedEndDate, nextMaintenanceDate } = req.body;
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const userId = req.user!._id;

    if (!equipment || !type || !description || !scheduledDate || !assignedTo) {
      return res.status(400).json({
        success: false,
        message: 'Ekipman, tip, açıklama, planlanan tarih ve atanan kişi gereklidir',
      });
    }

    if (!mongoose.Types.ObjectId.isValid(equipment)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz ekipman ID',
      });
    }

    if (!mongoose.Types.ObjectId.isValid(assignedTo)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz kullanıcı ID',
      });
    }

    // Validate and sanitize cost
    const parsedCost = cost !== undefined && cost !== '' ? Number(cost) : undefined;
    if (parsedCost !== undefined && isNaN(parsedCost)) {
      return res.status(400).json({
        success: false,
        message: 'Maliyet geçerli bir sayı olmalıdır'
      });
    }

    // Validate date
    const parsedDate = new Date(scheduledDate);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz tarih formatı'
      });
    }

    const maintenance = await maintenanceService.createMaintenance({
      equipment,
      type,
      priority,
      description,
      scheduledDate: parsedDate,
      status,
      assignedTo,
      cost: parsedCost,
      parts, plannedEndDate, nextMaintenanceDate,
      notes,
      userId: userId as unknown as string
    }, session);

    const populatedMaintenance = await Maintenance.findById(maintenance._id)
      .populate('equipment', 'name type model')
      .populate('assignedTo', 'name email')
      .session(session);

    await session.commitTransaction();

    res.status(201).json({
      success: true,
      maintenance: populatedMaintenance,
    });
  } catch (error) {
    await session.abortTransaction();
    logger.error('Bakım oluşturma hatası:', error);
    maintenanceError(res, error, 'Bakım oluşturulurken bir hata oluştu');
  } finally {
    session.endSession();
  }
};

// Bakım güncelle
export const updateMaintenance = async (req: Request, res: Response) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const { equipment, type, priority, description, scheduledDate, completedDate, status, assignedTo, cost, notes, parts, plannedEndDate, nextMaintenanceDate } = req.body;
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const userId = req.user!._id;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz bakım ID',
      });
    }

    // Call Service
    const updatedMaintenance = await maintenanceService.updateMaintenance(id, {
      equipment, type, priority, description, scheduledDate, completedDate, status, assignedTo, cost, notes, parts, plannedEndDate, nextMaintenanceDate, userId: userId as unknown as string
    }, session);

    if (!updatedMaintenance) {
      await session.abortTransaction();
      return res.status(404).json({ success: false, message: 'Bakım bulunamadı' });
    }

    const populatedMaintenance = await Maintenance.findById(updatedMaintenance._id)
      .populate('equipment', 'name type model')
      .populate('assignedTo', 'name email')
      .session(session);

    await session.commitTransaction();

    res.status(200).json({
      success: true,
      maintenance: populatedMaintenance,
    });
  } catch (error: unknown) {
    await session.abortTransaction();
    logger.error('Bakım güncelleme hatası:', error);
    maintenanceError(res, error, 'Bakım güncellenirken bir hata oluştu');
  } finally {
    session.endSession();
  }
};

// Bakım sil
export const deleteMaintenance = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz bakım ID',
      });
    }

    const maintenance = await Maintenance.findById(id);

    if (!maintenance) {
      return res.status(404).json({
        success: false,
        message: 'Bakım bulunamadı',
      });
    }

    if (maintenance.status === 'IN_PROGRESS') {
      return res.status(400).json({
        success: false,
        message: 'Devam eden bakım silinemez',
      });
    }

    await maintenance.deleteOne();

    res.status(200).json({
      success: true,
      message: 'Bakım başarıyla silindi',
    });
  } catch (error) {
    logger.error('Bakım silme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Bakım silinirken bir hata oluştu',
    });
  }
};
