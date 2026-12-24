import path from 'path';
import fs from 'fs';
import { normalizePath, pathToUrl } from '../utils/pathNormalizer';
import { checkAndOptimizeImage } from '../utils/imageOptimizer';
import { isStaging } from '../config/staging';
import { storeFile, listPrivateFiles, removeFile } from './stagingFiles';
import { isCloudStorage } from '../config/storage';
import { ALL_UPLOAD_TYPES_WITH_ALL, normalizeUploadType } from '../config/uploadTypes';
import { uploadToCloudinary, deleteFromCloudinary } from './cloudinaryService';
import { uploadToS3, deleteFromS3 } from './s3Service';
import ManagedUpload from '../models/ManagedUpload';
import SiteImage from '../models/SiteImage';
import logger from '../utils/logger';

// Upload klasörünü tanımla
const uploadDir = path.join(process.cwd(), 'uploads');

function cloudProvider(): 's3' | 'cloudinary' {
    const provider = process.env.STORAGE_TYPE?.toLowerCase();
    if (provider === 's3' || provider === 'cloudinary') return provider;
    throw new Error('Bulut sağlayıcısı tanımlı değil');
}

const buildStorageTarget = (filenameOrPath: string, type: string): string => {
    const sanitizedInput = filenameOrPath.trim().replace(/\\/g, '/');
    return normalizePath(sanitizedInput, normalizeUploadType(type));
};

export interface FileInfo {
    filename: string;
    path: string;
    size: number;
    uploadedAt: Date;
    modifiedAt: Date;
    type: 'image' | 'video' | 'document';
    url: string;
    mimetype: string;
}

export interface PaginatedFiles {
    files: FileInfo[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
}

export interface UploadResult {
    filename: string;
    originalname: string;
    mimetype: string;
    size: number;
    url: string;
    path: string;
}

// MIME type helper
const getMimeType = (ext: string): string => {
    const mimeTypes: { [key: string]: string } = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.pdf': 'application/pdf',
        '.doc': 'application/msword',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xls': 'application/vnd.ms-excel',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.zip': 'application/zip',
        '.rar': 'application/x-rar-compressed',
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.mov': 'video/quicktime',
        '.avi': 'video/x-msvideo',
    };
    return mimeTypes[ext] || 'application/octet-stream';
};

export class UploadService {
    /**
     * Tüm dosyaları listele
     */
    async listFiles(type: string = 'all', page: number = 1, limit: number = 50, search: string = '') {
        const fileType = type || 'all';
        const searchTerm = search.toLowerCase();

        const allowedTypes = new Set<string>(ALL_UPLOAD_TYPES_WITH_ALL);
        const safeType = allowedTypes.has(fileType) ? fileType : 'general';
        page = Math.max(1, page || 1);
        limit = Math.min(200, Math.max(1, limit || 50));
        if (isStaging()) return listPrivateFiles(safeType, page, limit, searchTerm);
        if (isCloudStorage()) {
            const provider = cloudProvider();
            const contains = new RegExp(searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            const filter = {
                provider,
                ...(safeType === 'all' ? {} : { folder: safeType }),
                ...(searchTerm ? { $or: [{ filename: contains }, { originalName: contains }] } : {}),
            };
            const [rows, total] = await Promise.all([
                ManagedUpload.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
                ManagedUpload.countDocuments(filter),
            ]);
            const files: FileInfo[] = rows.map(row => ({
                filename: row.filename, path: row.path, size: row.size, url: row.url,
                uploadedAt: row.createdAt, modifiedAt: row.updatedAt, mimetype: row.mimetype,
                type: row.resourceType === 'raw' ? 'document' : row.resourceType,
            }));
            return { files, total, page, limit, totalPages: Math.ceil(total / limit) };
        }

        const files: FileInfo[] = [];
        const typeDir = safeType === 'all' ? uploadDir : path.join(uploadDir, safeType);

        if (fs.existsSync(typeDir)) {
            this.scanDirectory(typeDir, safeType === 'all' ? '' : safeType, files, searchTerm);
        }

        // Sıralama: en yeni önce
        files.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());

        // Sayfalama
        const total = files.length;
        const totalPages = Math.ceil(total / limit);
        const startIndex = (page - 1) * limit;
        const paginatedFiles = files.slice(startIndex, startIndex + limit);

        return {
            files: paginatedFiles,
            total,
            page,
            limit,
            totalPages,
        };
    }

    /**
     * Recursive directory scanning
     */
    private scanDirectory(dir: string, basePath: string, files: FileInfo[], searchTerm: string) {
        if (!fs.existsSync(dir)) return;

        const items = fs.readdirSync(dir, { withFileTypes: true });

        for (const item of items) {
            const fullPath = path.join(dir, item.name);
            const relativePath = basePath ? `${basePath}/${item.name}` : item.name;

            if (item.isDirectory()) {
                this.scanDirectory(fullPath, relativePath, files, searchTerm);
            } else {
                // Search filtresi
                if (searchTerm && !item.name.toLowerCase().includes(searchTerm)) {
                    continue;
                }

                const stats = fs.statSync(fullPath);
                const ext = path.extname(item.name).toLowerCase();
                const isImage = /\.(jpg|jpeg|png|gif|webp)$/i.test(ext);
                const isVideo = /\.(mp4|webm|mov|avi)$/i.test(ext);

                files.push({
                    filename: item.name,
                    path: relativePath,
                    size: stats.size,
                    uploadedAt: stats.birthtime,
                    modifiedAt: stats.mtime,
                    type: isImage ? 'image' : isVideo ? 'video' : 'document',
                    url: pathToUrl(relativePath.split('/').map(encodeURIComponent).join('/')),
                    mimetype: getMimeType(ext),
                });
            }
        }
    }

    /**
     * Tek dosya yükle
     */
    async uploadFile(file: Express.Multer.File, type: string = 'general', userId?: string, managed = false) {
        type = normalizeUploadType(type);
        let fileUrl: string;
        let filePath: string;
        let filename: string;

        logger.info(`📥 Upload request received:`, {
            originalname: file.originalname,
            mimetype: file.mimetype,
            size: `${(file.size / 1024 / 1024).toFixed(2)}MB`,
            type,
            userId,
            hasBuffer: !!file.buffer
        });

        if (isStaging()) return storeFile(file, type, managed ? 'private' : 'site');
        // Cloud storage kullanılıyorsa
        if (isCloudStorage()) {
            if (!file.buffer) throw new Error('Bulut yüklemesi için dosya içeriği alınamadı');
            let resourceType = file.mimetype.startsWith('image/') ? 'image' : file.mimetype.startsWith('video/') ? 'video' : 'raw';
            const storageType = cloudProvider();

            if (storageType === 'cloudinary') {
                logger.info(`☁️  Using Cloudinary for upload`, { filename: file.originalname, type });

                // Cloudinary'ye upload
                const result = await uploadToCloudinary(file.buffer, file.originalname, {
                    folder: type,
                    resource_type: 'auto', // Let Cloudinary auto-detect
                });

                resourceType = result.resource_type || resourceType;
                fileUrl = result.secure_url || '';
                filePath = result.public_id || '';
                filename = (result.public_id ? result.public_id.split('/').pop() : file.originalname) || file.originalname;

                logger.info(`✅ Cloudinary upload complete:`, {
                    filename,
                    url: fileUrl,
                    public_id: filePath,
                    resource_type: result.resource_type
                });
            } else if (storageType === 's3') {
                // S3'e upload
                const result = await uploadToS3(file.buffer, file.originalname, {
                    folder: type,
                    contentType: file.mimetype,
                });

                fileUrl = result.url;
                filePath = result.key;
                filename = result.key.split('/').pop() || file.originalname;
            } else {
                throw new Error('Unknown storage type');
            }
            if (managed) {
                await ManagedUpload.findOneAndUpdate({ provider: storageType, path: filePath }, {
                    $set: {
                        folder: type, filename, originalName: file.originalname, url: fileUrl,
                        size: file.size, mimetype: file.mimetype, resourceType,
                    },
                }, { upsert: true, runValidators: true });
            }
        } else {
            // Local storage
            const relativeDiskPath =
                typeof file.path === 'string' && file.path.length > 0
                    ? path.relative(uploadDir, file.path)
                    : `${normalizeUploadType(type)}/${file.filename}`;
            const normalizedPath = normalizePath(relativeDiskPath, normalizeUploadType(type));
            fileUrl = pathToUrl(normalizedPath.split('/').map(encodeURIComponent).join('/'));
            filePath = normalizedPath;
            filename = file.filename;

            // Resim dosyası ise optimize et (async, background'da)
            const isImage = /\.(jpg|jpeg|png|gif|webp)$/i.test(file.filename);
            if (isImage) {
                const fullPath = path.join(uploadDir, normalizedPath);
                checkAndOptimizeImage(fullPath).catch((error) => {
                    logger.error(`Resim optimizasyonu hatası (background): ${file.filename}`, error);
                });
            }
        }

        logger.info(`✅ File upload completed:`, {
            filename,
            url: fileUrl,
            path: filePath,
            size: `${(file.size / 1024 / 1024).toFixed(2)}MB`,
            userId
        });

        return {
            filename,
            originalname: file.originalname,
            mimetype: file.mimetype,
            size: file.size,
            url: fileUrl,
            path: filePath,
        };
    }

    /**
     * Dosya sil
     */
    async deleteManagedFile(filename: string, type: string, userId?: string) {
        const target = buildStorageTarget(filename, type);
        if (await SiteImage.exists({ path: target })) {
            throw new Error('Site görselini medya kütüphanesinden silin');
        }
        if (isStaging()) return removeFile(target, 'private');
        if (!isCloudStorage()) return this.deleteFile(filename, type, userId);
        const record = await ManagedUpload.findOne({ provider: cloudProvider(), path: target });
        if (!record) throw new Error('File not found');
        await this.deleteFile(record.path, type, userId, record.resourceType);
        await record.deleteOne();
    }

    async deleteFile(filename: string, type: string = 'general', userId?: string, kind?: 'image' | 'video' | 'raw') {
        const normalizedType = normalizeUploadType(type);
        const storageTarget = buildStorageTarget(filename, normalizedType);
        if (isStaging()) return removeFile(storageTarget, 'site');
        logger.info(`🗑️  Delete request received:`, { filename, type: normalizedType, storageTarget, userId });

        if (isCloudStorage()) {
            const storageType = cloudProvider();

            if (storageType === 'cloudinary') {
                const publicId = storageTarget;
                const ext = path.extname(storageTarget).replace('.', '').toLowerCase();
                const resourceType = kind || (ext && ['mp4', 'webm', 'mov', 'avi'].includes(ext) ? 'video' : 'image');

                logger.info(`☁️  Deleting from Cloudinary:`, { publicId, resourceType });
                await deleteFromCloudinary(publicId, resourceType);
                logger.info(`✅ Cloudinary delete complete:`, { publicId, resourceType, userId });
            } else if (storageType === 's3') {
                const key = storageTarget;
                await deleteFromS3(key);
            }
        } else {
            const resolvedUploadDir = path.resolve(uploadDir);
            const filePath = path.resolve(uploadDir, storageTarget);
            // Path traversal son hat koruması
            if (!filePath.startsWith(resolvedUploadDir + path.sep)) {
                throw new Error('Geçersiz dosya yolu');
            }

            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                logger.info(`✅ Local file deleted: ${filename} by user ${userId}`);
            } else {
                logger.warn(`⚠️  File not found for deletion: ${filePath}`);
                throw new Error('File not found');
            }
        }
    }
}

export default new UploadService();
