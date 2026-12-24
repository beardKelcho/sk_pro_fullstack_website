import mongoose, { QueryFilter } from 'mongoose';
import { Project, Equipment, Client, User, Task } from '../models'; // Task added
import { IProject } from '../models/Project';
import { AppError, IProjectPopulated } from '../types/common';
import * as NotificationService from '../utils/notificationService'; // Added
import logger from '../utils/logger';
import { getRedisClient } from '../config/redis';
import { assignInventory, requestReturn } from './inventoryTransfer.service';
import { createVersionHistory } from '../utils/versionHistory';
import calendarSyncService from './calendarSync.service';
import { emitWebhookEvent } from './webhook.service';

// ... (interfaces unchanged) ...
export interface PaginatedProjects {
    projects: IProjectPopulated[];
    total: number;
    page: number;
    totalPages: number;
}

export interface CreateProjectData {
    name: string;
    description?: string;
    notes?: string;
    client: string; // ObjectId string
    location?: string;
    startDate: Date;
    endDate?: Date;
    status?: string;
    budget?: number; // Added
    manager?: string; // Added, ObjectId string
    contactPerson?: string; // Added
    contactEmail?: string; // Added
    contactPhone?: string; // Added
    team?: string[]; // Array of ObjectId strings
    equipment?: string[]; // Array of ObjectId strings
    equipmentQuantities?: Record<string, number>;
    createdBy?: string; // Added for logging
    isFromSync?: boolean; // Added to prevent infinite loop from webhook
}

export interface UpdateProjectData {
    appendNote?: string;
    name?: string;
    description?: string;
    notes?: string;
    client?: string;
    location?: string;
    startDate?: Date;
    endDate?: Date;
    status?: string;
    budget?: number;
    manager?: string;
    contactPerson?: string; // Added
    contactEmail?: string; // Added
    contactPhone?: string; // Added
    team?: string[];
    equipment?: string[];
    equipmentQuantities?: Record<string, number>;
    expectedEquipment?: Record<string, number>;
    userId?: string;
    isFromSync?: boolean; // Added to prevent infinite loop from webhook
}

// Older clients omitted quantities and assigned the whole row. When the
// new form supplies a map, every new row must have an explicit quantity.
function validateSelection(ids: string[] | undefined, quantities?: Record<string, number>) {
    if (ids !== undefined && (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id)))) {
        throw new AppError('Geçersiz ekipman ID', 400);
    }
    if (quantities === undefined) return;
    if (!ids || !quantities || typeof quantities !== 'object' || Array.isArray(quantities) ||
        Object.keys(quantities).length !== ids.length || new Set(ids).size !== ids.length ||
        ids.some(id => !Number.isSafeInteger(quantities[id]) || quantities[id] < 1)) {
        throw new AppError('Seçilen her ekipman için geçerli bir adet girin.', 400);
    }
}

class ProjectService {
    // Redis Invalidation Helper
    private async invalidateCache(pattern: string): Promise<void> {
        const redisClient = getRedisClient();
        if (!redisClient) return;
        try {
            const keys = await redisClient.keys(pattern);
            if (keys.length > 0) {
                await redisClient.del(keys);
                logger.info(`Redis cache temizlendi: ${pattern}`, { count: keys.length });
            }
        } catch (err) {
            logger.warn('Redis invalidation hatası', { error: String(err) });
        }
    }

    // ... (checkEquipmentAvailability and listProjects unchanged) ...
    /**
     * Check equipment availability for a date range
     */
    async checkEquipmentAvailability(
        equipmentIds: string[],
        startDate: Date,
        endDate: Date | undefined,
        excludeProjectId?: string
    ): Promise<{
        available: boolean;
        conflictingProject?: IProjectPopulated;
        conflictingEquipmentId?: string;
    }> {
        if (!equipmentIds.length || !endDate) return { available: true };

        const query: QueryFilter<IProject> = {
            _id: { $ne: excludeProjectId },
            status: { $nin: ['CANCELLED', 'COMPLETED', 'ON_HOLD'] },
            equipment: { $in: equipmentIds },
            $or: [
                // Project starts within range
                { startDate: { $gte: startDate, $lte: endDate } },
                // Project ends within range
                { endDate: { $gte: startDate, $lte: endDate } },
                // Project encompasses range
                { startDate: { $lte: startDate }, endDate: { $gte: endDate } }
            ]
        };

        const conflictingProject = await Project.findOne(query).populate('equipment');

        if (conflictingProject) {
            // Find which equipment is conflicting
            const conflictId = equipmentIds.find(id =>
                (conflictingProject.equipment as unknown as mongoose.Types.ObjectId[]).some(e => e.toString() === id)
            );
            return {
                available: false,
                conflictingProject: conflictingProject as unknown as IProjectPopulated,
                conflictingEquipmentId: conflictId
            };
        }

        return { available: true };
    }

    /**
     * List projects
     */
    async listProjects(
        page: number = 1,
        limit: number = 20,
        sort: string = '-startDate',
        search?: string,
        status?: string,
        client?: string,
        dateScope?: 'upcoming' | 'past' | 'all',
        teamMember?: string
    ): Promise<PaginatedProjects> {
        const cacheKey = `projects:list:${page}:${limit}:${sort}:${search || 'none'}:${status || 'all'}:${client || 'all'}:${dateScope || 'all'}:${teamMember || 'all'}`;
        const redisClient = getRedisClient();

        if (redisClient) {
            try {
                const cached = await redisClient.get(cacheKey);
                if (cached) return JSON.parse(cached);
            } catch (err) {
                logger.warn('Redis okuma hatası', { error: String(err) });
            }
        }

        const filters: QueryFilter<IProject> = {};

        if (status && status !== 'all') filters.status = status as IProject['status'];
        if (client) filters.client = client;
        if (teamMember) filters.team = new mongoose.Types.ObjectId(teamMember);

        if (dateScope && dateScope !== 'all') {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            filters.startDate = dateScope === 'upcoming'
                ? { $gte: today }
                : { $lt: today };
        }

        if (search) {
            filters.$text = { $search: search };
        }

        const skip = (page - 1) * limit;
        const sortOptions: Record<string, 1 | -1 | { $meta: 'textScore' }> = {};

        if (search && sort === 'relevance') {
            sortOptions.score = { $meta: 'textScore' };
        } else {
            const sortField = sort.startsWith('-') ? sort.substring(1) : sort;
            const sortOrder = sort.startsWith('-') ? -1 : 1;
            sortOptions[sortField] = sortOrder;
        }

        const [projects, total] = await Promise.all([
            Project.find(filters)
                .select('-__v')
                .populate('client', 'name company contactPerson email phone')
                // .populate('team') and .populate('equipment') removed to optimize list view payload
                .sort(sortOptions)
                .skip(skip)
                .limit(limit)
                .lean(),
            Project.countDocuments(filters)
        ]);

        const result = {
            projects: projects as unknown as IProjectPopulated[],
            total,
            page,
            totalPages: Math.ceil(total / limit)
        };

        if (redisClient) {
            try {
                await redisClient.setEx(cacheKey, 1800, JSON.stringify(result)); // 30 min cache
            } catch (err) {
                logger.warn('Redis yazma hatası', { error: String(err) });
            }
        }

        return result;
    }

    /**
     * Get Project by ID
     */
    async getProjectById(id: string, session?: mongoose.ClientSession): Promise<IProjectPopulated> {
        if (!mongoose.Types.ObjectId.isValid(id)) {
            throw new AppError('Geçersiz proje ID', 400);
        }

        const project = await Project.findById(id).session(session || null)
            .select('-__v')
            .populate('client', 'name company contactPerson email phone')
            .populate('team', 'name email role phone')
            .populate('equipment', 'name brand model type serialNumber status quantity')
            .lean();

        if (!project) {
            throw new AppError('Proje bulunamadı', 404);
        }

        return project as unknown as IProjectPopulated;
    }

    /**
     * Create Project
     */
    async createProject(data: CreateProjectData, session?: mongoose.ClientSession, afterCommit: Array<() => Promise<unknown>> = []): Promise<IProjectPopulated> {
        if (!session) {
            const ownSession = await mongoose.startSession();
            try {
                let result!: IProjectPopulated;
                const effects: Array<() => Promise<unknown>> = [];
                await ownSession.withTransaction(async () => {
                    effects.length = 0;
                    result = await this.createProject(data, ownSession, effects);
                });
                for (const effect of effects) {
                    try { await effect(); } catch (error) { logger.error('Proje kaydedildi; bildirim veya senkronizasyon başarısız', { error: String(error) }); }
                }
                return result;
            } finally { await ownSession.endSession(); }
        }
        if (!data.name || !data.client || !data.startDate) {
            throw new AppError('Proje adı, müşteri ve başlangıç tarihi gereklidir', 400);
        }

        const start = new Date(data.startDate);
        const end = data.endDate ? new Date(data.endDate) : undefined;
        if (Number.isNaN(start.getTime()) || (end && (Number.isNaN(end.getTime()) || end < start))) throw new AppError('Geçersiz proje tarih aralığı', 400);
        if (data.manager && !await User.exists({ _id: data.manager }).session(session)) throw new AppError('Proje yöneticisi bulunamadı', 400);
        // Validate Client
        if (!mongoose.Types.ObjectId.isValid(data.client)) {
            throw new AppError('Geçersiz müşteri ID', 400);
        }
        const clientExists = await Client.findById(data.client);
        if (!clientExists) {
            throw new AppError('Müşteri bulunamadı', 404);
        }

        // Validate Team
        if (data.team && data.team.length > 0) {
            const validTeam = await User.countDocuments({ _id: { $in: data.team } });
            if (validTeam !== data.team.length) {
                throw new AppError('Bazı ekip üyeleri bulunamadı', 400);
            }
        }

        validateSelection(data.equipment, data.equipmentQuantities);
        // Check Equipment Availability
        if (data.equipment && data.equipment.length > 0 && data.endDate) {
            const availability = await this.checkEquipmentAvailability(
                data.equipment,
                new Date(data.startDate),
                new Date(data.endDate)
            );

            if (!availability.available) {
                throw new AppError(
                    `Seçilen ekipmanlardan bazıları bu tarihler arasında başka bir projede kullanımda: ${availability.conflictingProject?.name}`,
                    409
                );
            }
        }

        const [project] = await Project.create([{
            name: data.name,
            client: data.client,
            description: data.description,
            notes: data.notes,
            startDate: data.startDate,
            endDate: data.endDate,
            location: data.location,
            status: (data.status || 'PENDING_APPROVAL') as IProject['status'],
            budget: data.budget,
            manager: data.manager,
            contactPerson: data.contactPerson,
            contactEmail: data.contactEmail,
            contactPhone: data.contactPhone,
            googleCalendarEventId: (data as unknown as Record<string, unknown>).googleCalendarEventId as string, // Allow passing event ID from sync
            team: data.team || [],
            equipment: []
        }], { session });

        for (const user of await User.find({ _id: { $in: data.team || [] } }).session(session)) {
            const [task] = await Task.create([{ title: `Yeni Proje Ataması: ${project.name}`, description: 'Proje detaylarını ve takvimi kontrol ediniz.', project: project._id, assignedTo: user._id, status: 'TODO', priority: 'MEDIUM' }], { session });
            afterCommit.push(async () => {
                await NotificationService.notifyUser(user._id, 'TASK_ASSIGNED', 'Yeni Proje Görevi', `${project.name} projesine atandınız.`, { projectId: project._id, taskId: task._id }, true);
            });
        }

        for (const id of [...new Set(data.equipment || [])]) {
            const item = await Equipment.findById(id).session(session);
            if (!item) throw new AppError('Ekipman bulunamadı', 404);
            await assignInventory(id, String(project._id), data.equipmentQuantities?.[id] ?? item.quantity, data.createdBy, session);
        }

        afterCommit.push(async () => {
            await this.invalidateCache('projects:*');
            await calendarSyncService.syncProjectEvent({ ...project.toObject(), _isFromSync: data.isFromSync } as Record<string, unknown>);
        });

        if (data.createdBy) await createVersionHistory('Project', project._id as mongoose.Types.ObjectId, null,
            (await Project.findById(project._id).session(session).orFail()).toObject(), new mongoose.Types.ObjectId(data.createdBy), 'Proje oluşturuldu', session);
        return this.getProjectById(String(project._id), session);
    }

    /**
     * Update Project
     */
    async updateProject(id: string, data: UpdateProjectData, session?: mongoose.ClientSession, afterCommit: Array<() => Promise<unknown>> = []): Promise<IProjectPopulated> {
        if (!session) {
            const ownSession = await mongoose.startSession();
            try {
                let result!: IProjectPopulated;
                const effects: Array<() => Promise<unknown>> = [];
                await ownSession.withTransaction(async () => {
                    effects.length = 0;
                    result = await this.updateProject(id, data, ownSession, effects);
                });
                for (const effect of effects) {
                    try { await effect(); } catch (error) { logger.error('Proje kaydedildi; bildirim veya senkronizasyon başarısız', { error: String(error) }); }
                }
                return result;
            } finally { await ownSession.endSession(); }
        }
        if (!mongoose.Types.ObjectId.isValid(id)) {
            throw new AppError('Geçersiz proje ID', 400);
        }

        const project = await Project.findById(id).session(session || null);
        if (!project) {
            throw new AppError('Proje bulunamadı', 404);
        }

        // Validate Client ID if provided
        if (data.client && !mongoose.Types.ObjectId.isValid(data.client)) {
            throw new AppError('Geçersiz müşteri ID', 400);
        }

        if (data.client && !await Client.exists({ _id: data.client }).session(session)) throw new AppError('Müşteri bulunamadı', 404);
        const effectiveStart = data.startDate ? new Date(data.startDate) : project.startDate;
        const effectiveEnd = data.endDate !== undefined ? (data.endDate ? new Date(data.endDate) : undefined) : project.endDate;
        if (Number.isNaN(effectiveStart?.getTime()) || (effectiveEnd && (Number.isNaN(effectiveEnd.getTime()) || effectiveEnd < effectiveStart))) throw new AppError('Geçersiz proje tarih aralığı', 400);

        // Validate Team IDs
        if (data.team && data.team.some(t => !mongoose.Types.ObjectId.isValid(t))) {
            throw new AppError('Geçersiz ekip üyesi ID', 400);
        }

        if (data.team && await User.countDocuments({ _id: { $in: data.team } }).session(session) !== data.team.length) throw new AppError('Bazı ekip üyeleri bulunamadı', 400);
        if (data.manager && !await User.exists({ _id: data.manager }).session(session)) throw new AppError('Proje yöneticisi bulunamadı', 400);

        validateSelection(data.equipment);
        const assigned = await Equipment.find({ currentProject: project._id }).session(session);
        const existing = new Set(assigned.map(item => String(item._id)));
        if (data.expectedEquipment !== undefined) {
            const expected = data.expectedEquipment;
            if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
                Object.keys(expected).length !== assigned.length ||
                assigned.some(item => expected[String(item._id)] !== item.quantity)) {
                throw new AppError('Projeye bağlı stok değişti. Sayfayı yenileyip tekrar deneyin.', 409);
            }
        }
        const additions = data.equipment?.filter(key => !existing.has(key));
        validateSelection(additions, data.equipmentQuantities);

        // Determine effective dates for availability check
        const startDate = data.startDate ? new Date(data.startDate) : project.startDate;
        const endDate = data.endDate ? new Date(data.endDate) : project.endDate;
        const equipmentIds = data.equipment || (project.equipment as unknown as mongoose.Types.ObjectId[]).map(id => id.toString());

        // Use strict check if dates or equipment changed
        const isDateChanged = (data.startDate && new Date(data.startDate).getTime() !== new Date(project.startDate).getTime()) ||
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            (data.endDate && new Date(data.endDate).getTime() !== new Date(project.endDate!).getTime());
        const isEquipmentChanged = !!data.equipment;

        // Only check availability if relevant fields changed and we have an end date
        if ((isDateChanged || isEquipmentChanged) && endDate && equipmentIds.length > 0) {
            const availability = await this.checkEquipmentAvailability(
                equipmentIds,
                startDate,
                endDate,
                id
            );

            if (!availability.available) {
                throw new AppError(
                    `Seçilen ekipmanlardan bazıları bu tarihler arasında başka bir projede kullanımda: ${availability.conflictingProject?.name}`,
                    409
                );
            }
        }

        // Check for new team members
        const oldTeamIds = (project.team as Array<{ toString(): string }>).map(t => t.toString());
        const newTeamIds = data.team || [];
        const addedTeamMembers = newTeamIds.filter(id => !oldTeamIds.includes(id));

        // Apply updates
        // Get old project for comparison (re-fetch logic is fine, but we already have `project` above which is the 'old' state before save)
        const oldProject = await Project.findById(id).session(session || null);
        if (!oldProject) throw new AppError('Project not found', 404);

        if (data.name) project.name = data.name;
        if (data.description !== undefined) project.description = data.description;
        if (data.appendNote !== undefined) {
            if (typeof data.appendNote !== 'string' || !data.appendNote.trim() || data.notes !== undefined) {
                throw new AppError('Geçerli bir proje notu girin', 400);
            }
            // Use the latest project inside the transaction, including on a write-conflict retry.
            project.notes = [project.notes, data.appendNote.trim()].filter(Boolean).join('\n\n');
        } else if (data.notes !== undefined) project.notes = data.notes;
        if (data.startDate) project.startDate = new Date(data.startDate);
        if (data.endDate !== undefined) project.endDate = data.endDate ? new Date(data.endDate) : undefined;
        if (data.location !== undefined) project.location = data.location;
        if (data.status) project.status = data.status as IProject['status'];
        if (data.client) project.client = new mongoose.Types.ObjectId(data.client);
        if (data.team) project.team = data.team.map(id => new mongoose.Types.ObjectId(id));
        if (data.budget !== undefined) project.budget = data.budget;
        if (data.manager !== undefined) project.manager = data.manager ? new mongoose.Types.ObjectId(data.manager) : undefined;
        if (data.contactPerson !== undefined) project.contactPerson = data.contactPerson;
        if (data.contactEmail !== undefined) project.contactEmail = data.contactEmail;
        if (data.contactPhone !== undefined) project.contactPhone = data.contactPhone;
        const googleEventId = (data as unknown as Record<string, unknown>).googleCalendarEventId as string | undefined;
        if (googleEventId) project.googleCalendarEventId = googleEventId; // Internal use

        await project.save({ session });

        for (const user of await User.find({ _id: { $in: addedTeamMembers } }).session(session)) {
            const [task] = await Task.create([{ title: `Yeni Proje Ataması: ${project.name}`, description: 'Proje detaylarını ve takvimi kontrol ediniz.', project: project._id, assignedTo: user._id, status: 'TODO', priority: 'MEDIUM' }], { session });
            afterCommit.push(async () => {
                await NotificationService.notifyUser(user._id, 'TASK_ASSIGNED', 'Yeni Proje Görevi', `${project.name} projesine atandınız.`, { projectId: project._id, taskId: task._id }, true);
            });
        }

        const closing = ['COMPLETED', 'CANCELLED'].includes(project.status);
        if (closing && additions?.length) throw new AppError('Kapanmış projeye ekipman atanamaz', 400);
        const desiredIds = new Set(data.equipment || assigned.map(item => String(item._id)));
        for (const item of assigned) {
            if (closing || !desiredIds.has(String(item._id))) {
                await requestReturn(item, data.userId, session);
            }
        }
        if (!closing && additions) {
            for (const equipmentId of new Set(additions)) {
                const item = await Equipment.findById(equipmentId).session(session);
                if (!item) throw new AppError('Ekipman bulunamadı', 404);
                await assignInventory(equipmentId, id, data.equipmentQuantities?.[equipmentId] ?? item.quantity, data.userId, session);
            }
        }

        if (oldProject.status !== project.status) {
            await emitWebhookEvent('PROJECT_STATUS_CHANGED', {
                projectId: id, previousStatus: oldProject.status, status: project.status,
            }, { source: data.isFromSync ? 'calendar' : 'api', session });
        }
        if (data.userId) await createVersionHistory('Project', project._id as mongoose.Types.ObjectId, oldProject.toObject(),
            (await Project.findById(id).session(session).orFail()).toObject(), new mongoose.Types.ObjectId(data.userId), 'Proje güncellendi', session);
        const updatedProject = await this.getProjectById(id, session);
        afterCommit.push(async () => {
            await this.invalidateCache('projects:*');
            await calendarSyncService.syncProjectEvent({ ...updatedProject, _isFromSync: data.isFromSync } as Record<string, unknown>, true);
        });

        return updatedProject;
    }

    // Recheck eligibility inside the transaction so an extension or a concurrent
    // manual close cannot return stock a second time.
    async closeAutomatically(id: string, trigger: { before: Date } | { googleEventId: string }) {
        const scheduled = 'before' in trigger;
        const changed = await mongoose.connection.transaction(async session => {
            const filter: QueryFilter<IProject> = scheduled
                ? { status: 'ACTIVE', endDate: { $lt: trigger.before } }
                : { status: { $nin: ['COMPLETED', 'CANCELLED'] }, googleCalendarEventId: trigger.googleEventId };
            const status = scheduled ? 'COMPLETED' : 'CANCELLED';
            const previous = await Project.findOneAndUpdate({ _id: id, ...filter },
                { $set: { status } }, { session, returnDocument: 'before' }).select('status');
            if (!previous) return false;
            const assigned = await Equipment.find({ currentProject: id }).session(session);
            for (const item of assigned) {
                await requestReturn(item, { automatedBy: scheduled ? 'SCHEDULER' : 'CALENDAR' }, session);
            }
            await emitWebhookEvent('PROJECT_STATUS_CHANGED', {
                projectId: id, previousStatus: previous.status, status,
            }, { source: scheduled ? 'scheduler' : 'calendar', session });
            return true;
        });
        if (changed) await this.invalidateCache('projects:*');
        return changed;
    }

    async completeExpiredProjects(before: Date) {
        let count = 0;
        const expired = Project.find({ status: 'ACTIVE', endDate: { $lt: before } }).select('_id').cursor();
        for await (const project of expired) {
            try {
                if (await this.closeAutomatically(String(project._id), { before })) count++;
            } catch (error) {
                logger.error('Otomatik kapanış geri alındı', { projectId: project._id, error: String(error) });
            }
        }
        return count;
    }

    /**
     * Delete Project
     */
    async deleteProject(id: string, _userId?: string): Promise<void> {
        if (!mongoose.isValidObjectId(id)) throw new AppError('Geçersiz proje ID', 400);
        const session = await mongoose.startSession();
        let deletedProject: Record<string, unknown> | undefined;
        try {
            await session.withTransaction(async () => {
                const project = await Project.findById(id).session(session);
                if (!project) throw new AppError('Proje bulunamadı', 404);
                if (await Equipment.exists({ currentProject: id }).session(session)) {
                    throw new AppError('Teslim bekleyen ekipman var. Silmeden önce envanterden iade veya kayıp kaydı yapın.', 409);
                }
                await Task.deleteMany({ project: id }, { session });
                deletedProject = project.toObject() as unknown as Record<string, unknown>;
                await project.deleteOne({ session });
            });
        } finally { await session.endSession(); }
        await this.invalidateCache('projects:*');
        if (deletedProject) calendarSyncService.deleteProjectEvent(deletedProject).catch(error => logger.error('Calendar sync delete failed', error));
    }

    /**
     * Get Stats
     */
    async getStats(): Promise<Record<string, number>> {
        const cacheKey = `projects:stats`;
        const redisClient = getRedisClient();

        if (redisClient) {
            try {
                const cached = await redisClient.get(cacheKey);
                if (cached) return JSON.parse(cached);
            } catch (err) {
                logger.warn('Redis okuma hatası', { error: String(err) });
            }
        }

        const [
            total,
            active,
            completed,
            pending,
            thisMonth
        ] = await Promise.all([
            Project.countDocuments(),
            Project.countDocuments({ status: 'ACTIVE' }),
            Project.countDocuments({ status: 'COMPLETED' }),
            Project.countDocuments({ status: { $in: ['PENDING_APPROVAL', 'PLANNING'] } }),
            Project.countDocuments({
                startDate: {
                    $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
                    $lt: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1)
                }
            })
        ]);

        const stats = {
            total,
            active,
            completed,
            pending,
            thisMonth
        };

        if (redisClient) {
            try {
                await redisClient.setEx(cacheKey, 1800, JSON.stringify(stats));
            } catch (err) {
                logger.warn('Redis yazma hatası', { error: String(err) });
            }
        }

        return stats;
    }
}

export default new ProjectService();
