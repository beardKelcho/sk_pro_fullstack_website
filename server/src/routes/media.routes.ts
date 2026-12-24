import express from 'express';
import { getMedia, uploadMedia, deleteMedia } from '../controllers/media.controller';
import { isStaging } from '../config/staging';
import { serveFile, libraryPrefix } from '../services/stagingFiles';
import Media from '../models/Media';
import multer from 'multer';
import { Role } from "../config/permissions";
import { authenticate, authorize } from '../middleware/auth.middleware';

const router = express.Router();

// Only the public site library uses this in-memory uploader.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (_req, file, done) => {
        const image = /^image\/(jpeg|png|gif|webp)$/i.test(file.mimetype) && /\.(jpe?g|png|gif|webp)$/i.test(file.originalname);
        const video = /^video\//i.test(file.mimetype) && /\.(mp4|webm|mov|avi)$/i.test(file.originalname);
        done(null, image || video);
    },
});

router.get('/file/:filename', async (req, res, next) => {
    try {
        if (!isStaging() || !await Media.exists({ url: libraryPrefix + req.params.filename })) {
            return res.sendStatus(404);
        }
        return await serveFile(req, res, 'gallery/' + req.params.filename, 'library');
    } catch (error) {
        next(error);
    }
});

router.get('/', authenticate, authorize(Role.PROJE_YONETICISI, Role.DEPO_SORUMLUSU), getMedia);
router.post('/upload', authenticate, authorize(Role.PROJE_YONETICISI, Role.DEPO_SORUMLUSU), upload.single('file'), uploadMedia);
router.delete('/:id', authenticate, authorize(Role.PROJE_YONETICISI, Role.DEPO_SORUMLUSU), deleteMedia);

export default router;
