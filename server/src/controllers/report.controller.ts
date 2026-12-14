import { Request, Response } from 'express';
import { reportService, ProjectPeriod } from '../services/report.service';
import logger from '../utils/logger';

export const exportInventoryReport = async (req: Request, res: Response) => {
    try {
        const format = req.query.format as string || 'excel'; // 'excel' or 'pdf'

        if (format === 'pdf') {
            const buffer = await reportService.generateInventoryPDF();
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', 'attachment; filename=envanter-raporu.pdf');
            return res.send(buffer);
        } else {
            const buffer = await reportService.generateInventoryExcel();
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename=envanter-raporu.xlsx');
            return res.send(buffer);
        }
    } catch (error) {
        logger.error('Inventory report export hatası:', error);
        res.status(500).json({ message: 'Rapor oluşturulurken bir hata oluştu.' });
    }
};

export const exportProjectsReport = async (req: Request, res: Response) => {
    try {
        const format = req.query.format as string || 'excel';

        const { scope, start, end } = req.query;
        let period: ProjectPeriod | undefined;
        if (scope && scope !== 'all') {
            if ((scope !== 'past' && scope !== 'upcoming' && scope !== 'active') ||
                typeof start !== 'string' || typeof end !== 'string' || !(Date.parse(start) <= Date.parse(end))) {
                return res.status(400).json({ message: 'Geçersiz rapor dönemi' });
            }
            period = { scope, start: new Date(start), end: new Date(end) };
        }
        if (format === 'pdf') {
            const buffer = await reportService.generateProjectsPDF(period);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', 'attachment; filename=projeler-raporu.pdf');
            return res.send(buffer);
        } else {
            const buffer = await reportService.generateProjectsExcel(period);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename=projeler-raporu.xlsx');
            return res.send(buffer);
        }
    } catch (error) {
        logger.error('Projects report export hatası:', error);
        res.status(500).json({ message: 'Rapor oluşturulurken bir hata oluştu.' });
    }
};
