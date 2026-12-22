import mongoose from 'mongoose';
import { QRCode, QRScanHistory, Equipment, Project } from '../models';
import { AppError } from '../types/common';
import { generateQRCodeContent, generateQRCodeImage, parseQRCodeContent } from '../utils/qrGenerator';


// Types (could be moved to models/QRCode.ts or types/qr.ts)
export interface CreateQRCodeData {
    type: 'EQUIPMENT' | 'PROJECT' | 'CUSTOM';
    relatedId: string;
    relatedType: 'Equipment' | 'Project';
    title?: string;
    description?: string;
    userId: string;
}

export interface ScanQRCodeData {
    qrContent: string;
    action?: string;
    relatedItem?: string;
    relatedItemType?: string;
    notes?: string;
    location?: string;
    userId?: string;
}

class QrCodeService {

    async listQRCodes(page: number = 1, limit: number = 10, type?: string, isActive?: boolean, relatedType?: string) {
        const filters: Record<string, unknown> = {};
        if (type) filters.type = type;
        if (isActive !== undefined) filters.isActive = isActive;
        if (relatedType) filters.relatedType = relatedType;

        const skip = (page - 1) * limit;

        const [qrCodes, total] = await Promise.all([
            QRCode.find(filters)
                .select('-__v')
                .populate('createdBy', 'name email')
                .populate('lastScannedBy', 'name email')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            QRCode.countDocuments(filters)
        ]);

        return {
            qrCodes,
            total,
            page,
            totalPages: Math.ceil(total / limit)
        };
    }

    async createQRCode(data: CreateQRCodeData) {
        if (!data.type || !data.relatedId || !data.relatedType) {
            throw new AppError('QR kod tipi, ilişkili ID ve tip gereklidir', 400);
        }

        // Validate Related Item
        let relatedExists = false;
        if (data.relatedType === 'Equipment') {
            const item = await Equipment.findById(data.relatedId);
            if (item?.sourceEquipment) throw new AppError('Etiket için ana stok kaydını seçin', 400);
            relatedExists = !!item;
        } else if (data.relatedType === 'Project') {
            relatedExists = !!(await Project.findById(data.relatedId));
        }

        if (!relatedExists) {
            throw new AppError('İlişkili kayıt bulunamadı', 404);
        }

        const code = generateQRCodeContent(data.type, data.relatedId);

        const qrCode = new QRCode({
            code,
            type: data.type,
            relatedId: data.relatedId,
            relatedType: data.relatedType,
            title: data.title,
            description: data.description,
            createdBy: data.userId,
            isActive: true
        });

        // Handle duplicate code error explicitly (usually Mongoose 11000)
        // Wrapped in caller or here? Error wrapper in controller handles unknown, but let's check duplicates first?
        // Rely on index, catch in controller is safer for concurrency.

        await qrCode.save();
        const qrImage = await generateQRCodeImage(code);

        return { qrCode, qrImage };
    }

    async scanQRCode(data: ScanQRCodeData) {
        if (!data.qrContent) throw new AppError('QR kod içeriği gereklidir', 400);

        const parsed = parseQRCodeContent(data.qrContent);
        if (!parsed.isValid) throw new AppError('Geçersiz QR kod formatı', 400);

        return mongoose.connection.transaction(async session => {
            const qrCode = await QRCode.findOneAndUpdate(
                { code: data.qrContent, isActive: true },
                { $inc: { scanCount: 1 }, $set: { lastScannedAt: new Date(), lastScannedBy: data.userId } },
                { session, returnDocument: 'after' }
            );
            if (!qrCode) {
                if (await QRCode.exists({ code: data.qrContent }).session(session)) throw new AppError('Bu QR kod aktif değil', 403);
                throw new AppError('QR kod bulunamadı', 404);
            }
            const isEquipment = qrCode.relatedType === 'Equipment';
            const relatedItem = isEquipment
                ? await Equipment.findById(qrCode.relatedId).session(session)
                : await Project.findById(qrCode.relatedId).session(session);
            if (!relatedItem) throw new AppError('İlişkili kayıt bulunamadı', 404);
            const scanHistory = new QRScanHistory({
                qrCode: qrCode._id,
                equipment: isEquipment ? relatedItem._id : undefined,
                scannedBy: data.userId,
                action: data.action || 'VIEW',
                relatedItem: isEquipment ? data.relatedItem : relatedItem._id,
                relatedItemType: isEquipment ? data.relatedItemType : 'Project',
                notes: data.notes,
                location: data.location
            });
            await scanHistory.save({ session });
            return { qrCode, relatedItem, scanHistory };
        });
    }

    async getQRCodeById(id: string) {
        const qrCode = await QRCode.findById(id)
            .populate('createdBy', 'name email')
            .populate('lastScannedBy', 'name email');

        if (!qrCode) throw new AppError('QR kod bulunamadı', 404);

        let relatedItem = null;
        if (qrCode.relatedType === 'Equipment') {
            relatedItem = await Equipment.findById(qrCode.relatedId);
        } else if (qrCode.relatedType === 'Project') {
            relatedItem = await Project.findById(qrCode.relatedId);
        }

        const scanHistory = await QRScanHistory.find({ qrCode: qrCode._id })
            .select('-__v')
            .populate('scannedBy', 'name email')
            .sort({ scannedAt: -1 })
            .limit(50)
            .lean();

        return {
            qrCode,
            relatedItem,
            scanHistory
        };
    }

    async updateQRCode(id: string, data: { title?: string, description?: string, isActive?: boolean }) {
        const qrCode = await QRCode.findById(id);
        if (!qrCode) throw new AppError('QR kod bulunamadı', 404);

        if (data.title !== undefined) qrCode.title = data.title;
        if (data.description !== undefined) qrCode.description = data.description;
        if (data.isActive !== undefined) qrCode.isActive = data.isActive;

        await qrCode.save();
        return qrCode;
    }

    async deleteQRCode(id: string) {
        const qrCode = await QRCode.findById(id);
        if (!qrCode) throw new AppError('QR kod bulunamadı', 404);

        await mongoose.connection.transaction(async session => {
            await QRScanHistory.deleteMany({ qrCode: qrCode._id }, { session });
            await qrCode.deleteOne({ session });
        });
    }

    async regenerateQRImage(id: string) {
        const qrCode = await QRCode.findById(id);
        if (!qrCode) throw new AppError('QR kod bulunamadı', 404);

        return await generateQRCodeImage(qrCode.code);
    }
}

export default new QrCodeService();
