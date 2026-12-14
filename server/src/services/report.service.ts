import ExcelJS from 'exceljs';
import { createReportDocument } from '../utils/reportDocument';
import { autoTable } from 'jspdf-autotable';
import { Project, Equipment } from '../models';
import { InventoryRelations, withDisplayLocation } from '../utils/inventoryLocation';

export interface ProjectPeriod {
    scope: 'active' | 'upcoming' | 'past';
    start: Date;
    end: Date;
}

function projectFilter(period?: ProjectPeriod) {
    if (!period) return {};
    const { scope, start, end } = period;
    if (scope === 'upcoming') return { startDate: { $gt: end } };
    if (scope === 'past') return { endDate: { $lt: start } };
    return { startDate: { $lte: end }, $or: [{ endDate: null }, { endDate: { $gte: start } }] };
}

async function inventoryRows() {
    const items = await Equipment.find().populate('category')
        .populate<Pick<InventoryRelations, 'location'>>('location', 'name')
        .populate<Pick<InventoryRelations, 'currentProject'>>('currentProject', 'name location').lean();
    return items.map(withDisplayLocation);
}

export class ReportService {

    // ============================================
    // EXCEL RAPORLARI
    // ============================================

    public async generateInventoryExcel(): Promise<Buffer> {
        const items = await inventoryRows();

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Envanter Durumu');

        worksheet.columns = [
            { header: 'Ekipman Adı', key: 'name', width: 25 },
            { header: 'Marka & Model', key: 'brandModel', width: 25 },
            { header: 'Kategori', key: 'category', width: 20 },
            { header: 'Takip Tipi', key: 'trackingType', width: 15 },
            { header: 'Durum', key: 'status', width: 15 },
            { header: 'Stok Miktarı', key: 'quantity', width: 15 },
            { header: 'Seri No', key: 'serialNumber', width: 20 },
            { header: 'Konum', key: 'location', width: 24 },
            { header: 'Proje', key: 'project', width: 24 },
        ];

        // Başlık stili
        worksheet.getRow(1).font = { bold: true };
        worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } };

        items.forEach(item => {
            let categoryName = '-';
            if (item.category) {
                if (typeof item.category === 'object' && (item.category as unknown as Record<string, unknown>).name) {
                    categoryName = (item.category as unknown as Record<string, unknown>).name as string;
                } else {
                    categoryName = String(item.category);
                }
            }

            worksheet.addRow({
                name: item.name,
                brandModel: `${item.brand || ''} ${item.model || ''}`.trim(),
                category: categoryName,
                trackingType: item.trackingType,
                status: item.status,
                quantity: item.quantity,
                serialNumber: item.serialNumber || '-',
                location: item.location?.name || '-',
                project: item.currentProject?.name || '-',
            });
        });

        return await workbook.xlsx.writeBuffer() as unknown as Buffer;
    }

    public async generateProjectsExcel(period?: ProjectPeriod): Promise<Buffer> {
        const projects = (await Project.find(projectFilter(period)).populate('client').lean()) as unknown as Array<{
            name: string;
            startDate?: Date | string;
            endDate?: Date | string;
            status: string;
            budget?: number;
            budgetCurrency?: string;
            client?: {
                name?: string;
                companyName?: string;
            };
        }>;

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Projeler & Maliyetler');

        worksheet.columns = [
            { header: 'Proje Adı', key: 'name', width: 30 },
            { header: 'Müşteri', key: 'customer', width: 25 },
            { header: 'Başlangıç Tarihi', key: 'startDate', width: 15 },
            { header: 'Bitiş Tarihi', key: 'endDate', width: 15 },
            { header: 'Durum', key: 'status', width: 15 },
            { header: 'Bütçe/Maliyet', key: 'budget', width: 20 },
        ];

        worksheet.getRow(1).font = { bold: true };
        worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAD3' } };

        projects.forEach(project => {
            let customerName = '-';
            if (project.client) {
                const customer = project.client;
                customerName = customer.name || customer.companyName || '-';
            }

            worksheet.addRow({
                name: project.name,
                customer: customerName,
                startDate: project.startDate ? new Date(project.startDate).toLocaleDateString('tr-TR') : '-',
                endDate: project.endDate ? new Date(project.endDate).toLocaleDateString('tr-TR') : '-',
                status: project.status,
                budget: project.budget ? `${project.budget} ${project.budgetCurrency || '₺'}` : '-',
            });
        });

        return await workbook.xlsx.writeBuffer() as unknown as Buffer;
    }

    // ============================================
    // PDF RAPORLARI
    // ============================================

    public async generateInventoryPDF(): Promise<Buffer> {
        const items = await inventoryRows();

        const doc = createReportDocument();
        doc.text('Envanter Durumu Raporu', 14, 15);
        doc.setFontSize(10);
        doc.text(`Tarih: ${new Date().toLocaleDateString('tr-TR')}`, 14, 22);

        const tableData = items.map(item => {
            let categoryName = '-';
            if (item.category) {
                if (typeof item.category === 'object' && (item.category as unknown as Record<string, unknown>).name) {
                    categoryName = (item.category as unknown as Record<string, unknown>).name as string;
                } else {
                    categoryName = String(item.category);
                }
            }

            return [
                item.name,
                `${item.brand || ''} ${item.model || ''}`.trim(),
                categoryName,
                item.status,
                item.location?.name || '-',
                item.currentProject?.name || '-',
                item.trackingType === 'SERIALIZED' ? item.serialNumber || '-' : `${item.quantity} Adet`
            ];
        });

        autoTable(doc, {
            startY: 30,
            head: [['Ekipman Adı', 'Marka/Model', 'Kategori', 'Durum', 'Konum', 'Proje', 'Stok/Seri No']],
            body: tableData,
            theme: 'grid',
            styles: { font: 'NotoSans', fontSize: 8 },
            headStyles: { fillColor: [41, 128, 185] }
        });

        return Buffer.from(doc.output('arraybuffer')) as unknown as Buffer;
    }

    public async generateProjectsPDF(period?: ProjectPeriod): Promise<Buffer> {
        const projects = (await Project.find(projectFilter(period)).populate('client').lean()) as unknown as Array<{
            name: string;
            startDate?: Date | string;
            endDate?: Date | string;
            status: string;
            budget?: number;
            budgetCurrency?: string;
            client?: {
                name?: string;
                companyName?: string;
            };
        }>;

        const doc = createReportDocument();
        doc.text('Projeler & Maliyetler Raporu', 14, 15);
        doc.setFontSize(10);
        doc.text(`Tarih: ${new Date().toLocaleDateString('tr-TR')}`, 14, 22);

        const tableData = projects.map(project => {
            let customerName = '-';
            if (project.client) {
                const customer = project.client;
                customerName = customer.name || customer.companyName || '-';
            }

            return [
                project.name,
                customerName,
                project.startDate ? new Date(project.startDate).toLocaleDateString('tr-TR') : '-',
                project.status,
                project.budget ? `${project.budget} ${project.budgetCurrency || '₺'}` : '-'
            ];
        });

        autoTable(doc, {
            startY: 30,
            head: [['Proje Adı', 'Müşteri', 'Başlangıç', 'Durum', 'Bütçe']],
            body: tableData,
            theme: 'grid',
            styles: { font: 'NotoSans', fontSize: 8 },
            headStyles: { fillColor: [39, 174, 96] }
        });

        return Buffer.from(doc.output('arraybuffer'));
    }
}

export const reportService = new ReportService();
