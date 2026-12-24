import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { Client, Project, Equipment, VersionHistory, Session, User } from '../../models';
import Category from '../../models/Category';
import Location from '../../models/Location';
import qrService from '../../services/qrCode.service';
import projectService from '../../services/project.service';
import { rollbackToVersion } from '../../utils/versionHistory';
import { getActiveSessions, terminateAllOtherSessions, terminateSession } from '../../controllers/session.controller';
import { authenticate } from '../../middleware/auth.middleware';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, createTokenHash } from '../../utils/authTokens';

jest.mock('../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue(true) }));
jest.mock('../../utils/auditLogger', () => ({ logAction: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../services/calendarSync.service', () => ({ __esModule: true, default: { syncProjectEvent: jest.fn().mockResolvedValue(undefined), deleteProjectEvent: jest.fn().mockResolvedValue(undefined) } }));
const actor = new mongoose.Types.ObjectId();
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

async function fixture() {
  const client = await Client.create({ name: 'Sürüm müşterisi', email: 'version@example.com' });
  const category = await Category.create({ name: 'Test', slug: 'test' });
  const location = await Location.create({ name: 'Depo', type: 'WAREHOUSE' });
  const equipment = await Equipment.create({ name: 'Test', category: category._id, location: location._id, trackingType: 'SERIALIZED', serialNumber: 'SERIAL-1', quantity: 1 });
  return { client, equipment };
}

test('project snapshots are saved atomically and first version can be restored with stock preserved', async () => {
  const { client, equipment } = await fixture();
  const created = await projectService.createProject({ name: 'İlk ad', client: String(client._id), startDate: new Date(), equipment: [String(equipment._id)], createdBy: String(actor) });
  const id = new mongoose.Types.ObjectId(String(created._id));
  await projectService.updateProject(String(id), { name: 'İkinci ad', description: 'Yeni açıklama', userId: String(actor) });
  expect(await VersionHistory.countDocuments({ resourceId: id })).toBe(2);
  await rollbackToVersion('Project', id, 1, actor);
  expect((await Project.findById(id))?.name).toBe('İlk ad');
  expect((await Project.findById(id))?.description).toBeNull();
  expect((await Equipment.findById(equipment._id))?.currentProject?.toString()).toBe(String(id));
  const latest = await VersionHistory.findOne({ resourceId: id }).sort({ version: -1 });
  expect(latest?.version).toBe(3);
  expect(latest?.changes).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'name', oldValue: 'İkinci ad', newValue: 'İlk ad' })]));
});

async function receiveSerial(id: string) {
  const { returnInventory } = await import('../../services/inventoryTransfer.service');
  await mongoose.connection.transaction(session => returnInventory(id, 1, String(actor), session));
}

test('failed rollback cannot steal stock or create a history entry', async () => {
  const { client, equipment } = await fixture();
  const first = await projectService.createProject({ name: 'İlk', client: String(client._id), startDate: new Date(), equipment: [String(equipment._id)], createdBy: String(actor) });
  const id = new mongoose.Types.ObjectId(String(first._id));
  await projectService.updateProject(String(id), { status: 'COMPLETED', userId: String(actor) });
  await receiveSerial(String(equipment._id));
  const second = await projectService.createProject({ name: 'İkinci', client: String(client._id), startDate: new Date(), equipment: [String(equipment._id)], createdBy: String(actor) });
  await expect(rollbackToVersion('Project', id, 1, actor)).rejects.toThrow();
  expect((await Project.findById(id))?.status).toBe('COMPLETED');
  expect((await Equipment.findById(equipment._id))?.currentProject?.toString()).toBe(String(second._id));
  expect(await VersionHistory.countDocuments({ resourceId: id })).toBe(2);
  expect((await VersionHistory.findOne({ resourceId: id, version: 1 }))?.isRolledBack).toBe(false);
});

test('invalid project date ranges and missing references leave the existing project intact', async () => {
  const { client } = await fixture();
  await expect(projectService.createProject({ name: 'Invalid', client: String(client._id), startDate: new Date('2026-02-02'), endDate: new Date('2026-01-01'), createdBy: String(actor) })).rejects.toThrow('tarih');
  const project = await projectService.createProject({ name: 'Valid', client: String(client._id), startDate: new Date(), createdBy: String(actor) });
  await expect(projectService.updateProject(String(project._id), { client: String(new mongoose.Types.ObjectId()), userId: String(actor) })).rejects.toThrow('Müşteri');
  expect((await Project.findById(project._id))?.client.toString()).toBe(String(client._id));
});

test('session listing identifies current session and revocation preserves only the authenticated session', async () => {
  const sessions = await Session.create(['a', 'b', 'c'].map(token => ({ userId: actor, token, expiresAt: new Date(Date.now() + 60000) })));
  const otherUser = await Session.create({ userId: new mongoose.Types.ObjectId(), token: 'd', expiresAt: new Date(Date.now() + 60000) });
  const req = { user: { _id: actor }, authenticatedSessionId: String(sessions[0]._id), headers: { 'x-session-id': String(sessions[1]._id) } } as unknown as Request;
  const res = response();
  await getActiveSessions(req, res as unknown as Response);
  expect(res.json.mock.calls[0][0].currentSessionId).toBe(String(sessions[0]._id));
  await terminateAllOtherSessions(req, res as unknown as Response);
  expect((await Session.findById(sessions[0]._id))?.isActive).toBe(true);
  expect((await Session.findById(sessions[1]._id))?.isActive).toBe(false);
  expect((await Session.findById(otherUser._id))?.isActive).toBe(true);
  req.params = { sessionId: String(sessions[0]._id) };
  await terminateSession(req, res as unknown as Response);
  expect(res.status).toHaveBeenLastCalledWith(409);
});

test('an expired DB session is rejected even when JWT is still valid', async () => {
  const user = await User.create({ name: 'Test', email: 'expired@example.com', password: 'Test123!', role: 'ADMIN', isActive: true });
  const token = jwt.sign({ id: String(user._id) }, JWT_SECRET, { expiresIn: '1h' });
  await Session.create({ userId: user._id, token: createTokenHash(token), expiresAt: new Date(Date.now() - 1000) });
  const res = response(); const next = jest.fn();
  await authenticate({ headers: { authorization: `Bearer ${token}` } } as Request, res as unknown as Response, next);
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
});

test('equipment and project scans update their own history and count only on success', async () => {
  const { client, equipment } = await fixture();
  const userId = String(actor);
  const project = await projectService.createProject({ name: 'QR', client: String(client._id), startDate: new Date(), createdBy: userId });
  for (const [type, relatedType, relatedId] of [
    ['EQUIPMENT', 'Equipment', String(equipment._id)],
    ['PROJECT', 'Project', String(project._id)],
  ] as const) {
    const { qrCode } = await qrService.createQRCode({ type, relatedType, relatedId, userId });
    const id = String(qrCode._id);
    const scan = { qrContent: qrCode.code, userId };
    const result = await qrService.scanQRCode(scan);
    expect(String(result.relatedItem._id)).toBe(relatedId);
    expect(String(type === 'PROJECT' ? result.scanHistory.relatedItem : result.scanHistory.equipment)).toBe(relatedId);
    await expect(qrService.scanQRCode({ ...scan, action: 'INVALID' })).rejects.toThrow();
    await qrService.updateQRCode(id, { isActive: false });
    await expect(qrService.scanQRCode(scan)).rejects.toThrow('aktif değil');
    const detail = await qrService.getQRCodeById(id);
    expect(detail.qrCode.scanCount).toBe(1);
    expect(detail.scanHistory).toHaveLength(1);
  }
});

test('profile projects include only assignments for the requested team member', async () => {
  const { client } = await fixture();
  const fields = { client: client._id, startDate: new Date(), createdBy: actor };
  await Project.create({ ...fields, name: 'Atanmış', team: [actor] }, { ...fields, name: 'Diğer', team: [] });
  const result = await projectService.listProjects(1, 12, '-startDate', undefined, undefined, undefined, 'all', String(actor));
  expect(result.total).toBe(1);
  expect(result.projects[0].name).toBe('Atanmış');
});

test('GraphQL create, close and delete use the project inventory lifecycle', async () => {
  const { resolvers } = await import('../../config/graphql');
  const { client, equipment } = await fixture();
  const context = { user: { id: String(actor), email: 'test@example.com', role: 'ADMIN' } };
  const input = { name: 'GraphQL', clientId: String(client._id), startDate: '2027-01-01', status: 'ACTIVE' };
  const create = () => resolvers.Mutation.createProject(null, { input: { ...input, equipmentIds: [String(equipment._id)] } }, context);
  const first = await create();
  expect((await Equipment.findById(equipment._id))?.status).toBe('IN_USE');
  await resolvers.Mutation.updateProject(null, { id: String(first?._id), input: { ...input, status: 'COMPLETED' } }, context);
  expect((await Equipment.findById(equipment._id))?.status).toBe('RETURN_PENDING');
  await expect(create()).rejects.toThrow();
  await receiveSerial(String(equipment._id));
  const second = await create();
  await expect(resolvers.Mutation.deleteProject(null, { id: String(second?._id) }, context)).rejects.toThrow();
  await receiveSerial(String(equipment._id));
  await resolvers.Mutation.deleteProject(null, { id: String(second?._id) }, context);
  expect((await Equipment.findById(equipment._id))?.status).toBe('AVAILABLE');
});
