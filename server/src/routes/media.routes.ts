import express from 'express';
import { getMedia, uploadMedia, deleteMedia } from '../controllers/media.controller';
import multer from 'multer';
import { Role } from "../config/permissions";
import { authenticate, authorize } from '../middleware/auth.middleware';

const router = express.Router();

// The site library streams the buffer to Cloudinary, even if ordinary file
// uploads are stored on disk. Never create an untracked local copy here.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (_req, file, done) => {
        const image = /^image\/(jpeg|png|gif|webp)$/i.test(file.mimetype) && /\.(jpe?g|png|gif|webp)$/i.test(file.originalname);
        const video = /^video\//i.test(file.mimetype) && /\.(mp4|webm|mov|avi)$/i.test(file.originalname);
        done(null, image || video);
    },
});

router.get('/', authenticate, authorize(Role.PROJE_YONETICISI, Role.DEPO_SORUMLUSU), getMedia);
router.post('/upload', authenticate, authorize(Role.PROJE_YONETICISI, Role.DEPO_SORUMLUSU), upload.single('file'), uploadMedia);
router.delete('/:id', authenticate, authorize(Role.PROJE_YONETICISI, Role.DEPO_SORUMLUSU), deleteMedia);

export default router;
