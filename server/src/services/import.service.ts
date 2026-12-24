import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import { Equipment, Project, Client } from '../models';
import InventoryLog from '../models/InventoryLog';
import Category from '../models/Category';
import Location from '../models/Location';
import { readFile } from 'fs/promises';

type Row = Record<string, unknown>;
export function parseCSV(content: string): Row[] {
  const records: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const text = content.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); if (row.some(Boolean)) records.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('CSV dosyasında kapatılmamış tırnak var');
  row.push(cell); if (row.some(Boolean)) records.push(row);
  const headers = records.shift() || [];
  if (new Set(headers).size !== headers.length) throw new Error('CSV başlıkları tekrar edemez');
  return records.map((values, i) => {
    if (values.length !== headers.length) throw new Error(`CSV ${i + 2}. satırda sütun sayısı hatalı`);
    return Object.fromEntries(headers.map((header, index) => [header.trim(), values[index]]));
  });
}
export async function parseImportFile(file: Express.Multer.File): Promise<Row[]> {
  const buffer = file.buffer || await readFile(file.path);
  const ext = file.originalname.split('.').pop()?.toLowerCase();
  if (ext === 'csv') return parseCSV(buffer.toString('utf8'));
  if (ext === 'json') {
    const data = JSON.parse(buffer.toString('utf8').replace(/^\ufeff/, ''));
    const rows = Array.isArray(data) ? data : [data];
    if (rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error('JSON kayıtları nesne olmalıdır');
    return rows;
  }
  if (ext !== 'xlsx') throw new Error('Desteklenen dosyalar: XLSX, CSV ve JSON');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('Excel dosyası boş');
  const headers: string[] = [], rows: Row[] = [];
  sheet.getRow(1).eachCell((cell, column) => { headers[column - 1] = cell.text.trim(); });
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const value: Row = {};
    row.eachCell((cell, column) => { if (headers[column - 1]) value[headers[column - 1]] = cell.value instanceof Date ? cell.value.toISOString() : cell.text; });
    if (Object.keys(value).length) rows.push(value);
  });
  return rows;
}
const pick = (row: Row, ...keys: string[]) => keys.map(key => row[key]).find(value => value !== undefined && value !== null && value !== '');
const label = (value: unknown) => value && typeof value === 'object' ? String((value as Row).name || (value as Row)._id || '') : String(value || '');
const statuses: Record<string, string> = { 'Müsait': 'AVAILABLE', 'Kullanımda': 'IN_USE', 'İade bekliyor': 'RETURN_PENDING', 'Bakımda': 'MAINTENANCE', 'Hasarlı': 'MAINTENANCE', 'Planlama': 'PLANNING', 'Onay Bekleyen': 'PENDING_APPROVAL', 'Onaylanan': 'APPROVED', 'Aktif': 'ACTIVE', 'Ertelendi': 'ON_HOLD', 'Tamamlandı': 'COMPLETED', 'İptal': 'CANCELLED' };
export async function importRow(type: string, row: Row, session: mongoose.ClientSession, userId: string) {
  const name = String(pick(row, 'Ad', 'Name', 'name') || '').trim();
  if (!name) throw new Error('Ad gereklidir');
  const rawStatus = String(pick(row, 'Durum', 'Status', 'status') || '');
  const status = statuses[rawStatus] || rawStatus;
  if (type === 'equipment' || type === 'inventory') {
    const categoryName = label(pick(row, 'Kategori', 'category', 'Tip', 'type'));
    const locationName = label(pick(row, 'Konum', 'location'));
    if (!categoryName || !locationName) throw new Error('Kategori ve konum gereklidir');
    const category = await Category.findOne(mongoose.isValidObjectId(categoryName) ? { _id: categoryName } : { name: categoryName }).session(session);
    const location = await Location.findOne(mongoose.isValidObjectId(locationName) ? { _id: locationName } : { name: locationName }).session(session);
    if (!category || !location) throw new Error('Kategori veya konum bulunamadı; önce envanter ayarlarından oluşturun');
    const quantity = Number(pick(row, 'Miktar', 'quantity') ?? 1);
    const serialNumber = pick(row, 'Seri No', 'serialNumber');
    const trackingType = pick(row, 'Takip Tipi', 'trackingType') || (serialNumber ? 'SERIALIZED' : 'BULK');
    if (!Number.isSafeInteger(quantity) || quantity < 0 || (trackingType === 'SERIALIZED' && (quantity !== 1 || !serialNumber))) throw new Error('Miktar geçersiz; seri numaralı ürünün miktarı 1 ve seri numarası dolu olmalıdır');
    const currentProject = pick(row, 'Proje ID', 'currentProject');
    if (['IN_USE', 'RETURN_PENDING'].includes(status) || currentProject) throw new Error('Kullanımdaki stok dosyadan alınamaz. Önce müsait stok olarak ekleyip proje atama işlemini kullanın.');
    const [item] = await Equipment.create([{
      name, category: category._id, location: location._id, trackingType: trackingType as 'BULK' | 'SERIALIZED', quantity,
      status: (status || 'AVAILABLE') as import('../models/Equipment').IEquipment['status'], serialNumber: serialNumber ? String(serialNumber) : undefined,
      qrCode: String(pick(row, 'QR Kod', 'qrCode') || '') || undefined,
      model: String(pick(row, 'Model', 'model') || ''), brand: String(pick(row, 'Marka', 'brand') || ''), notes: String(pick(row, 'Notlar', 'notes') || ''),
    }], { session });
    await InventoryLog.create([{
      equipment: item._id, user: userId, action: 'CHECK_IN', quantityChanged: quantity,
      toLocation: location._id, notes: 'Dosyadan ilk giriş',
    }], { session });
    return;
  }
  if (type === 'projects') {
    const clientName = label(pick(row, 'Müşteri', 'Client', 'clientName', 'client'));
    const client = await Client.findOne(mongoose.isValidObjectId(clientName) ? { _id: clientName } : { name: clientName }).session(session);
    if (!client) throw new Error('Müşteri bulunamadı; önce müşteriyi oluşturun');
    const startDate = new Date(String(pick(row, 'Başlangıç', 'startDate') || ''));
    const endValue = pick(row, 'Bitiş', 'endDate');
    const endDate = endValue ? new Date(String(endValue)) : undefined;
    if (!Number.isFinite(startDate.getTime()) || (endDate && (!Number.isFinite(endDate.getTime()) || endDate < startDate))) throw new Error('Geçersiz proje tarih aralığı; ISO tarih kullanın (2026-12-11)');
    await Project.create([{
      name, client: client._id, description: String(pick(row, 'Açıklama', 'description') || ''), startDate, endDate,
      status: (status || 'PLANNING') as import('../models/Project').IProject['status'], location: String(pick(row, 'Konum', 'location') || ''), budget: Number(pick(row, 'Bütçe', 'budget') || 0),
    }], { session });
    return;
  }
  throw new Error('Geçersiz import tipi');
}
