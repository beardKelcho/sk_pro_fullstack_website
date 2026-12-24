import mongoose from 'mongoose';
import { Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { User, Client, Project, Equipment } from '../../models';
import InventoryLog from '../../models/InventoryLog';
import Category from '../../models/Category';
import Location from '../../models/Location';
import PasswordReset from '../../models/PasswordReset';
import { Session } from '../../models/Session';
import { requestPasswordReset, resetPassword } from '../../services/passwordReset.service';
import { sendEmail } from '../../utils/emailService';
import { reportService } from '../../services/report.service';
import { getDataByType } from '../../services/export.service';
import { renderTable } from '../../utils/reportDocument';
import { parseCSV, parseImportFile, importRow } from '../../services/import.service';
import { generateCronExpression, calculateNextRun, runScheduledReport, startScheduledReport, stopScheduledReport } from '../../services/reportSchedule.service';
import { ReportSchedule } from '../../models/ReportSchedule';
import projectService from '../../services/project.service';
import { createClient, updateClient, getClients } from '../../controllers/client.controller';

jest.mock('../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue(true) }));
jest.mock('../../services/calendarSync.service', () => ({ __esModule: true, default: { syncProjectEvent: jest.fn().mockResolvedValue(undefined), deleteProjectEvent: jest.fn().mockResolvedValue(undefined) } }));
const userId = new mongoose.Types.ObjectId().toString();
const invoke = async (handler: (req: Request, res: Response) => unknown, body: unknown = {}, params = {}) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ body, params } as Request, res as unknown as Response);
  return res;
};
beforeEach(() => { jest.clearAllMocks(); (sendEmail as jest.Mock).mockResolvedValue(true); });
afterEach(() => { delete process.env.SMTP_USER; delete process.env.SMTP_PASSWORD; });

test('password reset uses a single-use link, hashes the password and revokes sessions', async () => {
  process.env.SMTP_USER = 'test'; process.env.SMTP_PASSWORD = 'test'; process.env.CLIENT_URL = 'http://localhost:3000';
  const user = await User.create({ name: 'Test', email: 'reset@example.com', password: 'Old123!', role: 'ADMIN', isActive: true });
  await Session.create({ userId: user._id, token: 'hash', expiresAt: new Date(Date.now() + 100000) });
  await requestPasswordReset(user.email);
  const token = /token=([a-f0-9]{64})/.exec((sendEmail as jest.Mock).mock.calls[0][2])?.[1];
  if (!token) throw new Error('Sıfırlama bağlantısı eksik');
  expect((await PasswordReset.findOne().orFail()).tokenHash).not.toBe(token);
  await resetPassword(token, 'New456!');
  expect(await (await User.findById(user._id).select('+password').orFail()).comparePassword('New456!')).toBe(true);
  expect((await Session.findOne().orFail()).isActive).toBe(false);
  await expect(resetPassword(token, 'Other789!')).rejects.toThrow('geçersiz');
});

test('unknown reset accounts send no message; failed email leaves no usable token', async () => {
  process.env.SMTP_USER = 'test'; process.env.SMTP_PASSWORD = 'test';
  await requestPasswordReset('unknown@example.com');
  expect(sendEmail).not.toHaveBeenCalled();
  await User.create({ name: 'Test', email: 'reset@example.com', password: 'Old123!', role: 'ADMIN', isActive: true });
  (sendEmail as jest.Mock).mockResolvedValue(false);
  await requestPasswordReset('reset@example.com');
  expect(await PasswordReset.countDocuments()).toBe(0);
});

test('customer fields survive create/update and real project count is returned', async () => {
  const created = await invoke(createClient, { name: 'Şirket', email: 'client@example.com', companyName: 'Şirket Ltd', contactPerson: 'Ayşe', industry: 'Medya', status: 'Pasif', taxNumber: '123', notes: 'Özel not' });
  const client = created.json.mock.calls[0][0];
  expect(client.status).toBe('Inactive'); expect(client.company).toBe('Şirket Ltd'); expect(client.id).toBe(String(client._id));
  await Project.create({ name: 'Proje', client: client._id });
  await invoke(updateClient, { address: 'Merkez, No 5', district: 'Nilüfer', city: 'Bursa', notes: 'Yeni not', status: 'Active', taxNumber: '456' }, { id: String(client._id) });
  const table = await getDataByType('clients');
  const rows = parseCSV((await renderTable(table, 'csv')).content.toString());
  expect(rows[0]).toMatchObject({ Adres: 'Merkez, No 5', İlçe: 'Nilüfer', İl: 'Bursa' });
  const listed = await invoke(getClients);
  expect(listed.json.mock.calls[0][0].clients[0]).toMatchObject({ projectCount: 1, notes: 'Yeni not', industry: 'Medya', status: 'Active', taxNumber: '456' });
});

test('media cannot be removed while a site section or project still uses it', async () => {
  const { deleteMedia } = await import('../../controllers/media.controller');
  const { default: Media } = await import('../../models/Media');
  const { SiteContent } = await import('../../models/SiteContent');
  const { default: ShowcaseProject } = await import('../../models/ShowcaseProject');
  const media = await Media.create({ name: 'Yerel', url: '/local.mp4', type: 'video' });
  const remove = () => invoke(deleteMedia, {}, { id: String(media._id) });
  const hero = await SiteContent.create({ section: 'hero', data: { videoUrl: media.url } });
  expect((await remove()).status).toHaveBeenCalledWith(409);
  await hero.deleteOne();
  const project = await ShowcaseProject.create({ title: 'Test', type: 'video', videoUrl: media.url });
  expect((await remove()).status).toHaveBeenCalledWith(409);
  expect(await Media.findById(media._id)).not.toBeNull();
  await project.deleteOne();
  expect((await remove()).status).toHaveBeenCalledWith(200);
  expect(await Media.findById(media._id)).toBeNull();
});

async function stockFixture() {
  const category = await Category.create({ name: 'Görüntü', slug: 'goruntu' });
  const location = await Location.create({ name: 'İkinci Depo', type: 'WAREHOUSE' });
  const equipment = await Equipment.create({ name: 'Işık, "özel"\nÜnite', category: category._id, location: location._id, trackingType: 'BULK', quantity: 10, qrCode: 'TEST-QR' });
  const client = await Client.create({ name: 'Müşteri', email: 'stock@example.com' });
  return { equipment, client };
}

test('reports generate real files; CSV/Excel round-trip current stock fields', async () => {
  const { equipment, client } = await stockFixture();
  await Project.create({ name: 'Proje', client: client._id, startDate: new Date() });
  const table = await getDataByType('equipment');
  const rows = parseCSV((await renderTable(table, 'csv')).content.toString());
  expect(rows[0]).toMatchObject({ Ad: equipment.name, Kategori: 'Görüntü', Miktar: '10', Konum: 'İkinci Depo' });
  const excel = await renderTable(table, 'excel');
  const excelRows = await parseImportFile({ buffer: excel.content, originalname: 'data.xlsx' } as Express.Multer.File);
  expect(excelRows[0]).toMatchObject({ Ad: equipment.name, Miktar: '10' });
  await Equipment.deleteMany({});
  const session = await mongoose.startSession();
  try { await session.withTransaction(() => importRow('equipment', rows[0], session, userId)); } finally { await session.endSession(); }
  const imported = await Equipment.findOne();
  expect(imported?.quantity).toBe(10);
  expect(await InventoryLog.findOne({ equipment: imported?._id, user: userId })).toMatchObject({ action: 'CHECK_IN', quantityChanged: 10 });
  for (const buffer of [await reportService.generateInventoryPDF(), await reportService.generateProjectsPDF(), (await renderTable(table, 'pdf')).content]) expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await reportService.generateProjectsExcel() as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  expect(workbook.worksheets[0].getRow(2).getCell(2).text).toBe('Müşteri');
  const period = { scope: 'past' as const, start: new Date('2001-01-01'), end: new Date('2001-01-02') };
  const past = await reportService.generateProjectsExcel(period);
  await workbook.xlsx.load(past as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  expect(workbook.worksheets[0].rowCount).toBe(1);
  const stock = await reportService.generateInventoryExcel();
  await workbook.xlsx.load(stock as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  expect(workbook.worksheets[0].getRow(2).getCell(8).text).toBe('İkinci Depo');
});

test('schedule validates cron and sends real attachments only on success', async () => {
  expect(generateCronExpression({ frequency: 'CUSTOM', cronExpression: 'invalid' })).toBeNull();
  expect(generateCronExpression({ frequency: 'WEEKLY', dayOfWeek: 9, time: '09:00' })).toBeNull();
  expect(calculateNextRun({ frequency: 'CUSTOM', cronExpression: '0 9 * * *' }).getTime()).toBeGreaterThan(Date.now());
  const schedule = await ReportSchedule.create({ name: 'Test', type: 'CUSTOM', reportType: 'ALL', recipients: ['test@example.com'], format: 'PDF', schedule: { frequency: 'CUSTOM', cronExpression: '0 9 * * *' }, createdBy: userId });
  startScheduledReport(schedule); startScheduledReport(schedule); stopScheduledReport(String(schedule._id));
  (sendEmail as jest.Mock).mockResolvedValue(false);
  await expect(runScheduledReport(String(schedule._id))).rejects.toThrow('gönderilemedi');
  expect((await ReportSchedule.findById(schedule._id))?.lastSent).toBeUndefined();
  (sendEmail as jest.Mock).mockResolvedValue(true);
  await runScheduledReport(String(schedule._id));
  expect((sendEmail as jest.Mock).mock.calls.slice(-1)[0][4]).toHaveLength(4);
  expect((await ReportSchedule.findById(schedule._id))?.lastSent).toBeInstanceOf(Date);
});

async function receiveOutstanding(project: string) {
  const { returnInventory } = await import('../../services/inventoryTransfer.service');
  const item = await Equipment.findOne({ currentProject: project }).orFail();
  await mongoose.connection.transaction(session => returnInventory(String(item._id), item.quantity, userId, session));
}

test('project create, completion and deletion conserve labelled bulk stock', async () => {
  const { equipment, client } = await stockFixture();
  const project = await projectService.createProject({ name: 'Proje', client: String(client._id), startDate: new Date(), equipment: [String(equipment._id)], createdBy: userId });
  expect((await Equipment.findById(equipment._id))?.quantity).toBe(0);
  const completed = await projectService.updateProject(String(project._id), { status: 'COMPLETED', userId, budget: 0 });
  expect(completed.status).toBe('COMPLETED');
  expect((await Equipment.findById(equipment._id))?.quantity).toBe(0);
  await expect(projectService.deleteProject(String(project._id), userId)).rejects.toMatchObject({ statusCode: 409 });
  await receiveOutstanding(String(project._id));
  expect((await Equipment.findById(equipment._id))?.quantity).toBe(10);
  const second = await projectService.createProject({ name: 'Proje 2', client: String(client._id), startDate: new Date(), equipment: [String(equipment._id)], createdBy: userId });
  await expect(projectService.deleteProject(String(second._id), userId)).rejects.toMatchObject({ statusCode: 409 });
  await receiveOutstanding(String(second._id));
  await projectService.deleteProject(String(second._id), userId);
  expect((await Equipment.findById(equipment._id))?.quantity).toBe(10);
  expect(await Equipment.countDocuments()).toBe(1);
});

test('report schedule rejects empty or invalid recipient lists', async () => {
  const base = { name: 'Test', type: 'CUSTOM', reportType: 'ALL', schedule: { frequency: 'CUSTOM' as const, cronExpression: '0 9 * * *' }, createdBy: userId } as const;
  await expect(ReportSchedule.create({ ...base, recipients: [] })).rejects.toThrow('alıcı');
  await expect(ReportSchedule.create({ ...base, recipients: ['invalid'] })).rejects.toThrow('alıcı');
});

test('replaying completion keeps its date and reopening clears it', async () => {
  const { updateTask } = await import('../../controllers/task.controller');
  const { Task } = await import('../../models');
  const first = new Date('2025-01-02T10:30:00Z');
  const task = await Task.create({ title: 'Deneme', status: 'COMPLETED', completedDate: first });
  const change = async (status: string) => {
    const res = await invoke(updateTask, { status }, { id: String(task._id) });
    expect(res.status).toHaveBeenCalledWith(200);
    return res.json.mock.calls[0][0].task;
  };
  expect((await change('COMPLETED')).completedDate).toEqual(first);
  expect((await change('IN_PROGRESS')).completedDate).toBeUndefined();
  expect((await Task.findById(task._id).orFail()).completedDate).toBeUndefined();
  expect((await change('COMPLETED')).completedDate).toBeInstanceOf(Date);
});

test('inventory pages honor name sorting and break ties consistently', async () => {
  const { default: controller } = await import('../../controllers/inventory.controller');
  const { equipment } = await stockFixture();
  const items = await Equipment.create(['Zebra', 'Adaptör', 'Adaptör'].map((name, index) => ({
    name, category: equipment.category, qrCode: `PAGED-${index}`, trackingType: 'BULK' as const, quantity: 1,
  })));
  const ids: string[] = [];
  for (const page of ['1', '2']) {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await controller.getItems({ query: { sort: 'name', page, limit: '2' } } as unknown as Request, res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(200);
    const { data, pagination } = res.json.mock.calls[0][0];
    expect(pagination).toEqual({ page: Number(page), pages: 2, total: 4 });
    ids.push(...data.map((item: { _id: unknown }) => String(item._id)));
  }
  expect(ids).toEqual([items[1], items[2], equipment, items[0]].map(item => String(item._id)));
});

test('two jobs share ten units without overselling, duplicating returns or losing the source', async () => {
  const { assignInventory } = await import('../../services/inventoryTransfer.service');
  const { default: InventoryLog } = await import('../../models/InventoryLog');
  const { equipment, client } = await stockFixture();
  const first = await Project.create({ name: 'Salon A', client: client._id, status: 'ACTIVE' });
  const second = await Project.create({ name: 'Salon B', client: client._id, status: 'ACTIVE' });
  const assign = (id: string, units: number) => mongoose.connection.transaction(session =>
    assignInventory(String(equipment._id), id, units, userId, session));
  const firstId = String(first._id);
  const secondId = String(second._id);
  await assign(firstId, 3);
  await assign(firstId, 1);
  await assign(secondId, 5);
  await expect(assign(secondId, 2)).rejects.toThrow('Yetersiz stok');
  expect((await Equipment.findById(equipment._id).orFail()).quantity).toBe(1);
  expect(await Equipment.countDocuments({ currentProject: firstId })).toBe(1);
  expect((await Equipment.findOne({ currentProject: firstId }).orFail()).quantity).toBe(4);
  await projectService.updateProject(firstId, { status: 'COMPLETED', userId });
  await projectService.updateProject(firstId, { status: 'COMPLETED', userId });
  expect((await Equipment.findById(equipment._id).orFail()).quantity).toBe(1);
  await receiveOutstanding(firstId);
  expect((await Equipment.findById(equipment._id).orFail()).quantity).toBe(5);
  expect((await Equipment.findOne({ currentProject: secondId }).orFail()).quantity).toBe(5);
  await expect(assign(firstId, 1)).rejects.toThrow('Kapanmış');
  await receiveOutstanding(secondId);
  await projectService.deleteProject(secondId, userId);
  expect(await Equipment.countDocuments()).toBe(1);
  expect(await Equipment.findById(equipment._id)).toMatchObject({ quantity: 10, status: 'AVAILABLE', qrCode: 'TEST-QR' });
  const history = await InventoryLog.find({ equipment: equipment._id });
  expect(history.filter(entry => entry.action === 'CHECK_IN').map(entry => entry.quantityChanged).sort()).toEqual([4, 5]);
});

test('inventory edits persist quantity/tracking fields and reject changes to assigned stock', async () => {
  const { default: controller } = await import('../../controllers/inventory.controller');
  const { equipment } = await stockFixture();
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const update = async (body: unknown) => {
    res.status.mockClear(); res.json.mockClear();
    await controller.updateItem({ params: { id: String(equipment._id) }, body, user: { id: userId } } as unknown as Request, res as unknown as Response);
    return res.status.mock.calls[0][0];
  };
  expect(await update({ quantity: 12, brand: '', notes: 'Sayım yapıldı' })).toBe(200);
  expect((await Equipment.findById(equipment._id))?.quantity).toBe(12);
  const { default: InventoryLog } = await import('../../models/InventoryLog');
  expect(await InventoryLog.findOne({ action: 'COUNT_UPDATE' })).toMatchObject({ quantityChanged: 2 });
  expect(await update({ quantity: -1 })).toBe(400);
  expect(await update({ trackingType: 'SERIALIZED', quantity: 1, serialNumber: 'SERIAL-001' })).toBe(200);
  expect((await Equipment.findById(equipment._id))?.trackingType).toBe('SERIALIZED');
  await Equipment.updateOne({ _id: equipment._id }, { currentProject: new mongoose.Types.ObjectId(), status: 'IN_USE' });
  expect(await update({ quantity: 5 })).toBe(400);
  expect((await Equipment.findById(equipment._id))?.quantity).toBe(1);
});

test('failed project assignment rolls back tasks and sends no email/calendar event', async () => {
  const { equipment, client } = await stockFixture();
  await Equipment.updateOne({ _id: equipment._id }, { status: 'MAINTENANCE' });
  const member = await User.create({ name: 'Test', email: 'member@example.com', password: 'Test123!', role: 'ADMIN' });
  await expect(projectService.createProject({ name: 'Geçersiz Proje', client: String(client._id), startDate: new Date(), equipment: [String(equipment._id)], team: [String(member._id)], createdBy: userId })).rejects.toThrow('müsait');
  const { Task } = await import('../../models');
  expect(await Task.countDocuments()).toBe(0);
  expect(await Project.countDocuments()).toBe(0);
  expect(sendEmail).not.toHaveBeenCalled();
  const { default: calendar } = await import('../../services/calendarSync.service');
  expect(calendar.syncProjectEvent).not.toHaveBeenCalled();
});

test('project quantities are explicit, additions merge and a stale edit cannot return the new stock', async () => {
  const { equipment, client } = await stockFixture();
  const source = String(equipment._id);
  const input = { name: 'Adet testi', client: String(client._id), startDate: new Date(), equipment: [source], createdBy: userId };
  await expect(projectService.createProject({ ...input, equipmentQuantities: {} })).rejects.toThrow('adet');
  await expect(projectService.createProject({ ...input, equipmentQuantities: { [source]: 1.5 } })).rejects.toThrow('adet');
  await expect(projectService.createProject({ ...input, equipmentQuantities: { [source]: 11 } })).rejects.toThrow('Yetersiz');
  expect(await Project.countDocuments()).toBe(0);
  const project = await projectService.createProject({ ...input, equipmentQuantities: { [source]: 3 } });
  const id = String(project._id);
  const row = await Equipment.findOne({ currentProject: id }).orFail();
  expect(row.quantity).toBe(3);
  const assigned = String(row._id);
  const expectedEquipment = { [assigned]: 3 };
  await projectService.updateProject(id, { equipment: [assigned, source], equipmentQuantities: { [source]: 2 }, expectedEquipment, userId });
  expect(await Equipment.findById(source)).toMatchObject({ quantity: 5 });
  await expect(projectService.updateProject(id, { equipment: [], equipmentQuantities: {}, expectedEquipment, userId })).rejects.toMatchObject({ statusCode: 409 });
  expect(await Equipment.findById(assigned)).toMatchObject({ quantity: 5 });
  await projectService.updateProject(id, { equipment: [], equipmentQuantities: {}, expectedEquipment: { [assigned]: 5 }, userId });
  expect(await Equipment.findById(source)).toMatchObject({ quantity: 5 });
  expect(await Equipment.findById(assigned)).toMatchObject({ quantity: 5, status: 'RETURN_PENDING' });
  await receiveOutstanding(id);
  expect(await Equipment.findById(source)).toMatchObject({ quantity: 10 });
  expect(await Equipment.countDocuments({ currentProject: id })).toBe(0);
});
