import mongoose from 'mongoose';
import { Request, Response } from 'express';
import Equipment from '../../models/Equipment';
import Project from '../../models/Project';
import Case from '../../models/Case';
import InventoryLog from '../../models/InventoryLog';
import { assignInventory, returnInventory } from '../../services/inventoryTransfer.service';
import { processCaseQR, receiveCase } from '../../controllers/case.controller';

const userId = new mongoose.Types.ObjectId().toString();
const transaction = async (fn: (session: mongoose.ClientSession) => Promise<unknown>) => {
  const session = await mongoose.startSession();
  try { await session.withTransaction(() => fn(session)); } finally { await session.endSession(); }
};
const fixture = async () => {
  await Equipment.init();
  const project = await Project.create({ name: 'Transfer test', status: 'APPROVED', startDate: new Date(), endDate: new Date(Date.now() + 86400000), location: 'Test' });
  const item = await Equipment.create({ name: 'Cable', quantity: 10, trackingType: 'BULK', qrCode: 'BULK-UNIQUE', category: new mongoose.Types.ObjectId(), location: new mongoose.Types.ObjectId() });
  const box = await Case.create({ name: 'Test case', qrCode: 'CASE-TEST', project: project._id, createdBy: userId, items: [{ equipment: item._id, quantity: 2 }] });
  return { project, item, box };
};
const scan = async (qrCode: string, expectedUpdatedAt?: string) => {
  const json = jest.fn(); const status = jest.fn().mockReturnValue({ json });
  await processCaseQR({ body: { qrCode, expectedUpdatedAt }, user: { id: userId } } as unknown as Request, { status } as unknown as Response);
  return { status: status.mock.calls[0][0], body: json.mock.calls[0][0] };
};

afterEach(() => jest.restoreAllMocks());

test('a QR-labelled bulk split and partial/full return preserve stock and its label', async () => {
  const { item, project } = await fixture();
  await transaction(s => assignInventory(String(item._id), String(project._id), 3, userId, s));
  const child = await Equipment.findOne({ currentProject: project._id }).orFail();
  expect(child?.quantity).toBe(3); expect(child?.qrCode).toBeUndefined();
  expect((await Equipment.findById(item._id))?.quantity).toBe(7);
  expect((await Project.findById(project._id))?.equipment.map(String)).toContain(String(child._id));
  await transaction(s => returnInventory(String(child._id), 1, userId, s));
  await transaction(s => returnInventory(String(child._id), 2, userId, s));
  expect((await Equipment.findById(item._id))?.quantity).toBe(10);
  expect((await Equipment.findById(item._id))?.qrCode).toBe('BULK-UNIQUE');
  expect(await Equipment.findById(child._id)).toBeNull();
  expect((await Project.findById(project._id))?.equipment).toHaveLength(0);
});

test('a stale checkout confirmation cannot transfer a modified case', async () => {
  const { item, box } = await fixture();
  const stale = new Date(box.updatedAt.getTime() - 1).toISOString();
  expect((await scan(box.qrCode, stale)).status).toBe(409);
  expect((await Equipment.findById(item._id))?.quantity).toBe(10);
  expect((await Case.findById(box._id))?.status).toBe('PENDING');
});

test('concurrent and repeated scans transfer a case once', async () => {
  const { item, box } = await fixture();
  const results = await Promise.all([scan(box.qrCode), scan(box.qrCode)]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect((await scan(box.qrCode)).status).toBe(409);
  expect((await Equipment.findById(item._id))?.quantity).toBe(8);
  expect(await InventoryLog.countDocuments()).toBe(1);
  expect((await Case.findById(box._id))?.status).toBe('PROCESSED');
});

test('a log failure rolls back stock, project and case state', async () => {
  const { item, box, project } = await fixture();
  jest.spyOn(InventoryLog, 'create').mockRejectedValueOnce(new Error('write failed'));
  expect((await scan(box.qrCode)).status).toBe(500);
  expect((await Equipment.findById(item._id))?.quantity).toBe(10);
  expect((await Case.findById(box._id))?.status).toBe('PENDING');
  expect((await Project.findById(project._id))?.equipment).toHaveLength(0);
  expect(await Equipment.countDocuments()).toBe(1);
});

test('an insufficient second case item rolls back earlier items', async () => {
  const { item, box } = await fixture();
  const second = await Equipment.create({ name: 'Empty', quantity: 0 });
  box.items.push({ equipment: second._id as mongoose.Types.ObjectId, quantity: 1, returned: 0, missing: 0, damaged: 0 }); await box.save();
  expect((await scan(box.qrCode)).status).toBe(400);
  expect((await Equipment.findById(item._id))?.quantity).toBe(10);
  expect(await InventoryLog.countDocuments()).toBe(0);
});

test.each([0, -1, 1.5, NaN])('rejects invalid quantity %s without changing stock', async quantity => {
  const { item, project } = await fixture();
  await expect(transaction(s => assignInventory(String(item._id), String(project._id), quantity, userId, s))).rejects.toThrow('tam sayı');
  expect((await Equipment.findById(item._id))?.quantity).toBe(10);
});

test('a legacy bulk record retains its physical QR label after a partial and final return', async () => {
  const { item, project } = await fixture();
  item.status = 'IN_USE'; item.currentProject = project._id as mongoose.Types.ObjectId; await item.save();
  project.equipment = [item._id as mongoose.Types.ObjectId]; await project.save();
  await transaction(s => returnInventory(String(item._id), 3, userId, s));
  await transaction(s => returnInventory(String(item._id), 7, userId, s));
  const labelled = await Equipment.findOne({ qrCode: 'BULK-UNIQUE' });
  expect(labelled?.status).toBe('AVAILABLE');
  expect(labelled?.currentProject).toBeFalsy();
  expect((await Equipment.find()).reduce((sum, stock) => sum + stock.quantity, 0)).toBe(10);
  expect((await Project.findById(project._id))?.equipment).toHaveLength(0);
});

test('automatic closure marks case stock pending once and skips extended projects', async () => {
  const { default: projects } = await import('../../services/project.service');
  const { item, box, project } = await fixture();
  project.status = 'ACTIVE';
  await project.save();
  expect((await scan(box.qrCode)).status).toBe(200);
  if (!project.endDate) throw new Error('Missing fixture date');
  const before = new Date(project.endDate.getTime() + 1000);
  expect(await projects.completeExpiredProjects(project.endDate)).toBe(0);
  expect(await projects.completeExpiredProjects(before)).toBe(1);
  expect(await projects.completeExpiredProjects(before)).toBe(0);
  const row = await Equipment.findOne({ currentProject: project._id }).orFail();
  expect(row).toMatchObject({ status: 'RETURN_PENDING', quantity: 2 });
  expect(await Project.findById(project._id)).toMatchObject({ status: 'COMPLETED', equipment: [row._id] });
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURN_PENDING' });
  expect((await Equipment.findById(item._id))?.quantity).toBe(8);
  expect(await InventoryLog.countDocuments({ automatedBy: 'SCHEDULER', action: 'RETURN_PENDING', quantityChanged: 2 })).toBe(1);
  expect(await InventoryLog.countDocuments({ action: 'CHECK_IN' })).toBe(0);
  await transaction(s => returnInventory(String(row._id), 2, userId, s));
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 10 });
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURNED' });
});

test('calendar cancellation rolls back on log failure and retries without duplicate returns', async () => {
  const { default: projects } = await import('../../services/project.service');
  const { item, box, project } = await fixture();
  project.googleCalendarEventId = 'event';
  await project.save();
  await scan(box.qrCode);
  const cancel = (googleEventId: string) => projects.closeAutomatically(String(project._id), { googleEventId });
  expect(await cancel('other')).toBe(false);
  jest.spyOn(InventoryLog, 'create').mockRejectedValueOnce(new Error('log failed'));
  await expect(cancel('event')).rejects.toThrow('log failed');
  expect((await Equipment.findById(item._id))?.quantity).toBe(8);
  expect((await Project.findById(project._id))?.status).toBe('APPROVED');
  expect(await cancel('event')).toBe(true);
  expect(await cancel('event')).toBe(false);
  const row = await Equipment.findOne({ currentProject: project._id }).orFail();
  expect(row).toMatchObject({ status: 'RETURN_PENDING', quantity: 2 });
  expect(await Project.findById(project._id)).toMatchObject({ status: 'CANCELLED', equipment: [row._id] });
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURN_PENDING' });
  expect((await Equipment.findById(item._id))?.quantity).toBe(8);
  expect(await InventoryLog.countDocuments({ automatedBy: 'CALENDAR', action: 'RETURN_PENDING', quantityChanged: 2 })).toBe(1);
  expect(await InventoryLog.countDocuments({ action: 'CHECK_IN' })).toBe(0);
  await transaction(s => returnInventory(String(row._id), 2, userId, s));
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 10 });
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURNED' });
});

test('two projects cannot check out the same last unit concurrently', async () => {
  const { project, item } = await fixture();
  const other = await Project.create({ name: 'Other', status: 'ACTIVE', location: 'Test', startDate: new Date() });
  item.quantity = 1;
  await item.save();
  const results = await Promise.allSettled([project, other].map(p =>
    transaction(s => assignInventory(String(item._id), String(p._id), 1, userId, s))));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 0 });
  expect(await Equipment.countDocuments({ status: 'IN_USE', sourceEquipment: item._id })).toBe(1);
  expect(await InventoryLog.countDocuments({ action: 'CHECK_OUT' })).toBe(1);
});

test('closing a project leaves only the outstanding balance of a case pending', async () => {
  const { default: projects } = await import('../../services/project.service');
  const { default: Maintenance } = await import('../../models/Maintenance');
  const { project, item, box } = await fixture();
  project.status = 'ACTIVE';
  await project.save();
  box.items[0].quantity = 5;
  await box.save();
  expect((await scan(box.qrCode)).status).toBe(200);
  const assigned = await Equipment.findOne({ currentProject: project._id }).orFail();
  const id = String(assigned._id);
  await transaction(s => returnInventory(id, 1, userId, s, 'MISSING'));
  await transaction(s => returnInventory(id, 2, userId, s, 'DAMAGED'));
  expect(await Equipment.findById(id)).toMatchObject({ status: 'IN_USE', quantity: 2 });
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 5 });
  expect(await projects.completeExpiredProjects(new Date(Date.now() + 2 * 86400000))).toBe(1);
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 5 });
  expect(await Equipment.findById(id)).toMatchObject({ status: 'RETURN_PENDING', quantity: 2 });
  await transaction(s => returnInventory(id, 2, userId, s));
  expect(await Case.findById(box._id)).toMatchObject({ status: 'EXCEPTION', items: [{ damaged: 2, missing: 1, returned: 2 }] });
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 7 });
  expect(await Equipment.findOne({ status: 'MISSING' })).toMatchObject({ quantity: 1 });
  const damaged = await Equipment.findOne({ status: 'MAINTENANCE' }).orFail();
  expect(damaged.quantity).toBe(2);
  expect(await Maintenance.countDocuments({ equipment: damaged._id, status: 'IN_PROGRESS' })).toBe(1);
  expect(await Equipment.countDocuments({ currentProject: project._id })).toBe(0);
  expect(await Project.findById(project._id)).toMatchObject({ equipment: [] });
  expect((await Equipment.find()).reduce((sum, row) => sum + row.quantity, 0)).toBe(10);
});

test.each(['MISSING', 'DAMAGED'] as const)('a %s serial unit keeps its identity and cannot be checked out', async condition => {
  const { project } = await fixture();
  const equipment = await Equipment.create({ name: 'Camera', trackingType: 'SERIALIZED', serialNumber: 'SER-1', qrCode: 'QR-1' });
  const id = String(equipment._id);
  const checkout = () => transaction(s => assignInventory(id, String(project._id), 1, userId, s));
  await checkout();
  await transaction(s => returnInventory(id, 1, userId, s, condition));
  const after = await Equipment.findById(id).orFail();
  expect(after).toMatchObject({ serialNumber: 'SER-1', qrCode: 'QR-1', status: condition === 'DAMAGED' ? 'MAINTENANCE' : 'MISSING' });
  expect(after.currentProject).toBeFalsy();
  expect(await Project.findById(project._id)).toMatchObject({ equipment: [] });
  await expect(checkout()).rejects.toThrow('müsait değil');
});

async function submitReceipt(body: object) {
  const json = jest.fn(); const status = jest.fn().mockReturnValue({ json });
  await receiveCase({ body, user: { id: userId } } as unknown as Request, { status } as unknown as Response);
  return status.mock.calls[0][0];
}

async function receipt(qrCode: string, returned = 1, damaged = 0, missing = 0) {
  const box = await Case.findOne({ qrCode }).orFail();
  return { qrCode, expectedUpdatedAt: box.updatedAt.toISOString(), expectedVersion: box.__v,
    items: [{ assignment: String(box.items[0].assignment), returned, damaged, missing }] };
}

test('two cases and loose bulk in one project keep independent receipt balances', async () => {
  const { outstandingQuantity } = await import('../../utils/scheduledTasks');
  const { item, project, box } = await fixture();
  const other = await Case.create({ name: 'B', project: project._id, createdBy: userId, qrCode: 'CASE-B',
    items: [{ equipment: item._id, quantity: 4 }] });
  await transaction(s => assignInventory(String(item._id), String(project._id), 2, userId, s));
  for (const c of [box, other]) expect((await scan(c.qrCode)).status).toBe(200);
  expect(await Equipment.countDocuments({ currentProject: project._id })).toBe(3);
  expect(await outstandingQuantity(String(project._id))).toBe(8);
  const a = await receipt(box.qrCode);
  const b = await receipt(other.qrCode, 1, 1, 1);
  expect(await submitReceipt({ ...a, items: b.items })).toBe(400);
  expect(await submitReceipt({ ...a, items: [...a.items, ...a.items] })).toBe(400);
  expect(await submitReceipt(await receipt(box.qrCode, 3))).toBe(400);
  expect(await submitReceipt(await receipt(box.qrCode, 0))).toBe(400);
  expect(await submitReceipt(await receipt(box.qrCode, 0.5))).toBe(400);
  expect(await submitReceipt(await receipt(box.qrCode, -1))).toBe(400);
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 2 });
  expect(await submitReceipt(b)).toBe(200);
  expect(await submitReceipt(b)).toBe(409);
  expect(await Equipment.findById(b.items[0].assignment)).toMatchObject({ quantity: 1 });
  expect(await Case.findById(other._id)).toMatchObject({ items: [{ returned: 1, damaged: 1, missing: 1 }] });
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 3 });
  expect((await Promise.all([submitReceipt(a), submitReceipt(a)])).sort()).toEqual([200, 409]);
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 4 });
  await transaction(s => returnInventory(a.items[0].assignment, 1, userId, s));
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURNED', items: [{ returned: 2 }] });
  expect(await submitReceipt(await receipt(other.qrCode))).toBe(200);
  expect(await Case.findById(other._id)).toMatchObject({ status: 'EXCEPTION' });
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 6 });
  expect(await outstandingQuantity(String(project._id))).toBe(2);
  expect(await Equipment.countDocuments({ currentProject: project._id })).toBe(1);
  expect((await Equipment.find()).reduce((sum, row) => sum + row.quantity, 0)).toBe(10);
});

test('a stale or failed second line never credits the first line, including serialized equipment', async () => {
  const { box, item } = await fixture();
  const serial = await Equipment.create({ name: 'Camera', trackingType: 'SERIALIZED', serialNumber: 'S-123' });
  box.items.push({ equipment: serial._id as mongoose.Types.ObjectId, quantity: 1, returned: 0, missing: 0, damaged: 0 });
  await box.save();
  expect((await scan(box.qrCode)).status).toBe(200);
  const body = await receipt(box.qrCode, 2);
  body.items.push({ assignment: String(serial._id), returned: 2, damaged: 0, missing: 0 });
  expect(await submitReceipt(body)).toBe(400);
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 8 });
  expect(await InventoryLog.countDocuments({ action: 'CHECK_IN' })).toBe(0);
  body.items[1].returned = 1;
  expect(await submitReceipt(body)).toBe(200);
  expect(await submitReceipt(body)).toBe(409);
  expect(await Equipment.findById(serial._id)).toMatchObject({ status: 'AVAILABLE', serialNumber: 'S-123' });
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 10 });
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURNED' });
});

test('a single removed case line waits without changing the other line or accepting an old count', async () => {
  const { default: projects } = await import('../../services/project.service');
  const { box, project, item } = await fixture();
  const camera = await Equipment.create({ name: 'Kamera', trackingType: 'SERIALIZED', serialNumber: 'CAM-42' });
  box.items.push({ equipment: camera._id as mongoose.Types.ObjectId, quantity: 1, returned: 0, damaged: 0, missing: 0 });
  await box.save();
  expect((await scan(box.qrCode)).status).toBe(200);
  const stale = await receipt(box.qrCode, 2);
  await projects.updateProject(String(project._id), { equipment: [String(camera._id)], userId });
  expect(await submitReceipt(stale)).toBe(409);
  expect(await Case.findById(box._id)).toMatchObject({
    status: 'RETURN_PENDING', items: [{ awaitingReturn: true }, { awaitingReturn: false }],
  });
  expect(await Equipment.findById(camera._id)).toMatchObject({ status: 'IN_USE' });
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 8 });
  expect(await submitReceipt(await receipt(box.qrCode, 2))).toBe(200);
  expect(await Case.findById(box._id)).toMatchObject({ status: 'PROCESSED' });
  await projects.updateProject(String(project._id), { status: 'CANCELLED', userId });
  const other = await Project.create({ name: 'Other', status: 'ACTIVE', startDate: new Date() });
  const checkout = () => transaction(s => assignInventory(String(camera._id), String(other._id), 1, userId, s));
  await expect(checkout()).rejects.toThrow('müsait değil');
  await transaction(s => returnInventory(String(camera._id), 1, userId, s));
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURNED' });
  await checkout();
  expect((await Equipment.findById(camera._id))?.currentCase).toBeUndefined();
  expect((await Equipment.findById(camera._id))?.currentProject?.toString()).toBe(String(other._id));
});

test('an individual return racing a full case receipt credits warehouse stock only once', async () => {
  const { box, item } = await fixture();
  await scan(box.qrCode);
  const body = await receipt(box.qrCode, 2);
  const results = await Promise.all([
    submitReceipt(body),
    transaction(s => returnInventory(body.items[0].assignment, 2, userId, s)).then(() => 200, () => 409),
  ]);
  expect(results.sort()).toEqual([200, 409]);
  expect(await Equipment.findById(item._id)).toMatchObject({ quantity: 10 });
  expect(await Case.findById(box._id)).toMatchObject({ status: 'RETURNED', items: [{ returned: 2 }] });
  expect(await InventoryLog.countDocuments({ action: 'CHECK_IN', quantityChanged: 2 })).toBe(1);
});
