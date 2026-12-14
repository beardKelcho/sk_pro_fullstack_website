import jsPDF from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { readFileSync } from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';

const fonts = ['Regular', 'Bold'].map(weight => readFileSync(path.resolve(__dirname, '../../assets/fonts', `NotoSans-${weight}.ttf`)).toString('base64'));
export function createReportDocument() {
  const doc = new jsPDF({ orientation: 'landscape' });
  fonts.forEach((font, i) => {
    const file = `NotoSans-${i}.ttf`;
    doc.addFileToVFS(file, font);
    doc.addFont(file, 'NotoSans', i ? 'bold' : 'normal');
  });
  doc.setFont('NotoSans');
  return doc;
}

export type TableData = { data: unknown[]; headers: string[]; fields: string[]; filename: string };
function valueAt(item: unknown, field: string): string | number | boolean | Date {
  const value = field.split('.').reduce<unknown>((obj, key) => obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[key] : undefined, item);
  if (value instanceof Date || typeof value === 'number' || typeof value === 'boolean') return value;
  return value == null ? '' : String(value);
}
export async function renderTable(table: TableData, format: string): Promise<{ content: Buffer; contentType: string; extension: string }> {
  const rows = table.data.map(item => table.fields.map(field => valueAt(item, field)));
  if (format === 'pdf') {
    const doc = createReportDocument();
    doc.text(`${table.filename.toUpperCase()} Raporu`, 14, 15);
    autoTable(doc, { head: [table.headers], body: rows.map(row => row.map(String)), startY: 24, styles: { font: 'NotoSans', fontSize: 8, overflow: 'linebreak' } });
    return { content: Buffer.from(doc.output('arraybuffer')), contentType: 'application/pdf', extension: 'pdf' };
  }
  if (format === 'excel' || format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Rapor');
    sheet.addRow(table.headers);
    sheet.getRow(1).font = { bold: true };
    rows.forEach(row => sheet.addRow(row));
    sheet.columns.forEach(column => { column.width = 24; });
    return { content: Buffer.from(await workbook.xlsx.writeBuffer()), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' };
  }
  if (format === 'json') return { content: Buffer.from(JSON.stringify(table.data)), contentType: 'application/json', extension: 'json' };
  if (format !== 'csv') throw new Error('Desteklenmeyen rapor formatı');
  const quote = (value: unknown) => `"${String(value instanceof Date ? value.toISOString() : value).replace(/"/g, '""')}"`;
  return { content: Buffer.from('\ufeff' + [table.headers, ...rows].map(row => row.map(quote).join(',')).join('\r\n')), contentType: 'text/csv; charset=utf-8', extension: 'csv' };
}
