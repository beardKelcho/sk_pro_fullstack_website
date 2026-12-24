import { Request, Response } from 'express';
import { isStaging } from '../config/staging';
import { storeFile, libraryPrefix, removeFile } from '../services/stagingFiles';
import Media from '../models/Media';
import About from '../models/About';
import { SiteContent } from '../models/SiteContent';
import ShowcaseProject from '../models/ShowcaseProject';
import { uploadToCloudinary, cloudinary } from '../services/cloudinaryService';
import logger from '../utils/logger';

export const getMedia = async (req: Request, res: Response) => {
    try {
        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 20;
        const type = req.query.type as string;

        const query: Record<string, unknown> = {};
        if (type) query.type = type;

        const total = await Media.countDocuments(query);
        const media = await Media.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit);

        res.json({
            success: true,
            data: media,
            pagination: {
                current: page,
                pages: Math.ceil(total / limit),
                total
            }
        });
    } catch (error) {
        logger.error('Get Media Error:', error);
        res.status(500).json({ success: false, message: 'Medya listelenirken hata oluştu' });
    }
};

export const uploadMedia = async (req: Request, res: Response) => {
    let stagedPath: string | undefined;
    try {
        if (!req.file?.buffer?.length) {
            return res.status(400).json({ success: false, message: 'Desteklenen bir görsel veya video dosyası seçin' });
        }

        const file = req.file;
        // Determine resource type based on mimetype
        const resourceType = file.mimetype.startsWith('video') ? 'video' : 'image';

        const stored = isStaging() ? await storeFile(file, 'gallery', 'library') : null;
        stagedPath = stored?.path;
        const result = stored ? { secure_url: stored.url, public_id: undefined } :
            await uploadToCloudinary(file.buffer, file.originalname, {
                folder: 'skproduction/library',
                resource_type: resourceType
            });

        // Save to DB
        const media = await Media.create({
            url: result.secure_url,
            type: resourceType,
            name: file.originalname,
            publicId: result.public_id,
            createdAt: new Date()
        });

        res.status(201).json({
            success: true,
            message: 'Dosya başarıyla yüklendi',
            data: media
        });

    } catch (error) {
        if (stagedPath) await removeFile(stagedPath, 'library').catch(() => undefined);
        logger.error('Upload Media Error:', error);
        res.status(500).json({ success: false, message: 'Dosya yüklenirken hata oluştu' });
    }
};
export const deleteMedia = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        const media = await Media.findById(id);
        if (!media) {
            return res.status(404).json({ success: false, message: 'Medya bulunamadı' });
        }

        // Keep existing site content and project covers usable, including drafts.
        const sources = media.publicId ? [media.url, media.publicId] : [media.url];
        const references = await Promise.all([
            SiteContent.exists({ $or: [
                { 'data.videoUrl': { $in: sources } }, { 'data.backgroundVideo': { $in: sources } },
                { 'data.imageUrl': media.url }, { 'data.backgroundImage': media.url },
            ] }),
            ShowcaseProject.exists({ $or: [
                { videoUrl: { $in: sources } }, { coverUrl: media.url }, { imageUrls: media.url },
            ] }),
            About.exists({ imageUrl: media.url }),
        ]);
        if (references.some(Boolean)) {
            return res.status(409).json({
                success: false,
                message: 'Bu medya sitede veya bir vitrinde kullanılıyor. Önce ilgili içeriği değiştirip kaydedin.',
            });
        }

        if (isStaging()) {
            if (media.url.startsWith(libraryPrefix)) {
                await removeFile('gallery/' + media.url.slice(libraryPrefix.length), 'library');
            }
        } else if (media.publicId) {
            const deleted = await cloudinary.uploader.destroy(media.publicId, { resource_type: media.type });
            if (!['ok', 'not found'].includes(deleted?.result)) {
                return res.status(502).json({ success: false, message: 'Medya sağlayıcıdan silinemedi, kayıt korundu.' });
            }
        }

        // Delete from DB
        await Media.findByIdAndDelete(id);

        res.status(200).json({ success: true, message: 'Medya başarıyla silindi' });
    } catch (error) {
        logger.error('Delete Media Error:', error);
        res.status(500).json({ success: false, message: 'Medya silinirken hata oluştu' });
    }
};
