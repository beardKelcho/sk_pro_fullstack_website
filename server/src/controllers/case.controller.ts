import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Project from '../models/Project';
import Equipment from '../models/Equipment';
import Case from '../models/Case';
import { assignInventory, returnInventory } from '../services/inventoryTransfer.service';
import { AppError } from '../types/common';
import logger from '../utils/logger';

// Benzersiz Case QR Kodu oluşturucu
const generateUniqueCaseQR = async (): Promise<string> => {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const qrPrefix = 'CASE-';
    let isUnique = false;
    let newQrCode = '';

    while (!isUnique) {
        let randomPart = '';
        for (let i = 0; i < 8; i++) {
            randomPart += characters.charAt(Math.floor(Math.random() * characters.length));
        }
        newQrCode = qrPrefix + randomPart;

        // Check if exists
        const existing = await Case.findOne({ qrCode: newQrCode });
        if (!existing) {
            isUnique = true;
        }
    }

    return newQrCode;
};

// Bekleyen kasa rezervasyon yapmaz. Çıkış anında stok tekrar kontrol edilir.
export const saveCase = async (req: Request, res: Response) => {
    try {
        const { name, description, project, items } = req.body;
        if (typeof name !== 'string' || !name.trim() || !Array.isArray(items) || !items.length) {
            throw new AppError('Kasa adı ve en az bir ekipman gereklidir', 400);
        }
        const quantities = new Map<string, number>();
        for (const item of items) {
            if (typeof item?.equipment !== 'string' || !mongoose.isObjectIdOrHexString(item.equipment) ||
                !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
                throw new AppError('Geçerli ekipman ve pozitif tam sayı miktar gereklidir', 400);
            }
            const id = item.equipment.toLowerCase();
            if (quantities.has(id)) throw new AppError('Aynı ekipman iki kez eklenemez', 400);
            quantities.set(id, item.quantity);
        }
        if (project != null && (!mongoose.isObjectIdOrHexString(project) ||
            !await Project.exists({ _id: project, status: { $nin: ['COMPLETED', 'CANCELLED'] } }))) {
            throw new AppError('Açık bir proje seçin', 400);
        }
        const stock = await Equipment.find({ _id: { $in: [...quantities.keys()] } })
            .select('name quantity status currentProject trackingType').lean();
        if (stock.length !== quantities.size) throw new AppError('Ekipman bulunamadı', 400);
        for (const item of stock) {
            const count = quantities.get(String(item._id));
            if (!count || item.status !== 'AVAILABLE' || item.currentProject || item.quantity < count ||
                (item.trackingType === 'SERIALIZED' && count !== 1)) {
                throw new AppError(item.name + ' için yeterli müsait stok yok', 400);
            }
        }
        const fields = {
            name: name.trim(), description: typeof description === 'string' ? description.trim() : '',
            project: project ?? null, items: [...quantities].map(([equipment, quantity]) => ({ equipment, quantity })),
        };
        if (req.params.id) {
            if (!mongoose.isObjectIdOrHexString(req.params.id)) throw new AppError('Geçersiz kasa', 400);
            const updated = await Case.findOneAndUpdate({ _id: req.params.id, status: 'PENDING' },
                { $set: fields }, { new: true, runValidators: true });
            if (!updated) throw new AppError('Bekleyen kasa bulunamadı', 409);
            return res.json({ success: true, case: updated });
        }
        const created = await Case.create({
            ...fields, qrCode: await generateUniqueCaseQR(), createdBy: req.user?.id, status: 'PENDING',
        });
        return res.status(201).json({ success: true, message: 'Kasa başarıyla oluşturuldu', case: created });
    } catch (error) {
        if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, message: error.message });
        logger.error('Kasa kaydetme hatası:', error);
        return res.status(500).json({ success: false, message: 'Kasa kaydedilemedi' });
    }
};

export const deletePendingCase = async (req: Request, res: Response) => {
    try {
        if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ success: false, message: 'Geçersiz kasa' });
        const deleted = await Case.findOneAndDelete({ _id: req.params.id, status: 'PENDING' });
        if (!deleted) return res.status(409).json({ success: false, message: 'Bekleyen kasa bulunamadı' });
        return res.json({ success: true });
    } catch (error) {
        logger.error('Kasa silme hatası:', error);
        return res.status(500).json({ success: false, message: 'Kasa silinemedi' });
    }
};

// 2. Kasa Listesini Getir (Get all cases)
export const getCases = async (req: Request, res: Response) => {
    try {
        const cases = await Case.find()
            .populate('project', 'name status')
            .populate('createdBy', 'name')
            .populate({
                path: 'items.equipment',
                select: 'name model brand serialNumber',
            })
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            cases,
        });
    } catch (error) {
        logger.error('Kasaları getirme hatası:', error);
        res.status(500).json({
            success: false,
            message: 'Kasalar getirilirken bir hata meydana geldi',
        });
    }
};

// 3. Tek Kasa Detayını Getir
export const getCaseById = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const caseItem = await Case.findById(id)
            .populate('project', 'name status')
            .populate('createdBy', 'name')
            .populate({
                path: 'items.equipment',
                select: 'name model brand serialNumber quantity',
            });

        if (!caseItem) {
            return res.status(404).json({
                success: false,
                message: 'Kasa bulunamadı',
            });
        }

        res.status(200).json({
            success: true,
            case: caseItem,
        });
    } catch (error) {
        logger.error('Kasa detayı getirme hatası:', error);
        res.status(500).json({
            success: false,
            message: 'Kasa getirilirken bir hata meydana geldi',
        });
    }
};

// 4. Kasa QR Okutma (Kasa İçeriğini İşle)
export const processCaseQR = async (req: Request, res: Response) => {
    const session = await mongoose.startSession();
    try {
        const { qrCode } = req.body;
        if (typeof qrCode !== 'string' || !qrCode.trim()) throw new AppError('QR Kod gereklidir', 400);
        const processed = await session.withTransaction(async () => {
            const box = await Case.findOne({ qrCode: qrCode.trim().toUpperCase() }).session(session);
            if (!box) throw new AppError('Geçersiz Kasa QR Kodu', 404);
            if (box.status !== 'PENDING') throw new AppError('Bu kasa zaten işlenmiş', 409);
            if (req.body.expectedUpdatedAt !== undefined && req.body.expectedUpdatedAt !== box.updatedAt.toISOString()) {
                throw new AppError('Kasa değiştirildi. İçeriğini yeniden kontrol edip okutun.', 409);
            }
            if (!box.project) throw new AppError('Kasaya proje atanmamış', 400);
            // Claim in the same transaction. Concurrent scans retry and see PROCESSED.
            box.status = 'PROCESSED';
            for (const item of box.items) {
                const assigned = await assignInventory(item.equipment.toString(), box.project.toString(), item.quantity,
                    req.user?.id, session, `[Kasa: ${box.name}] içeriği projeye atandı.`, box._id as mongoose.Types.ObjectId);
                item.assignment = assigned._id as mongoose.Types.ObjectId;
            }
            await box.save({ session });
            return box;
        });
        return res.status(200).json({ success: true, message: 'Kasa projeye atandı', case: processed });
    } catch (error) {
        logger.error('Kasa QR işleme hatası:', error);
        return res.status(error instanceof AppError ? error.statusCode : 500)
            .json({ success: false, message: (error as Error).message });
    } finally {
        await session.endSession();
    }
};

// A second scan opens reconciliation. Only explicitly counted units move.
export const receiveCase = async (req: Request, res: Response) => {
    try {
        const { qrCode, expectedUpdatedAt, expectedVersion, items } = req.body;
        if (typeof qrCode !== 'string' || !qrCode.trim() || !Array.isArray(items) || !items.length ||
            typeof expectedUpdatedAt !== 'string' || !Number.isSafeInteger(expectedVersion)) {
            throw new AppError('Kasa ve teslim adetleri gereklidir', 400);
        }
        const result = await mongoose.connection.transaction(async session => {
            const box = await Case.findOne({ qrCode: qrCode.trim().toUpperCase() }).session(session);
            if (!box) throw new AppError('Kasa bulunamadı', 404);
            if (!['PROCESSED', 'RETURN_PENDING'].includes(box.status) ||
                box.updatedAt.toISOString() !== expectedUpdatedAt || box.__v !== expectedVersion) {
                throw new AppError('Kasa değişti. Yeniden kontrol edip okutun.', 409);
            }
            const seen = new Set<string>();
            for (const entry of items) {
                if (!entry || typeof entry.assignment !== 'string' || seen.has(entry.assignment)) {
                    throw new AppError('Geçersiz veya tekrarlanan kasa satırı', 400);
                }
                seen.add(entry.assignment);
                const line = box.items.find(row => row.assignment?.toString() === entry.assignment);
                const counts = [entry.returned, entry.damaged, entry.missing];
                if (!line || !counts.every(n => Number.isSafeInteger(n) && n >= 0)) {
                    throw new AppError('Geçersiz kasa satırı veya teslim adedi', 400);
                }
                const total = entry.returned + entry.damaged + entry.missing;
                if (total < 1 || total > line.quantity - line.returned - line.damaged - line.missing) {
                    throw new AppError('Teslim adedi kalan miktara uygun değil', 400);
                }
                if (!await Equipment.exists({ _id: entry.assignment, currentCase: box._id,
                    currentProject: box.project }).session(session)) {
                    throw new AppError('Ekipman kasaya bağlı değil', 409);
                }
                for (const [field, condition] of [['damaged', 'DAMAGED'], ['missing', 'MISSING'], ['returned', 'AVAILABLE']] as const) {
                    if (entry[field]) await returnInventory(entry.assignment, entry[field], req.user?.id, session, condition);
                }
            }
            return Case.findById(box._id).session(session).orFail();
        });
        return res.status(200).json({ success: true, case: result });
    } catch (error) {
        if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, message: error.message });
        logger.error('Kasa teslim hatası:', error);
        return res.status(500).json({ success: false, message: 'Kasa teslimi kaydedilemedi' });
    }
};
