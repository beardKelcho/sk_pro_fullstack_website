import mongoose, { ClientSession } from 'mongoose';
import Equipment from '../models/Equipment';
import Project from '../models/Project';
import InventoryLog from '../models/InventoryLog';
import { AppError } from '../types/common';
import maintenanceService from './maintenance.service';

const validateQuantity = (quantity: number) => {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new AppError('Miktar pozitif bir tam sayı olmalıdır', 400);
  }
};

// Unique labels belong to the physical/source record, never to a stock split.
const splitData = (item: InstanceType<typeof Equipment>) => {
  const data = item.toObject();
  const { _id, id, __v, createdAt, updatedAt, qrCode, serialNumber, ...copy } = data;
  void [_id, id, __v, createdAt, updatedAt, qrCode, serialNumber];
  return copy;
};

export async function assignInventory(
  equipmentId: string, projectId: string, quantity: number, userId: string | undefined,
  session: ClientSession, notes?: string,
) {
  if (!userId) throw new AppError('Stok işlemi için kullanıcı gerekli', 401);
  validateQuantity(quantity);
  if (!mongoose.isValidObjectId(equipmentId) || !mongoose.isValidObjectId(projectId)) {
    throw new AppError('Geçersiz ekipman veya proje ID', 400);
  }
  const item = await Equipment.findById(equipmentId).session(session);
  const project = await Project.findById(projectId).session(session);
  if (!item) throw new AppError('Ekipman bulunamadı', 404);
  if (!project) throw new AppError('Proje bulunamadı', 404);
  if (['COMPLETED', 'CANCELLED'].includes(project.status)) throw new AppError('Kapanmış projeye ekipman atanamaz', 400);
  if (item.status !== 'AVAILABLE' || item.currentProject) throw new AppError('Ekipman depoda müsait değil', 400);
  if (quantity > item.quantity) throw new AppError(`Yetersiz stok. Mevcut: ${item.quantity}`, 400);

  let assigned = item;
  if (item.trackingType === 'SERIALIZED') {
    if (quantity !== 1) throw new AppError('Seri takipli ekipman miktarı 1 olmalıdır', 400);
    item.status = 'IN_USE';
    item.currentProject = project._id as mongoose.Types.ObjectId;
    await item.save({ session });
  } else {
    item.quantity -= quantity;
    await item.save({ session });
    const existing = await Equipment.findOne({ sourceEquipment: item._id, currentProject: project._id, status: 'IN_USE' }).session(session);
    if (existing) {
      existing.quantity += quantity;
      await existing.save({ session });
      assigned = existing;
    } else {
      [assigned] = await Equipment.create([{
        ...splitData(item), sourceEquipment: item._id, quantity,
        status: 'IN_USE', currentProject: project._id,
      }], { session });
    }
  }
  await Project.updateOne({ _id: project._id }, { $addToSet: { equipment: assigned._id } }, { session });
  await InventoryLog.create([{
    equipment: item._id, user: userId, action: 'CHECK_OUT', quantityChanged: quantity,
    fromLocation: item.location, project: project._id, notes: notes || `Projeye çıkış: ${project.name}`,
  }], { session });
  return assigned;
}

export async function returnInventory(
  equipmentId: string, quantity: number,
  actor: string | mongoose.Types.ObjectId | undefined | { automatedBy: 'SCHEDULER' | 'CALENDAR' }, session: ClientSession,
  condition: 'AVAILABLE' | 'MISSING' | 'DAMAGED' = 'AVAILABLE',
) {
  if (!actor) throw new AppError('Stok işlemi için kullanıcı gerekli', 401);
  if (!['AVAILABLE', 'MISSING', 'DAMAGED'].includes(condition)) throw new AppError('Geçersiz iade durumu', 400);
  validateQuantity(quantity);
  if (!mongoose.isValidObjectId(equipmentId)) throw new AppError('Geçersiz ekipman ID', 400);
  const item = await Equipment.findById(equipmentId).session(session);
  if (!item) throw new AppError('Ekipman bulunamadı', 404);
  if (!item.currentProject || item.status !== 'IN_USE') throw new AppError('Ekipman bir projede kullanımda değil', 400);
  if (quantity > item.quantity) throw new AppError('İade miktarı mevcut miktardan fazla', 400);
  const projectId = item.currentProject;
  if (condition !== 'AVAILABLE') {
    if (typeof actor !== 'string') throw new AppError('Kayıp veya hasar bildirimi için kullanıcı gerekli', 400);
    // Keep the original ID and label for a complete unit. A partial exception
    // needs its own record so closing the project returns only the balance.
    const complete = quantity === item.quantity;
    const affected = complete ? item : new Equipment({ ...splitData(item), quantity });
    const source = item.sourceEquipment;
    affected.status = condition === 'MISSING' ? 'MISSING' : 'AVAILABLE';
    affected.currentProject = undefined;
    affected.sourceEquipment = undefined;
    await affected.save({ session });
    if (complete) {
      await Project.updateOne({ _id: projectId }, { $pull: { equipment: item._id } }, { session });
    } else {
      item.quantity -= quantity;
      await item.save({ session });
    }
    await InventoryLog.create([{
      equipment: affected._id, user: actor, action: condition, quantityChanged: quantity,
      project: projectId, notes: [condition === 'MISSING' ? 'Projede kayıp' : 'Hasarlı iade', source && `Kaynak stok ${source}`].filter(Boolean).join(' · '),
    }], { session });
    if (condition === 'DAMAGED') {
      await maintenanceService.createMaintenance({
        equipment: String(affected._id), type: 'REPAIR', status: 'IN_PROGRESS',
        scheduledDate: new Date(), assignedTo: actor, userId: actor, description: 'Projeden hasarlı iade',
      }, session);
    }
    return;
  }
  let returnedId = item._id;
  let returnLocation = item.location;
  const preserveLegacyLabel = !item.sourceEquipment && Boolean(item.qrCode || item.serialNumber) && quantity === item.quantity;
  if (item.trackingType === 'SERIALIZED' || preserveLegacyLabel) {
    if (item.trackingType === 'SERIALIZED' && quantity !== 1) throw new AppError('Seri takipli ekipman miktarı 1 olmalıdır', 400);
    item.status = 'AVAILABLE';
    item.currentProject = undefined;
    await item.save({ session });
  } else {
    // Older records have no lineage: only merge equivalent stock in the same warehouse.
    const match = item.sourceEquipment ? { _id: item.sourceEquipment } : {
      name: item.name, model: item.model, brand: item.brand, category: item.category,
      location: item.location, trackingType: 'BULK' as const,
    };
    let warehouse = await Equipment.findOne({ ...match, status: 'AVAILABLE', currentProject: null }).session(session);
    if (warehouse) {
      warehouse.quantity += quantity;
      await warehouse.save({ session });
    } else {
      [warehouse] = await Equipment.create([{
        ...splitData(item), sourceEquipment: undefined, quantity, status: 'AVAILABLE', currentProject: null,
      }], { session });
    }
    returnedId = warehouse._id;
    returnLocation = warehouse.location;
    item.quantity -= quantity;
    if (item.quantity === 0) await Equipment.deleteOne({ _id: item._id }, { session });
    else await item.save({ session });
  }
  if (item.trackingType === 'SERIALIZED' || preserveLegacyLabel || item.quantity === 0) {
    await Project.updateOne({ _id: projectId }, { $pull: { equipment: item._id } }, { session });
  }
  await InventoryLog.create([{
    ...(typeof actor === 'object' && 'automatedBy' in actor ? actor : { user: actor }),
    equipment: returnedId, action: 'CHECK_IN', quantityChanged: quantity,
    project: projectId, toLocation: returnLocation, notes: 'Projeden iade',
  }], { session });
}
