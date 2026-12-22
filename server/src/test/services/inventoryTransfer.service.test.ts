import mongoose from 'mongoose';
import { Request, Response } from 'express';
import Equipment from '../../models/Equipment';
import Project from '../../models/Project';
import Case from '../../models/Case';
import InventoryLog from '../../models/InventoryLog';
import { assignInventory, returnInventory } from '../../services/inventoryTransfer.service';
import { processCaseQR } from '../../controllers/case.controller';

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
  box.items.push({ equipment: second._id as mongoose.Types.ObjectId, quantity: 1 }); await box.save();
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

test('automatic closure returns case stock once and skips extended projects', async () => {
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
  expect(await Project.findById(project._id)).toMatchObject({ status: 'COMPLETED', equipment: [] });
  expect((await Equipment.findById(item._id))?.quantity).toBe(10);
  expect(await InventoryLog.countDocuments({ automatedBy: 'SCHEDULER', action: 'CHECK_IN', quantityChanged: 2 })).toBe(1);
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
  expect((await Equipment.findById(item._id))?.quantity).toBe(10);
  expect(await Project.findById(project._id)).toMatchObject({ status: 'CANCELLED', equipment: [] });
  expect(await InventoryLog.countDocuments({ automatedBy: 'CALENDAR', action: 'CHECK_IN' })).toBe(1);
});
