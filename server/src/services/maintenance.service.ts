import { ClientSession } from 'mongoose';
import { Maintenance, Equipment, InventoryLog } from '../models';
import { IMaintenance } from '../models/Maintenance';
import { AppError } from '../types/common';

interface CreateMaintenanceData {
    equipment: string;
    type: string;
    priority?: string;
    description: string;
    scheduledDate: Date;
    status?: string;
    assignedTo: string;
    cost?: number;
    notes?: string;
    parts?: string[];
    plannedEndDate?: Date | null;
    nextMaintenanceDate?: Date | null;
    userId: string; // For logging
}

interface UpdateMaintenanceData {
    equipment?: string;
    type?: string;
    priority?: string;
    description?: string;
    scheduledDate?: Date;
    completedDate?: Date;
    status?: string;
    assignedTo?: string;
    cost?: number;
    notes?: string;
    parts?: string[];
    plannedEndDate?: Date | null;
    nextMaintenanceDate?: Date | null;
    userId: string; // For logging
}

function validateDetails(data: CreateMaintenanceData | UpdateMaintenanceData, current?: IMaintenance) {
    if (data.parts !== undefined && (!Array.isArray(data.parts) ||
        data.parts.some(part => typeof part !== 'string' || !part.trim()))) {
        throw new AppError('Geçersiz bakım parçası', 400);
    }
    const start = data.scheduledDate === undefined ? current?.scheduledDate : data.scheduledDate;
    const end = data.plannedEndDate === undefined ? current?.plannedEndDate : data.plannedEndDate;
    const next = data.nextMaintenanceDate === undefined ? current?.nextMaintenanceDate : data.nextMaintenanceDate;
    if (!start || [start, end, next].some(value => value != null && !Number.isFinite(new Date(value).getTime())) ||
        (end && new Date(end) < new Date(start)) || (next && new Date(next) < new Date(end || start))) {
        throw new AppError('Bakım tarihlerini kontrol edin', 400);
    }
}

class MaintenanceService {
    /**
     * Create Maintenance Record
     */
    async createMaintenance(data: CreateMaintenanceData, session?: ClientSession): Promise<IMaintenance> {
        validateDetails(data);

        const item = await Equipment.findById(data.equipment).session(session || null);
        if (!item) throw new AppError('Ekipman bulunamadı', 404);
        if (item.sourceEquipment) throw new AppError('Bakım için ana stok kaydını seçin', 400);
        if (data.status === 'IN_PROGRESS' && await Equipment.exists({ sourceEquipment: item._id }).session(session || null)) {
            throw new AppError('Bakımdan önce projedeki adetleri iade edin', 400);
        }
        if (data.status === 'IN_PROGRESS' && (item.status !== 'AVAILABLE' || item.currentProject)) throw new AppError('Bakıma başlamak için ekipman depoda müsait olmalıdır', 400);
        // 1. Create Maintenance
        const [maintenance] = await Maintenance.create([{
            equipment: data.equipment,
            type: data.type as IMaintenance['type'],
            priority: (data.priority || 'MEDIUM') as IMaintenance['priority'],
            description: data.description,
            scheduledDate: data.scheduledDate,
            completedDate: data.status === 'COMPLETED' ? new Date() : undefined,
            status: (data.status || 'SCHEDULED') as IMaintenance['status'],
            assignedTo: data.assignedTo,
            cost: data.cost,
            notes: data.notes,
            parts: data.parts,
            plannedEndDate: data.plannedEndDate,
            nextMaintenanceDate: data.nextMaintenanceDate
        }], { session });

        // 2. If IN_PROGRESS, update equipment and log
        if (data.status === 'IN_PROGRESS') {
            await Equipment.findByIdAndUpdate(
                data.equipment,
                { status: 'MAINTENANCE' },
                { session }
            );

            await InventoryLog.create([{
                equipment: data.equipment,
                user: data.userId,
                action: 'MAINTENANCE_START',
                quantityChanged: 0,
                notes: `Maintenance Started: ${data.type}`,
                date: new Date()
            }], { session });
        }

        return maintenance;
    }

    /**
     * Update Maintenance Record
     */
    async updateMaintenance(id: string, data: UpdateMaintenanceData, session?: ClientSession): Promise<IMaintenance | null> {
        const oldMaintenance = await Maintenance.findById(id).session(session || null);
        if (!oldMaintenance) {
            throw new AppError('Bakım bulunamadı', 404);
        }

        validateDetails(data, oldMaintenance);
        if (data.equipment && data.equipment !== String(oldMaintenance.equipment)) throw new AppError('Bakımın ekipmanı değiştirilemez; yeni bakım kaydı oluşturun', 400);
        if (data.status === 'IN_PROGRESS' && oldMaintenance.status !== 'IN_PROGRESS') {
            const item = await Equipment.findById(oldMaintenance.equipment).session(session || null);
            if (!item || item.status !== 'AVAILABLE' || item.currentProject || await Equipment.exists({ sourceEquipment: item._id }).session(session || null)) throw new AppError('Bakıma başlamak için ekipman depoda müsait olmalıdır', 400);
        }
        const updateData: Record<string, unknown> = { ...data };
        delete updateData.userId; // Don't save userId to maintenance doc

        // Complete date logic
        if (data.status === 'COMPLETED' && !data.completedDate) {
            updateData.completedDate = oldMaintenance.status === 'COMPLETED' && oldMaintenance.completedDate
                ? oldMaintenance.completedDate : new Date();
        } else if (data.status && data.status !== 'COMPLETED') {
            updateData.completedDate = null;
        }

        const maintenance = await Maintenance.findByIdAndUpdate(
            id,
            updateData,
            { returnDocument: 'after', runValidators: true, session }
        );

        if (!maintenance) return null;

        // Status Change Logic
        if (data.status && data.status !== oldMaintenance.status) {
            // Completed
            if (['COMPLETED', 'CANCELLED', 'SCHEDULED'].includes(data.status) && oldMaintenance.status === 'IN_PROGRESS') {
                await Equipment.findByIdAndUpdate(
                    oldMaintenance.equipment,
                    { status: 'AVAILABLE' },
                    { session }
                );

                await InventoryLog.create([{
                    equipment: oldMaintenance.equipment,
                    user: data.userId,
                    action: 'MAINTENANCE_END',
                    quantityChanged: 0,
                    notes: `Maintenance Completed`,
                    date: new Date()
                }], { session });
            }
            // Started (if not already started)
            else if (data.status === 'IN_PROGRESS') {
                await Equipment.findByIdAndUpdate(
                    oldMaintenance.equipment,
                    { status: 'MAINTENANCE' },
                    { session }
                );

                await InventoryLog.create([{
                    equipment: oldMaintenance.equipment,
                    user: data.userId,
                    action: 'MAINTENANCE_START',
                    quantityChanged: 0,
                    notes: `Maintenance Started`,
                    date: new Date()
                }], { session });
            }
        }

        return maintenance;
    }
}

export default new MaintenanceService();
