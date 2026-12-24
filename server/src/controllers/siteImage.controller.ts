import { Request, Response } from 'express';
import siteService from '../services/site.service';
import logger from '../utils/logger';
import { AppError } from '../types/common';
import path from 'node:path';
import { isStaging } from '../config/staging';
import { serveFile, removeFile, siteUrl } from '../services/stagingFiles';
import { getStorageType } from '../config/storage';
// Direct model access only for serveImageById logic if needed, or move serve logic to service?

// For serveImageById, which deals with FS directly, it might be better to verify it still works.
// The service has helpers for fixing URLs, but serving local files is specific.
// I'll reuse the logic but encapsulated slightly better or keep it here if it's purely IO controller stuff.
// Given strict instructions, let's keep logic minimal here.

export const getAllImages = async (req: Request, res: Response) => {
  try {
    const { category, isActive } = req.query;
    const images = await siteService.listImages(
      category as string,
      req.path === '/public' || req.path === '/public/' ? true : isActive !== undefined ? isActive === 'true' : undefined
    );
    res.status(200).json({ success: true, count: images.length, images });
  } catch (error: unknown) {
    logger.error('Resim listeleme hatası:', error);
    const appError = error instanceof AppError ? error : new AppError('Hata oluştu');
    res.status(appError.statusCode || 500).json({ success: false, message: appError.message });
  }
};

export const getImageById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const image = await siteService.getImageById(id);
    res.status(200).json({ success: true, image });
  } catch (error: unknown) {
    const appError = error instanceof AppError ? error : new AppError('Hata oluştu');
    res.status(appError.statusCode || 500).json({ success: false, message: appError.message });
  }
};

export const serveImageById = async (req: Request, res: Response) => {
  try {
    const image = await siteService.getImageById(req.params.id);
    if (isStaging() && image.url === siteUrl(req.params.id) && typeof image.path === 'string') {
      return await serveFile(req, res, image.path, 'site');
    }
    if (typeof image.url === 'string' && /^https?:\/\//i.test(image.url)) {
      return res.redirect(image.url);
    }
    // Serve only media linked to a site record, never the entire uploads directory.
    if (getStorageType() === 'local' && typeof image.path === 'string'
      && /^[a-z-]+\/[^/\\]+\.(?:jpe?g|png|gif|webp|mp4|mov|avi|webm)$/i.test(image.path)) {
      return res.sendFile(image.path, { root: path.join(process.cwd(), 'uploads'), dotfiles: 'deny' });
    }
    return res.status(404).send('Resim URL bulunamadı');
  } catch (error: unknown) {
    // AppErrors threw by service
    const appError = error instanceof AppError ? error : new AppError('Hata');
    res.status(appError.statusCode || 500).send(appError.message);
  }
};

export const createImage = async (req: Request, res: Response) => {
  let stagedPath: string | undefined;
  try {
    logger.info(`📸 Create image request:`, {
      userId: req.user?.id,
      hasFile: !!req.file,
      bodyCategory: req.body.category
    });

    let imageData = req.body;

    // Eğer dosya yüklendiyse, uploadService ile işle ve veriyi hazırla
    if (req.file) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const uploadService = require('../services/upload.service').default;
      // Allow specific categories like 'hero', 'about', 'project' to be used as folders
      // If category is 'video', it puts it in 'video' folder. If 'hero', in 'hero' folder.
      const fileType = imageData.category || 'general';

      logger.info(`📤 Uploading file via uploadService:`, {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        fileType,
        userId: req.user?.id
      });

      const uploadedFile = await uploadService.uploadFile(req.file, fileType, req.user?.id);

      if (isStaging()) stagedPath = uploadedFile.path;
      logger.info(`✅ File uploaded successfully:`, {
        filename: uploadedFile.filename,
        url: uploadedFile.url,
        size: `${(uploadedFile.size / 1024 / 1024).toFixed(2)}MB`
      });

      imageData = {
        ...imageData,
        filename: uploadedFile.filename,
        originalName: uploadedFile.originalname,
        path: uploadedFile.path,
        url: uploadedFile.url,
        mimetype: uploadedFile.mimetype,
        size: uploadedFile.size
      };
      if (stagedPath) {
        // Use the generated GridFS ID for a stable public URL, never the private /uploads route.
        const id = path.parse(stagedPath).name;
        imageData._id = id;
        imageData.url = siteUrl(id);
      }
    }

    const image = await siteService.createImage(imageData);
    logger.info(`✅ Image created in database:`, { imageId: image.id || image._id });

    res.status(201).json({ success: true, image });
  } catch (error: unknown) {
    if (stagedPath) await removeFile(stagedPath, 'site').catch(() => undefined);
    logger.error('❌ Resim oluşturma hatası:', error);
    const appError = error instanceof AppError ? error : new AppError('Hata oluştu');
    res.status(appError.statusCode || 500).json({ success: false, message: appError.message });
  }
};

export const updateImage = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    // Metadata changes must never delete the stored file.
    const { category, order, isActive } = req.body;
    const image = await siteService.updateImage(id, { category, order, isActive });
    res.status(200).json({ success: true, image });
  } catch (error: unknown) {
    const appError = error instanceof AppError ? error : new AppError('Hata oluştu');
    res.status(appError.statusCode || 500).json({ success: false, message: appError.message });
  }
};

export const deleteImage = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Resim bilgisini al
    const image = await siteService.getImageById(id);

    // Cloudinary veya Local'dan sil
    // Not: image.path genellikle Cloudinary public_id'si veya local path'idir.
    // Ancak uploadService'imiz filename veya public_id üzerinden çalışıyor.
    // Cloudinary için path veya filename'i public_id olarak kullanabiliriz.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const uploadService = require('../services/upload.service').default;

    // image.path: "project/xyz123" (Cloudinary public_id) veya "project/file.jpg" (Local)
    // image.filename: "xyz123" veya "file.jpg"

    // Upload service deleteFile fonksiyonu "filename" ve "type" alıyor.
    // Cloudinary için filename aslında path'in kendisi gibi davranmalı veya public_id olmalı.
    // Eğer image.path bir public_id ise (klasör içeriyorsa), bunu filename olarak gönderemeyiz çünkü
    // deleteFile fonksiyonu tip + filename birleştiriyor.

    // Bu yüzden direkt Cloudinary service'i çağırmak veya logic'i düzeltmek gerek.
    // En temizi uploadService'i güncellemek ama şimdilik controller içinde çözelim:

    if (image.path) {
      try {
        // Eğer path 'uploads/' ile başlamıyorsa ve cloud storage ise, bu bir public_id'dir.
        // Veya direkt uploadService.deleteFile çağırabiliriz, o içeride logic kurabilir.
        // Mevcut uploadService.deleteFile:
        // Cloudinary -> publicId = `${type}/${filename}`
        // Bu logic "project/myimage.jpg" gibi bir public_id varsayıyor.

        // Bizim image.path'imiz muhtemelen "project/myimage.jpg" formatında.
        // image.filename ise "myimage.jpg" olabilir.
        // image.category ise "project" olabilir.

        // UploadService.deleteFile(image.filename, image.category) çağırırsak:
        // -> "project/myimage.jpg" silinir. Bu doğru görünüyor.

        await uploadService.deleteFile(image.path || image.filename, image.category || 'general');
      } catch (err) {
        if (isStaging() && (err as Error).message !== 'File not found') throw err;
        logger.warn(`Dosya silinirken hata (DB'den silinecek): ${err}`);
      }
    }

    await siteService.deleteImage(id);
    res.status(200).json({ success: true, message: 'Silindi' });
  } catch (error: unknown) {
    logger.error('Resim silme hatası:', error);
    const appError = error instanceof AppError ? error : new AppError('Hata oluştu');
    res.status(appError.statusCode || 500).json({ success: false, message: appError.message });
  }
};

export const deleteMultipleImages = async (req: Request, res: Response) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids)) return res.status(400).json({ success: false });

    // Her bir resmi bul ve dosyasını sil
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const uploadService = require('../services/upload.service').default;

    // Paralel işlem yapma, tek tek güvenli gitsin
    for (const id of ids) {
      try {
        const image = await siteService.getImageById(id);
        if (image && image.filename) {
          await uploadService.deleteFile(image.path || image.filename, image.category || 'general');
        }
      } catch (err) {
        if (isStaging() && (err as Error).message !== 'File not found') throw err;
        logger.warn(`Toplu silme sırasında dosya silme hatası (ID: ${id}):`, err);
      }
    }

    await siteService.deleteMultipleImages(ids);
    res.status(200).json({ success: true, message: 'Silindi' });
  } catch (error: unknown) {
    logger.error('Toplu resim silme hatası:', error);
    const appError = error instanceof AppError ? error : new AppError('Hata oluştu');
    res.status(appError.statusCode || 500).json({ success: false, message: appError.message });
  }
};

export const updateImageOrder = async (req: Request, res: Response) => {
  try {
    const { images } = req.body;
    if (!Array.isArray(images)) return res.status(400).json({ success: false });

    await siteService.updateImageOrders(images);
    res.status(200).json({ success: true });
  } catch (error: unknown) {
    const appError = error instanceof AppError ? error : new AppError('Hata oluştu');
    res.status(appError.statusCode || 500).json({ success: false, message: appError.message });
  }
};
