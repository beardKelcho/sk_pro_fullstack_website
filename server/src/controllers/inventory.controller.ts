import { assignInventory, returnInventory } from '../services/inventoryTransfer.service';
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Equipment from '../models/Equipment';
import Case from '../models/Case';
import Category from '../models/Category';
import Location from '../models/Location';
import Maintenance from '../models/Maintenance';
import maintenanceService from '../services/maintenance.service';
import InventoryLog from '../models/InventoryLog';
import { AppError, AuthenticatedRequest } from '../types/common';
import logger from '../utils/logger';

import { InventoryRelations, withDisplayLocation } from '../utils/inventoryLocation';

export class InventoryController {

    // --- CATEGORY ---
    async createCategory(req: Request, res: Response) {
        try {
            const category = await Category.create(req.body);
            res.status(201).json({ success: true, data: category });
        } catch (error) {
            logger.error('Kategori oluşturma hatası:', error);
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    async getCategories(req: Request, res: Response) {
        try {
            const categories = await Category.find().populate('parent');
            res.status(200).json({ success: true, data: categories });
        } catch (error) {
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    async updateCategory(req: Request, res: Response) {
        try {
            const { id } = req.params;
            const category = await Category.findByIdAndUpdate(id, req.body, { returnDocument: 'after' });
            if (!category) return res.status(404).json({ success: false, message: 'Kategori bulunamadı' });
            res.status(200).json({ success: true, data: category });
        } catch (error) {
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    async deleteCategory(req: Request, res: Response) {
        try {
            const { id } = req.params;
            // Check if used
            const used = await Equipment.exists({ category: id });
            if (used) return res.status(400).json({ success: false, message: 'Bu kategori kullanılıyor, silinemez' });

            const category = await Category.findByIdAndDelete(id);
            if (!category) return res.status(404).json({ success: false, message: 'Kategori bulunamadı' });
            res.status(200).json({ success: true, message: 'Kategori silindi' });
        } catch (error) {
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    // --- LOCATION ---
    async createLocation(req: Request, res: Response) {
        try {
            const location = await Location.create(req.body);
            res.status(201).json({ success: true, data: location });
        } catch (error) {
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    async getLocations(req: Request, res: Response) {
        try {
            const locations = await Location.find();
            res.status(200).json({ success: true, data: locations });
        } catch (error) {
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    // --- ITEMS (EQUIPMENT) ---

    // 1. Create Item
    async createItem(req: Request, res: Response) {
        const session = await mongoose.startSession();
        session.startTransaction();
        try {
            const userId = (req as AuthenticatedRequest).user?.id;
            const { trackingType } = req.body;
            const serialNumber = typeof req.body.serialNumber === 'string' ? req.body.serialNumber.trim() : '';
            if (typeof req.body.name !== 'string' || !req.body.name.trim() || !mongoose.isValidObjectId(req.body.category)) {
                throw new AppError('Ürün adı ve kategori gereklidir', 400);
            }

            if (['IN_USE', 'RETURN_PENDING'].includes(req.body.status) || req.body.currentProject || req.body.currentCase) throw new AppError('Önce müsait stok oluşturup proje atama işlemini kullanın', 400);
            // Validation
            if (trackingType === 'SERIALIZED') {
                if (!serialNumber) throw new AppError('Seri numaralı ürünler için seri no zorunludur', 400);
                req.body.quantity = 1; // Force quantity to 1
            }

            const item = await Equipment.create([{
                ...req.body, sourceEquipment: undefined, serialNumber: serialNumber || undefined, location: req.body.location || undefined,
            }], { session });
            const createdItem = item[0];

            // Log creation
            await InventoryLog.create([{
                equipment: createdItem._id,
                user: userId,
                action: 'CHECK_IN',
                quantityChanged: createdItem.quantity,
                toLocation: createdItem.location,
                notes: 'İlk giriş',
                date: new Date()
            }], { session });

            await session.commitTransaction();
            res.status(201).json({ success: true, data: createdItem });
        } catch (error: unknown) {
            await session.abortTransaction();
            if ((error as { code?: number }).code === 11000) {
                return res.status(409).json({ success: false, message: 'Bu seri numarası veya QR kodu zaten kayıtlı' });
            }
            logger.error('Ürün oluşturma hatası:', error);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            res.status((error as any).statusCode || 500).json({ success: false, message: (error as Error).message || 'Sunucu hatası' });
        } finally {
            session.endSession();
        }
    }

    // 2. Get Items
    async getItem(req: Request, res: Response) {
        try {
            const { id } = req.params;
            const item = await Equipment.findById(id)
                .populate('category')
                .populate('currentCase', 'name qrCode')
                .populate<Pick<InventoryRelations, 'location'>>('location')
                .populate<Pick<InventoryRelations, 'currentProject'>>('currentProject');

            if (!item) {
                return res.status(404).json({ success: false, message: 'Ekipman bulunamadı' });
            }

            const data = withDisplayLocation(item.toObject());
            const allocations = item.trackingType === 'BULK' && !item.sourceEquipment
                ? await Equipment.find({ sourceEquipment: item._id, status: { $in: ['IN_USE', 'RETURN_PENDING'] } })
                    .select('quantity currentProject currentCase status updatedAt').populate('currentProject', 'name location')
                    .populate('currentCase', 'name qrCode').lean()
                : [];

            res.status(200).json({ success: true, data: { ...data, allocations } });
        } catch (error) {
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    async getItems(req: Request, res: Response) {
        try {
            const { category, location, status, search, limit = 20, page = 1 } = req.query;
            const query: Record<string, unknown> = {};

            if (category) query.category = category;
            // Location is the return address while stock is checked out.
            if (location) {
                query.location = location;
                query.currentProject = null;
                query.status = { $nin: ['IN_USE', 'RETURN_PENDING', 'MISSING'] };
                query.quantity = { $gt: 0 };
            }
            if (status) query.status = location && ['IN_USE', 'RETURN_PENDING', 'MISSING'].includes(String(status)) ? { $in: [] } : status;
            if (status === 'AVAILABLE') {
                query.currentProject = null;
                query.quantity = { $gt: 0 };
            }

            if (search) {
                query.$text = { $search: search as string };
            }

            // Populate currentProject to get details
            const items = await Equipment.find(query)
                .select('-__v')
                .populate('category', 'name description')
                .populate('currentCase', 'name qrCode')
                .populate<Pick<InventoryRelations, 'location'>>('location', 'name type')
                .populate<Pick<InventoryRelations, 'currentProject'>>('currentProject', 'name location startDate endDate')
                .limit(Number(limit))
                .skip((Number(page) - 1) * Number(limit))
                .sort(req.query.sort === 'name' ? { name: 1, _id: 1 } : { createdAt: -1, _id: -1 })
                .lean();

            const transformedItems = items.map(withDisplayLocation);

            const total = await Equipment.countDocuments(query);

            res.status(200).json({
                success: true,
                data: transformedItems,
                pagination: {
                    total,
                    page: Number(page),
                    pages: Math.ceil(total / Number(limit))
                }
            });
        } catch (error) {
            logger.error('Get Items Error', { error });
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    // 7. Maintenance Operations
    async sendToMaintenance(req: Request, res: Response) {
        const session = await mongoose.startSession();
        session.startTransaction();
        try {
            const userId = (req as AuthenticatedRequest).user?.id;
            if (!userId) throw new AppError('Oturum gerekli', 401);
            const { id } = req.params;
            const { notes } = req.body;

            const item = await Equipment.findById(id).session(session);
            if (!item) throw new AppError('Ekipman bulunamadı', 404);

            if (item.status !== 'AVAILABLE' || item.currentProject) throw new AppError('Önce ekipmanı projeden depoya iade edin. Yalnızca müsait stok bakıma gönderilebilir.', 400);
            await maintenanceService.createMaintenance({
                equipment: id, type: 'REPAIR', priority: 'MEDIUM',
                description: notes || 'Envanterden bakım talebi', notes,
                scheduledDate: new Date(), status: 'IN_PROGRESS', assignedTo: userId, userId,
            }, session);
            item.status = 'MAINTENANCE';
            await session.commitTransaction();
            res.status(200).json({ success: true, message: 'Ekipman bakıma gönderildi', data: item });
        } catch (error: unknown) {
            await session.abortTransaction();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            res.status((error as any).statusCode || 500).json({ success: false, message: (error as Error).message || 'Sunucu hatası' });
        } finally {
            session.endSession();
        }
    }

    async assignToProject(req: Request, res: Response) {
        return this.transfer(req, res, false);
    }

    async returnToWarehouse(req: Request, res: Response) {
        return this.transfer(req, res, true);
    }

    private async transfer(req: Request, res: Response, returning: boolean) {
        const session = await mongoose.startSession();
        try {
            const { equipmentId, projectId, quantity, condition, expectedUpdatedAt } = req.body;
            const userId = (req as AuthenticatedRequest).user?.id;
            await session.withTransaction(async () => {
                if (expectedUpdatedAt !== undefined) {
                    if (!mongoose.isObjectIdOrHexString(equipmentId)) throw new AppError('Geçersiz ekipman ID', 400);
                    const current = await Equipment.findById(equipmentId).select('updatedAt').session(session);
                    if (!current || current.updatedAt?.toISOString() !== expectedUpdatedAt) {
                        throw new AppError('Stok değişti. Listeyi yenileyip tekrar deneyin.', 409);
                    }
                }
                if (returning) await returnInventory(equipmentId, quantity, userId, session, condition);
                else await assignInventory(equipmentId, projectId, quantity, userId, session);
            });
            const message = condition === 'MISSING' ? 'Ürün kayıp olarak işaretlendi'
                : condition === 'DAMAGED' ? 'Hasarlı ürün için bakım başlatıldı' : 'Ürün depoya iade edildi';
            res.status(200).json({ success: true, message: returning ? message : 'Ürün projeye atandı' });
        } catch (error) {
            const status = error instanceof AppError ? error.statusCode : 500;
            logger.error('Stok transferi hatası:', error);
            res.status(status).json({ success: false, message: (error as Error).message });
        } finally {
            await session.endSession();
        }
    }

    // 4. Get History
    async getHistory(req: Request, res: Response) {
        try {
            const { id } = req.params;
            const history = await InventoryLog.find({ equipment: id })
                .populate('user', 'name email')
                .populate('fromLocation')
                .populate('toLocation')
                .sort({ date: -1 });

            res.status(200).json({ success: true, data: history });
        } catch (error) {
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

    // 5. Update Item
    async updateItem(req: Request, res: Response) {
        const session = await mongoose.startSession();
        try {
            let updated;
            await session.withTransaction(async () => {
                const { id } = req.params;
                if (!mongoose.isValidObjectId(id)) throw new AppError('Geçersiz ekipman ID', 400);
                const item = await Equipment.findById(id).session(session);
                if (!item) throw new AppError('Ürün bulunamadı', 404);
                const { status, quantity, trackingType, location } = req.body;
                if (req.body.expectedUpdatedAt !== undefined && item.updatedAt?.toISOString() !== req.body.expectedUpdatedAt) {
                    throw new AppError('Stok değişti. Listeyi yenileyip tekrar deneyin.', 409);
                }
                const userId = (req as AuthenticatedRequest).user?.id;
                if (!userId) throw new AppError('Oturum gerekli', 401);
                const oldQuantity = item.quantity;
                const oldLocation = item.location;
                if (quantity !== undefined && quantity !== item.quantity) {
                    if (!Number.isSafeInteger(quantity) || quantity < 0) throw new AppError('Miktar sıfır veya pozitif tam sayı olmalıdır', 400);
                    if (item.currentProject || item.status !== 'AVAILABLE') throw new AppError('Stok sayımı yalnızca depodaki müsait ekipman için yapılabilir', 400);
                }
                if (status && status !== item.status && await Equipment.exists({ sourceEquipment: id }).session(session)) {
                    throw new AppError('Durum değişikliği için önce projedeki adetleri iade edin', 400);
                }
                if (trackingType && trackingType !== item.trackingType && (item.currentProject || await Equipment.exists({ sourceEquipment: id }).session(session))) {
                    throw new AppError('Projeye atanmış stok varken takip tipi değiştirilemez', 400);
                }
                if (location && location !== String(item.location)) {
                    if (item.currentProject) throw new AppError('Önce ekipmanı depoya iade edin', 400);
                    if (!mongoose.isValidObjectId(location) || !await Location.exists({ _id: location }).session(session)) throw new AppError('Konum bulunamadı', 400);
                }
                if (status && status !== item.status) {
                    if (['IN_USE', 'RETURN_PENDING'].includes(status) || item.currentProject) throw new AppError('Proje atama/iade işlemini kullanın', 400);
                    if (status === 'MAINTENANCE') {
                        await maintenanceService.createMaintenance({ equipment: id, type: 'REPAIR', description: req.body.notes || 'Envanterden bakım talebi', scheduledDate: new Date(), status: 'IN_PROGRESS', assignedTo: userId, userId }, session);
                    } else if (item.status === 'MAINTENANCE' && await Maintenance.exists({ equipment: id, status: 'IN_PROGRESS' }).session(session)) {
                        throw new AppError('Önce bakım kaydını tamamlayın veya iptal edin', 400);
                    }
                }
                for (const field of ['name', 'brand', 'model', 'category', 'status', 'quantity', 'trackingType', 'location', 'criticalStockLevel', 'subComponents', 'notes']) {
                    if (req.body[field] !== undefined) item.set(field, req.body[field]);
                }
                if (req.body.serialNumber !== undefined) item.serialNumber = req.body.serialNumber?.trim() || undefined;
                if (item.trackingType === 'SERIALIZED' && (item.quantity !== 1 || !item.serialNumber)) throw new AppError('Seri takipli ekipmanın miktarı 1 ve seri numarası dolu olmalıdır', 400);
                await item.save({ session });
                if (item.quantity !== oldQuantity) await InventoryLog.create([{ equipment: item._id, user: userId, action: 'COUNT_UPDATE', quantityChanged: item.quantity - oldQuantity, notes: 'Depo stok sayımı' }], { session });
                if (String(oldLocation) !== String(item.location)) await InventoryLog.create([{ equipment: item._id, user: userId, action: 'MOVE', quantityChanged: 0, fromLocation: oldLocation, toLocation: item.location }], { session });
                updated = item;
            });
            res.status(200).json({ success: true, data: updated });
        } catch (error) {
            logger.error('Ürün güncelleme hatası:', error);
            if ((error as { code?: number }).code === 11000) {
                return res.status(409).json({ success: false, message: 'Bu seri numarası veya QR kodu zaten kayıtlı' });
            }
            const statusCode = error instanceof AppError ? error.statusCode : error instanceof mongoose.Error.ValidationError ? 400 : 500;
            res.status(statusCode).json({ success: false, message: (error as Error).message });
        } finally { await session.endSession(); }
    }

    // 6. Delete Item
    async deleteItem(req: Request, res: Response) {
        try {
            const { id } = req.params;
            if (await Equipment.exists({ $or: [{ _id: id, currentProject: { $ne: null } }, { sourceEquipment: id }] }) || await Maintenance.exists({ equipment: id, status: { $in: ['IN_PROGRESS', 'SCHEDULED'] } })) return res.status(409).json({ success: false, message: 'Atanmış stoğu veya açık bakımı bulunan ekipman silinemez' });
            if (await Case.exists({ 'items.equipment': id, status: 'PENDING' })) {
                return res.status(409).json({ success: false, message: 'Önce ekipmanı bekleyen kasadan çıkarın' });
            }
            const item = await Equipment.findOneAndDelete({ _id: id, currentProject: null });

            if (!item) {
                return res.status(404).json({ success: false, message: 'Ürün bulunamadı' });
            }

            // Optional: Clean up execution logs or keep them?
            // Usually we keep logs even if item is deleted, but formatted carefully.
            // For now, simple deletion.

            res.status(200).json({ success: true, message: 'Ürün başarıyla silindi' });
        } catch (error) {
            logger.error('Ürün silme hatası:', error);
            res.status(500).json({ success: false, message: 'Sunucu hatası' });
        }
    }

}

export default new InventoryController();
