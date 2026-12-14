import { Request, Response } from 'express';
import { getDataByType } from '../services/export.service';
import logger from '../utils/logger';
import { renderTable } from '../utils/reportDocument';
import { logAction } from '../utils/auditLogger';

// Main Export Controller
export const exportData = async (req: Request, res: Response) => {
  try {
    const { type, format } = req.query; // format: csv, excel, pdf, json

    if (!type || typeof type !== 'string') {
      return res.status(400).json({ success: false, message: 'Veri tipi (type) gereklidir' });
    }

    const { data, headers, fields, filename } = await getDataByType(type);
    const exportFormat = (format as string)?.toLowerCase() || 'csv';

    // Map type to Entity Name for Audit Log
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const entityMap: Record<string, any> = {
      'inventory': 'Equipment',
      'equipment': 'Equipment',
      'projects': 'Project',
      'tasks': 'Task',
      'clients': 'Client',
      'maintenance': 'Maintenance',
      'users': 'User'
    };
    const entityName = entityMap[type] || 'System';

    // Audit Log
    await logAction(req, 'EXPORT', entityName, 'all', [{ field: 'format', oldValue: null, newValue: exportFormat }]);

    if (!['csv', 'excel', 'xlsx', 'pdf', 'json'].includes(exportFormat)) {
      return res.status(400).json({ success: false, message: 'Geçersiz rapor formatı' });
    }
    const rendered = await renderTable({ data, headers, fields, filename }, exportFormat);
    res.setHeader('Content-Type', rendered.contentType);
    res.setHeader('Content-Disposition', `attachment; filename=${filename}-export.${rendered.extension}`);
    res.end(rendered.content);

    logger.info(`Data exported (${type} - ${exportFormat}) by user ${req.user?.id}`);

  } catch (error: unknown) {
    logger.error('Export Error:', error);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    res.status((error as any).statusCode || 500).json({
      success: false,
      message: (error as Error).message || 'Export işlemi sırasında hata oluştu'
    });
  }
};
