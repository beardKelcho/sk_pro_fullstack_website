import axios from 'axios';
import logger from '../utils/logger';
import { CalendarEventData } from './googleCalendar.service';

export class OutlookCalendarService {
    /**
     * Create event
     */
    async createEvent(accessToken: string, event: CalendarEventData): Promise<string | null> {
        try {
            const response = await axios.post('https://graph.microsoft.com/v1.0/me/events', {
                subject: event.summary,
                body: { contentType: 'text', content: event.description || '' },
                location: { displayName: event.location || '' },
                start: { dateTime: event.startDate.toISOString(), timeZone: 'UTC' },
                end: { dateTime: event.endDate.toISOString(), timeZone: 'UTC' },
                attendees: event.attendees?.map(email => ({ emailAddress: { address: email }, type: 'required' }))
            }, {
                timeout: 15000, headers: { Authorization: `Bearer ${accessToken}` }
            });
            return (response.data as { id: string }).id;
        } catch (error: unknown) {
            const err = error as { response?: { data?: unknown }, message?: string };
            logger.error('Outlook Calendar Error: Failed to create event', { error: err.response?.data || err.message });
            return null;
        }
    }

    /**
     * Update event
     */
    async updateEvent(accessToken: string, eventId: string, event: CalendarEventData): Promise<boolean> {
        try {
            await axios.patch(`https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(eventId)}`, {
                subject: event.summary,
                body: { contentType: 'text', content: event.description || '' },
                location: { displayName: event.location || '' },
                start: { dateTime: event.startDate.toISOString(), timeZone: 'UTC' },
                end: { dateTime: event.endDate.toISOString(), timeZone: 'UTC' },
                attendees: event.attendees?.map(email => ({ emailAddress: { address: email }, type: 'required' }))
            }, {
                timeout: 15000, headers: { Authorization: `Bearer ${accessToken}` }
            });
            return true;
        } catch (error: unknown) {
            const err = error as { response?: { data?: unknown }, message?: string };
            logger.error('Outlook Calendar Error: Failed to update event', { error: err.response?.data || err.message });
            return false;
        }
    }

    /**
     * Delete event
     */
    async deleteEvent(accessToken: string, eventId: string): Promise<boolean> {
        try {
            await axios.delete(`https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(eventId)}`, {
                timeout: 15000, headers: { Authorization: `Bearer ${accessToken}` }
            });
            return true;
        } catch (error: unknown) {
            const err = error as { response?: { data?: unknown }, message?: string };
            logger.error('Outlook Calendar Error: Failed to delete event', { error: err.response?.data || err.message });
            return false;
        }
    }
}

export default new OutlookCalendarService();
