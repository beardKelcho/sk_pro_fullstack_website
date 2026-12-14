import { Request, Response } from 'express';
// Removed unused AppError
import ExcelJS from 'exceljs';
import { parseImportFile, importRow } from '../services/import.service';
import logger from '../utils/logger';
import { logAction } from '../utils/auditLogger';
import mongoose from 'mongoose';

interface ImportResult {
  success: number;
  failed: number;
  errors: Array<{ row: number; field: string; message: string }>;
  warnings: Array<{ row: number; field: string; message: string }>;
}

export const importData = async (req: Request, res: Response) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ success: false, message: 'Oturum gerekli' });
  if (!req.file) return res.status(400).json({ success: false, message: 'Dosya yüklenmedi' });
  const type = String(req.body.type || req.query.type || '');
  if (!['inventory', 'equipment', 'projects'].includes(type)) return res.status(400).json({ success: false, message: 'Geçersiz import tipi' });
  const session = await mongoose.startSession();
  try {
    const rows = await parseImportFile(req.file);
    if (!rows.length || rows.length > 5000) return res.status(400).json({ success: false, message: 'Dosya 1–5000 kayıt içermelidir' });
    const result: ImportResult = { success: 0, failed: 0, errors: [], warnings: [] };
    for (let index = 0; index < rows.length; index++) {
      try {
        await session.withTransaction(() => importRow(type, rows[index], session, userId));
        result.success++;
      } catch (error) {
        result.failed++;
        result.errors.push({ row: index + (/\.json$/i.test(req.file.originalname) ? 1 : 2), field: 'general', message: (error as Error).message });
      }
    }
    await logAction(req, 'IMPORT', type === 'projects' ? 'Project' : 'Equipment', 'bulk', [{ field: 'result', oldValue: null, newValue: result }]);
    res.json({ success: result.failed === 0, message: `${result.success} kayıt aktarıldı, ${result.failed} kayıt alınamadı`, result });
  } catch (error) {
    logger.error('Import Error:', error);
    res.status(400).json({ success: false, message: (error as Error).message });
  } finally { await session.endSession(); }
};

export const downloadTemplate = async (req: Request, res: Response) => {
  try {
    const { type } = req.query;
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Template');

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let headers: any[] = [];
    if (type === 'inventory' || type === 'equipment') {
      headers = [
        { header: 'Ad', key: 'name', width: 20 },
        { header: 'Kategori', key: 'category', width: 20 },
        { header: 'Takip Tipi', key: 'trackingType', width: 15 },
        { header: 'Miktar', key: 'quantity', width: 12 },
        { header: 'Marka', key: 'brand', width: 15 },
        { header: 'Model', key: 'model', width: 15 },
        { header: 'Seri No', key: 'serialNumber', width: 15 },
        { header: 'Durum', key: 'status', width: 15 },
        { header: 'Konum', key: 'location', width: 15 },
        { header: 'Notlar', key: 'notes', width: 20 }
      ];
    } else if (type === 'projects') {
      headers = [
        { header: 'Ad', key: 'name', width: 20 },
        { header: 'Açıklama', key: 'description', width: 20 },
        { header: 'Müşteri', key: 'client', width: 15 },
        { header: 'Başlangıç', key: 'startDate', width: 15 },
        { header: 'Bitiş', key: 'endDate', width: 15 },
        { header: 'Durum', key: 'status', width: 15 },
        { header: 'Konum', key: 'location', width: 15 },
        { header: 'Bütçe', key: 'budget', width: 15 }
      ];
    }

    worksheet.columns = headers;
    worksheet.addRow({}); // Empty row sample

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${type}-template.xlsx`);
    await workbook.xlsx.write(res);
    res.end();

  } catch (error: unknown) {
    res.status(500).json({ success: false, message: 'Template indirme hatası' });
  }
};

