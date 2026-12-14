import 'dotenv/config';
// Removed unused mongoose
import { SiteContent } from '../models/SiteContent';
import logger from '../utils/logger';
import connectDB from '../config/database';

// dotenv.config() call removed as import handles it.

const resetAndSeed = async () => {
    try {
        // eslint-disable-next-line no-console
        console.log("Checking Env Var: MONGO_URI is " + (process.env.MONGO_URI ? "DEFINED" : "UNDEFINED"));
        await connectDB();
        logger.info('Veritabanı bağlantısı başarılı. Temizlik başlıyor...');

        // 1. Koleksiyonu temizle
        await SiteContent.deleteMany({});
        logger.info('SiteContent koleksiyonu tamamen temizlendi.');

        // Use schema defaults for the current sections.
        for (const section of ['hero', 'about', 'services', 'contact', 'footer'] as const) {
            await SiteContent.create({ section, data: {}, isActive: true });
        }

        logger.info('Sistem "Visionary" verileriyle sıfırdan inşa edildi.');
        process.exit(0);
    } catch (error) {
        logger.error('Sıfırlama hatası:', error);
        process.exit(1);
    }
};

resetAndSeed();
