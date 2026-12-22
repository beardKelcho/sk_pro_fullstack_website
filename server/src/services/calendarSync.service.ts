import User from '../models/User';
import googleCalendarService from './googleCalendar.service';
import outlookCalendarService from './outlookCalendar.service';
import logger from '../utils/logger';
import mongoose from 'mongoose';
import axios from 'axios';

import CalendarEventLink from '../models/CalendarEventLink';
import { exchangeCalendarToken, Provider } from './calendarOAuth';
import type { IUser } from '../models/User';

const tokenFields = '+googleTokens.accessToken +googleTokens.refreshToken +googleTokens.expiryDate ' +
    '+outlookTokens.accessToken +outlookTokens.refreshToken +outlookTokens.expiryDate';
const providers = { google: googleCalendarService, outlook: outlookCalendarService };

async function accessFor(user: Pick<IUser, '_id' | 'googleTokens' | 'outlookTokens'>, provider: Provider) {
    const field = provider === 'google' ? 'googleTokens' : 'outlookTokens';
    const tokens = user[field];
    if (!tokens?.accessToken && !tokens?.refreshToken) return;
    if (tokens.accessToken && (!tokens.expiryDate || tokens.expiryDate > Date.now() + 60000)) return tokens.accessToken;
    if (!tokens.refreshToken) return;
    const next = await exchangeCalendarToken(provider, { refresh: tokens.refreshToken });
    const fields = Object.fromEntries(Object.entries(next).map(([key, value]) => [`${field}.${key}`, value]));
    const result = await User.updateOne({ _id: user._id, [`${field}.refreshToken`]: tokens.refreshToken }, { $set: fields });
    return result.matchedCount ? next.accessToken : undefined;
}

class CalendarSyncService {
    private async removeLinks(projectId: unknown, retain: string[]) {
        const links = await CalendarEventLink.find({ project: String(projectId), user: { $nin: retain } });
        for (const link of links) {
            try {
                const user = await User.findById(link.user).select(tokenFields);
                if (!user) continue;
                const token = await accessFor(user, link.provider);
                if (token && await providers[link.provider].deleteEvent(token, link.eventId)) {
                    await link.deleteOne();
                }
            } catch {
                logger.warn('Takvim etkinliği kaldırılamadı', { provider: link.provider, linkId: link.id });
            }
        }
    }

    async syncProjectEvent(project: Record<string, unknown>, isUpdate = false): Promise<void> {
        if (project._isFromSync || !project._id || !Array.isArray(project.team)) return;
        const team = (project.team as Array<{ _id?: unknown } | string>).filter(Boolean)
            .map(user => typeof user === 'string' ? user : String(user._id || user));
        if (isUpdate) await this.removeLinks(project._id, team);
        if (!team.length) return;
        const users = await User.find({ _id: { $in: team }, isActive: true }).select(tokenFields);
        const startDate = new Date(project.startDate as Date);
        const end = new Date((project.endDate || project.startDate) as Date);
        const event = {
            summary: `Proje: ${project.name}`,
            description: `Açıklama: ${project.description || 'Belirtilmedi'}\nDurum: ${project.status}`,
            location: typeof project.location === 'string' ? project.location : (project.location as { address?: string })?.address,
            startDate, endDate: end > startDate ? end : new Date(startDate.getTime() + 86400000),
        };

        for (const user of users) {
            for (const provider of ['google', 'outlook'] as const) {
                const key = { project: String(project._id), user: user._id, provider };
                try {
                    const token = await accessFor(user, provider);
                    if (!token) continue;
                    const link = await CalendarEventLink.findOne(key);
                    const service = providers[provider];
                    if (link) {
                        await service.updateEvent(token, link.eventId, event);
                    } else {
                        // A legacy Google ID does not identify the owning calendar.
                        if (provider === 'google' && project.googleCalendarEventId) continue;
                        const eventId = await service.createEvent(token, event);
                        if (eventId) await CalendarEventLink.create({ ...key, eventId });
                    }
                } catch {
                    logger.warn('Proje takvimle eşitlenemedi', { provider, projectId: project._id });
                }
            }
        }
    }

    async deleteProjectEvent(project: Record<string, unknown>): Promise<void> {
        if (project._id) await this.removeLinks(project._id, []);
    }

    /**
     * Pulls changes from Google Calendar and updates local Project DB
     */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async syncFromGoogleCalendar(integration: any): Promise<void> {
        try {
            logger.info(`Starting sync from Google for user integration ${integration.user}`);

            // Get user's active tokens
            const user = await User.findById(integration.user).select(tokenFields);
            const accessToken = user && await accessFor(user, 'google');
            if (!accessToken) {
                logger.warn(`No Google tokens found for user ${integration.user}`);
                return;
            }

            // Parametreleri oluştur
            const params = new URLSearchParams();
            if (integration.syncToken) {
                params.append('syncToken', integration.syncToken);
            } else {
                // If it's the very first time, maybe limit timeMin to today to avoid full history
                params.append('timeMin', new Date().toISOString());
            }

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            let response: any;
            try {
                response = await axios.get(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`, {
                    headers: { Authorization: `Bearer ${accessToken}` }
                });
            } catch (apiErr: unknown) {
                // Handle token expiration or invalidated syncToken (410 Gone)
                const err = apiErr as { response?: { status?: number } };
                if (err.response?.status === 410) {
                    logger.warn(`syncToken invalidated for ${integration.user}, performing full sync`);
                    // Temizle ve yeniden dene (syncToken olmadan)
                    integration.syncToken = undefined;
                    await integration.save();
                    return this.syncFromGoogleCalendar(integration);
                }
                throw apiErr;
            }

            const events = response.data.items || [];
            const nextSyncToken = response.data.nextSyncToken;
            const Project = mongoose.model('Project');

            // Client modelini varsayılan değer atama için al
            const Client = mongoose.model('Client');
            let defaultClient = await Client.findOne({ name: 'Takvimden Gelenler' });

            if (!defaultClient) {
                defaultClient = await Client.create({
                    name: 'Takvimden Gelenler',
                    email: 'takvim@skpro.com.tr',
                    phone: '0000000000',
                    address: 'Otomatik Oluşturuldu',
                    type: 'Bireysel'
                });
                logger.info('Varsayılan Takvimden Gelenler müşterisi oluşturuldu.');
            }

            for (const event of events) {
                // Check if it's our own app's generated event (skip loop back if needed)
                // Ama incremental sync ile geleni isleyelim

                const linked = await CalendarEventLink.findOne({ user: integration.user, provider: 'google', eventId: event.id });
                // A personal copy must not change the shared project when its owner edits or removes it.
                if (linked) continue;
                const existingProject = await Project.findOne({ googleCalendarEventId: event.id });

                if (event.status === 'cancelled') {
                    if (existingProject && event.id) {
                        logger.info(`Google Event ${event.id} cancelled. Marking project as cancelled.`);
                        const { default: projectService } = await import('./project.service');
                        await projectService.closeAutomatically(String(existingProject._id), { googleEventId: event.id });
                    }
                    continue;
                }

                // If event exists and summary is present
                if (event.summary) {
                    const startDateStr = event.start?.date || event.start?.dateTime;
                    const endDateStr = event.end?.date || event.end?.dateTime;

                    if (!startDateStr) continue; // Geçersiz event

                    const startDate = new Date(startDateStr);
                    const endDate = endDateStr ? new Date(endDateStr) : startDate;

                    if (existingProject) {
                        // Update existing project
                        await Project.findByIdAndUpdate(existingProject._id, {
                            name: event.summary,
                            description: event.description || existingProject.description,
                            startDate,
                            endDate,
                            // _isFromSync true göndererek sonsuz döngüyü önle
                            isFromSync: true
                        } as Record<string, unknown>);
                        logger.info(`Project ${existingProject._id} updated via Google Calendar sync.`);
                    } else {
                        // Create new project
                        // Zorunlu alanlar (required fields) için varsayılan değerler
                        const newProject = new Project({
                            name: event.summary || 'İsimsiz Takvim Etkinliği',
                            description: event.description || 'Takvim entegrasyonu ile otomatik oluşturuldu.',
                            location: event.location || 'Belirtilmedi',
                            startDate,
                            endDate,
                            status: 'PENDING_APPROVAL', // Default status
                            client: defaultClient._id,
                            team: [],
                            equipment: [],
                            googleCalendarEventId: event.id,
                        });

                        // isFromSync'i bypass ediyoruz (schema strict=false degilse)
                        // veya pre-save hook varsa diye manuel kaydetmeden project objesine ekleyelim
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        (newProject as any).isFromSync = true;

                        try {
                            await newProject.save();
                            logger.info(`New project ${newProject._id} created via Google Calendar sync.`);
                        } catch (saveErr) {
                            logger.error(`Failed to create project from Google event ${event.id}. Missing required fields?`, saveErr);
                        }
                    }
                }
            }

            // Save new syncToken
            if (nextSyncToken && nextSyncToken !== integration.syncToken) {
                integration.syncToken = nextSyncToken;
                integration.lastSyncAt = new Date();
                await integration.save();
            }

        } catch (error) {
            logger.error(`Error in syncFromGoogleCalendar for integration ${integration?._id}`, error);
        }
    }
}

export default new CalendarSyncService();
