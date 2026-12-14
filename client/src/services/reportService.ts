import apiClient from './api/axios';
import type { ReportProjectScope } from '@/utils/reportInsights';
import logger from '@/utils/logger';

class ReportService {
    async downloadInventoryReport(format: 'excel' | 'pdf'): Promise<void> {
        try {
            const response = await apiClient.get(`/reports/inventory/export?format=${format}`, {
                responseType: 'blob'
            });

            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `envanter-raporu.${format === 'excel' ? 'xlsx' : 'pdf'}`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
        } catch (error) {
            logger.error('Envanter raporu indirme hatası:', error);
            throw error;
        }
    }

    async downloadProjectsReport(format: 'excel' | 'pdf', scope: ReportProjectScope = 'all'): Promise<void> {
        try {
            const params = new URLSearchParams({ format });
            if (scope !== 'all') {
                const today = new Date();
                params.set('scope', scope);
                params.set('start', new Date(today.setHours(0, 0, 0, 0)).toISOString());
                params.set('end', new Date(today.setHours(23, 59, 59, 999)).toISOString());
            }
            const response = await apiClient.get(`/reports/projects/export?${params}`, {
                responseType: 'blob'
            });

            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `projeler-raporu.${format === 'excel' ? 'xlsx' : 'pdf'}`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
        } catch (error) {
            logger.error('Proje raporu indirme hatası:', error);
            throw error;
        }
    }
}

const reportService = new ReportService();
export default reportService;
